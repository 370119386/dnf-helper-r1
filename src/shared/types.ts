export type StepKind = 'ams' | 'ide' | 'ide_bind' | 'ceiba' | 'chronicle' | 'http'

export interface DnfHelperCredentials {
  userId: string
  token: string
  uniqueRoleId: string
  cGameId?: string
  uin?: string
  openid?: string
  accessToken?: string
}

export interface AccountProfile {
  id: string
  label: string
  partition: string
  uin: string | null
  nickname: string | null
  avatarUrl: string | null
  areaId: string
  areaName: string
  roleId: string
  roleName: string
  lastLoginAt: string | null
  helperAuth?: DnfHelperCredentials
}

export interface AuthDomainStatus {
  domain: string
  hasUin: boolean
  hasSkey: boolean
  hasPSkey: boolean
  gtk: number | null
}

export interface AuthSnapshot {
  loggedIn: boolean
  account: AccountProfile
  cookieCount: number
  domains: AuthDomainStatus[]
  checkedAt: string
  message: string
}

export interface AmsStepConfig {
  endpoint?: string
  sServiceType: string
  iActivityId: string
  iFlowId: string
  referer?: string
  queryParams?: Record<string, string>
  extraParams?: Record<string, string>
}

export interface IdeStepConfig {
  endpoint?: string
  iChartId: string
  iSubChartId?: string
  sIdeToken: string
  referer?: string
  easUrl?: string
  queryParams?: Record<string, string>
  extraParams?: Record<string, string>
}

export interface HttpStepConfig {
  url: string
  method: 'GET' | 'POST'
  headers?: Record<string, string>
  bodyType?: 'none' | 'form' | 'json' | 'raw'
  body?: Record<string, string> | string
  referer?: string
}

export interface IdeBindStepConfig {
  endpoint?: string
  queryChartId: string
  queryToken: string
  commitChartId: string
  commitToken: string
  referer?: string
}

export interface CeibaStepConfig {
  endpoint?: string
  bizId: string
  actId: string
  flowId: string
  referer?: string
  extraData?: Record<string, unknown>
}

export interface ChronicleStepConfig {
  reportBehaviors?: boolean
  claimTasks?: boolean
  claimSign?: boolean
  claimLevelRewards?: boolean
}

export interface ActivityStep {
  id: string
  name: string
  enabled: boolean
  kind: StepKind
  delayMs?: number
  maxRetries?: number
  ams?: AmsStepConfig
  ide?: IdeStepConfig
  ideBind?: IdeBindStepConfig
  ceiba?: CeibaStepConfig
  chronicle?: ChronicleStepConfig
  http?: HttpStepConfig
}

export interface ActivityConfig {
  id: string
  name: string
  description: string
  category: string
  url: string
  enabled: boolean
  isTemplate?: boolean
  createdAt: string
  updatedAt: string
  steps: ActivityStep[]
}

export type StepOutcome =
  | 'success'
  | 'already_claimed'
  | 'not_qualified'
  | 'auth_expired'
  | 'rate_limited'
  | 'error'
  | 'skipped'

export interface StepExecutionResult {
  stepId: string
  stepName: string
  activityId: string
  activityName: string
  outcome: StepOutcome
  retCode: string | null
  message: string
  rewards: string[]
  rawPreview: string
  durationMs: number
  timestamp: string
}

export interface RunSummary {
  runId: string
  startedAt: string
  finishedAt: string
  accountUin: string | null
  totalSteps: number
  successCount: number
  alreadyClaimedCount: number
  notQualifiedCount: number
  errorCount: number
  authExpired: boolean
  rewards: string[]
  results: StepExecutionResult[]
}

export interface RunLogEvent {
  runId: string
  level: 'info' | 'success' | 'warn' | 'error'
  timestamp: string
  activityName?: string
  stepName?: string
  message: string
  result?: StepExecutionResult
}

export interface CapturedRequest {
  id: string
  timestamp: string
  kind: StepKind
  method: string
  url: string
  referer: string
  suggestedName: string
  summary: string
  statusCode: number | null
  responsePreview: string
  stepDraft: ActivityStep
}

export interface SnifferStatus {
  isOpen: boolean
  currentUrl: string
  capturedCount: number
}

export interface AppSettings {
  minDelayMs: number
  maxDelayMs: number
  defaultMaxRetries: number
  stopOnAuthExpired: boolean
}

export interface PersistedData {
  version: number
  account: AccountProfile
  settings: AppSettings
  activities: ActivityConfig[]
  history: RunSummary[]
}

export interface DnfPresetPortal {
  name: string
  description: string
  url: string
  category: string
}

export interface DnfServerItem {
  id: string
  name: string
  status: string
}

export interface DnfRegionGroup {
  id: string
  name: string
  servers: DnfServerItem[]
}

export interface DnfRoleInfo {
  roleId: string
  roleName: string
  roleJob: string
  roleLevel: string
}

export interface DnfRolesQueryResult {
  ok: boolean
  areaId: string
  roles: DnfRoleInfo[]
  message: string
  retCode?: number | string
  rawPreview?: string
  checkparam?: string
  md5str?: string
}

export interface DnfDiscoveredAreaRoles {
  regionId: string
  regionName: string
  areaId: string
  areaName: string
  roles: DnfRoleInfo[]
}

export interface DnfRoleScanResult {
  ok: boolean
  scannedCount: number
  found: DnfDiscoveredAreaRoles[]
  message: string
}

export const DNF_QQ_CONNECT_APPID = '101491592'
export const DNF_AMS_TARGET_QQ_APPID = '1107991855'

export const DNF_PRESET_PORTALS: DnfPresetPortal[] = [
  {
    name: 'DNF 福利嘉年华 (12.23止)',
    description: 'WeGame 嘉年华：见面礼、每日分享、游园会任务硬币与抽奖',
    url: 'https://dnf.qq.com/cp/a20261102wegame/index.html',
    category: '官网活动'
  },
  {
    name: '嘉年华官网活动 (12.25止)',
    description: '2026 嘉年华官网签到、每日活跃好礼与累抽奖励',
    url: 'https://dnf.qq.com/cp/celebration/index.html',
    category: '官网活动'
  },
  {
    name: '井盖杯挑战赛 (12.27止)',
    description: '井盖杯每日/每周任务经验与等级奖励',
    url: 'https://dnf.qq.com/cp/a20261126covers/index.html',
    category: '官网活动'
  },
  {
    name: '心悦嘉年华 (12.23止)',
    description: '心悦每日通关太初之路获幸运币抽奖',
    url: 'https://act.xinyue.qq.com/tgclub/act/a6f3873f0b9f4413281172a59c288c8ec/index.html?closeTgclubTopBar=1',
    category: '心悦'
  },
  {
    name: '心悦赏光杯 (12.25止)',
    description: '心悦每日签到与任务抽奖',
    url: 'https://act.xinyue.qq.com/tgclub/act/a7877647d51d64ca89201267262319f7c/index.html?closeTgclubTopBar=1',
    category: '心悦'
  },
  {
    name: '心悦特权专区 (长期)',
    description: '心悦每日/每周/月礼包与成就点',
    url: 'https://act.xinyue.qq.com/act/a20231103dnf/index.html',
    category: '心悦'
  },
  {
    name: '神迹冒险家见面礼 (12.29止)',
    description: 'QQ 频道/机器人专属任务与抽奖',
    url: 'https://act.gbot.qq.com/gbot/act/a28ce67a73a8847e6ac715be7ae1b1a74/index.html',
    category: '联动活动'
  },
  {
    name: '卡赞联动奖励 (12.31止)',
    description: '预约卡赞领取 DNF 联动称号宠物与疲劳药',
    url: 'https://kazan.qq.com/act/a20251210milestone/',
    category: '联动活动'
  },
  {
    name: 'DNF × START (长期)',
    description: 'START 云游戏每日占卜抽奖',
    url: 'https://my.start.qq.com/act/my_activity_v2/?group_id=7&act_id=320&ts=2026072310#/index',
    category: '联动活动'
  },
  {
    name: '道聚城聚豆 (长期)',
    description: '道聚城每日签到领聚豆',
    url: 'https://daoju.qq.com/mall/judou.shtml?sBizCode=dnf',
    category: '道聚城'
  },
  {
    name: 'DNF 助手专栏订阅 (长期)',
    description: '订阅全部 6 个专栏领取黑钻深渊票',
    url: 'https://dzhu.qq.com/fe/dnf/column-subscribtion/dz_share/dz_5gjp1z9o5igv/?share=1&subGameId=10014&fromSource=3&gameId=1006',
    category: 'DNF助手'
  }
]
