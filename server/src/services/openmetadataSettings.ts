import type { OpenMetadataConfigResponse, OpenMetadataTestResult, SaveOpenMetadataConfigInput } from '@shared'
import { decryptSecret, encryptSecret, maskSecret } from '../crypto/secrets.js'
import type { DatabaseAdapter } from '../db/adapter.js'
import { OpenMetadataClient, normalizeBaseUrl, type FetchLike } from './openmetadataClient.js'

const SETTINGS_KEY = 'openmetadata_connection'

interface StoredOpenMetadataSettings {
  baseUrl: string
  encryptedToken: string | null
  maskedToken: string
  lastTestedAt: string | null
  lastTestResult: OpenMetadataTestResult | null
  updatedAt: string
}

export class OpenMetadataSettingsService {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly secretKey: string,
    private readonly fetchImpl?: FetchLike,
  ) {}

  private async readStored(): Promise<StoredOpenMetadataSettings | null> {
    const row = await this.db.queryOne<{ value_json: string }>(
      'SELECT value_json FROM studio_settings WHERE key = $1',
      [SETTINGS_KEY],
    )
    if (!row) return null
    return JSON.parse(row.value_json) as StoredOpenMetadataSettings
  }

  private async writeStored(settings: StoredOpenMetadataSettings): Promise<void> {
    const json = JSON.stringify(settings)
    const existing = await this.db.queryOne<{ key: string }>(
      'SELECT key FROM studio_settings WHERE key = $1',
      [SETTINGS_KEY],
    )
    if (existing) {
      await this.db.execute(
        'UPDATE studio_settings SET value_json = $1, updated_at = $2 WHERE key = $3',
        [json, settings.updatedAt, SETTINGS_KEY],
      )
    } else {
      await this.db.execute(
        'INSERT INTO studio_settings (key, value_json, updated_at) VALUES ($1, $2, $3)',
        [SETTINGS_KEY, json, settings.updatedAt],
      )
    }
  }

  async getPublicConfig(): Promise<OpenMetadataConfigResponse> {
    const stored = await this.readStored()
    if (!stored) {
      return {
        configured: false,
        baseUrl: '',
        hasToken: false,
        maskedToken: '',
        lastTestedAt: null,
        lastTestResult: null,
        updatedAt: null,
      }
    }
    return {
      configured: Boolean(stored.baseUrl),
      baseUrl: stored.baseUrl,
      hasToken: Boolean(stored.encryptedToken),
      maskedToken: stored.maskedToken,
      lastTestedAt: stored.lastTestedAt,
      lastTestResult: stored.lastTestResult,
      updatedAt: stored.updatedAt,
    }
  }

  async saveConfig(input: SaveOpenMetadataConfigInput): Promise<OpenMetadataConfigResponse> {
    const normalizedUrl = normalizeBaseUrl(input.baseUrl)
    try {
      const parsed = new URL(normalizedUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('OpenMetadata server URL must use http:// or https://')
      }
    } catch {
      throw new Error('Enter a valid OpenMetadata server URL (e.g. https://openmetadata.company.com).')
    }

    const existing = await this.readStored()
    const now = new Date().toISOString()

    let encryptedToken = existing?.encryptedToken ?? null
    let maskedToken = existing?.maskedToken ?? ''

    if (typeof input.botToken === 'string' && input.botToken.trim().length > 0) {
      const rawToken = input.botToken.trim()
      encryptedToken = encryptSecret(rawToken, this.secretKey)
      maskedToken = maskSecret(rawToken)
    }

    const next: StoredOpenMetadataSettings = {
      baseUrl: normalizedUrl,
      encryptedToken,
      maskedToken,
      lastTestedAt: existing?.lastTestedAt ?? null,
      lastTestResult: existing?.lastTestResult ?? null,
      updatedAt: now,
    }
    await this.writeStored(next)
    return this.getPublicConfig()
  }

  async getClient(): Promise<OpenMetadataClient> {
    const stored = await this.readStored()
    if (!stored?.baseUrl) {
      const err = new Error(
        'OpenMetadata connection is not configured yet. Save the server URL and Bot JWT first.',
      ) as Error & { statusCode?: number }
      err.statusCode = 400
      throw err
    }
    const token = stored.encryptedToken ? decryptSecret(stored.encryptedToken, this.secretKey) : ''
    return new OpenMetadataClient({
      baseUrl: stored.baseUrl,
      botToken: token,
      fetchImpl: this.fetchImpl,
    })
  }

  async testAndBootstrap(override?: SaveOpenMetadataConfigInput): Promise<OpenMetadataTestResult> {
    let client: OpenMetadataClient
    if (override?.baseUrl) {
      const existing = await this.readStored()
      const token =
        override.botToken?.trim() ||
        (existing?.encryptedToken ? decryptSecret(existing.encryptedToken, this.secretKey) : '')
      client = new OpenMetadataClient({
        baseUrl: override.baseUrl,
        botToken: token,
        fetchImpl: this.fetchImpl,
      })
    } else {
      client = await this.getClient()
    }

    const result = await client.testAndBootstrap()
    const stored = await this.readStored()
    if (stored) {
      stored.lastTestedAt = result.checkedAt
      stored.lastTestResult = result
      stored.updatedAt = new Date().toISOString()
      await this.writeStored(stored)
    }
    return result
  }
}
