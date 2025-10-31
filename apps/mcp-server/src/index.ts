#!/usr/bin/env node

/**
 * MCP Server for doc-as-knowledge
 * Exposes RAG, graph, and memory tools via Model Context Protocol
 */

import 'dotenv/config';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';

import {
  createStore,
  createEmbeddingsProvider,
  search,
  synthesizeAnswer,
  resultsToCitations,
  getNeighbors,
  type DocStore,
  type EmbeddingsProvider,
  type SearchOptions,
} from '@doc-as-knowledge/core';

import { createDocsAgent } from '@doc-as-knowledge/agent';

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Get the project root (two levels up from apps/mcp-server/src)
const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '../../../');

/**
 * Server configuration
 */
const CONFIG = {
  db: {
    path: process.env.DB_PATH || join(projectRoot, 'data/sqlite/docs.db'),
    dimensions: parseInt(process.env.EMBEDDING_DIMENSIONS || '384'),
  },
  embeddings: {
    provider: (process.env.EMBEDDINGS_PROVIDER || 'openai') as 'openai' | 'jina' | 'transformers',
    model: process.env.EMBEDDINGS_MODEL,
    apiKey: process.env.EMBEDDINGS_API_KEY || process.env.OPENAI_API_KEY || process.env.JINA_API_KEY,
  },
};

/**
 * Global instances
 */
let store: DocStore;
let embeddings: EmbeddingsProvider;

/**
 * Tool definitions
 */
const TOOLS: Tool[] = [
  {
    name: 'ask.answer',
    description:
      'Get an LLM-generated answer to a question using the documentation corpus. The AI agent will retrieve relevant context and synthesize a natural answer with citations. Requires OPENAI_API_KEY.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The question to answer',
        },
        k: {
          type: 'number',
          description: 'Number of chunks to retrieve per search (default: 5)',
          default: 5,
        },
        maxSteps: {
          type: 'number',
          description: 'Maximum number of agent research steps/tool calls (default: 5)',
          default: 5,
        },
        model: {
          type: 'string',
          description: 'OpenAI model to use (default: gpt-4o-mini)',
          default: 'gpt-4o-mini',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'rag.answer',
    description:
      'Get an answer to a question from the documentation corpus. Returns synthesized answer with citations.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The question to answer',
        },
        k: {
          type: 'number',
          description: 'Number of chunks to retrieve (default: 5)',
          default: 5,
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'rag.search',
    description:
      'Search the documentation corpus and return raw results with citations. Use this for exploratory search.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query',
        },
        k: {
          type: 'number',
          description: 'Number of results to return (default: 5)',
          default: 5,
        },
        method: {
          type: 'string',
          enum: ['vector', 'fts', 'hybrid'],
          description: 'Search method: vector (semantic), fts (keyword/BM25), or hybrid (default)',
          default: 'hybrid',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'graph.neighbors',
    description: 'Get related concepts/entities from the knowledge graph for a given key.',
    inputSchema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'The concept/entity to look up (e.g., "authentication", "React", "API")',
        },
        depth: {
          type: 'number',
          description: 'Traversal depth (default: 1)',
          default: 1,
        },
      },
      required: ['key'],
    },
  },
  {
    name: 'memory.save',
    description: 'Save a search query for later reference.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query to save',
        },
        notes: {
          type: 'string',
          description: 'Optional notes about this saved search',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'memory.last',
    description: 'Get recent interaction history.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Number of recent interactions to return (default: 10)',
          default: 10,
        },
      },
    },
  },
  {
    name: 'chunks.fetch',
    description:
      'Fetch specific documentation chunks by their IDs, with optional surrounding context. Use this to explore more content around relevant chunks found in previous searches.',
    inputSchema: {
      type: 'object',
      properties: {
        chunk_ids: {
          type: 'array',
          items: { type: 'number' },
          description: 'Array of chunk IDs to fetch (from previous search results, max 10)',
          minItems: 1,
          maxItems: 10,
        },
        include_neighbors: {
          type: 'boolean',
          description:
            'If true, also fetch adjacent chunks (before/after) in the same document for more context (default: false)',
          default: false,
        },
        max_neighbors: {
          type: 'number',
          description:
            'Number of neighboring chunks to fetch before and after each chunk (1-3, default: 1)',
          default: 1,
          minimum: 1,
          maximum: 3,
        },
      },
      required: ['chunk_ids'],
    },
  },
];

/**
 * Tool handlers
 */
async function handleToolCall(name: string, args: any) {
  const startTime = Date.now();

  try {
    switch (name) {
      case 'ask.answer': {
        const { query, k = 5, maxSteps = 5, model = 'gpt-4o-mini' } = args;

        // Validate OpenAI API key
        if (!process.env.OPENAI_API_KEY) {
          throw new Error(
            'OPENAI_API_KEY environment variable is required for ask.answer tool',
          );
        }

        // Create agent
        const agent = createDocsAgent({
          store,
          openaiApiKey: process.env.OPENAI_API_KEY,
          model,
        });

        // Get answer from agent
        const result = await agent.answer({ query, k, maxSteps });

        // Log interaction
        const db = store.getDB();
        db.prepare(
          `
          INSERT INTO interactions (query, answer_text, citations, used_graph, retrieval_k, latency_ms, client_id, paid, created_at)
          VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?)
        `,
        ).run(
          query,
          result.text,
          JSON.stringify(result.citations),
          JSON.stringify(result.used_graph),
          k,
          Date.now() - startTime,
          Date.now(),
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'rag.answer': {
        const { query, k = 5 } = args;

        // Search
        const results = await search(store, embeddings, query, { k, method: 'hybrid' });

        // Synthesize answer
        const answer = synthesizeAnswer(results, query);

        // Log interaction
        const db = store.getDB();
        db.prepare(
          `
          INSERT INTO interactions (query, answer_text, citations, used_graph, retrieval_k, latency_ms, client_id, paid, created_at)
          VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?)
        `,
        ).run(
          query,
          answer.text,
          JSON.stringify(answer.citations),
          JSON.stringify(answer.used_graph),
          k,
          Date.now() - startTime,
          Date.now(),
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(answer, null, 2),
            },
          ],
        };
      }

      case 'rag.search': {
        const { query, k = 5, method = 'hybrid' } = args;

        const results = await search(store, embeddings, query, {
          k,
          method: method as SearchOptions['method'],
        });

        const citations = resultsToCitations(results);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ results: citations }, null, 2),
            },
          ],
        };
      }

      case 'graph.neighbors': {
        const { key, depth = 1 } = args;

        const neighbors = getNeighbors(store, key, depth);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ key, neighbors }, null, 2),
            },
          ],
        };
      }

      case 'memory.save': {
        const { query, notes = null } = args;
        const now = Date.now();

        const db = store.getDB();
        const result = db
          .prepare(
            `
          INSERT INTO saved_searches (query, notes, result_count, last_run_at, created_at)
          VALUES (?, ?, 0, ?, ?)
        `,
          )
          .run(query, notes, now, now);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ success: true, id: result.lastInsertRowid }),
            },
          ],
        };
      }

      case 'memory.last': {
        const { limit = 10 } = args;

        const db = store.getDB();
        const interactions = db
          .prepare(
            `
          SELECT id, query, answer_text, citations, created_at
          FROM interactions
          ORDER BY created_at DESC
          LIMIT ?
        `,
          )
          .all(limit);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ interactions }, null, 2),
            },
          ],
        };
      }

      case 'chunks.fetch': {
        const { chunk_ids, include_neighbors = false, max_neighbors = 1 } = args;

        const db = store.getDB();
        const fetchedChunks: Array<{
          chunk_id: number;
          document_id: number;
          uri: string;
          heading_path: string;
          content: string;
        }> = [];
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
            .get(chunkId) as
            | {
                chunk_id: number;
                document_id: number;
                uri: string;
                heading_path: string;
                content: string;
              }
            | undefined;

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
                ) as Array<{
                chunk_id: number;
                document_id: number;
                uri: string;
                heading_path: string;
                content: string;
              }>;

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
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  chunks: fetchedChunks,
                  totalFetched: fetchedChunks.length,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    console.error(`[MCP] Error in tool ${name}:`, error);
    throw error;
  }
}

/**
 * Initialize server
 */
async function main() {
  console.error('[MCP] Starting doc-as-knowledge MCP server...');

  // Validate configuration
  console.error('[MCP] Validating configuration...');
  if (CONFIG.embeddings.provider !== 'transformers' && !CONFIG.embeddings.apiKey) {
    const providerName = CONFIG.embeddings.provider.toUpperCase();
    const envVarName = CONFIG.embeddings.provider === 'openai' ? 'OPENAI_API_KEY' : 'JINA_API_KEY';
    console.error(`[MCP] ERROR: ${providerName} provider requires an API key.`);
    console.error(`[MCP] Please set the ${envVarName} or EMBEDDINGS_API_KEY environment variable.`);
    process.exit(1);
  }

  // Initialize store
  console.error('[MCP] Initializing database...');
  
  // Calculate vector extension path for sqlite-vec
  const platform = process.platform;
  const arch = process.arch;
  let platformPkg = '';
  if (platform === 'darwin' && arch === 'arm64') {
    platformPkg = 'sqlite-vec-darwin-arm64';
  } else if (platform === 'darwin' && arch === 'x64') {
    platformPkg = 'sqlite-vec-darwin-x64';
  } else if (platform === 'linux' && arch === 'x64') {
    platformPkg = 'sqlite-vec-linux-x64';
  } else if (platform === 'linux' && arch === 'arm64') {
    platformPkg = 'sqlite-vec-linux-arm64';
  } else if (platform === 'win32') {
    platformPkg = 'sqlite-vec-windows-x64';
  }
  
  const vectorExtPath = join(projectRoot, 'node_modules', `.pnpm/${platformPkg}@0.1.6/node_modules/${platformPkg}/vec0`);
  console.error(`[MCP] Vector extension path: ${vectorExtPath}`);
  
  store = createStore({
    dbPath: CONFIG.db.path,
    vectorExtension: 'sqlite-vec',
    embeddingDimensions: CONFIG.db.dimensions,
    vectorExtensionPath: vectorExtPath,
  });

  // Initialize embeddings
  console.error('[MCP] Initializing embeddings provider...');
  embeddings = createEmbeddingsProvider({
    provider: CONFIG.embeddings.provider,
    model: CONFIG.embeddings.model,
    apiKey: CONFIG.embeddings.apiKey,
    dimensions: CONFIG.db.dimensions,
  });

  if (embeddings.warmup) {
    await embeddings.warmup();
  }

  // Create MCP server
  const server = new Server(
    {
      name: 'doc-as-knowledge',
      version: '0.1.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  // Register tool list handler
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS,
  }));

  // Register tool call handler
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    return handleToolCall(name, args || {});
  });

  // Start server with stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error('[MCP] Server ready! Listening on stdio...');
}

// Run server
main().catch((error) => {
  console.error('[MCP] Fatal error:', error);
  process.exit(1);
});
