import type { OntologyDraft } from '@shared'

export const amlSelectedTables: string[] = [
  "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_alert_transaction",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_beneficial_ownership",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_case_alert",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_customer_device",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
  "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
  "bank_data_platform.enterprise_aml_dw.ods_core_banking.src_cbs_account",
  "bank_data_platform.enterprise_aml_dw.ods_core_banking.src_cbs_txn_ledger",
  "bank_data_platform.enterprise_aml_dw.ods_core_banking.src_cif_customer",
  "bank_data_platform.enterprise_aml_dw.ods_core_banking.src_ebank_login_log",
  "bank_data_platform.enterprise_aml_dw.ods_core_banking.src_ext_ofac_watchlist"
]

export const amlDraftFixture: OntologyDraft = {
  "objects": [
    {
      "id": "obj_customer",
      "apiName": "customer",
      "displayName": "Customer",
      "description": "Entity-resolved retail or corporate customer (CIF) that is the subject of KYC/CDD, monitoring and investigations. Backed by obj_customer, populated from ods_core_banking.src_cif_customer via lineage SQL (id resolution + entity conflation).",
      "synonyms": [
        "Customer",
        "CIF",
        "Party",
        "Subject"
      ],
      "properties": [
        {
          "id": "prop_customer_customer_id",
          "apiName": "customer_id",
          "displayName": "Customer ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for Customer.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "customer_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_customer_type",
          "apiName": "customer_type",
          "displayName": "Customer Type",
          "dataType": "STRING",
          "description": "INDIVIDUAL or CORPORATE.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "INDIVIDUAL",
              "description": "Natural-person customer."
            },
            {
              "value": "CORPORATE",
              "description": "Legal-entity customer."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "customer_type",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_full_name",
          "apiName": "full_name",
          "displayName": "Full Name",
          "dataType": "STRING",
          "description": "Canonical display title for the Customer object. Catalog tag PII.NonSensitive; values are PII-redacted in catalog samples.",
          "isPrimaryKey": false,
          "isTitle": true,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "full_name",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_id_number",
          "apiName": "id_number",
          "displayName": "ID Number",
          "dataType": "STRING",
          "description": "Verified passport, SSN or tax identifier. Catalog tag PII.Sensitive — never expose raw value in UI or NL2SQL output; use existence/last-4 only.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "id_number",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_nationality",
          "apiName": "nationality",
          "displayName": "Nationality",
          "dataType": "STRING",
          "description": "ISO-3166 country of citizenship or incorporation.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "nationality",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_kyc_status",
          "apiName": "kyc_status",
          "displayName": "KYC Status",
          "dataType": "STRING",
          "description": "KYC lifecycle state.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "VERIFIED",
              "description": "CDD complete and valid."
            },
            {
              "value": "EDD_REQUIRED",
              "description": "Enhanced due diligence outstanding."
            },
            {
              "value": "EXPIRED",
              "description": "KYC documentation lapsed."
            },
            {
              "value": "BLOCKED",
              "description": "Onboarding/transacting blocked."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "kyc_status",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_risk_rating",
          "apiName": "risk_rating",
          "displayName": "Risk Rating",
          "dataType": "STRING",
          "description": "Assigned AML inherent/residual risk band.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "HIGH",
              "description": "High risk band."
            },
            {
              "value": "MEDIUM",
              "description": "Medium risk band."
            },
            {
              "value": "LOW",
              "description": "Low risk band."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "risk_rating",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_is_pep",
          "apiName": "is_pep",
          "displayName": "Is PEP",
          "dataType": "BOOLEAN",
          "description": "True if customer is a Politically Exposed Person or close associate (FATF CDD driver).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "is_pep",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_risk_score",
          "apiName": "risk_score",
          "displayName": "Risk Score",
          "dataType": "DOUBLE",
          "description": "Dynamic 0-100 ML composite laundering risk score.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "risk_score",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_customer_updated_at",
          "apiName": "updated_at",
          "displayName": "Updated At",
          "dataType": "TIMESTAMP",
          "description": "Last ontology state synchronization timestamp (UTC).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
            "columnName": "updated_at",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 80,
        "y": 80
      }
    },
    {
      "id": "obj_account",
      "apiName": "account",
      "displayName": "Account",
      "description": "Deposit or settlement account owned by a Customer; tracks lifecycle, balances and operational freeze state applied via Ontology Actions. Backed by obj_account (created from ods_core_banking.src_cbs_account).",
      "synonyms": [
        "Account",
        "Bank Account",
        "Deposit Account"
      ],
      "properties": [
        {
          "id": "prop_account_account_id",
          "apiName": "account_id",
          "displayName": "Account ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for Account.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "account_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_customer_id",
          "apiName": "customer_id",
          "displayName": "Customer ID",
          "dataType": "STRING",
          "description": "Owning Customer object (OWNS_ACCOUNT link; FK to obj_customer.customer_id).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "customer_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_account_no",
          "apiName": "account_no",
          "displayName": "Account Number",
          "dataType": "STRING",
          "description": "Masked IBAN or bank account number (catalog tag PII.Sensitive, sample PII-redacted). Display masked only.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "account_no",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_currency",
          "apiName": "currency",
          "displayName": "Currency",
          "dataType": "STRING",
          "description": "ISO-4217 account currency.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "currency",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_status",
          "apiName": "status",
          "displayName": "Account Status",
          "dataType": "STRING",
          "description": "Operational state of the account.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "ACTIVE",
              "description": "Fully transacting."
            },
            {
              "value": "CREDIT_ONLY",
              "description": "Inbound credits allowed, outbound debits blocked."
            },
            {
              "value": "FROZEN",
              "description": "Frozen by compliance/ontology action."
            },
            {
              "value": "CLOSED",
              "description": "Account closed."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "status",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_open_date",
          "apiName": "open_date",
          "displayName": "Open Date",
          "dataType": "DATE",
          "description": "Account opening date.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "open_date",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_branch_code",
          "apiName": "branch_code",
          "displayName": "Branch Code",
          "dataType": "STRING",
          "description": "Domicile branch or digital entity code.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "branch_code",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_account_balance_usd",
          "apiName": "balance_usd",
          "displayName": "Balance (USD)",
          "dataType": "DECIMAL",
          "description": "Current cleared balance normalized in USD.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
            "columnName": "balance_usd",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 400,
        "y": 80
      }
    },
    {
      "id": "obj_transaction",
      "apiName": "transaction",
      "displayName": "Transaction",
      "description": "Unified real-time payment ledger posting normalized to USD for structuring, velocity and graph analytics. Backed by obj_transaction, loaded from ods_core_banking.src_cbs_txn_ledger (posting_id AS txn_id, fx_to_usd(orig_amt, orig_ccy) AS amount_usd).",
      "synonyms": [
        "Transaction",
        "Payment",
        "Posting"
      ],
      "properties": [
        {
          "id": "prop_transaction_txn_id",
          "apiName": "txn_id",
          "displayName": "Transaction ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for Transaction (source posting_id).",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "txn_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_from_account_id",
          "apiName": "from_account_id",
          "displayName": "From Account ID",
          "dataType": "STRING",
          "description": "Originating debit Account (INITIATES_TXN link; FK to obj_account.account_id).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "from_account_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_to_account_id",
          "apiName": "to_account_id",
          "displayName": "To Account ID",
          "dataType": "STRING",
          "description": "Destination internal Account for on-us transfers. No FK constraint declared in catalog; values resolve to obj_account.account_id.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "to_account_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_counterparty_id",
          "apiName": "counterparty_id",
          "displayName": "Counterparty ID",
          "dataType": "STRING",
          "description": "External Counterparty for off-us wire/ACH (RECEIVES_TXN link; FK to obj_counterparty.counterparty_id).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "counterparty_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_amount",
          "apiName": "amount",
          "displayName": "Amount",
          "dataType": "DECIMAL",
          "description": "Original transaction amount in posting currency.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "amount",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_currency",
          "apiName": "currency",
          "displayName": "Currency",
          "dataType": "STRING",
          "description": "ISO-4217 currency code of the original amount.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "currency",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_amount_usd",
          "apiName": "amount_usd",
          "displayName": "Amount (USD)",
          "dataType": "DECIMAL",
          "description": "FX-normalized transaction value in USD — canonical aggregation basis for CTR/SAR thresholds. Tagged AML_Compliance.FinCEN_Reportable.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "amount_usd",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_channel",
          "apiName": "channel",
          "displayName": "Channel",
          "dataType": "STRING",
          "description": "Payment rail of the posting.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "CASH",
              "description": "Teller cash deposit/withdrawal."
            },
            {
              "value": "WIRE_SWIFT",
              "description": "Cross-border SWIFT wire."
            },
            {
              "value": "ACH",
              "description": "ACH transfer."
            },
            {
              "value": "INTERNAL",
              "description": "On-us book transfer."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "channel",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_txn_timestamp",
          "apiName": "txn_timestamp",
          "displayName": "Transaction Timestamp",
          "dataType": "TIMESTAMP",
          "description": "UTC settlement timestamp — time axis for all transaction metrics.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "txn_timestamp",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_transaction_country_code",
          "apiName": "country_code",
          "displayName": "Country Code",
          "dataType": "STRING",
          "description": "Destination jurisdiction ISO-3166 alpha-2 code.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
            "columnName": "country_code",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 720,
        "y": 80
      }
    },
    {
      "id": "obj_counterparty",
      "apiName": "counterparty",
      "displayName": "Counterparty",
      "description": "External payment beneficiary/originator enriched with FATF jurisdiction risk. Backed by obj_counterparty.",
      "synonyms": [
        "Counterparty",
        "Beneficiary",
        "External Party"
      ],
      "properties": [
        {
          "id": "prop_counterparty_counterparty_id",
          "apiName": "counterparty_id",
          "displayName": "Counterparty ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for External Counterparty.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
            "columnName": "counterparty_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_counterparty_entity_name",
          "apiName": "entity_name",
          "displayName": "Entity Name",
          "dataType": "STRING",
          "description": "Normalized beneficiary/originator legal name.",
          "isPrimaryKey": false,
          "isTitle": true,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
            "columnName": "entity_name",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_counterparty_bank_swift_bic",
          "apiName": "bank_swift_bic",
          "displayName": "Bank SWIFT/BIC",
          "dataType": "STRING",
          "description": "Counterparty financial institution SWIFT/BIC code.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
            "columnName": "bank_swift_bic",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_counterparty_country_code",
          "apiName": "country_code",
          "displayName": "Country Code",
          "dataType": "STRING",
          "description": "ISO-3166 alpha-2 domicile country.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
            "columnName": "country_code",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_counterparty_is_high_risk_ju",
          "apiName": "is_high_risk_jurisdiction",
          "displayName": "Is High-Risk Jurisdiction",
          "dataType": "BOOLEAN",
          "description": "True if domiciled in a FATF grey/black-list or high-secrecy jurisdiction.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
            "columnName": "is_high_risk_jurisdiction",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 80,
        "y": 310
      }
    },
    {
      "id": "obj_device_network",
      "apiName": "device_and_network",
      "displayName": "Device and Network",
      "description": "Digital device/IP observability object used to surface coordinated mule rings via sharing fan-in. Backed by obj_device_network (derived from ods_core_banking.src_ebank_login_log).",
      "synonyms": [
        "Device",
        "IP",
        "DeviceAndNetwork"
      ],
      "properties": [
        {
          "id": "prop_device_and_network_device_id",
          "apiName": "device_id",
          "displayName": "Device ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for Device.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
            "columnName": "device_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_device_and_network_device_fi",
          "apiName": "device_fingerprint",
          "displayName": "Device Fingerprint",
          "dataType": "STRING",
          "description": "Normalized hardware/browser fingerprint token.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
            "columnName": "device_fingerprint",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_device_and_network_ip_addres",
          "apiName": "ip_address",
          "displayName": "IP Address",
          "dataType": "STRING",
          "description": "Last observed IPv4/IPv6 address (catalog tag PII.Sensitive, sample PII-redacted). Mask/truncate in UI output.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
            "columnName": "ip_address",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_device_and_network_geo_count",
          "apiName": "geo_country",
          "displayName": "Geo Country",
          "dataType": "STRING",
          "description": "Resolved GeoIP country ISO code.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
            "columnName": "geo_country",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_device_and_network_is_vpn_or",
          "apiName": "is_vpn_or_tor",
          "displayName": "Is VPN or Tor",
          "dataType": "BOOLEAN",
          "description": "True if IP belongs to a known VPN/Tor anonymizer exit node.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
            "columnName": "is_vpn_or_tor",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_device_and_network_shared_cu",
          "apiName": "shared_customer_cnt",
          "displayName": "Shared Customer Count (30d)",
          "dataType": "INTEGER",
          "description": "Count of distinct Customers authenticating from this device within 30 days.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
            "columnName": "shared_customer_cnt",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 400,
        "y": 310
      }
    },
    {
      "id": "obj_aml_alert",
      "apiName": "aml_alert",
      "displayName": "AML Alert",
      "description": "Real-time rule, graph and watchlist alert pending FIU triage. Backed by obj_aml_alert.",
      "synonyms": [
        "Alert",
        "AMLAlert",
        "Alarm"
      ],
      "properties": [
        {
          "id": "prop_aml_alert_alert_id",
          "apiName": "alert_id",
          "displayName": "Alert ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for AML Alert.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "alert_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_aml_alert_customer_id",
          "apiName": "customer_id",
          "displayName": "Customer ID",
          "dataType": "STRING",
          "description": "Subject Customer object under alert (FK to obj_customer.customer_id).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "customer_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_aml_alert_rule_code",
          "apiName": "rule_code",
          "displayName": "Rule Code",
          "dataType": "STRING",
          "description": "Triggering monitoring scenario or model code.",
          "isPrimaryKey": false,
          "isTitle": true,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "rule_code",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_aml_alert_typology",
          "apiName": "typology",
          "displayName": "Typology",
          "dataType": "STRING",
          "description": "Associated AML typology. Catalog-documented values: Structuring, Rapid_Movement, Mule_Ring, Sanctions_Hit.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "Structuring",
              "description": "Threshold-avoidance / smurfing pattern."
            },
            {
              "value": "Rapid_Movement",
              "description": "Fast in-and-out layering flow."
            },
            {
              "value": "Mule_Ring",
              "description": "Shared-device / shared-beneficiary mule network."
            },
            {
              "value": "Sanctions_Hit",
              "description": "Sanctions or PEP screening match."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "typology",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_aml_alert_alert_score",
          "apiName": "alert_score",
          "displayName": "Alert Score",
          "dataType": "DOUBLE",
          "description": "Composite alert risk score (0-100) produced by rules + ML triage.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "alert_score",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_aml_alert_status",
          "apiName": "status",
          "displayName": "Alert Status",
          "dataType": "STRING",
          "description": "Disposition status of the alert.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "OPEN",
              "description": "Pending triage."
            },
            {
              "value": "ESCALATED_TO_CASE",
              "description": "Consolidated into an InvestigationCase."
            },
            {
              "value": "CLOSED_FALSE_POSITIVE",
              "description": "Closed with no action."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "status",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_aml_alert_triggered_at",
          "apiName": "triggered_at",
          "displayName": "Triggered At",
          "dataType": "TIMESTAMP",
          "description": "UTC timestamp when alert fired.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
            "columnName": "triggered_at",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 720,
        "y": 310
      }
    },
    {
      "id": "obj_investigation_case",
      "apiName": "investigation_case",
      "displayName": "Investigation Case",
      "description": "Formal FIU investigation dossier aggregating correlated alerts. Restricted under STR confidentiality. Backed by obj_investigation_case.",
      "synonyms": [
        "Case",
        "InvestigationCase",
        "FIU Case"
      ],
      "properties": [
        {
          "id": "prop_investigation_case_case_id",
          "apiName": "case_id",
          "displayName": "Case ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for Investigation Case.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "case_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_primary_c",
          "apiName": "primary_customer_id",
          "displayName": "Primary Customer ID",
          "dataType": "STRING",
          "description": "Primary subject Customer/Corporate entity under investigation (FK to obj_customer.customer_id).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "primary_customer_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_case_titl",
          "apiName": "case_title",
          "displayName": "Case Title",
          "dataType": "STRING",
          "description": "Human-readable investigation summary title.",
          "isPrimaryKey": false,
          "isTitle": true,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "case_title",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_assignee_",
          "apiName": "assignee_user",
          "displayName": "Assignee",
          "dataType": "STRING",
          "description": "Assigned FIU investigator username.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "assignee_user",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_priority",
          "apiName": "priority",
          "displayName": "Priority",
          "dataType": "STRING",
          "description": "Case urgency.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "CRITICAL",
              "description": "Immediate action required."
            },
            {
              "value": "HIGH",
              "description": "High urgency."
            },
            {
              "value": "MEDIUM",
              "description": "Standard urgency."
            },
            {
              "value": "LOW",
              "description": "Low urgency."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "priority",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_total_sus",
          "apiName": "total_suspicious_amount_usd",
          "displayName": "Total Suspicious Amount (USD)",
          "dataType": "DECIMAL",
          "description": "Total USD volume of correlated suspicious transactions.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "total_suspicious_amount_usd",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_status",
          "apiName": "status",
          "displayName": "Case Status",
          "dataType": "STRING",
          "description": "Workflow state of the case.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "OPEN",
              "description": "Newly opened."
            },
            {
              "value": "IN_REVIEW",
              "description": "Under investigator review."
            },
            {
              "value": "ESCALATED_TO_SAR",
              "description": "Escalated for STR/SAR filing."
            },
            {
              "value": "CLOSED_NO_ACTION",
              "description": "Closed without filing."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "status",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_investigation_case_due_date",
          "apiName": "due_date",
          "displayName": "Due Date",
          "dataType": "DATE",
          "description": "Regulatory 30-day investigation SLA deadline.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
            "columnName": "due_date",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 80,
        "y": 540
      }
    },
    {
      "id": "obj_str_report",
      "apiName": "str_report",
      "displayName": "STR Report",
      "description": "Suspicious Transaction Report / SAR filing. Strictly restricted under anti-tipping-off policy (AML_Compliance.STR_Confidential). Backed by obj_str_report.",
      "synonyms": [
        "Suspicious Transaction Report",
        "SAR",
        "STR",
        "STRReport",
        "FinCEN Filing"
      ],
      "properties": [
        {
          "id": "prop_str_report_str_id",
          "apiName": "str_id",
          "displayName": "STR ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for SAR/STR filing.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
            "columnName": "str_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_str_report_case_id",
          "apiName": "case_id",
          "displayName": "Case ID",
          "dataType": "STRING",
          "description": "Originating FIU Investigation Case (GENERATES_STR link; FK to obj_investigation_case.case_id).",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
            "columnName": "case_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_str_report_regulator_ref_no",
          "apiName": "regulator_ref_no",
          "displayName": "Regulator Reference No",
          "dataType": "STRING",
          "description": "FinCEN BSA E-Filing confirmation reference number.",
          "isPrimaryKey": false,
          "isTitle": true,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
            "columnName": "regulator_ref_no",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_str_report_suspicious_activi",
          "apiName": "suspicious_activity_codes",
          "displayName": "Suspicious Activity Codes",
          "dataType": "STRING",
          "description": "FinCEN SAR Part II suspicious activity classification codes.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
            "columnName": "suspicious_activity_codes",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_str_report_report_status",
          "apiName": "report_status",
          "displayName": "Report Status",
          "dataType": "STRING",
          "description": "Filing workflow state.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "DRAFT",
              "description": "Being drafted by investigator."
            },
            {
              "value": "PENDING_OFFICER_APPROVAL",
              "description": "Awaiting BSA officer approval."
            },
            {
              "value": "SUBMITTED_TO_FINCEN",
              "description": "Transmitted to FinCEN."
            },
            {
              "value": "ACKNOWLEDGED",
              "description": "FinCEN acknowledgement received."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
            "columnName": "report_status",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_str_report_submitted_at",
          "apiName": "submitted_at",
          "displayName": "Submitted At",
          "dataType": "TIMESTAMP",
          "description": "UTC timestamp of regulatory transmission.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
            "columnName": "submitted_at",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 400,
        "y": 540
      }
    },
    {
      "id": "obj_watchlist_entity",
      "apiName": "watchlist_entity",
      "displayName": "Watchlist Entity",
      "description": "Authoritative sanctions/PEP screening record (OFAC SDN, UN SC, EU, World-Check PEP). Backed by obj_watchlist_entity, refreshed from ods_core_banking.src_ext_ofac_watchlist.",
      "synonyms": [
        "Watchlist Entry",
        "Sanctions Entry",
        "PEP",
        "WatchlistEntity"
      ],
      "properties": [
        {
          "id": "prop_watchlist_entity_watchlist_i",
          "apiName": "watchlist_id",
          "displayName": "Watchlist ID",
          "dataType": "STRING",
          "description": "Canonical Ontology Object Primary Key for Watchlist Entry.",
          "isPrimaryKey": true,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
            "columnName": "watchlist_id",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_watchlist_entity_source_list",
          "apiName": "source_list",
          "displayName": "Source List",
          "dataType": "STRING",
          "description": "Sanctions authority that published the record.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [
            {
              "value": "OFAC_SDN",
              "description": "US OFAC Specially Designated Nationals."
            },
            {
              "value": "UN_SC",
              "description": "UN Security Council Consolidated List."
            },
            {
              "value": "EU_SANCTIONS",
              "description": "EU Financial Sanctions list."
            },
            {
              "value": "WORLD_CHECK_PEP",
              "description": "World-Check PEP directory."
            }
          ],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
            "columnName": "source_list",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_watchlist_entity_entity_name",
          "apiName": "entity_name",
          "displayName": "Entity Name",
          "dataType": "STRING",
          "description": "Primary listed name.",
          "isPrimaryKey": false,
          "isTitle": true,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
            "columnName": "entity_name",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_watchlist_entity_aliases",
          "apiName": "aliases",
          "displayName": "Aliases",
          "dataType": "STRING",
          "description": "Known spelling variants and transliterations used in fuzzy/phonetic screening.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
            "columnName": "aliases",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_watchlist_entity_sanction_pr",
          "apiName": "sanction_program",
          "displayName": "Sanctions Program",
          "dataType": "STRING",
          "description": "Statutory sanctions program code.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
            "columnName": "sanction_program",
            "sqlExpression": ""
          }
        },
        {
          "id": "prop_watchlist_entity_effective_d",
          "apiName": "effective_date",
          "displayName": "Effective Date",
          "dataType": "TIMESTAMP",
          "description": "Timestamp when the record was added or refreshed in the Ontology.",
          "isPrimaryKey": false,
          "isTitle": false,
          "synonyms": [],
          "enumDescriptions": [],
          "binding": {
            "mode": "column",
            "tableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
            "columnName": "effective_date",
            "sqlExpression": ""
          }
        }
      ],
      "binding": {
        "primaryTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity",
        "rowFilterSql": "",
        "extensionTables": []
      },
      "position": {
        "x": 720,
        "y": 540
      }
    }
  ],
  "links": [
    {
      "id": "lnk_owns_account",
      "apiName": "owns_account",
      "displayName": "Owns Account",
      "sourceObjectId": "obj_customer",
      "targetObjectId": "obj_account",
      "direction": "directed",
      "cardinality": "1:N",
      "description": "Customer owns Account. Backed by the FK obj_account.customer_id -> obj_customer.customer_id (declared in catalog).",
      "binding": {
        "mode": "foreign_key",
        "joinColumns": [
          {
            "sourceColumn": "customer_id",
            "targetColumn": "customer_id"
          }
        ],
        "bridgeTableFqn": "",
        "sourceKeyColumn": "",
        "bridgeSourceColumn": "",
        "bridgeTargetColumn": "",
        "targetKeyColumn": ""
      }
    },
    {
      "id": "lnk_initiates_txn",
      "apiName": "initiates_txn",
      "displayName": "Initiates Transaction",
      "sourceObjectId": "obj_account",
      "targetObjectId": "obj_transaction",
      "direction": "directed",
      "cardinality": "1:N",
      "description": "Account is the originating debit side of a Transaction. Backed by FK obj_transaction.from_account_id -> obj_account.account_id.",
      "binding": {
        "mode": "foreign_key",
        "joinColumns": [
          {
            "sourceColumn": "account_id",
            "targetColumn": "from_account_id"
          }
        ],
        "bridgeTableFqn": "",
        "sourceKeyColumn": "",
        "bridgeSourceColumn": "",
        "bridgeTargetColumn": "",
        "targetKeyColumn": ""
      }
    },
    {
      "id": "lnk_credits_account",
      "apiName": "credits_account",
      "displayName": "Credits Account (On-Us)",
      "sourceObjectId": "obj_transaction",
      "targetObjectId": "obj_account",
      "direction": "directed",
      "cardinality": "1:N",
      "description": "Destination internal Account of an on-us Transaction. Backed by obj_transaction.to_account_id -> obj_account.account_id. NOTE: catalog declares NO FK constraint on to_account_id — relationship is semantically documented only; expect orphan values.",
      "binding": {
        "mode": "foreign_key",
        "joinColumns": [
          {
            "sourceColumn": "to_account_id",
            "targetColumn": "account_id"
          }
        ],
        "bridgeTableFqn": "",
        "sourceKeyColumn": "",
        "bridgeSourceColumn": "",
        "bridgeTargetColumn": "",
        "targetKeyColumn": ""
      }
    },
    {
      "id": "lnk_receives_txn",
      "apiName": "receives_txn",
      "displayName": "Receives Transaction (External)",
      "sourceObjectId": "obj_transaction",
      "targetObjectId": "obj_counterparty",
      "direction": "directed",
      "cardinality": "1:N",
      "description": "Off-us Transaction settled to an external Counterparty. Backed by FK obj_transaction.counterparty_id -> obj_counterparty.counterparty_id.",
      "binding": {
        "mode": "foreign_key",
        "joinColumns": [
          {
            "sourceColumn": "counterparty_id",
            "targetColumn": "counterparty_id"
          }
        ],
        "bridgeTableFqn": "",
        "sourceKeyColumn": "",
        "bridgeSourceColumn": "",
        "bridgeTargetColumn": "",
        "targetKeyColumn": ""
      }
    },
    {
      "id": "lnk_generates_str",
      "apiName": "generates_str",
      "displayName": "Generates STR Report",
      "sourceObjectId": "obj_investigation_case",
      "targetObjectId": "obj_str_report",
      "direction": "directed",
      "cardinality": "1:N",
      "description": "InvestigationCase produces an STR/SAR filing. Backed by FK obj_str_report.case_id -> obj_investigation_case.case_id.",
      "binding": {
        "mode": "foreign_key",
        "joinColumns": [
          {
            "sourceColumn": "case_id",
            "targetColumn": "case_id"
          }
        ],
        "bridgeTableFqn": "",
        "sourceKeyColumn": "",
        "bridgeSourceColumn": "",
        "bridgeTargetColumn": "",
        "targetKeyColumn": ""
      }
    },
    {
      "id": "lnk_triggers_alert",
      "apiName": "triggers_alert",
      "displayName": "Triggers Alert",
      "sourceObjectId": "obj_aml_alert",
      "targetObjectId": "obj_transaction",
      "direction": "directed",
      "cardinality": "M:N",
      "description": "AML Alert is supported by specific Transaction objects (Glossary AML_Ontology_Links.TRIGGERS_ALERT). Bridge edge table link_alert_transaction.",
      "binding": {
        "mode": "bridge_table",
        "joinColumns": [],
        "bridgeTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_alert_transaction",
        "sourceKeyColumn": "alert_id",
        "bridgeSourceColumn": "alert_id",
        "bridgeTargetColumn": "txn_id",
        "targetKeyColumn": "txn_id"
      }
    },
    {
      "id": "lnk_aggregated_into_case",
      "apiName": "aggregated_into_case",
      "displayName": "Aggregated Into Case",
      "sourceObjectId": "obj_aml_alert",
      "targetObjectId": "obj_investigation_case",
      "direction": "directed",
      "cardinality": "M:N",
      "description": "AML Alert is consolidated into a unified InvestigationCase (Glossary AML_Ontology_Links.AGGREGATED_INTO_CASE). Bridge edge table link_case_alert.",
      "binding": {
        "mode": "bridge_table",
        "joinColumns": [],
        "bridgeTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_case_alert",
        "sourceKeyColumn": "alert_id",
        "bridgeSourceColumn": "alert_id",
        "bridgeTargetColumn": "case_id",
        "targetKeyColumn": "case_id"
      }
    },
    {
      "id": "lnk_beneficial_owner_of",
      "apiName": "beneficial_owner_of",
      "displayName": "Beneficial Owner Of",
      "sourceObjectId": "obj_customer",
      "targetObjectId": "obj_customer",
      "direction": "directed",
      "cardinality": "M:N",
      "description": "Natural-person Customer is ultimate beneficial owner of a corporate Customer, resolving multi-tier holding structures (Glossary AML_Ontology_Links.BENEFICIAL_OWNER_OF). Bridge edge table link_beneficial_ownership.",
      "binding": {
        "mode": "bridge_table",
        "joinColumns": [],
        "bridgeTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_beneficial_ownership",
        "sourceKeyColumn": "customer_id",
        "bridgeSourceColumn": "ubo_customer_id",
        "bridgeTargetColumn": "corp_customer_id",
        "targetKeyColumn": "customer_id"
      }
    },
    {
      "id": "lnk_uses_device",
      "apiName": "uses_device",
      "displayName": "Uses Device",
      "sourceObjectId": "obj_customer",
      "targetObjectId": "obj_device_network",
      "direction": "directed",
      "cardinality": "M:N",
      "description": "Customer authenticates from a DeviceAndNetwork; basis for mule-ring cluster detection (Glossary AML_Ontology_Links.USES_DEVICE). Bridge edge table link_customer_device.",
      "binding": {
        "mode": "bridge_table",
        "joinColumns": [],
        "bridgeTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_customer_device",
        "sourceKeyColumn": "customer_id",
        "bridgeSourceColumn": "customer_id",
        "bridgeTargetColumn": "device_id",
        "targetKeyColumn": "device_id"
      }
    },
    {
      "id": "lnk_matches_watchlist",
      "apiName": "matches_watchlist",
      "displayName": "Matches Watchlist",
      "sourceObjectId": "obj_customer",
      "targetObjectId": "obj_watchlist_entity",
      "direction": "directed",
      "cardinality": "M:N",
      "description": "Customer has a fuzzy/phonetic sanctions or PEP screening hit against a WatchlistEntity (Glossary AML_Ontology_Links.MATCHES_WATCHLIST). Bridge edge table link_entity_watchlist_hit.",
      "binding": {
        "mode": "bridge_table",
        "joinColumns": [],
        "bridgeTableFqn": "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit",
        "sourceKeyColumn": "customer_id",
        "bridgeSourceColumn": "customer_id",
        "bridgeTargetColumn": "watchlist_id",
        "targetKeyColumn": "watchlist_id"
      }
    }
  ],
  "metrics": [
    {
      "id": "met_suspicious_transaction_volum",
      "apiName": "suspicious_transaction_volume_usd",
      "displayName": "Transaction Volume (USD)",
      "description": "Total FX-normalized USD value of transactions in scope.",
      "unit": "USD",
      "granularity": "transaction",
      "sqlExpression": "SUM(obj_transaction.amount_usd)",
      "objectTypeId": "obj_transaction",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.amount_usd"
      ]
    },
    {
      "id": "met_transaction_count",
      "apiName": "transaction_count",
      "displayName": "Transaction Count",
      "description": "Number of transaction postings in scope.",
      "unit": "count",
      "granularity": "transaction",
      "sqlExpression": "COUNT(obj_transaction.txn_id)",
      "objectTypeId": "obj_transaction",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.txn_id"
      ]
    },
    {
      "id": "met_cash_transaction_volume_usd",
      "apiName": "cash_transaction_volume_usd",
      "displayName": "Cash Transaction Volume (USD)",
      "description": "USD value of CASH-channel postings (CTR structuring analysis).",
      "unit": "USD",
      "granularity": "transaction",
      "sqlExpression": "SUM(CASE WHEN obj_transaction.channel = 'CASH' THEN obj_transaction.amount_usd ELSE 0 END)",
      "objectTypeId": "obj_transaction",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.amount_usd",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.channel"
      ]
    },
    {
      "id": "met_account_balance_usd",
      "apiName": "account_balance_usd",
      "displayName": "Total Account Balance (USD)",
      "description": "Sum of cleared account balances normalized to USD.",
      "unit": "USD",
      "granularity": "account",
      "sqlExpression": "SUM(obj_account.balance_usd)",
      "objectTypeId": "obj_account",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account.balance_usd"
      ]
    },
    {
      "id": "met_aml_alert_count",
      "apiName": "aml_alert_count",
      "displayName": "AML Alert Count",
      "description": "Number of AML alerts fired.",
      "unit": "count",
      "granularity": "alert",
      "sqlExpression": "COUNT(obj_aml_alert.alert_id)",
      "objectTypeId": "obj_aml_alert",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert.alert_id"
      ]
    },
    {
      "id": "met_avg_alert_score",
      "apiName": "avg_alert_score",
      "displayName": "Average Alert Score",
      "description": "Mean composite alert risk score (0-100).",
      "unit": "score",
      "granularity": "alert",
      "sqlExpression": "AVG(obj_aml_alert.alert_score)",
      "objectTypeId": "obj_aml_alert",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert.alert_score"
      ]
    },
    {
      "id": "met_high_risk_customer_count",
      "apiName": "high_risk_customer_count",
      "displayName": "High-Risk Customer Count",
      "description": "Number of customers in the HIGH risk band.",
      "unit": "count",
      "granularity": "customer",
      "sqlExpression": "SUM(CASE WHEN obj_customer.risk_rating = 'HIGH' THEN 1 ELSE 0 END)",
      "objectTypeId": "obj_customer",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.risk_rating"
      ]
    },
    {
      "id": "met_avg_customer_risk_score",
      "apiName": "avg_customer_risk_score",
      "displayName": "Average Customer Risk Score",
      "description": "Mean dynamic ML composite laundering risk score (0-100) across customers in scope.",
      "unit": "score",
      "granularity": "customer",
      "sqlExpression": "AVG(obj_customer.risk_score)",
      "objectTypeId": "obj_customer",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.risk_score"
      ]
    },
    {
      "id": "met_total_suspicious_amount_usd",
      "apiName": "total_suspicious_amount_usd",
      "displayName": "Total Suspicious Amount (USD)",
      "description": "Aggregate USD volume of suspicious transactions across investigation cases.",
      "unit": "USD",
      "granularity": "case",
      "sqlExpression": "SUM(obj_investigation_case.total_suspicious_amount_usd)",
      "objectTypeId": "obj_investigation_case",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case.total_suspicious_amount_usd"
      ]
    },
    {
      "id": "met_filed_str_report_count",
      "apiName": "filed_str_report_count",
      "displayName": "Filed STR Report Count",
      "description": "Number of STR/SAR reports transmitted to the regulator (SUBMITTED_TO_FINCEN or ACKNOWLEDGED).",
      "unit": "count",
      "granularity": "report",
      "sqlExpression": "SUM(CASE WHEN obj_str_report.report_status IN ('SUBMITTED_TO_FINCEN','ACKNOWLEDGED') THEN 1 ELSE 0 END)",
      "objectTypeId": "obj_str_report",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report.report_status",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report.str_id"
      ]
    },
    {
      "id": "met_avg_effective_ownership_pct",
      "apiName": "avg_effective_ownership_pct",
      "displayName": "Average Effective Ownership %",
      "description": "Mean effective aggregate ownership percentage across beneficial-ownership edges.",
      "unit": "percent",
      "granularity": "link_edge",
      "sqlExpression": "AVG(link_beneficial_ownership.ownership_pct)",
      "objectTypeId": "obj_customer",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_beneficial_ownership"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_beneficial_ownership.ownership_pct"
      ]
    },
    {
      "id": "met_confirmed_watchlist_match_co",
      "apiName": "confirmed_watchlist_match_count",
      "displayName": "Confirmed Watchlist Match Count",
      "description": "Number of screening hits adjudicated as CONFIRMED_TRUE_MATCH.",
      "unit": "count",
      "granularity": "link_edge",
      "sqlExpression": "SUM(CASE WHEN link_entity_watchlist_hit.review_status = 'CONFIRMED_TRUE_MATCH' THEN 1 ELSE 0 END)",
      "objectTypeId": "obj_customer",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit.review_status",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit.customer_id",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit.watchlist_id"
      ]
    }
  ],
  "businessFilters": [
    {
      "id": "flt_active_account",
      "apiName": "active_account",
      "displayName": "Active Accounts",
      "objectTypeId": "obj_account",
      "description": "Accounts in ACTIVE operational state.",
      "whereSql": "obj_account.status = 'ACTIVE'",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account.status"
      ]
    },
    {
      "id": "flt_frozen_account",
      "apiName": "frozen_account",
      "displayName": "Frozen Accounts",
      "objectTypeId": "obj_account",
      "description": "Accounts frozen by compliance action.",
      "whereSql": "obj_account.status = 'FROZEN'",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account.status"
      ]
    },
    {
      "id": "flt_high_risk_or_pep_customer",
      "apiName": "high_risk_or_pep_customer",
      "displayName": "High-Risk or PEP Customers",
      "objectTypeId": "obj_customer",
      "description": "Customers in the HIGH risk band or flagged as Politically Exposed Person (FATF EDD trigger).",
      "whereSql": "(obj_customer.risk_rating = 'HIGH' OR obj_customer.is_pep = TRUE)",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.risk_rating",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.is_pep"
      ]
    },
    {
      "id": "flt_customer_kyc_action_required",
      "apiName": "customer_kyc_action_required",
      "displayName": "Customers with KYC Action Required",
      "objectTypeId": "obj_customer",
      "description": "Customers where enhanced due diligence is outstanding or the relationship is blocked.",
      "whereSql": "obj_customer.kyc_status IN ('EDD_REQUIRED','BLOCKED')",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.kyc_status"
      ]
    },
    {
      "id": "flt_open_aml_alert",
      "apiName": "open_aml_alert",
      "displayName": "Open AML Alerts",
      "objectTypeId": "obj_aml_alert",
      "description": "Alerts pending FIU triage.",
      "whereSql": "obj_aml_alert.status = 'OPEN'",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert.status"
      ]
    },
    {
      "id": "flt_high_confidence_alert",
      "apiName": "high_confidence_alert",
      "displayName": "High-Confidence Alerts (Score >= 80)",
      "objectTypeId": "obj_aml_alert",
      "description": "Alerts with composite risk score at or above 80 on the 0-100 scale. THRESHOLD IS A MODELING ASSUMPTION — confirm with steward.",
      "whereSql": "obj_aml_alert.alert_score >= 80",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert.alert_score"
      ]
    },
    {
      "id": "flt_reportable_transaction_ctr",
      "apiName": "reportable_transaction_ctr",
      "displayName": "CTR-Reportable Transactions (>= $10,000 USD)",
      "objectTypeId": "obj_transaction",
      "description": "Transactions at or above the USD 10,000 Currency Transaction Report threshold (31 CFR 1010.311), evaluated on the FX-normalized amount_usd. THRESHOLD IS A MODELING ASSUMPTION — confirm with steward.",
      "whereSql": "obj_transaction.amount_usd >= 10000",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.amount_usd"
      ]
    },
    {
      "id": "flt_high_risk_jurisdiction_count",
      "apiName": "high_risk_jurisdiction_counterparty",
      "displayName": "High-Risk Jurisdiction Counterparties",
      "objectTypeId": "obj_counterparty",
      "description": "External counterparties domiciled in a FATF grey/black-list or high-secrecy jurisdiction.",
      "whereSql": "obj_counterparty.is_high_risk_jurisdiction = TRUE",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty.is_high_risk_jurisdiction"
      ]
    },
    {
      "id": "flt_anonymized_access_device",
      "apiName": "anonymized_access_device",
      "displayName": "Anonymized (VPN/Tor) Devices",
      "objectTypeId": "obj_device_network",
      "description": "Devices observed on a known VPN or Tor anonymizer exit node.",
      "whereSql": "obj_device_network.is_vpn_or_tor = TRUE",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network.is_vpn_or_tor"
      ]
    },
    {
      "id": "flt_shared_device_mule_ring",
      "apiName": "shared_device_mule_ring",
      "displayName": "Shared Devices (>= 3 Customers / 30d)",
      "objectTypeId": "obj_device_network",
      "description": "Devices shared by 3 or more distinct customers in a 30-day window — mule-ring indicator. THRESHOLD IS A MODELING ASSUMPTION — confirm with steward.",
      "whereSql": "obj_device_network.shared_customer_cnt >= 3",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_device_network.shared_customer_cnt"
      ]
    },
    {
      "id": "flt_active_investigation_case",
      "apiName": "active_investigation_case",
      "displayName": "Active Investigation Cases",
      "objectTypeId": "obj_investigation_case",
      "description": "Cases currently open or under investigator review.",
      "whereSql": "obj_investigation_case.status IN ('OPEN','IN_REVIEW')",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case.status"
      ]
    },
    {
      "id": "flt_filed_str_report",
      "apiName": "filed_str_report",
      "displayName": "Filed STR Reports",
      "objectTypeId": "obj_str_report",
      "description": "STR/SAR reports already transmitted to or acknowledged by FinCEN (STR-confidential scope).",
      "whereSql": "obj_str_report.report_status IN ('SUBMITTED_TO_FINCEN','ACKNOWLEDGED')",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report.report_status"
      ]
    },
    {
      "id": "flt_confirmed_true_watchlist_mat",
      "apiName": "confirmed_true_watchlist_match",
      "displayName": "Confirmed True Watchlist Matches",
      "objectTypeId": "obj_customer",
      "description": "Screening edges adjudicated as CONFIRMED_TRUE_MATCH against sanctions/PEP lists (bridge link_entity_watchlist_hit).",
      "whereSql": "link_entity_watchlist_hit.review_status = 'CONFIRMED_TRUE_MATCH'",
      "sourceTableFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit"
      ],
      "sourceColumnFqns": [
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit.review_status",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit.customer_id",
        "bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_entity_watchlist_hit.watchlist_id"
      ]
    }
  ]
}
