# @doc-as-knowledge/agent

AI SDK v5 agent for documentation retrieval and question answering.

## Features

- 🤖 **Multi-step Agent**: Uses AI SDK v5 to build a documentation specialist agent
- 🔍 **Smart Retrieval**: Combines vector search, full-text search, and knowledge graph expansion
- 📎 **Citations**: Provides source citations for all answers
- 🧪 **AI-Powered Testing**: Comprehensive test suite with LLM-based evaluators

## Usage

```typescript
import { createDocsAgent } from '@doc-as-knowledge/agent';
import { createStore } from '@doc-as-knowledge/core';

const store = createStore({
  dbPath: './data/docs.db',
  vectorExtension: 'sqlite-vec',
  embeddingDimensions: 1536,
});

const agent = createDocsAgent({
  store,
  openaiApiKey: process.env.OPENAI_API_KEY,
  model: 'gpt-4o-mini',
});

const result = await agent.answer({
  query: 'How do I use tools in AI SDK?',
  k: 5,
  maxSteps: 5,
});

console.log(result.text);
console.log('Citations:', result.citations);
```

## Testing

This package includes a comprehensive test suite using **AI-powered evaluators** to assess agent behavior.

### Test Types

1. **Core Functionality Tests**: Evaluate agent responses on various question types
2. **Edge Case Tests**: Test handling of unusual or off-topic queries
3. **Tool Usage Efficiency**: Assess how efficiently the agent uses its tools
4. **Citation Quality**: Evaluate the quality and relevance of citations
5. **Performance Tests**: Measure response times
6. **Consistency Tests**: Ensure consistent quality across similar queries

### Running Tests

```bash
# Run all agent tests (includes AI evaluators - takes several minutes)
pnpm test

# Run only fast smoke tests (no evaluators)
pnpm test:smoke

# Watch mode
pnpm test:watch

# With coverage
pnpm test:coverage

# Skip expensive evaluator tests during development
SKIP_AGENT_TESTS=true pnpm test
```

### AI Evaluators

The test suite uses AI SDK v5 to create **evaluator agents** that assess:

- **Accuracy** (0-1): Is the information correct?
- **Relevance** (0-1): Does it address the query?
- **Completeness** (0-1): Are all aspects covered?
- **Tool Usage** (0-1): Are tools used efficiently?
- **Citations** (0-1): Are citations relevant and sufficient?

Each test case defines minimum threshold scores. The evaluators use GPT-4o-mini to analyze agent responses and provide detailed reasoning for their scores.

### Example Test Output

```
🧪 Test 1/10: What are tools in AI SDK and how do I use them?
⏱️  Response time: 3421ms
📊 Tool calls: 2
📎 Citations: 3
🔍 Running AI evaluators...
⏱️  Evaluation time: 2145ms
📊 Scores:
   Overall: 82.5%
   Accuracy: 85.0%
   Relevance: 90.0%
   Completeness: 75.0%
   Tool Usage: 80.0%
   Citations: 82.5%
✅ Evaluation passed all thresholds
```

### Test Fixtures

Test cases are defined in `src/test-fixtures.ts`. You can add more test cases by following the `AgentTestCase` interface:

```typescript
{
  query: 'How do I build an agent?',
  description: 'Complex question about agents',
  expectedAspects: [
    'What is an agent',
    'Agent class or pattern',
    'Multi-step tool execution',
  ],
  minAccuracyScore: 0.7,
  minRelevanceScore: 0.8,
  minCompletenessScore: 0.6,
  minOverallScore: 0.7,
}
```

## Architecture

### Agent Tools

The agent has access to three tools:

1. **fetch_context**: Semantic search for relevant documentation chunks
2. **graph_expand**: Explore related concepts in the knowledge graph
3. **fetch_chunks**: Fetch specific chunks and their neighbors for more context

### System Prompt

The agent uses a dynamic system prompt that:
- Provides context about available documentation
- Lists key concepts from the knowledge graph
- Defines a researcher workflow with clear tool usage guidelines
- Encourages iterative investigation and multiple citations

## Development

```bash
# Build
pnpm build

# Type check
pnpm typecheck

# Watch mode
pnpm dev
```

## Environment Variables

- `OPENAI_API_KEY`: Required for agent and evaluators
- `SKIP_AGENT_TESTS`: Set to `true` to skip expensive evaluator tests

## Learn More

- [AI SDK v5 Documentation](https://sdk.vercel.ai/docs)
- [Building Agents Guide](https://sdk.vercel.ai/docs/agents)
- [Testing with AI SDK](https://sdk.vercel.ai/docs/ai-sdk-core/testing)
