import type { EmbeddingsProvider } from './types.js';

/**
 * Jina AI embeddings provider
 * Uses jina-embeddings-v3 or jina-embeddings-v2-base-en
 */
export class JinaEmbeddings implements EmbeddingsProvider {
  readonly dimensions: number;
  readonly model: string;
  private apiKey: string;
  private baseURL = 'https://api.jina.ai/v1';

  constructor(options: { model?: string; apiKey?: string; dimensions?: number } = {}) {
    this.model = options.model || 'jina-embeddings-v3';
    this.apiKey = options.apiKey || process.env.JINA_API_KEY || '';

    // Jina v3 supports variable dimensions (default 1024)
    // Jina v2-base-en is 768 dimensions
    if (options.dimensions) {
      this.dimensions = options.dimensions;
    } else {
      this.dimensions = this.model.includes('v3') ? 1024 : 768;
    }

    if (!this.apiKey) {
      throw new Error('Jina API key required. Set JINA_API_KEY environment variable.');
    }
  }

  async embed(text: string): Promise<Float32Array> {
    const result = await this.embedBatch([text]);
    return result[0];
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    const response = await fetch(`${this.baseURL}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: texts,
        encoding_type: 'float',
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Jina API error: ${response.status} ${error}`);
    }

    const data = (await response.json()) as { data: Array<{ embedding: number[] }> };
    return data.data.map((item) => new Float32Array(item.embedding));
  }

  async warmup(): Promise<void> {
    // Test with a small embedding
    await this.embed('test');
    console.error(`[Jina] Warmed up with model ${this.model} (${this.dimensions}d)`);
  }
}
