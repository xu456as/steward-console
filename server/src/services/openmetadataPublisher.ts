import type {
  BusinessFilterSpec,
  LinkTypeSpec,
  ObjectTypeSpec,
  OntologyDraft,
  OntologyVersionRecord,
  ReleaseSyncDetails,
  ReleaseSyncStatus,
  ReleaseSyncStep,
} from '@shared'
import type { OpenMetadataClient } from './openmetadataClient.js'
import type { OpenMetadataSettingsService } from './openmetadataSettings.js'
import type { OntologyWorkspaceService } from './ontologyWorkspaceService.js'
import type { ValidationAndVersionService } from './validationAndVersionService.js'

export function managedGlossaryNameForWorkspace(workspaceId: string, workspaceName: string): string {
  const slug = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24)
  return `Ontology_${slug || 'studio'}_${workspaceId}`
}

export function managedMetricNameForWorkspace(workspaceId: string, apiName: string): string {
  return `${workspaceId}__${apiName}`
}

export function formatObjectDualChannel(
  obj: ObjectTypeSpec,
  versionLabel: string,
): { description: string; bindingSpecJson: string; synonyms: string[] } {
  const bindingSpec = {
    role: 'OntologyRole.ObjectType',
    ontologyVersion: versionLabel,
    objectId: obj.id,
    apiName: obj.apiName,
    displayName: obj.displayName,
    primaryTableFqn: obj.binding?.primaryTableFqn ?? '',
    rowFilterSql: obj.binding?.rowFilterSql ?? '',
    extensionTables: obj.binding?.extensionTables ?? [],
    primaryKeys: obj.properties.filter((p) => p.isPrimaryKey).map((p) => p.apiName),
    titleProperty: obj.properties.find((p) => p.isTitle)?.apiName ?? null,
    properties: obj.properties.map((p) => ({
      apiName: p.apiName,
      displayName: p.displayName,
      dataType: p.dataType,
      isPrimaryKey: p.isPrimaryKey,
      isTitle: p.isTitle,
      synonyms: p.synonyms,
      enumDescriptions: p.enumDescriptions,
      binding: p.binding,
    })),
  }

  const propLines = obj.properties.map((p) => {
    const mapStr =
      p.binding?.mode === 'expression'
        ? `EXPR: \`${p.binding.sqlExpression}\``
        : p.binding?.columnName
          ? `\`${p.binding.tableFqn || obj.binding?.primaryTableFqn || ''}.${p.binding.columnName}\``
          : '_unbound_'
    const flags = [p.isPrimaryKey ? 'PK' : '', p.isTitle ? 'Title' : ''].filter(Boolean).join(', ')
    return `| \`${p.apiName}\` | ${p.displayName} | ${p.dataType} | ${flags || '—'} | ${mapStr} |`
  })

  const extLines = (obj.binding?.extensionTables ?? []).map(
    (e) => `- ${e.joinType} JOIN \`${e.tableFqn}\` ON \`primary.${e.primaryColumn} = ${e.alias || 'ext'}.${e.extensionColumn}\``,
  )

  const markdownContract = [
    obj.description.trim() || `${obj.displayName} semantic Object Type.`,
    '',
    '---',
    '## Semantic SQL Contract',
    `- **Role**: \`OntologyRole.ObjectType\``,
    `- **Version**: \`${versionLabel}\``,
    `- **Primary Table**: \`${obj.binding?.primaryTableFqn || 'UNBOUND'}\``,
    ...(obj.binding?.rowFilterSql ? [`- **Row Filter WHERE**: \`${obj.binding.rowFilterSql}\``] : []),
    ...(extLines.length > 0 ? ['- **1:1 Extension Joins**:', ...extLines] : []),
    '',
    '| Property API | Display Name | Type | Role | Physical Binding |',
    '| --- | --- | --- | --- | --- |',
    ...(propLines.length > 0 ? propLines : ['| — | — | — | — | — |']),
  ].join('\n')

  const synonymSet = new Set<string>([
    ...obj.synonyms,
    obj.displayName,
    obj.apiName,
    ...obj.properties.flatMap((p) => [p.displayName, ...p.synonyms]),
  ])
  const synonyms = Array.from(synonymSet)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30)

  return {
    description: markdownContract,
    bindingSpecJson: JSON.stringify(bindingSpec),
    synonyms,
  }
}

export function formatLinkDualChannel(
  link: LinkTypeSpec,
  sourceObj: ObjectTypeSpec | undefined,
  targetObj: ObjectTypeSpec | undefined,
  versionLabel: string,
): { description: string; joinSpecJson: string; synonyms: string[] } {
  const srcTbl = sourceObj?.binding?.primaryTableFqn ?? ''
  const dstTbl = targetObj?.binding?.primaryTableFqn ?? ''

  let joinOnSql = ''
  if (link.binding?.mode === 'bridge_table') {
    joinOnSql = `${srcTbl}.${link.binding.sourceKeyColumn} = ${link.binding.bridgeTableFqn}.${link.binding.bridgeSourceColumn} AND ${link.binding.bridgeTableFqn}.${link.binding.bridgeTargetColumn} = ${dstTbl}.${link.binding.targetKeyColumn}`
  } else if (link.binding?.mode === 'foreign_key') {
    joinOnSql = link.binding.joinColumns
      .map((p) => `${srcTbl}.${p.sourceColumn} = ${dstTbl}.${p.targetColumn}`)
      .join(' AND ')
  }

  const joinSpec = {
    role: 'OntologyRole.LinkType',
    ontologyVersion: versionLabel,
    linkId: link.id,
    apiName: link.apiName,
    displayName: link.displayName,
    sourceObject: sourceObj?.apiName ?? link.sourceObjectId,
    targetObject: targetObj?.apiName ?? link.targetObjectId,
    sourceTableFqn: srcTbl,
    targetTableFqn: dstTbl,
    direction: link.direction,
    cardinality: link.cardinality,
    binding: link.binding,
    joinOnSql,
  }

  const markdownContract = [
    link.description.trim() || `${link.displayName} semantic relationship.`,
    '',
    '---',
    '## Semantic SQL Contract',
    `- **Role**: \`OntologyRole.LinkType\``,
    `- **Version**: \`${versionLabel}\``,
    `- **Relationship**: \`${sourceObj?.displayName ?? link.sourceObjectId}\` (${link.cardinality}, ${link.direction}) → \`${targetObj?.displayName ?? link.targetObjectId}\``,
    `- **Join Mode**: \`${link.binding?.mode ?? 'UNBOUND'}\``,
    ...(link.binding?.bridgeTableFqn ? [`- **Bridge Table**: \`${link.binding.bridgeTableFqn}\``] : []),
    `- **JOIN ON**: \`${joinOnSql || 'UNBOUND'}\``,
  ].join('\n')

  return {
    description: markdownContract,
    joinSpecJson: JSON.stringify(joinSpec),
    synonyms: Array.from(
      new Set([
        link.displayName,
        link.apiName,
        `${sourceObj?.displayName ?? ''} ${link.displayName} ${targetObj?.displayName ?? ''}`.trim(),
      ]),
    ).filter(Boolean),
  }
}

export function formatFilterDualChannel(
  flt: BusinessFilterSpec,
  anchorObj: ObjectTypeSpec | undefined,
  versionLabel: string,
): { description: string; bindingSpecJson: string; synonyms: string[] } {
  const bindingSpec = {
    role: 'OntologyRole.RuleOrLogic',
    ontologyVersion: versionLabel,
    filterId: flt.id,
    apiName: flt.apiName,
    displayName: flt.displayName,
    objectTypeApiName: anchorObj?.apiName ?? flt.objectTypeId,
    whereSql: flt.whereSql,
    sourceTableFqns: flt.sourceTableFqns,
    sourceColumnFqns: flt.sourceColumnFqns,
  }

  const markdownContract = [
    flt.description.trim() || `${flt.displayName} reusable business segment filter.`,
    '',
    '---',
    '## Semantic SQL Contract',
    `- **Role**: \`OntologyRole.RuleOrLogic\``,
    `- **Version**: \`${versionLabel}\``,
    `- **Attached Object**: \`${anchorObj?.displayName ?? flt.objectTypeId}\``,
    `- **WHERE Predicate**: \`${flt.whereSql}\``,
    `- **Source Tables**: ${flt.sourceTableFqns.map((t) => `\`${t}\``).join(', ') || '_none_'}`,
  ].join('\n')

  return {
    description: markdownContract,
    bindingSpecJson: JSON.stringify(bindingSpec),
    synonyms: [flt.displayName, flt.apiName].filter(Boolean),
  }
}

interface RawTagObj {
  tagFQN: string
  source?: string
  labelType?: string
  state?: string
}

interface RawPatchTable {
  id: string
  fullyQualifiedName: string
  tags?: RawTagObj[]
  columns?: Array<{
    name: string
    tags?: RawTagObj[]
  }>
}

/**
 * Computes non-invasive JSON Patch operations for a table and its columns,
 * strictly preserving ALL external governance tags (tags NOT prefixed with `${glossaryPrefix}`).
 */
export function buildNonInvasiveTagPatches(
  remoteTable: RawPatchTable,
  managedGlossaryPrefix: string,
  desiredTableManagedTags: string[],
  desiredColumnManagedTags: Map<string, string[]>,
): Array<{ op: 'replace'; path: string; value: RawTagObj[] }> {
  const patches: Array<{ op: 'replace'; path: string; value: RawTagObj[] }> = []

  const isManaged = (tag: RawTagObj) => tag.tagFQN.startsWith(managedGlossaryPrefix)

  const currentTableTags = remoteTable.tags ?? []
  const externalTableTags = currentTableTags.filter((t) => !isManaged(t))
  const nextTableTags: RawTagObj[] = [
    ...externalTableTags,
    ...Array.from(new Set(desiredTableManagedTags)).map((fqn) => ({
      tagFQN: fqn,
      source: 'Glossary',
      labelType: 'Automated',
      state: 'Confirmed',
    })),
  ]

  const currentTableFqns = currentTableTags.map((t) => t.tagFQN).sort().join('|')
  const nextTableFqns = nextTableTags.map((t) => t.tagFQN).sort().join('|')
  if (currentTableFqns !== nextTableFqns) {
    patches.push({ op: 'replace', path: '/tags', value: nextTableTags })
  }

  const columns = remoteTable.columns ?? []
  columns.forEach((col, idx) => {
    const currentColTags = col.tags ?? []
    const externalColTags = currentColTags.filter((t) => !isManaged(t))
    const desiredForCol = desiredColumnManagedTags.get(col.name.toLowerCase()) ?? []
    const nextColTags: RawTagObj[] = [
      ...externalColTags,
      ...Array.from(new Set(desiredForCol)).map((fqn) => ({
        tagFQN: fqn,
        source: 'Glossary',
        labelType: 'Automated',
        state: 'Confirmed',
      })),
    ]
    const curStr = currentColTags.map((t) => t.tagFQN).sort().join('|')
    const nxtStr = nextColTags.map((t) => t.tagFQN).sort().join('|')
    if (curStr !== nxtStr) {
      patches.push({ op: 'replace', path: `/columns/${idx}/tags`, value: nextColTags })
    }
  })

  return patches
}

export class OpenMetadataPublisherService {
  constructor(
    private readonly workspaces: OntologyWorkspaceService,
    private readonly versions: ValidationAndVersionService,
    private readonly omSettings: OpenMetadataSettingsService,
  ) {}

  async syncVersion(
    workspaceId: string,
    versionId: string,
    options: { setActive?: boolean } = {},
  ): Promise<OntologyVersionRecord> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const targetVersion = await this.versions.getVersionById(workspaceId, versionId)
    if (!targetVersion) {
      const err = new Error(`Version "${versionId}" not found.`) as Error & { statusCode?: number }
      err.statusCode = 404
      throw err
    }

    // Gather previously managed table & metric FQNs across historical versions for clean pruning/rollback
    const allVersions = await this.versions.listVersions(workspaceId)
    const previouslyManagedTables = new Set<string>()
    const previouslyManagedMetrics = new Set<string>()
    for (const v of allVersions) {
      for (const t of v.syncDetails?.managedTableFqns ?? []) previouslyManagedTables.add(t)
      for (const m of v.syncDetails?.managedMetricFqns ?? []) previouslyManagedMetrics.add(m)
      for (const obj of v.snapshot.objects) {
        if (obj.binding?.primaryTableFqn) previouslyManagedTables.add(obj.binding.primaryTableFqn)
        for (const ext of obj.binding?.extensionTables ?? []) previouslyManagedTables.add(ext.tableFqn)
      }
    }

    const versionLabel = `v${targetVersion.versionNumber}`
    const glossaryName = managedGlossaryNameForWorkspace(workspace.id, workspace.name)
    const managedPrefix = `${glossaryName}.`

    const syncDetails: ReleaseSyncDetails = {
      glossaryFqn: glossaryName,
      managedTermFqns: [],
      managedMetricFqns: [],
      managedTableFqns: [],
      pendingApprovalItems: [],
      steps: [],
      errorMessage: null,
      syncedAt: null,
    }

    await this.versions.updateVersionSyncState(workspaceId, versionId, 'SYNCING', syncDetails, false)

    const recordStep = (step: ReleaseSyncStep) => {
      syncDetails.steps.push(step)
    }

    let client: OpenMetadataClient
    try {
      client = await this.omSettings.getClient()
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      syncDetails.errorMessage = msg
      return this.versions.updateVersionSyncState(
        workspaceId,
        versionId,
        'SYNC_FAILED',
        syncDetails,
        false,
      )
    }

    const snapshot: OntologyDraft = targetVersion.snapshot
    const objById = new Map(snapshot.objects.map((o) => [o.id, o]))

    try {
      // 1. Upsert dedicated managed Glossary for this workspace
      const glossaryRes = await client.requestJson<{
        id: string
        fullyQualifiedName?: string
        reviewers?: unknown[]
      }>('/glossaries', {
        method: 'PUT',
        body: JSON.stringify({
          name: glossaryName,
          displayName: `${workspace.name} Ontology`,
          description:
            workspace.description ||
            `Managed Ontology Glossary published by Steward Console (${versionLabel}).`,
          extension: {
            ontologyVersion: versionLabel,
            ontologyWorkspaceId: workspace.id,
          },
        }),
      })
      const glossaryFqn = glossaryRes.fullyQualifiedName ?? glossaryName
      syncDetails.glossaryFqn = glossaryFqn
      recordStep({
        step: 'upsert_glossary',
        entityType: 'glossary',
        entityFqn: glossaryFqn,
        action: 'upsert',
        status: 'ok',
      })

      const desiredTermFqns = new Set<string>()
      const objectTermFqnById = new Map<string, string>()

      // Helper to inspect In Review / Draft approval state from OpenMetadata response
      const checkReviewStatus = (res: { status?: string; entityStatus?: string }, fqn: string): 'ok' | 'in_review' => {
        const st = (res.entityStatus ?? res.status ?? '').toLowerCase()
        if (st === 'draft' || st === 'in review' || st === 'in_review') {
          syncDetails.pendingApprovalItems.push(fqn)
          return 'in_review'
        }
        return 'ok'
      }

      // 2a. Upsert ObjectType GlossaryTerms
      for (const obj of snapshot.objects) {
        const dual = formatObjectDualChannel(obj, versionLabel)
        const termName = obj.apiName
        const termFqn = `${glossaryFqn}.${termName}`
        const res = await client.requestJson<{ id: string; fullyQualifiedName?: string; status?: string; entityStatus?: string }>(
          '/glossaryTerms',
          {
            method: 'PUT',
            body: JSON.stringify({
              name: termName,
              displayName: obj.displayName,
              glossary: glossaryFqn,
              description: dual.description,
              synonyms: dual.synonyms,
              tags: [{ tagFQN: 'OntologyRole.ObjectType', source: 'Classification' }],
              extension: {
                ontologyVersion: versionLabel,
                bindingSpecJson: dual.bindingSpecJson,
              },
            }),
          },
        )
        const actualFqn = res.fullyQualifiedName ?? termFqn
        desiredTermFqns.add(actualFqn)
        objectTermFqnById.set(obj.id, actualFqn)
        const status = checkReviewStatus(res, actualFqn)
        recordStep({
          step: `upsert_object:${obj.apiName}`,
          entityType: 'glossaryTerm',
          entityFqn: actualFqn,
          action: 'upsert',
          status,
        })
      }

      // 2b. Upsert LinkType GlossaryTerms (with relatedTerms linking source & target Objects)
      for (const link of snapshot.links) {
        const srcObj = objById.get(link.sourceObjectId)
        const dstObj = objById.get(link.targetObjectId)
        const dual = formatLinkDualChannel(link, srcObj, dstObj, versionLabel)
        const termName = `link_${link.apiName}`
        const termFqn = `${glossaryFqn}.${termName}`
        const relatedTerms = [
          objectTermFqnById.get(link.sourceObjectId),
          objectTermFqnById.get(link.targetObjectId),
        ].filter((v): v is string => Boolean(v))

        const res = await client.requestJson<{ id: string; fullyQualifiedName?: string; status?: string; entityStatus?: string }>(
          '/glossaryTerms',
          {
            method: 'PUT',
            body: JSON.stringify({
              name: termName,
              displayName: link.displayName,
              glossary: glossaryFqn,
              description: dual.description,
              synonyms: dual.synonyms,
              relatedTerms,
              tags: [{ tagFQN: 'OntologyRole.LinkType', source: 'Classification' }],
              extension: {
                ontologyVersion: versionLabel,
                joinSpecJson: dual.joinSpecJson,
              },
            }),
          },
        )
        const actualFqn = res.fullyQualifiedName ?? termFqn
        desiredTermFqns.add(actualFqn)
        const status = checkReviewStatus(res, actualFqn)
        recordStep({
          step: `upsert_link:${link.apiName}`,
          entityType: 'glossaryTerm',
          entityFqn: actualFqn,
          action: 'upsert',
          status,
        })
      }

      // 2c. Upsert BusinessFilter GlossaryTerms (OntologyRole.RuleOrLogic)
      for (const flt of snapshot.businessFilters) {
        const anchorObj = objById.get(flt.objectTypeId)
        const dual = formatFilterDualChannel(flt, anchorObj, versionLabel)
        const termName = `rule_${flt.apiName}`
        const termFqn = `${glossaryFqn}.${termName}`
        const relatedTerms = objectTermFqnById.get(flt.objectTypeId)
          ? [objectTermFqnById.get(flt.objectTypeId)!]
          : []

        const res = await client.requestJson<{ id: string; fullyQualifiedName?: string; status?: string; entityStatus?: string }>(
          '/glossaryTerms',
          {
            method: 'PUT',
            body: JSON.stringify({
              name: termName,
              displayName: flt.displayName,
              glossary: glossaryFqn,
              description: dual.description,
              synonyms: dual.synonyms,
              relatedTerms,
              tags: [{ tagFQN: 'OntologyRole.RuleOrLogic', source: 'Classification' }],
              extension: {
                ontologyVersion: versionLabel,
                bindingSpecJson: dual.bindingSpecJson,
              },
            }),
          },
        )
        const actualFqn = res.fullyQualifiedName ?? termFqn
        desiredTermFqns.add(actualFqn)
        const status = checkReviewStatus(res, actualFqn)
        recordStep({
          step: `upsert_filter:${flt.apiName}`,
          entityType: 'glossaryTerm',
          entityFqn: actualFqn,
          action: 'upsert',
          status,
        })
      }

      syncDetails.managedTermFqns = Array.from(desiredTermFqns)

      // 3. Upsert native OpenMetadata Metric entities + SQL Lineage edges from source tables
      const desiredMetricFqns = new Set<string>()
      for (const metric of snapshot.metrics) {
        const metricName = managedMetricNameForWorkspace(workspace.id, metric.apiName)
        const metricBindingJson = JSON.stringify({
          ontologyVersion: versionLabel,
          workspaceId: workspace.id,
          apiName: metric.apiName,
          unit: metric.unit,
          granularity: metric.granularity,
          sqlExpression: metric.sqlExpression,
          sourceTableFqns: metric.sourceTableFqns,
          sourceColumnFqns: metric.sourceColumnFqns,
        })
        const metricRes = await client.requestJson<{ id: string; fullyQualifiedName?: string }>(
          '/metrics',
          {
            method: 'PUT',
            body: JSON.stringify({
              name: metricName,
              displayName: metric.displayName,
              description: `${metric.description || metric.displayName}\n\n---\n## Semantic SQL Contract\n- **Version**: \`${versionLabel}\`\n- **Unit**: ${metric.unit || '—'}\n- **Granularity**: ${metric.granularity || '—'}\n- **SQL**: \`${metric.sqlExpression}\``,
              metricExpression: {
                language: 'SQL',
                code: metric.sqlExpression,
              },
              unitOfMeasurement: metric.unit || 'COUNT',
              granularity: (metric.granularity || 'MONTH').toUpperCase(),
              extension: {
                ontologyVersion: versionLabel,
                bindingSpecJson: metricBindingJson,
              },
            }),
          },
        )
        const metricFqn = metricRes.fullyQualifiedName ?? metricName
        desiredMetricFqns.add(metricFqn)
        recordStep({
          step: `upsert_metric:${metric.apiName}`,
          entityType: 'metric',
          entityFqn: metricFqn,
          action: 'upsert',
          status: 'ok',
        })

        // Create SQL Lineage edges from each physical source table -> Metric
        for (const srcTableFqn of metric.sourceTableFqns) {
          try {
            const tbl = await client.requestJson<{ id: string }>(
              `/tables/name/${encodeURIComponent(srcTableFqn)}`,
            )
            await client.requestJson('/lineage', {
              method: 'PUT',
              body: JSON.stringify({
                edge: {
                  fromEntity: { id: tbl.id, type: 'table' },
                  toEntity: { id: metricRes.id, type: 'metric' },
                  lineageDetails: {
                    sqlQuery: metric.sqlExpression,
                  },
                },
              }),
            })
            recordStep({
              step: `lineage:${srcTableFqn}->${metric.apiName}`,
              entityType: 'lineage',
              entityFqn: `${srcTableFqn}->${metricFqn}`,
              action: 'lineage',
              status: 'ok',
            })
          } catch (error) {
            recordStep({
              step: `lineage:${srcTableFqn}->${metric.apiName}`,
              entityType: 'lineage',
              entityFqn: `${srcTableFqn}->${metricFqn}`,
              action: 'lineage',
              status: 'failed',
              message: error instanceof Error ? error.message : String(error),
            })
            throw error
          }
        }
      }
      syncDetails.managedMetricFqns = Array.from(desiredMetricFqns)

      // 4. Non-invasively patch managed GlossaryTerm tags onto bound Tables & Columns (and detach removed managed tags!)
      const desiredTableTagsMap = new Map<string, string[]>()
      const desiredColumnTagsMap = new Map<string, Map<string, string[]>>()

      for (const obj of snapshot.objects) {
        const termFqn = objectTermFqnById.get(obj.id)
        if (!termFqn || !obj.binding?.primaryTableFqn) continue
        const targetTables = [
          obj.binding.primaryTableFqn,
          ...obj.binding.extensionTables.map((e) => e.tableFqn),
        ]
        for (const tFqn of targetTables) {
          const list = desiredTableTagsMap.get(tFqn) ?? []
          list.push(termFqn)
          desiredTableTagsMap.set(tFqn, list)
        }
        for (const prop of obj.properties) {
          if (prop.binding?.mode !== 'column' || !prop.binding.columnName) continue
          const colTableFqn = prop.binding.tableFqn || obj.binding.primaryTableFqn
          const colMap = desiredColumnTagsMap.get(colTableFqn) ?? new Map<string, string[]>()
          const colKey = prop.binding.columnName.toLowerCase()
          const cList = colMap.get(colKey) ?? []
          cList.push(termFqn)
          colMap.set(colKey, cList)
          desiredColumnTagsMap.set(colTableFqn, colMap)
        }
      }

      const allTablesToReconcile = new Set<string>([
        ...previouslyManagedTables,
        ...desiredTableTagsMap.keys(),
        ...desiredColumnTagsMap.keys(),
      ])

      for (const tableFqn of allTablesToReconcile) {
        const remoteTable = await client.requestJson<RawPatchTable>(
          `/tables/name/${encodeURIComponent(tableFqn)}?fields=tags,columns`,
        )
        const patches = buildNonInvasiveTagPatches(
          remoteTable,
          managedPrefix,
          desiredTableTagsMap.get(tableFqn) ?? [],
          desiredColumnTagsMap.get(tableFqn) ?? new Map(),
        )
        if (patches.length > 0) {
          await client.requestJson(`/tables/${encodeURIComponent(remoteTable.id)}`, {
            method: 'PATCH',
            contentType: 'application/json-patch+json',
            body: JSON.stringify(patches),
          })
          recordStep({
            step: `patch_tags:${tableFqn}`,
            entityType: 'table',
            entityFqn: tableFqn,
            action: 'patch_tags',
            status: 'ok',
          })
        }
      }
      syncDetails.managedTableFqns = Array.from(desiredTableTagsMap.keys())

      // 5. Hard-delete obsolete managed GlossaryTerms & Metrics no longer in target snapshot
      const existingTermsRes = await client.requestJson<{
        data?: Array<{ id: string; fullyQualifiedName: string }>
      }>(`/glossaryTerms?glossary=${encodeURIComponent(glossaryRes.id)}&limit=500`)

      for (const existingTerm of existingTermsRes.data ?? []) {
        if (!desiredTermFqns.has(existingTerm.fullyQualifiedName)) {
          await client.requestJson(
            `/glossaryTerms/${encodeURIComponent(existingTerm.id)}?hardDelete=true&recursive=true`,
            { method: 'DELETE' },
          )
          recordStep({
            step: `hard_delete_term:${existingTerm.fullyQualifiedName}`,
            entityType: 'glossaryTerm',
            entityFqn: existingTerm.fullyQualifiedName,
            action: 'delete',
            status: 'ok',
          })
        }
      }

      const existingMetricsRes = await client.requestJson<{
        data?: Array<{ id: string; name: string; fullyQualifiedName?: string }>
      }>('/metrics?limit=500')
      const workspaceMetricPrefix = `${workspace.id}__`
      for (const existingMetric of existingMetricsRes.data ?? []) {
        const fqn = existingMetric.fullyQualifiedName ?? existingMetric.name
        const belongsToWorkspace =
          existingMetric.name.startsWith(workspaceMetricPrefix) ||
          previouslyManagedMetrics.has(fqn)
        if (belongsToWorkspace && !desiredMetricFqns.has(fqn)) {
          await client.requestJson(
            `/metrics/${encodeURIComponent(existingMetric.id)}?hardDelete=true`,
            { method: 'DELETE' },
          )
          recordStep({
            step: `hard_delete_metric:${fqn}`,
            entityType: 'metric',
            entityFqn: fqn,
            action: 'delete',
            status: 'ok',
          })
        }
      }

      const finalStatus: ReleaseSyncStatus =
        syncDetails.pendingApprovalItems.length > 0 ? 'IN_REVIEW' : 'SYNCED'
      syncDetails.syncedAt = new Date().toISOString()

      return this.versions.updateVersionSyncState(
        workspaceId,
        versionId,
        finalStatus,
        syncDetails,
        Boolean(options.setActive),
      )
    } catch (error) {
      syncDetails.errorMessage = error instanceof Error ? error.message : String(error)
      return this.versions.updateVersionSyncState(
        workspaceId,
        versionId,
        'SYNC_FAILED',
        syncDetails,
        false,
      )
    }
  }

  async rollbackToVersion(workspaceId: string, versionId: string): Promise<OntologyVersionRecord> {
    return this.syncVersion(workspaceId, versionId, { setActive: true })
  }
}
