import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unlinkSync, existsSync } from 'node:fs';
import { DocStore } from './database.js';

const TEST_DB_PATH = './test-docs.db';

describe('DocStore', () => {
  let store: DocStore;

  beforeEach(() => {
    // Clean up any existing test database
    if (existsSync(TEST_DB_PATH)) {
      unlinkSync(TEST_DB_PATH);
    }
    if (existsSync(`${TEST_DB_PATH}-shm`)) {
      unlinkSync(`${TEST_DB_PATH}-shm`);
    }
    if (existsSync(`${TEST_DB_PATH}-wal`)) {
      unlinkSync(`${TEST_DB_PATH}-wal`);
    }

    store = new DocStore({
      dbPath: TEST_DB_PATH,
      vectorExtension: 'sqlite-vec',
      embeddingDimensions: 1536,
    });
  });

  afterEach(() => {
    store.close();

    // Clean up test database
    if (existsSync(TEST_DB_PATH)) {
      unlinkSync(TEST_DB_PATH);
    }
    if (existsSync(`${TEST_DB_PATH}-shm`)) {
      unlinkSync(`${TEST_DB_PATH}-shm`);
    }
    if (existsSync(`${TEST_DB_PATH}-wal`)) {
      unlinkSync(`${TEST_DB_PATH}-wal`);
    }
  });

  describe('initialization', () => {
    it('should create database file', () => {
      expect(existsSync(TEST_DB_PATH)).toBe(true);
    });

    it('should create all tables', () => {
      const db = store.getDB();
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>;

      const tableNames = tables.map((t) => t.name);
      expect(tableNames).toContain('documents');
      expect(tableNames).toContain('chunks');
      expect(tableNames).toContain('chunks_fts');
      expect(tableNames).toContain('chunks_vec');
      expect(tableNames).toContain('nodes');
      expect(tableNames).toContain('edges');
      expect(tableNames).toContain('interactions');
      expect(tableNames).toContain('saved_searches');
      expect(tableNames).toContain('quotas');
    });

    it('should enable WAL mode', () => {
      const db = store.getDB();
      const result = db.prepare('PRAGMA journal_mode').get() as { journal_mode: string };
      expect(result.journal_mode).toBe('wal');
    });

    it('should enable foreign keys', () => {
      const db = store.getDB();
      const result = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      expect(result.foreign_keys).toBe(1);
    });
  });

  describe('vector operations', () => {
    it('should insert vectors', () => {
      const db = store.getDB();

      // Insert a test chunk first
      db.prepare(
        `INSERT INTO documents (uri, title, content_type, content_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('test://doc', 'Test', 'markdown', 'hash123', Date.now(), Date.now());

      const docId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

      db.prepare(
        `INSERT INTO chunks (document_id, content, heading_path, token_count, start_offset, end_offset, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(docId.id, 'test content', 'Test', 10, 0, 100, '{}', Date.now());

      const chunkId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

      // Insert vector
      const embedding = new Float32Array(1536).fill(0.1);
      expect(() => store.insertVector(chunkId.id, embedding)).not.toThrow();

      // Verify insertion
      const count = db.prepare('SELECT COUNT(*) as count FROM chunks_vec').get() as { count: number };
      expect(count.count).toBe(1);
    });

    it('should search vectors', () => {
      const db = store.getDB();

      // Setup: insert document, chunk, and vector
      db.prepare(
        `INSERT INTO documents (uri, title, content_type, content_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('test://doc', 'Test', 'markdown', 'hash123', Date.now(), Date.now());

      const docId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

      db.prepare(
        `INSERT INTO chunks (document_id, content, heading_path, token_count, start_offset, end_offset, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(docId.id, 'test content', 'Test', 10, 0, 100, '{}', Date.now());

      const chunkId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

      const embedding = new Float32Array(1536).fill(0.5);
      store.insertVector(chunkId.id, embedding);

      // Search with similar vector
      const queryEmbedding = new Float32Array(1536).fill(0.5);
      const results = store.searchVectors(queryEmbedding, 5);

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty('chunk_id');
      expect(results[0]).toHaveProperty('distance');
    });
  });

  describe('FTS operations', () => {
    it('should search with FTS5', () => {
      const db = store.getDB();

      // Insert test data
      db.prepare(
        `INSERT INTO documents (uri, title, content_type, content_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('test://doc', 'Test', 'markdown', 'hash123', Date.now(), Date.now());

      const docId = db.prepare('SELECT last_insert_rowid() as id').get() as { id: number };

      db.prepare(
        `INSERT INTO chunks (document_id, content, heading_path, token_count, start_offset, end_offset, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(docId.id, 'test authentication content', 'Test > Auth', 10, 0, 100, '{}', Date.now());

      // Search
      const results = store.searchFTS('authentication', 5);

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty('chunk_id');
      expect(results[0]).toHaveProperty('rank');
    });

    it('should rebuild FTS index', () => {
      expect(() => store.rebuildFTS()).not.toThrow();
    });
  });

  describe('statistics', () => {
    it('should return database statistics', () => {
      const stats = store.getStats();

      expect(stats).toHaveProperty('document_count');
      expect(stats).toHaveProperty('chunk_count');
      expect(stats).toHaveProperty('vector_count');
      expect(stats).toHaveProperty('node_count');
      expect(stats).toHaveProperty('edge_count');
      expect(stats).toHaveProperty('interaction_count');
    });

    it('should show zero counts for empty database', () => {
      const stats = store.getStats() as {
        document_count: number;
        chunk_count: number;
        vector_count: number;
        node_count: number;
        edge_count: number;
        interaction_count: number;
      };

      expect(stats.document_count).toBe(0);
      expect(stats.chunk_count).toBe(0);
      expect(stats.vector_count).toBe(0);
      expect(stats.node_count).toBe(0);
      expect(stats.edge_count).toBe(0);
      expect(stats.interaction_count).toBe(0);
    });
  });
});
