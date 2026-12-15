import { computeGtk, interpolateTemplate, pickGtkSecret } from '@shared/gtk'
import {
  DNF_QQ_CONNECT_APPID,
  type AccountProfile,
  type ActivityConfig,
  type ActivityStep,
  type DnfRolesQueryResult,
  type StepExecutionResult
} from '@shared/types'
import { runChronicleAutomation } from '../dnf/chronicleEngine'
import { parseLooseJson, parseTencentApiResponse } from './parser'

export interface HttpResponseLike {
  status: number
  text(): Promise<string>
}

export type FetcherFn = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body?: string
  }
) => Promise<HttpResponseLike>

export interface CookieResolver {
  getCookiesForUrl(url: string): Promise<Record<string, string>>
}

export type RoleQueryProvider = (areaId: string) => Promise<DnfRolesQueryResult>

export interface ExecuteStepContext {
  account: AccountProfile
  activity: ActivityConfig
  step: ActivityStep
  fetcher: FetcherFn
  cookieResolver: CookieResolver
  roleProvider?: RoleQueryProvider
  onSubLog?: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void
  sleep?: (ms: number) => Promise<void>
}

export interface BuiltRequest {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

const DEFAULT_AMS_ENDPOINT = 'https://comm.ams.game.qq.com/ams/ame/amesvr'
const DEFAULT_IDE_ENDPOINT = 'https://comm.ams.game.qq.com/ide/'
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'

function buildTemplateVars(
  account: AccountProfile,
  cookies: Record<string, string>,
  gtk: number | null
): Record<string, string> {
  return {
    uin: account.uin ?? '',
    area: account.areaId ?? '',
    areaId: account.areaId ?? '',
    roleId: account.roleId ?? '',
    roleName: account.roleName ?? '',
    skey: cookies.skey ?? '',
    p_skey: cookies.p_skey ?? '',
    g_tk: gtk !== null ? String(gtk) : '',
    timestamp: String(Date.now())
  }
}

function extractOrigin(urlStr: string): string {
  try {
    return new URL(urlStr).origin
  } catch {
    return 'https://dnf.qq.com'
  }
}

export async function buildStepRequest(
  account: AccountProfile,
  activity: ActivityConfig,
  step: ActivityStep,
  cookieResolver: CookieResolver
): Promise<BuiltRequest> {
  if (step.kind === 'ams' && step.ams) {
    const cfg = step.ams
    const baseUrl = cfg.endpoint?.trim() || DEFAULT_AMS_ENDPOINT
    const referer = cfg.referer?.trim() || activity.url || 'https://dnf.qq.com/'
    const cookies = await cookieResolver.getCookiesForUrl(baseUrl)
    const gtkSecret = pickGtkSecret(cookies)
    const gtk = gtkSecret ? computeGtk(gtkSecret) : null
    const vars = buildTemplateVars(account, cookies, gtk)

    const query = new URLSearchParams()
    query.set('ameVersion', '0.3')
    query.set('sServiceType', interpolateTemplate(cfg.sServiceType || 'dnf', vars))
    query.set('iActivityId', interpolateTemplate(cfg.iActivityId, vars))
    query.set('sServiceDepartment', 'group_k')
    query.set('sSDID', '')
    query.set('isXhrPost', 'true')
    if (cfg.queryParams) {
      for (const [k, v] of Object.entries(cfg.queryParams)) {
        query.set(k, interpolateTemplate(v, vars))
      }
    }

    const form = new URLSearchParams()
    form.set('iActivityId', interpolateTemplate(cfg.iActivityId, vars))
    form.set('iFlowId', interpolateTemplate(cfg.iFlowId, vars))
    form.set('sServiceType', interpolateTemplate(cfg.sServiceType || 'dnf', vars))
    form.set('xhr', '1')
    form.set('xhrPostKey', `xhr_${Date.now()}`)
    form.set('isXhrPost', 'true')
    if (gtk !== null) {
      form.set('g_tk', String(gtk))
    }
    if (account.areaId) {
      form.set('sArea', account.areaId)
    }
    if (cfg.extraParams) {
      for (const [k, v] of Object.entries(cfg.extraParams)) {
        form.set(k, interpolateTemplate(v, vars))
      }
    }

    return {
      url: `${baseUrl}?${query.toString()}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: referer,
        Origin: extractOrigin(referer),
        'User-Agent': DEFAULT_UA
      },
      body: form.toString()
    }
  }

  if (step.kind === 'ide' && step.ide) {
    const cfg = step.ide
    const baseUrl = cfg.endpoint?.trim() || DEFAULT_IDE_ENDPOINT
    const referer = cfg.referer?.trim() || activity.url || 'https://dnf.qq.com/'
    const cookies = await cookieResolver.getCookiesForUrl(baseUrl)
    const gtkSecret = pickGtkSecret(cookies)
    const gtk = gtkSecret ? computeGtk(gtkSecret) : null
    const vars = buildTemplateVars(account, cookies, gtk)

    const urlObj = new URL(baseUrl)
    if (cfg.queryParams) {
      for (const [k, v] of Object.entries(cfg.queryParams)) {
        urlObj.searchParams.set(k, interpolateTemplate(v, vars))
      }
    }

    const form = new URLSearchParams()
    form.set('iChartId', interpolateTemplate(cfg.iChartId, vars))
    form.set('iSubChartId', interpolateTemplate(cfg.iSubChartId || cfg.iChartId, vars))
    form.set('sIdeToken', interpolateTemplate(cfg.sIdeToken, vars))
    form.set('e_code', '0')
    form.set('g_code', '0')
    form.set('eas_url', encodeURIComponent(cfg.easUrl || referer))
    form.set('eas_refer', encodeURIComponent(referer))
    if (cookies.openid && cookies.access_token) {
      form.set('needGopenid', '1')
      form.set('isPreengage', '1')
    }
    if (gtk !== null) {
      form.set('g_tk', String(gtk))
    }
    if (cfg.extraParams) {
      for (const [k, v] of Object.entries(cfg.extraParams)) {
        form.set(k, interpolateTemplate(v, vars))
      }
    }

    return {
      url: urlObj.toString(),
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: referer,
        Origin: extractOrigin(referer),
        'User-Agent': DEFAULT_UA
      },
      body: form.toString()
    }
  }

  if (step.kind === 'ceiba' && step.ceiba) {
    const cfg = step.ceiba
    const baseEndpoint = cfg.endpoint?.trim() || 'https://agw.xinyue.qq.com/amp2.WPESrv/WPEIndex'
    const referer = cfg.referer?.trim() || activity.url || 'https://act.xinyue.qq.com/'
    const cookies = await cookieResolver.getCookiesForUrl(baseEndpoint)

    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=UTF-8',
      'T-MODE': 'true',
      Referer: referer,
      Origin: extractOrigin(referer),
      'User-Agent': DEFAULT_UA
    }

    if (cookies.openid && cookies.access_token) {
      headers['T-OPENID'] = cookies.openid
      headers['T-APPID'] = cookies.appid || DNF_QQ_CONNECT_APPID
      headers['T-ACCESS-TOKEN'] = cookies.access_token
      headers['T-ACCOUNT-TYPE'] = cookies.acctype || 'qc'
    } else if (cookies.uin && cookies.skey) {
      headers['T-OPENID'] = cookies.uin.replace(/^[0o]+/i, '')
      headers['T-APPID'] = ''
      headers['T-ACCESS-TOKEN'] = cookies.skey
      headers['T-ACCOUNT-TYPE'] = 'qq'
    }

    const innerData: Record<string, unknown> = {
      ceiba_plat_id: 'android',
      ...(cfg.extraData ?? {})
    }

    const payload = {
      biz_id: cfg.bizId || 'tgclub',
      act_id: cfg.actId,
      flow_id: cfg.flowId,
      data: JSON.stringify(innerData)
    }

    const urlObj = new URL(baseEndpoint)
    urlObj.searchParams.set('flowId', cfg.flowId)
    urlObj.searchParams.set('actId', cfg.actId)

    return {
      url: urlObj.toString(),
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    }
  }

  if (step.kind === 'http' && step.http) {
    const cfg = step.http
    const cookies = await cookieResolver.getCookiesForUrl(cfg.url)
    const gtkSecret = pickGtkSecret(cookies)
    const gtk = gtkSecret ? computeGtk(gtkSecret) : null
    const vars = buildTemplateVars(account, cookies, gtk)

    const targetUrl = interpolateTemplate(cfg.url, vars)
    const referer = interpolateTemplate(cfg.referer || activity.url || 'https://dnf.qq.com/', vars)
    const headers: Record<string, string> = {
      Referer: referer,
      Origin: extractOrigin(referer),
      'User-Agent': DEFAULT_UA
    }

    if (cfg.headers) {
      for (const [k, v] of Object.entries(cfg.headers)) {
        headers[k] = interpolateTemplate(v, vars)
      }
    }

    let body: string | undefined
    if (cfg.method === 'POST') {
      const bodyType = cfg.bodyType ?? 'form'
      if (bodyType === 'form' && cfg.body && typeof cfg.body === 'object') {
        const form = new URLSearchParams()
        for (const [k, v] of Object.entries(cfg.body)) {
          form.set(k, interpolateTemplate(v, vars))
        }
        body = form.toString()
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
        }
      } else if (bodyType === 'json' && cfg.body) {
        if (typeof cfg.body === 'string') {
          body = interpolateTemplate(cfg.body, vars)
        } else {
          const interpolated: Record<string, string> = {}
          for (const [k, v] of Object.entries(cfg.body)) {
            interpolated[k] = interpolateTemplate(v, vars)
          }
          body = JSON.stringify(interpolated)
        }
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/json; charset=UTF-8'
        }
      } else if (bodyType === 'raw' && typeof cfg.body === 'string') {
        body = interpolateTemplate(cfg.body, vars)
      }
    }

    return {
      url: targetUrl,
      method: cfg.method,
      headers,
      body
    }
  }

  throw new Error(`步骤 "${step.name}" 缺少对应类型 (${step.kind}) 的配置`)
}

async function executeIdeAutoBind(ctx: ExecuteStepContext): Promise<StepExecutionResult> {
  const startedAt = Date.now()
  const timestamp = new Date().toISOString()
  const cfg = ctx.step.ideBind
  if (!cfg) {
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'error',
      retCode: null,
      message: '缺少 ideBind 配置',
      rewards: [],
      rawPreview: '',
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  const endpoint = cfg.endpoint?.trim() || 'https://x6m5.ams.game.qq.com/ide/'
  const referer = cfg.referer?.trim() || ctx.activity.url || 'https://dnf.qq.com/'

  // 1. Check current bind status via query flow
  const queryStep: ActivityStep = {
    id: `${ctx.step.id}-query`,
    name: '查询绑定大区',
    enabled: true,
    kind: 'ide',
    ide: {
      endpoint,
      iChartId: cfg.queryChartId,
      iSubChartId: cfg.queryChartId,
      sIdeToken: cfg.queryToken,
      referer,
      extraParams: { query: 'true' }
    }
  }

  const queryBuilt = await buildStepRequest(ctx.account, ctx.activity, queryStep, ctx.cookieResolver)
  const queryResp = await ctx.fetcher(queryBuilt.url, {
    method: queryBuilt.method,
    headers: queryBuilt.headers,
    body: queryBuilt.body
  })
  const queryText = await queryResp.text()
  const queryParsed = parseTencentApiResponse(queryText, queryResp.status)

  if (queryParsed.outcome === 'auth_expired') {
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'auth_expired',
      retCode: queryParsed.retCode,
      message: queryParsed.message,
      rewards: [],
      rawPreview: queryParsed.rawPreview,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  const queryJson = parseLooseJson(queryText)
  const jData = (queryJson?.jData as Record<string, unknown> | undefined) ?? undefined
  const bindData = (jData?.bindarea as Record<string, unknown> | undefined) ?? (jData?.data as Record<string, unknown> | undefined) ?? jData
  const existingArea = String(
    bindData?.Farea || bindData?.FPartition || bindData?.area || bindData?.partition || bindData?.sArea || ''
  )
  const existingRole = String(
    bindData?.FroleName || bindData?.roleName || bindData?.sRoleName || ''
  )

  if (existingArea && existingArea !== '0') {
    let decodedRole = existingRole
    try {
      decodedRole = decodeURIComponent(existingRole)
    } catch {
      // Keep raw
    }
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'already_claimed',
      retCode: '0',
      message: `该活动已绑定大区 (area=${existingArea}${decodedRole ? `, ${decodedRole}` : ''})，无需重复绑定`,
      rewards: [],
      rawPreview: queryParsed.rawPreview,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  // 2. Not bound yet: auto-bind using account's default saved area & role
  if (!ctx.account.areaId || !ctx.account.roleId) {
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'not_qualified',
      retCode: 'NO_DEFAULT_ROLE',
      message: '活动未绑定角色，且尚未在「QQ 账号」页保存默认大区和角色',
      rewards: [],
      rawPreview: queryParsed.rawPreview,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  if (!ctx.roleProvider) {
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'error',
      retCode: null,
      message: '缺少角色签名服务，无法自动提交绑定',
      rewards: [],
      rawPreview: '',
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  const roleInfo = await ctx.roleProvider(ctx.account.areaId)
  if (!roleInfo.ok || !roleInfo.checkparam || !roleInfo.md5str) {
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'not_qualified',
      retCode: String(roleInfo.retCode ?? 'ACI_FAIL'),
      message: `自动绑角前拉取角色签名失败：${roleInfo.message}`,
      rewards: [],
      rawPreview: roleInfo.rawPreview || '',
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  const matchedRole =
    roleInfo.roles.find((r) => r.roleId === ctx.account.roleId) ?? roleInfo.roles[0]
  const roleId = matchedRole?.roleId || ctx.account.roleId
  const roleName = matchedRole?.roleName || ctx.account.roleName || roleId
  const areaName = ctx.account.areaName || ctx.account.areaId

  const commitStep: ActivityStep = {
    id: `${ctx.step.id}-commit`,
    name: '提交绑定默认角色',
    enabled: true,
    kind: 'ide',
    ide: {
      endpoint,
      iChartId: cfg.commitChartId,
      iSubChartId: cfg.commitChartId,
      sIdeToken: cfg.commitToken,
      referer,
      extraParams: {
        query: 'false',
        sArea: ctx.account.areaId,
        sPartition: ctx.account.areaId,
        sAreaName: encodeURI(areaName),
        sRoleId: roleId,
        sRoleName: encodeURI(roleName),
        sMd5str: roleInfo.md5str,
        sCheckparam: roleInfo.checkparam,
        ams_md5str: roleInfo.md5str,
        ams_checkparam: roleInfo.checkparam
      }
    }
  }

  const commitBuilt = await buildStepRequest(
    ctx.account,
    ctx.activity,
    commitStep,
    ctx.cookieResolver
  )
  const commitResp = await ctx.fetcher(commitBuilt.url, {
    method: commitBuilt.method,
    headers: commitBuilt.headers,
    body: commitBuilt.body
  })
  const commitText = await commitResp.text()
  const commitParsed = parseTencentApiResponse(commitText, commitResp.status)

  return {
    stepId: ctx.step.id,
    stepName: ctx.step.name,
    activityId: ctx.activity.id,
    activityName: ctx.activity.name,
    outcome: commitParsed.outcome,
    retCode: commitParsed.retCode,
    message:
      commitParsed.outcome === 'success'
        ? `已自动绑定默认角色：${areaName} · ${roleName}`
        : `自动绑定角色结果：${commitParsed.message}`,
    rewards: [],
    rawPreview: commitParsed.rawPreview,
    durationMs: Date.now() - startedAt,
    timestamp
  }
}

export async function executeActivityStep(ctx: ExecuteStepContext): Promise<StepExecutionResult> {
  const startedAt = Date.now()
  const timestamp = new Date().toISOString()

  try {
    if (ctx.step.kind === 'ide_bind') {
      return await executeIdeAutoBind(ctx)
    }

    if (ctx.step.kind === 'chronicle') {
      const dnfCookies = await ctx.cookieResolver.getCookiesForUrl('https://dnf.qq.com/')
      const dzhuCookies = await ctx.cookieResolver.getCookiesForUrl('https://dzhu.qq.com/')
      return await runChronicleAutomation({
        account: ctx.account,
        activityId: ctx.activity.id,
        activityName: ctx.activity.name,
        stepId: ctx.step.id,
        stepName: ctx.step.name,
        config: ctx.step.chronicle ?? {},
        fetcher: ctx.fetcher,
        sessionOpenid: dzhuCookies.appOpenid || dzhuCookies.openid || dnfCookies.openid || '',
        sessionAccessToken:
          dzhuCookies.accessToken || dzhuCookies.access_token || dnfCookies.access_token || '',
        onSubLog: ctx.onSubLog,
        sleep: ctx.sleep
      })
    }

    const built = await buildStepRequest(ctx.account, ctx.activity, ctx.step, ctx.cookieResolver)
    const response = await ctx.fetcher(built.url, {
      method: built.method,
      headers: built.headers,
      body: built.body
    })
    const rawText = await response.text()
    const parsed = parseTencentApiResponse(rawText, response.status)

    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: parsed.outcome,
      retCode: parsed.retCode,
      message: parsed.message,
      rewards: parsed.rewards,
      rawPreview: parsed.rawPreview,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : String(err)
    return {
      stepId: ctx.step.id,
      stepName: ctx.step.name,
      activityId: ctx.activity.id,
      activityName: ctx.activity.name,
      outcome: 'error',
      retCode: null,
      message: `请求异常：${errMessage}`,
      rewards: [],
      rawPreview: errMessage,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }
}
