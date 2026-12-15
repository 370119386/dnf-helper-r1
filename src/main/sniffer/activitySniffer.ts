import { BrowserWindow } from 'electron'
import type { CapturedRequest, SnifferStatus } from '@shared/types'
import { parseTencentApiResponse } from '../engine/parser'
import type { QqAuthManager } from '../auth/qqAuth'
import { analyzeNetworkRequest } from './requestAnalyzer'

export { analyzeNetworkRequest }

export class ActivitySniffer {
  private win: BrowserWindow | null = null
  private currentUrl = ''
  private captured: CapturedRequest[] = []
  private readonly pendingByCdpId = new Map<string, CapturedRequest>()
  private readonly authManager: QqAuthManager
  private readonly onCapturedUpdate?: (items: CapturedRequest[]) => void
  private readonly onStatusChange?: (status: SnifferStatus) => void

  constructor(
    authManager: QqAuthManager,
    callbacks?: {
      onCapturedUpdate?: (items: CapturedRequest[]) => void
      onStatusChange?: (status: SnifferStatus) => void
    }
  ) {
    this.authManager = authManager
    this.onCapturedUpdate = callbacks?.onCapturedUpdate
    this.onStatusChange = callbacks?.onStatusChange
  }

  getStatus(): SnifferStatus {
    return {
      isOpen: Boolean(this.win && !this.win.isDestroyed()),
      currentUrl: this.currentUrl,
      capturedCount: this.captured.length
    }
  }

  getCaptured(): CapturedRequest[] {
    return [...this.captured]
  }

  clearCaptured(): CapturedRequest[] {
    this.captured = []
    this.pendingByCdpId.clear()
    this.emitUpdate()
    return []
  }

  private emitUpdate(): void {
    this.onCapturedUpdate?.(this.getCaptured())
    this.onStatusChange?.(this.getStatus())
  }

  async openUrl(targetUrl: string): Promise<SnifferStatus> {
    const normalizedUrl = /^https?:\/\//i.test(targetUrl.trim())
      ? targetUrl.trim()
      : `https://${targetUrl.trim()}`

    if (this.win && !this.win.isDestroyed()) {
      this.win.focus()
      await this.win.loadURL(normalizedUrl)
      this.currentUrl = normalizedUrl
      this.onStatusChange?.(this.getStatus())
      return this.getStatus()
    }

    const ses = await this.authManager.ensureSessionReady()
    const win = new BrowserWindow({
      width: 1220,
      height: 820,
      title: 'DNF 活动采集浏览器（操作领奖按钮将自动抓取接口）',
      autoHideMenuBar: true,
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false
      }
    })

    this.win = win
    this.currentUrl = normalizedUrl

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        void win.loadURL(url)
      }
      return { action: 'deny' }
    })

    win.webContents.on('did-navigate', (_e, url) => {
      this.currentUrl = url
      this.onStatusChange?.(this.getStatus())
    })

    try {
      win.webContents.debugger.attach('1.3')
      await win.webContents.debugger.sendCommand('Network.enable')

      win.webContents.debugger.on('message', (_event, method, params) => {
        if (method === 'Network.requestWillBeSent') {
          const requestId = String(params.requestId ?? '')
          const req = params.request as {
            url?: string
            method?: string
            headers?: Record<string, string>
            postData?: string
          }
          if (!req?.url) return

          const analyzed = analyzeNetworkRequest({
            url: req.url,
            method: req.method ?? 'GET',
            headers: req.headers ?? {},
            postData: req.postData,
            resourceType: params.type
          })

          if (analyzed) {
            this.pendingByCdpId.set(requestId, analyzed)
            this.captured = [analyzed, ...this.captured].slice(0, 100)
            this.emitUpdate()
          }
        } else if (method === 'Network.responseReceived') {
          const requestId = String(params.requestId ?? '')
          const item = this.pendingByCdpId.get(requestId)
          if (item && params.response) {
            item.statusCode = Number(params.response.status ?? 200)
            this.emitUpdate()
          }
        } else if (method === 'Network.loadingFinished') {
          const requestId = String(params.requestId ?? '')
          const item = this.pendingByCdpId.get(requestId)
          if (!item || win.isDestroyed()) return

          void win.webContents.debugger
            .sendCommand('Network.getResponseBody', { requestId })
            .then((bodyResult: { body?: string; base64Encoded?: boolean }) => {
              if (!bodyResult?.body) return
              const rawText = bodyResult.base64Encoded
                ? Buffer.from(bodyResult.body, 'base64').toString('utf-8')
                : bodyResult.body
              const parsed = parseTencentApiResponse(rawText, item.statusCode ?? 200)
              item.responsePreview = parsed.message || parsed.rawPreview
              this.emitUpdate()
            })
            .catch(() => {
              // Ignore body unavailable errors
            })
            .finally(() => {
              this.pendingByCdpId.delete(requestId)
            })
        }
      })
    } catch {
      // Debugger attach failed; window still usable for browsing
    }

    win.on('closed', () => {
      this.win = null
      this.pendingByCdpId.clear()
      this.onStatusChange?.(this.getStatus())
    })

    await win.loadURL(normalizedUrl)
    this.onStatusChange?.(this.getStatus())
    return this.getStatus()
  }

  close(): SnifferStatus {
    if (this.win && !this.win.isDestroyed()) {
      this.win.close()
    }
    this.win = null
    return this.getStatus()
  }
}
