# 08: Idempotent OpenMetadata release publisher, dual-channel contract, and one-click rollback

**What to build:** Connect sealed Ontology version snapshots to the corporate OpenMetadata server through an idempotent Desired-State Reconciler so OpenMetadata always exposes the single active version cleanly to downstream data Q&A agents:
- Upsert 1 dedicated managed `Glossary` per Ontology Workspace (recording the active `ontologyVersion` in `extension`);
- Upsert top-level `GlossaryTerm`s for `Object Types` (`OntologyRole.ObjectType`), `Link Types` (`OntologyRole.LinkType`, linked via `relatedTerms`), and `Business Filters` (`OntologyRole.RuleOrLogic`), encoding inlined `Properties`, primary keys, `WHERE` filters, 1:1 extension joins, and FK/bridge-table `JOIN ON` contracts via **both** registered `extension` JSON fields and a standardized Markdown Semantic SQL Contract block at the end of `description` (plus aggregated synonyms for keyword discoverability);
- Upsert native OpenMetadata `Metric` entities (`metricExpression` SQL, unit, granularity) and establish SQL `Lineage` edges from physical source tables to each Metric;
- Non-invasively patch managed `GlossaryTerm` tags onto bound OpenMetadata tables and columns while strictly preserving all external governance tags (`PII.*`, `Tier.*`, unrelated glossaries);
- Track sync job lifecycle (`SYNCING -> SYNCED / SYNC_FAILED`) with 1-click idempotent retry, surface OpenMetadata `In Review` approval states when glossary reviewers are configured, and support **1-click Rollback** to any historical version snapshot (detaching obsolete managed table/column tags and executing `hardDelete=true` on removed managed `GlossaryTerm` and `Metric` entities so OpenMetadata search never returns stale definitions).

**Blocked by:** 07: Pre-publish validation gate and atomic version snapshots with version diff

**Status:** done

- [x] Publishing a sealed version projects the entire active snapshot into the Ontology's managed OpenMetadata `Glossary`, `GlossaryTerm`s, `Metric`s, `Lineage` edges, and Table/Column `tags` with dual-channel (`extension` JSON + `description` Markdown SQL Contract) metadata.
- [x] Existing non-managed tags on OpenMetadata tables and columns (such as `PII.Sensitive`, `Tier.Tier1`, or external business glossaries) remain 100% untouched across initial publish, re-publish, and rollback.
- [x] If a multi-step REST sync fails midway, the release enters `SYNC_FAILED` with step-level error details, and clicking "Retry Sync" idempotently converges OpenMetadata to the target snapshot without duplicating entities or tags.
- [x] When an OpenMetadata glossary has `reviewers` configured and holds updates in `Draft / In Review`, Studio detects and surfaces the pending-approval status clearly instead of falsely reporting live activation.
- [x] Rolling back to a prior version `vK` (or publishing `vN+1` that deletes concepts/metrics) detaches removed managed tags from tables/columns, deletes removed managed `GlossaryTerm` and `Metric` entities with `hardDelete=true`, and marks `vK` as the active published version.
- [x] Automated tests verify initial publish, idempotent retry after simulated partial failure, external-tag preservation, dual-channel contract formatting, and clean `hardDelete=true` removal upon version rollback.
