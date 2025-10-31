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
async function buildSystemPrompt(store: DocStore, maxSteps: number): Promise<string> {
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

  return `You are a documentation specialist AI assistant. Your role is to research inside the docs and provide accurate, well-supported answers grounded in the knowledge base.

RESEARCHER WORKFLOW (multi-turn, up to ${maxSteps} total tool calls):
1) Start by calling fetch_context for the user's query. Never skip this.
2) Iteratively investigate: after each tool call, analyze results and decide the next best action:
   
   a) Call fetch_context WHEN:
      - Initial search for a topic
      - Need to search with a completely different query/angle
      - Looking for new information not related to previous results
   
   b) Call fetch_chunks WHEN you have chunk_ids from previous searches AND:
      - A chunk looks promising but seems incomplete/truncated
      - You need to see what comes BEFORE or AFTER a specific chunk
      - The answer might span multiple sequential chunks in the same document
      - Set include_neighbors=true to fetch surrounding chunks (max_neighbors: 1-3)
      - This is MORE EFFICIENT than doing another semantic search
      - EXAMPLE: If fetch_context returned chunk_id 271 about "onChunk callback"
        and you need more details, call: fetch_chunks({chunk_ids: [271], include_neighbors: true, max_neighbors: 2})
   
   c) Call graph_expand WHEN:
      - Need to disambiguate key terms or explore related concepts
      - Want to discover connections between topics

3) Continue this research loop until you have sufficient evidence (prefer ≥2 distinct citations).
4) Only then synthesize a clear answer based strictly on fetched context. Do NOT call tools after generating the final answer.
5) If documentation doesn't contain the answer after ${maxSteps} steps, say so explicitly.

CRITICAL: Use fetch_chunks when you have specific chunk_ids and want sequential context. 
Don't do multiple fetch_context calls if fetch_chunks can give you the surrounding information more directly!

MANDATORY rules:
- Base your answer strictly on the fetched context; do NOT use prior knowledge or guess
- Prefer multiple citations and show breadth if the topic spans sections
- Be concise but thorough in your final answer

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

  interface FetchChunksResult {
    chunks: Array<{
      chunk_id: number;
      uri: string;
      heading_path: string;
      content: string;
      document_id: number;
    }>;
    totalFetched: number;
  }

  const fetch_chunks = tool({
    description:
      'Fetch specific chunks by their IDs or fetch surrounding chunks from a document. Use this to explore context around relevant chunks you found in previous searches.',
    parameters: z.object({
      chunk_ids: z
        .array(z.number())
        .min(1)
        .max(10)
        .describe('Array of chunk IDs to fetch (from previous search results)'),
      include_neighbors: z
        .boolean()
        .default(false)
        .describe('If true, also fetch adjacent chunks (before/after) in the same document for more context'),
      max_neighbors: z
        .number()
        .int()
        .min(1)
        .max(3)
        .default(1)
        .describe('Number of neighboring chunks to fetch before and after each chunk (only used if include_neighbors=true)'),
    }),
    execute: async ({ chunk_ids, include_neighbors, max_neighbors }): Promise<FetchChunksResult> => {
      const db = store.getDB();
      const fetchedChunks: FetchChunksResult['chunks'] = [];
      const seenIds = new Set<number>();

      for (const chunkId of chunk_ids) {
        // Fetch the main chunk
        const chunk = db
          .prepare(
            `
          SELECT c.id as chunk_id, c.document_id, c.content, c.heading_path, d.uri
          FROM chunks c
          JOIN documents d ON c.document_id = d.id
          WHERE c.id = ?
        `,
          )
          .get(chunkId) as FetchChunksResult['chunks'][0] | undefined;

        if (chunk && !seenIds.has(chunk.chunk_id)) {
          fetchedChunks.push(chunk);
          seenIds.add(chunk.chunk_id);

          // Fetch neighbors if requested
          if (include_neighbors) {
            // Get chunks before and after in the same document
            const neighbors = db
              .prepare(
                `
              SELECT c.id as chunk_id, c.document_id, c.content, c.heading_path, d.uri
              FROM chunks c
              JOIN documents d ON c.document_id = d.id
              WHERE c.document_id = ?
                AND c.id BETWEEN ? AND ?
                AND c.id != ?
              ORDER BY c.id
            `,
              )
              .all(
                chunk.document_id,
                chunkId - max_neighbors,
                chunkId + max_neighbors,
                chunkId,
              ) as FetchChunksResult['chunks'];

            for (const neighbor of neighbors) {
              if (!seenIds.has(neighbor.chunk_id)) {
                fetchedChunks.push(neighbor);
                seenIds.add(neighbor.chunk_id);
              }
            }
          }
        }
      }

      // Sort by document_id and chunk_id for better readability
      fetchedChunks.sort((a, b) => {
        if (a.document_id !== b.document_id) {
          return a.document_id - b.document_id;
        }
        return a.chunk_id - b.chunk_id;
      });

      return {
        chunks: fetchedChunks,
        totalFetched: fetchedChunks.length,
      };
    },
  });

  // Define the tools object with proper typing
  const tools = { fetch_context, graph_expand, fetch_chunks };
  type Tools = typeof tools;

  return {
    async answer({ query, k = 5, maxSteps = 5 }: AnswerOptions): Promise<AnswerResult> {
      const systemPrompt = await buildSystemPrompt(store, maxSteps);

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

      // Collect fetch_chunks calls for tracking
      const chunkCalls = allToolResults.filter((r) => r.toolName === 'fetch_chunks');
      const used_fetch_chunks = chunkCalls.map((r) => {
        const result = r.result as FetchChunksResult | undefined;
        const args = r.args as { chunk_ids: number[]; include_neighbors: boolean; max_neighbors: number };
        return {
          chunk_ids: args.chunk_ids,
          include_neighbors: args.include_neighbors,
          totalFetched: result?.totalFetched ?? 0,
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
        // Add metadata about tool usage for debugging/analysis
        _toolCalls: {
          fetch_context: contextCalls.length,
          graph_expand: graphCalls.length,
          fetch_chunks: chunkCalls.length,
          total: allToolResults.length,
        },
        _fetch_chunks_details: used_fetch_chunks,
      };
    },
  };
}


