#!/usr/bin/env tsx

/**
 * Smoke test for the ask.answer agent
 * Usage: OPENAI_API_KEY=sk-... tsx scripts/test-agent.ts
 */

import 'dotenv/config';
import { createStore, createEmbeddingsProvider } from '@doc-as-knowledge/core';
import { createDocsAgent } from '@doc-as-knowledge/agent';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

async function main() {
  console.log('🧪 Testing ask.answer agent...\n');

  // Check for API key
  if (!process.env.OPENAI_API_KEY) {
    console.error('❌ Error: OPENAI_API_KEY environment variable is required');
    console.error('   Usage: OPENAI_API_KEY=sk-... tsx scripts/test-agent.ts');
    process.exit(1);
  }

  // Initialize store
  const dbPath = join(projectRoot, 'data/sqlite/docs.db');
  console.log(`📂 Database: ${dbPath}`);

  const store = createStore({
    dbPath,
    vectorExtension: 'sqlite-vec',
    embeddingDimensions: 384,
  });

  // Check if database has documents
  const db = store.getDB();
  const docCount = db.prepare('SELECT COUNT(*) as count FROM documents').get() as {
    count: number;
  };
  console.log(`📚 Documents in database: ${docCount.count}`);

  if (docCount.count === 0) {
    console.error(
      '\n❌ Error: No documents in database. Please run `pnpm ingest` first.',
    );
    process.exit(1);
  }

  // Create agent
  console.log('\n🤖 Creating docs specialist agent...');
  const agent = createDocsAgent({
    store,
    openaiApiKey: process.env.OPENAI_API_KEY,
    model: 'gpt-4o-mini',
  });

  // Test query
  const testQuery = 'How do I install the system?';
  console.log(`\n💬 Query: "${testQuery}"`);
  console.log('⏳ Waiting for agent response...\n');

  const startTime = Date.now();
  const result = await agent.answer({
    query: testQuery,
    k: 5,
    maxSteps: 3,
  });
  const elapsed = Date.now() - startTime;

  // Display results
  console.log('✅ Agent response received!\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📝 Answer:');
  console.log(result.text);
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`\n📎 Citations: ${result.citations.length}`);
  result.citations.forEach((citation, i) => {
    console.log(`  ${i + 1}. ${citation.uri} (score: ${citation.score.toFixed(2)})`);
    console.log(`     Path: ${citation.path}`);
    console.log(`     Snippet: ${citation.snippet.slice(0, 100)}...`);
  });

  if (result.used_graph.length > 0) {
    console.log(`\n🕸️  Graph expansions: ${result.used_graph.length}`);
    result.used_graph.forEach((expansion, i) => {
      console.log(`  ${i + 1}. ${expansion.key} (${expansion.neighbors.length} neighbors)`);
    });
  }

  console.log(`\n📊 Confidence: ${(result.confidence * 100).toFixed(1)}%`);
  console.log(`⏱️  Elapsed time: ${elapsed}ms`);

  store.close();
  console.log('\n✅ Test completed successfully!');
}

main().catch((error) => {
  console.error('\n❌ Test failed:', error);
  process.exit(1);
});

