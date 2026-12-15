import React, { useMemo, useRef, useEffect } from 'react'
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  Gift,
  Play,
  Plus,
  Radar,
  Square,
  Terminal,
  Trash2,
  AlertTriangle
} from 'lucide-react'
import type { ActivityConfig, AuthSnapshot, RunLogEvent, RunSummary } from '@shared/types'

interface DashboardPageProps {
  auth: AuthSnapshot | null
  activities: ActivityConfig[]
  running: boolean
  logs: RunLogEvent[]
  latestSummary: RunSummary | null
  onRunAll: () => void
  onRunSingle: (activityId: string) => void
  onStop: () => void
  onToggleActivity: (id: string, enabled: boolean) => void
  onEditActivity: (activity: ActivityConfig) => void
  onCreateActivity: () => void
  onDeleteActivity: (id: string) => void
  onClearLogs: () => void
  onGoToSniffer: () => void
  onGoToAccount: () => void
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false })
  } catch {
    return ''
  }
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  auth,
  activities,
  running,
  logs,
  latestSummary,
  onRunAll,
  onRunSingle,
  onStop,
  onToggleActivity,
  onEditActivity,
  onCreateActivity,
  onDeleteActivity,
  onClearLogs,
  onGoToSniffer,
  onGoToAccount
}) => {
  const logEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs.length])

  const enabledCount = useMemo(() => activities.filter((a) => a.enabled).length, [activities])
  const totalStepCount = useMemo(
    () =>
      activities
        .filter((a) => a.enabled)
        .reduce((acc, a) => acc + a.steps.filter((s) => s.enabled).length, 0),
    [activities]
  )

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-5">
      {/* Top Action Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-gradient-to-r from-[#111827] via-[#131c31] to-[#1a1625] p-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-white">一键领奖大厅</h1>
            {auth?.loggedIn ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                QQ {auth.account.uin} 已就绪
              </span>
            ) : (
              <button
                onClick={onGoToAccount}
                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                尚未登录 QQ，点击去扫码
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            已勾选 <span className="font-semibold text-slate-200">{enabledCount}</span> 个活动（共{' '}
            <span className="font-semibold text-slate-200">{totalStepCount}</span> 个执行步骤），自动带入本地
            Cookie 与动态 g_tk 依次领奖。
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onGoToSniffer}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:border-amber-500/50 hover:text-amber-300"
          >
            <Radar className="h-4 w-4" />
            去采集新活动
          </button>

          {running ? (
            <button
              onClick={onStop}
              className="flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:bg-rose-400"
            >
              <Square className="h-4 w-4 fill-current" />
              中止执行
            </button>
          ) : (
            <button
              disabled={enabledCount === 0}
              onClick={onRunAll}
              className="flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="h-4 w-4 fill-current" />
              一键全部领取
            </button>
          )}
        </div>
      </div>

      {/* Latest Run Summary Bar */}
      {latestSummary && (
        <div className="grid grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="text-[11px] text-slate-400">领取成功</div>
            <div className="mt-0.5 text-xl font-bold text-emerald-400 tabular-nums">
              {latestSummary.successCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="text-[11px] text-slate-400">今日/本期已领</div>
            <div className="mt-0.5 text-xl font-bold text-sky-400 tabular-nums">
              {latestSummary.alreadyClaimedCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="text-[11px] text-slate-400">资格不足 / 未绑定</div>
            <div className="mt-0.5 text-xl font-bold text-amber-400 tabular-nums">
              {latestSummary.notQualifiedCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="text-[11px] text-slate-400">失败 / 异常</div>
            <div className="mt-0.5 text-xl font-bold text-rose-400 tabular-nums">
              {latestSummary.errorCount}
            </div>
          </div>
        </div>
      )}

      {/* Main Split Area: Activities List + Live Execution Console */}
      <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
        {/* Left: Activity Cards */}
        <div className="col-span-7 flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#111827]">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <Gift className="h-4 w-4 text-amber-400" />
              <span className="text-sm font-semibold text-white">已配置活动列表</span>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                {activities.length}
              </span>
            </div>
            <button
              onClick={onCreateActivity}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:border-amber-500/50 hover:text-amber-300"
            >
              <Plus className="h-3.5 w-3.5" />
              手动新建
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {activities.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
                <Gift className="mb-2 h-8 w-8 opacity-40" />
                <p className="text-sm">还没有任何活动规则</p>
                <p className="mt-1 text-xs">点击“去采集新活动”打开官网活动页即可自动生成</p>
              </div>
            ) : (
              activities.map((activity) => (
                <div
                  key={activity.id}
                  className={`rounded-xl border p-3.5 transition ${
                    activity.enabled
                      ? 'border-slate-700/90 bg-slate-900/70'
                      : 'border-slate-800/80 bg-slate-900/30 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={activity.enabled}
                        onChange={(e) => onToggleActivity(activity.id, e.target.checked)}
                        className="mt-1 h-4 w-4 cursor-pointer accent-amber-500"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">{activity.name}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                            {activity.category}
                          </span>
                          {activity.isTemplate && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              模板
                            </span>
                          )}
                        </div>
                        {activity.description && (
                          <p className="mt-1 text-xs leading-relaxed text-slate-400">
                            {activity.description}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span>共 {activity.steps.length} 个步骤</span>
                          <span>·</span>
                          <span className="font-mono">
                            {activity.steps.map((s) => s.kind.toUpperCase()).join(' / ')}
                          </span>
                          {activity.url && (
                            <>
                              <span>·</span>
                              <button
                                onClick={() => void window.dnfApi.app.openExternal(activity.url)}
                                className="inline-flex items-center gap-0.5 text-sky-400 hover:underline"
                              >
                                打开官网页
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        disabled={running}
                        onClick={() => onRunSingle(activity.id)}
                        title="单独运行该活动"
                        className="rounded-lg bg-amber-500/15 p-1.5 text-amber-400 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </button>
                      <button
                        onClick={() => onEditActivity(activity)}
                        title="编辑配置"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteActivity(activity.id)}
                        title="删除活动"
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Live Execution Console */}
        <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1322]">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-emerald-400" />
              <span className="text-sm font-semibold text-white">实时执行日志</span>
              {running && (
                <span className="inline-flex h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              )}
            </div>
            <button
              onClick={onClearLogs}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              清空
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed">
            {logs.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-slate-600">
                <p>点击“一键全部领取”或单个活动运行按钮</p>
                <p className="mt-1">接口返回码、道具战报与错误原因将实时显示在这里</p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {logs.map((entry, i) => {
                  const color =
                    entry.level === 'success'
                      ? 'text-emerald-400'
                      : entry.level === 'warn'
                        ? 'text-amber-300'
                        : entry.level === 'error'
                          ? 'text-rose-400'
                          : 'text-slate-300'
                  return (
                    <div key={`${entry.runId}-${i}`} className="break-all">
                      <span className="mr-1.5 text-slate-600">[{formatTime(entry.timestamp)}]</span>
                      {entry.stepName && (
                        <span className="mr-1.5 text-sky-400">[{entry.stepName}]</span>
                      )}
                      <span className={color}>{entry.message}</span>
                    </div>
                  )
                })}
                <div ref={logEndRef} />
              </div>
            )}
          </div>

          {!running && latestSummary && latestSummary.rewards.length > 0 && (
            <div className="border-t border-slate-800 bg-emerald-500/5 px-4 py-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-emerald-300">
                <span>本次战报收获（{latestSummary.rewards.length} 项）：</span>
                <span className="font-mono text-[10px] text-emerald-400/70">
                  {formatTime(latestSummary.finishedAt)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {latestSummary.rewards.map((reward, i) => (
                  <span
                    key={`${reward}-${i}`}
                    className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200"
                  >
                    {reward}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
