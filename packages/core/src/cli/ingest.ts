#!/usr/bin/env node

/**
 * CLI tool to ingest documents into the knowledge base
 */

import { config } from 'dotenv';
import { createStore, createEmbeddingsProvider, ingestDocuments, buildGraphFromChunks } from '../index.js';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

// Get the project root (two levels up from packages/core/src/cli)
const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '../../../..');

// Load .env from project root
config({ path: resolve(projectRoot, '.env') });

const CONFIG = {
  db: {
    path: process.env.DB_PATH || join(projectRoot, 'data/sqlite/docs.db'),
    dimensions: parseInt(process.env.EMBEDDING_DIMENSIONS || '1536'),
  },
  embeddings: {
    provider: (process.env.EMBEDDINGS_PROVIDER || 'openai') as 'openai' | 'jina' | 'transformers',
    model: process.env.EMBEDDINGS_MODEL,
    apiKey: process.env.EMBEDDINGS_API_KEY || process.env.OPENAI_API_KEY,
  },
  source: {
    dir: process.env.SOURCE_DIR || join(projectRoot, 'data/raw'),
  },
};

async function main() {
  console.log('[Ingest] Starting ingestion pipeline...');
  console.log(`[Ingest] Source directory: ${CONFIG.source.dir}`);
  console.log(`[Ingest] Database: ${CONFIG.db.path}`);
  console.log(`[Ingest] Embeddings: ${CONFIG.embeddings.provider}`);

  // Initialize store
  const store = createStore({
    dbPath: CONFIG.db.path,
    vectorExtension: 'sqlite-vec',
    embeddingDimensions: CONFIG.db.dimensions,
  });

  // Initialize embeddings
  const embeddings = createEmbeddingsProvider({
    provider: CONFIG.embeddings.provider,
    model: CONFIG.embeddings.model,
    apiKey: CONFIG.embeddings.apiKey,
    dimensions: CONFIG.db.dimensions,
  });

  if (embeddings.warmup) {
    await embeddings.warmup();
  }

  // Run ingestion
  const stats = await ingestDocuments(store, embeddings, CONFIG.source.dir, {
    batchSize: 10,
    skipExisting: true,
    verbose: true,
  });

  console.log('\n[Ingest] Ingestion complete!');
  console.log(`  Files processed: ${stats.filesProcessed}`);
  console.log(`  Files skipped: ${stats.filesSkipped}`);
  console.log(`  Documents created: ${stats.documentsCreated}`);
  console.log(`  Chunks created: ${stats.chunksCreated}`);
  console.log(`  Vectors created: ${stats.vectorsCreated}`);

  if (stats.errors.length > 0) {
    console.log(`\n  Errors: ${stats.errors.length}`);
    stats.errors.forEach((e) => {
      console.log(`    - ${e.file}: ${e.error}`);
    });
  }

  // Build graph
  console.log('\n[Ingest] Building knowledge graph...');
  const graphStats = await buildGraphFromChunks(store);
  console.log(`  Nodes created: ${graphStats.nodes}`);
  console.log(`  Edges created: ${graphStats.edges}`);

  // Show final stats
  const dbStats = store.getStats() as {
    document_count: number;
    chunk_count: number;
    vector_count: number;
    node_count: number;
    edge_count: number;
  };
  console.log('\n[Ingest] Database statistics:');
  console.log(`  Documents: ${dbStats.document_count}`);
  console.log(`  Chunks: ${dbStats.chunk_count}`);
  console.log(`  Vectors: ${dbStats.vector_count}`);
  console.log(`  Graph nodes: ${dbStats.node_count}`);
  console.log(`  Graph edges: ${dbStats.edge_count}`);

  store.close();
}

main().catch((error) => {
  console.error('[Ingest] Error:', error);
  process.exit(1);
});
