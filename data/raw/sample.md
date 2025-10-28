# Sample Documentation

This is a sample documentation file for testing the doc-as-knowledge system.

## Installation

To install the system, follow these steps:

### Prerequisites

- Node.js v24 or later
- pnpm package manager
- SQLite with vector extensions

### Quick Start

1. Clone the repository
2. Run `pnpm install`
3. Configure your `.env` file
4. Run `pnpm ingest` to load documents

## Usage

### Searching Documents

Use the `rag.search` tool to find relevant documentation:

```javascript
await rag.search({ query: "How to install?", k: 5 });
```

### Getting Answers

Use the `rag.answer` tool to get synthesized answers with citations:

```javascript
await rag.answer({ query: "What are the prerequisites?" });
```

## API Reference

### rag.answer(options)

Get an answer to a question from the documentation corpus.

**Parameters:**
- `query` (string): The question to answer
- `k` (number): Number of chunks to retrieve (default: 5)

**Returns:** Answer object with text and citations

### graph.neighbors(options)

Get related concepts from the knowledge graph.

**Parameters:**
- `key` (string): The concept to look up
- `depth` (number): Traversal depth (default: 1)

**Returns:** Array of related concepts

## Best Practices

When using the doc-as-knowledge system:

1. **Use specific queries**: More specific queries yield better results
2. **Check citations**: Always verify information using the provided citations
3. **Explore the graph**: Use `graph.neighbors` to discover related concepts
4. **Save important searches**: Use `memory.save` to bookmark useful queries
