import type { DnfHelperApi } from '../../preload/index'

declare global {
  interface Window {
    dnfApi: DnfHelperApi
  }
}

export {}
