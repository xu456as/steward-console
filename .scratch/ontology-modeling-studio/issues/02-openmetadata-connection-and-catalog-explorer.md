# 02: OpenMetadata connection center and catalog tree explorer

**What to build:** In the `OpenMetadata` module, let an operator configure and persist the corporate OpenMetadata server URL and Bot JWT credential, run an on-demand connectivity check that also bootstraps required Custom Properties on OpenMetadata (`glossaryTerm`, `metric`, and `table` entity types), and explore the live data catalog. Users can browse and search across OpenMetadata Domains, Database Services, Databases, Schemas, and `Table / View` assets, and inspect any asset's full schema (columns, data types, comments, primary/foreign keys), upstream/downstream lineage summary, existing governance tags/glossary terms, and PII-safe low-cardinality enum sample values.

**Blocked by:** 01: Prefactor console shell and full-stack walking skeleton

**Status:** done

- [x] Users can save and update the OpenMetadata server base URL and Bot JWT credential from the `OpenMetadata` view (persisted securely on the backend without exposing raw tokens back to browser storage) and trigger a live connection test.
- [x] Connection verification checks read/write permissions against OpenMetadata and idempotently registers the Studio's required Custom Properties (`extension` fields such as `ontologyVersion`, `bindingSpecJson`, and `joinSpecJson`) via OpenMetadata's `/api/v1/metadata/types` endpoints.
- [x] Users can browse and keyword-filter the live OpenMetadata hierarchy by Domain as well as Service / Database / Schema to find `Table` and `View` assets across domains.
- [x] Selecting a `Table` or `View` displays its column list (types, descriptions, PK/FK constraints), table/column lineage summary, existing classification tags and glossary terms, and low-cardinality distinct sample values.
- [x] Any column carrying sensitive OpenMetadata classification tags (such as `PII.Sensitive`) automatically has its sample data values masked/excluded before leaving the backend.
- [x] Automated integration/contract tests verify connection validation, Custom Property bootstrapping idempotency, catalog pagination/filtering, and PII sample masking.
