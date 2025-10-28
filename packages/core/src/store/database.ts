import Database from 'better-sqlite3';
import { readFileSync, mkdirSync } from 'node:fs';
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
    
    // Ensure the database directory exists
    const dbDir = dirname(config.dbPath);
    mkdirSync(dbDir, { recursive: true });
    
    this.db = new Database(config.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    this.loadVectorExtension();
    this.migrate();
  }

  private loadVectorExtension() {
    try {
      // If explicit path provided, use it
      if (this.config.vectorExtensionPath) {
        this.db.loadExtension(this.config.vectorExtensionPath);
        console.error(`[DB] Loaded sqlite-vec extension from: ${this.config.vectorExtensionPath}`);
        return;
      }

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
      // Check both project root and packages/core for monorepo support
      const vecExtPaths = [
        join(process.cwd(), 'node_modules', `.pnpm/${platformPkg}@0.1.6/node_modules/${platformPkg}/vec0`),
        join(process.cwd(), 'node_modules', platformPkg, 'vec0'),
        join(process.cwd(), '../../node_modules', `.pnpm/${platformPkg}@0.1.6/node_modules/${platformPkg}/vec0`),
        join(process.cwd(), '../../node_modules', platformPkg, 'vec0'),
        join(__dirname, '../../../node_modules', `.pnpm/${platformPkg}@0.1.6/node_modules/${platformPkg}/vec0`),
        join(__dirname, '../../../node_modules', platformPkg, 'vec0'),
      ];

      let loaded = false;
      for (const extPath of vecExtPaths) {
        try {
          this.db.loadExtension(extPath);
          console.error(`[DB] Loaded sqlite-vec extension from: ${extPath}`);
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
    console.error('[DB] Running migrations...');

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
      console.error(`[DB] Vector table created with ${this.config.embeddingDimensions} dimensions`);
    } catch (error) {
      console.error('[DB] Failed to create vector table:', error);
      console.error('[DB] Make sure sqlite-vec extension is properly installed');
      console.error('[DB] Run: pnpm rebuild better-sqlite3');
      throw new Error('Failed to initialize vector support. See logs above.');
    }

    console.error('[DB] Migrations complete');
  }

  /**
   * Get the underlying database instance
   */
  getDB(): Database.Database {
    return this.db;
  }

  /**
   * Insert a vector embedding
   * vec0 tables auto-assign rowids, so we maintain a mapping in chunk_vectors
   */
  insertVector(chunkId: number, embedding: Float32Array): void {
    // Convert Float32Array to Buffer for sqlite-vec
    // sqlite-vec expects raw bytes in little-endian format
    const buffer = Buffer.from(embedding.buffer);

    // Check if a vector already exists for this chunk
    const existingMapping = this.db.prepare(`
      SELECT vec_rowid FROM chunk_vectors WHERE chunk_id = ?
    `).get(chunkId) as { vec_rowid: number } | undefined;

    if (existingMapping) {
      // Delete existing vector and mapping
      this.db.prepare(`DELETE FROM chunks_vec WHERE rowid = ?`).run(existingMapping.vec_rowid);
      this.db.prepare(`DELETE FROM chunk_vectors WHERE chunk_id = ?`).run(chunkId);
    }

    // Insert into vec0 table (auto-assigns rowid)
    const insertStmt = this.db.prepare(`INSERT INTO chunks_vec (embedding) VALUES (?)`);
    insertStmt.run(buffer);

    // Get the auto-assigned rowid
    const vecRowId = (this.db.prepare(`SELECT last_insert_rowid() as id`).get() as { id: number }).id;

    // Store mapping
    this.db.prepare(`
      INSERT INTO chunk_vectors (chunk_id, vec_rowid) VALUES (?, ?)
    `).run(chunkId, vecRowId);
  }

  /**
   * Search vectors using cosine similarity
   * Returns chunk IDs sorted by similarity (closest first)
   */
  searchVectors(queryEmbedding: Float32Array, k: number): Array<{ chunk_id: number; distance: number }> {
    const buffer = Buffer.from(queryEmbedding.buffer);

    // First, search in chunks_vec to get vec_rowids and distances
    const vecResults = this.db.prepare(`
      SELECT
        rowid as vec_rowid,
        distance
      FROM chunks_vec
      WHERE embedding MATCH vec_f32(?)
        AND k = ?
      ORDER BY distance ASC
    `).all(buffer, k) as Array<{ vec_rowid: number; distance: number }>;

    // Map vec_rowids back to chunk_ids
    const results = vecResults.map((result) => {
      const mapping = this.db.prepare(`
        SELECT chunk_id FROM chunk_vectors WHERE vec_rowid = ?
      `).get(result.vec_rowid) as { chunk_id: number } | undefined;

      return {
        chunk_id: mapping?.chunk_id ?? 0,
        distance: result.distance,
      };
    }).filter(r => r.chunk_id !== 0);

    return results;
  }

  /**
   * Sanitize FTS5 query to avoid syntax errors
   * FTS5 has special characters that need escaping: " * ( )
   */
  private sanitizeFTSQuery(query: string): string {
    // Remove or escape FTS5 special characters
    // FTS5 special characters: " * ( ) ? ^ - : . are operators that need handling
    const sanitized = query
      .replace(/"/g, '""') // Escape double quotes
      .replace(/[()?\^\-:.]/g, '') // Remove FTS5 operator characters (including dot)
      .trim();
    
    // If the query is empty after sanitization, return a wildcard
    if (!sanitized) {
      return '*';
    }
    
    // Split into words and OR them together for better recall
    // This allows "tool calling" to match documents with either word
    const words = sanitized.split(/\s+/).filter(w => w.length > 0);
    
    if (words.length === 1) {
      // Single word: prefix match
      return `${words[0]}*`;
    } else {
      // Multiple words: OR them together with prefix matching
      return words.map(w => `${w}*`).join(' OR ');
    }
  }

  /**
   * Full-text search using FTS5 (BM25)
   */
  searchFTS(query: string, k: number): Array<{ chunk_id: number; rank: number }> {
    const sanitizedQuery = this.sanitizeFTSQuery(query);
    
    const stmt = this.db.prepare(`
      SELECT
        rowid as chunk_id,
        rank as rank
      FROM chunks_fts
      WHERE chunks_fts MATCH ?
      ORDER BY rank
      LIMIT ?
    `);

    try {
      const results = stmt.all(sanitizedQuery, k) as Array<{ chunk_id: number; rank: number }>;
      return results;
    } catch (error) {
      console.error('[DB] FTS search error:', error);
      console.error('[DB] Query:', query, '-> Sanitized:', sanitizedQuery);
      // Return empty results on error rather than crashing
      return [];
    }
  }

  /**
   * Rebuild FTS5 index
   */
  rebuildFTS(): void {
    this.db.exec("INSERT INTO chunks_fts(chunks_fts) VALUES('rebuild')");
    console.error('[DB] FTS5 index rebuilt');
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
    embeddingDimensions: 1536, // Default for OpenAI text-embedding-3-small
  };

  return new DocStore({ ...defaults, ...config });
}
