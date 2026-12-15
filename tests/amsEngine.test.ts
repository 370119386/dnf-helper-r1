import { describe, expect, it, vi } from 'vitest'
import { computeGtk } from '@shared/gtk'
import type { AccountProfile, ActivityConfig, AppSettings } from '@shared/types'
import { buildStepRequest, executeActivityStep } from '../src/main/engine/amsEngine'
import { parseTencentApiResponse } from '../src/main/engine/parser'
import { runActivitiesBatch } from '../src/main/engine/runner'
import { analyzeNetworkRequest } from '../src/main/sniffer/requestAnalyzer'

const mockAccount: AccountProfile = {
  id: 'default',
  label: 'Test',
  partition: 'persist:test',
  uin: '12345678',
  nickname: null,
  avatarUrl: null,
  areaId: '11',
  areaName: '广东一区',
  roleId: '99999',
  roleName: '测试角色',
  lastLoginAt: null
}

const mockSettings: AppSettings = {
  minDelayMs: 0,
  maxDelayMs: 0,
  defaultMaxRetries: 2,
  stopOnAuthExpired: true
}

const mockCookieResolver = {
  getCookiesForUrl: async () => ({
    uin: 'o012345678',
    skey: '@skey123',
    p_skey: 'pskey_abc123'
  })
}

describe('Tencent AMS / IDE response parser', () => {
  it('parses classic AMS success response with rewards', () => {
    const raw = JSON.stringify({
      ret: '0',
      flowRet: { iRet: '0', sMsg: 'ok' },
      modRet: {
        iRet: '0',
        sMsg: '领取成功',
        sPackageName: '黑钻7天'
      }
    })
    const parsed = parseTencentApiResponse(raw, 200)
    expect(parsed.outcome).toBe('success')
    expect(parsed.rewards).toEqual(['黑钻7天'])
    expect(parsed.message).toContain('黑钻7天')
  })

  it('parses JSONP already-claimed responses', () => {
    const raw = 'var ams_cb = {"ret":"0","flowRet":{"iRet":"600","sMsg":"您今天已经领取过该礼包了"}};'
    const parsed = parseTencentApiResponse(raw, 200)
    expect(parsed.outcome).toBe('already_claimed')
    expect(parsed.retCode).toBe('600')
  })

  it('detects auth expiration and rate limiting', () => {
    const authRes = parseTencentApiResponse('{"ret":"101","msg":"请先登录"}', 200)
    expect(authRes.outcome).toBe('auth_expired')

    const busyRes = parseTencentApiResponse('{"ret":"190001","sMsg":"系统繁忙，请稍后再试"}', 200)
    expect(busyRes.outcome).toBe('rate_limited')
  })
})

describe('AMS / IDE request builder & runner', () => {
  const sampleActivity: ActivityConfig = {
    id: 'act-1',
    name: '测试活动',
    description: '',
    category: '官网活动',
    url: 'https://dnf.qq.com/cp/a20260101test/',
    enabled: true,
    createdAt: '',
    updatedAt: '',
    steps: [
      {
        id: 's1',
        name: '经典 AMS 领奖',
        enabled: true,
        kind: 'ams',
        ams: {
          sServiceType: 'dnf',
          iActivityId: '600001',
          iFlowId: '1000002'
        }
      },
      {
        id: 's2',
        name: '星图 IDE 领奖',
        enabled: true,
        kind: 'ide',
        ide: {
          iChartId: '300001',
          sIdeToken: 'tok_xyz'
        }
      }
    ]
  }

  it('builds classic AMS POST request with computed g_tk and referer', async () => {
    const built = await buildStepRequest(
      mockAccount,
      sampleActivity,
      sampleActivity.steps[0],
      mockCookieResolver
    )
    expect(built.method).toBe('POST')
    expect(built.url).toContain('comm.ams.game.qq.com/ams/ame/amesvr')
    expect(built.url).toContain('iActivityId=600001')
    expect(built.headers.Referer).toBe('https://dnf.qq.com/cp/a20260101test/')
    expect(built.body).toContain('iFlowId=1000002')
    expect(built.body).toContain(`g_tk=${computeGtk('pskey_abc123')}`)
  })

  it('builds Xingtu IDE POST request cleanly', async () => {
    const built = await buildStepRequest(
      mockAccount,
      sampleActivity,
      sampleActivity.steps[1],
      mockCookieResolver
    )
    expect(built.url).toBe('https://comm.ams.game.qq.com/ide/')
    expect(built.body).toContain('iChartId=300001')
    expect(built.body).toContain('sIdeToken=tok_xyz')
  })

  it('retries on rate limit and aggregates rewards in batch runner', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        text: async () => JSON.stringify({ ret: '190001', sMsg: '系统繁忙，请稍后再试' })
      })
      .mockResolvedValueOnce({
        status: 200,
        text: async () =>
          JSON.stringify({
            ret: '0',
            modRet: { iRet: '0', sMsg: 'ok', sPackageName: '疲劳药30点' }
          })
      })
      .mockResolvedValueOnce({
        status: 200,
        text: async () => JSON.stringify({ ret: 0, jData: { iRet: 0, sMsg: '您今日已签到' } })
      })

    const summary = await runActivitiesBatch({
      account: mockAccount,
      activities: [sampleActivity],
      settings: mockSettings,
      fetcher,
      cookieResolver: mockCookieResolver,
      sleep: async () => {}
    })

    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(summary.successCount).toBe(1)
    expect(summary.alreadyClaimedCount).toBe(1)
    expect(summary.errorCount).toBe(0)
    expect(summary.rewards).toEqual(['疲劳药30点'])
  })

  it('executes single HTTP template step with interpolated variables', async () => {
    const httpActivity: ActivityConfig = {
      ...sampleActivity,
      steps: [
        {
          id: 'h1',
          name: '自定义接口',
          enabled: true,
          kind: 'http',
          http: {
            url: 'https://act.daoju.qq.com/test?uin={{uin}}&g_tk={{g_tk}}',
            method: 'GET'
          }
        }
      ]
    }

    const fetcher = vi.fn().mockResolvedValue({
      status: 200,
      text: async () => JSON.stringify({ ret: 0, msg: 'ok', giftName: '复活币x3' })
    })

    const res = await executeActivityStep({
      account: mockAccount,
      activity: httpActivity,
      step: httpActivity.steps[0],
      fetcher,
      cookieResolver: mockCookieResolver
    })

    expect(fetcher).toHaveBeenCalledWith(
      `https://act.daoju.qq.com/test?uin=12345678&g_tk=${computeGtk('pskey_abc123')}`,
      expect.objectContaining({ method: 'GET' })
    )
    expect(res.outcome).toBe('success')
    expect(res.rewards).toEqual(['复活币x3'])
  })
})

describe('Activity Sniffer request analyzer', () => {
  it('captures and converts amesvr requests into AMS step drafts', () => {
    const captured = analyzeNetworkRequest({
      url: 'https://comm.ams.game.qq.com/ams/ame/amesvr?sServiceType=dnf&iActivityId=778899',
      method: 'POST',
      headers: { Referer: 'https://dnf.qq.com/cp/a20260501/' },
      postData: 'iActivityId=778899&iFlowId=1122334&g_tk=12345&xhr=1&sArea=11'
    })

    expect(captured).not.toBeNull()
    expect(captured?.kind).toBe('ams')
    expect(captured?.stepDraft.ams?.iActivityId).toBe('778899')
    expect(captured?.stepDraft.ams?.iFlowId).toBe('1122334')
    expect(captured?.stepDraft.ams?.extraParams).toEqual({ sArea: '11' })
  })

  it('captures and converts /ide/ requests into IDE step drafts', () => {
    const captured = analyzeNetworkRequest({
      url: 'https://comm.ams.game.qq.com/ide/',
      method: 'POST',
      headers: { Referer: 'https://dnf.qq.com/cp/a20260502/' },
      postData: 'iChartId=445566&iSubChartId=445566&sIdeToken=abcToken999&g_tk=555'
    })

    expect(captured).not.toBeNull()
    expect(captured?.kind).toBe('ide')
    expect(captured?.stepDraft.ide?.iChartId).toBe('445566')
    expect(captured?.stepDraft.ide?.sIdeToken).toBe('abcToken999')
  })
})
