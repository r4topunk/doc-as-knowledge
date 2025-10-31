#!/usr/bin/env tsx

/**
 * Example script demonstrating AI evaluators
 * Shows how to use evaluators to assess agent quality
 * 
 * Usage: OPENAI_API_KEY=sk-... tsx scripts/test-evaluator-example.ts
 */

import 'dotenv/config';
import { createStore } from '../packages/core/dist/index.js';
import { createDocsAgent } from '../packages/agent/dist/index.js';
import { createEvaluators } from '../packages/agent/dist/evaluators.js';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

async function main() {
  console.log('🧪 AI Evaluator Example\n');
  console.log('This script demonstrates how AI evaluators assess agent behavior.\n');

  // Check for API key
  if (!process.env.OPENAI_API_KEY) {
    console.error('❌ Error: OPENAI_API_KEY environment variable is required');
    console.error('   Usage: OPENAI_API_KEY=sk-... tsx scripts/test-evaluator-example.ts');
    process.exit(1);
  }

  // Initialize store
  const dbPath = join(projectRoot, 'data/sqlite/docs.db');
  console.log(`📂 Database: ${dbPath}`);

  const store = createStore({
    dbPath,
    vectorExtension: 'sqlite-vec',
    embeddingDimensions: 1536,
  });

  // Create agent
  console.log('🤖 Creating agent...');
  const agent = createDocsAgent({
    store,
    openaiApiKey: process.env.OPENAI_API_KEY,
    model: 'gpt-4o-mini',
  });

  // Create evaluators
  console.log('🔍 Creating evaluators...');
  const evaluators = createEvaluators({
    openaiApiKey: process.env.OPENAI_API_KEY,
    model: 'gpt-4o-mini',
  });

  // Test query
  const query = 'What are tools in AI SDK?';
  console.log(`\n💬 Query: "${query}"`);
  console.log('━'.repeat(60));

  // Get agent response
  console.log('\n⏳ Getting agent response...');
  const startTime = Date.now();
  const answer = await agent.answer({
    query,
    k: 5,
    maxSteps: 5,
  });
  const responseTime = Date.now() - startTime;

  console.log(`\n✅ Agent responded in ${responseTime}ms`);
  console.log('\n📝 Answer:');
  console.log(answer.text);
  console.log('\n━'.repeat(60));

  console.log('\n📊 Agent Metadata:');
  console.log(`   Tool calls: ${answer._toolCalls?.total || 0}`);
  console.log(`   - fetch_context: ${answer._toolCalls?.fetch_context || 0}`);
  console.log(`   - graph_expand: ${answer._toolCalls?.graph_expand || 0}`);
  console.log(`   - fetch_chunks: ${answer._toolCalls?.fetch_chunks || 0}`);
  console.log(`   Citations: ${answer.citations.length}`);
  console.log(`   Confidence: ${(answer.confidence * 100).toFixed(1)}%`);

  // Run evaluations
  console.log('\n🔍 Running AI evaluators...');
  console.log('━'.repeat(60));
  const evalStartTime = Date.now();

  // Run all evaluations
  const evaluation = await evaluators.evaluateOverall(query, answer, {
    expectedAspects: [
      'Definition of tools',
      'How to use tools',
      'Tool parameters and schemas',
      'Example code',
    ],
  });

  const evalTime = Date.now() - evalStartTime;
  console.log(`\n✅ Evaluation completed in ${evalTime}ms`);

  // Display results
  console.log('\n📊 EVALUATION RESULTS');
  console.log('━'.repeat(60));

  console.log(
    `\n🎯 Overall Score: ${(evaluation.overallScore * 100).toFixed(1)}% ${getScoreEmoji(evaluation.overallScore)}`,
  );

  console.log('\n📋 Detailed Scores:\n');

  // Accuracy
  console.log(`✓ Accuracy: ${(evaluation.accuracy.score * 100).toFixed(1)}%`);
  console.log(`  ${evaluation.accuracy.reasoning}`);
  console.log(`  Correct info: ${evaluation.accuracy.hasCorrectInformation}`);
  console.log(`  Incorrect info: ${evaluation.accuracy.hasIncorrectInformation}`);
  if (evaluation.accuracy.missingCriticalInfo.length > 0) {
    console.log(`  Missing: ${evaluation.accuracy.missingCriticalInfo.join(', ')}`);
  }

  // Relevance
  console.log(`\n✓ Relevance: ${(evaluation.relevance.score * 100).toFixed(1)}%`);
  console.log(`  ${evaluation.relevance.reasoning}`);
  console.log(`  Addresses query: ${evaluation.relevance.addressesQuery}`);
  console.log(`  Has irrelevant content: ${evaluation.relevance.hasIrrelevantContent}`);

  // Completeness
  console.log(`\n✓ Completeness: ${(evaluation.completeness.score * 100).toFixed(1)}%`);
  console.log(`  ${evaluation.completeness.reasoning}`);
  console.log(`  Coverage: ${evaluation.completeness.coveragePercentage}%`);
  if (evaluation.completeness.missingAspects.length > 0) {
    console.log(`  Missing aspects: ${evaluation.completeness.missingAspects.join(', ')}`);
  }

  // Tool Usage
  console.log(`\n✓ Tool Usage: ${(evaluation.toolUsage.score * 100).toFixed(1)}%`);
  console.log(`  ${evaluation.toolUsage.reasoning}`);
  console.log(`  Efficient: ${evaluation.toolUsage.efficientToolUse}`);
  if (evaluation.toolUsage.unnecessaryToolCalls.length > 0) {
    console.log(`  Unnecessary calls: ${evaluation.toolUsage.unnecessaryToolCalls.join(', ')}`);
  }
  if (evaluation.toolUsage.missedOpportunities.length > 0) {
    console.log(
      `  Missed opportunities: ${evaluation.toolUsage.missedOpportunities.join(', ')}`,
    );
  }

  // Citations
  console.log(`\n✓ Citations: ${(evaluation.citations.score * 100).toFixed(1)}%`);
  console.log(`  ${evaluation.citations.reasoning}`);
  console.log(`  Has citations: ${evaluation.citations.hasCitations}`);
  console.log(`  Citations relevant: ${evaluation.citations.citationsRelevant}`);
  console.log(`  Citation count: ${evaluation.citations.citationCount}`);

  console.log('\n━'.repeat(60));

  // Final assessment
  const grade = getGrade(evaluation.overallScore);
  console.log(`\n🎓 Grade: ${grade}`);

  if (evaluation.overallScore >= 0.8) {
    console.log('✅ Excellent response! Agent is performing very well.');
  } else if (evaluation.overallScore >= 0.7) {
    console.log('👍 Good response with room for improvement.');
  } else if (evaluation.overallScore >= 0.6) {
    console.log('⚠️  Adequate response but needs improvement.');
  } else {
    console.log('❌ Poor response. Agent needs significant improvement.');
  }

  store.close();
  console.log('\n✅ Example completed!');
}

function getScoreEmoji(score: number): string {
  if (score >= 0.9) return '🌟';
  if (score >= 0.8) return '✨';
  if (score >= 0.7) return '👍';
  if (score >= 0.6) return '🤔';
  return '😟';
}

function getGrade(score: number): string {
  if (score >= 0.9) return 'A+';
  if (score >= 0.85) return 'A';
  if (score >= 0.8) return 'A-';
  if (score >= 0.75) return 'B+';
  if (score >= 0.7) return 'B';
  if (score >= 0.65) return 'B-';
  if (score >= 0.6) return 'C+';
  if (score >= 0.55) return 'C';
  return 'D';
}

main().catch((error) => {
  console.error('\n❌ Error:', error);
  process.exit(1);
});

