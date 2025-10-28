# Quick Start Guide

## What You Have

A fully functional **local-first docs-as-agent** service with:

- ✅ **SQLite + sqlite-vec + FTS5** for hybrid search
- ✅ **Markdown ingestion** with header-aware chunking
- ✅ **Knowledge graph** with automatic concept extraction
- ✅ **MCP server** with 5 tools for agent-to-agent communication
- ✅ **Mock embeddings** (switch to OpenAI/Jina for production)

## What Just Happened

```bash
# Ingestion completed successfully:
✓ 1 document  (sample.md)
✓ 11 chunks   (400-800 tokens each, header-aware)
✓ 11 vectors  (384-dim mock embeddings)
✓ 21 nodes    (concepts: rag.answer, graph.neighbors, API, etc.)
✓ 61 edges    (co-occurrence relationships)
```

## Essential Commands

### 1. Ingest More Documents

```bash
# Add your markdown files to data/raw/
cp ~/my-docs/*.md data/raw/

# Run ingestion
pnpm exec tsx packages/core/src/cli/ingest.ts

# Or from root
cd /Users/r4to/Script/doc-as-knowledge
pnpm exec tsx packages/core/src/cli/ingest.ts
```

### 2. Start the MCP Server

```bash
# Build first (if you made changes)
pnpm build

# Start server
node apps/mcp-server/dist/index.js
```

The server listens on **stdio** and logs to **stderr**.

### 3. Test the Database

```bash
# Check stats
sqlite3 data/sqlite/docs.db "
SELECT
  (SELECT COUNT(*) FROM documents) as docs,
  (SELECT COUNT(*) FROM chunks) as chunks,
  (SELECT COUNT(*) FROM nodes) as nodes,
  (SELECT COUNT(*) FROM edges) as edges
"

# Search for a concept
sqlite3 data/sqlite/docs.db "
SELECT display_name, node_type, frequency
FROM nodes
WHERE key LIKE '%api%'
ORDER BY frequency DESC
"

# View chunks with their heading paths
sqlite3 data/sqlite/docs.db "
SELECT heading_path, substr(content, 1, 50) || '...' as preview
FROM chunks
LIMIT 5
"
```

## Register with Claude Code

Add this to your Claude Code MCP configuration:

```json
{
  "mcpServers": {
    "doc-as-knowledge": {
      "command": "node",
      "args": [
        "/Users/r4to/Script/doc-as-knowledge/apps/mcp-server/dist/index.js"
      ],
      "env": {
        "DB_PATH": "/Users/r4to/Script/doc-as-knowledge/data/sqlite/docs.db",
        "EMBEDDINGS_PROVIDER": "mock",
        "EMBEDDING_DIMENSIONS": "384"
      }
    }
  }
}
```

Then from Claude Code:
```
Ask the doc-as-knowledge agent: "How do I use rag.search?"
```

## Upgrade to Production Embeddings

### Option A: OpenAI (Best Quality)

```bash
# Edit .env
EMBEDDINGS_PROVIDER=openai
EMBEDDINGS_MODEL=text-embedding-3-small
EMBEDDING_DIMENSIONS=1536
OPENAI_API_KEY=sk-...

# Re-ingest (required when changing dimensions)
rm data/sqlite/docs.db*
pnpm exec tsx packages/core/src/cli/ingest.ts
```

### Option B: Jina AI (Cost-Effective)

```bash
# Edit .env
EMBEDDINGS_PROVIDER=jina
EMBEDDINGS_MODEL=jina-embeddings-v3
EMBEDDING_DIMENSIONS=1024
JINA_API_KEY=jina_...

# Re-ingest
rm data/sqlite/docs.db*
pnpm exec tsx packages/core/src/cli/ingest.ts
```

## Test the MCP Tools

Start the server and send JSON-RPC requests:

```bash
# In terminal 1: Start server
node apps/mcp-server/dist/index.js

# In terminal 2: Send test request (example)
echo '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"rag.search","arguments":{"query":"installation","k":3}}}' | node apps/mcp-server/dist/index.js
```

## Known Issues & Solutions

### Issue: "no such module: vec0"

**Solution**: sqlite-vec extension needs to be rebuilt.
```bash
pnpm add -D --filter @doc-as-knowledge/core sqlite-vec@0.1.6
```

### Issue: Vector insert fails with "Only integers allowed"

**Solution**: Already handled with fallback. The system auto-assigns rowids.

### Issue: Ingestion slow with API embeddings

**Solution**: Reduce batch size or add caching.
```typescript
// In packages/core/src/cli/ingest.ts, change:
batchSize: 10  // ← Reduce to 5 or 3
```

### Issue: FTS5 not returning results

**Solution**: Rebuild FTS5 index.
```bash
sqlite3 data/sqlite/docs.db "INSERT INTO chunks_fts(chunks_fts) VALUES('rebuild')"
```

## Project Structure

```
doc-as-knowledge/
├── apps/
│   └── mcp-server/         # MCP server (stdio transport)
├── packages/
│   └── core/               # Core functionality
│       ├── src/
│       │   ├── store/      # Database & schema
│       │   ├── embeddings/ # OpenAI, Jina, Mock providers
│       │   ├── ingest/     # Markdown splitter & pipeline
│       │   ├── retrieval/  # Hybrid search (vector + BM25)
│       │   ├── graph/      # Node extraction & queries
│       │   └── cli/        # Ingestion CLI
├── data/
│   ├── raw/                # Source documents (add yours here!)
│   └── sqlite/             # Database file
└── README.md               # Full documentation
```

## Next Steps

### Immediate

1. **Add your docs**: Copy markdown files to `data/raw/`
2. **Run ingestion**: `pnpm exec tsx packages/core/src/cli/ingest.ts`
3. **Register MCP**: Add to Claude Code config
4. **Test queries**: Ask questions through Claude Code

### Production Improvements

1. **Switch to real embeddings** (OpenAI or Jina)
2. **Add rate limiting** (quota table ready, middleware needed)
3. **Implement x402 payments** (stub hooks ready)
4. **Add Transformers.js** for local embeddings
5. **Support PDF/HTML** ingestion
6. **Add re-ranking** layer (Cohere, Jina)

### Development

```bash
# Watch mode for development
pnpm dev:mcp

# Run tests (when implemented)
pnpm test

# Type checking
pnpm --filter @doc-as-knowledge/core typecheck
```

## Troubleshooting

### Logs show "SQLITE_ERROR"

Check:
1. Database file permissions: `ls -l data/sqlite/`
2. WAL mode enabled: `sqlite3 data/sqlite/docs.db "PRAGMA journal_mode"`
3. Extension loaded: Look for "[DB] Loaded sqlite-vec extension" in logs

### No results from search

Verify data:
```bash
sqlite3 data/sqlite/docs.db "SELECT COUNT(*) FROM chunks"
sqlite3 data/sqlite/docs.db "SELECT COUNT(*) FROM chunks_fts"
sqlite3 data/sqlite/docs.db "SELECT COUNT(*) FROM chunks_vec"
```

All counts should match.

### MCP server not responding

1. Check it's running: `ps aux | grep mcp-server`
2. Check logs (stderr): Look for "Server ready!"
3. Test with simple request (see above)
4. Verify stdio transport is configured correctly

## Support & Documentation

- **Full README**: `README.md` in project root
- **Schema**: `packages/core/src/store/schema.sql`
- **Type definitions**: `packages/core/src/store/types.ts`
- **Examples**: `data/raw/sample.md` shows expected format

## Performance Tips

1. **Batch ingestion**: Process multiple files at once (default: 10)
2. **Cache embeddings**: Add `embeddings_cache` table (not yet implemented)
3. **Increase k**: For better recall, use `k=10` or higher
4. **Tune alpha**: Adjust vector/BM25 weighting (default: 0.5)
5. **Index optimization**: `PRAGMA optimize` periodically

## Success Criteria

You're ready when:
- ✅ Ingestion completes without errors
- ✅ MCP server starts and logs "Server ready!"
- ✅ Claude Code can discover the tools
- ✅ `rag.search` returns relevant results
- ✅ `graph.neighbors` shows concept relationships

---

**Built with Claude Code** 🤖
