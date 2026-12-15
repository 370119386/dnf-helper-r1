import { contextBridge, ipcRenderer } from 'electron'
import type {
  AccountProfile,
  ActivityConfig,
  AppSettings,
  AuthSnapshot,
  CapturedRequest,
  DnfRegionGroup,
  DnfRoleScanResult,
  DnfRolesQueryResult,
  RunLogEvent,
  RunSummary,
  SnifferStatus
} from '@shared/types'

export interface DnfHelperApi {
  auth: {
    getSnapshot: () => Promise<AuthSnapshot>
    openLogin: (customUrl?: string) => Promise<void>
    openHelperLogin: () => Promise<{ ok: boolean; message: string }>
    logout: () => Promise<AuthSnapshot>
    onChanged: (callback: (snapshot: AuthSnapshot) => void) => () => void
  }
  account: {
    update: (partial: Partial<AccountProfile>) => Promise<AccountProfile>
  }
  settings: {
    get: () => Promise<AppSettings>
    update: (partial: Partial<AppSettings>) => Promise<AppSettings>
    getDataPath: () => Promise<string>
  }
  activities: {
    list: () => Promise<ActivityConfig[]>
    upsert: (activity: ActivityConfig) => Promise<ActivityConfig[]>
    delete: (id: string) => Promise<ActivityConfig[]>
    toggle: (id: string, enabled: boolean) => Promise<ActivityConfig[]>
    importList: (activities: ActivityConfig[]) => Promise<ActivityConfig[]>
  }
  runner: {
    run: (activityIds?: string[]) => Promise<RunSummary>
    stop: () => Promise<boolean>
    isRunning: () => Promise<boolean>
    history: () => Promise<RunSummary[]>
    onLog: (callback: (event: RunLogEvent) => void) => () => void
    onState: (callback: (state: { running: boolean }) => void) => () => void
    onDone: (callback: (summary: RunSummary) => void) => () => void
  }
  sniffer: {
    getStatus: () => Promise<SnifferStatus>
    getCaptured: () => Promise<CapturedRequest[]>
    clear: () => Promise<CapturedRequest[]>
    open: (url: string) => Promise<SnifferStatus>
    close: () => Promise<SnifferStatus>
    onCaptured: (callback: (items: CapturedRequest[]) => void) => () => void
    onStatus: (callback: (status: SnifferStatus) => void) => () => void
  }
  dnf: {
    getServers: (forceRefresh?: boolean) => Promise<DnfRegionGroup[]>
    getRoles: (areaId: string) => Promise<DnfRolesQueryResult>
    scanRoles: (regionId?: string) => Promise<DnfRoleScanResult>
  }
  app: {
    openExternal: (url: string) => Promise<void>
  }
}

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => {
    callback(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: DnfHelperApi = {
  auth: {
    getSnapshot: () => ipcRenderer.invoke('auth:getSnapshot'),
    openLogin: (customUrl?: string) => ipcRenderer.invoke('auth:openLogin', customUrl),
    openHelperLogin: () => ipcRenderer.invoke('auth:openHelperLogin'),
    logout: () => ipcRenderer.invoke('auth:logout'),
    onChanged: (cb) => subscribe<AuthSnapshot>('auth:changed', cb)
  },
  account: {
    update: (partial) => ipcRenderer.invoke('account:update', partial)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (partial) => ipcRenderer.invoke('settings:update', partial),
    getDataPath: () => ipcRenderer.invoke('store:getDataPath')
  },
  activities: {
    list: () => ipcRenderer.invoke('activities:list'),
    upsert: (activity) => ipcRenderer.invoke('activities:upsert', activity),
    delete: (id) => ipcRenderer.invoke('activities:delete', id),
    toggle: (id, enabled) => ipcRenderer.invoke('activities:toggle', id, enabled),
    importList: (activities) => ipcRenderer.invoke('activities:import', activities)
  },
  runner: {
    run: (activityIds) => ipcRenderer.invoke('runner:run', activityIds),
    stop: () => ipcRenderer.invoke('runner:stop'),
    isRunning: () => ipcRenderer.invoke('runner:isRunning'),
    history: () => ipcRenderer.invoke('runner:history'),
    onLog: (cb) => subscribe<RunLogEvent>('runner:log', cb),
    onState: (cb) => subscribe<{ running: boolean }>('runner:state', cb),
    onDone: (cb) => subscribe<RunSummary>('runner:done', cb)
  },
  sniffer: {
    getStatus: () => ipcRenderer.invoke('sniffer:getStatus'),
    getCaptured: () => ipcRenderer.invoke('sniffer:getCaptured'),
    clear: () => ipcRenderer.invoke('sniffer:clear'),
    open: (url) => ipcRenderer.invoke('sniffer:open', url),
    close: () => ipcRenderer.invoke('sniffer:close'),
    onCaptured: (cb) => subscribe<CapturedRequest[]>('sniffer:captured', cb),
    onStatus: (cb) => subscribe<SnifferStatus>('sniffer:status', cb)
  },
  dnf: {
    getServers: (forceRefresh) => ipcRenderer.invoke('dnf:getServers', forceRefresh),
    getRoles: (areaId) => ipcRenderer.invoke('dnf:getRoles', areaId),
    scanRoles: (regionId) => ipcRenderer.invoke('dnf:scanRoles', regionId)
  },
  app: {
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url)
  }
}

contextBridge.exposeInMainWorld('dnfApi', api)
