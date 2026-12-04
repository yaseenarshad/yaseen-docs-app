import { describe, expect, it } from 'vitest'
import { buildVaultUrl, parseVaultUrl } from './vaultUrl'

describe('shared/vaultUrl (YAZ-6780)', () => {
  it('round-trips root, ref, and optional from, including parent-relative `..` paths', () => {
    const cases: Array<{ root: string; ref: string; from?: string }> = [
      { root: '/v/my vault', ref: 'pics/a b.png' },
      { root: '/v', ref: '../assets/people/TREV-23.jpg', from: 'People' },
      { root: '/v', ref: '../../../assets/pic.png', from: 'a/b/c' },
      { root: '/v', ref: 'ünï.PNG', from: 'pages/sub' },
      { root: '/v', ref: 'pic.png', from: '' },
      { root: '/v', ref: 'a+b?c#d&e=f.png', from: 'dir+1/sub&2' },
    ]
    for (const c of cases) {
      const url = buildVaultUrl(c.root, c.ref, c.from)
      expect(url.startsWith('app://vault/')).toBe(true)
      expect(parseVaultUrl(url)).toEqual(c)
    }
  })

  it('preserves literal `+` instead of decoding it as a space', () => {
    expect(parseVaultUrl('app://vault/?root=%2Fv&ref=a+b.png&from=dir+1')).toEqual({
      root: '/v',
      ref: 'a+b.png',
      from: 'dir+1',
    })
  })

  it('rejects malformed UTF-8 percent escapes cleanly instead of coercing to U+FFFD', () => {
    expect(parseVaultUrl('app://vault/?root=%2Fv&ref=%E0%A4%A.png')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=%2Fv&ref=a.png&from=%E0%A4%A')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=%E0%A4%A&ref=a.png')).toBeNull()
  })

  it('rejects NUL bytes in root, ref, or from', () => {
    expect(parseVaultUrl('app://vault/?root=%2Fv%00x&ref=a.png')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=%2Fv&ref=a%00.png')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=%2Fv&ref=a.png&from=pages%00sub')).toBeNull()
  })

  it('rejects wrong scheme, host, non-root pathname, relative root, or missing/empty ref', () => {
    expect(parseVaultUrl('https://vault/?root=%2Fv&ref=a.png')).toBeNull()
    expect(parseVaultUrl('app://yaseen/?root=%2Fv&ref=a.png')).toBeNull()
    expect(parseVaultUrl('app://vault/extra?root=%2Fv&ref=a.png')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=relative&ref=a.png')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=%2Fv&ref=')).toBeNull()
    expect(parseVaultUrl('app://vault/?root=%2Fv')).toBeNull()
    expect(parseVaultUrl('app://vault/')).toBeNull()
    expect(parseVaultUrl('not a url')).toBeNull()
  })
})
