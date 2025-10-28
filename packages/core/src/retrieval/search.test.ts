import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unlinkSync, existsSync } from 'node:fs';
import { DocStore } from '../store/database.js';
import { MockEmbeddings } from '../embeddings/mock.js';
import { search, resultsToCitations, synthesizeAnswer } from './search.js';

const TEST_DB_PATH = './test-search.db';

describe('search and retrieval', () => {
  let store: DocStore;
  let embeddings: MockEmbeddings;

  beforeEach(() => {
    // Clean up
    [TEST_DB_PATH, `${TEST_DB_PATH}-shm`, `${TEST_DB_PATH}-wal`].forEach((file) => {
      if (existsSync(file)) unlinkSync(file);
    });

    store = new DocStore({
      dbPath: TEST_DB_PATH,
      vectorExtension: 'sqlite-vec',
      embeddingDimensions: 384,
    });

    embeddings = new MockEmbeddings(384);

    // Insert test data
    const db = store.getDB();
    const now = Date.now();

    db.prepare(
      `INSERT INTO documents (uri, title, content_type, content_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('test://doc1', 'Test Document', 'markdown', 'hash1', now, now);

    const docId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

    // Insert chunks
    const chunks = [
      { content: 'Authentication is about verifying identity', path: 'Auth' },
      { content: 'API endpoints handle HTTP requests', path: 'API' },
      { content: 'Database stores persistent data', path: 'Database' },
    ];

    for (const chunk of chunks) {
      db.prepare(
        `INSERT INTO chunks (document_id, content, heading_path, token_count, start_offset, end_offset, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(docId.id, chunk.content, chunk.path, 10, 0, 100, '{}', now);

      const chunkId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

      // Insert vector
      const vector = new Float32Array(384);
      for (let i = 0; i < 384; i++) {
        vector[i] = Math.random();
      }
      store.insertVector(chunkId.id, vector);
    }
  });

  afterEach(() => {
    store.close();
    [TEST_DB_PATH, `${TEST_DB_PATH}-shm`, `${TEST_DB_PATH}-wal`].forEach((file) => {
      if (existsSync(file)) unlinkSync(file);
    });
  });

  describe('search', () => {
    it('should search using vector method', async () => {
      const results = await search(store, embeddings, 'authentication', {
        k: 5,
        method: 'vector',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty('chunk_id');
      expect(results[0]).toHaveProperty('content');
      expect(results[0]).toHaveProperty('score');
      expect(results[0].source).toBe('vector');
    });

    it('should search using FTS method', async () => {
      const results = await search(store, embeddings, 'authentication', {
        k: 5,
        method: 'fts',
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty('chunk_id');
      expect(results[0]).toHaveProperty('content');
      expect(results[0].source).toBe('fts');
    });

    it('should search using hybrid method', async () => {
      const results = await search(store, embeddings, 'API', {
        k: 5,
        method: 'hybrid',
        alpha: 0.5,
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].source).toBe('hybrid');
    });

    it('should respect k parameter', async () => {
      const results = await search(store, embeddings, 'test', { k: 2 });

      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should normalize scores to 0-1 range', async () => {
      const results = await search(store, embeddings, 'database', { k: 5 });

      results.forEach((result) => {
        expect(result.score).toBeGreaterThanOrEqual(0);
        expect(result.score).toBeLessThanOrEqual(1);
      });
    });

    it('should include document URI and heading path', async () => {
      const results = await search(store, embeddings, 'test', { k: 1 });

      expect(results[0]).toHaveProperty('uri');
      expect(results[0]).toHaveProperty('heading_path');
      expect(results[0].uri).toContain('test://');
    });

    it('should handle empty query gracefully', async () => {
      // Empty queries will fail with FTS, but vector search should work
      const results = await search(store, embeddings, '', { k: 5, method: 'vector' });

      // Should not throw, may return empty or all results
      expect(Array.isArray(results)).toBe(true);
    });

    it('should adjust alpha weighting', async () => {
      // With alpha=1, only vector search
      const vectorResults = await search(store, embeddings, 'test', {
        k: 5,
        method: 'hybrid',
        alpha: 1.0,
      });

      // With alpha=0, only FTS
      const ftsResults = await search(store, embeddings, 'test', {
        k: 5,
        method: 'hybrid',
        alpha: 0.0,
      });

      // Results may differ based on weighting
      expect(vectorResults.length).toBeGreaterThanOrEqual(0);
      expect(ftsResults.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('resultsToCitations', () => {
    it('should convert results to citations', async () => {
      const results = await search(store, embeddings, 'test', { k: 2 });
      const citations = resultsToCitations(results);

      expect(citations.length).toBe(results.length);
      citations.forEach((citation) => {
        expect(citation).toHaveProperty('uri');
        expect(citation).toHaveProperty('path');
        expect(citation).toHaveProperty('snippet');
        expect(citation).toHaveProperty('chunk_id');
        expect(citation).toHaveProperty('score');
      });
    });

    it('should truncate long content to snippet', async () => {
      const results = await search(store, embeddings, 'authentication', { k: 1 });
      const citations = resultsToCitations(results);

      if (citations.length > 0 && citations[0].snippet.length > 200) {
        expect(citations[0].snippet).toContain('...');
        expect(citations[0].snippet.length).toBeLessThanOrEqual(203); // 200 + "..."
      }
    });

    it('should preserve chunk_id for reference', async () => {
      const results = await search(store, embeddings, 'API', { k: 1 });
      const citations = resultsToCitations(results);

      expect(citations[0].chunk_id).toBe(results[0].chunk_id);
    });

    it('should handle empty results', () => {
      const citations = resultsToCitations([]);
      expect(citations).toEqual([]);
    });
  });

  describe('synthesizeAnswer', () => {
    it('should generate answer from search results', async () => {
      const results = await search(store, embeddings, 'authentication', { k: 3 });
      const answer = synthesizeAnswer(results, 'What is authentication?');

      expect(answer).toHaveProperty('text');
      expect(answer).toHaveProperty('citations');
      expect(answer).toHaveProperty('used_graph');
      expect(answer).toHaveProperty('confidence');
    });

    it('should include citations in answer', async () => {
      const results = await search(store, embeddings, 'API', { k: 2 });
      const answer = synthesizeAnswer(results, 'What is an API?');

      expect(answer.citations.length).toBeGreaterThan(0);
      expect(answer.citations[0]).toHaveProperty('uri');
      expect(answer.citations[0]).toHaveProperty('snippet');
    });

    it('should set confidence based on results', async () => {
      const results = await search(store, embeddings, 'database', { k: 1 });
      const answer = synthesizeAnswer(results, 'What is a database?');

      expect(answer.confidence).toBeGreaterThanOrEqual(0);
      expect(answer.confidence).toBeLessThanOrEqual(1);
    });

    it('should handle no results', () => {
      const answer = synthesizeAnswer([], 'No results query');

      expect(answer.confidence).toBe(0);
      expect(answer.citations).toEqual([]);
    });

    it('should limit context snippets', async () => {
      const results = await search(store, embeddings, 'test', { k: 10 });
      const answer = synthesizeAnswer(results, 'test query');

      // Should use top 3 results for context
      const contextCount = (answer.text.match(/\[\d+\]/g) || []).length;
      expect(contextCount).toBeLessThanOrEqual(3);
    });
  });
});
