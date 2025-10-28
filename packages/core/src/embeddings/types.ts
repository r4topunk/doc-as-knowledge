/**
 * Embeddings provider interface
 */

export interface EmbeddingsProvider {
  /**
   * Get the dimensionality of the embeddings
   */
  readonly dimensions: number;

  /**
   * Get the name/model ID of the provider
   */
  readonly model: string;

  /**
   * Embed a single text
   */
  embed(text: string): Promise<Float32Array>;

  /**
   * Embed multiple texts in batch
   */
  embedBatch(texts: string[]): Promise<Float32Array[]>;

  /**
   * Warm up the provider (e.g., load models, test API connection)
   */
  warmup?(): Promise<void>;
}

export interface EmbeddingsConfig {
  provider: 'openai' | 'jina' | 'transformers' | 'mock';
  model?: string;
  apiKey?: string;
  dimensions?: number;
}
