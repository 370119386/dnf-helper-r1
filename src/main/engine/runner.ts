import { randomUUID } from 'crypto'
import type {
  AccountProfile,
  ActivityConfig,
  AppSettings,
  RunLogEvent,
  RunSummary,
  StepExecutionResult
} from '@shared/types'
import {
  executeActivityStep,
  type CookieResolver,
  type FetcherFn,
  type RoleQueryProvider
} from './amsEngine'

export interface RunOptions {
  account: AccountProfile
  activities: ActivityConfig[]
  settings: AppSettings
  fetcher: FetcherFn
  cookieResolver: CookieResolver
  roleProvider?: RoleQueryProvider
  onLog?: (event: RunLogEvent) => void
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function computeDelay(minMs: number, maxMs: number, stepOverride?: number): number {
  if (typeof stepOverride === 'number' && stepOverride >= 0) {
    return stepOverride
  }
  const low = Math.max(0, Math.min(minMs, maxMs))
  const high = Math.max(low, maxMs)
  return Math.floor(low + Math.random() * (high - low + 1))
}

function levelFromOutcome(outcome: StepExecutionResult['outcome']): RunLogEvent['level'] {
  switch (outcome) {
    case 'success':
      return 'success'
    case 'already_claimed':
    case 'not_qualified':
    case 'skipped':
      return 'info'
    case 'rate_limited':
      return 'warn'
    case 'auth_expired':
    case 'error':
      return 'error'
  }
}

export async function runActivitiesBatch(options: RunOptions): Promise<RunSummary> {
  const runId = randomUUID()
  const startedAt = new Date().toISOString()
  const sleep = options.sleep ?? defaultSleep
  const results: StepExecutionResult[] = []
  const allRewards: string[] = []
  let authExpired = false

  const emit = (event: Omit<RunLogEvent, 'runId' | 'timestamp'>): void => {
    options.onLog?.({
      runId,
      timestamp: new Date().toISOString(),
      ...event
    })
  }

  const enabledActivities = options.activities.filter((a) => a.enabled)
  emit({
    level: 'info',
    message: `开始执行任务批次：共 ${enabledActivities.length} 个已启用活动（账号：${options.account.uin ?? '未登录'}）`
  })

  outer: for (const activity of enabledActivities) {
    if (options.signal?.aborted) {
      emit({ level: 'warn', message: '任务已被用户中止' })
      break
    }

    const enabledSteps = activity.steps.filter((s) => s.enabled)
    if (enabledSteps.length === 0) {
      emit({
        level: 'info',
        activityName: activity.name,
        message: '跳过：该活动下没有启用的步骤'
      })
      continue
    }

    emit({
      level: 'info',
      activityName: activity.name,
      message: `进入活动【${activity.name}】，共 ${enabledSteps.length} 个步骤`
    })

    for (let idx = 0; idx < enabledSteps.length; idx += 1) {
      if (options.signal?.aborted) {
        emit({ level: 'warn', message: '任务已被用户中止' })
        break outer
      }

      const step = enabledSteps[idx]
      const maxRetries = step.maxRetries ?? options.settings.defaultMaxRetries

      let finalResult: StepExecutionResult | null = null

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        if (attempt > 0) {
          const backoffMs = 1500 * attempt
          emit({
            level: 'warn',
            activityName: activity.name,
            stepName: step.name,
            message: `触发频控/繁忙，${backoffMs}ms 后进行第 ${attempt} 次重试...`
          })
          await sleep(backoffMs)
        }

        const res = await executeActivityStep({
          account: options.account,
          activity,
          step,
          fetcher: options.fetcher,
          cookieResolver: options.cookieResolver,
          roleProvider: options.roleProvider,
          sleep,
          onSubLog: (level, message) => {
            emit({
              level,
              activityName: activity.name,
              stepName: step.name,
              message
            })
          }
        })

        finalResult = res

        if (res.outcome !== 'rate_limited' || attempt === maxRetries) {
          break
        }
      }

      if (finalResult) {
        results.push(finalResult)
        allRewards.push(...finalResult.rewards)

        emit({
          level: levelFromOutcome(finalResult.outcome),
          activityName: activity.name,
          stepName: step.name,
          message: `[${finalResult.outcome}] ${finalResult.message}`,
          result: finalResult
        })

        if (finalResult.outcome === 'auth_expired') {
          authExpired = true
          if (options.settings.stopOnAuthExpired) {
            emit({
              level: 'warn',
              activityName: activity.name,
              message: `活动【${activity.name}】登录态失效，跳过该活动剩余步骤并继续其他独立通道活动。`
            })
            break
          }
        }
      }

      const isLastStepOverall =
        idx === enabledSteps.length - 1 &&
        activity.id === enabledActivities[enabledActivities.length - 1].id
      if (!isLastStepOverall) {
        const delayMs = computeDelay(
          options.settings.minDelayMs,
          options.settings.maxDelayMs,
          step.delayMs
        )
        if (delayMs > 0) {
          await sleep(delayMs)
        }
      }
    }
  }

  const finishedAt = new Date().toISOString()
  const summary: RunSummary = {
    runId,
    startedAt,
    finishedAt,
    accountUin: options.account.uin,
    totalSteps: results.length,
    successCount: results.filter((r) => r.outcome === 'success').length,
    alreadyClaimedCount: results.filter((r) => r.outcome === 'already_claimed').length,
    notQualifiedCount: results.filter((r) => r.outcome === 'not_qualified').length,
    errorCount: results.filter(
      (r) => r.outcome === 'error' || r.outcome === 'rate_limited' || r.outcome === 'auth_expired'
    ).length,
    authExpired,
    rewards: allRewards,
    results
  }

  emit({
    level: summary.errorCount > 0 ? 'warn' : 'success',
    message: `执行完成：成功 ${summary.successCount}，已领 ${summary.alreadyClaimedCount}，资格不足 ${summary.notQualifiedCount}，失败 ${summary.errorCount}`
  })

  return summary
}
