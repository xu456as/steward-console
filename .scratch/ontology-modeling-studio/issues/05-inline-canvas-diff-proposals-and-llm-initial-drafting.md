# 05: Inline canvas diff proposal engine and LLM initial ontology drafting

**What to build:** Enable configurable LLM connectivity (OpenAI-compatible / mainstream LLM endpoints) and let users generate an initial `v0` Ontology + Physical Binding draft from the workspace's selected OpenMetadata catalog tables (`<= 25` tables in direct mode). Rather than overwriting the workspace Draft silently, LLM output lands as a structured **Change Proposal (Patch Diff)** rendered directly in-place on the modeling canvas and structured tables (visually distinguishing added, modified, and deleted Objects, Properties, Links, Metrics, Filters, and Bindings). Users can accept or reject changes element-by-element directly on the canvas/tables, manually tweak a proposed item before accepting it, or bulk Accept All / Reject All.

**Blocked by:** 04: Physical data catalog binding editor and schema-drift inspector

**Status:** done

- [x] Operators can configure the LLM provider endpoint, model name, and credentials via environment or Studio settings and verify LLM connectivity.
- [x] Triggering initial AI drafting on selected OpenMetadata tables (`<= 25` tables) assembles table/column schemas, PK/FK constraints, lineage SQL, existing tags/glossary terms/metrics, and PII-masked low-cardinality enum samples, and produces a valid structured Ontology + Binding proposal.
- [x] Pending proposals render inline on the interactive canvas (green dashed/highlighted added nodes and edges, amber modified badges, red deleted markers) and in the structured editor/binding tables with field-level before/after diffs.
- [x] Users can accept or reject individual proposed Objects, Properties, Links, Metrics, Business Filters, or Bindings directly from the canvas/table controls, edit any proposed item's fields/bindings prior to accepting, or trigger bulk Accept All / Reject All.
- [x] Accepted proposal items merge cleanly into the workspace `Draft`, while rejected items disappear without mutating unaffected Draft elements.
- [x] Automated tests verify PII exclusion in assembled LLM prompts, structured proposal schema validation/repair, partial accept/reject + edit-before-accept reducer logic, and full-batch acceptance.
