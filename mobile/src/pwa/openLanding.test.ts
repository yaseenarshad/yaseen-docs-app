// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PENDING_OPEN_KEY, type PendingOpenStorage } from '../store/pendingOpenPref'
import { isMobileDevice, mountOpenLanding, type OpenLocationLike, type OpenNavigatorLike, type OpenWindowLike } from './openLanding'

const OPEN_HTML = readFileSync(join(import.meta.dirname, '../../open.html'), 'utf8')
const BODY = OPEN_HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, '').replace(/<script[\s\S]*?<\/script>/g, '')

function memoryStorage(): PendingOpenStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

function mountFor(hash: string, nav: OpenNavigatorLike) {
  document.body.innerHTML = BODY
  const storage = memoryStorage()
  const assign = vi.fn()
  const replace = vi.fn()
  const loc: OpenLocationLike = { hash, assign, replace }
  const win: OpenWindowLike = { location: { assign, replace } }
  const result = mountOpenLanding(document, loc, win, nav, storage)
  const shown = (id: string) => !document.getElementById(id)!.hasAttribute('hidden')
  return { result, storage, assign, replace, shown }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('open.html security & static structure', () => {
  it('sets no-referrer, noindex, zero inline scripts, and privacy notice', () => {
    expect(OPEN_HTML).toContain('<meta name="referrer" content="no-referrer" />')
    expect(OPEN_HTML).toContain('<meta name="robots" content="noindex" />')
    expect(OPEN_HTML).toContain('<script type="module" src="/src/pwa/openLanding.ts"></script>')
    expect(/<script(?![^>]*\bsrc=)[^>]*>/.test(OPEN_HTML)).toBe(false)
    expect(OPEN_HTML).toContain('Nothing after # leaves your browser.')
  })
})

describe('isMobileDevice', () => {
  it('detects iPhone, iPad, Android, and touch iPadOS Safari (Macintosh + maxTouchPoints > 1)', () => {
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 })).toBe(true)
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', maxTouchPoints: 5 })).toBe(true)
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', maxTouchPoints: 5 })).toBe(true)
    expect(
      isMobileDevice({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe(true)
  })

  it('treats macOS, Windows, and Linux desktops as desktop', () => {
    expect(
      isMobileDevice({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      }),
    ).toBe(false)
    expect(
      isMobileDevice({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        platform: 'Win32',
        maxTouchPoints: 10,
      }),
    ).toBe(false)
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0 })).toBe(false)
  })
})

describe('mountOpenLanding — Desktop', () => {
  const desktopNav: OpenNavigatorLike = {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    platform: 'MacIntel',
    maxTouchPoints: 0,
  }

  it('fires yaseendocs://open?<allowlisted-params>, renders card, and wires Read in browser for repo links', () => {
    const { result, storage, assign, replace, shown } = mountFor('#r=demandkit/ops&id=YAZ-12&evil=javascript:alert(1)&line=42', desktopNav)
    expect(result.kind).toBe('desktop')
    expect(result.appUrl).toBe('yaseendocs://open?r=demandkit/ops&id=YAZ-12&line=42')
    expect(assign).toHaveBeenCalledTimes(1)
    expect(assign).toHaveBeenCalledWith('yaseendocs://open?r=demandkit/ops&id=YAZ-12&line=42')
    expect(replace).not.toHaveBeenCalled()
    expect(shown('open-valid')).toBe(true)
    expect(shown('open-error')).toBe(false)
    expect(shown('open-app')).toBe(true)
    expect(shown('open-web')).toBe(true)
    expect(document.getElementById('open-vault')!.textContent).toBe('ops')
    expect(document.getElementById('open-item')!.textContent).toBe('YAZ-12')
    expect((document.getElementById('open-app') as HTMLAnchorElement).getAttribute('href')).toBe('yaseendocs://open?r=demandkit/ops&id=YAZ-12&line=42')

    // Clicking "Read in browser" stashes validated params and navigates to `/`
    document.getElementById('open-web')!.click()
    expect(storage.data.get(PENDING_OPEN_KEY)).toBe('r=demandkit/ops&id=YAZ-12&line=42')
    expect(assign).toHaveBeenLastCalledWith('/')
  })

  it('hides Read in browser for local-only Mac vault links (v=...)', () => {
    const { result, assign, shown } = mountFor('#v=Personal%20Notes&p=ideas/plan.md', desktopNav)
    expect(result.kind).toBe('desktop')
    expect(assign).toHaveBeenCalledWith('yaseendocs://open?v=Personal%20Notes&p=ideas/plan.md')
    expect(shown('open-app')).toBe(true)
    expect(shown('open-web')).toBe(false)
    expect(document.getElementById('open-vault')!.textContent).toBe('Personal Notes')
    expect(document.getElementById('open-item')!.textContent).toBe('plan')
  })
})

describe('mountOpenLanding — Mobile & iPadOS', () => {
  const iosNav: OpenNavigatorLike = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    maxTouchPoints: 5,
    clipboard: { writeText: vi.fn(async () => {}) },
  }
  const ipadOsNav: OpenNavigatorLike = {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    clipboard: { writeText: vi.fn(async () => {}) },
  }

  it('never fires yaseendocs:// on iPhone; saves pending target and replaces to / for repo links', () => {
    const { result, storage, assign, replace, shown } = mountFor('#r=demandkit/ops&id=YAZ-12', iosNav)
    expect(result.kind).toBe('mobile-repo')
    expect(result.appUrl).toBeNull()
    expect(assign).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/')
    expect(storage.data.get(PENDING_OPEN_KEY)).toBe('r=demandkit/ops&id=YAZ-12')
    expect(shown('open-app')).toBe(false)
    expect(shown('open-web')).toBe(true)
    expect(shown('open-copy')).toBe(true)
    expect(document.getElementById('open-web')!.textContent).toBe('Open in Yaseen Docs Web Reader')
  })

  it('treats touch iPadOS Safari as mobile and never fires yaseendocs://', () => {
    const { result, storage, assign, replace, shown } = mountFor('#r=demandkit/ops&p=notes/hello.md', ipadOsNav)
    expect(result.kind).toBe('mobile-repo')
    expect(assign).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/')
    expect(storage.data.get(PENDING_OPEN_KEY)).toBe('r=demandkit/ops&p=notes/hello.md')
    expect(shown('open-app')).toBe(false)
  })

  it('explains Mac-only local vaults clearly on mobile without firing yaseendocs:// or navigating to /', async () => {
    const writeText = vi.fn(async () => {})
    const { result, storage, assign, replace, shown } = mountFor('#v=PrivateVault&p=secret.md', { ...iosNav, clipboard: { writeText } })
    expect(result.kind).toBe('mobile-local')
    expect(assign).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(storage.data.size).toBe(0)
    expect(shown('open-app')).toBe(false)
    expect(shown('open-web')).toBe(false)
    expect(shown('open-note')).toBe(true)
    expect(shown('open-copy')).toBe(true)
    expect(document.getElementById('open-note')!.textContent).toContain('local Mac-only folder not synced to GitHub')

    document.getElementById('open-copy')!.click()
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledWith('https://docs.yaseenarshad.com/open#v=PrivateVault&p=secret.md')
    expect(document.getElementById('open-status')!.textContent).toBe('Copied link.')
  })
})

describe('mountOpenLanding — Malformed, missing, and hostile fragments', () => {
  const desktopNav: OpenNavigatorLike = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }

  it('shows error card for empty or invalid fragments and never fires yaseendocs:// or injects HTML', () => {
    for (const bad of ['', '#', '#id=YAZ-12', '#r=bad_repo_no_slash&id=YAZ-12', '#r=a/b&p=../etc/passwd', '#v=a/b', '#r=a/b&line=0']) {
      const { result, assign, replace, shown } = mountFor(bad, desktopNav)
      expect(result.kind, bad).toBe('invalid')
      expect(assign).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalled()
      expect(shown('open-error')).toBe(true)
      expect(shown('open-valid')).toBe(false)
    }
  })

  it('renders markup in vault names as literal textContent, never HTML', () => {
    const { result } = mountFor('#v=<img src=x onerror=alert(1)>&p=notes/test.md', desktopNav)
    expect(result.kind).toBe('desktop')
    expect(document.querySelector('img[src=x]')).toBeNull()
    expect(document.getElementById('open-vault')!.textContent).toBe('<img src=x onerror=alert(1)>')
  })
})
