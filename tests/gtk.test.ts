import { describe, expect, it } from 'vitest'
import { computeGtk, interpolateTemplate, normalizeUin, pickGtkSecret } from '@shared/gtk'

describe('Tencent g_tk & uin helpers', () => {
  it('computes standard Times33 g_tk hash accurately', () => {
    // Known test vector: hash=5381; for "a" (97): 5381 + (5381 << 5) + 97 = 177670
    expect(computeGtk('a')).toBe(177670)
    expect(computeGtk('@123456789')).toBeGreaterThan(0)
    expect(computeGtk('@123456789')).toBeLessThanOrEqual(0x7fffffff)
  })

  it('normalizes QQ uin cookies with leading o and zeros', () => {
    expect(normalizeUin('o0123456789')).toBe('123456789')
    expect(normalizeUin('o000010001')).toBe('10001')
    expect(normalizeUin('987654321')).toBe('987654321')
    expect(normalizeUin('invalid')).toBeNull()
    expect(normalizeUin('')).toBeNull()
  })

  it('prefers p_skey over skey when picking g_tk secret', () => {
    expect(pickGtkSecret({ skey: '@old', p_skey: 'new_pskey' })).toBe('new_pskey')
    expect(pickGtkSecret({ skey: '@only_skey' })).toBe('@only_skey')
    expect(pickGtkSecret({})).toBeNull()
  })

  it('interpolates {{var}} placeholders cleanly', () => {
    expect(
      interpolateTemplate('uin={{uin}}&g_tk={{ g_tk }}&missing={{none}}', {
        uin: '12345',
        g_tk: '998877'
      })
    ).toBe('uin=12345&g_tk=998877&missing=')
  })
})
