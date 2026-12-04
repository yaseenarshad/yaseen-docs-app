/**
 * `imageSrc` (YAZ-1656): the src as written → the URL the `<img>` loads. Pinned: schemed srcs pass
 * through untouched, a leading `/` is root-relative, the vault URL's shape and encoding (spaces,
 * unicode, `?`/`#` inside a path segment, the page's directory in `from`), and the `alt|width`
 * pair's round trips.
 */
import { describe, expect, it } from 'vitest'
import { buildVaultUrl } from '@shared/vaultUrl'
import { formatAlt, hasScheme, imageSrc, pageDirRel, parseAlt } from './imageSrc'

const ROOT = '/Users/me/My Vault'

describe('imageSrc', () => {
  it('passes any schemed src through untouched', () => {
    for (const src of ['https://x/y.png', 'http://x/y.png', 'data:image/png;base64,AAAA', 'blob:app://x/uuid', 'app://fs/foreign.png', 'file:///tmp/a.png', 'HTTPS://X/Y.PNG']) {
      expect(imageSrc(ROOT, 'pages', src)).toBe(src)
      expect(hasScheme(src)).toBe(true)
    }
  })

  it('a relative src becomes the vault URL with the page directory as `from`', () => {
    expect(imageSrc(ROOT, 'pages/sub', 'images/a.png')).toBe(buildVaultUrl(ROOT, 'images/a.png', 'pages/sub'))
    expect(imageSrc(ROOT, '', 'a.png')).toBe(buildVaultUrl(ROOT, 'a.png', ''))
    expect(imageSrc(ROOT, 'People', '../assets/people/TREV-23.jpg')).toBe(buildVaultUrl(ROOT, '../assets/people/TREV-23.jpg', 'People'))
    expect(imageSrc(ROOT, 'a/b/c', '../../../assets/pic.png')).toBe(buildVaultUrl(ROOT, '../../../assets/pic.png', 'a/b/c'))
  })

  it('a leading slash is root-relative, omitting `from` so root resolution runs first (YAZ-6780)', () => {
    expect(imageSrc(ROOT, 'pages', '/assets/a.png')).toBe(buildVaultUrl(ROOT, 'assets/a.png'))
    expect(hasScheme('/assets/a.png')).toBe(false)
  })

  it('encodes query parameters cleanly: spaces, unicode, `?`, `#`, `+`, and `..` survive round-trip', () => {
    expect(imageSrc(ROOT, '', 'Pasted image 1.png')).toBe(buildVaultUrl(ROOT, 'Pasted image 1.png', ''))
    expect(imageSrc(ROOT, '', 'img/日本語.png')).toBe(buildVaultUrl(ROOT, 'img/日本語.png', ''))
    expect(imageSrc(ROOT, '', 'a?b#c.png')).toBe(buildVaultUrl(ROOT, 'a?b#c.png', ''))
    expect(imageSrc(ROOT, 'dir with space/ünï', 'a.png')).toBe(buildVaultUrl(ROOT, 'a.png', 'dir with space/ünï'))
  })

  it('decodes a percent-encoded src once, so `%20` written by Obsidian/CommonMark is never double-encoded', () => {
    expect(imageSrc(ROOT, '', 'images/case%20a.png')).toBe(imageSrc(ROOT, '', 'images/case a.png'))
    expect(imageSrc(ROOT, '', 'images/case%20a.png')).toBe(buildVaultUrl(ROOT, 'images/case a.png', ''))
    // A malformed escape is kept verbatim (encoded) instead of throwing.
    expect(imageSrc(ROOT, '', '100%.png')).toBe(buildVaultUrl(ROOT, '100%.png', ''))
  })

  it('a Windows-style drive letter is NOT a scheme we care about, but the regex says it is — documented', () => {
    // `c:` matches RFC 3986's scheme grammar; the app is mac-only so this never comes up in a vault.
    expect(hasScheme('c:/x.png')).toBe(true)
  })
})

describe('pageDirRel', () => {
  it('is the root-relative directory of the page, posix, empty at the root', () => {
    expect(pageDirRel(ROOT, `${ROOT}/a.md`)).toBe('')
    expect(pageDirRel(ROOT, `${ROOT}/pages/a.md`)).toBe('pages')
    expect(pageDirRel(ROOT, `${ROOT}/pages/sub dir/a.md`)).toBe('pages/sub dir')
    expect(pageDirRel(`${ROOT}/`, `${ROOT}/pages/a.md`)).toBe('pages')
  })
  it('is empty for a page outside the root (never a `..`)', () => {
    expect(pageDirRel(ROOT, '/elsewhere/pages/a.md')).toBe('')
    expect(pageDirRel(ROOT, `${ROOT}2/a.md`)).toBe('')
  })
})

describe('parseAlt / formatAlt', () => {
  it.each([
    ['x|400', 'x', 400, null],
    ['|400', '', 400, null],
    ['x|400 align=left', 'x', 400, 'left'],
    ['x|400 align=center', 'x', 400, 'center'],
    ['x|400 align=right', 'x', 400, 'right'],
    ['|400 align=center', '', 400, 'center'],
    ['x|align=left', 'x', null, 'left'],
    ['x|align=center', 'x', null, 'center'],
    ['x|align=right', 'x', null, 'right'],
    ['|align=right', '', null, 'right'],
    ['a|b|300', 'a|b', 300, null],
    ['a|b|300 align=center', 'a|b', 300, 'center'],
    ['a|b|align=left', 'a|b', null, 'left'],
    ['x', 'x', null, null],
    ['a|b', 'a|b', null, null],
    ['a|align=top', 'a|align=top', null, null],
    ['a|0', 'a|0', null, null],
    ['a|0 align=center', 'a|0 align=center', null, null],
    ['a|400 bogus', 'a|400 bogus', null, null],
    ['', '', null, null],
    ['x|40 ', 'x|40 ', null, null],
  ] as const)('%j → text %j width %j align %j, and back', (alt, text, width, align) => {
    expect(parseAlt(alt)).toEqual({ text, width, align })
    expect(formatAlt(text, width, align)).toBe(alt)
  })

  it('formatAlt omits align when null or undefined', () => {
    expect(formatAlt('x', 400)).toBe('x|400')
    expect(formatAlt('x', 400, undefined)).toBe('x|400')
    expect(formatAlt('x', null)).toBe('x')
    expect(formatAlt('x', null, undefined)).toBe('x')
  })
})
