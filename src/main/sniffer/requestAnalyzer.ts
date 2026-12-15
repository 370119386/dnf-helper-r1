import { randomUUID } from 'crypto'
import type { ActivityStep, CapturedRequest } from '@shared/types'

const IGNORED_AMS_FORM_KEYS = new Set([
  'iActivityId',
  'iFlowId',
  'sServiceType',
  'g_tk',
  'xhr',
  'xhrPostKey',
  'isXhrPost'
])

const IGNORED_IDE_FORM_KEYS = new Set([
  'iChartId',
  'iSubChartId',
  'sIdeToken',
  'g_tk',
  'e_code',
  'g_code',
  'eas_url',
  'eas_refer'
])

const TRACKED_GENERIC_HOSTS = [
  'apps.game.qq.com',
  'act.daoju.qq.com',
  'act.game.qq.com',
  'xinyue.qq.com'
]

function parseUrlParams(raw?: string): Record<string, string> {
  const result: Record<string, string> = {}
  if (!raw) return result
  try {
    const params = new URLSearchParams(raw)
    params.forEach((value, key) => {
      result[key] = value
    })
  } catch {
    // Ignore malformed query/form strings
  }
  return result
}

export function analyzeNetworkRequest(params: {
  url: string
  method: string
  headers: Record<string, string>
  postData?: string
  resourceType?: string
}): CapturedRequest | null {
  let urlObj: URL
  try {
    urlObj = new URL(params.url)
  } catch {
    return null
  }

  const host = urlObj.hostname.toLowerCase()
  const pathname = urlObj.pathname.toLowerCase()
  const referer =
    params.headers.Referer || params.headers.referer || `${urlObj.origin}/`
  const queryMap = parseUrlParams(urlObj.search.replace(/^\?/, ''))
  const formMap = parseUrlParams(params.postData)

  // 1. Classic Tencent AMS (amesvr)
  if (pathname.includes('/ams/ame/amesvr')) {
    const iActivityId = formMap.iActivityId || queryMap.iActivityId || ''
    const iFlowId = formMap.iFlowId || queryMap.iFlowId || ''
    const sServiceType = formMap.sServiceType || queryMap.sServiceType || 'dnf'
    if (!iActivityId || !iFlowId) return null

    const extraParams: Record<string, string> = {}
    for (const [k, v] of Object.entries(formMap)) {
      if (!IGNORED_AMS_FORM_KEYS.has(k) && v !== '') {
        extraParams[k] = v
      }
    }

    const stepId = randomUUID()
    const suggestedName = `AMS 领奖 (活动 ${iActivityId} / Flow ${iFlowId})`
    const stepDraft: ActivityStep = {
      id: stepId,
      name: suggestedName,
      enabled: true,
      kind: 'ams',
      ams: {
        endpoint: `${urlObj.origin}${urlObj.pathname}`,
        sServiceType,
        iActivityId,
        iFlowId,
        referer,
        ...(Object.keys(extraParams).length > 0 ? { extraParams } : {})
      }
    }

    return {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      kind: 'ams',
      method: params.method.toUpperCase(),
      url: params.url,
      referer,
      suggestedName,
      summary: `AMS | sServiceType=${sServiceType} | iActivityId=${iActivityId} | iFlowId=${iFlowId}`,
      statusCode: null,
      responsePreview: '',
      stepDraft
    }
  }

  // 2. Tencent Xingtu IDE (/ide/)
  if (host.includes('ams.game.qq.com') && pathname.startsWith('/ide')) {
    const iChartId = formMap.iChartId || queryMap.iChartId || ''
    const iSubChartId = formMap.iSubChartId || queryMap.iSubChartId || iChartId
    const sIdeToken = formMap.sIdeToken || queryMap.sIdeToken || ''
    if (!iChartId || !sIdeToken) return null

    const extraParams: Record<string, string> = {}
    for (const [k, v] of Object.entries(formMap)) {
      if (!IGNORED_IDE_FORM_KEYS.has(k) && v !== '') {
        extraParams[k] = v
      }
    }

    const stepId = randomUUID()
    const suggestedName = `星图 IDE 流程 (Chart ${iChartId})`
    const stepDraft: ActivityStep = {
      id: stepId,
      name: suggestedName,
      enabled: true,
      kind: 'ide',
      ide: {
        endpoint: `${urlObj.origin}${urlObj.pathname}`,
        iChartId,
        iSubChartId,
        sIdeToken,
        referer,
        ...(Object.keys(extraParams).length > 0 ? { extraParams } : {})
      }
    }

    return {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      kind: 'ide',
      method: params.method.toUpperCase(),
      url: params.url,
      referer,
      suggestedName,
      summary: `IDE | iChartId=${iChartId} | sIdeToken=${sIdeToken.slice(0, 10)}...`,
      statusCode: null,
      responsePreview: '',
      stepDraft
    }
  }

  // 2.5 Tencent Xinyue / Gbot Ceiba Gateway (agw.xinyue.qq.com/amp2.WPESrv/WPEIndex)
  if (host.includes('xinyue.qq.com') && pathname.includes('wpeindex')) {
    let bizId = 'tgclub'
    let actId = queryMap.actId || ''
    let flowId = queryMap.flowId || ''
    if (params.postData) {
      try {
        const bodyJson = JSON.parse(params.postData) as Record<string, unknown>
        if (bodyJson.biz_id) bizId = String(bodyJson.biz_id)
        if (bodyJson.act_id) actId = String(bodyJson.act_id)
        if (bodyJson.flow_id) flowId = String(bodyJson.flow_id)
      } catch {
        // Ignore non-JSON body
      }
    }
    if (actId && flowId) {
      const stepId = randomUUID()
      const suggestedName = `心悦/Ceiba 领奖 (Act ${actId} / Flow ${flowId})`
      const stepDraft: ActivityStep = {
        id: stepId,
        name: suggestedName,
        enabled: true,
        kind: 'ceiba',
        ceiba: {
          endpoint: `${urlObj.origin}${urlObj.pathname}`,
          bizId,
          actId,
          flowId,
          referer
        }
      }
      return {
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        kind: 'ceiba',
        method: params.method.toUpperCase(),
        url: params.url,
        referer,
        suggestedName,
        summary: `CEIBA | biz=${bizId} | actId=${actId} | flowId=${flowId}`,
        statusCode: null,
        responsePreview: '',
        stepDraft
      }
    }
  }

  // 3. Generic XHR/Fetch on known Tencent activity API hosts
  const isApiResource =
    params.resourceType === 'XHR' || params.resourceType === 'Fetch'
  const isTrackedHost = TRACKED_GENERIC_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
  if (isApiResource && isTrackedHost) {
    const method = params.method.toUpperCase() === 'POST' ? 'POST' : 'GET'
    const stepId = randomUUID()
    const shortPath =
      urlObj.pathname.split('/').filter(Boolean).slice(-2).join('/') || urlObj.hostname
    const suggestedName = `接口请求 (${shortPath})`

    const contentType =
      params.headers['Content-Type'] || params.headers['content-type'] || ''
    let bodyType: 'none' | 'form' | 'json' | 'raw' = 'none'
    let body: Record<string, string> | string | undefined

    if (method === 'POST' && params.postData) {
      if (contentType.includes('application/json')) {
        bodyType = 'json'
        body = params.postData
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        bodyType = 'form'
        body = formMap
      } else {
        bodyType = 'raw'
        body = params.postData
      }
    }

    const stepDraft: ActivityStep = {
      id: stepId,
      name: suggestedName,
      enabled: true,
      kind: 'http',
      http: {
        url: params.url,
        method,
        referer,
        bodyType,
        ...(body !== undefined ? { body } : {})
      }
    }

    return {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      kind: 'http',
      method,
      url: params.url,
      referer,
      suggestedName,
      summary: `HTTP ${method} | ${urlObj.hostname}${urlObj.pathname}`,
      statusCode: null,
      responsePreview: '',
      stepDraft
    }
  }

  return null
}
