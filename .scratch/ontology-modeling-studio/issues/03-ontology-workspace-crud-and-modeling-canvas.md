# 03: Ontology workspace CRUD and interactive modeling canvas

**What to build:** In the `Ontologies` module, allow users to create, switch between, and manage independent business-domain/thematic Ontology Workspaces (each optionally associated with a primary OpenMetadata Domain) and manually author an Ontology's `Draft` state across all v1 meta-model primitives:
- `Object Types` and their `Properties` (API name, display name, data type, primary key designation, title/display property designation, synonyms, and enum value descriptions),
- `Link Types` (source Object, target Object, directionality, cardinality `1:1`, `1:N`, or `M:N`, and semantic description),
- `Metrics` (business definition, unit, granularity, and SQL formula placeholder) and `Business Filters` (reusable named business segments attached to an Object Type with `WHERE` predicate logic).

Users can author and inspect the Draft seamlessly across both an interactive node-edge modeling canvas (with automatic layout, zoom/pan, ER-style Object cards showing key properties, and labeled directed Link edges with cardinalities) and synchronized structured table views.

**Blocked by:** 01: Prefactor console shell and full-stack walking skeleton

**Status:** done

- [x] Users can create, rename, describe, and select multiple independent Ontology Workspaces from the sidebar, each initialized with a persistent mutable `Draft` state.
- [x] The interactive modeling canvas renders `Object Types` as structured cards (highlighting primary key and core properties) and `Link Types` as directed edges labeled with relationship name and cardinality (`1:1`, `1:N`, `M:N`), supporting zoom, pan, node selection, and automatic graph layout.
- [x] Users can switch between or co-view the visual canvas and structured editor tabs for `Objects & Properties`, `Links`, and `Metrics & Business Filters`.
- [x] Creating, editing, or deleting any `Object Type`, `Property`, `Link Type`, `Metric`, or `Business Filter` persists immediately to the workspace `Draft` and stays synchronized between the canvas and structured tables.
- [x] Automated tests cover Ontology Workspace CRUD, Draft meta-model persistence, and referential integrity when renaming or deleting Objects referenced by Links or Business Filters.
