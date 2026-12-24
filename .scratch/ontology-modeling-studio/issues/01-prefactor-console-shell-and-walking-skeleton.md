# 01: Prefactor console shell and full-stack walking skeleton

**What to build:** Streamline the Steward Console navigation down to the three core Ontology Modeling Studio surfaces (`OpenMetadata`, `Ontologies`, and `Agents`), retiring unrelated static demo views (`Task Templates` and `MCP Servers`), and connect the frontend to a live Node.js + TypeScript backend service backed by persistent relational storage (SQLite for local development, PostgreSQL-compatible for production). When a user opens the console, the top bar accurately reflects live backend and database connectivity rather than static mock state, and shared TypeScript domain types and automated tests run across both client and server.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Top-level navigation exposes only `Ontologies`, `Agents`, and `OpenMetadata`; legacy static demo pages (`Task Templates` and `MCP Servers`) are removed cleanly without broken links or dead routes.
- [x] A Node.js + TypeScript backend service starts alongside the frontend, connects to a persistent relational database (SQLite locally, configurable for PostgreSQL), and runs schema migrations/initialization automatically.
- [x] Client and server import domain contracts from a shared TypeScript schema/types boundary so API payloads are type-checked end-to-end.
- [x] The top bar status indicator reflects a real backend + database health check endpoint (showing live connected status when healthy and actionable error state when unreachable).
- [x] Automated test and typecheck scripts pass across frontend, shared types, and backend in one command.
