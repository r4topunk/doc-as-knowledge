**You are Claude Code 4.5.**
**Goal:** On my MacBook (fish shell, Node v24), build a minimal, production-grade MVP of a “docs-as-agent” service with: local-first RAG over a documentation corpus, lightweight graph memory, searchable history, and an **MCP server** exposing tools for A2A (agent-to-agent) use. Keep the design simple, modular, and ready to add rate-limits and Coinbase **x402** payments later.

### Ground rules

* Use clear, small steps; explain each action and expected artifact.
* Prefer **SQLite** + **FTS5** + a **vector extension** over external DBs.
* Keep everything deterministic and scriptable (no UI).
* Output: file layout, configs, and all scripts I must run (but don’t paste code unless I ask).
* Always return responses with rationale, acceptance criteria, and follow-up checks.

### Core libraries & docs (use current stable versions)

* **MCP TypeScript SDK** (server & tools): [https://modelcontextprotocol.io/docs/sdk](https://modelcontextprotocol.io/docs/sdk) and repo: [https://github.com/modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk). Cite the June 18, 2025 spec while designing tool schemas. ([Model Context Protocol][1])
* **SQLite vector extension**: prefer **sqlite-vec** (successor to sqlite-vss) for portability; keep a fallback path for **sqlite-vss**.

  * sqlite-vec site/docs: [https://alexgarcia.xyz/sqlite-vec/](https://alexgarcia.xyz/sqlite-vec/) and repo: [https://github.com/asg017/sqlite-vec](https://github.com/asg017/sqlite-vec). Note that it’s pre-v1. ([alexgarcia.xyz][2])
  * sqlite-vss (fallback): [https://github.com/asg017/sqlite-vss](https://github.com/asg017/sqlite-vss) and NPM info if needed. ([GitHub][3])
* **SQLite client**: **better-sqlite3** (latest: 12.4.1 as of Sep 2025). Docs/releases: [https://www.npmjs.com/package/better-sqlite3](https://www.npmjs.com/package/better-sqlite3) and [https://github.com/WiseLibs/better-sqlite3/releases](https://github.com/WiseLibs/better-sqlite3/releases). ([npm][4])
* **Embeddings** (pick one, make both pluggable):

  * Local-first: **Transformers.js** (latest 3.x; confirm current tag, e.g., 3.7.0) docs/releases: [https://huggingface.co/docs/transformers.js/en/](https://huggingface.co/docs/transformers.js/en/) and [https://github.com/xenova/transformers.js/releases](https://github.com/xenova/transformers.js/releases). ([Hugging Face][5])
  * API: **OpenAI text-embedding-3-large** or **Jina Embeddings**; design an interface that lets me switch via config. Docs: [https://platform.openai.com/docs/models/text-embedding-3-large](https://platform.openai.com/docs/models/text-embedding-3-large) and [https://api.jina.ai/redoc](https://api.jina.ai/redoc) (overview: [https://jina.ai/embeddings/](https://jina.ai/embeddings/)). ([OpenAI Platform][6])
* **Markdown splitting**: model with *MarkdownHeaderTextSplitter* behavior (track headers & paths). Use this as conceptual guidance: [https://python.langchain.com/docs/how_to/markdown_header_metadata_splitter/](https://python.langchain.com/docs/how_to/markdown_header_metadata_splitter/) and API ref: [https://python.langchain.com/api_reference/text_splitters/markdown/langchain_text_splitters.markdown.MarkdownHeaderTextSplitter.html](https://python.langchain.com/api_reference/text_splitters/markdown/langchain_text_splitters.markdown.MarkdownHeaderTextSplitter.html). ([LangChain][7])

---

## Phase 0 — Environment sanity & project skeleton

**What to do**

1. Confirm Node v24, fish shell, and basic toolchain availability; note any macOS SQLite quirks.
2. Propose a **pnpm workspaces** monorepo layout:

   * `apps/mcp-server` (MCP server with tools)
   * `packages/core` (ingest, RAG, graph, store)
   * `data/raw` (docs), `data/sqlite` (database)
3. Specify package choices with versions and why (esp. `better-sqlite3@12.4.x`, `sqlite-vec` or `sqlite-vss` binding, embeddings option). Include links above. ([GitHub][8])

**Acceptance criteria**

* I have a clean workspace with `package.json`, `pnpm-workspace.yaml`, and scoped packages stubbed.

---

## Phase 1 — Data model & storage contracts

**What to do**

1. Define tables for `documents`, `chunks`, **FTS5** mirror, `nodes`, `edges`, `interactions`, `saved_searches`, and `quotas`.
2. Decide the vector extension default (**sqlite-vec**) and create DDL notes for vector columns and indices; provide the alternative (`sqlite-vss`) mapping if I toggle a flag. ([alexgarcia.xyz][2])
3. Specify how you’ll store `heading`/`path` for each chunk and how FTS5 syncs with base rows.
4. Define a simple **scoring mix** (BM25 + cosine) and room for a re-rank step.

**Acceptance criteria**

* A schema spec with column names, types, and constraints; a migration plan; a documented scoring formula.

---

## Phase 2 — Ingestion pipeline (Markdown first)

**What to do**

1. Describe a streaming ingestion: enumerate files under `data/raw`, extract text, split by **header-aware** rules, produce chunks (target ~400–800 tokens). Use the referenced header-splitter behavior to preserve header paths in metadata. ([LangChain][7])
2. Define an **embeddings provider interface** with two implementations:

   * Local (Transformers.js; choose a widely available sentence model) and specify how to warm it. Docs above. ([Hugging Face][5])
   * API (OpenAI or Jina). Add config keys and token handling expectations. ([OpenAI Platform][6])
3. Explain how to backfill FTS5 and vector indexes after inserts.

**Acceptance criteria**

* I can point at a folder of `.md/.mdx/.txt`, run the ingest workflow, and the DB shows documents, chunks, FTS entries, and vectors.

---

## Phase 3 — Retrieval & answer synthesis

**What to do**

1. Specify a **hybrid retrieval**: top-K vector + top-K BM25 → merged, deduped, path-aware context, capped at a token budget.
2. Define the **answer shape**: `{ text, citations: [{uri, path, snippet, chunk_id}], used_graph: [{node, neighbors: [{node, type}]}] }`.
3. Describe a **strict mode** (confidence threshold) that returns guidance when recall is low.
4. If you include re-ranking, state when to call it and how to bound latency (optional).

**Acceptance criteria**

* A reproducible retrieval procedure and a deterministic output shape with citations.

---

## Phase 4 — Graph memory (lightweight)

**What to do**

1. Propose heuristic node extraction from headings, bold/code tokens, and co-occurrence within chunks.
2. Define edge types: `relates_to`, `uses`, `extends`, etc.
3. Provide a `neighbors(key, depth)` contract and normalization for `key`.

**Acceptance criteria**

* I can query neighbors for a concept and get stable results from the local DB.

---

## Phase 5 — **MCP server** (A2A interface)

**What to do**

1. Implement an MCP server exposing tools (by contract) **without leaking internal schema**:

   * `rag.answer({ query, k? })`
   * `rag.search({ query, k? })`
   * `graph.neighbors({ key, depth? })`
   * `memory.save({ query, notes? })`
   * `memory.last({ limit? })`
2. Follow the MCP spec (tool JSON schemas, stdio transport). Provide registration notes so my code-agent can connect by name. Cite SDK and spec. ([Model Context Protocol][1])

**Acceptance criteria**

* My code-agent can call `rag.answer` and receive text + citations; `graph.neighbors` returns nodes/edges.

---

## Phase 6 — Search & memory UX

**What to do**

1. Define *saved searches* and *interactions* logging policy (store query, answer text, timestamps, citations).
2. Provide a summarization note for listing recent interactions (e.g., last 10 with truncated text).
3. Add a synonym list hook (manual mapping) to improve recall over time.

**Acceptance criteria**

* I can persist and retrieve searches and see a short list of recent interactions.

---

## Phase 7 — Rate limiting (local) & keys

**What to do**

1. Propose a simple **quota** scheme: `quotas(key, remaining, reset_at)`.
2. Specify middleware order for the MCP server: parse `clientId`/`apiKey` from metadata, enforce quotas, then route.
3. Provide reset semantics (e.g., daily UTC noon rollover).

**Acceptance criteria**

* Calls beyond quota receive a structured, MCP-style error with a retry hint.

---

## Phase 8 — Coinbase **x402** payment hooks (future-ready)

**What to do**

1. Define a validation hook that checks an `x402-receipt` in MCP metadata; on success, mark interaction as `paid` with `tx_id`.
2. Sketch a per-tool price model (`rag.answer` more expensive).
3. Document a local “demo verifier” stub I can swap later for the real Coinbase verifier.

**Acceptance criteria**

* A documented extension point; I understand exactly where to plug real x402 verification.

---

## Phase 9 — Quality gates, ops, and docs

**What to do**

1. Propose basic tests for ingest, retrieval, and MCP tool contracts (shape & determinism).
2. Provide runbooks: “ingest new docs”, “rebuild vectors”, “rotate embeddings provider”.
3. Write concise README sections explaining architecture, trade-offs, and how to register the MCP in a client.

**Acceptance criteria**

* I can follow the README to run ingest and answer questions from my code-agent with citations.

---

### Implementation notes & constraints

* Keep the local-first path **default** (sqlite-vec + Transformers.js), with a switch to API embeddings (OpenAI/Jina) for larger corpora. ([alexgarcia.xyz][2])
* Favor **better-sqlite3** for sync simplicity and performance in Node. ([npm][4])
* When mapping sqlite-vec ↔ sqlite-vss, clearly call out differences (table types, index DDL, distance metrics). ([GitHub][9])
* Use the MCP SDK patterns for tool schemas and metadata; align with the 2025-06-18 spec. ([Model Context Protocol][1])
* For markdown splitting, preserve header paths for better citations. Use the referenced splitter behavior as guidance. ([LangChain][7])

---

### Deliverables I expect from you (Claude)

* A **checklist** per phase with the exact files, configurations, and scripts I must run in fish shell.
* Clear **success criteria** and **troubleshooting tips** (e.g., how to verify FTS5 is active; how to load the sqlite vector extension; how to confirm MCP tools are visible to a client).
* A short **post-setup test**: ingest a tiny sample doc set, ask `rag.answer("How to install X?")`, and show a JSON-shaped response with citations (don’t print full code unless I request it).
* A final **“Next steps”** note to extend to PDFs/HTML and add re-ranking.

If anything is ambiguous, propose the simplest default and proceed.

[1]: https://modelcontextprotocol.io/docs/sdk?utm_source=chatgpt.com "SDKs"
[2]: https://alexgarcia.xyz/sqlite-vec/?utm_source=chatgpt.com "sqlite-vec - Alex Garcia"
[3]: https://github.com/asg017/sqlite-vss?utm_source=chatgpt.com "asg017/sqlite-vss: A SQLite extension for efficient vector ..."
[4]: https://www.npmjs.com/package/better-sqlite3?utm_source=chatgpt.com "better-sqlite3"
[5]: https://huggingface.co/docs/transformers.js/en/index?utm_source=chatgpt.com "Transformers.js"
[6]: https://platform.openai.com/docs/models/text-embedding-3-large?utm_source=chatgpt.com "Text Embedding 3 Large"
[7]: https://python.langchain.com/docs/how_to/markdown_header_metadata_splitter/?utm_source=chatgpt.com "How to split Markdown by Headers"
[8]: https://github.com/WiseLibs/better-sqlite3/releases?utm_source=chatgpt.com "Releases · WiseLibs/better-sqlite3"
[9]: https://github.com/asg017/sqlite-vec?utm_source=chatgpt.com "asg017/sqlite-vec: A vector search ..."

