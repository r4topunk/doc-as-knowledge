/**
 * Database schema types for doc-as-knowledge
 */

export interface Document {
  id: number;
  uri: string; // file path or URL
  title: string;
  content_type: string; // 'markdown', 'mdx', 'txt', 'pdf', 'html'
  content_hash: string; // SHA-256 of content for change detection
  created_at: number; // Unix timestamp
  updated_at: number;
}

export interface Chunk {
  id: number;
  document_id: number;
  content: string;
  heading_path: string; // e.g., "Installation > macOS > Prerequisites"
  token_count: number;
  start_offset: number; // character offset in original doc
  end_offset: number;
  metadata: string; // JSON: { level: number, section: string, ... }
  created_at: number;
}

export interface ChunkVector {
  chunk_id: number;
  embedding: Float32Array; // vector representation
}

export interface Node {
  id: number;
  key: string; // normalized unique identifier (lowercase, trimmed)
  display_name: string; // original case-sensitive name
  node_type: 'concept' | 'function' | 'class' | 'api' | 'tool' | 'other';
  frequency: number; // occurrence count across chunks
  metadata: string; // JSON: { first_seen_chunk_id, contexts: [...] }
  created_at: number;
}

export interface Edge {
  id: number;
  from_node_id: number;
  to_node_id: number;
  edge_type: 'relates_to' | 'uses' | 'extends' | 'implements' | 'requires' | 'see_also';
  weight: number; // co-occurrence strength
  metadata: string; // JSON: { chunk_ids: [...], context_snippets: [...] }
  created_at: number;
}

export interface Interaction {
  id: number;
  query: string;
  answer_text: string;
  citations: string; // JSON array of citation objects
  used_graph: string; // JSON: graph nodes/edges used
  retrieval_k: number; // k parameter used
  latency_ms: number;
  client_id: string | null;
  paid: boolean; // x402 payment status
  tx_id: string | null; // payment transaction ID
  created_at: number;
}

export interface SavedSearch {
  id: number;
  query: string;
  notes: string | null;
  result_count: number;
  last_run_at: number;
  created_at: number;
}

export interface Quota {
  id: number;
  key: string; // client_id or api_key
  remaining: number;
  quota_limit: number;
  reset_at: number; // Unix timestamp
  created_at: number;
  updated_at: number;
}

/**
 * Retrieval result types
 */
export interface Citation {
  uri: string;
  path: string; // heading_path
  snippet: string;
  chunk_id: number;
  score: number;
}

export interface GraphContext {
  node: string;
  neighbors: Array<{
    node: string;
    type: string;
  }>;
}

export interface Answer {
  text: string;
  citations: Citation[];
  used_graph: GraphContext[];
  confidence?: number;
}

/**
 * Configuration types
 */
export type VectorExtension = 'sqlite-vec' | 'sqlite-vss';

export interface StoreConfig {
  dbPath: string;
  vectorExtension: VectorExtension;
  embeddingDimensions: number;
  vectorExtensionPath?: string; // Optional explicit path to vec0 extension
}

export interface SearchResult {
  chunk_id: number;
  document_id: number;
  uri: string;
  heading_path: string;
  content: string;
  score: number;
  source: 'vector' | 'fts' | 'hybrid';
}
