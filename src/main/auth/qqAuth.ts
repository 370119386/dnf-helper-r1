import { randomUUID } from 'crypto'
import * as http from 'http'
import * as https from 'https'
import * as zlib from 'zlib'
import { BrowserWindow, net, session, type Session } from 'electron'
import { computeGtk, getQqAvatarUrl, normalizeUin, pickGtkSecret } from '@shared/gtk'
import {
  DNF_QQ_CONNECT_APPID,
  type AuthDomainStatus,
  type AuthSnapshot
} from '@shared/types'
import type { CookieResolver, FetcherFn } from '../engine/amsEngine'
import type { ConfigStore } from '../store/configStore'

const CHECK_DOMAINS = [
  { label: 'dnf.qq.com', url: 'https://dnf.qq.com/' },
  { label: 'x6m5.ams.game.qq.com', url: 'https://x6m5.ams.game.qq.com/' },
  { label: 'comm.ams.game.qq.com', url: 'https://comm.ams.game.qq.com/' },
  { label: 'daoju.qq.com', url: 'https://daoju.qq.com/' }
]

const CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'

// 2026 Official DNF Milo QQ Connect host page.
// Loading the official dnf.qq.com page and invoking Milo.loginByQQConnect() ensures
// qccallback.html has its expected parent.qqConnectCallback() handler to exchange code -> access_token/openid.
export const DEFAULT_QQ_CONNECT_LOGIN_URL =
  'https://dnf.qq.com/cp/a20261102wegame/index.html'

// Classic PTLogin fallback (for older amesvr / daoju / xinyue activities requiring skey/p_skey)
export const CLASSIC_PTLOGIN_URL =
  'https://xui.ptlogin2.qq.com/cgi-bin/xlogin?appid=21000501&daid=8&s_url=https%3A%2F%2Fdnf.qq.com%2F&style=20&target=self&enable_qlogin=0&hide_border=1'

export interface QcAuthCredentials {
  acctype: string
  openid: string
  accessToken: string
  appid: string
}

export class QqAuthManager {
  private loginWindow: BrowserWindow | null = null
  private autoHydrating = false
  private readonly partitionInitPromises = new Map<string, Promise<Session>>()
  private readonly store: ConfigStore
  private readonly onAuthChanged?: (snapshot: AuthSnapshot) => void

  constructor(store: ConfigStore, onAuthChanged?: (snapshot: AuthSnapshot) => void) {
    this.store = store
    this.onAuthChanged = onAuthChanged
  }

  getSession(): Session {
    const account = this.store.getAccount()
    const ses = session.fromPartition(account.partition)
    void this.ensureSessionReady()
    return ses
  }

  async ensureSessionReady(): Promise<Session> {
    const account = this.store.getAccount()
    const existing = this.partitionInitPromises.get(account.partition)
    if (existing) return existing

    const ses = session.fromPartition(account.partition)
    const initPromise = (async () => {
      ses.setUserAgent(CHROME_USER_AGENT)

      // Direct connection to Tencent domains avoids local proxy TLS -100 errors & risk checks
      await ses.setProxy({ mode: 'direct' }).catch(() => {})

      // Block noisy localhost.ptlogin2.qq.com:4301..4309 quick-login probes
      ses.webRequest.onBeforeRequest(
        { urls: ['*://localhost.ptlogin2.qq.com/*', '*://localhost.ptlogin2.qq.com:*/*'] },
        (_details, callback) => {
          callback({ cancel: true })
        }
      )

      return ses
    })()

    this.partitionInitPromises.set(account.partition, initPromise)
    return initPromise
  }

  async getCookiesMapForUrl(targetUrl: string): Promise<Record<string, string>> {
    const ses = await this.ensureSessionReady()
    const [rootCookies, dnfCookies, urlCookies] = await Promise.all([
      ses.cookies.get({ domain: 'qq.com' }),
      ses.cookies.get({ url: 'https://dnf.qq.com/' }),
      ses.cookies.get({ url: targetUrl })
    ])

    const map: Record<string, string> = {}
    for (const cookie of rootCookies) {
      if (cookie.value) map[cookie.name] = cookie.value
    }
    for (const cookie of dnfCookies) {
      if (cookie.value) map[cookie.name] = cookie.value
    }
    for (const cookie of urlCookies) {
      if (cookie.value) map[cookie.name] = cookie.value
    }
    return map
  }

  async getQcCredentials(): Promise<QcAuthCredentials | null> {
    const map = await this.getCookiesMapForUrl('https://dnf.qq.com/')
    if (map.openid && map.access_token) {
      return {
        acctype: map.acctype || 'qc',
        openid: map.openid,
        accessToken: map.access_token,
        appid: map.appid || DNF_QQ_CONNECT_APPID
      }
    }
    return null
  }

  createCookieResolver(): CookieResolver {
    return {
      getCookiesForUrl: (url: string) => this.getCookiesMapForUrl(url)
    }
  }

  private nodeHttpRequest(
    targetUrl: string,
    method: string,
    headers: Record<string, string>,
    body?: string,
    redirectsLeft = 3
  ): Promise<{ status: number; text: () => Promise<string> }> {
    return new Promise((resolve, reject) => {
      const urlObj = new URL(targetUrl)
      const isHttps = urlObj.protocol === 'https:'
      const mod = isHttps ? https : http

      const reqHeaders: Record<string, string> = {
        'Accept-Encoding': 'gzip, deflate',
        ...headers
      }
      const upperMethod = method.toUpperCase()
      const hasBody = body !== undefined && upperMethod !== 'GET' && upperMethod !== 'HEAD'
      if (hasBody && !reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
        reqHeaders['Content-Length'] = String(Buffer.byteLength(body, 'utf8'))
      }

      const req = mod.request(
        {
          hostname: urlObj.hostname,
          port: urlObj.port || (isHttps ? 443 : 80),
          path: urlObj.pathname + urlObj.search,
          method: upperMethod,
          headers: reqHeaders
        },
        (res) => {
          const status = res.statusCode || 0
          const loc = res.headers.location
          if (loc && status >= 300 && status < 400 && redirectsLeft > 0) {
            res.resume()
            const nextUrl = new URL(loc, targetUrl).toString()
            void this.nodeHttpRequest(nextUrl, 'GET', headers, undefined, redirectsLeft - 1).then(
              resolve,
              reject
            )
            return
          }

          const chunks: Buffer[] = []
          res.on('data', (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          })
          res.on('end', () => {
            const rawBuf = Buffer.concat(chunks)
            const enc = String(res.headers['content-encoding'] || '').toLowerCase()
            const decodeText = (): Promise<string> => {
              try {
                if (enc === 'gzip') {
                  return Promise.resolve(zlib.gunzipSync(rawBuf).toString('utf8'))
                }
                if (enc === 'deflate') {
                  return Promise.resolve(zlib.inflateSync(rawBuf).toString('utf8'))
                }
                if (enc === 'br') {
                  return Promise.resolve(zlib.brotliDecompressSync(rawBuf).toString('utf8'))
                }
              } catch {
                // Fall back to raw UTF-8
              }
              return Promise.resolve(rawBuf.toString('utf8'))
            }
            resolve({ status, text: decodeText })
          })
        }
      )

      req.setTimeout(20000, () => {
        req.destroy(new Error(`请求超时 (20s): ${urlObj.hostname}${urlObj.pathname}`))
      })
      req.on('error', reject)
      if (hasBody) {
        req.write(body)
      }
      req.end()
    })
  }

  createSessionFetcher(): FetcherFn {
    return async (url, init) => {
      const merged = await this.getCookiesMapForUrl(url)
      const isAsciiHeaderVal = (v: string): boolean => /^[\x20-\x7e]*$/.test(v)
      const isCookieName = (k: string): boolean => /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(k)

      const cookieHeader = Object.entries(merged)
        .filter(([k, v]) => Boolean(v) && isCookieName(k) && isAsciiHeaderVal(v))
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')

      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries(init.headers)) {
        if (typeof v === 'string' && isAsciiHeaderVal(v)) {
          headers[k] = v
        }
      }
      if (cookieHeader && !headers.Cookie && !headers.cookie) {
        headers.Cookie = cookieHeader
      }

      return this.nodeHttpRequest(url, init.method, headers, init.body)
    }
  }

  /**
   * Promote Tencent session cookies (no Expires/Max-Age) to persistent cookies
   * AND sync QQ Connect (acctype/openid/access_token/appid) onto `.game.qq.com`
   * so all AMS / IDE / ACI endpoints recognize the session across restarts.
   */
  async persistSessionCookies(): Promise<number> {
    const ses = await this.ensureSessionReady()
    const qqCookies = await ses.cookies.get({ domain: 'qq.com' })
    const sevenDaysLater = Math.floor(Date.now() / 1000) + 7 * 24 * 3600
    let promoted = 0

    for (const cookie of qqCookies) {
      if (!cookie.session || !cookie.domain || !cookie.name) continue
      const cleanHost = cookie.domain.replace(/^\./, '')
      if (!cleanHost) continue

      const isSecure = Boolean(cookie.secure || cookie.sameSite === 'no_restriction')
      const protocol = isSecure ? 'https' : 'http'
      const path = cookie.path || '/'
      const url = `${protocol}://${cleanHost}${path}`

      const details: Electron.CookiesSetDetails = {
        url,
        name: cookie.name,
        value: cookie.value,
        path,
        secure: isSecure,
        httpOnly: Boolean(cookie.httpOnly),
        expirationDate: sevenDaysLater
      }

      if (cookie.sameSite && cookie.sameSite !== 'unspecified') {
        details.sameSite = cookie.sameSite
      }
      if (!cookie.hostOnly && !cookie.name.startsWith('__Host-')) {
        details.domain = cookie.domain
      }

      try {
        await ses.cookies.set(details)
        promoted += 1
      } catch {
        // Skip cookies restricted by Chromium prefix rules
      }
    }

    // Mirror QQ Connect cookies onto .game.qq.com & .dzhu.qq.com (Milo syncToAME + APK WebView k.c)
    const qc = await this.getQcCredentials()
    if (qc) {
      const account = this.store.getAccount()
      const numericUin = (account.helperAuth?.uin || account.uin || '').replace(/\D/g, '')
      const syncPairs: Array<[string, string]> = [
        ['acctype', qc.acctype],
        ['openid', qc.openid],
        ['access_token', qc.accessToken],
        ['appid', qc.appid]
      ]
      for (const [name, value] of syncPairs) {
        try {
          await ses.cookies.set({
            url: 'https://ams.game.qq.com/',
            domain: '.game.qq.com',
            path: '/',
            name,
            value,
            secure: true,
            expirationDate: sevenDaysLater
          })
        } catch {
          // Ignore sync failures
        }
      }

      // Exact DNF Assistant Android WebView (com.tencent.gamehelper.webview.k.c) cookies for Chronicle 4.0
      const dzhuPairs: Array<[string, string]> = [
        ['acctype', qc.acctype],
        ['openid', qc.openid],
        ['openId', qc.openid],
        ['appOpenid', qc.openid],
        ['appOpenId', qc.openid],
        ['access_token', qc.accessToken],
        ['accessToken', qc.accessToken],
        ['appid', qc.appid],
        ['appId', qc.appid],
        ...(numericUin ? ([['uin', `o0${numericUin}`]] as Array<[string, string]>) : [])
      ]
      for (const [name, value] of dzhuPairs) {
        try {
          await ses.cookies.set({
            url: 'https://dzhu.qq.com/',
            domain: '.dzhu.qq.com',
            path: '/',
            name,
            value,
            secure: true,
            expirationDate: sevenDaysLater
          })
        } catch {
          // Ignore sync failures
        }
      }
    }

    if (promoted > 0 || qc) {
      await ses.cookies.flushStore()
    }
    return promoted
  }

  private async fetchQcProfile(
    qc: QcAuthCredentials
  ): Promise<{ nickName: string | null; face: string | null; valid: boolean }> {
    try {
      const ses = await this.ensureSessionReady()
      const cb = `miloJsonpCb_${Math.floor(10000 + Math.random() * 90000)}`
      const url = new URL('https://ams.game.qq.com/ams/userLoginSvr')
      url.searchParams.set('callback', cb)
      url.searchParams.set('acctype', qc.acctype)
      url.searchParams.set('appid', qc.appid)
      url.searchParams.set('access_token', qc.accessToken)
      url.searchParams.set('openid', qc.openid)
      url.searchParams.set('_', String(Date.now()))

      const res = await ses.fetch(url.toString(), {
        method: 'GET',
        headers: { Referer: 'https://dnf.qq.com/' },
        credentials: 'include'
      })
      const text = await res.text()
      const start = text.indexOf('{')
      const end = text.lastIndexOf('}')
      if (start < 0 || end <= start) {
        return { nickName: null, face: null, valid: true }
      }
      const parsed = JSON.parse(text.slice(start, end + 1)) as {
        isLogin?: number | string
        nickName?: string
        face?: string
      }
      const valid = String(parsed.isLogin) === '1'
      let nickName: string | null = null
      if (parsed.nickName) {
        try {
          nickName = decodeURIComponent(parsed.nickName)
        } catch {
          nickName = parsed.nickName
        }
      }
      const face = parsed.face ? parsed.face.replace(/^http:\/\//i, 'https://') : null
      return { nickName, face, valid }
    } catch {
      return { nickName: null, face: null, valid: true }
    }
  }

  async getAuthSnapshot(): Promise<AuthSnapshot> {
    const ses = await this.ensureSessionReady()
    const allCookies = await ses.cookies.get({})
    const domains: AuthDomainStatus[] = []

    let detectedUin: string | null = null
    let hasAnyAuthSecret = false

    for (const item of CHECK_DOMAINS) {
      const map = await this.getCookiesMapForUrl(item.url)
      const uin = normalizeUin(map.p_uin || map.uin || map.pt2gguin)
      if (uin && !detectedUin) {
        detectedUin = uin
      }
      const hasSkey = Boolean(map.skey)
      const hasPSkey = Boolean(map.p_skey)
      const secret = pickGtkSecret(map)
      if (secret) {
        hasAnyAuthSecret = true
      }

      domains.push({
        domain: item.label,
        hasUin: Boolean(uin || map.openid),
        hasSkey: hasSkey || Boolean(map.access_token),
        hasPSkey: hasPSkey || Boolean(map.acctype === 'qc' && map.openid),
        gtk: secret ? computeGtk(secret) : null
      })
    }

    if (!detectedUin) {
      const uinCookie = allCookies.find(
        (c) =>
          (c.name === 'p_uin' || c.name === 'uin' || c.name === 'pt2gguin') &&
          normalizeUin(c.value)
      )
      detectedUin = normalizeUin(uinCookie?.value)
    }
    if (!detectedUin) {
      const nickCookie = allCookies.find((c) => /^ptnick_(\d{5,15})$/.test(c.name))
      const m = nickCookie?.name.match(/^ptnick_(\d{5,15})$/)
      if (m?.[1]) detectedUin = m[1]
    }

    const qc = await this.getQcCredentials()
    let qcValid = Boolean(qc)
    let qcNick: string | null = null
    let qcFace: string | null = null

    if (qc) {
      const profile = await this.fetchQcProfile(qc)
      qcValid = profile.valid
      qcNick = profile.nickName
      qcFace = profile.face
    }

    const loggedIn = Boolean((detectedUin && hasAnyAuthSecret) || (qc && qcValid))
    if (!loggedIn && !this.autoHydrating) {
      const canHydrate = allCookies.some(
        (c) =>
          (c.name === 'supertoken' && Boolean(c.value)) ||
          (c.name === 'p_skey' && Boolean(c.value) && (c.domain || '').includes('graph.qq.com'))
      )
      if (canHydrate) {
        this.autoHydrating = true
        try {
          const hydrated = await this.hydrateWebSessionFromGraphCookie()
          if (hydrated.ok) {
            return await this.getAuthSnapshot()
          }
        } catch {
          // Ignore silent hydrate errors
        } finally {
          this.autoHydrating = false
        }
      }
    }
    let account = this.store.getAccount()

    if (loggedIn) {
      void this.persistSessionCookies().catch(() => {})
      const existingNumericUin =
        (account.helperAuth?.uin && /^\d{5,15}$/.test(account.helperAuth.uin)
          ? account.helperAuth.uin
          : null) ||
        (account.uin && /^\d{5,15}$/.test(account.uin) ? account.uin : null)
      const resolvedUin = detectedUin || existingNumericUin
      const displayId = resolvedUin || (qc ? `QC:${qc.openid.slice(0, 8)}` : null)
      const nextNick = qcNick || account.nickname
      const nextAvatar = qcFace || (resolvedUin ? getQqAvatarUrl(resolvedUin) : account.avatarUrl)

      if (
        (displayId && account.uin !== displayId) ||
        nextNick !== account.nickname ||
        nextAvatar !== account.avatarUrl ||
        !account.lastLoginAt
      ) {
        account = this.store.updateAccount({
          uin: displayId,
          nickname: nextNick,
          avatarUrl: nextAvatar,
          lastLoginAt: new Date().toISOString()
        })
      }
    }

    const modeDesc = qc && qcValid ? 'QQ 互联 (2026 Milo 标准)' : '经典 PTLogin'
    const label = account.nickname
      ? `${account.nickname}${detectedUin ? ` (QQ ${detectedUin})` : ''}`
      : detectedUin
        ? `QQ ${detectedUin}`
        : 'QQ 互联账号'

    const message = loggedIn
      ? `已登录 ${label} · ${modeDesc}（直连模式，本地持久化）`
      : '当前未登录或登录态已过期，请点击“QQ 互联扫码登录”'

    return {
      loggedIn,
      account,
      cookieCount: allCookies.length,
      domains,
      checkedAt: new Date().toISOString(),
      message
    }
  }

  async openLoginWindow(customUrl?: string): Promise<void> {
    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      this.loginWindow.focus()
      if (customUrl) {
        await this.loginWindow.loadURL(customUrl)
      }
      return
    }

    const ses = await this.ensureSessionReady()
    const targetUrl = customUrl?.trim() || DEFAULT_QQ_CONNECT_LOGIN_URL
    const isAutoQcFlow = !customUrl
    let autoCloseScheduled = false
    let qrTriggered = false
    let cookieCheckTimer: NodeJS.Timeout | null = null

    const win = new BrowserWindow({
      width: 960,
      height: 740,
      title: 'QQ 互联扫码登录 - DNF 领奖助手（扫码后将自动关闭）',
      autoHideMenuBar: true,
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false
      }
    })

    this.loginWindow = win

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        void win.loadURL(url)
      }
      return { action: 'deny' }
    })

    const checkLoginComplete = async (): Promise<void> => {
      if (autoCloseScheduled || win.isDestroyed()) return
      try {
        const qc = await this.getQcCredentials()
        // For default QQ Connect flow, wait specifically until openid + access_token are issued
        if (isAutoQcFlow && !qc) return

        await this.persistSessionCookies()
        await ses.cookies.flushStore()
        const snapshot = await this.getAuthSnapshot()
        if (snapshot.loggedIn) {
          this.onAuthChanged?.(snapshot)
          if (isAutoQcFlow && qc) {
            autoCloseScheduled = true
            setTimeout(() => {
              if (!win.isDestroyed()) {
                win.close()
              }
            }, 800)
          }
        }
      } catch {
        // Ignore transient navigation errors
      }
    }

    const onCookieChanged = (_event: Electron.Event, cookie: Electron.Cookie): void => {
      if (cookie.name === 'access_token' || cookie.name === 'openid' || cookie.name === 'p_skey') {
        if (cookieCheckTimer) clearTimeout(cookieCheckTimer)
        cookieCheckTimer = setTimeout(() => {
          void checkLoginComplete()
        }, 350)
      }
    }

    ses.cookies.on('changed', onCookieChanged)

    win.webContents.on('did-navigate', () => {
      void checkLoginComplete()
    })

    win.webContents.on('did-finish-load', () => {
      void checkLoginComplete()

      // Auto-open the official Milo QQ Connect QR modal on the default login host page
      if (isAutoQcFlow && !qrTriggered && !win.isDestroyed()) {
        const currentUrl = win.webContents.getURL()
        if (/dnf\.qq\.com\/cp\/a20261102wegame/i.test(currentUrl)) {
          qrTriggered = true
          setTimeout(() => {
            if (win.isDestroyed()) return
            void win.webContents
              .executeJavaScript(
                `(function(){
                  try {
                    if (window.Milo && typeof window.Milo.loginByQQConnect === 'function') {
                      window.Milo.loginByQQConnect({
                        appId: '${DNF_QQ_CONNECT_APPID}',
                        scope: 'get_user_info',
                        state: 'STATE',
                        redirectUri: 'https://milo.qq.com/comm-htdocs/login/qc_redirect.html',
                        sUrl: ''
                      });
                    } else if (window.ACT && window.ACT.fun && typeof window.ACT.fun.doLogin === 'function') {
                      window.ACT.fun.doLogin();
                    }
                  } catch (e) {}
                })();`
              )
              .catch(() => {})
          }, 900)
        }
      }
    })

    win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      if (errorCode !== -3) {
        console.warn(`[LoginWindow] load failed (${errorCode}) ${errorDescription}: ${validatedURL}`)
      }
    })

    win.on('closed', () => {
      ses.cookies.removeListener('changed', onCookieChanged)
      if (cookieCheckTimer) clearTimeout(cookieCheckTimer)
      this.loginWindow = null
      void this.persistSessionCookies()
        .then(() => ses.cookies.flushStore())
        .then(() => this.getAuthSnapshot())
        .then((snapshot) => this.onAuthChanged?.(snapshot))
        .catch(() => {})
    })

    await win.loadURL(targetUrl)
  }

  private computeHash33(str: string): number {
    let hash = 0
    for (let i = 0; i < str.length; i += 1) {
      hash += (hash << 5) + str.charCodeAt(i)
    }
    return hash & 0x7fffffff
  }

  private async pt4HydrateDomain(
    ses: Session,
    daid: string,
    appid: string,
    sUrl: string
  ): Promise<{ ok: boolean; detail: string }> {
    const ptCookies = await ses.cookies.get({ domain: 'ptlogin2.qq.com' })
    const ptMap: Record<string, string> = {}
    for (const c of ptCookies) {
      if (c.value && !ptMap[c.name]) ptMap[c.name] = c.value
    }
    const supertoken = ptMap.supertoken || ''
    if (!supertoken || !ptMap.superkey) {
      return {
        ok: false,
        detail: `ptlogin2 cookies=[${Object.keys(ptMap).join(',')}] (no supertoken/superkey)`
      }
    }

    const authToken = this.computeHash33(supertoken)
    const query =
      `daid=${encodeURIComponent(daid)}&appid=${encodeURIComponent(appid)}` +
      `&auth_token=${authToken}&s_url=${encodeURIComponent(sUrl)}`

    for (const base of [
      'https://xui.ptlogin2.qq.com/ssl/pt4_auth',
      'https://ssl.ptlogin2.qq.com/pt4_auth'
    ]) {
      try {
        const pt4Res = await ses.fetch(`${base}?${query}`, {
          method: 'GET',
          headers: { Referer: 'https://xui.ptlogin2.qq.com/' },
          credentials: 'include'
        })
        const pt4Text = await pt4Res.text()
        const match = pt4Text.match(/ptui_auth_CB\('0','(https?:\/\/[^']+)'/)
        if (match?.[1]) {
          await ses.fetch(match[1], {
            method: 'GET',
            redirect: 'follow',
            credentials: 'include'
          })
          return { ok: true, detail: `${base} ok` }
        }
      } catch {
        // Try next endpoint
      }
    }
    return { ok: false, detail: `pt4_auth rejected for daid=${daid}` }
  }

  /**
   * Silently exchange the `graph.qq.com` `p_skey` (or mint it from `ptlogin2` `supertoken`
   * via `pt4_auth`) for DNF official web QQ Connect credentials (`appid=101491592`) via Milo's
   * `qcCodeToOpenId` API. If `pt4_auth` is unavailable, also verifies whether `fallbackQc`
   * (`appid=1105742785` from the same QR scan) is accepted directly by `ams.game.qq.com`.
   */
  async hydrateWebSessionFromGraphCookie(fallbackQc?: {
    openid: string
    accessToken: string
    appid: string
    expiresIn?: string
  }): Promise<{ ok: boolean; message: string }> {
    const ses = await this.ensureSessionReady()
    let graphCookies = await ses.cookies.get({ url: 'https://graph.qq.com/' })
    let graphMap = Object.fromEntries(graphCookies.map((c) => [c.name, c.value]))
    let pSkey = graphMap.p_skey || ''
    let pt4Detail = ''

    if (!pSkey) {
      const r383 = await this.pt4HydrateDomain(
        ses,
        '383',
        '716027609',
        'https://graph.qq.com/'
      ).catch((e) => ({ ok: false, detail: String(e) }))
      pt4Detail = r383.detail
      graphCookies = await ses.cookies.get({ url: 'https://graph.qq.com/' })
      graphMap = Object.fromEntries(graphCookies.map((c) => [c.name, c.value]))
      pSkey = graphMap.p_skey || ''
    }

    // Also try hydrating classic daid=8 (dnf.qq.com / daoju.qq.com) silently
    await this.pt4HydrateDomain(ses, '8', '21000501', 'https://dnf.qq.com/').catch(() => ({
      ok: false,
      detail: ''
    }))

    if (!pSkey) {
      // Fallback: check if ams.game.qq.com accepts the scanned QQ Connect token (appid=1105742785) directly
      if (fallbackQc?.openid && fallbackQc?.accessToken) {
        const probe = await this.fetchQcProfile({
          acctype: 'qc',
          openid: fallbackQc.openid,
          accessToken: fallbackQc.accessToken,
          appid: fallbackQc.appid
        })
        if (probe.valid) {
          const ttlSec = Math.max(Number(fallbackQc.expiresIn) || 7 * 24 * 3600, 7 * 24 * 3600)
          const exp = Math.floor(Date.now() / 1000) + Math.min(ttlSec, 30 * 24 * 3600)
          const pairs: Array<[string, string]> = [
            ['acctype', 'qc'],
            ['openid', fallbackQc.openid],
            ['access_token', fallbackQc.accessToken],
            ['appid', fallbackQc.appid]
          ]
          for (const target of [
            { url: 'https://dnf.qq.com/', domain: '.dnf.qq.com' },
            { url: 'https://ams.game.qq.com/', domain: '.game.qq.com' }
          ]) {
            for (const [name, value] of pairs) {
              await ses.cookies.set({
                url: target.url,
                domain: target.domain,
                path: '/',
                name,
                value,
                secure: true,
                expirationDate: exp
              })
            }
          }
          await this.persistSessionCookies()
          const snapshot = await this.getAuthSnapshot()
          this.onAuthChanged?.(snapshot)
          return {
            ok: true,
            message: `已使用 AppID ${fallbackQc.appid} 直通同步 DNF 官网登录态`
          }
        }
      }
      return {
        ok: false,
        message: `未找到 graph.qq.com p_skey（${pt4Detail || '无 pt4 票据'}）`
      }
    }

    const redirectUri = 'https://milo.qq.com/comm-htdocs/login/qc_redirect.html'
    const gtk = computeGtk(pSkey)
    const form = new URLSearchParams({
      response_type: 'code',
      client_id: DNF_QQ_CONNECT_APPID,
      redirect_uri: redirectUri,
      scope: 'get_user_info',
      state: 'STATE',
      switch: '',
      from_ptlogin: '1',
      src: '1',
      update_auth: '1',
      openapi: '80901010',
      g_tk: String(gtk),
      auth_time: String(Date.now()),
      ui: randomUUID().toUpperCase()
    })

    const redirectLocation = await new Promise<string>((resolve, reject) => {
      const req = net.request({
        method: 'POST',
        url: 'https://graph.qq.com/oauth2.0/authorize',
        session: ses,
        useSessionCookies: true,
        redirect: 'manual'
      })
      req.setHeader('Content-Type', 'application/x-www-form-urlencoded')
      req.setHeader(
        'Referer',
        `https://graph.qq.com/oauth2.0/show?which=Login&display=pc&client_id=${DNF_QQ_CONNECT_APPID}`
      )
      req.setHeader('Origin', 'https://graph.qq.com')
      req.setHeader('User-Agent', CHROME_USER_AGENT)

      let settled = false
      req.on('redirect', (_statusCode, _method, targetUrl) => {
        if (settled) return
        settled = true
        req.abort()
        resolve(targetUrl)
      })
      req.on('response', (res) => {
        res.on('data', () => {})
        res.on('end', () => {
          if (settled) return
          settled = true
          const loc = res.headers.location
          resolve(Array.isArray(loc) ? loc[0] || '' : loc || '')
        })
      })
      req.on('error', (err) => {
        if (!settled) {
          settled = true
          reject(err)
        }
      })
      req.write(form.toString())
      req.end()
    })

    let code = ''
    try {
      code = new URL(redirectLocation).searchParams.get('code') || ''
    } catch {
      code = ''
    }

    if (!code) {
      return {
        ok: false,
        message: `静默授权官网失败：未获取到 code（${redirectLocation.slice(0, 80)}）`
      }
    }

    const exchangeUrl =
      'https://ams.game.qq.com/ams/userLoginSvr?' +
      new URLSearchParams({
        a: 'qcCodeToOpenId',
        qc_code: code,
        appid: DNF_QQ_CONNECT_APPID,
        redirect_uri: redirectUri,
        callback: 'cb'
      }).toString()

    const exRes = await ses.fetch(exchangeUrl, {
      method: 'GET',
      headers: { Referer: 'https://dnf.qq.com/' },
      credentials: 'include'
    })
    const exText = await exRes.text()
    const jsonStart = exText.indexOf('{')
    const jsonEnd = exText.lastIndexOf('}')
    if (jsonStart < 0 || jsonEnd <= jsonStart) {
      return { ok: false, message: `换取官网 openid 失败：${exText.slice(0, 120)}` }
    }

    const parsed = JSON.parse(exText.slice(jsonStart, jsonEnd + 1)) as {
      iRet?: string | number
      sMsg?: string
      openid?: string
      access_token?: string
      expires_in?: string | number
    }

    if (String(parsed.iRet) !== '0' || !parsed.openid || !parsed.access_token) {
      return {
        ok: false,
        message: `换取官网 openid 失败（iRet=${parsed.iRet}）：${parsed.sMsg || ''}`
      }
    }

    const ttlSec = Math.max(Number(parsed.expires_in) || 7 * 24 * 3600, 7 * 24 * 3600)
    const exp = Math.floor(Date.now() / 1000) + Math.min(ttlSec, 30 * 24 * 3600)
    const pairs: Array<[string, string]> = [
      ['acctype', 'qc'],
      ['openid', parsed.openid],
      ['access_token', parsed.access_token],
      ['appid', DNF_QQ_CONNECT_APPID]
    ]

    for (const target of [
      { url: 'https://dnf.qq.com/', domain: '.dnf.qq.com' },
      { url: 'https://ams.game.qq.com/', domain: '.game.qq.com' }
    ]) {
      for (const [name, value] of pairs) {
        await ses.cookies.set({
          url: target.url,
          domain: target.domain,
          path: '/',
          name,
          value,
          secure: true,
          expirationDate: exp
        })
      }
    }

    await this.persistSessionCookies()
    const snapshot = await this.getAuthSnapshot()
    this.onAuthChanged?.(snapshot)
    return { ok: true, message: '已静默同步 DNF 官网活动登录态' }
  }

  async logout(): Promise<AuthSnapshot> {
    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      this.loginWindow.close()
    }
    const ses = await this.ensureSessionReady()
    await ses.clearStorageData({
      storages: ['cookies', 'localstorage', 'cachestorage']
    })
    await ses.cookies.flushStore()
    this.store.updateAccount({
      uin: null,
      nickname: null,
      avatarUrl: null,
      lastLoginAt: null,
      helperAuth: undefined
    })
    const snapshot = await this.getAuthSnapshot()
    this.onAuthChanged?.(snapshot)
    return snapshot
  }
}
