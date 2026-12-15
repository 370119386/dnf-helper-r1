import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Globe,
  KeyRound,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  UserCheck,
  XCircle
} from 'lucide-react'
import type {
  AccountProfile,
  AuthSnapshot,
  DnfDiscoveredAreaRoles,
  DnfRegionGroup,
  DnfRoleInfo
} from '@shared/types'

interface AccountPageProps {
  auth: AuthSnapshot | null
  dataPath: string
  onRefreshAuth: () => Promise<void>
  onOpenLogin: (customUrl?: string) => Promise<void>
  onLogout: () => Promise<void>
  onUpdateAccount: (partial: Partial<AccountProfile>) => Promise<void>
}

export const AccountPage: React.FC<AccountPageProps> = ({
  auth,
  dataPath,
  onRefreshAuth,
  onOpenLogin,
  onLogout,
  onUpdateAccount
}) => {
  const [refreshing, setRefreshing] = useState(false)
  const [regions, setRegions] = useState<DnfRegionGroup[]>([])
  const [loadingServers, setLoadingServers] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const [selectedRegionId, setSelectedRegionId] = useState('')
  const [selectedAreaId, setSelectedAreaId] = useState('')
  const [selectedRoleId, setSelectedRoleId] = useState('')

  const [roles, setRoles] = useState<DnfRoleInfo[]>([])
  const [loadingRoles, setLoadingRoles] = useState(false)
  const [roleMessage, setRoleMessage] = useState<string | null>(null)
  const [roleRawPreview, setRoleRawPreview] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanMessage, setScanMessage] = useState<string | null>(null)
  const [discoveredAreas, setDiscoveredAreas] = useState<DnfDiscoveredAreaRoles[]>([])
  const [savedTip, setSavedTip] = useState(false)
  const [helperUserId, setHelperUserId] = useState('')
  const [helperToken, setHelperToken] = useState('')
  const [helperUniqueRoleId, setHelperUniqueRoleId] = useState('')
  const [helperSavedTip, setHelperSavedTip] = useState(false)
  const [helperLoginLoading, setHelperLoginLoading] = useState(false)
  const [helperLoginMsg, setHelperLoginMsg] = useState<string | null>(null)

  const loadServers = useCallback(async (force = false) => {
    setLoadingServers(true)
    setServerError(null)
    try {
      const list = await window.dnfApi.dnf.getServers(force)
      setRegions(list)
      if (list.length === 0) {
        setServerError('拉取 DNF 官方区服列表为空，请点击刷新重试')
      }
    } catch (err) {
      setServerError(`拉取区服列表失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setLoadingServers(false)
    }
  }, [])

  const loadRolesForArea = useCallback(
    async (areaId: string, preferredRoleId?: string) => {
      if (!areaId) {
        setRoles([])
        setRoleMessage(null)
        return
      }
      if (!auth?.loggedIn) {
        setRoles([])
        setRoleMessage('请先完成 QQ 扫码登录，登录后即可自动拉取该大区下的角色列表')
        return
      }

      setLoadingRoles(true)
      setRoleMessage('正在从腾讯官方接口查询该大区角色...')
      setRoleRawPreview(null)
      try {
        const result = await window.dnfApi.dnf.getRoles(areaId)
        setRoles(result.roles)
        setRoleMessage(result.message)
        setRoleRawPreview(result.roles.length === 0 ? (result.rawPreview ?? null) : null)

        if (result.roles.length > 0) {
          const targetId =
            preferredRoleId && result.roles.some((r) => r.roleId === preferredRoleId)
              ? preferredRoleId
              : result.roles[0].roleId
          setSelectedRoleId(targetId)
        } else {
          setSelectedRoleId('')
        }
      } catch (err) {
        setRoles([])
        setRoleMessage(`查询角色失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setLoadingRoles(false)
      }
    },
    [auth?.loggedIn]
  )

  // Initial server list fetch
  useEffect(() => {
    void loadServers(false)
  }, [loadServers])

  // Sync saved DNF Assistant helper credentials
  useEffect(() => {
    if (auth?.account.helperAuth) {
      setHelperUserId(auth.account.helperAuth.userId || '')
      setHelperToken(auth.account.helperAuth.token || '')
      setHelperUniqueRoleId(auth.account.helperAuth.uniqueRoleId || '')
    }
  }, [auth?.account.helperAuth])

  // Sync saved account area/role into dropdowns when regions or account load
  useEffect(() => {
    if (regions.length === 0) return
    const savedAreaId = auth?.account.areaId || ''
    const savedRoleId = auth?.account.roleId || ''

    if (savedAreaId) {
      const ownerRegion = regions.find((g) => g.servers.some((s) => s.id === savedAreaId))
      if (ownerRegion) {
        setSelectedRegionId(ownerRegion.id)
        setSelectedAreaId(savedAreaId)
        setSelectedRoleId(savedRoleId)
        return
      }
    }

    if (!selectedRegionId) {
      const firstRegion = regions[0]
      setSelectedRegionId(firstRegion.id)
      if (firstRegion.servers[0]) {
        setSelectedAreaId(firstRegion.servers[0].id)
      }
    }
  }, [regions, auth?.account.areaId, auth?.account.roleId, selectedRegionId])

  // Auto-query roles whenever selected server or login state changes
  useEffect(() => {
    if (selectedAreaId && auth?.loggedIn) {
      const preferred =
        selectedAreaId === auth.account.areaId ? auth.account.roleId : undefined
      void loadRolesForArea(selectedAreaId, preferred)
    } else if (!auth?.loggedIn) {
      setRoles([])
      setRoleMessage(null)
    }
  }, [selectedAreaId, auth?.loggedIn, auth?.account.areaId, auth?.account.roleId, loadRolesForArea])

  const currentRegion = useMemo(
    () => regions.find((g) => g.id === selectedRegionId) ?? null,
    [regions, selectedRegionId]
  )

  const currentServer = useMemo(
    () => currentRegion?.servers.find((s) => s.id === selectedAreaId) ?? null,
    [currentRegion, selectedAreaId]
  )

  const currentRole = useMemo(
    () => roles.find((r) => r.roleId === selectedRoleId) ?? null,
    [roles, selectedRoleId]
  )

  const handleRefresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await onRefreshAuth()
    } finally {
      setRefreshing(false)
    }
  }

  const handleRegionChange = (nextRegionId: string): void => {
    setSelectedRegionId(nextRegionId)
    const found = regions.find((g) => g.id === nextRegionId)
    const firstServerId = found?.servers[0]?.id ?? ''
    setSelectedAreaId(firstServerId)
    setSelectedRoleId('')
  }

  const handleAreaChange = (nextAreaId: string): void => {
    setSelectedAreaId(nextAreaId)
    setSelectedRoleId('')
  }

  const handleSaveRole = async (): Promise<void> => {
    if (!currentServer) return
    await onUpdateAccount({
      areaId: currentServer.id,
      areaName: currentServer.name,
      roleId: currentRole?.roleId ?? '',
      roleName: currentRole?.roleName ?? ''
    })
    setSavedTip(true)
    setTimeout(() => setSavedTip(false), 2000)
  }

  const handleOpenHelperQrLogin = async (): Promise<void> => {
    setHelperLoginLoading(true)
    setHelperLoginMsg('请用手机 QQ 扫描弹窗中的二维码，扫一次即可同时登录 DNF 官网与 DNF 助手...')
    try {
      const res = await window.dnfApi.auth.openHelperLogin()
      setHelperLoginMsg(res.message)
      if (res.ok) {
        await onRefreshAuth()
      }
    } catch (err) {
      setHelperLoginMsg(`DNF 助手登录异常：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setHelperLoginLoading(false)
    }
  }

  const handleSaveHelperAuth = async (): Promise<void> => {
    await onUpdateAccount({
      helperAuth: {
        userId: helperUserId.trim(),
        token: helperToken.trim(),
        uniqueRoleId: helperUniqueRoleId.trim(),
        cGameId: '10014'
      }
    })
    setHelperSavedTip(true)
    setTimeout(() => setHelperSavedTip(false), 2000)
  }

  const handlePasteHelperUrl = (raw: string): void => {
    try {
      const url = new URL(raw.trim())
      const uid = url.searchParams.get('userId')
      const tok = url.searchParams.get('token')
      const urid = url.searchParams.get('uniqueRoleId') || url.searchParams.get('roleId')
      if (uid) setHelperUserId(uid)
      if (tok) setHelperToken(tok)
      if (urid) setHelperUniqueRoleId(urid)
    } catch {
      // Not a full URL; ignore
    }
  }

  const handleScanAllServers = async (): Promise<void> => {
    if (!auth?.loggedIn) return
    setScanning(true)
    setScanMessage('正在扫描全部 120 个 DNF 端游区服，约需 3~5 秒...')
    setDiscoveredAreas([])
    try {
      const res = await window.dnfApi.dnf.scanRoles()
      setScanMessage(res.message)
      setDiscoveredAreas(res.found)
      if (res.found.length > 0) {
        const first = res.found[0]
        setSelectedRegionId(first.regionId)
        setSelectedAreaId(first.areaId)
        setRoles(first.roles)
        setSelectedRoleId(first.roles[0]?.roleId ?? '')
        setRoleRawPreview(null)
        setRoleMessage(`已定位到 ${first.areaName}，共 ${first.roles.length} 个角色`)
      }
    } catch (err) {
      setScanMessage(`扫描失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Login Status Card */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              {auth?.account.avatarUrl ? (
                <img
                  src={auth.account.avatarUrl}
                  alt="QQ Avatar"
                  className="h-14 w-14 rounded-2xl border border-amber-500/40 bg-slate-900 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900 text-slate-500">
                  <QrCode className="h-7 w-7" />
                </div>
              )}

              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-white">
                    {auth?.loggedIn
                      ? auth.account.nickname
                        ? `${auth.account.nickname}${auth.account.uin && !auth.account.uin.startsWith('QC:') ? ` (${auth.account.uin})` : ''}`
                        : `QQ ${auth.account.uin}`
                      : '未登录 QQ 账号'}
                  </h2>
                  {auth?.loggedIn ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      登录态有效
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
                      <XCircle className="h-3.5 w-3.5" />
                      待登录
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {auth?.message || '点击右侧按钮弹出腾讯官方扫码登录窗口'}
                </p>
                {auth?.account.lastLoginAt && (
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    最近登录：{new Date(auth.account.lastLoginAt).toLocaleString('zh-CN')} · 当前本地缓存{' '}
                    {auth.cookieCount} 条 Cookie
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleRefresh()}
                className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                检测状态
              </button>
              <button
                onClick={() => void onOpenLogin()}
                className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <QrCode className="h-4 w-4" />
                {auth?.loggedIn ? '重新一码双登' : 'QQ 一码双登（官网+助手）'}
              </button>
              <button
                onClick={() =>
                  void onOpenLogin('https://dnf.qq.com/cp/a20261102wegame/index.html')
                }
                className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300"
                title="单独打开 DNF 官网活动页登录（保留已连接的 DNF 助手凭据）"
              >
                <Globe className="h-3.5 w-3.5" />
                官网 QQ 登录
              </button>
              {auth?.loggedIn && (
                <button
                  onClick={() => void onLogout()}
                  className="flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  清除登录态
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              所有 QQ Cookie 仅保存在本机 Electron 隔离分区（<code className="text-slate-300">{auth?.account.partition}</code>
              ），不会上传到任何第三方服务器。本地配置路径：<code className="text-slate-300">{dataPath}</code>
            </span>
          </div>
        </div>

        {/* Cascading DNF Server & Role Selector */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <UserCheck className="h-4 w-4 text-amber-400" />
                绑定大区与领奖角色
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                自动同步腾讯官方 DNF 全大区列表；选定服务器后将实时查询该区服下的角色供下拉选择。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={scanning || !auth?.loggedIn}
                onClick={() => void handleScanAllServers()}
                className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
              >
                {scanning ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Search className="h-3 w-3" />
                )}
                {scanning ? '全服扫描中...' : '全服自动找角色'}
              </button>
              <button
                disabled={loadingServers}
                onClick={() => void loadServers(true)}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loadingServers ? 'animate-spin' : ''}`} />
                刷新区服
              </button>
              <button
                disabled={loadingRoles || !selectedAreaId || !auth?.loggedIn}
                onClick={() => void loadRolesForArea(selectedAreaId, selectedRoleId)}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-40"
              >
                <RefreshCw className={`h-3 w-3 ${loadingRoles ? 'animate-spin' : ''}`} />
                刷新角色
              </button>
            </div>
          </div>

          {scanMessage && (
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
              <div className="text-slate-300">{scanMessage}</div>
              {discoveredAreas.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {discoveredAreas.map((item) => (
                    <button
                      key={item.areaId}
                      onClick={() => {
                        setSelectedRegionId(item.regionId)
                        setSelectedAreaId(item.areaId)
                        setRoles(item.roles)
                        setSelectedRoleId(item.roles[0]?.roleId ?? '')
                        setRoleRawPreview(null)
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                        selectedAreaId === item.areaId
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-amber-500/50'
                      }`}
                    >
                      {item.areaName}（{item.roles.length} 个角色）
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {serverError && (
            <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {serverError}
            </div>
          )}

          <div className="mt-4 grid grid-cols-3 gap-3">
            {/* Step 1: Region Group */}
            <div>
              <label className="mb-1 block text-xs text-slate-400">1. 选择大区组</label>
              <select
                value={selectedRegionId}
                disabled={loadingServers || regions.length === 0}
                onChange={(e) => handleRegionChange(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {regions.length === 0 ? (
                  <option value="">{loadingServers ? '正在加载区服...' : '暂无数据'}</option>
                ) : (
                  regions.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}（{group.servers.length} 个服）
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Step 2: Specific Server */}
            <div>
              <label className="mb-1 block text-xs text-slate-400">2. 选择服务器</label>
              <select
                value={selectedAreaId}
                disabled={!currentRegion || currentRegion.servers.length === 0}
                onChange={(e) => handleAreaChange(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {(currentRegion?.servers ?? []).map((srv) => (
                  <option key={srv.id} value={srv.id}>
                    {srv.name} (ID: {srv.id})
                  </option>
                ))}
              </select>
            </div>

            {/* Step 3: Character Role */}
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-400">
                3. 选择角色
                {loadingRoles && <Loader2 className="h-3 w-3 animate-spin text-amber-400" />}
              </label>
              <select
                value={selectedRoleId}
                disabled={!auth?.loggedIn || loadingRoles || roles.length === 0}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {!auth?.loggedIn ? (
                  <option value="">请先扫码登录 QQ</option>
                ) : loadingRoles ? (
                  <option value="">正在查询该区角色...</option>
                ) : roles.length === 0 ? (
                  <option value="">该大区下未查到角色</option>
                ) : (
                  roles.map((role) => (
                    <option key={role.roleId} value={role.roleId}>
                      {role.roleName}
                      {role.roleLevel ? ` (Lv.${role.roleLevel})` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-400">
              {roleMessage && <span>{roleMessage}</span>}
              {auth?.account.areaName && (
                <span className="ml-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                  当前已保存：{auth.account.areaName}
                  {auth.account.roleName ? ` · ${auth.account.roleName}` : ''}（area={auth.account.areaId}
                  {auth.account.roleId ? `, roleId=${auth.account.roleId}` : ''}）
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {savedTip && <span className="text-xs text-emerald-400">已保存默认大区与角色</span>}
              <button
                disabled={!currentServer}
                onClick={() => void handleSaveRole()}
                className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                保存选中的大区与角色
              </button>
            </div>
          </div>

          {roleRawPreview && (
            <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 font-mono text-[11px] break-all text-slate-400">
              接口原始返回：{roleRawPreview}
            </div>
          )}
        </div>

        {/* DNF Assistant (编年有礼 3.0) Credentials */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-white">
                  DNF 助手登录（用于「编年有礼 3.0」自动做任务 & 领等级奖励）
                </h3>
                {auth?.account.helperAuth?.userId && auth?.account.helperAuth?.token ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    已连接 · userId {auth.account.helperAuth.userId}
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
                    未登录助手
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                点击右侧扫码即可<span className="text-emerald-300">一码双登</span>：自动调用 DNF 助手{' '}
                <code className="text-amber-300">/user/login</code> 获取 <code className="text-amber-300">userId</code> 与{' '}
                <code className="text-amber-300">token</code>，并同步登录全部 DNF 官网活动！
              </p>
            </div>

            <button
              disabled={helperLoginLoading}
              onClick={() => void handleOpenHelperQrLogin()}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {helperLoginLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode className="h-4 w-4" />
              )}
              {auth?.account.helperAuth?.token ? '重新扫码刷新（一码双登）' : 'QQ 一码双登（扫一次码）'}
            </button>
          </div>

          {helperLoginMsg && (
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
              {helperLoginMsg}
            </div>
          )}

          <div className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">助手 userId（社区 ID）</label>
              <input
                value={helperUserId}
                onChange={(e) => {
                  const val = e.target.value
                  if (val.startsWith('http')) {
                    handlePasteHelperUrl(val)
                  } else {
                    setHelperUserId(val)
                  }
                }}
                placeholder="如 123456789（或粘贴完整 URL）"
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">助手 token</label>
              <input
                type="password"
                value={helperToken}
                onChange={(e) => setHelperToken(e.target.value)}
                placeholder="助手登录后获取的 token"
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">uniqueRoleId（可选，默认用上方角色 ID）</label>
              <input
                value={helperUniqueRoleId}
                onChange={(e) => setHelperUniqueRoleId(e.target.value)}
                placeholder="选填"
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-3 flex items-center justify-end gap-3">
            {helperSavedTip && <span className="text-xs text-emerald-400">已保存 DNF 助手凭据</span>}
            <button
              onClick={() => void handleSaveHelperAuth()}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-xs font-medium text-white hover:bg-slate-700"
            >
              <Save className="h-3.5 w-3.5" />
              保存助手凭据
            </button>
          </div>
        </div>

        {/* Subdomain Cookie & g_tk Status */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">各腾讯子域登录态与动态 g_tk</h3>
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => void onOpenLogin('https://daoju.qq.com/dnf/')}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:border-amber-500/50 hover:text-amber-300"
              >
                <Globe className="h-3 w-3" />
                同步道聚城域
              </button>
              <button
                onClick={() => void onOpenLogin('https://xinyue.qq.com/')}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:border-amber-500/50 hover:text-amber-300"
              >
                <Globe className="h-3 w-3" />
                同步心悦域
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/80 text-slate-400">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">域名</th>
                  <th className="px-3.5 py-2.5 font-medium">uin</th>
                  <th className="px-3.5 py-2.5 font-medium">skey</th>
                  <th className="px-3.5 py-2.5 font-medium">p_skey</th>
                  <th className="px-3.5 py-2.5 font-medium">实时 g_tk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {(auth?.domains ?? []).map((item) => (
                  <tr key={item.domain} className="bg-slate-950/30">
                    <td className="px-3.5 py-2.5 font-mono text-slate-200">{item.domain}</td>
                    <td className="px-3.5 py-2.5">
                      {item.hasUin ? (
                        <span className="text-emerald-400">已获取</span>
                      ) : (
                        <span className="text-slate-600">无</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {item.hasSkey ? (
                        <span className="text-emerald-400">已获取</span>
                      ) : (
                        <span className="text-slate-600">无</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {item.hasPSkey ? (
                        <span className="text-emerald-400">已获取</span>
                      ) : (
                        <span className="text-slate-500">未访问子域</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-amber-300">
                      {item.gtk !== null ? item.gtk : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
