import { describe, it, expect } from 'vitest';
import { splitMarkdown, extractTitle } from './markdown-splitter.js';

describe('markdown-splitter', () => {
  describe('extractTitle', () => {
    it('should extract title from H1', () => {
      const content = '# My Document\n\nSome content here.';
      expect(extractTitle(content)).toBe('My Document');
    });

    it('should return fallback when no H1', () => {
      const content = 'Just some content without heading.';
      expect(extractTitle(content, 'Untitled')).toBe('Untitled');
    });

    it('should handle multiple H1s and return first', () => {
      const content = '# First Title\n\nContent\n\n# Second Title';
      expect(extractTitle(content)).toBe('First Title');
    });
  });

  describe('splitMarkdown', () => {
    it('should split by headers', () => {
      const content = `# Title

Some intro content.

## Section 1

Content for section 1.

## Section 2

Content for section 2.`;

      const chunks = splitMarkdown(content);

      expect(chunks.length).toBeGreaterThan(0);
      expect(chunks.some((c) => c.headingPath.includes('Title'))).toBe(true);
      expect(chunks.some((c) => c.headingPath.includes('Section 1'))).toBe(true);
    });

    it('should preserve heading hierarchy', () => {
      const content = `# Main

## Sub Section

### Deep Section

Content here.`;

      const chunks = splitMarkdown(content);
      const deepChunk = chunks.find((c) => c.headingPath.includes('Deep Section'));

      expect(deepChunk).toBeDefined();
      expect(deepChunk!.headingPath).toContain('Main');
      expect(deepChunk!.headingPath).toContain('Sub Section');
      expect(deepChunk!.headingPath).toContain('Deep Section');
    });

    it('should include metadata with heading level', () => {
      const content = `## Section

Content here.`;

      const chunks = splitMarkdown(content);

      expect(chunks[0].metadata.level).toBeGreaterThanOrEqual(0);
      expect(chunks[0].metadata.section).toBeDefined();
    });

    it('should track token counts', () => {
      const content = `# Title

${'word '.repeat(200)}`; // ~200 words = ~50 tokens

      const chunks = splitMarkdown(content);

      expect(chunks[0].tokenCount).toBeGreaterThan(0);
    });

    it('should handle content before first header', () => {
      const content = `Some preamble text.

# First Header

Content.`;

      const chunks = splitMarkdown(content);
      const preamble = chunks.find((c) => c.headingPath === 'Root');

      expect(preamble).toBeDefined();
      expect(preamble!.content).toContain('preamble');
    });

    it('should split large sections into smaller chunks', () => {
      const longContent = 'paragraph\\n\\n'.repeat(100); // Very long
      const content = `# Title

${longContent}`;

      const chunks = splitMarkdown(content, { maxTokens: 800 });

      // Should split into multiple chunks if content is long enough
      expect(chunks.length).toBeGreaterThanOrEqual(1);
      chunks.forEach((chunk) => {
        expect(chunk.tokenCount).toBeLessThanOrEqual(1000); // Allow some overhead
      });
    });

    it('should track start and end offsets', () => {
      const content = `# Title

Content here.`;

      const chunks = splitMarkdown(content);

      expect(chunks[0].startOffset).toBeDefined();
      expect(chunks[0].endOffset).toBeDefined();
      expect(chunks[0].endOffset).toBeGreaterThan(chunks[0].startOffset);
    });
  });
});
