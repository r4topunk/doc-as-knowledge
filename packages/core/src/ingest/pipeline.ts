import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, basename } from 'node:path';
import { createHash } from 'node:crypto';
import type { DocStore } from '../store/database.js';
import type { EmbeddingsProvider } from '../embeddings/types.js';
import { splitMarkdown, extractTitle } from './markdown-splitter.js';

export interface IngestOptions {
  batchSize?: number;
  skipExisting?: boolean;
  verbose?: boolean;
}

export interface IngestStats {
  filesProcessed: number;
  filesSkipped: number;
  documentsCreated: number;
  chunksCreated: number;
  vectorsCreated: number;
  errors: Array<{ file: string; error: string }>;
}

/**
 * Calculate SHA-256 hash of content
 */
function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Recursively find all markdown files in a directory
 */
function findMarkdownFiles(dir: string, baseDir: string = dir): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      files.push(...findMarkdownFiles(fullPath, baseDir));
    } else if (stat.isFile() && /\.(md|mdx|txt)$/i.test(entry)) {
      files.push(relative(baseDir, fullPath));
    }
  }

  return files;
}

/**
 * Ingest markdown documents from a directory
 */
export async function ingestDocuments(
  store: DocStore,
  embeddings: EmbeddingsProvider,
  sourceDir: string,
  options: IngestOptions = {},
): Promise<IngestStats> {
  const { batchSize = 10, skipExisting = true, verbose = false } = options;

  const stats: IngestStats = {
    filesProcessed: 0,
    filesSkipped: 0,
    documentsCreated: 0,
    chunksCreated: 0,
    vectorsCreated: 0,
    errors: [],
  };

  const db = store.getDB();

  // Find all markdown files
  const files = findMarkdownFiles(sourceDir, sourceDir);
  if (verbose) {
    console.log(`[Ingest] Found ${files.length} markdown files`);
  }

  // Prepare statements
  const checkDocStmt = db.prepare('SELECT id, content_hash FROM documents WHERE uri = ?');
  const insertDocStmt = db.prepare(`
    INSERT INTO documents (uri, title, content_type, content_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertChunkStmt = db.prepare(`
    INSERT INTO chunks (document_id, content, heading_path, token_count, start_offset, end_offset, metadata, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Process files in batches
  for (let i = 0; i < files.length; i += batchSize) {
    const batch = files.slice(i, i + batchSize);

    for (const file of batch) {
      try {
        const fullPath = join(sourceDir, file);
        const content = readFileSync(fullPath, 'utf-8');
        const hash = hashContent(content);
        const uri = `file://${file}`;

        // Check if document exists and hasn't changed
        const existing = checkDocStmt.get(uri) as { id: number; content_hash: string } | undefined;

        if (existing && existing.content_hash === hash && skipExisting) {
          stats.filesSkipped++;
          if (verbose) {
            console.log(`[Ingest] Skipped (unchanged): ${file}`);
          }
          continue;
        }

        // Extract title and metadata
        const title = extractTitle(content, basename(file, '.md'));
        const contentType = file.endsWith('.mdx') ? 'mdx' : file.endsWith('.txt') ? 'txt' : 'markdown';
        const now = Date.now();

        // Insert or update document
        const docResult = insertDocStmt.run(uri, title, contentType, hash, now, now);
        const documentId = docResult.lastInsertRowid as number;
        stats.documentsCreated++;

        if (verbose) {
          console.log(`[Ingest] Processing: ${file}`);
        }

        // Split into chunks
        const chunks = splitMarkdown(content);

        // Prepare texts for batch embedding
        const chunkTexts = chunks.map((c) => c.content);

        if (verbose) {
          console.log(`[Ingest]   → ${chunks.length} chunks`);
        }

        // Generate embeddings in batch
        const embeddings_batch = await embeddings.embedBatch(chunkTexts);

        // Insert chunks and vectors
        for (let j = 0; j < chunks.length; j++) {
          const chunk = chunks[j];
          const embedding = embeddings_batch[j];

          const chunkResult = insertChunkStmt.run(
            documentId,
            chunk.content,
            chunk.headingPath,
            chunk.tokenCount,
            chunk.startOffset,
            chunk.endOffset,
            JSON.stringify(chunk.metadata),
            now,
          );

          const chunkId = chunkResult.lastInsertRowid as number;

          // Insert vector
          store.insertVector(chunkId, embedding);

          stats.chunksCreated++;
          stats.vectorsCreated++;
        }

        stats.filesProcessed++;
      } catch (error) {
        stats.errors.push({
          file,
          error: error instanceof Error ? error.message : String(error),
        });

        if (verbose) {
          console.error(`[Ingest] Error processing ${file}:`, error);
        }
      }
    }

    if (verbose && i + batchSize < files.length) {
      console.log(`[Ingest] Progress: ${Math.min(i + batchSize, files.length)}/${files.length} files`);
    }
  }

  return stats;
}
