import { describe, it, expect } from 'vitest';
import { MockEmbeddings } from './mock.js';
import { createEmbeddingsProvider } from './index.js';

describe('embeddings', () => {
  describe('MockEmbeddings', () => {
    it('should create embeddings with correct dimensions', async () => {
      const embeddings = new MockEmbeddings(384);
      const vector = await embeddings.embed('test text');

      expect(vector).toBeInstanceOf(Float32Array);
      expect(vector.length).toBe(384);
    });

    it('should generate deterministic embeddings for same text', async () => {
      const embeddings = new MockEmbeddings(128);

      const vector1 = await embeddings.embed('hello world');
      const vector2 = await embeddings.embed('hello world');

      expect(vector1.length).toBe(vector2.length);
      expect(Array.from(vector1)).toEqual(Array.from(vector2));
    });

    it('should generate different embeddings for different text', async () => {
      const embeddings = new MockEmbeddings(128);

      const vector1 = await embeddings.embed('hello');
      const vector2 = await embeddings.embed('world');

      expect(Array.from(vector1)).not.toEqual(Array.from(vector2));
    });

    it('should normalize vectors', async () => {
      const embeddings = new MockEmbeddings(384);
      const vector = await embeddings.embed('test');

      // Calculate magnitude
      let magnitude = 0;
      for (let i = 0; i < vector.length; i++) {
        magnitude += vector[i] * vector[i];
      }
      magnitude = Math.sqrt(magnitude);

      // Should be approximately 1 (normalized)
      expect(magnitude).toBeCloseTo(1, 5);
    });

    it('should support batch embedding', async () => {
      const embeddings = new MockEmbeddings(256);
      const texts = ['text1', 'text2', 'text3'];

      const vectors = await embeddings.embedBatch(texts);

      expect(vectors.length).toBe(3);
      vectors.forEach((v) => {
        expect(v.length).toBe(256);
      });
    });

    it('should have correct model name', () => {
      const embeddings = new MockEmbeddings(384);
      expect(embeddings.model).toBe('mock-embeddings');
    });

    it('should report correct dimensions', () => {
      const embeddings = new MockEmbeddings(1024);
      expect(embeddings.dimensions).toBe(1024);
    });

    it('should warmup without errors', async () => {
      const embeddings = new MockEmbeddings(384);
      await expect(embeddings.warmup!()).resolves.not.toThrow();
    });
  });

  describe('createEmbeddingsProvider', () => {
    it('should create mock provider', () => {
      const provider = createEmbeddingsProvider({
        provider: 'mock',
        dimensions: 512,
      });

      expect(provider).toBeInstanceOf(MockEmbeddings);
      expect(provider.dimensions).toBe(512);
    });

    it('should throw for transformers provider (not implemented)', () => {
      expect(() =>
        createEmbeddingsProvider({
          provider: 'transformers',
        }),
      ).toThrow('not yet implemented');
    });

    it('should default to 384 dimensions for mock', () => {
      const provider = createEmbeddingsProvider({
        provider: 'mock',
      });

      expect(provider.dimensions).toBe(384);
    });
  });

  describe('vector operations', () => {
    it('should compute cosine similarity correctly', async () => {
      const embeddings = new MockEmbeddings(128);

      const v1 = await embeddings.embed('similar text');
      const v2 = await embeddings.embed('similar text');
      const v3 = await embeddings.embed('completely different');

      // Cosine similarity for identical vectors should be ~1
      let dot12 = 0;
      for (let i = 0; i < v1.length; i++) {
        dot12 += v1[i] * v2[i];
      }
      expect(dot12).toBeCloseTo(1, 5);

      // Cosine similarity for different vectors should be < 1
      let dot13 = 0;
      for (let i = 0; i < v1.length; i++) {
        dot13 += v1[i] * v3[i];
      }
      expect(dot13).toBeLessThan(0.99);
    });
  });
});
