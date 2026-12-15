import { ipcMain, shell, type BrowserWindow } from 'electron'
import type { AccountProfile, ActivityConfig, AppSettings } from '@shared/types'
import type { DnfHelperAuthManager } from '../auth/helperAuth'
import type { QqAuthManager } from '../auth/qqAuth'
import type { DnfGameDataService } from '../dnf/serverAndRole'
import { runActivitiesBatch } from '../engine/runner'
import type { FileLogger } from '../logger/fileLogger'
import type { ActivitySniffer } from '../sniffer/activitySniffer'
import type { ConfigStore } from '../store/configStore'

export interface IpcContext {
  getMainWindow: () => BrowserWindow | null
  store: ConfigStore
  authManager: QqAuthManager
  helperAuthManager: DnfHelperAuthManager
  dnfGameData: DnfGameDataService
  sniffer: ActivitySniffer
  logger: FileLogger
}

export function registerIpcHandlers(ctx: IpcContext): void {
  let activeRunController: AbortController | null = null

  const sendToRenderer = (channel: string, payload: unknown): void => {
    const win = ctx.getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }

  // Auth & Account
  ipcMain.handle('auth:getSnapshot', () => ctx.authManager.getAuthSnapshot())
  ipcMain.handle('auth:openLogin', async (_e, customUrl?: string) => {
    if (!customUrl) {
      await ctx.helperAuthManager.openHelperLoginWindow()
      return
    }
    await ctx.authManager.openLoginWindow(customUrl)
  })
  ipcMain.handle('auth:openHelperLogin', () => ctx.helperAuthManager.openHelperLoginWindow())
  ipcMain.handle('auth:logout', () => ctx.authManager.logout())

  ipcMain.handle('account:update', (_e, partial: Partial<AccountProfile>) => {
    return ctx.store.updateAccount(partial)
  })

  // Settings
  ipcMain.handle('settings:get', () => ctx.store.getSettings())
  ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) => {
    return ctx.store.updateSettings(partial)
  })
  ipcMain.handle('store:getDataPath', () => ctx.store.getDataPath())

  // Activities CRUD
  ipcMain.handle('activities:list', () => ctx.store.getActivities())
  ipcMain.handle('activities:upsert', (_e, activity: ActivityConfig) => {
    return ctx.store.upsertActivity(activity)
  })
  ipcMain.handle('activities:delete', (_e, id: string) => {
    return ctx.store.deleteActivity(id)
  })
  ipcMain.handle('activities:toggle', (_e, id: string, enabled: boolean) => {
    return ctx.store.toggleActivity(id, enabled)
  })
  ipcMain.handle('activities:import', (_e, activities: ActivityConfig[]) => {
    return ctx.store.importActivities(activities)
  })

  // History & Runner
  ipcMain.handle('runner:history', () => ctx.store.getHistory())
  ipcMain.handle('runner:isRunning', () => activeRunController !== null)

  ipcMain.handle('runner:run', async (_e, activityIds?: string[]) => {
    if (activeRunController) {
      throw new Error('当前已有任务正在运行，请等待完成或先点击中止')
    }

    const snapshot = await ctx.authManager.getAuthSnapshot()
    const allActivities = ctx.store.getActivities()
    const selected =
      Array.isArray(activityIds) && activityIds.length > 0
        ? allActivities
            .filter((a) => activityIds.includes(a.id))
            .map((a) => ({ ...a, enabled: true }))
        : allActivities

    activeRunController = new AbortController()
    sendToRenderer('runner:state', { running: true })
    ctx.logger.startRun(
      `Account=${snapshot.account.nickname || snapshot.account.uin || 'unlogged'} area=${snapshot.account.areaName || snapshot.account.areaId || 'unset'} role=${snapshot.account.roleName || snapshot.account.roleId || 'unset'} activities=${selected.filter((a) => a.enabled).length}`
    )

    try {
      const summary = await runActivitiesBatch({
        account: snapshot.account,
        activities: selected,
        settings: ctx.store.getSettings(),
        fetcher: ctx.authManager.createSessionFetcher(),
        cookieResolver: ctx.authManager.createCookieResolver(),
        roleProvider: (areaId) => ctx.dnfGameData.getRoles(areaId),
        signal: activeRunController.signal,
        onLog: (event) => {
          ctx.logger.appendRunEvent(event)
          sendToRenderer('runner:log', event)
        }
      })

      ctx.logger.finishRun(summary)
      ctx.store.appendHistory(summary)
      sendToRenderer('runner:done', summary)
      return summary
    } catch (err) {
      const msg = err instanceof Error ? `${err.message}\n${err.stack || ''}` : String(err)
      ctx.logger.logApp('RUN_ERROR', msg)
      ctx.logger.appendRunEvent({
        runId: 'error',
        timestamp: new Date().toISOString(),
        level: 'error',
        message: `批次执行异常：${err instanceof Error ? err.message : String(err)}`
      })
      throw err
    } finally {
      activeRunController = null
      sendToRenderer('runner:state', { running: false })
    }
  })

  ipcMain.handle('runner:stop', () => {
    if (activeRunController) {
      activeRunController.abort()
      return true
    }
    return false
  })

  // Built-in Activity Sniffer
  ipcMain.handle('sniffer:getStatus', () => ctx.sniffer.getStatus())
  ipcMain.handle('sniffer:getCaptured', () => ctx.sniffer.getCaptured())
  ipcMain.handle('sniffer:clear', () => ctx.sniffer.clearCaptured())
  ipcMain.handle('sniffer:open', (_e, url: string) => ctx.sniffer.openUrl(url))
  ipcMain.handle('sniffer:close', () => ctx.sniffer.close())

  // DNF Server & Role Selector
  ipcMain.handle('dnf:getServers', (_e, forceRefresh?: boolean) =>
    ctx.dnfGameData.getServers(Boolean(forceRefresh))
  )
  ipcMain.handle('dnf:getRoles', async (_e, areaId: string) => {
    const res = await ctx.dnfGameData.getRoles(areaId)
    ctx.logger.logApp(
      'ROLES',
      `area=${areaId} ok=${res.ok} count=${res.roles.length} msg=${res.message} raw=${res.rawPreview ?? ''}`
    )
    return res
  })
  ipcMain.handle('dnf:scanRoles', (_e, regionId?: string) =>
    ctx.dnfGameData.scanServersForRoles(regionId)
  )

  // Utility
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      return shell.openExternal(url)
    }
    return undefined
  })
}
