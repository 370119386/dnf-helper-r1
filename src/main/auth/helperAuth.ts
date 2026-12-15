import { createHash } from 'crypto'
import { BrowserWindow } from 'electron'
import { getQqAvatarUrl } from '@shared/gtk'
import type { AuthSnapshot, DnfHelperCredentials } from '@shared/types'
import { buildClsqVerifyHeader, extractUniqueRoleIdFromPayload } from '../dnf/chronicleEngine'
import type { FileLogger } from '../logger/fileLogger'
import type { ConfigStore } from '../store/configStore'
import type { QqAuthManager } from './qqAuth'

export const DNF_HELPER_APP_ID = '1105742785'
export const DNF_HELPER_VERSION_CODE = '2104150001'
export const DNF_HELPER_VERSION_NAME = '4.15.0'
export const DNF_HELPER_PACKAGE_NAME = 'com.tencent.gamehelper.dnf'
// MD5 of the official DNF Assistant APK signing certificate (META-INF/CERT.RSA X.509 DER)
export const DNF_HELPER_APK_CERT_MD5 = 'f8cdcfe8b8e226916e466b454cc72d24'

/**
 * Exact Tencent Android OpenSDK app signature (`com.tencent.open.utils.k.b`):
 *   MD5(`${packageName}_${certMd5}_${timeSec}`)
 */
export function computeOpenSdkSign(timeSec: string): string {
  const payload = `${DNF_HELPER_PACKAGE_NAME}_${DNF_HELPER_APK_CERT_MD5}_${timeSec}`
  return createHash('md5').update(payload, 'utf8').digest('hex').toLowerCase()
}

// Exact Android OpenSDK URL extracted verbatim from DNF Assistant APK (com.tencent.connect.auth.AuthAgent.a).
// Must be generated per-login so `time` & `sign` stay within Tencent's freshness window.
export function buildDnfHelperOAuthUrl(nowMs = Date.now()): string {
  const timeSec = String(Math.floor(nowMs / 1000))
  const sign = computeOpenSdkSign(timeSec)
  return (
    'https://openmobile.qq.com/oauth2.0/m_authorize?' +
    new URLSearchParams({
      response_type: 'token',
      client_id: DNF_HELPER_APP_ID,
      redirect_uri: 'auth://tauth.qq.com/',
      scope: 'all',
      display: 'mobile',
      pf: 'openmobile_android',
      sdkp: 'a',
      sdkv: '3.5.14.lite',
      status_os: '13',
      status_machine: '23113RKC6C',
      status_version: '33',
      cancel_display: '1',
      switch: '1',
      compat_v: '1',
      style: 'qr',
      show_download_ui: 'false',
      sign,
      time: timeSec
    }).toString()
  )
}

const ANDROID_WEBVIEW_UA =
  'Mozilla/5.0 (Linux; Android 13; 23113RKC6C Build/TKQ1.220829.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.0.0 Mobile Safari/537.36'

export interface OAuthTokenFragment {
  accessToken: string
  expiresIn: string
  payToken: string
  openid?: string
}

export function parseAuthRedirectFragment(urlStr: string): OAuthTokenFragment | null {
  if (!/^auth:\/\/tauth\.qq\.com/i.test(urlStr)) return null
  const hashIdx = urlStr.indexOf('#')
  const queryIdx = urlStr.indexOf('?')
  const raw =
    hashIdx >= 0
      ? urlStr.slice(hashIdx + 1)
      : queryIdx >= 0
        ? urlStr.slice(queryIdx + 1)
        : ''
  if (!raw) return null
  const params = new URLSearchParams(raw)
  const accessToken = params.get('access_token') || ''
  if (!accessToken) return null
  return {
    accessToken,
    expiresIn: params.get('expires_in') || '7776000',
    payToken: params.get('pay_token') || '',
    openid: params.get('openid') || undefined
  }
}

export function parseQqOpenIdResponse(rawText: string): string | null {
  const start = rawText.indexOf('{')
  const end = rawText.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const obj = JSON.parse(rawText.slice(start, end + 1)) as { openid?: string }
    return obj.openid ? String(obj.openid).trim() : null
  } catch {
    return null
  }
}

export class DnfHelperAuthManager {
  private win: BrowserWindow | null = null
  private readonly store: ConfigStore
  private readonly qqAuth: QqAuthManager
  private readonly logger: FileLogger
  private readonly onAuthChanged?: (snapshot: AuthSnapshot) => void

  constructor(params: {
    store: ConfigStore
    qqAuth: QqAuthManager
    logger: FileLogger
    onAuthChanged?: (snapshot: AuthSnapshot) => void
  }) {
    this.store = params.store
    this.qqAuth = params.qqAuth
    this.logger = params.logger
    this.onAuthChanged = params.onAuthChanged
  }

  private async fetchHelperUniqueRoleId(
    ses: Electron.Session,
    userId: string,
    token: string,
    uin: string,
    targetRoleId: string
  ): Promise<string | null> {
    for (const [ep, extra] of [
      ['/game/mainroles', {}],
      ['/game/allrolelistv2', { targetUserId: userId }]
    ] as Array<[string, Record<string, string>]>) {
      try {
        const form = new URLSearchParams({
          userId,
          token,
          cGameId: '1006',
          cCurrentGameId: '1006',
          gameId: '1006',
          cSystem: 'android',
          cClientVersionCode: DNF_HELPER_VERSION_CODE,
          cClientVersionName: DNF_HELPER_VERSION_NAME,
          cRand: String(Date.now()),
          ...(uin ? { uin } : {}),
          ...extra
        })
        const res = await ses.fetch(`https://api.dnfhelper.qq.com${ep}`, {
          method: 'POST',
          headers: {
            'Clsq-Verify': buildClsqVerifyHeader(token, uin, userId),
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': `GameHelper/${DNF_HELPER_VERSION_NAME} Android`
          },
          body: form.toString()
        })
        const text = await res.text()
        const json = JSON.parse(text) as unknown
        const resolved = extractUniqueRoleIdFromPayload(json, targetRoleId)
        if (resolved) {
          this.logger.logApp('HELPER_AUTH', `Resolved uniqueRoleId=${resolved} via ${ep}`)
          return resolved
        }
      } catch (err) {
        this.logger.logApp(
          'HELPER_AUTH',
          `Failed resolving uniqueRoleId via ${ep}: ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }
    return null
  }

  private async exchangeForHelperCredentials(
    frag: OAuthTokenFragment
  ): Promise<{ ok: boolean; creds?: DnfHelperCredentials; message: string }> {
    const ses = await this.qqAuth.ensureSessionReady()

    // Step 1: Use openid from auth:// fragment if present, else query /oauth2.0/me
    let openid: string | null = frag.openid || null
    if (!openid) {
      for (const meBase of [
        'https://openmobile.qq.com/oauth2.0/me',
        'https://graph.qq.com/oauth2.0/me'
      ]) {
        const meUrl = `${meBase}?access_token=${encodeURIComponent(frag.accessToken)}&fmt=json`
        const meRes = await ses.fetch(meUrl, {
          method: 'GET',
          headers: { Referer: 'https://openmobile.qq.com/' }
        })
        const meText = await meRes.text()
        openid = parseQqOpenIdResponse(meText)
        if (openid) break
        this.logger.logApp('HELPER_AUTH', `Failed /oauth2.0/me (${meBase}): ${meText.slice(0, 200)}`)
      }
    }
    if (!openid) {
      return { ok: false, message: '获取 QQ openid 失败，请重试' }
    }

    // Step 2: Call DNF Assistant /user/login to dynamically obtain userId & token
    const form = new URLSearchParams({
      loginType: 'qqConnect',
      appId: DNF_HELPER_APP_ID,
      keyType: '1',
      openid,
      accessToken: frag.accessToken,
      expiresIn: frag.expiresIn,
      payToken: frag.payToken,
      cGameId: '1006',
      cCurrentGameId: '1006',
      cSystem: 'android',
      cClientVersionCode: DNF_HELPER_VERSION_CODE,
      cClientVersionName: DNF_HELPER_VERSION_NAME,
      cRand: String(Date.now())
    })

    const loginRes = await ses.fetch('https://api.dnfhelper.qq.com/user/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': `GameHelper/${DNF_HELPER_VERSION_NAME} Android`
      },
      body: form.toString()
    })
    const loginText = await loginRes.text()
    this.logger.logApp(
      'HELPER_AUTH',
      `/user/login status=${loginRes.status} body=${loginText.slice(0, 300)}`
    )

    try {
      const json = JSON.parse(loginText) as {
        result?: number
        returnCode?: number
        returnMsg?: string
        data?: {
          userId?: string | number
          token?: string
          uin?: string | number
          nickname?: string
          avatar?: string
        }
      }

      const data = json.data
      if (data?.userId && data?.token) {
        const current = this.store.getAccount()
        const numericUin = data.uin ? String(data.uin).replace(/\D/g, '') : ''
        const resolvedAvatar =
          (data.avatar ? String(data.avatar).replace(/^http:\/\//i, 'https://') : '') ||
          (numericUin ? getQqAvatarUrl(numericUin) : '')

        // Try to resolve the real 10-digit Assistant uniqueRoleId (different from 8-digit game roleId)
        let resolvedUniqueRoleId = current.helperAuth?.uniqueRoleId || ''
        if (!resolvedUniqueRoleId || resolvedUniqueRoleId === current.roleId) {
          const fetchedUnique = await this.fetchHelperUniqueRoleId(
            ses,
            String(data.userId),
            String(data.token),
            numericUin,
            current.roleId
          )
          if (fetchedUnique) {
            resolvedUniqueRoleId = fetchedUnique
          }
        }
        if (!resolvedUniqueRoleId) {
          resolvedUniqueRoleId = current.roleId || ''
        }

        const creds: DnfHelperCredentials = {
          userId: String(data.userId),
          token: String(data.token),
          uniqueRoleId: resolvedUniqueRoleId,
          cGameId: '10014',
          ...(numericUin ? { uin: numericUin } : {}),
          ...(openid ? { openid } : {}),
          ...(frag.accessToken ? { accessToken: frag.accessToken } : {})
        }
        this.store.updateAccount({
          helperAuth: creds,
          ...(numericUin ? { uin: numericUin } : {}),
          ...(resolvedAvatar ? { avatarUrl: resolvedAvatar } : {}),
          ...(data.nickname ? { nickname: data.nickname } : {})
        })

        // Also silently hydrate DNF Official Web (appid=101491592 via pt4_auth, or 1105742785 direct probe)
        // using the cookies & token from this exact same QR scan — achieving true single-QR dual login!
        let webHydrateMsg = ''
        try {
          const hydrated = await this.qqAuth.hydrateWebSessionFromGraphCookie({
            openid,
            accessToken: frag.accessToken,
            appid: DNF_HELPER_APP_ID,
            expiresIn: frag.expiresIn
          })
          this.logger.logApp(
            'HELPER_AUTH',
            `Silent web hydration ok=${hydrated.ok} msg=${hydrated.message}`
          )
          webHydrateMsg = hydrated.ok ? `（${hydrated.message}）` : `（官网同步提示：${hydrated.message}）`
        } catch (err) {
          this.logger.logApp(
            'HELPER_AUTH',
            `Silent web hydration error: ${err instanceof Error ? err.message : String(err)}`
          )
        }

        const snapshot = await this.qqAuth.getAuthSnapshot()
        this.onAuthChanged?.(snapshot)
        return {
          ok: true,
          creds,
          message: `一码双登成功！DNF 助手 userId=${creds.userId}${webHydrateMsg}`
        }
      }

      return {
        ok: false,
        message: json.returnMsg || `换取助手凭据失败（code=${json.returnCode ?? json.result}）`
      }
    } catch {
      return {
        ok: false,
        message: `解析助手登录响应失败：${loginText.slice(0, 120)}`
      }
    }
  }

  async openHelperLoginWindow(): Promise<{ ok: boolean; message: string }> {
    if (this.win && !this.win.isDestroyed()) {
      this.win.focus()
      return { ok: true, message: '已聚焦 DNF 助手扫码登录窗口' }
    }

    const ses = await this.qqAuth.ensureSessionReady()

    return new Promise((resolve) => {
      let settled = false
      let handlingCallback = false

      const finish = (result: { ok: boolean; message: string }): void => {
        if (settled) return
        settled = true
        resolve(result)
      }

      const win = new BrowserWindow({
        width: 480,
        height: 660,
        title: 'QQ 一码双登（扫一次同时登录 DNF 官网 + DNF 助手）',
        autoHideMenuBar: true,
        webPreferences: {
          session: ses,
          contextIsolation: true,
          nodeIntegration: false
        }
      })

      this.win = win
      win.webContents.setUserAgent(ANDROID_WEBVIEW_UA)

      const handlePossibleCallbackUrl = async (urlStr: string): Promise<boolean> => {
        const frag = parseAuthRedirectFragment(urlStr)
        if (!frag) return false
        if (handlingCallback) return true
        handlingCallback = true

        this.logger.logApp('HELPER_AUTH', 'Captured auth://tauth.qq.com OAuth fragment, exchanging...')
        const exchanged = await this.exchangeForHelperCredentials(frag)
        if (!win.isDestroyed()) {
          win.close()
        }
        finish({ ok: exchanged.ok, message: exchanged.message })
        return true
      }

      const logSafeNav = (stage: string, rawUrl: string): void => {
        const safe = rawUrl
          .replace(/(access_token|pay_token|ptsigx)=[^&#]+/gi, '$1=***')
          .slice(0, 180)
        this.logger.logApp('HELPER_AUTH', `[${stage}] ${safe}`)
      }

      win.webContents.on('will-redirect', (event, url) => {
        logSafeNav('will-redirect', url)
        if (/^auth:\/\/tauth\.qq\.com/i.test(url)) {
          event.preventDefault()
          void handlePossibleCallbackUrl(url)
        }
      })

      win.webContents.on('did-redirect-navigation', (_event, url) => {
        logSafeNav('did-redirect', url)
        if (/^auth:\/\/tauth\.qq\.com/i.test(url)) {
          void handlePossibleCallbackUrl(url)
        }
      })

      win.webContents.on('will-navigate', (event, url) => {
        logSafeNav('will-navigate', url)
        if (/^auth:\/\/tauth\.qq\.com/i.test(url)) {
          event.preventDefault()
          void handlePossibleCallbackUrl(url)
        }
      })

      win.webContents.on('will-frame-navigate', (details) => {
        logSafeNav('will-frame-navigate', details.url)
        if (/^auth:\/\/tauth\.qq\.com/i.test(details.url)) {
          details.preventDefault()
          void handlePossibleCallbackUrl(details.url)
        }
      })

      win.webContents.on('did-fail-load', (_event, _code, _desc, validatedURL) => {
        if (/^auth:\/\/tauth\.qq\.com/i.test(validatedURL)) {
          logSafeNav('did-fail-load', validatedURL)
          void handlePossibleCallbackUrl(validatedURL)
        }
      })

      win.webContents.setWindowOpenHandler(({ url }) => {
        logSafeNav('window-open', url)
        if (/^auth:\/\/tauth\.qq\.com/i.test(url)) {
          void handlePossibleCallbackUrl(url)
        }
        return { action: 'deny' }
      })

      win.on('closed', () => {
        this.win = null
        finish({ ok: false, message: '已关闭 QQ 扫码登录窗口' })
      })

      const oauthUrl = buildDnfHelperOAuthUrl()
      this.logger.logApp('HELPER_AUTH', `Opening signed OpenSDK QR login (appId=${DNF_HELPER_APP_ID})`)
      void win.loadURL(oauthUrl).catch(() => {
        // Ignore ERR_ABORTED (-3) caused by m_authorize's immediate JS location.replace redirect
      })
    })
  }
}
