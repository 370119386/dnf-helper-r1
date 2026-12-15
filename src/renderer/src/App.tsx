import React, { useCallback, useEffect, useState } from 'react'
import { Gift, KeyRound, Radar, Sparkles } from 'lucide-react'
import type {
  AccountProfile,
  ActivityConfig,
  AuthSnapshot,
  CapturedRequest,
  RunLogEvent,
  RunSummary,
  SnifferStatus
} from '@shared/types'
import { ActivityEditorModal } from './components/ActivityEditorModal'
import { AccountPage } from './pages/AccountPage'
import { DashboardPage } from './pages/DashboardPage'
import { SnifferPage } from './pages/SnifferPage'

type TabId = 'dashboard' | 'sniffer' | 'account'

export default function App(): React.ReactElement {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard')
  const [auth, setAuth] = useState<AuthSnapshot | null>(null)
  const [dataPath, setDataPath] = useState('')
  const [activities, setActivities] = useState<ActivityConfig[]>([])
  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState<RunLogEvent[]>([])
  const [latestSummary, setLatestSummary] = useState<RunSummary | null>(null)
  const [snifferStatus, setSnifferStatus] = useState<SnifferStatus>({
    isOpen: false,
    currentUrl: '',
    capturedCount: 0
  })
  const [captured, setCaptured] = useState<CapturedRequest[]>([])
  const [editingActivity, setEditingActivity] = useState<ActivityConfig | null>(null)

  const refreshAuth = useCallback(async () => {
    const snapshot = await window.dnfApi.auth.getSnapshot()
    setAuth(snapshot)
  }, [])

  useEffect(() => {
    void (async () => {
      const [snapshot, list, history, isRunning, sStatus, sCaptured, path] = await Promise.all([
        window.dnfApi.auth.getSnapshot(),
        window.dnfApi.activities.list(),
        window.dnfApi.runner.history(),
        window.dnfApi.runner.isRunning(),
        window.dnfApi.sniffer.getStatus(),
        window.dnfApi.sniffer.getCaptured(),
        window.dnfApi.settings.getDataPath()
      ])
      setAuth(snapshot)
      setActivities(list)
      setLatestSummary(null)
      setRunning(isRunning)
      setSnifferStatus(sStatus)
      setCaptured(sCaptured)
      setDataPath(path)
    })()

    const unsubAuth = window.dnfApi.auth.onChanged((snapshot) => setAuth(snapshot))
    const unsubLog = window.dnfApi.runner.onLog((event) =>
      setLogs((prev) => [...prev.slice(-300), event])
    )
    const unsubState = window.dnfApi.runner.onState((state) => setRunning(state.running))
    const unsubDone = window.dnfApi.runner.onDone((summary) => setLatestSummary(summary))
    const unsubCaptured = window.dnfApi.sniffer.onCaptured((items) => setCaptured(items))
    const unsubSnifferStatus = window.dnfApi.sniffer.onStatus((status) => setSnifferStatus(status))

    return () => {
      unsubAuth()
      unsubLog()
      unsubState()
      unsubDone()
      unsubCaptured()
      unsubSnifferStatus()
    }
  }, [])

  const handleRunAll = async (): Promise<void> => {
    setLogs([])
    setLatestSummary(null)
    await window.dnfApi.runner.run()
  }

  const handleRunSingle = async (activityId: string): Promise<void> => {
    setLogs([])
    setLatestSummary(null)
    await window.dnfApi.runner.run([activityId])
  }

  const handleStop = async (): Promise<void> => {
    await window.dnfApi.runner.stop()
  }

  const handleToggleActivity = async (id: string, enabled: boolean): Promise<void> => {
    const next = await window.dnfApi.activities.toggle(id, enabled)
    setActivities(next)
  }

  const handleSaveActivity = async (activity: ActivityConfig): Promise<void> => {
    const next = await window.dnfApi.activities.upsert(activity)
    setActivities(next)
  }

  const handleDeleteActivity = async (id: string): Promise<void> => {
    const next = await window.dnfApi.activities.delete(id)
    setActivities(next)
  }

  const handleCreateActivity = (): void => {
    const now = new Date().toISOString()
    setEditingActivity({
      id: `act-${Date.now()}`,
      name: '新建 DNF 活动',
      description: '',
      category: '官网活动',
      url: 'https://dnf.qq.com/',
      enabled: true,
      createdAt: now,
      updatedAt: now,
      steps: [
        {
          id: `step-${Date.now()}`,
          name: '领奖步骤 1',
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
      ]
    })
  }

  const handleImportActivities = async (list: ActivityConfig[]): Promise<void> => {
    const next = await window.dnfApi.activities.importList(list)
    setActivities(next)
  }

  const handleUpdateAccount = async (partial: Partial<AccountProfile>): Promise<void> => {
    await window.dnfApi.account.update(partial)
    await refreshAuth()
  }

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: string }> = [
    {
      id: 'dashboard',
      label: '一键领奖',
      icon: <Gift className="h-4 w-4" />,
      badge: `${activities.filter((a) => a.enabled).length}`
    },
    {
      id: 'sniffer',
      label: '活动采集器',
      icon: <Radar className="h-4 w-4" />,
      badge: captured.length > 0 ? `${captured.length}` : undefined
    },
    {
      id: 'account',
      label: 'QQ 账号',
      icon: <KeyRound className="h-4 w-4" />
    }
  ]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0b0f19] text-slate-100">
      {/* Sidebar */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-800/90 bg-[#0e1424]">
        <div className="flex items-center gap-2.5 border-b border-slate-800/90 px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 text-slate-950 shadow-lg shadow-amber-500/20">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">DNF 领奖助手</div>
            <div className="text-[10px] text-slate-400">MVP v0.1 · Electron</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge && (
                  <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Bottom Account Pill */}
        <div className="border-t border-slate-800/90 p-3">
          <button
            onClick={() => setActiveTab('account')}
            className="flex w-full items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-left transition hover:border-slate-700"
          >
            {auth?.account.avatarUrl ? (
              <img
                src={auth.account.avatarUrl}
                alt="QQ"
                className="h-8 w-8 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-xs text-slate-500">
                QQ
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-white">
                {auth?.loggedIn
                  ? auth.account.nickname || `QQ ${auth.account.uin}`
                  : '点击扫码登录'}
              </div>
              <div className="flex items-center gap-1 text-[10px]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    auth?.loggedIn ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span className="truncate text-slate-400">
                  {auth?.loggedIn
                    ? auth.account.uin && /^\d{5,15}$/.test(auth.account.uin)
                      ? `QQ ${auth.account.uin}`
                      : '本地会话有效'
                    : '未登录'}
                </span>
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1 overflow-hidden">
        {activeTab === 'dashboard' && (
          <DashboardPage
            auth={auth}
            activities={activities}
            running={running}
            logs={logs}
            latestSummary={latestSummary}
            onRunAll={() => void handleRunAll()}
            onRunSingle={(id) => void handleRunSingle(id)}
            onStop={() => void handleStop()}
            onToggleActivity={(id, enabled) => void handleToggleActivity(id, enabled)}
            onEditActivity={(act) => setEditingActivity(act)}
            onCreateActivity={handleCreateActivity}
            onDeleteActivity={(id) => void handleDeleteActivity(id)}
            onClearLogs={() => {
              setLogs([])
              setLatestSummary(null)
            }}
            onGoToSniffer={() => setActiveTab('sniffer')}
            onGoToAccount={() => setActiveTab('account')}
          />
        )}

        {activeTab === 'sniffer' && (
          <SnifferPage
            status={snifferStatus}
            captured={captured}
            activities={activities}
            onOpenSniffer={async (url) => {
              const s = await window.dnfApi.sniffer.open(url)
              setSnifferStatus(s)
            }}
            onCloseSniffer={async () => {
              const s = await window.dnfApi.sniffer.close()
              setSnifferStatus(s)
            }}
            onClearCaptured={async () => {
              const next = await window.dnfApi.sniffer.clear()
              setCaptured(next)
            }}
            onSaveAsActivity={handleSaveActivity}
            onImportActivities={handleImportActivities}
          />
        )}

        {activeTab === 'account' && (
          <AccountPage
            auth={auth}
            dataPath={dataPath}
            onRefreshAuth={refreshAuth}
            onOpenLogin={async (url) => {
              await window.dnfApi.auth.openLogin(url)
            }}
            onLogout={async () => {
              const snapshot = await window.dnfApi.auth.logout()
              setAuth(snapshot)
            }}
            onUpdateAccount={handleUpdateAccount}
          />
        )}
      </main>

      <ActivityEditorModal
        activity={editingActivity}
        onClose={() => setEditingActivity(null)}
        onSave={handleSaveActivity}
      />
    </div>
  )
}
