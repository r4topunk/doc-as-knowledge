export * from './types.js';
export { OpenAIEmbeddings } from './openai.js';
export { JinaEmbeddings } from './jina.js';
export { MockEmbeddings } from './mock.js';

import type { EmbeddingsProvider, EmbeddingsConfig } from './types.js';
import { OpenAIEmbeddings } from './openai.js';
import { JinaEmbeddings } from './jina.js';
import { MockEmbeddings } from './mock.js';

/**
 * Create embeddings provider from config
 */
export function createEmbeddingsProvider(config: EmbeddingsConfig): EmbeddingsProvider {
  switch (config.provider) {
    case 'openai':
      return new OpenAIEmbeddings({
        model: config.model,
        apiKey: config.apiKey,
        dimensions: config.dimensions,
      });

    case 'jina':
      return new JinaEmbeddings({
        model: config.model,
        apiKey: config.apiKey,
        dimensions: config.dimensions,
      });

    case 'mock':
      return new MockEmbeddings(config.dimensions || 384);

    case 'transformers':
      throw new Error('Transformers.js provider not yet implemented. Use openai, jina, or mock.');

    default:
      throw new Error(`Unknown embeddings provider: ${config.provider}`);
  }
}
