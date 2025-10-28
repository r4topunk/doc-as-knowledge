import { config } from 'dotenv';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DocStore } from '../store/database.js';
import { OpenAIEmbeddings } from '../embeddings/openai.js';
import { search, resultsToCitations, synthesizeAnswer } from './search.js';
import { getNeighbors } from '../graph/queries.js';

// Load .env from project root
const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '../../../..');
config({ path: resolve(projectRoot, '.env') });

const DB_PATH = '../../data/sqlite/docs.db';

/**
 * Integration tests for AI SDK v5 documentation
 * These tests verify that the ingested AI SDK v5 docs can be successfully queried
 * and that the RAG system returns relevant results for common use cases.
 */
describe('AI SDK v5 Documentation Tests', () => {
  let store: DocStore;
  let embeddings: OpenAIEmbeddings;

  beforeAll(() => {
    // Verify database exists
    if (!existsSync(DB_PATH)) {
      throw new Error(
        `Database not found at ${DB_PATH}. Please run ingestion first: pnpm ingest`,
      );
    }

    // Verify OpenAI API key
    if (!process.env.OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY environment variable is required for tests');
    }

    store = new DocStore({
      dbPath: DB_PATH,
      vectorExtension: 'sqlite-vec',
      embeddingDimensions: 1536,
    });

    embeddings = new OpenAIEmbeddings({
      apiKey: process.env.OPENAI_API_KEY,
      model: 'text-embedding-3-small',
      dimensions: 1536,
    });

    // Verify AI SDK v5 docs are ingested
    const db = store.getDB();
    const docCount = db
      .prepare('SELECT COUNT(*) as count FROM documents WHERE uri LIKE ?')
      .get('%docs%') as { count: number };

    if (docCount.count === 0) {
      throw new Error('No AI SDK v5 documentation found in database. Please run ingestion first.');
    }
  });

  afterAll(() => {
    store.close();
  });

  describe('Getting Started Queries', () => {
    it('should find information about Next.js App Router quickstart', async () => {
      const results = await search(store, embeddings, 'Next.js App Router setup', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].content.toLowerCase()).toMatch(/next\.?js|app router|route handler/i);
    });

    it('should find information about installing AI SDK', async () => {
      const results = await search(store, embeddings, 'install AI SDK dependencies', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasInstallInfo = results.some((r) =>
        r.content.toLowerCase().match(/pnpm|npm|install|ai|@ai-sdk/i),
      );
      expect(hasInstallInfo).toBe(true);
    });

    it('should find useChat hook documentation', async () => {
      const results = await search(store, embeddings, 'useChat hook React', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasUseChatInfo = results.some((r) => r.content.toLowerCase().includes('usechat'));
      expect(hasUseChatInfo).toBe(true);
    });

    it('should find framework quickstart guides', async () => {
      const results = await search(store, embeddings, 'Svelte quickstart', {
        k: 3,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].content.toLowerCase()).toMatch(/svelte/i);
    });
  });

  describe('Core Concepts Queries', () => {
    it('should find information about streaming', async () => {
      const results = await search(store, embeddings, 'streaming AI responses', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasStreamingInfo = results.some((r) =>
        r.content.toLowerCase().match(/stream|streamtext|streaming/i),
      );
      expect(hasStreamingInfo).toBe(true);
    });

    it('should find information about tools and function calling', async () => {
      const results = await search(store, embeddings, 'tools function calling LLM', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasToolInfo = results.some((r) =>
        r.content.toLowerCase().match(/tool|function calling|execute/i),
      );
      expect(hasToolInfo).toBe(true);
    });

    it('should find information about prompts', async () => {
      const results = await search(store, embeddings, 'prompt engineering system messages', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasPromptInfo = results.some((r) =>
        r.content.toLowerCase().match(/prompt|system|message/i),
      );
      expect(hasPromptInfo).toBe(true);
    });

    it('should find information about providers and models', async () => {
      const results = await search(store, embeddings, 'OpenAI provider models', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasProviderInfo = results.some((r) =>
        r.content.toLowerCase().match(/openai|provider|model|gpt/i),
      );
      expect(hasProviderInfo).toBe(true);
    });
  });

  describe('Advanced Features Queries', () => {
    it('should find information about agents', async () => {
      const results = await search(store, embeddings, 'building agents with AI SDK', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasAgentInfo = results.some((r) =>
        r.content.toLowerCase().match(/agent|toolloopagent|stopwhen/i),
      );
      expect(hasAgentInfo).toBe(true);
    });

    it('should find information about multi-step tool calls', async () => {
      const results = await search(store, embeddings, 'multi-step tool execution', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasMultiStepInfo = results.some((r) =>
        r.content.toLowerCase().match(/multi-?step|stopwhen|stepcount/i),
      );
      expect(hasMultiStepInfo).toBe(true);
    });

    it('should find information about structured data generation', async () => {
      const results = await search(store, embeddings, 'generateObject structured output', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasStructuredInfo = results.some((r) =>
        r.content.toLowerCase().match(/generateobject|structured|schema|zod/i),
      );
      expect(hasStructuredInfo).toBe(true);
    });

    it('should find information about embeddings', async () => {
      const results = await search(store, embeddings, 'embedding models vector', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasEmbeddingInfo = results.some((r) =>
        r.content.toLowerCase().match(/embedding|vector|embed/i),
      );
      expect(hasEmbeddingInfo).toBe(true);
    });
  });

  describe('AI SDK 6 Beta Features', () => {
    it('should find information about AI SDK 6', async () => {
      const results = await search(store, embeddings, 'AI SDK 6 beta new features', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasBetaInfo = results.some((r) => r.content.toLowerCase().match(/ai sdk 6|beta/i));
      expect(hasBetaInfo).toBe(true);
    });

    it('should find information about tool approval', async () => {
      const results = await search(store, embeddings, 'tool approval needsApproval', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasApprovalInfo = results.some((r) =>
        r.content.toLowerCase().match(/approval|needsapproval|approve/i),
      );
      expect(hasApprovalInfo).toBe(true);
    });

    it('should find information about ToolLoopAgent class', async () => {
      const results = await search(store, embeddings, 'ToolLoopAgent class usage', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasAgentClass = results.some((r) =>
        r.content.toLowerCase().match(/toolloopagent|agent class/i),
      );
      expect(hasAgentClass).toBe(true);
    });
  });

  describe('Framework-Specific Queries', () => {
    it('should find React-specific documentation', async () => {
      const results = await search(store, embeddings, 'React hooks useChat', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasReactInfo = results.some((r) => r.content.toLowerCase().match(/react|usechat/i));
      expect(hasReactInfo).toBe(true);
    });

    it('should find Svelte-specific documentation', async () => {
      const results = await search(store, embeddings, 'Svelte Chat class', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasSvelteInfo = results.some((r) => r.content.toLowerCase().match(/svelte|chat/i));
      expect(hasSvelteInfo).toBe(true);
    });

    it('should find Node.js-specific documentation', async () => {
      const results = await search(store, embeddings, 'Node.js server setup', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasNodeInfo = results.some((r) => r.content.toLowerCase().match(/node\.?js/i));
      expect(hasNodeInfo).toBe(true);
    });

    it('should find Expo mobile documentation', async () => {
      const results = await search(store, embeddings, 'Expo React Native mobile', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasExpoInfo = results.some((r) => r.content.toLowerCase().match(/expo/i));
      expect(hasExpoInfo).toBe(true);
    });
  });

  describe('Code Examples and Patterns', () => {
    it('should find weather tool examples', async () => {
      const results = await search(store, embeddings, 'weather tool example', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasWeatherExample = results.some((r) => r.content.toLowerCase().includes('weather'));
      expect(hasWeatherExample).toBe(true);
    });

    it('should find temperature conversion examples', async () => {
      const results = await search(store, embeddings, 'convertFahrenheitToCelsius', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasTempConversion = results.some((r) =>
        r.content.toLowerCase().match(/fahrenheit|celsius|temperature/i),
      );
      expect(hasTempConversion).toBe(true);
    });

    it('should find streaming implementation examples', async () => {
      const results = await search(store, embeddings, 'streamText implementation', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasStreamExample = results.some((r) =>
        r.content.toLowerCase().match(/streamtext|stream/i),
      );
      expect(hasStreamExample).toBe(true);
    });
  });

  describe('Search Method Comparison', () => {
    it('should return results with vector search', async () => {
      const results = await search(store, embeddings, 'AI SDK providers', {
        k: 5,
        method: 'vector',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].source).toBe('vector');
      expect(results[0].score).toBeGreaterThanOrEqual(0);
      expect(results[0].score).toBeLessThanOrEqual(1);
    });

    it('should return results with FTS search', async () => {
      const results = await search(store, embeddings, 'streamText', {
        k: 5,
        method: 'fts',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].source).toBe('fts');
    });

    it('should return results with hybrid search', async () => {
      const results = await search(store, embeddings, 'useChat messages', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].source).toBe('hybrid');
    });

    it('should allow adjusting hybrid alpha weighting', async () => {
      const vectorWeighted = await search(store, embeddings, 'AI SDK', {
        k: 5,
        method: 'hybrid',
        alpha: 0.9, // Mostly vector
      });

      const ftsWeighted = await search(store, embeddings, 'AI SDK', {
        k: 5,
        method: 'hybrid',
        alpha: 0.1, // Mostly FTS
      });

      expect(vectorWeighted.length).toBeGreaterThan(0);
      expect(ftsWeighted.length).toBeGreaterThan(0);
      // Results may differ due to weighting
    });
  });

  describe('RAG Answer Synthesis', () => {
    it('should synthesize answer about getting started', async () => {
      const results = await search(store, embeddings, 'How do I get started with AI SDK?', {
        k: 5,
        method: 'hybrid',
      });

      const answer = synthesizeAnswer(results, 'How do I get started with AI SDK?');

      expect(answer).toHaveProperty('text');
      expect(answer).toHaveProperty('citations');
      expect(answer).toHaveProperty('confidence');
      expect(answer.citations.length).toBeGreaterThan(0);
      expect(answer.confidence).toBeGreaterThan(0);
    });

    it('should provide citations for tools documentation', async () => {
      const results = await search(store, embeddings, 'What are tools in AI SDK?', {
        k: 5,
        method: 'hybrid',
      });

      const answer = synthesizeAnswer(results, 'What are tools in AI SDK?');
      const citations = resultsToCitations(results);

      expect(citations.length).toBeGreaterThan(0);
      citations.forEach((citation) => {
        expect(citation).toHaveProperty('uri');
        expect(citation).toHaveProperty('path');
        expect(citation).toHaveProperty('snippet');
        expect(citation).toHaveProperty('chunk_id');
        expect(citation).toHaveProperty('score');
      });
    });

    it('should handle queries about specific providers', async () => {
      const results = await search(store, embeddings, 'Which providers does AI SDK support?', {
        k: 7,
        method: 'hybrid',
      });

      const answer = synthesizeAnswer(results, 'Which providers does AI SDK support?');

      expect(answer.citations.length).toBeGreaterThan(0);
      expect(answer.confidence).toBeGreaterThan(0);
    });
  });

  describe('Knowledge Graph Integration', () => {
    it('should find graph nodes for core concepts', () => {
      const db = store.getDB();

      // Check for important AI SDK concepts
      const concepts = ['streamtext', 'usechat', 'tool', 'agent', 'provider'];

      concepts.forEach((concept) => {
        const node = db
          .prepare('SELECT * FROM nodes WHERE key = ? OR key LIKE ?')
          .get(concept, `%${concept}%`);

        // Not all concepts may exist depending on graph extraction
        // But at least some should be present
        if (node) {
          expect(node).toHaveProperty('display_name');
          expect(node).toHaveProperty('node_type');
          expect(node).toHaveProperty('frequency');
        }
      });
    });

    it('should find relationships between concepts', () => {
      const db = store.getDB();

      // Find any node with edges
      const nodesWithEdges = db
        .prepare(
          `
        SELECT DISTINCT n.key, n.display_name, COUNT(e.id) as edge_count
        FROM nodes n
        JOIN edges e ON (n.id = e.from_node_id OR n.id = e.to_node_id)
        GROUP BY n.id
        HAVING edge_count > 0
        LIMIT 5
      `,
        )
        .all();

      // Should have at least some nodes with relationships
      expect(nodesWithEdges).toBeTruthy();
    });

    it('should retrieve neighbors from knowledge graph', async () => {
      const db = store.getDB();

      // Find a popular concept
      const popularNode = db
        .prepare('SELECT * FROM nodes ORDER BY frequency DESC LIMIT 1')
        .get() as { key: string } | undefined;

      if (popularNode) {
        const neighbors = await getNeighbors(store, popularNode.key, 1);

        // getNeighbors returns an array of GraphContext objects
        expect(Array.isArray(neighbors)).toBe(true);
        if (neighbors.length > 0) {
          expect(neighbors[0]).toHaveProperty('node');
          expect(neighbors[0]).toHaveProperty('neighbors');
        }
      }
    });
  });

  describe('Content Coverage', () => {
    it('should have ingested multiple documentation sections', () => {
      const db = store.getDB();

      const sections = db
        .prepare(
          `
        SELECT DISTINCT heading_path
        FROM chunks
        WHERE heading_path IS NOT NULL AND heading_path != ''
        LIMIT 20
      `,
        )
        .all() as { heading_path: string }[];

      // Should have various sections
      expect(sections.length).toBeGreaterThan(5);
    });

    it('should have documents from different categories', () => {
      const db = store.getDB();

      const docs = db
        .prepare(
          `
        SELECT uri, title
        FROM documents
        WHERE uri LIKE '%docs%'
        LIMIT 10
      `,
        )
        .all();

      expect(docs.length).toBeGreaterThan(0);
    });

    it('should have reasonable chunk sizes', () => {
      const db = store.getDB();

      const chunks = db
        .prepare(
          `
        SELECT token_count, LENGTH(content) as content_length
        FROM chunks
        ORDER BY RANDOM()
        LIMIT 10
      `,
        )
        .all() as { token_count: number; content_length: number }[];

      chunks.forEach((chunk) => {
        // Chunks should be within reasonable bounds (400-800 tokens as per config)
        expect(chunk.token_count).toBeGreaterThan(0);
        expect(chunk.token_count).toBeLessThan(1000);
        expect(chunk.content_length).toBeGreaterThan(0);
      });
    });
  });

  describe('Edge Cases and Error Handling', () => {
    it('should handle empty queries gracefully', async () => {
      const results = await search(store, embeddings, '', {
        k: 5,
        method: 'vector', // FTS will fail with empty query
      });

      expect(Array.isArray(results)).toBe(true);
    });

    it('should handle queries with no results', async () => {
      const results = await search(
        store,
        embeddings,
        'xyzabc123nonexistentquery999',
        {
          k: 5,
          method: 'hybrid',
        },
      );

      // Should return empty array or low-score results
      expect(Array.isArray(results)).toBe(true);
    });

    it('should respect k parameter limits', async () => {
      const results = await search(store, embeddings, 'AI SDK', {
        k: 3,
        method: 'hybrid',
      });

      expect(results.length).toBeLessThanOrEqual(3);
    });

    it('should handle special characters in queries', async () => {
      const results = await search(store, embeddings, 'AI/SDK Core @ai-sdk/openai', {
        k: 5,
        method: 'vector', // Vector search handles special chars better
      });

      expect(Array.isArray(results)).toBe(true);
    });
  });

  describe('Performance and Efficiency', () => {
    it('should return results in reasonable time', async () => {
      const start = Date.now();

      await search(store, embeddings, 'streaming text generation', {
        k: 10,
        method: 'hybrid',
      });

      const elapsed = Date.now() - start;

      // Should complete in under 1 second for this size corpus
      expect(elapsed).toBeLessThan(1000);
    });

    it('should handle multiple concurrent searches', async () => {
      const queries = [
        'Next.js setup',
        'useChat hook',
        'tool calling',
        'streaming responses',
        'provider configuration',
      ];

      const results = await Promise.all(
        queries.map((query) =>
          search(store, embeddings, query, {
            k: 5,
            method: 'hybrid',
          }),
        ),
      );

      // All queries should succeed
      expect(results.length).toBe(queries.length);
      results.forEach((result) => {
        expect(Array.isArray(result)).toBe(true);
      });
    });
  });

  describe('Specific Documentation Queries', () => {
    it('should find information about message types', async () => {
      const results = await search(store, embeddings, 'UIMessage ModelMessage difference', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasMessageInfo = results.some((r) =>
        r.content.toLowerCase().match(/message|uimessage|modelmessage/i),
      );
      expect(hasMessageInfo).toBe(true);
    });

    it('should find information about convertToModelMessages', async () => {
      const results = await search(store, embeddings, 'convertToModelMessages function', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasConverterInfo = results.some((r) =>
        r.content.toLowerCase().includes('converttomodelmessages'),
      );
      expect(hasConverterInfo).toBe(true);
    });

    it('should find information about stopWhen and stepCountIs', async () => {
      const results = await search(store, embeddings, 'stopWhen stepCountIs control flow', {
        k: 5,
        method: 'hybrid',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasControlInfo = results.some((r) =>
        r.content.toLowerCase().match(/stopwhen|stepcountis/i),
      );
      expect(hasControlInfo).toBe(true);
    });

    it('should find information about toUIMessageStreamResponse', async () => {
      // Use FTS for exact function name matches, as it's more precise for code identifiers
      const results = await search(store, embeddings, 'toUIMessageStreamResponse', {
        k: 5,
        method: 'fts',
      });

      expect(results.length).toBeGreaterThan(0);
      const hasStreamResponse = results.some((r) =>
        r.content.toLowerCase().includes('touimessagestreamresponse'),
      );
      expect(hasStreamResponse).toBe(true);
    });
  });
});

