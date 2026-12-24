# 04: Physical data catalog binding editor and schema-drift inspector

**What to build:** Let users attach `Table / View` assets from the connected OpenMetadata catalog (including cross-Domain selections) to an Ontology Workspace and author complete semantic-to-physical bindings required for downstream NL2SQL query generation:
- Bind each `Object Type` to one primary `Table / View` with an optional `WHERE` row filter predicate (e.g., extracting a sub-entity from a shared table) plus optional 1:1 joined extension tables and their join keys;
- Bind each `Property` to a physical column on the primary/extension table or a lightweight scalar SQL expression;
- Bind each `Link Type` either via direct foreign-key column pairs (`source.col = target.col`) or via an M:N intermediate bridge table (`source.pk = bridge.src_col AND bridge.dst_col = target.pk`);
- Bind `Metrics` and `Business Filters` to their referenced physical tables/columns and parameterized SQL / `WHERE` expressions.

The Studio continuously compares saved bindings against current OpenMetadata table/column metadata and visually flags unbound items or broken references caused by upstream catalog schema drift.

**Blocked by:** 02: OpenMetadata connection center and catalog tree explorer, 03: Ontology workspace CRUD and interactive modeling canvas

**Status:** done

- [x] Users can open a catalog picker inside an Ontology Workspace, select `Table / View` assets across multiple OpenMetadata Domains/Schemas, and view the workspace's selected catalog scope.
- [x] Users can configure and persist `Object Type` bindings (primary table FQN, optional `WHERE` row filter, and optional 1:1 extension table joins) and see bound table badges directly on canvas Object cards and in the `Bindings` view.
- [x] Users can map `Properties` to physical columns (via column dropdowns populated from bound tables) or scalar SQL expressions, and configure `Link Type` bindings using either FK column pairs or a bridge table with source/target join columns.
- [x] Users can bind `Metrics` and `Business Filters` to source table/column FQNs alongside their SQL expressions / `WHERE` predicates.
- [x] A schema-drift check against live OpenMetadata highlights any bound table or column that no longer exists or changed incompatibly, surfacing clear visual indicators on affected Objects, Links, Metrics, and Filters.
- [x] Automated tests cover all four physical binding shapes (filtered primary + 1:1 extension table, scalar property expression, FK vs. bridge-table link, metric/filter bindings) and schema-drift detection when a mocked OpenMetadata table drops or renames a bound column.
