import { describe, expect, it, vi } from 'vitest'
import type { AccountProfile, ActivityConfig } from '@shared/types'
import {
  buildClsqVerifyHeader,
  extractUniqueRoleIdFromPayload,
  runChronicleAutomation,
  signChronicleRequest
} from '../src/main/dnf/chronicleEngine'
import { buildStepRequest, executeActivityStep } from '../src/main/engine/amsEngine'
import { parseTencentApiResponse } from '../src/main/engine/parser'

const mockAccount: AccountProfile = {
  id: 'default',
  label: 'Test',
  partition: 'persist:test',
  uin: '123456789',
  nickname: '测试玩家',
  avatarUrl: null,
  areaId: '59',
  areaName: '山东三区',
  roleId: '10086',
  roleName: '红眼主C',
  lastLoginAt: null,
  helperAuth: {
    userId: '888888',
    token: 'tok_secret_123',
    uniqueRoleId: '10086'
  }
}

const mockQcCookies = {
  getCookiesForUrl: async () => ({
    acctype: 'qc',
    openid: 'OPENID_ABC',
    access_token: 'TOKEN_XYZ',
    appid: '101491592'
  })
}

describe('Chronicle 4.0 (编年有礼) signer & automation engine', () => {
  it('generates deterministic HmacSHA1-Base64 sig, Clsq-Verify header, and extracts uniqueRoleId', () => {
    const sig = signChronicleRequest('POST', '/yoyo/dnf/getusertasklist', {
      userId: '888888',
      cRand: '1700000000000',
      tghappid: '1000045'
    })
    expect(sig).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    expect(sig.length).toBe(28)

    const verify = buildClsqVerifyHeader('tok_secret_123', '123456789', '888888')
    expect(Buffer.from(verify, 'base64').toString('utf-8')).toBe('tok_secret_123;123456789;888888')

    expect(
      extractUniqueRoleIdFromPayload(
        {
          data: {
            list: [
              { roleId: '99999', uniqueRoleId: '9000000001', isMainRole: 0 },
              { roleId: '10086', uniqueRoleId: '9000001234', isMainRole: 1 }
            ]
          }
        },
        '10086'
      )
    ).toBe('9000001234')
  })

  it('auto-resolves uniqueRoleId, reports behaviors, claims task exp, 4.0 sign gift, and batchSend level rewards', async () => {
    const calledUrls: string[] = []
    const fetcher = vi.fn(async (url: string) => {
      calledUrls.push(url)
      if (url.includes('/game/mainroles')) {
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              returnCode: 0,
              data: [{ roleId: '10086', uniqueRoleId: '9000001234', isMainRole: 1 }]
            })
        }
      }
      if (url.includes('/dnf/getusertasklist')) {
        const isSecondCall = calledUrls.filter((u) => u.includes('/dnf/getusertasklist')).length > 1
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              returnCode: 0,
              data: {
                taskList: [
                  {
                    mActionId: '001',
                    name: 'DNF助手签到',
                    mExp: 5,
                    mStatus: 0,
                    pActionId: '013',
                    pExp: 5,
                    pStatus: 2
                  },
                  {
                    mActionId: '005',
                    name: '【周】查看地区排行榜',
                    mExp: 12,
                    mStatus: isSecondCall ? 2 : 0,
                    pActionId: '017',
                    pExp: 8,
                    pStatus: 0
                  }
                ]
              }
            })
        }
      }
      if (url.includes('/dnf/actionreport')) {
        return { status: 200, text: async () => JSON.stringify({ result: 0, returnMsg: 'ok' }) }
      }
      if (url.includes('/dnf/doactionincrexp')) {
        return { status: 200, text: async () => JSON.stringify({ result: 0, returnMsg: 'ok' }) }
      }
      if (url.includes('/dnf/getmonthsigngifts')) {
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              returnCode: 0,
              data: {
                '2026-12-16': {
                  sDays: '2026-12-16',
                  sLbcode: 'sign_wed',
                  sName: '周三签到黑钻',
                  isToday: true,
                  giftStatus: 0,
                  signStatus: 1
                }
              }
            })
        }
      }
      if (url.includes('/dnf/signcumulativereward')) {
        return { status: 200, text: async () => JSON.stringify({ returnCode: 0, result: 0, data: [] }) }
      }
      if (url.includes('/peak/list/sign')) {
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              code: 200,
              gifts: [{ sLbcode: 'sign_wed', sName: '周三签到黑钻', date: '2026-12-16', status: 1 }]
            })
        }
      }
      if (url.includes('/peak/send/sign')) {
        return { status: 200, text: async () => JSON.stringify({ code: 200, msg: 'success' }) }
      }
      if (url.includes('/peak/list/basic')) {
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              code: 200,
              basic1List: [
                { sLbCode: 'lv_5_a', giftName: '5级疲劳药', isLock: 0, isUsed: 0, iLbSel1: 0 },
                { sLbCode: 'lv_6_a', giftName: '6级未解锁', isLock: 1, isUsed: 0, iLbSel1: 0 }
              ],
              basic2List: [
                { sLbCode: 'lv_5_b', giftName: '5级搭档黑钻', isLock: 0, isUsed: 0, iLbSel1: 0 }
              ]
            })
        }
      }
      if (url.includes('/peak/batchSend/basic')) {
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              code: 200,
              sendNum: 2,
              basicGifts: [
                { sLbCode: 'lv_5_a', giftName: '5级疲劳药' },
                { sLbCode: 'lv_5_b', giftName: '5级搭档黑钻' }
              ]
            })
        }
      }
      return { status: 200, text: async () => '{}' }
    })

    const res = await runChronicleAutomation({
      account: mockAccount,
      activityId: 'chronicle',
      activityName: '编年有礼 4.0',
      stepId: 's1',
      stepName: '编年有礼全自动',
      config: { reportBehaviors: true, claimTasks: true, claimSign: true, claimLevelRewards: true },
      fetcher,
      sessionOpenid: 'OPENID_ABC',
      sessionAccessToken: 'ACCESS_TOK_XYZ',
      sleep: async () => {}
    })

    expect(res.outcome).toBe('success')
    expect(calledUrls.some((u) => u.startsWith('https://dzhu.qq.com/yoyo/dnf/getusertasklist'))).toBe(true)
    expect(calledUrls.some((u) => u.includes('/share/getlbsranklist'))).toBe(true)
    expect(calledUrls.some((u) => u.includes('/dnf/actionreport'))).toBe(true)
    expect(calledUrls.filter((u) => u.includes('/dnf/doactionincrexp')).length).toBe(3)
    expect(calledUrls.filter((u) => u.includes('/peak/send/sign')).length).toBe(1)
    const batchCall = calledUrls.find((u) => u.includes('/peak/batchSend/basic'))
    expect(batchCall).toBeTruthy()
    expect(batchCall).toContain('uniqueRoleId=9000001234')
    expect(batchCall).toContain('accessToken=ACCESS_TOK_XYZ')
    expect(batchCall).toContain('appOpenid=OPENID_ABC')
    expect(res.rewards).toContain('周三签到黑钻')
    expect(res.rewards).toContain('5级疲劳药')
    expect(res.rewards).toContain('5级搭档黑钻')
  })
})

describe('Milo auto-bind role (ide_bind) & Ceiba gateway', () => {
  const act: ActivityConfig = {
    id: 'act-bind',
    name: '测试自动绑角活动',
    description: '',
    category: '官网活动',
    url: 'https://dnf.qq.com/cp/a20261102wegame/index.html',
    enabled: true,
    createdAt: '',
    updatedAt: '',
    steps: [
      {
        id: 'bind-1',
        name: '自动绑定默认角色',
        enabled: true,
        kind: 'ide_bind',
        ideBind: {
          endpoint: 'https://x6m5.ams.game.qq.com/ide/',
          queryChartId: '643216',
          queryToken: 'Eryceg',
          commitChartId: '643217',
          commitToken: 'GFcG5n'
        }
      },
      {
        id: 'ceiba-1',
        name: '心悦 Ceiba 领奖',
        enabled: true,
        kind: 'ceiba',
        ceiba: {
          bizId: 'tgclub',
          actId: '15488',
          flowId: '130233'
        }
      }
    ]
  }

  it('auto-binds default role with double-encoded names and ACI checkparam/md5str when unbound', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        text: async () => JSON.stringify({ ret: 0, jData: { iRet: 0, bindarea: {} } })
      })
      .mockResolvedValueOnce({
        status: 200,
        text: async () => JSON.stringify({ ret: 0, jData: { iRet: 0, sMsg: '绑定成功' } })
      })

    const roleProvider = vi.fn(async () => ({
      ok: true,
      areaId: '59',
      roles: [{ roleId: '10086', roleName: '红眼主C', roleJob: '0', roleLevel: '110' }],
      message: 'ok',
      checkparam: 'dnf|yes|123456789|59|10086',
      md5str: 'ABCDEF123456'
    }))

    const res = await executeActivityStep({
      account: mockAccount,
      activity: act,
      step: act.steps[0],
      fetcher,
      cookieResolver: mockQcCookies,
      roleProvider
    })

    expect(res.outcome).toBe('success')
    expect(roleProvider).toHaveBeenCalledWith('59')
    expect(fetcher).toHaveBeenCalledTimes(2)
    const commitCallBody = String(fetcher.mock.calls[1][1].body)
    expect(commitCallBody).toContain('iChartId=643217')
    expect(commitCallBody).toContain('sArea=59')
    expect(commitCallBody).toContain('sRoleId=10086')
    expect(commitCallBody).toContain('ams_md5str=ABCDEF123456')
  })

  it('builds Ceiba WPEIndex request with T-OPENID headers and parses nested JSON data string', async () => {
    const built = await buildStepRequest(mockAccount, act, act.steps[1], mockQcCookies)
    expect(built.url).toBe('https://agw.xinyue.qq.com/amp2.WPESrv/WPEIndex?flowId=130233&actId=15488')
    expect(built.headers['T-OPENID']).toBe('OPENID_ABC')
    expect(built.headers['T-ACCESS-TOKEN']).toBe('TOKEN_XYZ')
    expect(built.headers['T-ACCOUNT-TYPE']).toBe('qc')

    const parsed = parseTencentApiResponse(
      JSON.stringify({
        ret: 0,
        data: JSON.stringify({ ret: 0, msg: '领取成功', sPackageName: '复活币x5' })
      }),
      200
    )
    expect(parsed.outcome).toBe('success')
    expect(parsed.rewards).toEqual(['复活币x5'])
  })
})
