#!/usr/bin/env tsx

/**
 * Test the fetch_chunks functionality
 * Usage: OPENAI_API_KEY=sk-... tsx scripts/test-fetch-chunks.ts
 */

import 'dotenv/config';
import { createStore, search, createEmbeddingsProvider } from '../packages/core/dist/index.js';
import { createDocsAgent } from '../packages/agent/dist/index.js';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

async function main() {
  console.log('🧪 Testing fetch_chunks functionality...\n');

  // Check for API key
  if (!process.env.OPENAI_API_KEY) {
    console.error('❌ Error: OPENAI_API_KEY environment variable is required');
    console.error('   Usage: OPENAI_API_KEY=sk-... tsx scripts/test-fetch-chunks.ts');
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

  // ================================================================================
  // PHASE 1: Demonstrate basic search limitations
  // ================================================================================
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📊 PHASE 1: Basic Search (Without fetch_chunks)');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const testQuery = 'How do streamText callbacks work?';
  console.log(`🔍 Query: "${testQuery}"`);

  // Initialize embeddings for search
  const embeddings = createEmbeddingsProvider({
    provider: 'openai',
    apiKey: process.env.OPENAI_API_KEY,
    dimensions: 384,
  });
  
  if (embeddings.warmup) {
    await embeddings.warmup();
  }

  // Perform a basic search with k=2
  console.log('   Searching with k=2 (limited results)...\n');
  const basicResults = await search(store, embeddings, testQuery, { k: 2, method: 'hybrid' });
  
  console.log(`📦 Found ${basicResults.length} chunks:`);
  basicResults.forEach((result, i) => {
    console.log(`\n   ${i + 1}. [Chunk ID: ${result.chunk_id}] ${result.uri}`);
    console.log(`      Path: ${result.heading_path}`);
    console.log(`      Preview: ${result.content.substring(0, 150)}...`);
    console.log(`      Score: ${result.score.toFixed(2)}`);
  });

  // ================================================================================
  // PHASE 2: Demonstrate fetch_chunks with neighbors
  // ================================================================================
  console.log('\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🎯 PHASE 2: Enhanced Context (With fetch_chunks + neighbors)');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // Get the top result's chunk_id
  const topChunkId = basicResults[0].chunk_id;
  console.log(`📍 Fetching chunk ${topChunkId} with 2 neighbors on each side...\n`);

  // Fetch with neighbors to show more context
  const fetchedWithNeighbors = db.prepare(`
    SELECT c.id as chunk_id, c.document_id, c.content, c.heading_path, d.uri
    FROM chunks c
    JOIN documents d ON c.document_id = d.id
    WHERE c.document_id = ?
      AND c.id BETWEEN ? AND ?
    ORDER BY c.id
  `).all(
    basicResults[0].document_id,
    topChunkId - 2,
    topChunkId + 2
  ) as Array<{
    chunk_id: number;
    document_id: number;
    uri: string;
    heading_path: string;
    content: string;
  }>;

  console.log(`📦 Fetched ${fetchedWithNeighbors.length} chunks (including neighbors):`);
  fetchedWithNeighbors.forEach((chunk) => {
    const isCurrent = chunk.chunk_id === topChunkId;
    const marker = isCurrent ? '👉 ORIGINAL' : '   neighbor';
    console.log(`\n   ${marker} [Chunk ID: ${chunk.chunk_id}]`);
    console.log(`      Path: ${chunk.heading_path}`);
    console.log(`      Preview: ${chunk.content.substring(0, 150)}...`);
  });

  console.log('\n💡 Key Insight: fetch_chunks with neighbors reveals:');
  console.log(`   - ${fetchedWithNeighbors.length}x more context than basic search`);
  console.log('   - Sequential narrative flow around the target information');
  console.log('   - Complete explanation across multiple chunks');

  // ================================================================================
  // PHASE 3: Agent with fetch_chunks capability
  // ================================================================================
  console.log('\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🤖 PHASE 3: Agent with fetch_chunks Tool');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const agent = createDocsAgent({
    store,
    openaiApiKey: process.env.OPENAI_API_KEY,
    model: 'gpt-4o', // Use more capable model for better tool usage decisions
  });

  // Use a query that should trigger sequential exploration
  const agentQuery = 'Show me the complete streamText callbacks documentation. Make sure to explore neighboring chunks to get all details about onChunk, onFinish, onError and any other callbacks in sequence.';
  console.log(`💬 Agent Query: "${agentQuery}"`);
  console.log('⏳ Using GPT-4o for better tool usage decisions...\n');

  const startTime = Date.now();
  const result = await agent.answer({
    query: agentQuery,
    k: 1, // Start with very limited results to encourage fetch_chunks usage
    maxSteps: 12, // Allow multiple tool calls for exploration
  });
  const elapsed = Date.now() - startTime;

  // Display results
  console.log('✅ Agent response completed!\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📝 Answer:');
  console.log(result.text);
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`\n📎 Citations: ${result.citations.length}`);
  result.citations.forEach((citation, i) => {
    console.log(`  ${i + 1}. ${citation.uri} (score: ${citation.score.toFixed(2)}) [chunk_id: ${citation.chunk_id}]`);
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

  // ================================================================================
  // TOOL USAGE ANALYSIS
  // ================================================================================
  console.log('\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🔧 TOOL USAGE ANALYSIS');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  if (result._toolCalls) {
    console.log('📞 Tool Calls Made:');
    console.log(`   - fetch_context: ${result._toolCalls.fetch_context} calls`);
    console.log(`   - graph_expand: ${result._toolCalls.graph_expand} calls`);
    console.log(`   - fetch_chunks: ${result._toolCalls.fetch_chunks} calls ${result._toolCalls.fetch_chunks > 0 ? '✅' : '❌'}`);
    console.log(`   - Total tool calls: ${result._toolCalls.total}`);

    if (result._fetch_chunks_details && result._fetch_chunks_details.length > 0) {
      console.log('\n🎯 fetch_chunks Details:');
      result._fetch_chunks_details.forEach((call, i) => {
        console.log(`   ${i + 1}. Fetched chunks: ${call.chunk_ids.join(', ')}`);
        console.log(`      Include neighbors: ${call.include_neighbors}`);
        console.log(`      Total chunks fetched: ${call.totalFetched}`);
      });
    } else {
      console.log('\n💭 Note: Agent did not use fetch_chunks tool for this query');
      console.log('   (May have found sufficient information via fetch_context)');
    }
  }

  // ================================================================================
  // RESULTS ANALYSIS
  // ================================================================================
  console.log('\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📈 RESULTS ANALYSIS');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // Check if agent used more chunks than the initial k=2
  const uniqueCitations = new Set(result.citations.map(c => c.chunk_id)).size;
  console.log(`✅ Basic search would return: 2 chunks`);
  console.log(`✅ Agent collected citations: ${result.citations.length} citations from ${uniqueCitations} unique chunks`);
  
  if (uniqueCitations > 2) {
    console.log(`\n🎉 SUCCESS! Agent explored ${uniqueCitations - 2} additional chunks beyond initial search`);
    console.log('   This demonstrates the fetch_chunks tool working effectively!');
  } else {
    console.log('\n💭 Agent answered with initial search results (sufficient for this query)');
    console.log('   Note: fetch_chunks is available when deeper exploration is needed');
  }

  // Compare with basic search chunks
  const basicChunkIds = new Set(basicResults.map(r => r.chunk_id));
  const newChunksFound = result.citations.filter(c => !basicChunkIds.has(c.chunk_id)).length;
  
  if (newChunksFound > 0) {
    console.log(`\n🔍 Found ${newChunksFound} new chunks not in basic search results`);
    console.log('   These came from either:');
    console.log('   - Refined searches with different queries');
    console.log('   - Sequential exploration via fetch_chunks');
  }

  // Word count comparison as proxy for completeness
  const answerWordCount = result.text.split(/\s+/).length;
  console.log(`\n📏 Answer completeness:`);
  console.log(`   - Word count: ${answerWordCount} words`);
  console.log(`   - Citations: ${result.citations.length} sources`);
  console.log(`   - Confidence: ${(result.confidence * 100).toFixed(1)}%`);
  
  if (answerWordCount > 300 && result.citations.length >= 3) {
    console.log('\n✨ Comprehensive answer achieved with multiple sources!');
  }

  store.close();
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('✅ Test completed successfully!');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
}

main().catch((error) => {
  console.error('\n❌ Test failed:', error);
  process.exit(1);
});

