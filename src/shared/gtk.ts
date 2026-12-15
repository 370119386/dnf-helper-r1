/**
 * Tencent g_tk / bkn (Times33 hash) algorithm.
 * Standard implementation used across qq.com / game.qq.com AMS & IDE APIs.
 */
export function computeGtk(skeyOrPSkey: string): number {
  let hash = 5381
  for (let i = 0; i < skeyOrPSkey.length; i += 1) {
    hash += (hash << 5) + skeyOrPSkey.charCodeAt(i)
  }
  return hash & 0x7fffffff
}

/**
 * Clean Tencent uin cookie value like "o0123456789" or "o123456789" into "123456789".
 */
export function normalizeUin(rawUin: string | null | undefined): string | null {
  if (!rawUin) return null
  const trimmed = rawUin.trim().replace(/^o/i, '').replace(/^0+/, '')
  return /^\d{5,15}$/.test(trimmed) ? trimmed : null
}

/**
 * Pick the best key for computing g_tk from a cookie map.
 * Tencent AMS/IDE prefers p_skey when present, falling back to skey.
 */
export function pickGtkSecret(cookies: Record<string, string>): string | null {
  const candidates = [cookies.p_skey, cookies.skey, cookies.rv2]
  for (const candidate of candidates) {
    if (candidate && candidate.trim().length > 0) {
      return candidate.trim()
    }
  }
  return null
}

/**
 * Replace {{variable}} placeholders in templates.
 */
export function interpolateTemplate(
  input: string,
  variables: Record<string, string>
): string {
  return input.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : ''
  })
}

/**
 * Build Tencent QQ public avatar URL from uin.
 */
export function getQqAvatarUrl(uin: string | null): string | null {
  if (!uin) return null
  return `https://q1.qlogo.cn/g?b=qq&nk=${encodeURIComponent(uin)}&s=100`
}
