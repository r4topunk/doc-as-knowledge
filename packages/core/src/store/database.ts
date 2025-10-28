import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { StoreConfig, VectorExtension } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Database wrapper with sqlite-vec support
 */
export class DocStore {
  private db: Database.Database;
  private config: StoreConfig;

  constructor(config: StoreConfig) {
    this.config = config;
    this.db = new Database(config.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    this.loadVectorExtension();
    this.migrate();
  }

  private loadVectorExtension() {
    try {
      // Find and load sqlite-vec extension
      // sqlite-vec 0.1.x provides platform-specific precompiled binaries
      const platform = process.platform;
      const arch = process.arch;

      // Determine platform-specific package name
      let platformPkg = '';
      if (platform === 'darwin' && arch === 'arm64') {
        platformPkg = 'sqlite-vec-darwin-arm64';
      } else if (platform === 'darwin' && arch === 'x64') {
        platformPkg = 'sqlite-vec-darwin-x64';
      } else if (platform === 'linux' && arch === 'x64') {
        platformPkg = 'sqlite-vec-linux-x64';
      } else if (platform === 'linux' && arch === 'arm64') {
        platformPkg = 'sqlite-vec-linux-arm64';
      } else if (platform === 'win32') {
        platformPkg = 'sqlite-vec-windows-x64';
      }

      // Try to find the extension
      const vecExtPaths = [
        join(process.cwd(), 'node_modules', `.pnpm/${platformPkg}@0.1.6/node_modules/${platformPkg}/vec0`),
        join(process.cwd(), 'node_modules', platformPkg, 'vec0'),
      ];

      let loaded = false;
      for (const extPath of vecExtPaths) {
        try {
          this.db.loadExtension(extPath);
          console.log(`[DB] Loaded sqlite-vec extension from: ${extPath}`);
          loaded = true;
          break;
        } catch {
          // Try next path
        }
      }

      if (!loaded) {
        throw new Error(`Could not find sqlite-vec extension for ${platform}-${arch}`);
      }
    } catch (error) {
      console.error('[DB] Failed to load vector extension:', error);
      throw error;
    }
  }

  private migrate() {
    console.log('[DB] Running migrations...');

    // Read and execute main schema
    const schemaSQL = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
    this.db.exec(schemaSQL);

    // Create vector table with dynamic dimensions
    // sqlite-vec syntax: CREATE VIRTUAL TABLE ... USING vec0(embedding float[N])
    const createVectorTable = `
      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_vec USING vec0(
        embedding FLOAT[${this.config.embeddingDimensions}]
      );
    `;

    try {
      this.db.exec(createVectorTable);
      console.log(`[DB] Vector table created with ${this.config.embeddingDimensions} dimensions`);
    } catch (error) {
      console.error('[DB] Failed to create vector table:', error);
      console.error('[DB] Make sure sqlite-vec extension is properly installed');
      console.error('[DB] Run: pnpm rebuild better-sqlite3');
      throw new Error('Failed to initialize vector support. See logs above.');
    }

    console.log('[DB] Migrations complete');
  }

  /**
   * Get the underlying database instance
   */
  getDB(): Database.Database {
    return this.db;
  }

  /**
   * Insert a vector embedding
   * sqlite-vec uses rowid as the identifier
   */
  insertVector(chunkId: number, embedding: Float32Array): void {
    // For vec0 tables, we insert with explicit rowid using REPLACE
    // This allows us to use chunk_id as the rowid for easy lookups
    const stmt = this.db.prepare(`
      REPLACE INTO chunks_vec (rowid, embedding)
      VALUES (?, ?)
    `);

    // Convert Float32Array to Buffer for sqlite-vec
    // sqlite-vec expects raw bytes in little-endian format
    const buffer = Buffer.from(embedding.buffer);

    try {
      stmt.run(chunkId, buffer);
    } catch (error) {
      console.error(`[DB] Failed to insert vector for chunk ${chunkId}:`, error);
      // Try alternative: just insert embedding and let rowid auto-assign
      const fallbackStmt = this.db.prepare(`INSERT INTO chunks_vec (embedding) VALUES (?)`);
      fallbackStmt.run(buffer);
    }
  }

  /**
   * Search vectors using cosine similarity
   * Returns chunk IDs sorted by similarity (closest first)
   */
  searchVectors(queryEmbedding: Float32Array, k: number): Array<{ chunk_id: number; distance: number }> {
    const buffer = Buffer.from(queryEmbedding.buffer);

    const stmt = this.db.prepare(`
      SELECT
        rowid as chunk_id,
        distance
      FROM chunks_vec
      WHERE embedding MATCH vec_f32(?)
        AND k = ?
      ORDER BY distance ASC
    `);

    const results = stmt.all(buffer, k) as Array<{ chunk_id: number; distance: number }>;
    return results;
  }

  /**
   * Full-text search using FTS5 (BM25)
   */
  searchFTS(query: string, k: number): Array<{ chunk_id: number; rank: number }> {
    const stmt = this.db.prepare(`
      SELECT
        rowid as chunk_id,
        rank as rank
      FROM chunks_fts
      WHERE chunks_fts MATCH ?
      ORDER BY rank
      LIMIT ?
    `);

    const results = stmt.all(query, k) as Array<{ chunk_id: number; rank: number }>;
    return results;
  }

  /**
   * Rebuild FTS5 index
   */
  rebuildFTS(): void {
    this.db.exec("INSERT INTO chunks_fts(chunks_fts) VALUES('rebuild')");
    console.log('[DB] FTS5 index rebuilt');
  }

  /**
   * Close database connection
   */
  close(): void {
    this.db.close();
  }

  /**
   * Get database statistics
   */
  getStats() {
    const stats = this.db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM documents) as document_count,
        (SELECT COUNT(*) FROM chunks) as chunk_count,
        (SELECT COUNT(*) FROM chunks_vec) as vector_count,
        (SELECT COUNT(*) FROM nodes) as node_count,
        (SELECT COUNT(*) FROM edges) as edge_count,
        (SELECT COUNT(*) FROM interactions) as interaction_count
    `).get();

    return stats;
  }
}

/**
 * Create a new database instance with default config
 */
export function createStore(config?: Partial<StoreConfig>): DocStore {
  const defaults: StoreConfig = {
    dbPath: join(process.cwd(), 'data/sqlite/docs.db'),
    vectorExtension: 'sqlite-vec',
    embeddingDimensions: 384, // Default for all-MiniLM-L6-v2
  };

  return new DocStore({ ...defaults, ...config });
}
