# 07: Pre-publish validation gate and atomic version snapshots with version diff

**What to build:** Introduce whole-ontology atomic version control (`Draft -> Published v1, v2...`) gated by a two-tier pre-publish validation check. Before freezing a release snapshot, the Studio evaluates:
- **Blocking Errors** (must be zero to proceed): unresolved pending AI proposals, bound OpenMetadata tables/columns missing due to schema drift, `Object Types` lacking a primary table or primary key property, `Link Types` missing source/target Objects or join column pairs, and `Metrics / Business Filters` with invalid SQL syntax or unknown table/column references;
- **Non-blocking Warnings** (require explicit confirmation): logical properties without physical column bindings, missing descriptions/synonyms, or remote drift detected on managed OpenMetadata entities modified outside Studio since the last publish.

Passing validation freezes an immutable whole-ontology snapshot (capturing all semantic elements and physical bindings together with release notes and operator attribution) and lets users inspect a structured Semantic + Binding Diff between `Draft` and any historical version or between any two versions (`vN` vs. `vM`).

**Blocked by:** 05: Inline canvas diff proposal engine and LLM initial ontology drafting

**Status:** done

- [x] Clicking "Publish Version" runs the two-tier validation gate and displays categorized Blocking Errors (which prevent release creation and deep-link to the offending canvas/table element) and Non-blocking Warnings (including remote OpenMetadata drift alerts).
- [x] Confirming release creation freezes an immutable whole-ontology version snapshot (`v1`, `v2`, ...) storing all `Object Types`, `Properties`, `Link Types`, `Metrics`, `Business Filters`, physical bindings, release notes, timestamp, and operator identity.
- [x] Subsequent edits occur in the workspace's mutable `Draft` without altering any sealed historical version snapshot.
- [x] Users can open a Version History & Diff view to compare `Draft` against the active release or compare any two sealed versions (`vA` vs. `vB`), clearly seeing added/modified/removed semantic definitions, properties, relationships, SQL expressions, and table/column bindings.
- [x] Automated tests verify every blocking error rule, warning confirmation flow, snapshot immutability under subsequent Draft mutations, and version-to-version diff calculation.
