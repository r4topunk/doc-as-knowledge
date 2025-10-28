/**
 * Graph node extraction from text chunks
 * Heuristic-based extraction of concepts, functions, classes, etc.
 */

export interface ExtractedNode {
  key: string; // normalized
  displayName: string; // original
  type: 'concept' | 'function' | 'class' | 'api' | 'tool' | 'other';
}

export interface ExtractedEdge {
  from: string; // normalized key
  to: string;
  type: 'relates_to' | 'uses' | 'extends' | 'implements' | 'requires' | 'see_also';
  weight: number;
}

/**
 * Normalize a key (lowercase, trim, remove special chars)
 */
export function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

/**
 * Extract code references (functions, classes, etc.)
 */
function extractCodeReferences(text: string): ExtractedNode[] {
  const nodes: ExtractedNode[] = [];

  // Match inline code: `functionName()`, `ClassName`, etc.
  const codeMatches = text.matchAll(/`([a-zA-Z_][a-zA-Z0-9_]*(?:\(\))?)`/g);

  for (const match of codeMatches) {
    const name = match[1];
    const isFunction = name.endsWith('()');

    nodes.push({
      key: normalizeKey(name.replace(/\(\)$/, '')),
      displayName: name.replace(/\(\)$/, ''),
      type: isFunction ? 'function' : 'other',
    });
  }

  // Match code blocks for class/interface definitions
  const codeBlockMatches = text.matchAll(/```[\s\S]*?(class|interface)\s+([a-zA-Z_][a-zA-Z0-9_]*)/g);

  for (const match of codeBlockMatches) {
    const type = match[1] as 'class';
    const name = match[2];

    nodes.push({
      key: normalizeKey(name),
      displayName: name,
      type: 'class',
    });
  }

  return nodes;
}

/**
 * Extract bold concepts (often used for key terms in docs)
 */
function extractBoldConcepts(text: string): ExtractedNode[] {
  const nodes: ExtractedNode[] = [];

  // Match **bold** or __bold__
  const boldMatches = text.matchAll(/(?:\*\*|__)([^*_]+)(?:\*\*|__)/g);

  for (const match of boldMatches) {
    const concept = match[1].trim();

    // Skip if too long (likely a sentence)
    if (concept.split(/\s+/).length > 4) continue;

    nodes.push({
      key: normalizeKey(concept),
      displayName: concept,
      type: 'concept',
    });
  }

  return nodes;
}

/**
 * Extract heading-based concepts
 */
function extractHeadingConcepts(headingPath: string): ExtractedNode[] {
  const nodes: ExtractedNode[] = [];

  // Split heading path and extract each level as a concept
  const parts = headingPath.split('>').map((p) => p.trim());

  for (const part of parts) {
    if (part === 'Root') continue;

    nodes.push({
      key: normalizeKey(part),
      displayName: part,
      type: 'concept',
    });
  }

  return nodes;
}

/**
 * Extract API endpoints
 */
function extractAPIs(text: string): ExtractedNode[] {
  const nodes: ExtractedNode[] = [];

  // Match API paths: GET /api/foo, POST /v1/bar, etc.
  const apiMatches = text.matchAll(/(?:GET|POST|PUT|DELETE|PATCH)\s+(\/[^\s]+)/gi);

  for (const match of apiMatches) {
    const path = match[1];

    nodes.push({
      key: normalizeKey(path),
      displayName: path,
      type: 'api',
    });
  }

  return nodes;
}

/**
 * Extract all nodes from a chunk
 */
export function extractNodes(content: string, headingPath: string): ExtractedNode[] {
  const nodes: ExtractedNode[] = [
    ...extractCodeReferences(content),
    ...extractBoldConcepts(content),
    ...extractHeadingConcepts(headingPath),
    ...extractAPIs(content),
  ];

  // Deduplicate by key
  const seen = new Set<string>();
  const unique: ExtractedNode[] = [];

  for (const node of nodes) {
    if (!seen.has(node.key)) {
      seen.add(node.key);
      unique.push(node);
    }
  }

  return unique;
}

/**
 * Extract co-occurrence edges
 * If two nodes appear in the same chunk, they're related
 */
export function extractEdges(nodes: ExtractedNode[]): ExtractedEdge[] {
  const edges: ExtractedEdge[] = [];

  // Create co-occurrence edges between all nodes in the chunk
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      edges.push({
        from: nodes[i].key,
        to: nodes[j].key,
        type: 'relates_to',
        weight: 1,
      });
    }
  }

  return edges;
}
