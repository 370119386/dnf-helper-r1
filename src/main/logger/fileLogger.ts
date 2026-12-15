import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import type { RunLogEvent, RunSummary } from '@shared/types'

function sanitizeLogText(text: string): string {
  return text
    .replace(/(access_token|skey|p_skey|sAMSAccessToken|token)=([^&\s;"']+)/gi, '$1=***')
    .replace(/("(?:token|access_token|userSig|payToken|skey|p_skey)"\s*:\s*")([^"]+)(")/gi, '$1***$3')
    .replace(/(Clsq-Verify|T-ACCESS-TOKEN)["':\s]+[^\s,"'}]+/gi, '$1=***')
}

export class FileLogger {
  private readonly logDir: string
  private readonly appLogPath: string
  private readonly latestRunPath: string

  constructor() {
    // In dev mode write straight to workspace `logs/` so it is easy to inspect;
    // when packaged write to Electron userData `logs/`.
    this.logDir = app.isPackaged
      ? join(app.getPath('userData'), 'logs')
      : join(process.cwd(), 'logs')
    this.appLogPath = join(this.logDir, 'app.log')
    this.latestRunPath = join(this.logDir, 'latest-run.log')
    this.ensureDir()
  }

  private ensureDir(): void {
    if (!existsSync(this.logDir)) {
      mkdirSync(this.logDir, { recursive: true })
    }
  }

  getLatestRunLogPath(): string {
    return this.latestRunPath
  }

  logApp(tag: string, message: string): void {
    try {
      this.ensureDir()
      const line = `[${new Date().toISOString()}] [${tag}] ${sanitizeLogText(message)}\n`
      appendFileSync(this.appLogPath, line, 'utf-8')
    } catch {
      // Never break app execution on log write error
    }
  }

  startRun(header: string): void {
    try {
      this.ensureDir()
      const content = `=== DNF Helper Run Log ===\nStarted: ${new Date().toISOString()}\n${sanitizeLogText(header)}\n\n`
      writeFileSync(this.latestRunPath, content, 'utf-8')
      this.logApp('RUN', header)
    } catch {
      // Ignore
    }
  }

  appendRunEvent(event: RunLogEvent): void {
    try {
      this.ensureDir()
      const parts = [
        `[${event.timestamp}]`,
        `[${event.level.toUpperCase()}]`,
        event.activityName ? `[${event.activityName}]` : '',
        event.stepName ? `[${event.stepName}]` : '',
        sanitizeLogText(event.message)
      ].filter(Boolean)

      let block = `${parts.join(' ')}\n`
      if (event.result) {
        block += `  outcome=${event.result.outcome} retCode=${event.result.retCode ?? 'null'} duration=${event.result.durationMs}ms\n`
        if (event.result.rawPreview) {
          block += `  raw=${sanitizeLogText(event.result.rawPreview)}\n`
        }
      }
      appendFileSync(this.latestRunPath, block, 'utf-8')
    } catch {
      // Ignore
    }
  }

  finishRun(summary: RunSummary): void {
    try {
      this.ensureDir()
      const footer = [
        '\n=== Run Summary ===',
        `Finished: ${summary.finishedAt}`,
        `Account: ${summary.accountUin ?? 'none'}`,
        `Total: ${summary.totalSteps} | Success: ${summary.successCount} | AlreadyClaimed: ${summary.alreadyClaimedCount} | NotQualified: ${summary.notQualifiedCount} | Error: ${summary.errorCount} | AuthExpired: ${summary.authExpired}`,
        `Rewards: ${summary.rewards.length > 0 ? summary.rewards.join(', ') : '(none)'}`,
        ''
      ].join('\n')
      appendFileSync(this.latestRunPath, footer, 'utf-8')
      this.logApp(
        'RUN_DONE',
        `total=${summary.totalSteps} success=${summary.successCount} already=${summary.alreadyClaimedCount} notQual=${summary.notQualifiedCount} err=${summary.errorCount}`
      )
    } catch {
      // Ignore
    }
  }
}
