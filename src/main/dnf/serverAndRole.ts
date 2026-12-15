import { computeGtk, pickGtkSecret } from '@shared/gtk'
import {
  DNF_AMS_TARGET_QQ_APPID,
  DNF_QQ_CONNECT_APPID,
  type DnfDiscoveredAreaRoles,
  type DnfRegionGroup,
  type DnfRoleInfo,
  type DnfRoleScanResult,
  type DnfRolesQueryResult
} from '@shared/types'
import type { QqAuthManager } from '../auth/qqAuth'

const DNF_SERVER_SELECT_UTF8_URL =
  'https://gameact.qq.com/comm-htdocs/js/game_area/utf8verson/dnf_server_select_utf8.js'
const DNF_SERVER_SELECT_GBK_URL =
  'https://gameact.qq.com/comm-htdocs/js/game_area/dnf_server_select.js'
const TENCENT_ACI_ROLE_URL = 'https://comm.aci.game.qq.com/main'

function decodeGbk(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('gb18030').decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

/**
 * Safely parse Tencent's official `DNFServerSelect.STD_DATA` JS file without eval.
 */
export function parseDnfServerSelectJs(jsText: string): DnfRegionGroup[] {
  const match = /DNFServerSelect\.STD_DATA\s*=\s*\[/.exec(jsText)
  if (!match) return []

  const arrayStart = match.index + match[0].length - 1

  // Find matching closing bracket for STD_DATA array
  let depth = 0
  let inString: '"' | "'" | null = null
  let escaped = false
  let arrayEnd = -1

  for (let i = arrayStart; i < jsText.length; i += 1) {
    const ch = jsText[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === inString) {
        inString = null
      }
      continue
    }

    if (ch === '"' || ch === "'") {
      inString = ch
    } else if (ch === '[') {
      depth += 1
    } else if (ch === ']') {
      depth -= 1
      if (depth === 0) {
        arrayEnd = i
        break
      }
    }
  }

  if (arrayEnd < 0) return []

  const rawArray = jsText.slice(arrayStart, arrayEnd + 1)

  // Convert Tencent's unquoted JS object keys (t:, v:, status:, display:, opt_data_array:) into valid JSON
  const jsonCandidate = rawArray
    .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)/g, '$1"$2"$3')
    .replace(/,\s*([}\]])/g, '$1')

  try {
    const parsed = JSON.parse(jsonCandidate) as Array<{
      t?: string
      v?: string
      opt_data_array?: Array<{ t?: string; v?: string; status?: string; display?: string }>
    }>

    const regions: DnfRegionGroup[] = []
    for (const group of parsed) {
      const groupName = String(group.t ?? '').trim()
      const groupId = String(group.v ?? '').trim()
      const subItems = Array.isArray(group.opt_data_array) ? group.opt_data_array : []
      const servers = subItems
        .filter((s) => s && s.t && s.v && s.display !== '0')
        .map((s) => ({
          id: String(s.v).trim(),
          name: String(s.t).trim(),
          status: String(s.status ?? '1').trim()
        }))

      if (groupName && servers.length > 0) {
        regions.push({
          id: groupId || groupName,
          name: groupName,
          servers
        })
      }
    }

    return regions
  } catch {
    return []
  }
}

/**
 * Parse a single-quoted / unquoted-key JS object literal returned by Tencent ACI:
 * e.g. `var query_role_result_123={retCode:0,msg:'ok',data:'result=0&msg=...|1001 %E5%89%91%E9%AD%82 0 110|'}`
 */
function parseJsObjectLiteral(rawText: string): Record<string, unknown> | null {
  const start = rawText.indexOf('{')
  const end = rawText.lastIndexOf('}')
  if (start < 0 || end <= start) return null

  const body = rawText.slice(start, end + 1)

  // Fast path: valid JSON
  try {
    return JSON.parse(body) as Record<string, unknown>
  } catch {
    // Convert JS object literal with unquoted keys & single-quoted values to JSON
  }

  let out = ''
  let i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === "'" || ch === '"') {
      const quote = ch
      out += '"'
      i += 1
      while (i < body.length) {
        const c = body[i]
        if (c === '\\' && i + 1 < body.length) {
          const next = body[i + 1]
          if (next === "'") {
            out += "'"
          } else {
            out += `\\${next}`
          }
          i += 2
          continue
        }
        if (c === quote) {
          out += '"'
          i += 1
          break
        }
        if (c === '"') {
          out += '\\"'
        } else if (c === '\n') {
          out += '\\n'
        } else if (c === '\r') {
          out += '\\r'
        } else {
          out += c
        }
        i += 1
      }
      continue
    }
    out += ch
    i += 1
  }

  const normalized = out
    .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)/g, '$1"$2"$3')
    .replace(/,\s*([}\]])/g, '$1')

  try {
    return JSON.parse(normalized) as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * Parse key=value&key2=value2 strings from Tencent ACI `data` field without mangling `+` or GBK/raw chars.
 */
function parseAciDataParams(dataStr: string): Record<string, string> {
  const result: Record<string, string> = {}
  if (!dataStr) return result
  for (const part of dataStr.split('&')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx <= 0) continue
    const key = part.slice(0, eqIdx).trim()
    const val = part.slice(eqIdx + 1)
    if (key) {
      result[key] = val
    }
  }
  return result
}

function safeDecodeRoleName(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * Parse Tencent ACI role query response for DNF (`Pn.DNF` logic from official milo.min.js).
 */
export function parseDnfRoleResult(rawText: string, areaId: string): DnfRolesQueryResult {
  const rawPreview = rawText.replace(/\s+/g, ' ').trim().slice(0, 400)
  const obj = parseJsObjectLiteral(rawText)
  if (!obj) {
    return {
      ok: false,
      areaId,
      roles: [],
      message: '解析腾讯角色接口响应失败',
      rawPreview
    }
  }

  const retCode = Number(obj.retCode ?? -1)
  const msg = String(obj.msg ?? '').trim()

  if (retCode === -1019 || /未登录|登录态|重新登录/.test(msg)) {
    return {
      ok: false,
      areaId,
      roles: [],
      retCode,
      message: '未登录或登录态已过期，请先点击“QQ 扫码登录”',
      rawPreview
    }
  }

  if (retCode !== 0) {
    return {
      ok: false,
      areaId,
      roles: [],
      retCode,
      message: msg || `查询角色失败（错误码 ${retCode}）`,
      rawPreview
    }
  }

  const dataStr = String(obj.data ?? '')
  const params = parseAciDataParams(dataStr)
  const resultFlag = params.result
  if (resultFlag !== undefined && resultFlag !== '' && Number(resultFlag) !== 0) {
    return {
      ok: false,
      areaId,
      roles: [],
      retCode: resultFlag,
      message: '当前查询人数较多或该区暂不可查询，请稍后再试',
      rawPreview
    }
  }

  const roleMsg = params.msg || params._webplat_msg || ''
  if (!roleMsg) {
    return {
      ok: true,
      areaId,
      roles: [],
      retCode: 0,
      message: '该大区下暂无 DNF 角色',
      rawPreview
    }
  }

  const segments = roleMsg.split('|').filter((seg) => seg.trim().length > 0)
  const roles: DnfRoleInfo[] = []

  // Usually segments[0] is a count/header (e.g. "2"), while segments[1..] are "roleId roleName roleJob roleLevel".
  // If segments[0] itself already contains space-separated role fields, parse from index 0.
  const firstTokens = segments[0]?.trim().split(/\s+/) ?? []
  const startIndex = firstTokens.length >= 2 && /^\d{4,}$/.test(firstTokens[0]) ? 0 : 1

  for (let idx = startIndex; idx < segments.length; idx += 1) {
    const parts = segments[idx].trim().split(/\s+/)
    if (parts.length >= 2) {
      roles.push({
        roleId: parts[0],
        roleName: safeDecodeRoleName(parts[1]),
        roleJob: parts[2] ?? '',
        roleLevel: parts[3] ?? ''
      })
    }
  }

  return {
    ok: true,
    areaId,
    roles,
    retCode: 0,
    message: roles.length > 0 ? `成功获取 ${roles.length} 个角色` : '该大区下暂无 DNF 角色',
    rawPreview,
    checkparam: typeof obj.checkparam === 'string' ? obj.checkparam : undefined,
    md5str: typeof obj.md5str === 'string' ? obj.md5str : undefined
  }
}

export class DnfGameDataService {
  private cachedRegions: DnfRegionGroup[] | null = null
  private readonly authManager: QqAuthManager

  constructor(authManager: QqAuthManager) {
    this.authManager = authManager
  }

  async getServers(forceRefresh = false): Promise<DnfRegionGroup[]> {
    if (this.cachedRegions && !forceRefresh) {
      return this.cachedRegions
    }

    const ses = await this.authManager.ensureSessionReady()

    // Prefer official UTF-8 server list, fall back to GBK version
    try {
      const res = await ses.fetch(DNF_SERVER_SELECT_UTF8_URL, {
        method: 'GET',
        headers: { Referer: 'https://dnf.qq.com/' }
      })
      const jsText = await res.text()
      const regions = parseDnfServerSelectJs(jsText)
      if (regions.length > 0) {
        this.cachedRegions = regions
        return regions
      }
    } catch {
      // Fall back to GBK endpoint
    }

    const res = await ses.fetch(DNF_SERVER_SELECT_GBK_URL, {
      method: 'GET',
      headers: {
        Referer: 'https://dnf.qq.com/'
      }
    })
    const buffer = await res.arrayBuffer()
    const jsText = decodeGbk(buffer)
    const regions = parseDnfServerSelectJs(jsText)
    if (regions.length > 0) {
      this.cachedRegions = regions
    }
    return regions
  }

  /**
   * Scan servers in the given region (or all DNF PC servers when regionId is omitted)
   * to automatically locate every server that actually has characters for the logged-in QQ.
   */
  async scanServersForRoles(regionId?: string): Promise<DnfRoleScanResult> {
    const regions = await this.getServers(false)
    const targets: Array<{
      regionId: string
      regionName: string
      areaId: string
      areaName: string
    }> = []

    for (const group of regions) {
      if (regionId && group.id !== regionId) continue
      for (const srv of group.servers) {
        targets.push({
          regionId: group.id,
          regionName: group.name,
          areaId: srv.id,
          areaName: srv.name
        })
      }
    }

    if (targets.length === 0) {
      return {
        ok: false,
        scannedCount: 0,
        found: [],
        message: '没有可扫描的区服'
      }
    }

    const found: DnfDiscoveredAreaRoles[] = []
    let authErrorMessage: string | null = null
    const concurrency = 6
    let cursor = 0

    const worker = async (): Promise<void> => {
      while (cursor < targets.length && !authErrorMessage) {
        const current = targets[cursor]
        cursor += 1
        const res = await this.getRoles(current.areaId)
        if (!res.ok && res.retCode === -1019) {
          authErrorMessage = res.message
          return
        }
        if (res.ok && res.roles.length > 0) {
          found.push({
            ...current,
            roles: res.roles
          })
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()))

    if (authErrorMessage) {
      return {
        ok: false,
        scannedCount: cursor,
        found: [],
        message: authErrorMessage
      }
    }

    const totalRoles = found.reduce((acc, item) => acc + item.roles.length, 0)
    return {
      ok: true,
      scannedCount: cursor,
      found,
      message:
        found.length > 0
          ? `扫描了 ${cursor} 个区服，在 ${found.length} 个区服中找到了共 ${totalRoles} 个角色`
          : `已扫描 ${cursor} 个 DNF 端游区服，当前 QQ 下未查到角色（请核对是否为对应 QQ 号，或确认是否是 DNF 端游而非 DNF 手游）`
    }
  }

  async getRoles(areaId: string): Promise<DnfRolesQueryResult> {
    const cleanArea = areaId.trim()
    if (!cleanArea) {
      return {
        ok: false,
        areaId: '',
        roles: [],
        message: '请先选择大区'
      }
    }

    const ses = await this.authManager.ensureSessionReady()
    const mergedCookies = await this.authManager.getCookiesMapForUrl(TENCENT_ACI_ROLE_URL)
    const qc = await this.authManager.getQcCredentials()
    const secret = pickGtkSecret(mergedCookies)
    const cb = `${Date.now()}${Math.floor(Math.random() * 20000)}`
    const url = new URL(TENCENT_ACI_ROLE_URL)
    url.searchParams.set('game', 'dnf')
    url.searchParams.set('area', cleanArea)
    url.searchParams.set('sCloudApiName', 'ams.gameattr.role')
    url.searchParams.set('callback', cb)
    // 2026 Milo QQ Connect Trusteeship parameters (exact match with milo.min.js Hn + tgodp.js)
    let cookieHeader: string
    if (qc) {
      url.searchParams.set('needGopenid', '1')
      url.searchParams.set('isPreengage', '1')
      url.searchParams.set('sAMSTrusteeship', '1')
      url.searchParams.set('sAMSAcctype', 'qq')
      url.searchParams.set('sAMSAccessToken', qc.accessToken)
      url.searchParams.set('sAMSAppOpenId', qc.openid)
      url.searchParams.set('sAMSTargetAppId', DNF_AMS_TARGET_QQ_APPID)
      url.searchParams.set('sAMSSourceAppId', qc.appid || DNF_QQ_CONNECT_APPID)
      url.searchParams.set('openid', '<sAMSGameOpenId>')
      url.searchParams.set('iUin', '<sAMSGameOpenId>')
      url.searchParams.set('uin', '<sAMSGameOpenId>')
      // Use clean QQ Connect cookies only (mirrors Milo's syncToAME) so stale skey cookies do not conflict
      cookieHeader = [
        `acctype=${qc.acctype}`,
        `openid=${qc.openid}`,
        `access_token=${qc.accessToken}`,
        `appid=${qc.appid || DNF_QQ_CONNECT_APPID}`
      ].join('; ')
    } else {
      if (secret) {
        url.searchParams.set('g_tk', String(computeGtk(secret)))
      }
      cookieHeader = Object.entries(mergedCookies)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')
    }

    try {
      const res = await ses.fetch(url.toString(), {
        method: 'GET',
        headers: {
          Referer: 'https://dnf.qq.com/',
          ...(cookieHeader ? { Cookie: cookieHeader } : {})
        },
        credentials: 'include'
      })
      const buffer = await res.arrayBuffer()
      const text = decodeGbk(buffer)
      const parsed = parseDnfRoleResult(text, cleanArea)
      console.log(
        `[DNF Role Query] area=${cleanArea} ok=${parsed.ok} count=${parsed.roles.length} raw=${parsed.rawPreview}`
      )
      return parsed
    } catch (err) {
      return {
        ok: false,
        areaId: cleanArea,
        roles: [],
        message: `查询角色失败：${err instanceof Error ? err.message : String(err)}`
      }
    }
  }
}
