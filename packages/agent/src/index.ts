/**
 * @doc-as-knowledge/agent
 * 
 * AI SDK v5 agent for documentation retrieval with AI-powered testing
 */

export { createDocsAgent } from './createDocsAgent.js';
export type { DocsAgent, DocsAgentOptions, AnswerOptions, AnswerResult } from './types.js';

// Export evaluators for testing
export {
  createEvaluators,
  assertEvaluationMeetsThresholds,
  type EvaluatorOptions,
  type AccuracyEvaluation,
  type RelevanceEvaluation,
  type CompletenessEvaluation,
  type ToolUsageEvaluation,
  type CitationEvaluation,
  type OverallEvaluation,
  type AgentTestCase,
} from './evaluators.js';

// Export test fixtures
export { testCases, edgeCaseTests, toolEfficiencyTests, groundTruthContext } from './test-fixtures.js';
