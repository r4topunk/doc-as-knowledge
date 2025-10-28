import type { EmbeddingsProvider } from './types.js';

/**
 * OpenAI embeddings provider
 * Uses text-embedding-3-small (1536d) or text-embedding-3-large (3072d)
 */
export class OpenAIEmbeddings implements EmbeddingsProvider {
  readonly dimensions: number;
  readonly model: string;
  private apiKey: string;
  private baseURL = 'https://api.openai.com/v1';

  constructor(options: { model?: string; apiKey?: string; dimensions?: number } = {}) {
    this.model = options.model || 'text-embedding-3-small';
    this.apiKey = options.apiKey || process.env.OPENAI_API_KEY || '';

    // Default dimensions based on model
    if (options.dimensions) {
      this.dimensions = options.dimensions;
    } else {
      this.dimensions = this.model.includes('large') ? 3072 : 1536;
    }

    if (!this.apiKey) {
      throw new Error('OpenAI API key required. Set OPENAI_API_KEY environment variable.');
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
        encoding_format: 'float',
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error: ${response.status} ${error}`);
    }

    const data = (await response.json()) as { data: Array<{ embedding: number[] }> };
    return data.data.map((item) => new Float32Array(item.embedding));
  }

  async warmup(): Promise<void> {
    // Test with a small embedding
    await this.embed('test');
    console.error(`[OpenAI] Warmed up with model ${this.model} (${this.dimensions}d)`);
  }
}
