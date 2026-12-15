import type { StepOutcome } from '@shared/types'

export interface ParsedApiResponse {
  outcome: StepOutcome
  retCode: string | null
  message: string
  rewards: string[]
  rawPreview: string
}

const AUTH_EXPIRED_CODES = new Set([
  '101',
  '102',
  '100001',
  '100002',
  '-100001',
  '400001',
  '401'
])

const RATE_LIMIT_CODES = new Set(['190001', '99999', '-9999', '429'])

const AUTH_PATTERNS = [/未登录/, /登录态/, /重新登录/, /登录失效/, /请先登录/, /invalid.*skey/i, /need.*login/i]
const ALREADY_CLAIMED_PATTERNS = [
  /已领取/,
  /已经领取/,
  /重复领取/,
  /领取过/,
  /已签到/,
  /已经签到/,
  /今日已/,
  /已达上限/,
  /达到上限/,
  /不能重复/,
  /已兑换/,
  /已参与/,
  /已用完/,
  /次数已用完/,
  /已耗尽/
]
const NOT_QUALIFIED_PATTERNS = [
  /未绑定/,
  /尚未绑定/,
  /先绑定/,
  /绑定大区/,
  /绑定角色/,
  /资格不足/,
  /无资格/,
  /没有资格/,
  /不满足/,
  /未满足/,
  /尚未.*登录游戏/,
  /未登录游戏/,
  /次数不足/,
  /积分不足/,
  /未达到/,
  /活动已结束/,
  /活动结束/,
  /领取已结束/,
  /已结束/,
  /不在活动时间/,
  /已过期/,
  /尚未开始/,
  /尚未加入/,
  /未加入/,
  /请先加入/,
  /请先于/,
  /请先领取/,
  /请先完成/,
  /尚未完成/,
  /尚未达成/,
  /未达成/,
  /未完成/
]
const RATE_LIMIT_PATTERNS = [/系统繁忙/, /请求频繁/, /操作频繁/, /操作太快/, /稍后再试/, /活动太火爆/, /拥挤/]

/**
 * Try to parse plain JSON or JSONP (e.g., `callback({...});` or `var x = {...};`).
 */
export function parseLooseJson(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null

  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Fall through to JSONP extraction
  }

  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1)
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }

  return null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function readString(obj: Record<string, unknown> | null, keys: string[]): string | null {
  if (!obj) return null
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim()
    }
    if (typeof value === 'number' && !Number.isNaN(value)) {
      return String(value)
    }
  }
  return null
}

function collectRewards(obj: Record<string, unknown>): string[] {
  const rewards = new Set<string>()
  const visited = new Set<unknown>()

  function walk(node: unknown, depth: number): void {
    if (!node || typeof node !== 'object' || depth > 5 || visited.has(node)) return
    visited.add(node)

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1)
      }
      return
    }

    const record = node as Record<string, unknown>
    const directRewardKeys = [
      'sPackageName',
      'packageName',
      'sPrizeName',
      'prizeName',
      'sRewardName',
      'rewardName',
      'giftName',
      'itemName',
      'sGoodsName',
      'sItemName'
    ]
    for (const key of directRewardKeys) {
      const val = record[key]
      if (typeof val === 'string' && val.trim().length > 0) {
        rewards.add(val.trim())
      }
    }

    for (const value of Object.values(record)) {
      if (value && typeof value === 'object') {
        walk(value, depth + 1)
      }
    }
  }

  walk(obj, 0)
  return Array.from(rewards)
}

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text))
}

export function parseTencentApiResponse(
  rawText: string,
  httpStatus: number
): ParsedApiResponse {
  const rawPreview = rawText.replace(/\s+/g, ' ').trim().slice(0, 320)

  if (httpStatus === 401 || httpStatus === 403) {
    return {
      outcome: 'auth_expired',
      retCode: String(httpStatus),
      message: `HTTP ${httpStatus}：登录态可能已过期或无权限`,
      rewards: [],
      rawPreview
    }
  }

  if (httpStatus === 429) {
    return {
      outcome: 'rate_limited',
      retCode: '429',
      message: 'HTTP 429：请求过于频繁，需要降速重试',
      rewards: [],
      rawPreview
    }
  }

  if (httpStatus >= 500) {
    return {
      outcome: 'rate_limited',
      retCode: String(httpStatus),
      message: `HTTP ${httpStatus}：服务端繁忙`,
      rewards: [],
      rawPreview
    }
  }

  const data = parseLooseJson(rawText)
  if (!data) {
    return {
      outcome: 'error',
      retCode: String(httpStatus),
      message: rawPreview ? `非 JSON 响应：${rawPreview.slice(0, 120)}` : '空响应',
      rewards: [],
      rawPreview
    }
  }

  // Handle Ceiba gateway response where `data` is a JSON-encoded string: { ret: 0, data: '{"ret":0,"msg":"..."}' }
  let effectiveData = data
  if (typeof data.data === 'string' && data.data.trim().startsWith('{')) {
    const inner = parseLooseJson(data.data)
    if (inner) {
      effectiveData = inner
    }
  }

  const flowRet = asRecord(effectiveData.flowRet)
  const modRet = asRecord(effectiveData.modRet)
  const jData = asRecord(effectiveData.jData)

  // Priority: modRet > jData > flowRet > top-level
  const topRet = readString(effectiveData, ['ret', 'iRet', 'code', 'errcode', 'status'])
  const flowCode = readString(flowRet, ['iRet', 'ret', 'code'])
  const modCode = readString(modRet, ['iRet', 'ret', 'code'])
  const ideCode = readString(jData, ['iRet', 'ret', 'code'])

  let effectiveCode = topRet
  if (flowCode !== null && flowCode !== '0') {
    effectiveCode = flowCode
  } else if (modCode !== null) {
    effectiveCode = modCode
  } else if (ideCode !== null) {
    effectiveCode = ideCode
  } else if (flowCode !== null) {
    effectiveCode = flowCode
  }

  const message =
    readString(modRet, ['sMsg', 'msg', 'message']) ||
    readString(jData, ['sMsg', 'msg', 'message']) ||
    readString(flowRet, ['sMsg', 'msg', 'message']) ||
    readString(effectiveData, ['sMsg', 'msg', 'message', 'errmsg']) ||
    (effectiveCode === '0' ? '请求成功' : '接口返回异常')

  const rewards = collectRewards(effectiveData)
  if (rewards.length === 0) {
    const giftMatch = message.match(/恭喜您获得了(?:礼包|奖励|道具)?[：:]\s*([^,，!！\r\n]+)/)
    if (giftMatch?.[1]?.trim()) {
      rewards.push(giftMatch[1].trim())
    }
  }

  const rawTopMsg = readString(effectiveData, ['msg', 'sMsg', 'message']) || ''
  if (/no\s*g_tk/i.test(rawTopMsg) || /"msg"\s*:\s*"no\s*g_tk"/i.test(rawText)) {
    return {
      outcome: 'auth_expired',
      retCode: effectiveCode || '-3',
      message: '老版道聚城需传统 QQ 登录态 (skey/g_tk)，请在账号页点击「同步道聚城域」',
      rewards: [],
      rawPreview
    }
  }

  // Check explicit auth expiry (exclude role-check errors and in-game "今日尚未登录游戏" task checks)
  const isRoleCheckError = /角色校验错误/.test(message)
  const isGameClientLoginTask = /登录游戏/.test(message)
  if (
    !isRoleCheckError &&
    !isGameClientLoginTask &&
    ((effectiveCode && AUTH_EXPIRED_CODES.has(effectiveCode)) || matchesAny(message, AUTH_PATTERNS))
  ) {
    return {
      outcome: 'auth_expired',
      retCode: effectiveCode,
      message,
      rewards: [],
      rawPreview
    }
  }

  // Check rate limit / busy
  if ((effectiveCode && RATE_LIMIT_CODES.has(effectiveCode)) || matchesAny(message, RATE_LIMIT_PATTERNS)) {
    return {
      outcome: 'rate_limited',
      retCode: effectiveCode,
      message,
      rewards: [],
      rawPreview
    }
  }

  // Check already claimed
  if (matchesAny(message, ALREADY_CLAIMED_PATTERNS)) {
    return {
      outcome: 'already_claimed',
      retCode: effectiveCode,
      message,
      rewards: [],
      rawPreview
    }
  }

  // Check not qualified / bind required
  if (matchesAny(message, NOT_QUALIFIED_PATTERNS)) {
    return {
      outcome: 'not_qualified',
      retCode: effectiveCode,
      message,
      rewards: [],
      rawPreview
    }
  }

  // Standard success: ret == 0 and no failing sub-ret
  const isSuccessCode = effectiveCode === '0' || effectiveCode === '200'
  if (isSuccessCode) {
    const rewardSuffix = rewards.length > 0 ? `（获得：${rewards.join('、')}）` : ''
    return {
      outcome: 'success',
      retCode: effectiveCode,
      message: `${message}${rewardSuffix}`,
      rewards,
      rawPreview
    }
  }

  return {
    outcome: 'error',
    retCode: effectiveCode,
    message,
    rewards: [],
    rawPreview
  }
}
