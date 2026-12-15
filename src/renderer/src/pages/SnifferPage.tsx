import React, { useMemo, useState } from 'react'
import {
  CheckSquare,
  Download,
  ExternalLink,
  FolderPlus,
  Globe,
  Radar,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import {
  DNF_PRESET_PORTALS,
  type ActivityConfig,
  type CapturedRequest,
  type SnifferStatus
} from '@shared/types'

interface SnifferPageProps {
  status: SnifferStatus
  captured: CapturedRequest[]
  activities: ActivityConfig[]
  onOpenSniffer: (url: string) => Promise<void>
  onCloseSniffer: () => Promise<void>
  onClearCaptured: () => Promise<void>
  onSaveAsActivity: (activity: ActivityConfig) => Promise<void>
  onImportActivities: (list: ActivityConfig[]) => Promise<void>
}

export const SnifferPage: React.FC<SnifferPageProps> = ({
  status,
  captured,
  activities,
  onOpenSniffer,
  onCloseSniffer,
  onClearCaptured,
  onSaveAsActivity,
  onImportActivities
}) => {
  const [urlInput, setUrlInput] = useState('https://dnf.qq.com/')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [activityName, setActivityName] = useState('')
  const [category, setCategory] = useState('官网活动')
  const [notice, setNotice] = useState<string | null>(null)

  const selectedItems = useMemo(
    () => captured.filter((item) => selectedIds.includes(item.id)),
    [captured, selectedIds]
  )

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleSaveSelected = async (): Promise<void> => {
    if (selectedItems.length === 0) {
      setNotice('请先勾选至少 1 条抓到的领奖接口记录')
      return
    }

    const now = new Date().toISOString()
    // Preserve chronological order (oldest captured first, since captured list is newest-first)
    const ordered = [...selectedItems].reverse()
    const defaultName =
      activityName.trim() || `采集活动 ${new Date().toLocaleDateString('zh-CN')}`

    const newActivity: ActivityConfig = {
      id: `act-${Date.now()}`,
      name: defaultName,
      description: `由内置活动采集器于 ${new Date().toLocaleString('zh-CN')} 自动抓取生成（共 ${ordered.length} 步）`,
      category: category.trim() || '官网活动',
      url: status.currentUrl || ordered[0].referer || urlInput,
      enabled: true,
      isTemplate: false,
      createdAt: now,
      updatedAt: now,
      steps: ordered.map((item, idx) => ({
        ...item.stepDraft,
        id: `step-${Date.now()}-${idx}`,
        name: item.stepDraft.name || `步骤 ${idx + 1}`
      }))
    }

    await onSaveAsActivity(newActivity)
    setSelectedIds([])
    setActivityName('')
    setNotice(`已保存活动【${newActivity.name}】到“一键领奖大厅”，可立即测试复放！`)
  }

  const handleExportJson = (): void => {
    const blob = new Blob([JSON.stringify(activities, null, 2)], {
      type: 'application/json'
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `dnf-helper-activities-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const list = Array.isArray(parsed) ? parsed : [parsed]
      await onImportActivities(list as ActivityConfig[])
      setNotice(`成功导入 ${list.length} 条活动配置`)
    } catch (err) {
      setNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      e.target.value = ''
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-5">
      {/* Top URL Bar + Preset Portals */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Radar className="h-4 w-4 text-amber-400" />
              内置活动采集器（自动抓包转规则）
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              采集窗口与主账号共享 QQ 登录态。打开当前在期的 DNF 官网活动页，点一次“签到/领取”，下方将自动捕获
              <code className="mx-1 text-amber-300">amesvr</code>与
              <code className="mx-1 text-sky-300">/ide/</code>参数，勾选后一键保存即可每天复放。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={handleExportJson}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              导出配置
            </button>
            <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700">
              <Upload className="h-3.5 w-3.5" />
              导入 JSON
              <input
                type="file"
                accept=".json"
                onChange={(e) => void handleImportJson(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && urlInput.trim()) {
                  void onOpenSniffer(urlInput)
                }
              }}
              placeholder="输入任意 DNF 官方活动页网址，如 https://dnf.qq.com/cp/..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-xs text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() => void onOpenSniffer(urlInput)}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {status.isOpen ? '在采集窗口打开' : '启动采集浏览器'}
          </button>
          {status.isOpen && (
            <button
              onClick={() => void onCloseSniffer()}
              className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              关闭窗口
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500">快捷官方入口：</span>
          {DNF_PRESET_PORTALS.map((portal) => (
            <button
              key={portal.url}
              onClick={() => {
                setUrlInput(portal.url)
                setCategory(portal.category)
                void onOpenSniffer(portal.url)
              }}
              title={portal.description}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-amber-500/50 hover:text-amber-300"
            >
              {portal.name}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-emerald-200 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Captured Requests Table + Save Bar */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <CheckSquare className="h-4 w-4 text-sky-400" />
            <span className="text-sm font-semibold text-white">已捕获的活动接口</span>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
              {captured.length} 条
            </span>
            {status.isOpen && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                正在监听
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              value={activityName}
              onChange={(e) => setActivityName(e.target.value)}
              placeholder="输入保存后的活动名称（如：每周黑钻领取）"
              className="w-64 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-amber-500 focus:outline-none"
            />
            <button
              disabled={selectedIds.length === 0}
              onClick={() => void handleSaveSelected()}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              保存勾选 ({selectedIds.length}) 为活动
            </button>
            <button
              onClick={() => {
                setSelectedIds([])
                void onClearCaptured()
              }}
              className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5">
          {captured.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
              <Radar className="mb-2 h-8 w-8 opacity-40" />
              <p className="text-sm">尚未捕获到活动请求</p>
              <p className="mt-1 max-w-md text-xs leading-relaxed">
                点击上方“启动采集浏览器”或任意官方入口，在弹出的窗口中点击页面上的“绑定角色 / 签到 / 领取礼包”按钮，软件会自动解析出对应的 AMS 或星图 IDE 请求并列在这里。
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {captured.map((item) => {
                const checked = selectedIds.includes(item.id)
                const badgeColor =
                  item.kind === 'ams'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    : item.kind === 'ide'
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                return (
                  <div
                    key={item.id}
                    onClick={() => toggleSelect(item.id)}
                    className={`cursor-pointer rounded-xl border p-3 transition ${
                      checked
                        ? 'border-emerald-500/60 bg-emerald-500/5'
                        : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(item.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 h-4 w-4 accent-emerald-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${badgeColor}`}
                          >
                            {item.kind}
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {item.suggestedName}
                          </span>
                          {item.statusCode !== null && (
                            <span className="font-mono text-[11px] text-slate-400">
                              HTTP {item.statusCode}
                            </span>
                          )}
                          <span className="ml-auto font-mono text-[10px] text-slate-500">
                            {new Date(item.timestamp).toLocaleTimeString('zh-CN', {
                              hour12: false
                            })}
                          </span>
                        </div>
                        <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                          {item.summary}
                        </div>
                        {item.responsePreview && (
                          <div className="mt-1.5 rounded-lg bg-slate-950/80 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                            响应：{item.responsePreview}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
