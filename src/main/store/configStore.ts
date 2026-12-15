import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { app } from 'electron'
import type {
  AccountProfile,
  ActivityConfig,
  AppSettings,
  PersistedData,
  RunSummary
} from '@shared/types'
import { createBuiltinActivities } from './builtinActivities'

const DATA_VERSION = 4

function createDefaultData(): PersistedData {
  const now = new Date().toISOString()

  return {
    version: DATA_VERSION,
    account: {
      id: 'default',
      label: '默认 QQ 账号',
      partition: 'persist:dnf-account-default',
      uin: null,
      nickname: null,
      avatarUrl: null,
      areaId: '',
      areaName: '',
      roleId: '',
      roleName: '',
      lastLoginAt: null
    },
    settings: {
      minDelayMs: 900,
      maxDelayMs: 1600,
      defaultMaxRetries: 2,
      stopOnAuthExpired: true
    },
    activities: createBuiltinActivities(now),
    history: []
  }
}

export class ConfigStore {
  private readonly filePath: string
  private data: PersistedData

  constructor(customPath?: string) {
    this.filePath = customPath ?? join(app.getPath('userData'), 'dnf-helper-data.json')
    this.data = this.load()
  }

  private load(): PersistedData {
    const fallback = createDefaultData()
    if (!existsSync(this.filePath)) {
      this.persist(fallback)
      return fallback
    }

    try {
      const raw = readFileSync(this.filePath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<PersistedData>
      let activities = Array.isArray(parsed.activities) ? parsed.activities : fallback.activities

      // Upgrade to v3: merge all COLG live activities + Chronicle 3.0 & replace outdated template/v2 definitions
      if ((parsed.version ?? 1) < DATA_VERSION) {
        const builtins = createBuiltinActivities(new Date().toISOString())
        const builtinIds = new Set(builtins.map((b) => b.id))
        const customUserActivities = activities.filter(
          (a) => !a.isTemplate && !builtinIds.has(a.id)
        )
        activities = [...builtins, ...customUserActivities]
      }

      const migrated: PersistedData = {
        version: DATA_VERSION,
        account: { ...fallback.account, ...(parsed.account ?? {}) },
        settings: { ...fallback.settings, ...(parsed.settings ?? {}) },
        activities,
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, 30) : []
      }
      if ((parsed.version ?? 1) < DATA_VERSION) {
        this.persist(migrated)
      }
      return migrated
    } catch {
      return fallback
    }
  }

  private persist(nextData: PersistedData): void {
    const dir = dirname(this.filePath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    writeFileSync(this.filePath, JSON.stringify(nextData, null, 2), 'utf-8')
  }

  private save(): void {
    this.persist(this.data)
  }

  getDataPath(): string {
    return this.filePath
  }

  getAccount(): AccountProfile {
    return { ...this.data.account }
  }

  updateAccount(partial: Partial<AccountProfile>): AccountProfile {
    this.data.account = { ...this.data.account, ...partial }
    this.save()
    return this.getAccount()
  }

  getSettings(): AppSettings {
    return { ...this.data.settings }
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    this.data.settings = { ...this.data.settings, ...partial }
    this.save()
    return this.getSettings()
  }

  getActivities(): ActivityConfig[] {
    return this.data.activities.map((a) => ({
      ...a,
      steps: a.steps.map((s) => ({ ...s }))
    }))
  }

  upsertActivity(activity: ActivityConfig): ActivityConfig[] {
    const now = new Date().toISOString()
    const normalized: ActivityConfig = {
      ...activity,
      updatedAt: now,
      createdAt: activity.createdAt || now
    }
    const index = this.data.activities.findIndex((item) => item.id === normalized.id)
    if (index >= 0) {
      this.data.activities[index] = normalized
    } else {
      this.data.activities.unshift(normalized)
    }
    this.save()
    return this.getActivities()
  }

  deleteActivity(id: string): ActivityConfig[] {
    this.data.activities = this.data.activities.filter((item) => item.id !== id)
    this.save()
    return this.getActivities()
  }

  toggleActivity(id: string, enabled: boolean): ActivityConfig[] {
    const item = this.data.activities.find((a) => a.id === id)
    if (item) {
      item.enabled = enabled
      item.updatedAt = new Date().toISOString()
      this.save()
    }
    return this.getActivities()
  }

  importActivities(incoming: ActivityConfig[]): ActivityConfig[] {
    const now = new Date().toISOString()
    for (const item of incoming) {
      if (!item || !item.id || !item.name || !Array.isArray(item.steps)) continue
      const existingIdx = this.data.activities.findIndex((a) => a.id === item.id)
      const sanitized: ActivityConfig = {
        ...item,
        createdAt: item.createdAt || now,
        updatedAt: now
      }
      if (existingIdx >= 0) {
        this.data.activities[existingIdx] = sanitized
      } else {
        this.data.activities.unshift(sanitized)
      }
    }
    this.save()
    return this.getActivities()
  }

  getHistory(): RunSummary[] {
    return [...this.data.history]
  }

  appendHistory(summary: RunSummary): RunSummary[] {
    this.data.history = [summary, ...this.data.history].slice(0, 30)
    this.save()
    return this.getHistory()
  }
}
