import type { EmbeddingsProvider } from './types.js';

/**
 * Mock embeddings provider for testing
 * Generates random vectors
 */
export class MockEmbeddings implements EmbeddingsProvider {
  readonly dimensions: number;
  readonly model = 'mock-embeddings';

  constructor(dimensions = 384) {
    this.dimensions = dimensions;
  }

  async embed(text: string): Promise<Float32Array> {
    // Generate deterministic random vector based on text hash
    const hash = this.simpleHash(text);
    const vector = new Float32Array(this.dimensions);

    for (let i = 0; i < this.dimensions; i++) {
      // Use hash to seed random values
      vector[i] = (Math.sin(hash + i) + 1) / 2; // 0 to 1
    }

    // Normalize
    const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
    for (let i = 0; i < this.dimensions; i++) {
      vector[i] /= norm;
    }

    return vector;
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }

  private simpleHash(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }

  async warmup(): Promise<void> {
    console.error(`[Mock] Using mock embeddings (${this.dimensions}d)`);
  }
}
