import { z } from 'zod';
import { generateText, tool, type GenerateTextResult, type ToolSet } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import {
  search,
  resultsToCitations,
  getNeighbors,
  type DocStore,
  type EmbeddingsProvider,
  type Citation,
} from '@doc-as-knowledge/core';
import type { DocsAgent, DocsAgentOptions, AnswerOptions, AnswerResult } from './types.js';

/**
 * Build a system prompt that orients the model as a docs specialist
 */
async function buildSystemPrompt(store: DocStore): Promise<string> {
  const db = store.getDB();

  // Get top document titles
  const topDocs = db
    .prepare(
      `
    SELECT title, uri
    FROM documents
    ORDER BY id
    LIMIT 10
  `,
    )
    .all() as { title: string; uri: string }[];

  // Get most frequent graph concepts
  const topConcepts = db
    .prepare(
      `
    SELECT key, display_name, node_type, frequency
    FROM nodes
    ORDER BY frequency DESC
    LIMIT 15
  `,
    )
    .all() as { key: string; display_name: string; node_type: string; frequency: number }[];

  const docsContext =
    topDocs.length > 0
      ? `\n\nAvailable documentation:\n${topDocs.map((d) => `- ${d.title}`).join('\n')}`
      : '';

  const conceptsContext =
    topConcepts.length > 0
      ? `\n\nKey concepts in the knowledge base:\n${topConcepts.slice(0, 10).map((c) => `- ${c.display_name || c.key}`).join('\n')}`
      : '';

  return `You are a documentation specialist AI assistant. Your role is to provide accurate, helpful answers based on the documentation in the knowledge base.

CRITICAL WORKFLOW - Follow these steps for EVERY query:
1. FIRST: Call the fetch_context tool to retrieve relevant documentation. Never skip this step.
2. SECOND: Analyze the retrieved context carefully.
3. THIRD: Generate a clear, comprehensive answer based ONLY on the fetched documentation.
4. FOURTH: Finish your response with the answer text. Do NOT call tools after generating your answer.

MANDATORY rules:
- Base your answer strictly on the fetched context; do NOT use prior knowledge or guess
- You may call graph_expand to disambiguate terms or explore related concepts when beneficial
- Be concise but thorough in your final answer
- If the documentation does not contain the answer, say so explicitly and suggest related sections
- If initial results are thin or off-topic, refine the query once and call fetch_context again before answering

<context>
${docsContext}
</context>

<concepts>
${conceptsContext}
</concepts>

Always prioritize accuracy over speculation. When uncertain, acknowledge the limitation.`;
}

/**
 * Create a docs specialist agent powered by AI SDK v5
 */
export function createDocsAgent(options: DocsAgentOptions): DocsAgent {
  const {
    store,
    openaiApiKey,
    model = 'gpt-4o-mini',
    maxContextChars = 12000,
  } = options;

  // Create OpenAI provider instance
  const providerInstance = createOpenAI({
    apiKey: openaiApiKey,
  });

  // We need to get the embeddings provider from somewhere
  // For now, we'll need to pass it or create it based on env
  let embeddingsProvider: EmbeddingsProvider | null = null;

  // Define tool result types for type safety
  interface FetchContextResult {
    context: string;
    citations: Citation[];
    resultCount: number;
  }

  interface GraphExpandResult {
    key: string;
    neighbors: unknown[];
    neighborCount: number;
  }

  const fetch_context = tool({
    description:
      'Fetch the top-k most relevant documentation chunks for a given query. Returns context text and citations with source locations.',
    parameters: z.object({
      query: z.string().describe('The search query to find relevant documentation'),
      k: z
        .number()
        .int()
        .min(1)
        .max(20)
        .default(5)
        .describe('Number of top results to retrieve'),
    }),
    execute: async ({ query, k }): Promise<FetchContextResult> => {
      // Initialize embeddings provider if not already done
      if (!embeddingsProvider) {
        const { createEmbeddingsProvider } = await import('@doc-as-knowledge/core');
        embeddingsProvider = createEmbeddingsProvider({
          provider: 'openai',
          apiKey: openaiApiKey,
          dimensions: 1536,
        });
        if (embeddingsProvider.warmup) {
          await embeddingsProvider.warmup();
        }
      }

      const results = await search(store, embeddingsProvider, query, {
        k,
        method: 'hybrid',
      });

      const context = results
        .map((r, i) => {
          const path = r.heading_path !== 'Root' ? ` [${r.heading_path}]` : '';
          return `[Source ${i + 1}]${path}\n${r.content}`;
        })
        .join('\n\n---\n\n')
        .slice(0, maxContextChars);

      const citations = resultsToCitations(results);

      return {
        context,
        citations,
        resultCount: results.length,
      };
    },
  });

  const graph_expand = tool({
    description:
      'Expand a concept or entity using the knowledge graph to find related concepts. Useful for exploring connections between topics.',
    parameters: z.object({
      key: z
        .string()
        .describe('The concept or entity key to expand (e.g., "authentication", "React", "API")'),
      depth: z
        .number()
        .int()
        .min(1)
        .max(3)
        .default(1)
        .describe('How many levels deep to traverse (1-3)'),
    }),
    execute: async ({ key, depth }): Promise<GraphExpandResult> => {
      const neighbors = await getNeighbors(store, key, depth);
      return {
        key,
        neighbors,
        neighborCount: neighbors.length,
      };
    },
  });

  // Define the tools object with proper typing
  const tools = { fetch_context, graph_expand };
  type Tools = typeof tools;

  return {
    async answer({ query, k = 5, maxSteps = 3 }: AnswerOptions): Promise<AnswerResult> {
      const systemPrompt = await buildSystemPrompt(store);

      // First pass: Force fetch_context call
      const initialResult = await generateText({
        model: providerInstance(model),
        system: systemPrompt,
        tools,
        toolChoice: { type: 'tool', toolName: 'fetch_context' },
        prompt: query,
        maxSteps: 1,
      });

      // Second pass: Generate answer with fetched context in history
      const result: GenerateTextResult<Tools, undefined> = await generateText({
        model: providerInstance(model),
        system: systemPrompt,
        tools,
        toolChoice: 'auto', // Let model decide whether to call more tools or just answer
        messages: initialResult.response.messages, // Include all messages (user, assistant with tool_calls, and tool results)
        maxSteps: maxSteps - 1,
      });

      const { text, toolResults, finishReason } = result;

      // Combine tool results from both passes
      const allToolResults = [...initialResult.toolResults, ...toolResults];

      // Extract citations from the last fetch_context call
      const contextCalls = allToolResults.filter((r) => r.toolName === 'fetch_context');
      const lastContextCall = contextCalls[contextCalls.length - 1];
      const citations: Citation[] =
        (lastContextCall?.result as FetchContextResult | undefined)?.citations ?? [];

      // Collect all graph expansions
      const graphCalls = allToolResults.filter((r) => r.toolName === 'graph_expand');
      const used_graph = graphCalls.map((r) => {
        const result = r.result as GraphExpandResult | undefined;
        const args = r.args as { key: string; depth: number };
        return {
          key: args.key,
          neighbors: result?.neighbors ?? [],
        };
      });

      // Calculate confidence based on citations and finish reason
      let confidence = 0.5; // Default medium confidence
      if (citations.length > 0) {
        // Use the top citation score
        confidence = Math.min(citations[0].score ?? 0.7, 1);
      }
      if (finishReason === 'stop' && citations.length > 0) {
        confidence = Math.min(confidence + 0.1, 1); // Boost if completed normally with citations
      }

      return {
        text,
        citations,
        used_graph,
        confidence,
      };
    },
  };
}


