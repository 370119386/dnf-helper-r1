import { createHmac } from 'crypto'
import type { AccountProfile, ChronicleStepConfig, StepExecutionResult } from '@shared/types'
import type { FetcherFn } from '../engine/amsEngine'

const CHRONICLE_TGH_APPID = '1000045'
const CHRONICLE_HMAC_SECRET = 'nKJH89hh@8yoHJ98y&IOhIUt9hbOh98ht'
const CHRONICLE_APPID_TASK = '1000042'
const CHRONICLE_GAME_ID = '1006'
const CHRONICLE_SUB_GAME_ID = '10014'
const CHRONICLE_APP_ID = '1105742785'
const CHRONICLE_VERSION_CODE = '2104150001'
const CHRONICLE_VERSION_NAME = '4.15.0'

// Chronicle 4.0 endpoints (upgraded from mwegame.qq.com -> dzhu.qq.com)
const YOYO_BASE = 'https://dzhu.qq.com/yoyo'
const PEAK_BASE = 'https://dzhu.qq.com/peak'
const NATIVE_API_BASE = 'https://api.dnfhelper.qq.com'

// Exact WebView User-Agent from DNF Assistant APK (com.tencent.gamehelper.webview.p1.i + k6.a.b=10014):
// defaultUA + " GH_QQConnect " + String.format("GameHelper_%s/%s", 10014, 2104150001)
const CHRONICLE_WEBVIEW_UA =
  `Mozilla/5.0 (Linux; Android 13; 23113RKC6C Build/TKQ1.220829.002; wv) ` +
  `AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.0.0 Mobile Safari/537.36 ` +
  `GH_QQConnect GameHelper_${CHRONICLE_SUB_GAME_ID}/${CHRONICLE_VERSION_CODE}`

function rfc3986Encode(input: string): string {
  return encodeURIComponent(input)
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/~/g, '%7E')
    .replace(/!/g, '%21')
    .replace(/\*/g, '%2A')
    .replace(/'/g, '%27')
}

/**
 * Exact signature algorithm extracted from Tencent's Chronicle 4.0 (`umi.5ddee7ce.js`):
 * HmacSHA1( `${METHOD}&${rfc3986(path)}&${rfc3986(sortedQuery)}`, CHRONICLE_HMAC_SECRET ) -> Base64
 */
export function signChronicleRequest(
  method: string,
  path: string,
  params: Record<string, string | number | undefined>
): string {
  const sortedQuery = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined)
    .map((k) => `${k}=${params[k]}`)
    .join('&')
  const baseStr = `${method.toUpperCase()}&${rfc3986Encode(path)}&${rfc3986Encode(sortedQuery)}`
  return createHmac('sha1', CHRONICLE_HMAC_SECRET).update(baseStr).digest('base64')
}

export function buildClsqVerifyHeader(token: string, uin: string, userId: string): string {
  return Buffer.from(`${token};${uin};${userId}`, 'utf-8').toString('base64')
}

/**
 * Extract the real 10-digit DNF Assistant `uniqueRoleId` from `/game/mainroles` or `/game/allrolelistv2`.
 */
export function extractUniqueRoleIdFromPayload(
  payload: unknown,
  targetRoleId?: string
): string | null {
  const matches: Array<{ uniqueRoleId: string; roleId: string; isMain: boolean }> = []
  const seen = new Set<unknown>()

  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }
    const obj = node as Record<string, unknown>
    const rawUnique = obj.uniqueRoleId ?? obj.unique_role_id ?? obj.sUniqueRoleId
    if (rawUnique !== undefined && rawUnique !== null && String(rawUnique).trim()) {
      const uniqueStr = String(rawUnique).trim()
      const roleStr = String(obj.roleId ?? obj.sRoleId ?? obj.role_id ?? '').trim()
      const isMain = Number(obj.isMainRole ?? obj.is_main_role ?? obj.mainRole ?? 0) === 1
      matches.push({ uniqueRoleId: uniqueStr, roleId: roleStr, isMain })
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') walk(val)
    }
  }

  walk(payload)
  if (matches.length === 0) return null

  const cleanTarget = (targetRoleId || '').trim()
  if (cleanTarget) {
    const exact = matches.find((m) => m.roleId === cleanTarget)
    if (exact) return exact.uniqueRoleId
  }
  const main = matches.find((m) => m.isMain)
  if (main) return main.uniqueRoleId
  return matches[0].uniqueRoleId
}

function formatLocalDateYmd(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

interface ChronicleTaskItem {
  mActionId?: string
  pActionId?: string
  name?: string
  mExp?: number
  pExp?: number
  mStatus?: number
  pStatus?: number
  jumpUrl?: string
}

interface ChronicleBasicGift {
  sLbCode?: string
  giftName?: string
  sName?: string
  name?: string
  isLock?: number
  isUsed?: number
  iLbSel1?: number
  level?: number
  giftNum?: number
}

interface ChronicleSignGift {
  sLbcode?: string
  sName?: string
  date?: string
  sDays?: string
  status?: number
}

interface ChronicleMonthSignItem {
  sDays?: string
  sLbcode?: string
  sName?: string
  isToday?: boolean
  giftStatus?: number
  signStatus?: number
  iLbSel1?: number
  mExp?: number
  pExp?: number
}

export async function runChronicleAutomation(params: {
  account: AccountProfile
  activityId: string
  activityName: string
  stepId: string
  stepName: string
  config: ChronicleStepConfig
  fetcher: FetcherFn
  sessionOpenid?: string
  sessionAccessToken?: string
  onSubLog?: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void
  sleep?: (ms: number) => Promise<void>
}): Promise<StepExecutionResult> {
  const startedAt = Date.now()
  const timestamp = new Date().toISOString()
  const helper = params.account.helperAuth
  const sleep = params.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))

  if (!helper?.userId || !helper?.token) {
    return {
      stepId: params.stepId,
      stepName: params.stepName,
      activityId: params.activityId,
      activityName: params.activityName,
      outcome: 'not_qualified',
      retCode: 'NO_HELPER_TOKEN',
      message: '尚未配置 DNF 助手凭据（userId / token），请先在「QQ 账号」页点击「QQ 一码双登」',
      rewards: [],
      rawPreview: 'missing helperAuth.userId or helperAuth.token',
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }

  const rawUin = helper.uin || params.account.uin || ''
  const uin = /^\d{5,15}$/.test(rawUin) ? rawUin : rawUin.replace(/^QC:/i, '')
  const userId = helper.userId.trim()
  const token = helper.token.trim()
  const sPartition = (params.account.areaId || '').trim()
  const sRoleId = (params.account.roleId || '').trim()
  let uniqueRoleId = (helper.uniqueRoleId || sRoleId).trim()
  const appOpenid = (helper.openid || params.sessionOpenid || '').trim()
  const accessToken = (helper.accessToken || params.sessionAccessToken || '').trim()

  // Exact DNF Assistant WebView cookies (com.tencent.gamehelper.webview.k.c) for dzhu.qq.com
  const kcCookieParts: string[] = ['acctype=qc']
  if (uin) kcCookieParts.push(`uin=o0${uin}`)
  if (appOpenid) {
    kcCookieParts.push(
      `openid=${appOpenid}`,
      `openId=${appOpenid}`,
      `appOpenid=${appOpenid}`,
      `appOpenId=${appOpenid}`
    )
  }
  if (accessToken) {
    kcCookieParts.push(`access_token=${accessToken}`, `accessToken=${accessToken}`)
  }
  kcCookieParts.push(`appid=${CHRONICLE_APP_ID}`, `appId=${CHRONICLE_APP_ID}`)
  const kcCookieHeader = appOpenid && accessToken ? kcCookieParts.join('; ') : ''

  const baseHeaders: Record<string, string> = {
    'Clsq-Verify': buildClsqVerifyHeader(token, uin, userId),
    Referer: 'https://dzhu.qq.com/fe/dnf/calculation4.0/',
    Origin: 'https://dzhu.qq.com',
    'User-Agent': CHRONICLE_WEBVIEW_UA,
    ...(kcCookieHeader ? { Cookie: kcCookieHeader } : {})
  }

  const nativePost = async (
    subPath: string,
    extra: Record<string, string> = {}
  ): Promise<Record<string, unknown>> => {
    const payload: Record<string, string> = {
      userId,
      token,
      cGameId: CHRONICLE_GAME_ID,
      cCurrentGameId: CHRONICLE_GAME_ID,
      gameId: CHRONICLE_GAME_ID,
      cSystem: 'android',
      cClientVersionCode: CHRONICLE_VERSION_CODE,
      cClientVersionName: CHRONICLE_VERSION_NAME,
      cRand: String(Date.now()),
      uin,
      ...extra
    }
    const res = await params.fetcher(`${NATIVE_API_BASE}${subPath}`, {
      method: 'POST',
      headers: {
        'Clsq-Verify': buildClsqVerifyHeader(token, uin, userId),
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': `GameHelper/${CHRONICLE_VERSION_NAME} Android`
      },
      body: new URLSearchParams(payload).toString()
    })
    const text = await res.text()
    try {
      return JSON.parse(text) as Record<string, unknown>
    } catch {
      return { returnCode: -1, returnMsg: text.slice(0, 200) }
    }
  }

  // Dynamically resolve the 10-digit Assistant uniqueRoleId when only 8-digit game roleId is saved
  if (!uniqueRoleId || uniqueRoleId === sRoleId) {
    for (const [ep, ex] of [
      ['/game/mainroles', {}],
      ['/game/allrolelistv2', { targetUserId: userId }],
      ['/game/allrolelist', { targetUserId: userId }]
    ] as Array<[string, Record<string, string>]>) {
      try {
        const roleRes = await nativePost(ep, ex)
        const resolved = extractUniqueRoleIdFromPayload(roleRes, sRoleId)
        if (resolved && resolved !== sRoleId) {
          uniqueRoleId = resolved
          params.onSubLog?.('info', `编年有礼 4.0：已自动解析助手 uniqueRoleId=${uniqueRoleId}`)
          break
        }
      } catch {
        // Ignore and try next role endpoint
      }
    }
  }

  // Exact 4.0 `yvOp` default parameter shape from `umi.5ddee7ce.js`
  const buildPeakFo = (): Record<string, string> => ({
    userId,
    gameId: CHRONICLE_GAME_ID,
    sPartition,
    sRoleId,
    game_code: 'dnf',
    token,
    uin,
    uniqueRoleId,
    openid: '',
    ...(appOpenid ? { appOpenid } : {}),
    ...(accessToken ? { accessToken } : {})
  })

  const buildBaseFo = (): Record<string, string> => ({
    ...buildPeakFo(),
    cGameId: helper.cGameId || CHRONICLE_SUB_GAME_ID,
    cCurrentGameId: helper.cGameId || CHRONICLE_SUB_GAME_ID,
    cSystem: 'android',
    cClientVersionCode: CHRONICLE_VERSION_CODE,
    cClientVersionName: CHRONICLE_VERSION_NAME
  })

  const yoyoPost = async (
    subPath: string,
    extra: Record<string, string> = {}
  ): Promise<Record<string, unknown>> => {
    const path = `/yoyo${subPath}`
    const payload: Record<string, string> = {
      ...buildBaseFo(),
      ...extra,
      cRand: String(Date.now()),
      tghappid: CHRONICLE_TGH_APPID
    }
    const sig = signChronicleRequest('POST', path, payload)
    const body = new URLSearchParams({ ...payload, sig }).toString()
    const res = await params.fetcher(`${YOYO_BASE}${subPath}`, {
      method: 'POST',
      headers: {
        ...baseHeaders,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
      },
      body
    })
    const text = await res.text()
    try {
      return JSON.parse(text) as Record<string, unknown>
    } catch {
      return { returnCode: -1, returnMsg: text.slice(0, 200) }
    }
  }

  const peakGet = async (
    subPath: string,
    extra: Record<string, string> = {}
  ): Promise<Record<string, unknown>> => {
    const path = `/peak${subPath}`
    const query: Record<string, string> = {
      ...buildPeakFo(),
      ...extra,
      appidTask: CHRONICLE_APPID_TASK,
      cRand: String(Date.now()),
      tghappid: CHRONICLE_TGH_APPID
    }
    const sig = signChronicleRequest('GET', path, query)
    const qs = new URLSearchParams({ ...query, sig }).toString()
    const res = await params.fetcher(`${PEAK_BASE}${subPath}?${qs}`, {
      method: 'GET',
      headers: baseHeaders
    })
    const text = await res.text()
    try {
      return JSON.parse(text) as Record<string, unknown>
    } catch {
      return { code: -1, msg_err: text.slice(0, 200) }
    }
  }

  let cachedMomentId: string | null = null
  const fetchSampleMomentId = async (): Promise<string | null> => {
    if (cachedMomentId) return cachedMomentId
    for (const [ep, extra] of [
      ['/moment/getlastmoment', { page: '1', pageSize: '10', num: '10' }],
      ['/moment/cirrecomoments', { page: '1', pageSize: '10', num: '10' }],
      ['/moment/home', { page: '1', pageSize: '10', num: '10', type: '0' }],
      ['/moment/feedlist', { page: '1', pageSize: '10', num: '10', type: '0' }]
    ] as Array<[string, Record<string, string>]>) {
      const feed = await nativePost(ep, extra)
      const data = feed.data as Record<string, unknown> | undefined
      const candidates = [
        data?.list,
        data?.moments,
        data?.momentList,
        data?.feedList,
        data?.feeds,
        data?.items,
        feed.list,
        Array.isArray(data) ? data : undefined
      ]
      for (const arr of candidates) {
        if (Array.isArray(arr) && arr.length > 0) {
          const first = arr[0] as Record<string, unknown>
          const nested = (first.moment as Record<string, unknown> | undefined) ?? first
          const id = String(
            nested.momentId || nested.id || nested.iId || first.momentId || first.id || ''
          )
          if (id) {
            cachedMomentId = id
            return id
          }
        }
      }
    }
    return null
  }

  const executeNativeBehavior = async (task: ChronicleTaskItem): Promise<void> => {
    const name = task.name || ''
    const actionId = String(task.mActionId || '')

    if (/排行/.test(name)) {
      const locRes = await yoyoPost('/share/getalllocations')
      const profRes = await yoyoPost('/share/getlbsprofessionlist', { gameId: CHRONICLE_GAME_ID })
      const locList = Array.isArray(locRes.data)
        ? (locRes.data as Array<Record<string, unknown>>)
        : []
      const jobList = Array.isArray((profRes.data as Record<string, unknown> | undefined)?.jobList)
        ? ((profRes.data as Record<string, unknown>).jobList as Array<Record<string, unknown>>)
        : []
      const code = String(locList[0]?.fullId || '440000')
      const roleJobId = String(jobList[0]?.szCareerId || '0')
      const rankRes = await yoyoPost('/share/getlbsranklist', {
        gameId: CHRONICLE_GAME_ID,
        type: '1',
        roleJobId,
        code,
        isShare: '1'
      })
      params.onSubLog?.(
        'info',
        `编年行为[查看地区排行榜] => code=${code}, ret=${String(rankRes.returnCode ?? rankRes.result ?? 'ok')}`
      )
    } else if (/圈子/.test(name)) {
      const reco = await nativePost('/circle/getrecocirclelist', { page: '1', pageSize: '10' })
      const list = Array.isArray((reco.data as Record<string, unknown> | undefined)?.list)
        ? ((reco.data as Record<string, unknown>).list as Array<Record<string, unknown>>)
        : []
      const cleId = String(list[0]?.cleId || list[0]?.circleId || list[0]?.id || '1')
      const detail = await nativePost('/circle/detail', { cleId })
      await nativePost('/circle/bevisit', { cleId })
      params.onSubLog?.(
        'info',
        `编年行为[进入圈子详细页] => cleId=${cleId}, ret=${String(detail.returnCode ?? detail.result ?? 'ok')}`
      )
    } else if (/点赞|点个赞/.test(name)) {
      const momentId = await fetchSampleMomentId()
      const likeRes = await nativePost('/moment/like', {
        ...(momentId ? { momentId } : {}),
        roleId: sRoleId,
        type: '1'
      })
      params.onSubLog?.(
        'info',
        `编年行为[动态点赞] => momentId=${momentId ?? 'default'}, ret=${String(likeRes.returnCode ?? likeRes.result ?? 'ok')}`
      )
    } else if (/分享|周报/.test(name)) {
      const shareRes = await nativePost('/user/sharecallback', {
        source: /周报/.test(name) ? 'weekreport' : 'moment',
        action: '1',
        id: actionId || '1'
      })
      params.onSubLog?.(
        'info',
        `编年行为[分享回调:${name}] => ret=${String(shareRes.returnCode ?? shareRes.result ?? 'ok')}`
      )
    } else if (/浏览|阅读|资讯|内容|动态/.test(name)) {
      const momentId = await fetchSampleMomentId()
      if (momentId) {
        const detailRes = await nativePost('/moment/detail', { momentId })
        params.onSubLog?.(
          'info',
          `编年行为[浏览动态] => momentId=${momentId}, ret=${String(detailRes.returnCode ?? detailRes.result ?? 'ok')}`
        )
      } else {
        const infoList = await nativePost('/game/listinfov2', {
          page: '1',
          pageSize: '10',
          type: '0'
        })
        const infoArr = Array.isArray((infoList.data as Record<string, unknown> | undefined)?.list)
          ? ((infoList.data as Record<string, unknown>).list as Array<Record<string, unknown>>)
          : []
        const infoId = String(infoArr[0]?.iInfoId || infoArr[0]?.infoId || infoArr[0]?.id || '')
        const detailRes = infoId
          ? await nativePost('/game/infocolumndetail', { infoId, iInfoId: infoId })
          : infoList
        params.onSubLog?.(
          'info',
          `编年行为[浏览资讯] => infoId=${infoId || 'list'}, ret=${String(detailRes.returnCode ?? detailRes.result ?? 'ok')}`
        )
      }
    }

    // Always follow up with Chronicle actionreport
    if (actionId) {
      const rep = await yoyoPost('/dnf/actionreport', { actionId })
      params.onSubLog?.(
        'info',
        `编年上报 actionreport【${name || actionId}】(actionId=${actionId}) => ${String(rep.returnMsg || rep.result || 'ok')}`
      )
    }
  }

  const rewards: string[] = []
  let claimedExpCount = 0
  let claimedGiftCount = 0
  let reportedCount = 0

  try {
    // 1. Fetch current task list
    const taskRes = await yoyoPost('/dnf/getusertasklist')
    if (Number(taskRes.returnCode) === -30003) {
      return {
        stepId: params.stepId,
        stepName: params.stepName,
        activityId: params.activityId,
        activityName: params.activityName,
        outcome: 'auth_expired',
        retCode: '-30003',
        message: 'DNF 助手登录态失效（token 过期或已在手机/模拟器另行登录），请在账号页点击「QQ 一码双登」刷新',
        rewards: [],
        rawPreview: JSON.stringify(taskRes).slice(0, 260),
        durationMs: Date.now() - startedAt,
        timestamp
      }
    }

    const extractTasks = (resObj: Record<string, unknown>): ChronicleTaskItem[] => {
      const data = resObj.data as Record<string, unknown> | undefined
      if (!data) return []
      const all: ChronicleTaskItem[] = []
      for (const key of ['taskList', 'dailyTaskList', 'weeklyTaskList', 'tasks', 'list']) {
        const arr = data[key]
        if (Array.isArray(arr)) {
          all.push(...(arr as ChronicleTaskItem[]))
        }
      }
      return all
    }

    let tasks = extractTasks(taskRes)
    params.onSubLog?.(
      'info',
      `编年有礼 4.0：读取到 ${tasks.length} 个任务项（uniqueRoleId=${uniqueRoleId}，accessToken=${accessToken ? '有' : '无'}）`
    )

    // 2. Execute real behavior HTTP calls + actionreport for unfinished non-game tasks
    if (params.config.reportBehaviors !== false) {
      const unfinished = tasks.filter(
        (t) =>
          t.mStatus === 0 &&
          t.mActionId &&
          t.mActionId !== '001' &&
          !/签到|地下城|登录游戏|在线|通关/.test(t.name || '')
      )
      for (const task of unfinished) {
        await executeNativeBehavior(task)
        reportedCount += 1
        await sleep(600)
      }

      if (unfinished.length > 0) {
        const refreshed = await yoyoPost('/dnf/getusertasklist')
        const refreshedList = extractTasks(refreshed)
        if (refreshedList.length > 0) tasks = refreshedList
      }
    }

    // 3. Claim all claimable task exp (mStatus === 2, or sign task 001 when mStatus === 0, plus partner pStatus === 2)
    let signTaskClaimed = false
    if (params.config.claimTasks !== false) {
      for (const task of tasks) {
        const isSignTask = task.mActionId === '001' || /签到/.test(task.name || '')
        if (task.mActionId && (task.mStatus === 2 || (isSignTask && task.mStatus === 0))) {
          const claim = await yoyoPost('/dnf/doactionincrexp', {
            actionId: String(task.mActionId),
            accType: 'qc',
            ...(accessToken ? { accessToken } : {})
          })
          if (Number(claim.result) === 0 || Number(claim.returnCode) === 0) {
            claimedExpCount += 1
            if (isSignTask) signTaskClaimed = true
            rewards.push(`${task.name || task.mActionId} (+${task.mExp ?? 0}经验)`)
            params.onSubLog?.('success', `编年领经验成功：【${task.name}】+${task.mExp ?? 0}`)
          } else {
            params.onSubLog?.(
              'info',
              `编年任务【${task.name}】：${String(claim.returnMsg || claim.msg || '不可领取')}`
            )
          }
          await sleep(450)
        }

        if (task.pActionId && task.pStatus === 2) {
          const claimP = await yoyoPost('/dnf/doactionincrexp', {
            actionId: String(task.pActionId),
            accType: 'qc',
            ...(accessToken ? { accessToken } : {})
          })
          if (Number(claimP.result) === 0 || Number(claimP.returnCode) === 0) {
            claimedExpCount += 1
            rewards.push(`搭档奖励:${task.name || task.pActionId} (+${task.pExp ?? 0}经验)`)
            params.onSubLog?.('success', `编年搭档奖励成功：【${task.name}】+${task.pExp ?? 0}`)
          }
          await sleep(450)
        }
      }
    }

    // 4. Claim daily 7-day sign-in gift (Chronicle 4.0: /yoyo/dnf/getmonthsigngifts + /peak/list/sign -> /peak/send/sign + cumulative reward)
    if (params.config.claimSign !== false) {
      const todayYmd = formatLocalDateYmd()
      const [monthSignRes, signListRes] = await Promise.all([
        yoyoPost('/dnf/getmonthsigngifts'),
        peakGet('/list/sign')
      ])

      const signGifts: ChronicleSignGift[] = Array.isArray(signListRes.gifts)
        ? (signListRes.gifts as ChronicleSignGift[])
        : []

      const claimedSignKeys = new Set<string>()
      const claimOneSignGift = async (
        amsid: string,
        dateStr: string,
        label: string
      ): Promise<void> => {
        const key = `${amsid}:${dateStr}`
        if (!amsid || claimedSignKeys.has(key)) return
        claimedSignKeys.add(key)

        const sendRes = await peakGet('/send/sign', {
          amsid,
          date: dateStr,
          num: '1'
        })
        if (sendRes.msg === 'success' || Number(sendRes.code) === 200) {
          claimedGiftCount += 1
          rewards.push(label)
          params.onSubLog?.('success', `编年每日签到礼包领取成功：${label}`)
        } else {
          params.onSubLog?.(
            'warn',
            `编年签到礼包【${label}】：${String(sendRes.msg_err || sendRes.msg || sendRes.code)} (code=${String(sendRes.code ?? '')})`
          )
        }
        await sleep(500)
      }

      // 4a. Check Chronicle 4.0 `monthSignGifts` (matches「DNF助手签到 -> 领取」button where `isToday && giftStatus === 0`)
      const monthData = monthSignRes.data
      let todayMonthItem: ChronicleMonthSignItem | undefined
      if (monthData && typeof monthData === 'object' && !Array.isArray(monthData)) {
        const map = monthData as Record<string, ChronicleMonthSignItem>
        todayMonthItem =
          Object.values(map).find((item) => Boolean(item?.isToday)) || map[todayYmd]
      } else if (Array.isArray(monthData)) {
        todayMonthItem = (monthData as ChronicleMonthSignItem[]).find(
          (item) => Boolean(item?.isToday) || item?.sDays === todayYmd
        )
      }

      if (todayMonthItem) {
        if (Number(todayMonthItem.signStatus) === 0 && !signTaskClaimed) {
          const signExp = await yoyoPost('/dnf/doactionincrexp', {
            actionId: '001',
            accType: 'qc',
            ...(accessToken ? { accessToken } : {})
          })
          if (Number(signExp.result) === 0 || Number(signExp.returnCode) === 0) {
            claimedExpCount += 1
            signTaskClaimed = true
            rewards.push(`DNF助手签到 (+${todayMonthItem.mExp ?? 10}经验)`)
            params.onSubLog?.(
              'success',
              `编年助手签到成功：+${todayMonthItem.mExp ?? 10} 经验`
            )
          }
          await sleep(400)
        }

        if (Number(todayMonthItem.giftStatus) === 0) {
          const matchedPeak = signGifts.find(
            (g) =>
              (todayMonthItem?.sDays &&
                (g.sDays === todayMonthItem.sDays || g.date === todayMonthItem.sDays)) ||
              (todayMonthItem?.sLbcode && g.sLbcode === todayMonthItem.sLbcode)
          )
          const amsid = String(todayMonthItem.sLbcode || matchedPeak?.sLbcode || '')
          const dateStr = String(matchedPeak?.date || todayMonthItem.sDays || todayYmd)
          const label = todayMonthItem.sName || matchedPeak?.sName || `今日签到礼包(${dateStr})`
          await claimOneSignGift(amsid, dateStr, label)
        }
      }

      // 4b. Fallback scan of `/peak/list/sign` for any directly claimable items (status 0 or 3)
      for (const gift of signGifts) {
        if ((gift.status === 0 || gift.status === 3) && gift.sLbcode) {
          await claimOneSignGift(
            gift.sLbcode,
            gift.date || gift.sDays || todayYmd,
            gift.sName || `签到礼包(${gift.sLbcode})`
          )
        }
      }

      // 4c. Monthly cumulative sign-in reward (`/yoyo/dnf/signcumulativereward`)
      const cumRes = await yoyoPost('/dnf/signcumulativereward')
      if (
        Number(cumRes.returnCode) === 0 &&
        Number(cumRes.result) === 0 &&
        Array.isArray(cumRes.data) &&
        cumRes.data.length > 0
      ) {
        claimedGiftCount += cumRes.data.length
        for (const item of cumRes.data as Array<Record<string, unknown>>) {
          const label = String(item.sAvatarName || item.name || item.giftName || '月累签奖励')
          rewards.push(label)
          params.onSubLog?.('success', `编年累签奖励领取成功：${label}`)
        }
      }
    }

    // 5. Claim all unlocked level rewards (Chronicle 4.0 One-Click `/peak/batchSend/basic` + fallback `/peak/send/basic`)
    if (params.config.claimLevelRewards !== false) {
      const basicRes = await peakGet('/list/basic')
      const lists: Array<{ mold: number; items: ChronicleBasicGift[] }> = [
        {
          mold: 1,
          items: Array.isArray(basicRes.basic1List)
            ? (basicRes.basic1List as ChronicleBasicGift[])
            : []
        },
        {
          mold: 2,
          items: Array.isArray(basicRes.basic2List)
            ? (basicRes.basic2List as ChronicleBasicGift[])
            : []
        }
      ]

      const unclaimed: Array<{ mold: number; gift: ChronicleBasicGift }> = []
      for (const group of lists) {
        for (const gift of group.items) {
          if (gift.isUsed === 0 && gift.isLock === 0 && gift.sLbCode) {
            unclaimed.push({ mold: group.mold, gift })
          }
        }
      }

      if (unclaimed.length > 0) {
        params.onSubLog?.(
          'info',
          `编年有礼 4.0：检测到 ${unclaimed.length} 个未领等级奖励，执行一键领取 (/peak/batchSend/basic)...`
        )
        const batchRes = await peakGet('/batchSend/basic', { num: '1' })
        const batchSendNum = Number(batchRes.sendNum ?? 0)
        if (Number(batchRes.code) === 200 && batchSendNum > 0) {
          claimedGiftCount += batchSendNum
          const batchGifts = Array.isArray(batchRes.basicGifts)
            ? (batchRes.basicGifts as ChronicleBasicGift[])
            : []
          const names =
            batchGifts.length > 0
              ? batchGifts.map(
                  (g) => g.giftName || g.sName || g.name || `等级礼包(${g.sLbCode || ''})`
                )
              : unclaimed.map(
                  ({ gift }) => gift.giftName || gift.sName || `等级礼包(${gift.sLbCode})`
                )
          rewards.push(...names)
          params.onSubLog?.(
            'success',
            `编年等级奖励一键领取成功（共 ${batchSendNum} 个）：${names.join('、')}`
          )
        } else {
          const batchCode = Number(batchRes.code ?? -1)
          params.onSubLog?.(
            'warn',
            `编年一键领取返回：${String(batchRes.msg_err || batchRes.msg || batchRes.code)} (code=${String(batchRes.code ?? '')}, uniqueRoleId=${uniqueRoleId}, hasAccessToken=${Boolean(accessToken)}, hasOpenid=${Boolean(appOpenid)})`
          )
          // Fallback to per-item /peak/send/basic only if batchSend did not fail with version/auth error 51
          if (batchCode !== 51) {
            for (const { mold, gift } of unclaimed) {
              if (!gift.sLbCode) continue
              const sendRes = await peakGet('/send/basic', {
                isLock: '0',
                amsid: gift.sLbCode,
                iLbSel1: String(gift.iLbSel1 ?? 0),
                num: '1',
                mold: String(mold)
              })
              if (sendRes.msg === 'success' || Number(sendRes.code) === 200) {
                claimedGiftCount += 1
                const giftLabel = gift.giftName || gift.sName || `等级礼包(${gift.sLbCode})`
                rewards.push(giftLabel)
                params.onSubLog?.('success', `编年等级奖励领取成功：${giftLabel}`)
              } else {
                params.onSubLog?.(
                  'warn',
                  `编年等级奖励【${gift.giftName || gift.sLbCode}】：${String(sendRes.msg_err || sendRes.msg || sendRes.code)} (code=${String(sendRes.code ?? '')})`
                )
              }
              await sleep(550)
            }
          }
        }
      }
    }

    const totalClaimed = claimedExpCount + claimedGiftCount
    return {
      stepId: params.stepId,
      stepName: params.stepName,
      activityId: params.activityId,
      activityName: params.activityName,
      outcome: totalClaimed > 0 ? 'success' : 'already_claimed',
      retCode: '0',
      message:
        totalClaimed > 0
          ? `编年有礼 4.0 完成：上报行为 ${reportedCount} 项，领经验 ${claimedExpCount} 项，领签到/等级礼包 ${claimedGiftCount} 个`
          : `编年有礼 4.0 已检查（上报行为 ${reportedCount} 项，暂无新的可领经验或等级奖励）`,
      rewards,
      rawPreview: `tasks=${tasks.length}, reported=${reportedCount}, exp=${claimedExpCount}, gifts=${claimedGiftCount}`,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      stepId: params.stepId,
      stepName: params.stepName,
      activityId: params.activityId,
      activityName: params.activityName,
      outcome: 'error',
      retCode: null,
      message: `编年有礼执行异常：${msg}`,
      rewards,
      rawPreview: msg,
      durationMs: Date.now() - startedAt,
      timestamp
    }
  }
}
