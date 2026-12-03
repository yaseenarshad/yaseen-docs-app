import {
  buildDocsLink,
  docsLinkItemLabel,
  docsLinkToAppUrl,
  docsLinkVaultLabel,
  parseDocsLinkParams,
  serializeDocsLinkParams,
  type DocsLinkTarget,
} from '@shared/links'
import { startAppearance } from '../settings/appearance'
import { savePendingOpen, type PendingOpenStorage } from '../store/pendingOpenPref'

/**
 * Static `/open#…` launcher (YAZ-6789).
 *
 * Reads the target ONLY from the URL fragment after `#` (never query parameters and never makes
 * network requests). Every value is rendered with `textContent` — never HTML.
 * - Desktop: triggers `yaseendocs://open?<params>` via allowlisted params and offers a fallback card
 *   with "Open in Yaseen Docs" and (for repo-backed links) "Read in browser".
 * - Mobile and iPadOS (touch Macintosh): never triggers `yaseendocs://`, hands repo-backed links off
 *   to `/` via pending open storage, and clearly explains when a link points to a local Mac-only vault.
 */

export interface OpenNavigatorLike {
  userAgent?: string
  platform?: string
  maxTouchPoints?: number
  clipboard?: { writeText(text: string): Promise<void> }
}

export interface OpenLocationLike {
  hash: string
  assign(url: string): void
  replace(url: string): void
}

export interface OpenWindowLike {
  location: Pick<OpenLocationLike, 'assign' | 'replace'>
}

export type OpenLandingResult =
  | { kind: 'invalid'; target: null; appUrl: null }
  | { kind: 'desktop'; target: DocsLinkTarget; appUrl: string }
  | { kind: 'mobile-repo'; target: DocsLinkTarget; appUrl: null }
  | { kind: 'mobile-local'; target: DocsLinkTarget; appUrl: null }

/**
 * True on iPhone, iPad, iPod, Android, and iPadOS Safari (which reports a desktop Macintosh UA
 * alongside multi-touch `maxTouchPoints > 1`).
 */
export function isMobileDevice(nav: OpenNavigatorLike): boolean {
  const ua = nav.userAgent ?? ''
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true
  if ((/Macintosh/i.test(ua) || nav.platform === 'MacIntel') && (nav.maxTouchPoints ?? 0) > 1) return true
  return false
}

/** Parses a portable Docs link strictly from the fragment after `#`. */
function parseHashTarget(hash: string): DocsLinkTarget | null {
  if (!hash.startsWith('#') || hash.length <= 1) return null
  return parseDocsLinkParams(hash.slice(1))
}

function showEl(el: HTMLElement | null): void {
  el?.removeAttribute('hidden')
}

function hideEl(el: HTMLElement | null): void {
  el?.setAttribute('hidden', '')
}

/** Mounts the `/open` launcher into `doc` using injectable browser objects for deterministic testing. */
export function mountOpenLanding(
  doc: Document,
  loc: OpenLocationLike,
  win: OpenWindowLike,
  nav: OpenNavigatorLike,
  storage?: PendingOpenStorage | null,
): OpenLandingResult {
  const byId = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T | null
  const titleEl = byId('open-title')
  const subtitleEl = byId('open-subtitle')
  const validEl = byId('open-valid')
  const errorEl = byId('open-error')
  const errorTextEl = byId('open-error-text')
  const vaultEl = byId('open-vault')
  const itemEl = byId('open-item')
  const noteEl = byId('open-note')
  const appBtn = byId<HTMLAnchorElement>('open-app')
  const webBtn = byId<HTMLButtonElement>('open-web')
  const copyBtn = byId<HTMLButtonElement>('open-copy')
  const statusEl = byId('open-status')

  const target = parseHashTarget(loc.hash)
  if (target === null) {
    doc.title = 'Invalid link — Yaseen Docs'
    if (titleEl) titleEl.textContent = 'Could not open link'
    if (subtitleEl) subtitleEl.textContent = 'This link does not name a valid Yaseen Docs item.'
    if (errorTextEl) errorTextEl.textContent = 'This link is missing or malformed. Ask the sender for a new link, or open Yaseen Docs below.'
    hideEl(validEl)
    showEl(errorEl)
    return { kind: 'invalid', target: null, appUrl: null }
  }

  const vaultLabel = docsLinkVaultLabel(target)
  const itemLabel = docsLinkItemLabel(target)
  const canonicalParams = serializeDocsLinkParams(target)
  const canonicalUrl = buildDocsLink(target)

  doc.title = `${itemLabel} — Yaseen Docs`
  if (vaultEl) vaultEl.textContent = vaultLabel
  if (itemEl) itemEl.textContent = itemLabel
  hideEl(errorEl)
  showEl(validEl)
  hideEl(noteEl)
  hideEl(appBtn)
  hideEl(webBtn)
  hideEl(copyBtn)
  if (statusEl) statusEl.textContent = ''

  const wireCopy = () => {
    if (!copyBtn) return
    copyBtn.textContent = 'Copy link'
    showEl(copyBtn)
    copyBtn.addEventListener('click', () => {
      void (async () => {
        try {
          if (!nav.clipboard) throw new Error('no clipboard')
          await nav.clipboard.writeText(canonicalUrl)
          if (statusEl) statusEl.textContent = 'Copied link.'
        } catch {
          if (statusEl) statusEl.textContent = 'Copy the address from your browser bar.'
        }
      })()
    })
  }

  const stashAndOpenWeb = (replace: boolean) => {
    savePendingOpen(canonicalParams, storage)
    try {
      if (replace) win.location.replace('/')
      else win.location.assign('/')
    } catch {
      // Fallback button remains visible if automatic navigation is blocked.
    }
  }

  if (isMobileDevice(nav)) {
    wireCopy()
    if (target.vault.kind === 'repo') {
      if (titleEl) titleEl.textContent = 'Opening in Yaseen Docs'
      if (subtitleEl) subtitleEl.textContent = 'Opening in the Yaseen Docs web reader…'
      if (webBtn) {
        webBtn.className = 'btn btn--primary btn--wide open-btn'
        webBtn.textContent = 'Open in Yaseen Docs Web Reader'
        showEl(webBtn)
        webBtn.addEventListener('click', () => stashAndOpenWeb(true))
      }
      stashAndOpenWeb(true)
      return { kind: 'mobile-repo', target, appUrl: null }
    }

    if (titleEl) titleEl.textContent = 'Mac-only vault'
    if (subtitleEl) subtitleEl.textContent = 'This link points to a local folder on a Mac.'
    if (noteEl) {
      noteEl.textContent = `"${vaultLabel}" is a local Mac-only folder not synced to GitHub. Open this link on the Mac that holds this vault.`
      showEl(noteEl)
    }
    return { kind: 'mobile-local', target, appUrl: null }
  }

  // Desktop: immediately trigger yaseendocs://open?<allowlisted-params> and show fallback controls.
  const appUrl = docsLinkToAppUrl(target)
  if (titleEl) titleEl.textContent = 'Opening in Yaseen Docs'
  if (subtitleEl) subtitleEl.textContent = 'If the desktop app did not open, choose an option below.'
  if (appBtn) {
    appBtn.href = appUrl
    appBtn.textContent = 'Open in Yaseen Docs'
    showEl(appBtn)
  }
  if (target.vault.kind === 'repo' && webBtn) {
    webBtn.className = 'btn btn--wide open-btn'
    webBtn.textContent = 'Read in browser'
    showEl(webBtn)
    webBtn.addEventListener('click', () => stashAndOpenWeb(false))
  }
  try {
    win.location.assign(appUrl)
  } catch {
    // Fallback button stays clickable when a browser blocks custom-scheme redirects.
  }
  return { kind: 'desktop', target, appUrl }
}

if (typeof document !== 'undefined' && document.getElementById('open-valid') !== null) {
  startAppearance()
  mountOpenLanding(document, window.location, window, navigator)
}
