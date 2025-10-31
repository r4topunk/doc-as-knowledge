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
  // Tool usage metadata (for debugging/analysis)
  _toolCalls?: {
    fetch_context: number;
    graph_expand: number;
    fetch_chunks: number;
    total: number;
  };
  _fetch_chunks_details?: Array<{
    chunk_ids: number[];
    include_neighbors: boolean;
    totalFetched: number;
  }>;
}

export interface DocsAgent {
  answer(options: AnswerOptions): Promise<AnswerResult>;
}


