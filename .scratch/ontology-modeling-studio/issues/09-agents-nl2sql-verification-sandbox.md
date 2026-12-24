# 09: Agents NL2SQL verification sandbox (Draft vs. Published OpenMetadata dual-mode)

**What to build:** Transform the `Agents` module into an interactive NL2SQL Verification Sandbox so data stewards can validate whether their Ontology and physical bindings accurately answer real business questions both **before** and **after** publishing. Users pick an Ontology Workspace, toggle between **Studio Draft Mode** (pre-publish dry-run against the local Draft snapshot) and **Published OpenMetadata Mode** (live retrieval from OpenMetadata using keyword/context search + `get_concept_context` / `get_entity_details`, gracefully supporting OpenMetadata instances without vector embeddings enabled), ask natural-language data questions, and inspect an explainable step-by-step trace:
1. Recalled `Object Types`, `Link Types`, `Metrics`, and `Business Filters`,
2. Resolved physical tables, columns, `WHERE` filters, and `JOIN ON` paths,
3. Generated executable SQL query, and
4. Static SQL AST validation against OpenMetadata table/column schemas and data types alongside PII-safe sample value verification (with a clean extension seam for optional read-only test database execution).

**Blocked by:** 08: Idempotent OpenMetadata release publisher, dual-channel contract, and one-click rollback

**Status:** done

- [x] Users can select an Ontology Workspace in the `Agents` view and switch between `Studio Draft` (unpublished preview) and `OpenMetadata Published` (live OpenMetadata retrieval) evaluation modes.
- [x] In `OpenMetadata Published` mode, semantic retrieval resolves concepts, dual-channel binding contracts, metrics, and table schemas solely from OpenMetadata APIs, working reliably even when OpenMetadata vector semantic search is disabled.
- [x] Asking a natural-language data question renders a structured 4-stage trace showing recalled ontology elements, bound physical tables/columns and join paths, the generated SQL statement, and static SQL validation results.
- [x] Static SQL validation parses the generated SQL and verifies that every referenced table, column, join key, and filter predicate matches the bound OpenMetadata schema types (flagging hallucinated columns or missing joins as actionable modeling diagnostics).
- [x] Automated end-to-end tests verify multi-table join and metric/filter SQL generation plus AST schema validation across both `Studio Draft` and `OpenMetadata Published` modes.
