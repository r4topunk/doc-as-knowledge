# @doc-as-knowledge/agent

AI SDK-powered documentation specialist agent for semantic question answering.

## Overview

This package provides a factory function to create intelligent documentation agents that can answer questions by autonomously retrieving relevant context and exploring the knowledge graph.

## Features

- **Autonomous Tool Usage**: Agent decides when to search docs or explore graph
- **Hybrid Retrieval**: Combines vector similarity and BM25 keyword search
- **Knowledge Graph Integration**: Explores related concepts automatically
- **Dynamic System Prompts**: Generated from database metadata
- **Citation Tracking**: All answers include source citations with scores
- **Confidence Scoring**: Estimates answer reliability based on retrieval quality
 - **Researcher Mode**: Multi-turn tool calling (default up to 5 steps) before answering

## Installation

This package is part of the doc-as-knowledge monorepo and uses workspace references:

```json
{
  "dependencies": {
    "@doc-as-knowledge/agent": "workspace:*"
  }
}
```

## Usage

### Basic Example

```typescript
import { createDocsAgent } from '@doc-as-knowledge/agent';
import { createStore } from '@doc-as-knowledge/core';

// Initialize store
const store = createStore({
  dbPath: './data/sqlite/docs.db',
  vectorExtension: 'sqlite-vec',
  embeddingDimensions: 1536,
});

// Create agent
const agent = createDocsAgent({
  store,
  openaiApiKey: process.env.OPENAI_API_KEY!,
  model: 'gpt-4o-mini', // optional
  maxContextChars: 12000, // optional
});

// Ask a question
const result = await agent.answer({
  query: 'How do I install the system?',
  k: 5, // chunks per search
  maxSteps: 3, // max tool calls
});

console.log(result.text); // Natural language answer
console.log(result.citations); // Source citations
console.log(result.confidence); // 0-1 confidence score
```

### Configuration Options

#### `createDocsAgent(options)`

```typescript
interface DocsAgentOptions {
  store: DocStore;              // Required: Database connection
  openaiApiKey: string;          // Required: OpenAI API key
  model?: string;                // Optional: Model name (default: 'gpt-4o-mini')
  maxContextChars?: number;      // Optional: Max context length (default: 12000)
}
```

#### `agent.answer(options)`

```typescript
interface AnswerOptions {
  query: string;       // Question to answer
  k?: number;          // Chunks per search (default: 5)
  maxSteps?: number;   // Max agent steps (default: 5)
}
```

### Response Format

```typescript
interface AnswerResult {
  text: string;           // Natural language answer
  citations: Citation[];  // Source citations
  used_graph: any[];     // Graph expansions (if any)
  confidence: number;    // 0-1 confidence score
}

interface Citation {
  uri: string;         // Source file URI
  path: string;        // Heading path
  snippet: string;     // Text snippet
  chunk_id: number;    // Database chunk ID
  score: number;       // Relevance score (0-1)
}
```

## How It Works

### 1. System Prompt Generation

The agent builds a context-aware system prompt by:
- Reading top document titles from the database
- Identifying frequent concepts from the knowledge graph
- Instructing the model on tool usage and citation requirements

### 2. Tool-Augmented Generation

The agent has access to two tools:

**`fetch_context(query, k)`**
- Performs hybrid search (vector + BM25)
- Returns relevant documentation chunks
- Includes citations with scores
- Initializes embeddings provider lazily on first use

**`graph_expand(key, depth)`**
- Explores knowledge graph relationships
- Finds related concepts and entities
- Useful for understanding connections between topics

The LLM decides autonomously when to use each tool based on the query.

### 3. Answer Synthesis

After retrieving context, the agent:
1. Generates a natural language answer
2. Extracts citations from tool results
3. Calculates confidence based on retrieval scores
4. Returns structured result with metadata

## Advanced Usage

### Custom Model

```typescript
const agent = createDocsAgent({
  store,
  openaiApiKey: process.env.OPENAI_API_KEY!,
  model: 'gpt-4o', // Use GPT-4 for better quality
});
```

### Limiting Context Size

```typescript
const agent = createDocsAgent({
  store,
  openaiApiKey: process.env.OPENAI_API_KEY!,
  maxContextChars: 8000, // Smaller context window
});
```

### Extended Search

```typescript
const result = await agent.answer({
  query: 'Explain the architecture',
  k: 10,         // More chunks per search
  maxSteps: 5,   // Allow more tool calls (default)
});
```

## Error Handling

```typescript
try {
  const result = await agent.answer({ query: 'How to install?' });
  console.log(result.text);
} catch (error) {
  if (error.message.includes('API key')) {
    console.error('OpenAI API key is missing or invalid');
  } else if (error.message.includes('rate limit')) {
    console.error('Rate limit exceeded, try again later');
  } else {
    console.error('Agent error:', error);
  }
}
```

## Performance Considerations

- **Embeddings**: Created lazily on first `fetch_context` call
- **Caching**: Embeddings provider is reused across queries
- **Cost**: ~$0.001-0.01 per query depending on model and context
- **Latency**: ~1-5 seconds depending on tool usage

## Development

### Build

```bash
pnpm build
```

### Type Check

```bash
pnpm typecheck
```

## Dependencies

- `ai`: AI SDK for tool-augmented generation
- `@ai-sdk/openai`: OpenAI provider for AI SDK
- `zod`: Schema validation for tool parameters
- `@doc-as-knowledge/core`: Core RAG and graph functionality

## License

MIT

## See Also

- [Main README](../../README.md) - Project overview
- [MCP Server](../../apps/mcp-server/README.md) - MCP integration
- [Core Package](../core/README.md) - RAG and graph functionality

