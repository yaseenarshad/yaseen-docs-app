/**
 * The `yaseendocs://` deep-link format (E1, GRO-2171; locked decision D7): path-only,
 * absolute, percent-encoded — `yaseendocs:///Users/me/vault/My%20page.md` — no vault id.
 * An optional `?root=` (also a percent-encoded absolute path) overrides which folder the
 * link opens under. Shared so main's parser and the client's generator agree byte-for-byte
 * on one encoding.
 *
 * Yaseen Draw's `yaseendraw://` links (YAZ-3028 D7) have the same format, so this one parser
 * reads them too and they open the file in Docs. Docs never WRITES one: `fileLink` stays
 * `yaseendocs://`. Draw's Windows drive form (`/C:/…`) is not read back to a drive path: Docs
 * reads paths the way it always has (D12), so such a link names no file here.
 */

const SCHEME = 'yaseendocs://'

/** Every scheme the app claims, its own first (the packaged `protocols` and `claimDeepLinkScheme`). */
export const LINK_SCHEMES = ['yaseendocs', 'yaseendraw'] as const

/** A URL in one of the app's own schemes: what a second launch's argv may carry (Windows/Linux). */
export const isAppLink = (url: string): boolean => LINK_SCHEMES.some((s) => url.startsWith(`${s}://`))

/**
 * `encodeURI` keeps `/` readable and encodes spaces/unicode, but leaves `#` and `?` alone —
 * either would truncate the path on parse, so they get encoded on top.
 */
const encodePath = (path: string): string => encodeURI(path).replace(/#/g, '%23').replace(/\?/g, '%3F')

/** Optional target view opened when a vault deep link (`?open=inbox` or `?open=today`) activates (YAZ-5967, YAZ-6373). */
export type LinkOpenTarget = 'inbox' | 'today'

const isOpenTarget = (value: string): value is LinkOpenTarget => value === 'inbox' || value === 'today'

/** The `yaseendocs://` link that opens `path` (absolute), with optional `?open=inbox|today`. */
export function fileLink(path: string, opts?: { open?: LinkOpenTarget }): string {
  const base = SCHEME + encodePath(path)
  if (opts?.open !== undefined && isOpenTarget(opts.open)) return `${base}?open=${opts.open}`
  return base
}

/** The `yaseendocs://workspace/<id>` link that opens a saved workspace (`VaultSet`). */
export function workspaceLink(id: string): string {
  return `${SCHEME}workspace/${encodeURIComponent(id)}`
}

/** `decodeURIComponent` that answers null for malformed percent-encoding instead of throwing. */
function decode(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

const WORKSPACE_LINK_RE = /^yaseendocs:\/\/workspace\/([^/?#]+)$/i

/** Parses a `yaseendocs://workspace/<id>` deep link back to its decoded workspace id, or null. */
export function parseWorkspaceLink(url: string): string | null {
  const m = WORKSPACE_LINK_RE.exec(url)
  if (m === null) return null
  const id = decode(m[1])
  return id === null || id.length === 0 ? null : id
}

/**
 * Parses a `yaseendocs://` or `yaseendraw://` link back to its absolute path (+ optional
 * `?root=` override and optional `?open=inbox|today` target view). Null for any other scheme,
 * a relative/empty path, or malformed percent-encoding. Manual string parsing on purpose:
 * `new URL()` host-parses the double-slash form (`yaseendocs://Users/...`) unpredictably for
 * non-special schemes — here it simply decodes to a relative path and is rejected.
 */
export function parseFileLink(url: string): { path: string; root: string | null; open?: LinkOpenTarget } | null {
  const scheme = LINK_SCHEMES.find((s) => url.startsWith(`${s}://`))
  if (scheme === undefined) return null
  let rest = url.slice(scheme.length + 3)
  let root: string | null = null
  let open: LinkOpenTarget | undefined
  const q = rest.indexOf('?')
  if (q !== -1) {
    for (const pair of rest.slice(q + 1).split('&')) {
      const eq = pair.indexOf('=')
      if (eq === -1) continue
      const key = pair.slice(0, eq)
      const rawValue = pair.slice(eq + 1)
      if (key === 'root') {
        const decoded = decode(rawValue)
        if (decoded === null) return null
        // A non-absolute override could never contain the (absolute) path: no override at all.
        if (decoded.startsWith('/')) root = decoded
      } else if (key === 'open') {
        const decoded = decode(rawValue)
        if (decoded === null) return null
        if (isOpenTarget(decoded)) open = decoded
      }
    }
    rest = rest.slice(0, q)
  }
  const path = decode(rest)
  if (path === null || !path.startsWith('/')) return null
  return open === undefined ? { path, root } : { path, root, open }
}

// ---------- Portable Docs links (YAZ-6786) ----------

/** Canonical HTTPS origin and path for shareable stateless Docs links. */
export const DOCS_LINK_ORIGIN = 'https://docs.yaseenarshad.com'
export const DOCS_LINK_PATH = '/open'
export const DOCS_LINK_PREFIX = `${DOCS_LINK_ORIGIN}${DOCS_LINK_PATH}#`

const DOCS_LINK_HOSTS = new Set(['docs.yaseenarshad.com', 'preview.docs.yaseenarshad.com'])
const REPO_SLUG_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/
const MAX_PARAM_LEN = 2048

/** Portable vault reference inside a Docs link (never a local machine path). */
export type DocsVaultRef =
  | { kind: 'repo'; repo: string }
  | { kind: 'vault'; vault: string }

/** Portable item reference inside a Docs link: permanent ID first, else vault-relative path, else the vault itself. */
export type DocsItemRef =
  | { kind: 'id'; id: string; drawingIndex?: number; line?: number }
  | { kind: 'path'; relPath: string; drawingIndex?: number; line?: number }
  | { kind: 'vault-root'; drawingIndex?: undefined; line?: undefined }

/** Parsed portable Docs link target. */
export interface DocsLinkTarget {
  vault: DocsVaultRef
  item: DocsItemRef
}

/**
 * Structured open payload carried across `routeToFile`, `PendingShimOpen`, and `link:open-file`
 * so deep links land cleanly on pages, folder pages, inline cards, inline drawings, and lines.
 */
export interface OpenFileLanding {
  path: string
  /** True when `path` is a folder page inside a parent vault (must NOT open the subfolder as a solo vault). */
  isFolderPage?: boolean
  cardId?: string
  drawingIndex?: number
  line?: number
}

/** Actionable recovery prompt pushed by main when a Docs link's item or vault is missing locally. */
export type DocsLinkRecoveryRequest =
  | {
      kind: 'missing-item'
      url: string
      target: DocsLinkTarget
      vaultRoot: string
      vaultName: string
      repo: string | null
      itemLabel: string
      autoSync: { installed: boolean; vaultSynced: boolean; supportsDeepLink: boolean }
    }
  | {
      kind: 'missing-vault'
      url: string
      target: DocsLinkTarget
      vaultLabel: string
      repo: string | null
      itemLabel: string
    }

/** Request for main-owned `CONTRACT.link.copy`. */
export interface CopyDocsLinkRequest {
  path: string
  root?: string | null
  title?: string
  cardId?: string
  drawingIndex?: number
  line?: number
  /** When true, builds and returns `{ url, title }` without writing the OS clipboard. */
  buildOnly?: boolean
}

/** Result of `CONTRACT.link.copy`. */
export interface CopyDocsLinkResult {
  url: string
  title: string
}

/**
 * Encodes a single Docs-link parameter value safely for both URLs and Markdown `[label](url)` links:
 * encodes `(` and `)` as `%28`/`%29` (matching `pathLinks.ts`), and optionally keeps `/` readable.
 */
function encodeParam(value: string, keepSlash = false): string {
  let encoded = encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  if (keepSlash) encoded = encoded.replace(/%2F/gi, '/')
  return encoded
}

/** Validates a safe vault-relative POSIX path (`relPath` has no leading slash, no `.`/`..`, no NUL). */
export function isSafeRelPath(relPath: string): boolean {
  if (relPath.length === 0 || relPath.length > MAX_PARAM_LEN) return false
  if (relPath.startsWith('/') || relPath.includes('\\') || relPath.includes('\0') || /^[A-Za-z]:/.test(relPath)) return false
  const parts = relPath.split('/')
  return parts.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
}

/** Validates a GitHub `owner/repo` slug (`repo` has no `..` or empty segments). */
export function isValidRepoSlug(repo: string): boolean {
  if (repo.length === 0 || repo.length > 200 || !REPO_SLUG_RE.test(repo)) return false
  const [owner, name] = repo.split('/')
  return owner !== '.' && owner !== '..' && name !== '.' && name !== '..'
}

/** Validates a non-git vault folder basename fallback. */
export function isValidVaultName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\') && !name.includes('\0')
}

/** Validates a canonical or legacy item ID. */
export function isValidItemId(id: string): boolean {
  return id.length > 0 && id.length <= 128 && !/[\s\0/?#\\]/.test(id)
}

/** Serializes a `DocsLinkTarget` into the canonical fragment/query parameter string. */
export function serializeDocsLinkParams(target: DocsLinkTarget): string {
  const parts: string[] = []
  if (target.vault.kind === 'repo') parts.push(`r=${encodeParam(target.vault.repo, true)}`)
  else parts.push(`v=${encodeParam(target.vault.vault)}`)

  if (target.item.kind === 'id') parts.push(`id=${encodeParam(target.item.id)}`)
  else if (target.item.kind === 'path') parts.push(`p=${encodeParam(target.item.relPath, true)}`)

  if (target.item.drawingIndex !== undefined && Number.isInteger(target.item.drawingIndex) && target.item.drawingIndex >= 0) {
    parts.push(`drawing=${target.item.drawingIndex}`)
  }
  if (target.item.line !== undefined && Number.isInteger(target.item.line) && target.item.line >= 1) {
    parts.push(`line=${target.item.line}`)
  }
  return parts.join('&')
}

/** Parses `r`/`v`, `id`/`p`, optional `drawing` and `line` from a fragment or query string. */
export function parseDocsLinkParams(raw: string): DocsLinkTarget | null {
  const cleaned = raw.trim().replace(/^[#?]+/, '')
  if (cleaned.length === 0 || cleaned.length > MAX_PARAM_LEN * 2) return null

  let repo: string | null = null
  let vault: string | null = null
  let id: string | null = null
  let relPath: string | null = null
  let drawingIndex: number | undefined
  let line: number | undefined

  for (const pair of cleaned.split('&')) {
    if (pair.length === 0) continue
    const eq = pair.indexOf('=')
    if (eq === -1) continue
    const key = pair.slice(0, eq)
    const rawValue = pair.slice(eq + 1)
    if (key !== 'r' && key !== 'v' && key !== 'id' && key !== 'p' && key !== 'drawing' && key !== 'line') continue
    const decoded = decode(rawValue)
    if (decoded === null) return null

    if (key === 'r') {
      if (!isValidRepoSlug(decoded)) return null
      repo = decoded
    } else if (key === 'v') {
      if (!isValidVaultName(decoded)) return null
      vault = decoded
    } else if (key === 'id') {
      if (!isValidItemId(decoded)) return null
      id = decoded
    } else if (key === 'p') {
      const normalized = decoded.replace(/^\/+/, '').replace(/\/+$/, '')
      if (!isSafeRelPath(normalized)) return null
      relPath = normalized
    } else if (key === 'drawing') {
      if (!/^\d{1,4}$/.test(decoded)) return null
      drawingIndex = Number(decoded)
    } else if (key === 'line') {
      if (!/^[1-9]\d{0,6}$/.test(decoded)) return null
      line = Number(decoded)
    }
  }

  const vaultRef: DocsVaultRef | null = repo !== null ? { kind: 'repo', repo } : vault !== null ? { kind: 'vault', vault } : null
  if (vaultRef === null) return null

  const extras = {
    ...(drawingIndex !== undefined ? { drawingIndex } : {}),
    ...(line !== undefined ? { line } : {}),
  }
  const itemRef: DocsItemRef =
    id !== null
      ? { kind: 'id', id, ...extras }
      : relPath !== null
        ? { kind: 'path', relPath, ...extras }
        : { kind: 'vault-root' }

  return { vault: vaultRef, item: itemRef }
}

/** Builds a portable shareable HTTPS Docs link (`https://docs.yaseenarshad.com/open#...`). */
export function buildDocsLink(target: DocsLinkTarget): string {
  return `${DOCS_LINK_PREFIX}${serializeDocsLinkParams(target)}`
}

/** Parses an `https://docs.yaseenarshad.com/open#...` URL (also accepts `/open/#...` and `/open.html#...`). */
export function parseDocsLink(rawUrl: string): DocsLinkTarget | null {
  const trimmed = rawUrl.trim()
  if (!/^https:\/\//i.test(trimmed)) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || !DOCS_LINK_HOSTS.has(parsed.hostname.toLowerCase())) return null
  if (!/^\/open(\/|(\.html))?$/i.test(parsed.pathname)) return null
  if (parsed.hash.length <= 1) return null
  return parseDocsLinkParams(parsed.hash.slice(1))
}

/** Builds the desktop custom-scheme handoff URL (`yaseendocs://open?...`) from a validated target. */
export function docsLinkToAppUrl(target: DocsLinkTarget): string {
  return `${SCHEME}open?${serializeDocsLinkParams(target)}`
}

const OPEN_LINK_RE = /^yaseendocs:\/\/open\?(.+)$/i

/** Parses a `yaseendocs://open?...` desktop deep link into a validated `DocsLinkTarget`, or null. */
export function parseOpenLink(rawUrl: string): DocsLinkTarget | null {
  const m = OPEN_LINK_RE.exec(rawUrl.trim())
  if (m === null) return null
  return parseDocsLinkParams(m[1])
}

/** Short human-readable vault badge label for pills and notices (`ops` from `demandkit/ops`, or folder name). */
export function docsLinkVaultLabel(target: DocsLinkTarget): string {
  if (target.vault.kind === 'repo') {
    const slash = target.vault.repo.indexOf('/')
    return slash === -1 ? target.vault.repo : target.vault.repo.slice(slash + 1)
  }
  return target.vault.vault
}

/** Short human-readable item label (`YAZ-12`, filename without `.md`, or vault label for vault-root links). */
export function docsLinkItemLabel(target: DocsLinkTarget): string {
  if (target.item.kind === 'vault-root') return docsLinkVaultLabel(target)
  if (target.item.kind === 'id') return target.item.id
  const base = target.item.relPath.split('/').at(-1) ?? target.item.relPath
  return base.replace(/\.(md|markdown|excalidraw|drawio\.svg|drawio)$/i, '') || base
}
