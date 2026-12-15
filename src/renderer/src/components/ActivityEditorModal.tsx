import React, { useEffect, useState } from 'react'
import { Code2, Plus, Save, Sliders, Trash2, X } from 'lucide-react'
import type { ActivityConfig, ActivityStep, StepKind } from '@shared/types'

interface ActivityEditorModalProps {
  activity: ActivityConfig | null
  onClose: () => void
  onSave: (activity: ActivityConfig) => Promise<void>
}

function createBlankStep(kind: StepKind): ActivityStep {
  const id = `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  if (kind === 'ams') {
    return {
      id,
      name: '新 AMS 步骤',
      enabled: true,
      kind: 'ams',
      ams: {
        endpoint: 'https://comm.ams.game.qq.com/ams/ame/amesvr',
        sServiceType: 'dnf',
        iActivityId: '',
        iFlowId: '',
        referer: 'https://dnf.qq.com/'
      }
    }
  }
  if (kind === 'ide') {
    return {
      id,
      name: '新星图 IDE 步骤',
      enabled: true,
      kind: 'ide',
      ide: {
        endpoint: 'https://comm.ams.game.qq.com/ide/',
        iChartId: '',
        iSubChartId: '',
        sIdeToken: '',
        referer: 'https://dnf.qq.com/'
      }
    }
  }
  if (kind === 'ceiba') {
    return {
      id,
      name: '新心悦 Ceiba 步骤',
      enabled: true,
      kind: 'ceiba',
      ceiba: {
        bizId: 'tgclub',
        actId: '',
        flowId: ''
      }
    }
  }
  return {
    id,
    name: '新 HTTP 步骤',
    enabled: true,
    kind: 'http',
    http: {
      url: 'https://',
      method: 'POST',
      bodyType: 'form',
      body: {},
      referer: 'https://dnf.qq.com/'
    }
  }
}

export const ActivityEditorModal: React.FC<ActivityEditorModalProps> = ({
  activity,
  onClose,
  onSave
}) => {
  const [mode, setMode] = useState<'form' | 'json'>('form')
  const [draft, setDraft] = useState<ActivityConfig | null>(activity)
  const [jsonText, setJsonText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (activity) {
      const cloned: ActivityConfig = JSON.parse(JSON.stringify(activity))
      setDraft(cloned)
      setJsonText(JSON.stringify(cloned, null, 2))
      setError(null)
      setMode('form')
    } else {
      setDraft(null)
    }
  }, [activity])

  useEffect(() => {
    if (!activity) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activity, onClose])

  if (!activity || !draft) return null

  const switchMode = (nextMode: 'form' | 'json'): void => {
    if (nextMode === mode) return
    if (nextMode === 'json') {
      setJsonText(JSON.stringify(draft, null, 2))
      setError(null)
      setMode('json')
    } else {
      try {
        const parsed = JSON.parse(jsonText) as ActivityConfig
        if (!parsed.name || !Array.isArray(parsed.steps)) {
          throw new Error('JSON 缺少必需字段 name 或 steps 数组')
        }
        setDraft(parsed)
        setError(null)
        setMode('form')
      } catch (e) {
        setError(e instanceof Error ? e.message : 'JSON 解析失败')
      }
    }
  }

  const updateStep = (index: number, updater: (prev: ActivityStep) => ActivityStep): void => {
    setDraft((prev) => {
      if (!prev) return prev
      const nextSteps = [...prev.steps]
      nextSteps[index] = updater(nextSteps[index])
      return { ...prev, steps: nextSteps }
    })
  }

  const handleSave = async (): Promise<void> => {
    setError(null)
    let payload: ActivityConfig = draft
    if (mode === 'json') {
      try {
        payload = JSON.parse(jsonText) as ActivityConfig
      } catch (e) {
        setError(`JSON 格式错误：${e instanceof Error ? e.message : String(e)}`)
        return
      }
    }

    if (!payload.name.trim()) {
      setError('请填写活动名称')
      return
    }

    setSaving(true)
    try {
      await onSave({ ...payload, isTemplate: false })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#111827] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-white">编辑活动配置</h3>
            <p className="text-xs text-slate-400">支持经典 AMS、星图 IDE 与通用 HTTP 请求步骤</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs">
              <button
                onClick={() => switchMode('form')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  mode === 'form' ? 'bg-amber-500 text-slate-950 font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                表单模式
              </button>
              <button
                onClick={() => switchMode('json')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  mode === 'json' ? 'bg-amber-500 text-slate-950 font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                JSON 模式
              </button>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {mode === 'json' ? (
            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              spellCheck={false}
              className="h-[52vh] w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-emerald-300 focus:border-amber-500 focus:outline-none"
            />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">活动名称</label>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    placeholder="例如：DNF 每日签到领黑钻"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">分类标签</label>
                  <input
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    placeholder="官网活动 / 道聚城 / 心悦"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">活动页面 URL（同时作为默认 Referer）</label>
                <input
                  value={draft.url}
                  onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  placeholder="https://dnf.qq.com/cp/..."
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">备注说明</label>
                <input
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  placeholder="可记录奖励内容或活动截止日期"
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    执行步骤（共 {draft.steps.length} 步，按顺序串行发包）
                  </span>
                  <div className="flex gap-1.5">
                    {(['ams', 'ide', 'ceiba', 'http'] as StepKind[]).map((kind) => (
                      <button
                        key={kind}
                        onClick={() =>
                          setDraft({ ...draft, steps: [...draft.steps, createBlankStep(kind)] })
                        }
                        className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:border-amber-500/60 hover:text-amber-300"
                      >
                        <Plus className="h-3 w-3" />
                        添加 {kind.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {draft.steps.map((step, idx) => (
                    <div
                      key={step.id}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
                    >
                      <div className="mb-2.5 flex items-center gap-2">
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase text-amber-400">
                          #{idx + 1} {step.kind}
                        </span>
                        <input
                          value={step.name}
                          onChange={(e) =>
                            updateStep(idx, (s) => ({ ...s, name: e.target.value }))
                          }
                          className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                        <label className="flex items-center gap-1 text-xs text-slate-400">
                          <input
                            type="checkbox"
                            checked={step.enabled}
                            onChange={(e) =>
                              updateStep(idx, (s) => ({ ...s, enabled: e.target.checked }))
                            }
                            className="accent-amber-500"
                          />
                          启用
                        </label>
                        <button
                          onClick={() =>
                            setDraft({
                              ...draft,
                              steps: draft.steps.filter((_, i) => i !== idx)
                            })
                          }
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                          title="删除步骤"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {step.kind === 'ams' && step.ams && (
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <span className="text-[11px] text-slate-500">iActivityId</span>
                            <input
                              value={step.ams.iActivityId}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ams: { ...s.ams!, iActivityId: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                              placeholder="如 654321"
                            />
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500">iFlowId</span>
                            <input
                              value={step.ams.iFlowId}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ams: { ...s.ams!, iFlowId: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                              placeholder="如 1087654"
                            />
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500">sServiceType</span>
                            <input
                              value={step.ams.sServiceType}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ams: { ...s.ams!, sServiceType: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                              placeholder="dnf"
                            />
                          </div>
                        </div>
                      )}

                      {step.kind === 'ide' && step.ide && (
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <span className="text-[11px] text-slate-500">iChartId</span>
                            <input
                              value={step.ide.iChartId}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ide: {
                                    ...s.ide!,
                                    iChartId: e.target.value,
                                    iSubChartId: s.ide?.iSubChartId || e.target.value
                                  }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                              placeholder="如 345678"
                            />
                          </div>
                          <div className="col-span-2">
                            <span className="text-[11px] text-slate-500">sIdeToken</span>
                            <input
                              value={step.ide.sIdeToken}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ide: { ...s.ide!, sIdeToken: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                              placeholder="从采集器自动获取"
                            />
                          </div>
                        </div>
                      )}

                      {step.kind === 'ceiba' && step.ceiba && (
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <span className="text-[11px] text-slate-500">bizId</span>
                            <input
                              value={step.ceiba.bizId}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ceiba: { ...s.ceiba!, bizId: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                              placeholder="tgclub / gbot"
                            />
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500">actId</span>
                            <input
                              value={step.ceiba.actId}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ceiba: { ...s.ceiba!, actId: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                            />
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500">flowId</span>
                            <input
                              value={step.ceiba.flowId}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  ceiba: { ...s.ceiba!, flowId: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                            />
                          </div>
                        </div>
                      )}

                      {step.kind === 'ide_bind' && step.ideBind && (
                        <div className="text-xs text-slate-400">
                          自动绑定默认角色：Query {step.ideBind.queryChartId}/{step.ideBind.queryToken} → Commit{' '}
                          {step.ideBind.commitChartId}/{step.ideBind.commitToken}（详细参数可切 JSON 模式编辑）
                        </div>
                      )}

                      {step.kind === 'chronicle' && (
                        <div className="text-xs text-slate-400">
                          编年有礼 3.0 全自动执行器：上报前置行为 → 领任务与搭档经验 → 领每日签到礼包 → 领全部已解锁等级奖励
                        </div>
                      )}

                      {step.kind === 'http' && step.http && (
                        <div className="grid grid-cols-4 gap-2 text-xs">
                          <div>
                            <span className="text-[11px] text-slate-500">Method</span>
                            <select
                              value={step.http.method}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  http: {
                                    ...s.http!,
                                    method: e.target.value as 'GET' | 'POST'
                                  }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                            >
                              <option value="POST">POST</option>
                              <option value="GET">GET</option>
                            </select>
                          </div>
                          <div className="col-span-3">
                            <span className="text-[11px] text-slate-500">URL（支持 {'{{g_tk}}'} {'{{uin}}'} 变量）</span>
                            <input
                              value={step.http.url}
                              onChange={(e) =>
                                updateStep(idx, (s) => ({
                                  ...s,
                                  http: { ...s.http!, url: e.target.value }
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3.5">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            取消
          </button>
          <button
            disabled={saving}
            onClick={() => void handleSave()}
            className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '保存中...' : '保存活动'}
          </button>
        </div>
      </div>
    </div>
  )
}
