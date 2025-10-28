import { describe, it, expect } from 'vitest';
import { extractNodes, extractEdges, normalizeKey } from './extraction.js';

describe('graph extraction', () => {
  describe('normalizeKey', () => {
    it('should lowercase keys', () => {
      expect(normalizeKey('HelloWorld')).toBe('helloworld');
    });

    it('should remove special characters', () => {
      expect(normalizeKey('hello@world!')).toBe('helloworld');
    });

    it('should replace spaces with hyphens', () => {
      expect(normalizeKey('hello world')).toBe('hello-world');
    });

    it('should trim whitespace', () => {
      expect(normalizeKey('  hello  ')).toBe('hello');
    });

    it('should handle multiple spaces', () => {
      expect(normalizeKey('hello   world')).toBe('hello-world');
    });
  });

  describe('extractNodes', () => {
    it('should extract code references from inline code', () => {
      const content = 'Use `functionName()` to call the function.';
      const nodes = extractNodes(content, 'Test');

      const functionNode = nodes.find((n) => n.displayName === 'functionName');
      expect(functionNode).toBeDefined();
      expect(functionNode!.type).toBe('function');
    });

    it('should extract classes from code blocks', () => {
      const content = '```typescript\nclass MyClass {}\n```';
      const nodes = extractNodes(content, 'Test');

      const classNode = nodes.find((n) => n.displayName === 'MyClass');
      expect(classNode).toBeDefined();
      expect(classNode!.type).toBe('class');
    });

    it('should extract concepts from bold text', () => {
      const content = 'This is about **authentication** in the system.';
      const nodes = extractNodes(content, 'Test');

      const conceptNode = nodes.find((n) => n.key === normalizeKey('authentication'));
      expect(conceptNode).toBeDefined();
      expect(conceptNode!.type).toBe('concept');
    });

    it('should extract concepts from heading path', () => {
      const content = 'Some content';
      const headingPath = 'Installation > Prerequisites';
      const nodes = extractNodes(content, headingPath);

      expect(nodes.some((n) => n.displayName === 'Installation')).toBe(true);
      expect(nodes.some((n) => n.displayName === 'Prerequisites')).toBe(true);
      expect(nodes.every((n) => n.type === 'concept')).toBe(true);
    });

    it('should extract API endpoints', () => {
      const content = 'Call GET /api/users to retrieve users.';
      const nodes = extractNodes(content, 'API');

      const apiNode = nodes.find((n) => n.displayName === '/api/users');
      expect(apiNode).toBeDefined();
      expect(apiNode!.type).toBe('api');
    });

    it('should deduplicate nodes by key', () => {
      const content = 'Use `myFunc()` and then call `myFunc()` again.';
      const nodes = extractNodes(content, 'Test');

      const funcNodes = nodes.filter((n) => n.displayName === 'myFunc');
      expect(funcNodes.length).toBe(1);
    });

    it('should skip Root heading', () => {
      const content = 'content';
      const nodes = extractNodes(content, 'Root');

      expect(nodes.every((n) => n.displayName !== 'Root')).toBe(true);
    });

    it('should handle empty content', () => {
      const nodes = extractNodes('', 'Root');
      expect(nodes).toEqual([]);
    });

    it('should extract multiple types of nodes', () => {
      const content = `
# Authentication

Use **OAuth** with the \`authenticate()\` function.

Call POST /api/auth to authenticate.
      `;

      const nodes = extractNodes(content, 'Security > Authentication');

      expect(nodes.length).toBeGreaterThan(0);
      expect(nodes.some((n) => n.type === 'concept')).toBe(true);
      expect(nodes.some((n) => n.type === 'function')).toBe(true);
      expect(nodes.some((n) => n.type === 'api')).toBe(true);
    });

    it('should skip long bold concepts', () => {
      const content = '**This is a very long sentence that should not be extracted as a concept**.';
      const nodes = extractNodes(content, 'Root'); // Use Root to avoid heading extraction

      // Should only have concepts from bold text, which should be skipped
      const boldNodes = nodes.filter((n) => n.type === 'concept' && n.displayName.includes('long'));
      expect(boldNodes.length).toBe(0);
    });
  });

  describe('extractEdges', () => {
    it('should create edges between co-occurring nodes', () => {
      const nodes = [
        { key: 'node1', displayName: 'Node1', type: 'concept' as const },
        { key: 'node2', displayName: 'Node2', type: 'concept' as const },
        { key: 'node3', displayName: 'Node3', type: 'concept' as const },
      ];

      const edges = extractEdges(nodes);

      // With 3 nodes, we should have 3 edges (1-2, 1-3, 2-3)
      expect(edges.length).toBe(3);
    });

    it('should create relates_to edges', () => {
      const nodes = [
        { key: 'a', displayName: 'A', type: 'concept' as const },
        { key: 'b', displayName: 'B', type: 'concept' as const },
      ];

      const edges = extractEdges(nodes);

      expect(edges[0].type).toBe('relates_to');
      expect(edges[0].weight).toBe(1);
    });

    it('should handle single node', () => {
      const nodes = [{ key: 'alone', displayName: 'Alone', type: 'concept' as const }];

      const edges = extractEdges(nodes);

      expect(edges.length).toBe(0);
    });

    it('should handle empty nodes', () => {
      const edges = extractEdges([]);
      expect(edges.length).toBe(0);
    });

    it('should create bidirectional relationships', () => {
      const nodes = [
        { key: 'x', displayName: 'X', type: 'concept' as const },
        { key: 'y', displayName: 'Y', type: 'concept' as const },
      ];

      const edges = extractEdges(nodes);

      expect(edges.length).toBe(1);
      expect(edges[0].from).toBe('x');
      expect(edges[0].to).toBe('y');
    });

    it('should calculate correct edge count for n nodes', () => {
      // For n nodes, we should have n*(n-1)/2 edges
      const testCases = [
        { n: 2, expected: 1 },
        { n: 3, expected: 3 },
        { n: 4, expected: 6 },
        { n: 5, expected: 10 },
      ];

      testCases.forEach(({ n, expected }) => {
        const nodes = Array.from({ length: n }, (_, i) => ({
          key: `node${i}`,
          displayName: `Node${i}`,
          type: 'concept' as const,
        }));

        const edges = extractEdges(nodes);
        expect(edges.length).toBe(expected);
      });
    });
  });
});
