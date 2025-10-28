# doc-as-knowledge

A local-first, production-grade "docs-as-agent" service with RAG (Retrieval-Augmented Generation), lightweight graph memory, and MCP (Model Context Protocol) server for agent-to-agent communication.

## Features

- **Local-first RAG**: SQLite + FTS5 + sqlite-vec for hybrid search (vector + BM25)
- **Header-aware chunking**: Preserves markdown heading hierarchy for better citations
- **Knowledge graph**: Automatic concept/entity extraction with relationship mapping
- **MCP server**: Exposes tools for A2A (agent-to-agent) via Model Context Protocol
- **Pluggable embeddings**: Support for OpenAI, Jina, or local models
- **Searchable history**: Query/answer logging with saved searches
- **Future-ready**: Extension points for rate limiting and x402 payments

## Architecture

```
┌─────────────────────────────────────────────────┐
│  MCP Server (stdio transport)                   │
│  Tools: ask.answer, rag.answer, rag.search,    │
│         graph.neighbors, memory.*               │
├─────────────────────────────────────────────────┤
│  Agent Package (AI SDK v5)                     │
│  └─ Docs Specialist Agent with tools           │
├─────────────────────────────────────────────────┤
│  Core Package                                   │
│  ├─ Retrieval (Hybrid: Vector + FTS5)          │
│  ├─ Graph (Nodes + Edges)                      │
│  ├─ Ingestion (Markdown → Chunks → Vectors)    │
│  └─ Store (SQLite + sqlite-vec)                │
└─────────────────────────────────────────────────┘
         ↓
┌─────────────────────────────────────────────────┐
│  SQLite Database (data/sqlite/docs.db)          │
│  ├─ documents, chunks, chunks_fts (FTS5)       │
│  ├─ chunks_vec (sqlite-vec virtual table)      │
│  ├─ nodes, edges (knowledge graph)             │
│  └─ interactions, saved_searches, quotas       │
└─────────────────────────────────────────────────┘
```

## Quick Start

### 1. Environment Setup

**Prerequisites:**
- Node.js v24+
- pnpm
- macOS with fish shell (or any Unix shell)

**Install dependencies:**

```bash
pnpm install
```

### 2. Configuration

Copy the example environment file:

```bash
cp .env.example .env
```

Edit `.env` to configure embeddings provider and enable LLM features:

```bash
# For local testing (no API key required)
EMBEDDINGS_PROVIDER=mock
EMBEDDING_DIMENSIONS=384

# For production with OpenAI
# EMBEDDINGS_PROVIDER=openai
# EMBEDDINGS_MODEL=text-embedding-3-small
# EMBEDDING_DIMENSIONS=1536
# OPENAI_API_KEY=sk-...

# For Jina
# EMBEDDINGS_PROVIDER=jina
# EMBEDDINGS_MODEL=jina-embeddings-v3
# EMBEDDING_DIMENSIONS=1024
# JINA_API_KEY=jina_...

# Required for ask.answer tool (LLM-powered agent)
# OPENAI_API_KEY=sk-...
```

### 3. Ingest Documents

Place your markdown/text files in `data/raw/`:

```bash
# Sample file already included
ls data/raw/

# Run ingestion
pnpm ingest
```

This will:
1. Scan `data/raw/` for `.md`, `.mdx`, and `.txt` files
2. Split documents into header-aware chunks (400-800 tokens)
3. Generate embeddings for each chunk
4. Build FTS5 index for keyword search
5. Extract concepts and build knowledge graph

### 4. Start MCP Server

Build and start the server:

```bash
pnpm build
pnpm dev:mcp
```

The server listens on stdio and logs to stderr.

### 5. Register with Claude Code (or other MCP client)

Add to your MCP client configuration (e.g., Claude Code config):

```json
{
  "mcpServers": {
    "doc-as-knowledge": {
      "command": "node",
      "args": ["/path/to/doc-as-knowledge/apps/mcp-server/dist/index.js"],
      "env": {
        "DB_PATH": "/path/to/doc-as-knowledge/data/sqlite/docs.db",
        "EMBEDDINGS_PROVIDER": "mock",
        "EMBEDDING_DIMENSIONS": "384"
      }
    }
  }
}
```

## MCP Tools

### ask.answer

Get an LLM-generated answer using the documentation corpus with AI SDK v5. The agent will autonomously retrieve relevant context using tools and synthesize a natural answer with citations.

**⚠️ Requires `OPENAI_API_KEY` environment variable.**

**Parameters:**
- `query` (string, required): The question to answer
- `k` (number, optional): Number of chunks to retrieve per search (default: 5)
- `maxSteps` (number, optional): Maximum agent steps/tool calls (default: 3)
- `model` (string, optional): OpenAI model to use (default: `gpt-4o-mini`)

**Example:**
```json
{
  "query": "How do I install the system?",
  "k": 5,
  "maxSteps": 3,
  "model": "gpt-4o-mini"
}
```

**Returns:**
```json
{
  "text": "To install the system, follow these steps:\n\n1. First, ensure you have Node.js v24 or later and pnpm installed...",
  "citations": [
    {
      "uri": "file://sample.md",
      "path": "Installation > Quick Start",
      "snippet": "1. Clone the repository...",
      "chunk_id": 42,
      "score": 0.95
    }
  ],
  "used_graph": [],
  "confidence": 0.95
}
```

The agent has access to two tools:
- `fetch_context(query, k)`: Retrieves relevant documentation chunks
- `graph_expand(key, depth)`: Explores related concepts via knowledge graph

### rag.answer

Get a simple synthesized answer with citations from the documentation corpus (no LLM required).

**Parameters:**
- `query` (string, required): The question to answer
- `k` (number, optional): Number of chunks to retrieve (default: 5)

**Example:**
```json
{
  "query": "How do I install the system?",
  "k": 5
}
```

**Returns:**
```json
{
  "text": "Based on the documentation...",
  "citations": [
    {
      "uri": "file://sample.md",
      "path": "Installation > Quick Start",
      "snippet": "1. Clone the repository...",
      "chunk_id": 42,
      "score": 0.95
    }
  ],
  "used_graph": [],
  "confidence": 0.95
}
```

### rag.search

Search the documentation and return raw results.

**Parameters:**
- `query` (string, required): Search query
- `k` (number, optional): Number of results (default: 5)
- `method` (string, optional): `vector`, `fts`, or `hybrid` (default: `hybrid`)

**Example:**
```json
{
  "query": "authentication",
  "k": 10,
  "method": "hybrid"
}
```

### graph.neighbors

Get related concepts from the knowledge graph.

**Parameters:**
- `key` (string, required): The concept to look up
- `depth` (number, optional): Traversal depth (default: 1)

**Example:**
```json
{
  "key": "authentication",
  "depth": 2
}
```

**Returns:**
```json
{
  "key": "authentication",
  "neighbors": [
    {
      "node": "API",
      "neighbors": [
        { "node": "OAuth", "type": "relates_to" },
        { "node": "JWT", "type": "uses" }
      ]
    }
  ]
}
```

### memory.save

Save a search query for later reference.

**Parameters:**
- `query` (string, required): The search query
- `notes` (string, optional): Notes about this search

### memory.last

Get recent interaction history.

**Parameters:**
- `limit` (number, optional): Number of results (default: 10)

## Testing

### Test the Agent

To test the LLM-powered docs specialist agent:

```bash
# Ensure OPENAI_API_KEY is set
export OPENAI_API_KEY=sk-...

# Run the test script
pnpm test:agent
```

The script will:
1. Load the database
2. Create the agent
3. Ask a sample question
4. Display the answer with citations

### Test via MCP

Once the MCP server is running, you can test it through your MCP client (e.g., Claude Desktop):

1. Start the server: `pnpm dev:mcp`
2. In your MCP client, call the `ask.answer` tool:
```json
{
  "query": "What are the prerequisites for installation?",
  "k": 5
}
```

## Runbooks

### Ingest New Docs

```bash
# 1. Add markdown files to data/raw/
cp /path/to/docs/*.md data/raw/

# 2. Run ingestion (incremental, skips unchanged files)
pnpm ingest

# 3. Verify ingestion
sqlite3 data/sqlite/docs.db "SELECT COUNT(*) FROM documents;"
```

### Rebuild Vectors (Change Embedding Model)

```bash
# 1. Update .env with new provider/model/dimensions
vim .env

# 2. Delete existing database
rm data/sqlite/docs.db

# 3. Re-ingest all documents
pnpm ingest
```

### Rebuild FTS5 Index

```bash
sqlite3 data/sqlite/docs.db "INSERT INTO chunks_fts(chunks_fts) VALUES('rebuild');"
```

### Rotate Embeddings Provider

Edit `.env` and restart the MCP server. No re-ingestion needed unless changing dimensions.

## Database Schema

**Core tables:**
- `documents`: Source files with content hashing for change detection
- `chunks`: Document chunks with heading paths and metadata
- `chunks_fts`: FTS5 virtual table for BM25 search
- `chunks_vec`: sqlite-vec virtual table for vector search

**Graph tables:**
- `nodes`: Concepts/entities with frequency tracking
- `edges`: Relationships between nodes with weights

**Memory tables:**
- `interactions`: Query/answer history with latency tracking
- `saved_searches`: Bookmarked queries
- `quotas`: Rate limiting (future)

## Scoring Formula

**Hybrid search** combines:
- **Vector similarity** (cosine distance): `alpha * vector_score`
- **BM25 (FTS5)**: `(1 - alpha) * fts_score`
- Default `alpha = 0.5` (equal weighting)

Results are normalized (0-1), merged by chunk_id, and sorted by combined score.

## Trade-offs & Design Decisions

1. **SQLite over PostgreSQL/Redis**:
   - ✅ Zero-config, portable, excellent for < 1M chunks
   - ❌ Limited concurrency (WAL mode helps)

2. **sqlite-vec over Pinecone/Weaviate**:
   - ✅ Local-first, no external dependencies
   - ❌ Pre-v1, smaller ecosystem

3. **better-sqlite3 over node-sqlite3**:
   - ✅ Synchronous API, faster for server-side
   - ❌ Native bindings (requires compilation)

4. **Mock embeddings default**:
   - ✅ Works without API keys for testing
   - ❌ Not production-quality (switch to OpenAI/Jina)

## Extension Points

### Rate Limiting (Phase 7)

The `quotas` table is ready. Add middleware to:
1. Extract `clientId` from MCP request metadata
2. Check/decrement quota before tool execution
3. Return structured error with `reset_at` on limit

### x402 Payments (Phase 8)

The `interactions` table has `paid` and `tx_id` columns. Add a validation hook:
1. Check `x402-receipt` in MCP request metadata
2. Verify with Coinbase verifier
3. Mark interaction as paid with transaction ID

Per-tool pricing:
```typescript
const PRICES = {
  'rag.answer': 0.01,  // Higher cost (LLM synthesis)
  'rag.search': 0.001,
  'graph.neighbors': 0.0001,
};
```

### Re-ranking (Optional)

Add between retrieval and synthesis:
1. Fetch top-K*2 results
2. Call re-ranker (Cohere, Jina, etc.)
3. Return top-K re-ranked

Bound latency: cache frequently asked queries.

## Troubleshooting

### "Failed to create vector table"

**Cause**: sqlite-vec extension not loaded.

**Fix:**
```bash
# Rebuild better-sqlite3 with proper build scripts
pnpm rebuild better-sqlite3

# Or install sqlite-vec manually:
# https://github.com/asg017/sqlite-vec#installation
```

### "FTS5 not available"

**Cause**: SQLite built without FTS5.

**Fix**: Node.js bundles SQLite with FTS5 enabled by default. If using system SQLite, rebuild with `--enable-fts5`.

### Ingestion is slow

**Cause**: API rate limits or large batch size.

**Options:**
1. Reduce batch size in `ingestDocuments()` options
2. Use local embeddings (Transformers.js, not yet implemented)
3. Cache embeddings (add `embeddings_cache` table)

## Next Steps

1. **Transformers.js integration**: Add local embeddings provider
2. **PDF/HTML ingestion**: Extend chunker for non-markdown formats
3. **Re-ranking**: Add optional re-rank step
4. **Streaming answers**: Support streaming text generation
5. **Multi-tenancy**: Add `tenant_id` to all tables
6. **Web UI**: Add optional web interface for browsing/testing

## License

MIT

---

**Generated with Claude Code** 🤖
