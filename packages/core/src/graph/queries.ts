import type { DocStore } from '../store/database.js';
import type { GraphContext } from '../store/types.js';
import { normalizeKey } from './extraction.js';

export interface NodeInfo {
  id: number;
  key: string;
  displayName: string;
  type: string;
  frequency: number;
}

export interface EdgeInfo {
  from: NodeInfo;
  to: NodeInfo;
  type: string;
  weight: number;
}

/**
 * Find node by key (normalized)
 */
export function findNode(store: DocStore, key: string): NodeInfo | null {
  const db = store.getDB();
  const normalized = normalizeKey(key);

  const stmt = db.prepare(`
    SELECT id, key, display_name, node_type, frequency
    FROM nodes
    WHERE key = ?
  `);

  const row = stmt.get(normalized) as
    | {
        id: number;
        key: string;
        display_name: string;
        node_type: string;
        frequency: number;
      }
    | undefined;

  if (!row) return null;

  return {
    id: row.id,
    key: row.key,
    displayName: row.display_name,
    type: row.node_type,
    frequency: row.frequency,
  };
}

/**
 * Get neighbors of a node up to a certain depth
 */
export function getNeighbors(store: DocStore, key: string, depth = 1): GraphContext[] {
  const db = store.getDB();
  const node = findNode(store, key);

  if (!node) {
    return [];
  }

  const visited = new Set<number>([node.id]);
  const contexts: GraphContext[] = [];

  // Current level nodes
  let currentLevel = [node];

  for (let d = 0; d < depth; d++) {
    const nextLevel: NodeInfo[] = [];

    for (const currentNode of currentLevel) {
      // Find all edges from this node
      const stmt = db.prepare(`
        SELECT
          e.edge_type,
          e.weight,
          n.id,
          n.key,
          n.display_name,
          n.node_type,
          n.frequency
        FROM edges e
        JOIN nodes n ON (e.to_node_id = n.id OR e.from_node_id = n.id)
        WHERE (e.from_node_id = ? OR e.to_node_id = ?)
          AND n.id != ?
        ORDER BY e.weight DESC
        LIMIT 10
      `);

      const edges = stmt.all(currentNode.id, currentNode.id, currentNode.id) as Array<{
        edge_type: string;
        weight: number;
        id: number;
        key: string;
        display_name: string;
        node_type: string;
        frequency: number;
      }>;

      const neighbors: Array<{ node: string; type: string }> = [];

      for (const edge of edges) {
        if (!visited.has(edge.id)) {
          visited.add(edge.id);

          neighbors.push({
            node: edge.display_name,
            type: edge.edge_type,
          });

          if (d < depth - 1) {
            nextLevel.push({
              id: edge.id,
              key: edge.key,
              displayName: edge.display_name,
              type: edge.node_type,
              frequency: edge.frequency,
            });
          }
        }
      }

      if (neighbors.length > 0) {
        contexts.push({
          node: currentNode.displayName,
          neighbors,
        });
      }
    }

    currentLevel = nextLevel;
  }

  return contexts;
}

/**
 * Build the graph from chunks
 */
export async function buildGraphFromChunks(store: DocStore): Promise<{ nodes: number; edges: number }> {
  const db = store.getDB();
  const { extractNodes, extractEdges } = await import('./extraction.js');

  const chunks = db
    .prepare(
      `
    SELECT id, content, heading_path
    FROM chunks
  `,
    )
    .all() as Array<{ id: number; content: string; heading_path: string }>;

  const insertNodeStmt = db.prepare(`
    INSERT OR IGNORE INTO nodes (key, display_name, node_type, frequency, metadata, created_at)
    VALUES (?, ?, ?, 1, '{}', ?)
  `);

  const updateNodeStmt = db.prepare(`
    UPDATE nodes
    SET frequency = frequency + 1
    WHERE key = ?
  `);

  const insertEdgeStmt = db.prepare(`
    INSERT OR IGNORE INTO edges (from_node_id, to_node_id, edge_type, weight, metadata, created_at)
    VALUES (?, ?, ?, ?, '{}', ?)
  `);

  const updateEdgeStmt = db.prepare(`
    UPDATE edges
    SET weight = weight + ?
    WHERE from_node_id = ? AND to_node_id = ? AND edge_type = ?
  `);

  const getNodeIdStmt = db.prepare('SELECT id FROM nodes WHERE key = ?');

  let nodeCount = 0;
  let edgeCount = 0;
  const now = Date.now();

  for (const chunk of chunks) {
    const nodes = extractNodes(chunk.content, chunk.heading_path);
    const edges = extractEdges(nodes);

    // Insert/update nodes
    for (const node of nodes) {
      const result = insertNodeStmt.run(node.key, node.displayName, node.type, now);

      if (result.changes === 0) {
        // Node exists, increment frequency
        updateNodeStmt.run(node.key);
      } else {
        nodeCount++;
      }
    }

    // Insert/update edges
    for (const edge of edges) {
      const fromId = (getNodeIdStmt.get(edge.from) as { id: number } | undefined)?.id;
      const toId = (getNodeIdStmt.get(edge.to) as { id: number } | undefined)?.id;

      if (!fromId || !toId) continue;

      const result = insertEdgeStmt.run(fromId, toId, edge.type, edge.weight, now);

      if (result.changes === 0) {
        // Edge exists, update weight
        updateEdgeStmt.run(edge.weight, fromId, toId, edge.type);
      } else {
        edgeCount++;
      }
    }
  }

  return { nodes: nodeCount, edges: edgeCount };
}
