import type { DocStore } from '../store/database.js';
import type { EmbeddingsProvider } from '../embeddings/types.js';
import type { SearchResult, Citation, Answer } from '../store/types.js';

export interface SearchOptions {
  k?: number;
  method?: 'vector' | 'fts' | 'hybrid';
  alpha?: number; // Weighting for hybrid: 0=only FTS, 1=only vector
}

/**
 * Normalize scores to 0-1 range
 */
function normalizeScores(results: Array<{ score: number }>): void {
  if (results.length === 0) return;

  const minScore = Math.min(...results.map((r) => r.score));
  const maxScore = Math.max(...results.map((r) => r.score));
  const range = maxScore - minScore;

  if (range === 0) {
    results.forEach((r) => (r.score = 1));
    return;
  }

  results.forEach((r) => {
    r.score = (r.score - minScore) / range;
  });
}

/**
 * Search using vector similarity
 */
async function searchVector(
  store: DocStore,
  embeddings: EmbeddingsProvider,
  query: string,
  k: number,
): Promise<SearchResult[]> {
  // Handle empty queries
  if (!query || query.trim().length === 0) {
    return [];
  }

  const db = store.getDB();

  // Generate query embedding
  const queryEmbedding = await embeddings.embed(query);

  // Search vectors
  const vectorResults = store.searchVectors(queryEmbedding, k);

  // Fetch chunk details
  const stmt = db.prepare(`
    SELECT
      c.id as chunk_id,
      c.document_id,
      d.uri,
      c.heading_path,
      c.content
    FROM chunks c
    JOIN documents d ON c.document_id = d.id
    WHERE c.id = ?
  `);

  const results: SearchResult[] = vectorResults.map((vr) => {
    const chunk = stmt.get(vr.chunk_id) as {
      chunk_id: number;
      document_id: number;
      uri: string;
      heading_path: string;
      content: string;
    };

    return {
      ...chunk,
      score: 1 - vr.distance, // Convert distance to similarity
      source: 'vector' as const,
    };
  });

  normalizeScores(results);
  return results;
}

/**
 * Search using FTS5 (BM25)
 */
function searchFTS(store: DocStore, query: string, k: number): SearchResult[] {
  const db = store.getDB();

  const results = store.searchFTS(query, k);

  // Fetch chunk details
  const stmt = db.prepare(`
    SELECT
      c.id as chunk_id,
      c.document_id,
      d.uri,
      c.heading_path,
      c.content
    FROM chunks c
    JOIN documents d ON c.document_id = d.id
    WHERE c.id = ?
  `);

  const searchResults: SearchResult[] = results.map((fts) => {
    const chunk = stmt.get(fts.chunk_id) as {
      chunk_id: number;
      document_id: number;
      uri: string;
      heading_path: string;
      content: string;
    };

    return {
      ...chunk,
      score: -fts.rank, // FTS5 rank is negative (lower is better), invert it
      source: 'fts' as const,
    };
  });

  normalizeScores(searchResults);
  return searchResults;
}

/**
 * Hybrid search combining vector and FTS
 */
async function searchHybrid(
  store: DocStore,
  embeddings: EmbeddingsProvider,
  query: string,
  k: number,
  alpha = 0.5, // 0.5 = equal weight
): Promise<SearchResult[]> {
  // Run both searches
  const [vectorResults, ftsResults] = await Promise.all([
    searchVector(store, embeddings, query, k),
    searchFTS(store, query, k),
  ]);

  // Merge results by chunk_id
  const merged = new Map<number, SearchResult>();

  for (const result of vectorResults) {
    merged.set(result.chunk_id, {
      ...result,
      score: alpha * result.score,
      source: 'hybrid',
    });
  }

  for (const result of ftsResults) {
    const existing = merged.get(result.chunk_id);
    if (existing) {
      existing.score += (1 - alpha) * result.score;
    } else {
      merged.set(result.chunk_id, {
        ...result,
        score: (1 - alpha) * result.score,
        source: 'hybrid',
      });
    }
  }

  // Sort by combined score and take top-k
  const combined = Array.from(merged.values()).sort((a, b) => b.score - a.score).slice(0, k);

  return combined;
}

/**
 * Main search function
 */
export async function search(
  store: DocStore,
  embeddings: EmbeddingsProvider,
  query: string,
  options: SearchOptions = {},
): Promise<SearchResult[]> {
  const { k = 5, method = 'hybrid', alpha = 0.5 } = options;

  switch (method) {
    case 'vector':
      return searchVector(store, embeddings, query, k);

    case 'fts':
      return searchFTS(store, query, k);

    case 'hybrid':
      return searchHybrid(store, embeddings, query, k, alpha);

    default:
      throw new Error(`Unknown search method: ${method}`);
  }
}

/**
 * Convert search results to citations
 */
export function resultsToCitations(results: SearchResult[]): Citation[] {
  return results.map((r) => ({
    uri: r.uri,
    path: r.heading_path,
    snippet: r.content.slice(0, 200) + (r.content.length > 200 ? '...' : ''),
    chunk_id: r.chunk_id,
    score: r.score,
  }));
}

/**
 * Generate answer from search results
 * This is a simple placeholder - in production you'd call an LLM
 */
export function synthesizeAnswer(results: SearchResult[], query: string): Answer {
  const citations = resultsToCitations(results);

  if (results.length === 0) {
    return {
      text: 'No relevant documentation found for your query. Please try rephrasing or using different keywords.',
      citations: [],
      used_graph: [],
      confidence: 0,
    };
  }

  // Extract the most relevant content with better formatting
  const topResults = results.slice(0, 3);
  const contextSnippets = topResults.map((r, i) => {
    const snippet = r.content.slice(0, 300);
    const path = r.heading_path !== 'Root' ? ` (${r.heading_path})` : '';
    return `[${i + 1}] ${snippet}...${path}`;
  });

  const text = [
    `Found ${results.length} relevant section${results.length > 1 ? 's' : ''} in the documentation:`,
    '',
    ...contextSnippets,
    '',
    'See citations below for complete details and source locations.',
  ].join('\n');

  return {
    text,
    citations,
    used_graph: [], // Graph integration ready for LLM-based expansion
    confidence: Math.min(results[0].score, 1),
  };
}
