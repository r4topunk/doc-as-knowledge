import type { DocStore } from '@doc-as-knowledge/core';
import type { Citation } from '@doc-as-knowledge/core';

export interface DocsAgentOptions {
  store: DocStore;
  openaiApiKey: string;
  model?: string;
  maxContextChars?: number;
}

export interface AnswerOptions {
  query: string;
  k?: number;
  maxSteps?: number;
}

export interface AnswerResult {
  text: string;
  citations: Citation[];
  used_graph: any[];
  confidence: number;
}

export interface DocsAgent {
  answer(options: AnswerOptions): Promise<AnswerResult>;
}


