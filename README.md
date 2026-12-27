# Semcache Agent Skills (`semcache-io/skills`)

[![CI](https://github.com/semcache-io/skills/actions/workflows/ci.yml/badge.svg)](https://github.com/semcache-io/skills/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Official coding-agent and runtime skills for [Semcache](https://semcache.io) — compatible with **Claude Code**, **Cursor**, **OpenAI Codex**, **Windsurf**, **GitHub Copilot**, and any agent supporting the open [Agent Skills](https://agentskills.io) (`SKILL.md`) format.

## Quick Install (`npx skills`)

Install all Semcache skills across your detected coding agents in one command:

```bash
npx skills add semcache-io/skills
```

Or target a specific agent or skill:

```bash
# Install into Claude Code
npx skills add semcache-io/skills -a claude-code

# Install into Cursor
npx skills add semcache-io/skills -a cursor

# Install into Codex
npx skills add semcache-io/skills -a codex

# Install only the production SDK integration skill
npx skills add semcache-io/skills --skill semcache-integrate

# Install only the Enterprise Answer Store & Golden Lock skill
npx skills add semcache-io/skills --skill semcache-answer-store
```

## Included Skills

| Skill | Purpose | Best For |
|---|---|---|
| [`semcache-integrate`](skills/semcache-integrate/SKILL.md) | Integrates `@semcache/sdk` (including `@semcache/sdk/ai-sdk`), `semcache-sdk` (Python + OpenAI, Anthropic, LangGraph, LlamaIndex), Go, or Rust with deterministic `bundleVersion` scoping, observe-only rollout, client-side AES-256-GCM encryption, and observability hooks (Langfuse, Helicone, Braintrust). | B2B SaaS engineering teams adding Semcache to production apps |
| [`semcache-answer-store`](skills/semcache-answer-store/SKILL.md) | Guides architecture and SDK implementation for Semcache Enterprise Answer Store & Golden Lock change control — `documents[]` manifests, `bundleVersionFromManifest` / `bundle_version_from_manifest`, entry provenance & citations, scoped API keys (`golden_lock:bypass`, `golden_lock:manage`, `answer_store:curate`), and opt-in background `v2` staging (`stageCandidateProduce` / `stage_candidate_produce`). | Enterprise AI, GRC, and platform teams governing canonical policy answers with Golden Lock |
| [`semcache-mcp`](skills/semcache-mcp/SKILL.md) | Teaches coding and research agents how to look up cached answers, compute deterministic `bundle_version` fingerprints, compare document revisions (`cache_diff`), and store verified answers safely via `@semcache/mcp`. | Claude Code, Cursor, Codex, and MCP-enabled research agents |

## Cursor Project Rule (`.cursor/rules/semcache.mdc`)

If your team prefers an always-on Cursor rule alongside skills, copy [`rules/cursor/semcache.mdc`](rules/cursor/semcache.mdc) into `.cursor/rules/semcache.mdc` in your repository.

## Official Packages

- TypeScript / JS: `npm install @semcache/sdk` (`@semcache/sdk/ai-sdk` for Vercel AI SDK)
- Python: `uv add semcache-sdk` / `pip install semcache-sdk` *(note: install `semcache-sdk`, never the unrelated PyPI package `semcache`)*
- Rust: `cargo add semcache-sdk`
- Go: `go get github.com/semcache-io/semcache-go@latest`
- MCP Server: `npx -y @semcache/mcp`

Documentation: [semcache.io/docs](https://semcache.io/docs)
