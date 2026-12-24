import type {
  BriefingContent,
  ChatMessage,
  ConnectorMetadata,
  ExpertDetail,
  OpenMetadataDataset,
  OpenMetadataDomain,
  TaskDetail,
  TaskMetrics,
  TaskSummary,
} from '@/types'

const now = new Date().toISOString()

export const expertFixtures: ExpertDetail[] = [
  {
    id: 'loan',
    name: 'Loan',
    description: 'Retail and commercial lending concepts, fees, and repayment structures.',
    glossaryCount: 11,
    linksCount: 12,
    nodes: [
      { id: 'loan', label: 'Loan', x: 340, y: 92 },
      { id: 'afr', label: 'AFR', x: 112, y: 196 },
      { id: 'fee', label: 'Fee', x: 528, y: 96 },
      { id: 'term-loan', label: 'Term Loan', x: 195, y: 322 },
      { id: 'overdraft', label: 'Overdraft', x: 420, y: 334 },
      { id: 'prepayment-fee', label: 'Prepayment Fee', x: 608, y: 236 },
      { id: 'early-warning-pool', label: 'Early Warning Pool', x: 300, y: 252 },
    ],
    edges: [
      { source: 'loan', target: 'afr' },
      { source: 'loan', target: 'fee' },
      { source: 'loan', target: 'term-loan' },
      { source: 'loan', target: 'overdraft' },
      { source: 'fee', target: 'prepayment-fee' },
      { source: 'loan', target: 'early-warning-pool' },
      { source: 'overdraft', target: 'early-warning-pool' },
    ],
    glossary: [
      {
        conceptId: 'loan',
        term: 'Loan',
        meaning:
          'A sum of money borrowed from a lender that is expected to be repaid with interest over an agreed schedule.',
      },
      {
        conceptId: 'afr',
        term: 'AFR (Applicable Federal Rate)',
        meaning:
          'The minimum interest rate published by the IRS for loans, used to avoid imputed interest treatment on below-market loans.',
      },
      {
        conceptId: 'fee',
        term: 'Fee',
        meaning:
          'A charge levied by the lender for originating, servicing, or administering a loan, separate from the principal and interest.',
      },
      {
        conceptId: 'term-loan',
        term: 'Term Loan',
        meaning:
          'A loan with a fixed maturity and a defined repayment schedule, typically repaid in periodic installments over a set term.',
      },
      {
        conceptId: 'overdraft',
        term: 'Overdraft',
        meaning:
          'A credit facility that lets an account holder withdraw more than the available balance up to an approved limit, accruing interest on the drawn amount.',
      },
      {
        conceptId: 'prepayment-fee',
        term: 'Prepayment Fee',
        meaning:
          'A penalty charged when a borrower repays a loan before its scheduled maturity, compensating the lender for lost expected yield.',
      },
      {
        conceptId: 'early-warning-pool',
        term: 'Early Warning Pool',
        meaning:
          'A watchlist of loan customers showing early signs of credit deterioration — such as missed or late repayments, persistent overdraft usage, covenant breaches, a sharp drop in deposit inflows, or external negative events — so relationship managers can intervene before default.',
      },
    ],
  },
  {
    id: 'security',
    name: 'Security',
    description: 'Collateral, liens, margin requirements, and credit risk mitigation.',
    glossaryCount: 8,
    linksCount: 7,
    nodes: [
      { id: 'security', label: 'Security', x: 340, y: 92 },
      { id: 'collateral', label: 'Collateral', x: 112, y: 196 },
      { id: 'margin', label: 'Margin', x: 528, y: 96 },
      { id: 'pledge', label: 'Pledge', x: 195, y: 322 },
      { id: 'lien', label: 'Lien', x: 420, y: 334 },
      { id: 'haircut', label: 'Haircut', x: 608, y: 236 },
    ],
    edges: [
      { source: 'security', target: 'collateral' },
      { source: 'security', target: 'margin' },
      { source: 'security', target: 'pledge' },
      { source: 'security', target: 'lien' },
      { source: 'margin', target: 'haircut' },
    ],
    glossary: [
      {
        conceptId: 'security',
        term: 'Security',
        meaning:
          'An asset or interest pledged to a lender to secure repayment of an obligation, giving the lender recourse if the borrower defaults.',
      },
      {
        conceptId: 'collateral',
        term: 'Collateral',
        meaning:
          'Assets such as property, securities, or receivables pledged by a borrower to reduce the lender’s credit risk.',
      },
      {
        conceptId: 'margin',
        term: 'Margin',
        meaning:
          'The buffer of equity or collateral a borrower must maintain against a secured position, often expressed as a loan-to-value ratio.',
      },
      {
        conceptId: 'pledge',
        term: 'Pledge',
        meaning:
          'A formal commitment of an asset as security without transferring ownership, commonly used for shares or deposits.',
      },
      {
        conceptId: 'lien',
        term: 'Lien',
        meaning:
          'A legal claim registered against an asset that entitles the lender to enforce against it if the debt is not repaid.',
      },
      {
        conceptId: 'haircut',
        term: 'Haircut',
        meaning:
          'A discount applied to the market value of collateral when calculating its lending value, covering price volatility and liquidation costs.',
      },
    ],
  },
]

export const schemaInferingNewMeanings: Record<
  string,
  Array<{ conceptId: string; newMeaning: string }>
> = {
  loan: [
    {
      conceptId: 'loan',
      newMeaning:
        'A credit facility disbursed to a borrower under an approved product agreement, with principal, interest basis, and repayment schedule defined at origination.',
    },
    {
      conceptId: 'overdraft',
      newMeaning:
        'A revolving line linked to a deposit account that permits drawings above the available balance up to an approved limit, with interest accrued daily on the drawn amount.',
    },
    {
      conceptId: 'prepayment-fee',
      newMeaning:
        'A charge applied when principal is repaid ahead of the amortization schedule, set as a percentage of the outstanding balance or a make-whole amount.',
    },
  ],
  security: [
    {
      conceptId: 'collateral',
      newMeaning:
        'Eligible assets — cash, securities, property, or receivables — pledged under a security agreement to support a secured exposure.',
    },
    {
      conceptId: 'haircut',
      newMeaning:
        'A valuation discount applied to collateral market value to absorb price volatility and liquidation costs, expressed as a percentage by asset class.',
    },
    {
      conceptId: 'lien',
      newMeaning:
        'A registered legal interest in an asset that gives the lender priority enforcement rights if the borrower fails to repay the secured obligation.',
    },
  ],
}

const allTaskFixtures: Array<{
  summary: TaskSummary
  metrics: TaskMetrics
  messages: ChatMessage[]
}> = [
  {
    summary: {
      id: 'loan',
      title: 'Loan',
      kind: 'task',
      expertId: 'loan',
      expertName: 'Loan',
      createdAt: now,
    },
    metrics: {
      expertId: 'loan',
      expertName: 'Loan',
      glossaryCount: 10,
      linksCount: 10,
      tokenUsage: 200,
    },
    messages: [
      {
        id: 'loan-m1',
        role: 'agent',
        content:
          'I have reviewed the Loan ontology workspace. The active glossary covers 10 core concepts and 10 cross-references, with Prepayment Fee and Overdraft flagged as the highest-risk areas. What would you like to examine first?',
        createdAt: now,
      },
      {
        id: 'loan-m2',
        role: 'user',
        content:
          'What exactly triggers a prepayment fee, and how does it relate to the term of a loan?',
        createdAt: now,
      },
      {
        id: 'loan-m3',
        role: 'agent',
        content:
          'A prepayment fee is typically triggered when principal is repaid ahead of the amortization schedule. It protects the lender’s expected yield and is often calculated as a make-whole amount or a fixed percentage of the outstanding balance during the early years of a term loan. Shorter lock-out periods usually translate into lower fees.',
        createdAt: now,
      },
    ],
  },
  {
    summary: {
      id: 'security',
      title: 'Security',
      kind: 'task',
      expertId: 'security',
      expertName: 'Security',
      createdAt: now,
    },
    metrics: {
      expertId: 'security',
      expertName: 'Security',
      glossaryCount: 8,
      linksCount: 7,
      tokenUsage: 140,
    },
    messages: [
      {
        id: 'security-m1',
        role: 'agent',
        content:
          'The Security ontology is ready. It tracks collateral, liens, pledges, and margin requirements across the active workspace. Ask about how any of these concepts interact.',
        createdAt: now,
      },
      {
        id: 'security-m2',
        role: 'user',
        content:
          'How does a haircut change the amount of collateral a borrower has to pledge?',
        createdAt: now,
      },
      {
        id: 'security-m3',
        role: 'agent',
        content:
          'A haircut discounts the market value of pledged collateral, so a higher haircut means the borrower must pledge more assets to support the same exposure. For example, a 20% haircut on securities valued at $1,000,000 provides $800,000 of lending value.',
        createdAt: now,
      },
    ],
  },
  {
    summary: {
      id: 'briefing-loan',
      title: 'Briefing · Loan',
      kind: 'briefing',
      expertId: 'loan',
      expertName: 'Loan',
      createdAt: now,
    },
    metrics: {
      expertId: 'loan',
      expertName: 'Loan',
      glossaryCount: 11,
      linksCount: 12,
      tokenUsage: 940,
    },
    messages: [
      {
        id: 'briefing-loan-m1',
        role: 'agent',
        content:
          'Briefing started for the Loan ontology — good to see you. Here is what the Loan ontology already knows well:\n\n• Loan structures and repayment schedules — Loan, Term Loan, and how principal is repaid over an agreed term.\n• Fee mechanics and prepayment penalties — Fee and Prepayment Fee, including why lenders charge for early repayment.\n• Revolving credit facilities — Overdraft, including draws above the available balance and interest on the drawn amount.\n• Interest-rate benchmarks — AFR (Applicable Federal Rate) and how it sets a minimum rate for below-market loans.\n\nIn this briefing you can either teach the ontology new business rules, or quiz it like an exam to verify that its understanding matches yours. I\'ll interpret each statement or answer, check it against the existing ontology for conflicts, and only persist new knowledge after you review and extract it.\n\nWhat would you like to do first — teach me something new, or start with a quiz?',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m2',
        role: 'user',
        content: 'Quiz 1: What is the difference between a Term Loan and an Overdraft?',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m3',
        role: 'agent',
        content:
          'Answer: A Term Loan and an Overdraft differ in structure and repayment:\n\n• A Term Loan is a loan with a fixed maturity and a defined repayment schedule, typically repaid in periodic installments over a set term.\n• An Overdraft is a revolving credit facility that lets an account holder withdraw more than the available balance up to an approved limit, with interest accruing only on the drawn amount.\n\nIn short: a Term Loan is scheduled and amortizing, while an Overdraft is revolving and usage-based. This matches the Loan ontology — send the next quiz whenever you\'re ready.',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m4',
        role: 'user',
        content: 'Quiz 2: When does a Prepayment Fee apply, and why does it exist?',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m5',
        role: 'agent',
        content:
          'Answer: A Prepayment Fee applies when a borrower repays a loan before its scheduled maturity. It compensates the lender for the expected yield lost on the early repayment.\n\nIn the Loan ontology, Prepayment Fee is connected to Fee and to Loan repayment behavior — it often behaves like a make-whole amount or a fixed percentage of the outstanding balance during the early years of a Term Loan, with shorter lock-out periods usually translating into lower fees.\n\nThat is within the current ontology knowledge. Ready for the next quiz.',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m6',
        role: 'user',
        content: 'Quiz 3: Which loan customers should appear in the early warning pool?',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m7',
        role: 'agent',
        content:
          'I don\'t have that in my ontology knowledge yet. I searched the Loan ontology\'s current glossary and relationships — Loan, Term Loan, Overdraft, Fee, Prepayment Fee, and AFR — and none of them define the Early Warning Pool or the rules for placing a loan customer in it.\n\nI don\'t want to guess a credit-risk policy. Could you teach me:\n• What the Early Warning Pool is and what it is used for;\n• Which signals or thresholds should trigger a loan customer to enter the pool (for example, payment delinquency, overdraft usage, covenant breaches, deposit changes, or external events);\n• Any rules for when a customer leaves the pool.\n\nOnce you share the statement, I\'ll interpret it, check it for conflicts with the existing ontology, and prepare it for extraction.',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m8',
        role: 'user',
        content:
          'Here is the definition and rule we use:\n\nEarly Warning Pool is a watchlist of loan customers that show early signs of credit deterioration, so relationship managers can intervene before a default. A loan customer should enter the Early Warning Pool when any one of these triggers is met within the last 3 months:\n• 2 or more missed or late repayments, or any installment that is 30 or more days past due;\n• Overdraft utilization at or above 80% of the approved limit for 2 consecutive months, or an excess over the approved limit lasting 15 or more days;\n• A covenant breach, a risk rating downgrade of 2 or more notches, or audited financial statements overdue by more than 60 days;\n• Average monthly deposit inflows falling by 40% or more over 3 months, or payroll credits stopping for 2 consecutive months;\n• An external negative event such as a bankruptcy filing, material litigation, a bounced cheque, or a regulatory sanction.\n\nA customer exits the Early Warning Pool only after 6 consecutive months with no active trigger and a risk rating returned to normal, subject to credit committee review.',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m9',
        role: 'agent',
        content:
          'Thank you — I\'ve parsed your statement into ontology knowledge for the Loan ontology.\n\nCandidate glossary entry\n• Term: Early Warning Pool\n• Meaning: A watchlist of loan customers showing early signs of credit deterioration, so relationship managers can intervene before default.\n• Entry triggers (any one, within the last 3 months): 2+ missed or late repayments or any installment 30+ days past due; overdraft utilization ≥ 80% for 2 consecutive months or excess over limit for 15+ days; covenant breach, risk rating downgrade of 2+ notches, or audited financials overdue > 60 days; average monthly deposit inflows down ≥ 40% over 3 months or payroll credits stopped for 2 consecutive months; external negative events such as bankruptcy filing, material litigation, bounced cheque, or regulatory sanction.\n• Exit rule: 6 consecutive months with no active trigger and a risk rating back to normal, subject to credit committee review.\n\nCandidate relationships\n• Loan → Early Warning Pool (monitored in)\n• Overdraft → Early Warning Pool (risk signal — high utilization or excess over limit)\n\nConflict check\nI compared this against the existing Loan ontology (10 glossary terms, 10 relationships). No conflict found: Early Warning Pool is a distinct credit-risk monitoring concept and does not duplicate Loan, Term Loan, Overdraft, Fee, Prepayment Fee, or AFR. The "loan customer" terminology aligns with existing Loan concepts, and no existing relationship contradicts the new links.\n\nYou are ready to extract concepts — enter Extract Concepts whenever you want me to persist this glossary entry and its relationships into the Loan ontology\'s knowledge base.',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m10',
        role: 'user',
        content: 'Extract Concepts',
        createdAt: now,
      },
      {
        id: 'briefing-loan-m11',
        role: 'agent',
        content:
          'Concepts are updated. I persisted the approved briefing knowledge into the Loan ontology:\n\n• Added glossary term: Early Warning Pool\n• Added relationships: Loan → Early Warning Pool (monitored in), Overdraft → Early Warning Pool (risk signal)\n• Unresolved conflicts: 0\n\nThe Loan knowledge graph now reflects 11 glossary terms and 12 relationships. You can review the new Early Warning Pool node and its definition on the Loan ontology page.',
        createdAt: now,
      },
    ],
  },
  {
    summary: {
      id: 'spark-job-early-warning-pool',
      title: 'Spark Job · Early Warning Pool',
      kind: 'task',
      expertId: 'loan',
      expertName: 'Loan',
      createdAt: now,
    },
    metrics: {
      expertId: 'loan',
      expertName: 'Loan',
      glossaryCount: 11,
      linksCount: 12,
      tokenUsage: 1320,
    },
    messages: [
      {
        id: 'spark-job-ewp-m1',
        role: 'user',
        content:
          'Please create a Spark job that runs on the 1st of every month and produces a report listing the loan customers currently in the Early Warning Pool. The report should include customer ID, customer name, relationship manager, the active early-warning triggers, and the date each trigger was first detected.',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m2',
        role: 'agent',
        content:
          'I checked the request against the Loan ontology. No unknown terms — Loan, Overdraft, repayment behavior, and Early Warning Pool are all defined in the knowledge base.\n\nHere is my understanding of Early Warning Pool and how I plan to build the job:\n\n• Meaning — A watchlist of loan customers showing early signs of credit deterioration, so relationship managers can intervene before default.\n• How a customer qualifies — A customer is in the pool when any one of these triggers is detected within the last 3 months:\n  – 2 or more missed or late repayments, or any installment 30 or more days past due;\n  – Overdraft utilization at or above 80% of the approved limit for 2 consecutive months, or an excess over the limit for 15 or more days;\n  – A covenant breach, a risk rating downgrade of 2 or more notches, or audited financials overdue by more than 60 days;\n  – Average monthly deposit inflows down 40% or more over 3 months, or payroll credits stopped for 2 consecutive months;\n  – External negative events such as bankruptcy filing, material litigation, bounced cheque, or regulatory sanction.\n• Exit condition — No active trigger for 6 consecutive months and a risk rating back to normal (credit committee review applies).\n\nPlan:\n1. Confirm the connector that exposes the lending data schema.\n2. Read the schema and map it to the Loan ontology.\n3. Generate a SPARQL query that returns pool customers and their active triggers.\n4. Ask for your approval before submitting the job.\n5. Call the Spark Job Builder MCP server to create the monthly Spark job and return its job ID and management link.\n\nDoes this understanding match yours?',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m3',
        role: 'user',
        content: 'Yes — that understanding is correct. Proceed with your plan.',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m4',
        role: 'agent',
        content:
          'Thanks. Which connector can I use to access the loan business data schema? I need a connector that exposes loan accounts, repayment history, overdraft balances, deposits, risk ratings, and covenant records. You can reference it with @.',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m5',
        role: 'user',
        content:
          'Use @Connector "Corporate Glossary" (collibra-corp-glossary) — it has the lending tables and column metadata.',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m6',
        role: 'agent',
        content:
          'Connected to Corporate Glossary (collibra-corp-glossary) and read the schema. I mapped the metadata to the Loan ontology:\n\n• LOAN_MASTER → :LoanAccount (loan_id, customer_id, product_type, maturity_date, risk_rating)\n• LOAN_PAYMENT → :RepaymentEvent (due_date, paid_date, days_past_due, installment_amount)\n• LOAN_OVERDRAFT → :OverdraftFacility (approved_limit, drawn_amount, excess_days)\n• LOAN_COVENANT → :CovenantCheck (covenant_status, assessment_date, rating_downgrade_notches)\n• CUSTOMER_DEPOSIT → :DepositInflow (monthly_inflow_amount, payroll_credit_flag)\n• EXTERNAL_EVENT → :ExternalEvent (event_type, event_date)\n\nBased on the schema and the Loan ontology, I generated this SPARQL query:\n\nPREFIX ew: <https://ontology.example.com/loan#>\nSELECT DISTINCT ?customerId ?customerName ?relationshipManager ?loanId ?triggerType ?detectedDate\nWHERE {\n  ?customer a ew:LoanCustomer ;\n            ew:customerId ?customerId ;\n            ew:customerName ?customerName ;\n            ew:relationshipManager ?relationshipManager .\n  ?loan a ew:LoanAccount ;\n        ew:heldBy ?customer ;\n        ew:loanId ?loanId .\n  {\n    ?loan ew:hasRepayment ?payment .\n    ?payment ew:daysPastDue ?dpd ;\n             ew:detectedDate ?detectedDate .\n    FILTER(?dpd >= 30)\n    BIND("PAYMENT_DELINQUENCY" AS ?triggerType)\n  }\n  UNION\n  {\n    ?loan ew:hasOverdraft ?od .\n    ?od ew:utilizationRate ?util ;\n        ew:excessDays ?excessDays ;\n        ew:detectedDate ?detectedDate .\n    FILTER(?util >= 0.80 || ?excessDays >= 15)\n    BIND("OVERDRAFT_STRESS" AS ?triggerType)\n  }\n  UNION\n  {\n    ?loan ew:hasCovenantCheck ?cov .\n    ?cov ew:breached ?breached ;\n         ew:downgradeNotches ?downgrade ;\n         ew:assessmentDate ?detectedDate .\n    FILTER(?breached = true || ?downgrade >= 2)\n    BIND("COVENANT_OR_RATING" AS ?triggerType)\n  }\n  UNION\n  {\n    ?customer ew:hasDepositInflow ?flow .\n    ?flow ew:threeMonthChange ?delta ;\n          ew:payrollStopped ?payrollStopped ;\n          ew:detectedDate ?detectedDate .\n    FILTER(?delta <= -0.40 || ?payrollStopped = true)\n    BIND("DEPOSIT_OR_PAYROLL" AS ?triggerType)\n  }\n  UNION\n  {\n    ?customer ew:hasExternalEvent ?event .\n    ?event ew:eventType ?eventType ;\n           ew:eventDate ?detectedDate .\n    FILTER(?eventType IN ("BANKRUPTCY", "LITIGATION", "BOUNCED_CHEQUE", "REGULATORY_SANCTION"))\n    BIND("EXTERNAL_EVENT" AS ?triggerType)\n  }\n  FILTER(?detectedDate >= NOW() - "P3M"^^xsd:duration)\n  FILTER NOT EXISTS {\n    ?loan ew:lastActiveTriggerDate ?lastTrigger .\n    FILTER(?lastTrigger <= NOW() - "P6M"^^xsd:duration)\n  }\n}\nORDER BY ?customerId ?triggerType\n\nThe query applies the 3-month trigger window and the 6-month clean-period exit rule, and the report groups one row per active customer trigger.',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m7',
        role: 'agent',
        content:
          'The SPARQL query is ready. I would like to call the Spark Job Builder MCP server (spark-job-builder), tool create_spark_job, to submit this query as a scheduled Spark job named "monthly-early-warning-pool-report":\n\n• Schedule: 1st of every month at 06:00 UTC\n• Connector: collibra-corp-glossary\n• Output: early_warning_pool_customers report\n\nShall I proceed with the Spark Job Builder call?',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m8',
        role: 'user',
        content: 'Yes — go ahead and submit it with Spark Job Builder.',
        createdAt: now,
      },
      {
        id: 'spark-job-ewp-m9',
        role: 'agent',
        content:
          'Done. Spark Job Builder MCP server (spark-job-builder) accepted the request and created the job:\n\n• Job ID: spark-job-ewp-monthly-0042\n• Job name: monthly-early-warning-pool-report\n• Schedule: 1st of every month at 06:00 UTC\n• Language: SparkSQL\n• Connector: collibra-corp-glossary\n• Status: Scheduled (next run: 1st of next month at 06:00 UTC)\n\nOpen the job in Spark Job Manager:\nhttps://spark-jobs.internal.example.com/jobs/spark-job-ewp-monthly-0042\n\nFrom that page you can review run history, edit the schedule, or trigger a manual run.',
        createdAt: now,
      },
    ],
  },
  {
    summary: {
      id: 'schema-infering-loan',
      title: 'Schema Infering · Loan',
      kind: 'schema-infering',
      expertId: 'loan',
      expertName: 'Loan',
      createdAt: now,
    },
    metrics: {
      expertId: 'loan',
      expertName: 'Loan',
      glossaryCount: 14,
      linksCount: 15,
      tokenUsage: 1180,
    },
    messages: [
      {
        id: 'schema-infering-loan-m1',
        role: 'agent',
        content:
          'Schema infering started for the Loan ontology. Here is how we will work through this task:\n\n1. You provide the connector that holds the source schema.\n2. I connect to it and read the table and column metadata.\n3. I propose candidate glossary terms and relationships for your review.\n4. I compare the candidates against the Loan ontology and surface any conflicts.\n5. Once you resolve the conflicts, you can extract the concepts to persist them into the knowledge base.\n\nTo begin: which connector contains the business data we should infer from? You can reference a connector with @ — for example, the Collibra glossary that documents lending products and loan servicing.',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m2',
        role: 'user',
        content:
          'Use @Connector "Corporate Glossary" (collibra-corp-glossary) — the lending glossary and table metadata live there.',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m3',
        role: 'agent',
        content:
          'Connected to Corporate Glossary (collibra-corp-glossary) and scanned the schema layer. I found 3 relevant tables with documented columns:\n\n• LOAN_MASTER — loan_id, product_type, principal_amount, interest_basis, origination_date, maturity_date, repayment_frequency\n• LOAN_FEE — fee_code, fee_type, charge_basis, prepayment_flag, effective_date\n• RATE_SCHEDULE — rate_type, benchmark_code, margin_bps, reset_frequency\n\nDraft glossary candidates for your review (5 terms):\n\n1. Loan Product — A lending arrangement with defined principal, interest basis, and repayment terms offered to a borrower.\n2. Amortization Schedule — The dated schedule of principal and interest payments that reduces a loan balance to zero by maturity.\n3. Make-Whole Provision — A contractual clause allowing early repayment only after compensating the lender for lost interest.\n4. Commitment Fee — A fee charged on the undrawn portion of a committed credit facility.\n5. Benchmark Rate — The reference rate (such as AFR or SOFR) used to reset or determine a loan\'s interest rate.\n\nCandidate relationships:\n• Loan Product → Amortization Schedule (repaid through)\n• Loan Product → Commitment Fee (may incur)\n• Benchmark Rate → Loan Product (prices)\n• Make-Whole Provision → Loan Product (protects yield on prepayment)\n\nPlease review the list. Let me know if anything is missing, incorrectly framed, or should be renamed before I compare it with the Loan ontology.',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m4',
        role: 'user',
        content:
          'Reviewed — the list looks good. Keep all five terms and their relationships as proposed.',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m5',
        role: 'agent',
        content:
          'Understood. I indexed the Loan ontology (10 glossary terms, 10 relationships) and compared your approved candidates against it. I found 3 conflicts that need your decision:\n\nConflict 1 — Prepayment Fee vs. Make-Whole Provision (overlapping definition)\n• Existing: Prepayment Fee — A penalty charged when a borrower repays a loan before its scheduled maturity, compensating the lender for lost expected yield.\n• Candidate: Make-Whole Provision — A contractual clause allowing early repayment only after compensating the lender for lost interest.\n• Issue: Both describe compensation for early repayment; they may be the same commercial concept expressed as a fee vs. a clause.\n\nConflict 2 — AFR vs. Benchmark Rate (broader scope)\n• Existing: AFR (Applicable Federal Rate) — The minimum interest rate published by the IRS for loans, used to avoid imputed interest treatment on below-market loans.\n• Candidate: Benchmark Rate — The reference rate (such as AFR or SOFR) used to reset or determine a loan\'s interest rate.\n• Issue: Benchmark Rate appears to generalize AFR. Should AFR become a narrower child of Benchmark Rate, or remain separate?\n\nConflict 3 — Loan Product vs. Loan (duplicate top-level concept)\n• Existing: Loan — A sum of money borrowed from a lender that is expected to be repaid with interest over an agreed schedule.\n• Candidate: Loan Product — A lending arrangement with defined principal, interest basis, and repayment terms offered to a borrower.\n• Issue: The candidate may duplicate the existing Loan concept rather than add a new product-level term.\n\nNo conflicts were found for Amortization Schedule or Commitment Fee. They will be added as new glossary terms and linked from Loan.\n\nHow would you like to resolve each conflict? You can reply one by one (for example: "1: ...", "2: ...", "3: ...").',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m6',
        role: 'user',
        content:
          '1: Accept Make-Whole Provision as a sub-type of Prepayment Fee — keep Prepayment Fee as the parent.\n2: Keep AFR under a broader Benchmark Rate too — add Benchmark Rate as a general term with AFR and SOFR as narrower references.\n3: Merge Loan Product into Loan — keep "Loan" as the term, and use the candidate definition as an additional clarification under Loan.',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m7',
        role: 'agent',
        content:
          'Recorded your resolutions:\n\n1. Prepayment Fee — unchanged as the parent term; add Make-Whole Provision as a narrower term with relation Prepayment Fee → Make-Whole Provision (narrower).\n2. Benchmark Rate — add as the general term; re-parent AFR (Applicable Federal Rate) under Benchmark Rate; add SOFR as a related benchmark reference.\n3. Loan — keep the existing term and definition; append the clarification "A lending arrangement with defined principal, interest basis, and repayment terms offered to a borrower." Add relation Loan → Loan Product (alias).\n\nRemaining new terms:\n• Amortization Schedule — linked from Loan via "repaid through".\n• Commitment Fee — linked from Loan via "may incur".\n\nI re-checked the updated model against the existing ontology and found no remaining conflicts. You are ready to extract concepts — enter Extract Concepts whenever you want me to persist these additions and modifications to the Loan ontology\'s knowledge base.',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m8',
        role: 'user',
        content: 'Extract Concepts',
        createdAt: now,
      },
      {
        id: 'schema-infering-loan-m9',
        role: 'agent',
        content:
          'Concepts are updated. I persisted the approved additions and modifications into the Loan ontology:\n\n• Added glossary terms: Amortization Schedule, Commitment Fee, Benchmark Rate, Make-Whole Provision\n• Updated terms: Loan (added lending-arrangement clarification) and AFR (now nested under Benchmark Rate)\n• Added relationships: Loan → Amortization Schedule, Loan → Commitment Fee, Benchmark Rate → AFR, Benchmark Rate → SOFR (reference), Prepayment Fee → Make-Whole Provision\n• Unresolved conflicts: 0\n\nThe Loan knowledge graph now reflects 14 glossary terms and 15 relationships. You can review the updated concept map and glossary on the Loan ontology page.',
        createdAt: now,
      },
    ],
  },
]

export const briefingMockupFixtures = allTaskFixtures.filter(
  (fixture) => fixture.summary.kind === 'briefing',
)

export const taskFixtures = allTaskFixtures.filter((fixture) => fixture.summary.id === 'loan')

export const connectorFixtures: ConnectorMetadata[] = [
  {
    id: 'collibra-corp-glossary',
    name: 'Corporate Glossary',
    domain: 'Finance',
    subDomain: 'Lending',
    published: true,
    updatedAt: now,
  },
  {
    id: 'collibra-risk-catalog',
    name: 'Risk Data Catalog',
    domain: 'Risk',
    subDomain: 'Credit Risk',
    published: false,
    updatedAt: now,
  },
  {
    id: 'mariadb-core-warehouse',
    name: 'Core Banking Warehouse',
    domain: 'Finance',
    subDomain: 'Core Banking',
    published: true,
    updatedAt: now,
  },
  {
    id: 'mariadb-loan-ops',
    name: 'Loan Operations DB',
    domain: 'Operations',
    subDomain: 'Loan Servicing',
    published: true,
    updatedAt: now,
  },
  {
    id: 'postgres-risk-mart',
    name: 'Risk Analytics Mart',
    domain: 'Risk',
    subDomain: 'Analytics',
    published: false,
    updatedAt: now,
  },
  {
    id: 'postgres-crm-schema',
    name: 'Customer 360 Schema',
    domain: 'Customer',
    subDomain: 'CRM',
    published: true,
    updatedAt: now,
  },
]

export const briefingFixtures: Record<string, Omit<BriefingContent, 'generatedAt'>> = {
  loan: {
    expertId: 'loan',
    expertName: 'Loan',
    ontology: {
      summary:
        'The Loan ontology models retail and commercial lending — how loans are structured, priced, and repaid, including fee mechanics, interest benchmarks, and revolving credit facilities.',
      strengths: [
        'Loan structures and repayment schedules',
        'Fee mechanics and prepayment penalties',
        'Revolving credit facilities such as overdrafts',
        'Interest-rate benchmarks like AFR',
        'Early warning and credit deterioration rules',
      ],
      coreConcepts: [
        'Loan',
        'AFR',
        'Fee',
        'Term Loan',
        'Overdraft',
        'Prepayment Fee',
        'Early Warning Pool',
      ],
    },
    statementGuidance: {
      clear:
        'A prepayment fee applies when more than 20% of a term loan’s principal is repaid within the first 12 months.',
      vague: 'Early repayment is usually expensive.',
      recommended: [
        'A prepayment fee is waived if the borrower repays early after the third anniversary of a term loan.',
        'An overdraft limit is reviewed annually and may be reduced by the lender at each renewal date.',
        'A fixed-rate term loan does not carry an AFR floor.',
      ],
    },
  },
  security: {
    expertId: 'security',
    expertName: 'Security',
    ontology: {
      summary:
        'The Security ontology models how lenders protect their exposure — collateral valuation, margin buffers, and the legal claims used to enforce repayment.',
      strengths: [
        'Collateral valuation and haircut rules',
        'Margin and loan-to-value requirements',
        'Pledge and lien enforcement rights',
        'Credit risk mitigation structures',
      ],
      coreConcepts: ['Security', 'Collateral', 'Margin', 'Pledge', 'Lien', 'Haircut'],
    },
    statementGuidance: {
      clear:
        'Listed equities receive a 25% haircut when pledged as collateral for a margin facility.',
      vague: 'Some assets are worth less when used as security.',
      recommended: [
        'A lien on receivables must be registered within 30 days of drawdown to be enforceable.',
        'Government bonds are eligible collateral with a 5% base haircut.',
        'A pledge of shares requires prior board approval before the facility can be drawn.',
      ],
    },
  },
}

export const glossaryTermsByExpertId: Record<string, string[]> = {
  loan: ['Loan', 'AFR', 'Fee', 'Term Loan', 'Overdraft', 'Prepayment Fee'],
  security: ['Security', 'Collateral', 'Margin', 'Pledge', 'Lien', 'Haircut'],
}

export function createBriefingForExpert(expert: ExpertDetail): BriefingContent {
  const fixture = briefingFixtures[expert.id]
  if (fixture) {
    return { ...fixture, generatedAt: new Date().toISOString() }
  }
  const coreConcepts = expert.glossary.map((entry) => entry.term.split(' (')[0])
  const summary =
    coreConcepts.length > 0
      ? `The ${expert.name} ontology captures the core concepts, relationships, and definitions used by this ontology.`
      : `The ${expert.name} ontology is currently empty.${
          expert.expectation ? ` Expected focus: ${expert.expectation}` : ''
        } Start a briefing or schema infering task to build its knowledge base.`
  return {
    expertId: expert.id,
    expertName: expert.name,
    generatedAt: new Date().toISOString(),
    ontology: {
      summary,
      strengths: coreConcepts.slice(0, 4),
      coreConcepts,
    },
    statementGuidance: {
      clear: `Define one precise rule about ${expert.name} with explicit conditions and scope.`,
      vague: 'Keep it general and let the ontology figure out the details.',
      recommended: [
        `A ${coreConcepts[0] ?? 'concept'} is updated only when its triggering condition is met.`,
      ],
    },
  }
}

export function buildTaskDetail(fixture: (typeof taskFixtures)[number]): TaskDetail {
  return {
    summary: { ...fixture.summary },
    metrics: { ...fixture.metrics },
    messages: fixture.messages.map((message) => ({ ...message })),
    briefing: null,
  }
}


export const openMetadataDomainFixtures: OpenMetadataDomain[] = []
export const openMetadataDatasetFixtures: OpenMetadataDataset[] = []