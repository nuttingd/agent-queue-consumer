# Implementation Plan: OpenAI-Compatible Agent Backend

**Branch**: `004-openai-agent-backend` | **Date**: 2026-02-22 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/004-openai-agent-backend/spec.md`

## Summary

Extract the LLM execution logic from the hardcoded Claude Agent SDK dependency into a pluggable `AgentBackend` interface. Add an `OpenAiAgentBackend` implementation using the `openai` npm package that provides full tool calling parity (multi-turn, parallel tool calls, timeouts). The Claude backend wraps the existing behavior. Backward compatibility is preserved by defaulting to Claude when no backend is specified.

## Technical Context

**Language/Version**: TypeScript 5.x, targeting ES2022, Node.js 18+
**Primary Dependencies**: `openai` (new, optional peer dep), `@anthropic-ai/claude-agent-sdk` (existing), `zod` v4 (existing, used for `z.toJSONSchema()`)
**Storage**: N/A
**Testing**: Vitest (existing — unit, contract, integration test structure)
**Target Platform**: Node.js 18+ (npm library)
**Project Type**: Library
**Performance Goals**: N/A (library — performance is bounded by the LLM API latency)
**Constraints**: `openai` must be an optional peer dependency (not required for Claude-only users)
**Scale/Scope**: ~8 new/modified source files, ~4 new test files

## Constitution Check

No constitution file found. No gates to evaluate.

## Project Structure

### Documentation (this feature)

```text
specs/004-openai-agent-backend/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── agent-backend.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── types/
│   ├── agent-backend.ts          # NEW — AgentBackend interface
│   ├── consumer-config.ts        # MODIFIED — add agentBackend? field
│   └── index.ts                  # MODIFIED — export new types
├── backends/
│   ├── claude-agent-backend.ts   # NEW — wraps existing Claude SDK logic
│   └── openai-agent-backend.ts   # NEW — OpenAI chat completions + tool loop
├── core/
│   ├── task-processor.ts         # MODIFIED — delegate to agentBackend
│   └── consumer.ts               # MODIFIED — pass agentBackend to processTask
└── index.ts                      # MODIFIED — export new backends

tests/
├── unit/
│   ├── backends/
│   │   └── openai-agent-backend.test.ts   # NEW — mock OpenAI SDK
│   └── core/
│       └── task-processor.test.ts          # MODIFIED — test backend delegation
├── contract/
│   └── agent-backend.contract.test.ts      # NEW — shared contract tests
└── integration/
    └── (existing tests — must still pass)
```

**Structure Decision**: Follows the existing single-project structure. New `src/backends/` directory mirrors the pattern of `src/adapters/` for queue adapters. The OpenAI backend is a new subpath export (`./openai-backend`) following the adapter pattern.
