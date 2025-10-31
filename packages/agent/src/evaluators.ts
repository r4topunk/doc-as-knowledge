/**
 * AI-powered evaluators for testing agent behavior
 * Uses AI SDK V5 to evaluate agent responses with LLM-based metrics
 */

import { generateObject } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import type { AnswerResult } from './types.js';

export interface EvaluatorOptions {
  openaiApiKey: string;
  model?: string;
}

export interface AccuracyEvaluation {
  score: number; // 0-1
  reasoning: string;
  hasCorrectInformation: boolean;
  hasIncorrectInformation: boolean;
  missingCriticalInfo: string[];
}

export interface RelevanceEvaluation {
  score: number; // 0-1
  reasoning: string;
  addressesQuery: boolean;
  hasIrrelevantContent: boolean;
}

export interface CompletenessEvaluation {
  score: number; // 0-1
  reasoning: string;
  coveragePercentage: number;
  missingAspects: string[];
}

export interface ToolUsageEvaluation {
  score: number; // 0-1
  reasoning: string;
  efficientToolUse: boolean;
  unnecessaryToolCalls: string[];
  missedOpportunities: string[];
}

export interface CitationEvaluation {
  score: number; // 0-1
  reasoning: string;
  hasCitations: boolean;
  citationsRelevant: boolean;
  citationCount: number;
}

export interface OverallEvaluation {
  overallScore: number; // 0-1
  accuracy: AccuracyEvaluation;
  relevance: RelevanceEvaluation;
  completeness: CompletenessEvaluation;
  toolUsage: ToolUsageEvaluation;
  citations: CitationEvaluation;
}

/**
 * Create evaluator functions for agent testing
 */
export function createEvaluators(options: EvaluatorOptions) {
  const { openaiApiKey, model = 'gpt-4o-mini' } = options;
  const provider = createOpenAI({ apiKey: openaiApiKey });

  /**
   * Evaluate the accuracy of an agent's answer
   * Checks if the answer is factually correct based on the provided context
   */
  async function evaluateAccuracy(
    query: string,
    answer: AnswerResult,
    expectedContext?: string,
  ): Promise<AccuracyEvaluation> {
    const contextInfo = expectedContext
      ? `\n\nExpected context/ground truth:\n${expectedContext}`
      : '';

    const citationsInfo =
      answer.citations.length > 0
        ? `\n\nCitations provided:\n${answer.citations.map((c, i) => `${i + 1}. ${c.uri}\n   ${c.snippet.slice(0, 200)}...`).join('\n')}`
        : '\n\nNo citations provided.';

    const { object } = await generateObject({
      model: provider(model),
      schema: z.object({
        score: z.number().min(0).max(1).describe('Accuracy score from 0 to 1'),
        reasoning: z
          .string()
          .describe('Detailed explanation of the accuracy assessment'),
        hasCorrectInformation: z
          .boolean()
          .describe('Whether the answer contains correct information'),
        hasIncorrectInformation: z
          .boolean()
          .describe('Whether the answer contains incorrect or misleading information'),
        missingCriticalInfo: z
          .array(z.string())
          .describe('List of critical information that is missing from the answer'),
      }),
      prompt: `Evaluate the accuracy of this AI agent's answer.

Query: ${query}

Agent's Answer:
${answer.text}
${citationsInfo}
${contextInfo}

Assess:
1. Is the information factually correct?
2. Are there any errors or misleading statements?
3. Is critical information missing?
4. Do the citations support the claims?

Provide a score from 0 (completely inaccurate) to 1 (perfectly accurate).`,
    });

    return object;
  }

  /**
   * Evaluate the relevance of an agent's answer
   * Checks if the answer directly addresses the user's query
   */
  async function evaluateRelevance(
    query: string,
    answer: AnswerResult,
  ): Promise<RelevanceEvaluation> {
    const { object } = await generateObject({
      model: provider(model),
      schema: z.object({
        score: z.number().min(0).max(1).describe('Relevance score from 0 to 1'),
        reasoning: z
          .string()
          .describe('Detailed explanation of the relevance assessment'),
        addressesQuery: z
          .boolean()
          .describe('Whether the answer directly addresses the query'),
        hasIrrelevantContent: z
          .boolean()
          .describe('Whether the answer contains irrelevant or off-topic content'),
      }),
      prompt: `Evaluate how relevant this AI agent's answer is to the query.

Query: ${query}

Agent's Answer:
${answer.text}

Assess:
1. Does the answer directly address what was asked?
2. Is the answer focused on the query topic?
3. Is there unnecessary or off-topic information?

Provide a score from 0 (completely irrelevant) to 1 (perfectly relevant).`,
    });

    return object;
  }

  /**
   * Evaluate the completeness of an agent's answer
   * Checks if all aspects of the query are addressed
   */
  async function evaluateCompleteness(
    query: string,
    answer: AnswerResult,
    expectedAspects?: string[],
  ): Promise<CompletenessEvaluation> {
    const aspectsInfo = expectedAspects
      ? `\n\nExpected aspects to cover:\n${expectedAspects.map((a, i) => `${i + 1}. ${a}`).join('\n')}`
      : '';

    const { object } = await generateObject({
      model: provider(model),
      schema: z.object({
        score: z.number().min(0).max(1).describe('Completeness score from 0 to 1'),
        reasoning: z
          .string()
          .describe('Detailed explanation of the completeness assessment'),
        coveragePercentage: z
          .number()
          .min(0)
          .max(100)
          .describe('Estimated percentage of the query that is covered'),
        missingAspects: z
          .array(z.string())
          .describe('List of aspects or sub-questions that were not addressed'),
      }),
      prompt: `Evaluate how complete this AI agent's answer is.

Query: ${query}

Agent's Answer:
${answer.text}
${aspectsInfo}

Assess:
1. Are all parts of the query addressed?
2. Is the answer thorough or superficial?
3. What aspects or details are missing?

Provide a score from 0 (incomplete) to 1 (comprehensive).`,
    });

    return object;
  }

  /**
   * Evaluate the efficiency of tool usage
   * Checks if the agent used tools appropriately
   */
  async function evaluateToolUsage(
    query: string,
    answer: AnswerResult,
  ): Promise<ToolUsageEvaluation> {
    const toolUsageInfo = answer._toolCalls
      ? `
Tool calls made:
- fetch_context: ${answer._toolCalls.fetch_context} times
- graph_expand: ${answer._toolCalls.graph_expand} times
- fetch_chunks: ${answer._toolCalls.fetch_chunks} times
- Total: ${answer._toolCalls.total} tool calls

Fetch chunks details:
${answer._fetch_chunks_details && answer._fetch_chunks_details.length > 0 ? answer._fetch_chunks_details.map((d, i) => `${i + 1}. Fetched ${d.totalFetched} chunks for IDs: ${d.chunk_ids.join(', ')}`).join('\n') : 'None'}
`
      : 'No tool usage information available.';

    const { object } = await generateObject({
      model: provider(model),
      schema: z.object({
        score: z.number().min(0).max(1).describe('Tool usage efficiency score from 0 to 1'),
        reasoning: z
          .string()
          .describe('Detailed explanation of the tool usage assessment'),
        efficientToolUse: z
          .boolean()
          .describe('Whether tools were used efficiently'),
        unnecessaryToolCalls: z
          .array(z.string())
          .describe('List of tool calls that seem unnecessary or redundant'),
        missedOpportunities: z
          .array(z.string())
          .describe('List of opportunities where a tool could have been used but was not'),
      }),
      prompt: `Evaluate how efficiently this AI agent used its available tools.

Query: ${query}

${toolUsageInfo}

Agent's Answer:
${answer.text}

Available tools:
- fetch_context: Search for relevant documentation
- graph_expand: Explore related concepts in the knowledge graph
- fetch_chunks: Fetch specific chunks and their neighbors for more context

Assess:
1. Were the tools used appropriately?
2. Were there redundant or unnecessary calls?
3. Could the agent have achieved the same result with fewer calls?
4. Were there missed opportunities to use tools?

Provide a score from 0 (very inefficient) to 1 (optimal efficiency).`,
    });

    return object;
  }

  /**
   * Evaluate citation quality
   * Checks if citations are present and relevant
   */
  async function evaluateCitations(
    query: string,
    answer: AnswerResult,
  ): Promise<CitationEvaluation> {
    const citationsInfo = answer.citations.map(
      (c, i) =>
        `${i + 1}. ${c.uri} (score: ${c.score.toFixed(2)})
   Path: ${c.path}
   Snippet: ${c.snippet.slice(0, 150)}...`,
    );

    const { object } = await generateObject({
      model: provider(model),
      schema: z.object({
        score: z.number().min(0).max(1).describe('Citation quality score from 0 to 1'),
        reasoning: z
          .string()
          .describe('Detailed explanation of the citation assessment'),
        hasCitations: z.boolean().describe('Whether citations are provided'),
        citationsRelevant: z
          .boolean()
          .describe('Whether the citations are relevant to the answer'),
        citationCount: z.number().describe('Number of citations provided'),
      }),
      prompt: `Evaluate the quality and relevance of citations in this AI agent's answer.

Query: ${query}

Agent's Answer:
${answer.text}

Citations:
${answer.citations.length > 0 ? citationsInfo.join('\n\n') : 'No citations provided.'}

Assess:
1. Are citations provided?
2. Are they relevant to the answer?
3. Do they support the claims made?
4. Is the number of citations appropriate?

Provide a score from 0 (no or poor citations) to 1 (excellent citations).`,
    });

    return object;
  }

  /**
   * Run comprehensive evaluation on an agent response
   */
  async function evaluateOverall(
    query: string,
    answer: AnswerResult,
    options?: {
      expectedContext?: string;
      expectedAspects?: string[];
    },
  ): Promise<OverallEvaluation> {
    // Run all evaluations in parallel
    const [accuracy, relevance, completeness, toolUsage, citations] = await Promise.all([
      evaluateAccuracy(query, answer, options?.expectedContext),
      evaluateRelevance(query, answer),
      evaluateCompleteness(query, answer, options?.expectedAspects),
      evaluateToolUsage(query, answer),
      evaluateCitations(query, answer),
    ]);

    // Calculate overall score (weighted average)
    const overallScore =
      accuracy.score * 0.3 + // 30% weight
      relevance.score * 0.2 + // 20% weight
      completeness.score * 0.25 + // 25% weight
      toolUsage.score * 0.15 + // 15% weight
      citations.score * 0.1; // 10% weight

    return {
      overallScore,
      accuracy,
      relevance,
      completeness,
      toolUsage,
      citations,
    };
  }

  return {
    evaluateAccuracy,
    evaluateRelevance,
    evaluateCompleteness,
    evaluateToolUsage,
    evaluateCitations,
    evaluateOverall,
  };
}

/**
 * Test case definition for agent evaluation
 */
export interface AgentTestCase {
  query: string;
  description?: string;
  expectedAspects?: string[];
  expectedContext?: string;
  minAccuracyScore?: number;
  minRelevanceScore?: number;
  minCompletenessScore?: number;
  minToolUsageScore?: number;
  minCitationScore?: number;
  minOverallScore?: number;
}

/**
 * Helper to assert evaluation meets thresholds
 */
export function assertEvaluationMeetsThresholds(
  evaluation: OverallEvaluation,
  testCase: AgentTestCase,
): {
  passed: boolean;
  failures: string[];
} {
  const failures: string[] = [];

  if (testCase.minAccuracyScore !== undefined) {
    if (evaluation.accuracy.score < testCase.minAccuracyScore) {
      failures.push(
        `Accuracy score ${evaluation.accuracy.score.toFixed(2)} < ${testCase.minAccuracyScore}. Reason: ${evaluation.accuracy.reasoning}`,
      );
    }
  }

  if (testCase.minRelevanceScore !== undefined) {
    if (evaluation.relevance.score < testCase.minRelevanceScore) {
      failures.push(
        `Relevance score ${evaluation.relevance.score.toFixed(2)} < ${testCase.minRelevanceScore}. Reason: ${evaluation.relevance.reasoning}`,
      );
    }
  }

  if (testCase.minCompletenessScore !== undefined) {
    if (evaluation.completeness.score < testCase.minCompletenessScore) {
      failures.push(
        `Completeness score ${evaluation.completeness.score.toFixed(2)} < ${testCase.minCompletenessScore}. Reason: ${evaluation.completeness.reasoning}`,
      );
    }
  }

  if (testCase.minToolUsageScore !== undefined) {
    if (evaluation.toolUsage.score < testCase.minToolUsageScore) {
      failures.push(
        `Tool usage score ${evaluation.toolUsage.score.toFixed(2)} < ${testCase.minToolUsageScore}. Reason: ${evaluation.toolUsage.reasoning}`,
      );
    }
  }

  if (testCase.minCitationScore !== undefined) {
    if (evaluation.citations.score < testCase.minCitationScore) {
      failures.push(
        `Citation score ${evaluation.citations.score.toFixed(2)} < ${testCase.minCitationScore}. Reason: ${evaluation.citations.reasoning}`,
      );
    }
  }

  if (testCase.minOverallScore !== undefined) {
    if (evaluation.overallScore < testCase.minOverallScore) {
      failures.push(
        `Overall score ${evaluation.overallScore.toFixed(2)} < ${testCase.minOverallScore}`,
      );
    }
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}

