/**
 * Markdown splitter with header-aware chunking
 * Preserves heading hierarchy for better citations
 * Inspired by LangChain's MarkdownHeaderTextSplitter
 */

export interface ChunkMetadata {
  level: number;
  section: string;
  headers: Record<string, string>; // h1, h2, h3, etc.
}

export interface SplitChunk {
  content: string;
  headingPath: string; // "Installation > macOS > Prerequisites"
  metadata: ChunkMetadata;
  startOffset: number;
  endOffset: number;
  tokenCount: number;
}

interface HeaderContext {
  level: number;
  text: string;
  offset: number;
}

/**
 * Estimate token count (rough approximation)
 * GPT-style: ~1 token per 4 characters for English
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Parse markdown headers and their levels
 */
function parseHeaders(content: string): Array<{ level: number; text: string; offset: number }> {
  const headers: Array<{ level: number; text: string; offset: number }> = [];
  const lines = content.split('\n');
  let currentOffset = 0;

  for (const line of lines) {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) {
      headers.push({
        level: match[1].length,
        text: match[2].trim(),
        offset: currentOffset,
      });
    }
    currentOffset += line.length + 1; // +1 for newline
  }

  return headers;
}

/**
 * Build heading path from header stack
 */
function buildHeadingPath(stack: HeaderContext[]): string {
  return stack.map((h) => h.text).join(' > ') || 'Root';
}

/**
 * Build metadata from header stack
 */
function buildMetadata(stack: HeaderContext[], section: string): ChunkMetadata {
  const headers: Record<string, string> = {};

  for (const header of stack) {
    headers[`h${header.level}`] = header.text;
  }

  return {
    level: stack.length > 0 ? stack[stack.length - 1].level : 0,
    section,
    headers,
  };
}

/**
 * Split content into sections based on headers
 */
function splitByHeaders(
  content: string,
): Array<{ content: string; headingPath: string; metadata: ChunkMetadata; startOffset: number; endOffset: number }> {
  const headers = parseHeaders(content);
  const sections: Array<{
    content: string;
    headingPath: string;
    metadata: ChunkMetadata;
    startOffset: number;
    endOffset: number;
  }> = [];

  let currentStack: HeaderContext[] = [];
  let currentStart = 0;

  for (let i = 0; i < headers.length; i++) {
    const header = headers[i];
    const nextHeader = headers[i + 1];

    // Extract content between this header and the next
    const endOffset = nextHeader ? nextHeader.offset : content.length;
    const sectionContent = content.slice(header.offset, endOffset).trim();

    // Update header stack based on level
    while (currentStack.length > 0 && currentStack[currentStack.length - 1].level >= header.level) {
      currentStack.pop();
    }

    currentStack.push({
      level: header.level,
      text: header.text,
      offset: header.offset,
    });

    sections.push({
      content: sectionContent,
      headingPath: buildHeadingPath(currentStack),
      metadata: buildMetadata(currentStack, header.text),
      startOffset: header.offset,
      endOffset,
    });

    currentStart = endOffset;
  }

  // Handle content before first header
  if (headers.length === 0 || headers[0].offset > 0) {
    const preContent = content.slice(0, headers.length > 0 ? headers[0].offset : content.length).trim();
    if (preContent) {
      sections.unshift({
        content: preContent,
        headingPath: 'Root',
        metadata: { level: 0, section: 'Preamble', headers: {} },
        startOffset: 0,
        endOffset: headers.length > 0 ? headers[0].offset : content.length,
      });
    }
  }

  return sections;
}

/**
 * Further split large sections into chunks
 * Target: 400-800 tokens per chunk
 */
function splitLargeSection(
  section: {
    content: string;
    headingPath: string;
    metadata: ChunkMetadata;
    startOffset: number;
    endOffset: number;
  },
  minTokens = 400,
  maxTokens = 800,
): SplitChunk[] {
  const tokens = estimateTokens(section.content);

  if (tokens <= maxTokens) {
    return [
      {
        ...section,
        tokenCount: tokens,
      },
    ];
  }

  // Split by paragraphs (double newline)
  const paragraphs = section.content.split(/\n\n+/);
  const chunks: SplitChunk[] = [];
  let currentChunk = '';
  let currentOffset = section.startOffset;

  for (const para of paragraphs) {
    const paraTokens = estimateTokens(para);
    const currentTokens = estimateTokens(currentChunk);

    if (currentTokens + paraTokens > maxTokens && currentChunk) {
      // Flush current chunk
      chunks.push({
        content: currentChunk.trim(),
        headingPath: section.headingPath,
        metadata: section.metadata,
        startOffset: currentOffset,
        endOffset: currentOffset + currentChunk.length,
        tokenCount: currentTokens,
      });

      currentOffset += currentChunk.length;
      currentChunk = '';
    }

    currentChunk += (currentChunk ? '\n\n' : '') + para;
  }

  // Flush remaining
  if (currentChunk.trim()) {
    chunks.push({
      content: currentChunk.trim(),
      headingPath: section.headingPath,
      metadata: section.metadata,
      startOffset: currentOffset,
      endOffset: section.endOffset,
      tokenCount: estimateTokens(currentChunk),
    });
  }

  return chunks;
}

/**
 * Main markdown splitter
 * Preserves header hierarchy and creates chunks of target size
 */
export function splitMarkdown(
  content: string,
  options: {
    minTokens?: number;
    maxTokens?: number;
  } = {},
): SplitChunk[] {
  const { minTokens = 400, maxTokens = 800 } = options;

  const sections = splitByHeaders(content);
  const chunks: SplitChunk[] = [];

  for (const section of sections) {
    const sectionChunks = splitLargeSection(section, minTokens, maxTokens);
    chunks.push(...sectionChunks);
  }

  return chunks;
}

/**
 * Extract title from markdown content (first H1 or filename)
 */
export function extractTitle(content: string, fallback = 'Untitled'): string {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}
