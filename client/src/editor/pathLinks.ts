/**
 * A path as a link, and a Markdown link's target as a path (YAZ-3609), with no editor (YAZ-5153, 2A1 of YAZ-5055): the
 * pure half of `pathPaste.ts`. The paste plugin writes with these and gives out the same names; the card screens read
 * a link's target here (`hrefTarget`), so they load without the editor.
 *
 * Portable Docs links (YAZ-6786 D3/D6):
 * - Pasting a `https://docs.yaseenarshad.com/open#...` link targeting THIS vault collapses to `[[ID]]` / `[[Page]]`.
 * - Pasting a Docs link targeting ANOTHER vault (open or closed) writes `[Title](url)`, reading an optional single-anchor
 *   `text/html` title hint synchronously with zero IPC.
 * - Pasting a local path in ANOTHER vault of this window writes a portable Docs link (never generating new `../../other-vault/`).
 * - Existing legacy `../../other-vault/` relative links still resolve in `hrefTarget` / `vaultHref` for backwards compatibility.
 */
import { fileKind } from '@shared/fileKind'
import {
  buildDocsLink,
  docsLinkItemLabel,
  docsLinkVaultLabel,
  isSafeRelPath,
  parseDocsLink,
  parseFileLink,
  type DocsItemRef,
  type DocsLinkTarget,
  type DocsVaultRef,
} from '@shared/links'
import { canonicalPageId, isPageId } from '@shared/pageId'
import { rootOfPath } from '@shared/types'
import { fileLabel } from '../lib/pathTitles'
import type { LinkCandidate } from '../links/completion'
import type { WikilinkCandidateSource } from './wikilink/wikilinkPicker'

export interface PathPasteOptions {
  /** Vault root (absolute). A path in another vault of the window becomes a portable Docs link (YAZ-6786 D3); one outside every vault stays text. */
  root: string
  /** ABSOLUTE path of this page: the `from` of a same-vault relative Markdown link (e.g. `.zip`). */
  pagePath: string
  /** This vault's `[[` picker rows: the spelling of every link the app writes. */
  candidates: WikilinkCandidateSource
  /** The `[[` picker rows of the window's vault that holds `path`, or null outside them (D14): links across the workspace. */
  candidatesOf?: (path: string) => WikilinkCandidateSource | null
  /** Open vault roots of this window (YAZ-6786): used to resolve Docs links across open vaults and build portable cross-vault links. */
  roots?: readonly string[]
  /** Optional GitHub `owner/repo` slug of THIS vault (YAZ-6786), used to disambiguate Docs links. */
  repo?: string | null
  /** Optional custom builder for cross-vault Docs URLs (returns a Docs URL, or null to fall back to default `buildDocsLink`). */
  buildCrossVaultLink?: (path: string, row?: LinkCandidate) => string | null
  /** The passive in-window notice: why a pasted path stayed text (D6). */
  onNotice?: (message: string) => void
}

/** One pasted line as an absolute path: quotes, `\ ` escapes and `yaseendocs://` undone; a folder's `.folder.md` is its folder. */
export function pastedPath(line: string): string | null {
  let text = line.trim().replace(/^(['"])(.*)\1$/, '$2')
  if (/^yaseen(docs|draw):\/\//.test(text)) text = parseFileLink(text)?.path ?? ''
  if (text.startsWith('/')) text = text.replace(/\\ /g, ' ')
  text = text.replace(/[\\/]\.folder\.md$/, '').replace(/[\\/]+$/, '')
  // A Mac path, or a Windows one (`C:\Users\…`): the app keeps each in its own form.
  return text.startsWith('/') || /^[A-Za-z]:[\\/]/.test(text) ? text : null
}

/** One key for a path in either form: `\` and `/` are one separator, case does not count, and accents compare in one Unicode form (YAZ-3635). */
export const keyOf = (path: string): string => path.normalize('NFC').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
export const nameOf = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
export const inVault = (path: string, options: PathPasteOptions): boolean => keyOf(path).startsWith(`${keyOf(options.root)}/`)

const escapeMarkdownLabel = (label: string): string => label.replace(/[[\]]/g, '\\$&')

const byPath = new WeakMap<readonly LinkCandidate[], Map<string, LinkCandidate>>()

/** The picker's row for `path`: one map per candidate list, built at the first paste or click after an index change. */
function rowOf(path: string, rows: readonly LinkCandidate[]): LinkCandidate | undefined {
  let map = byPath.get(rows)
  if (map === undefined) {
    map = new Map()
    for (const row of rows) if (row.path !== undefined && !map.has(keyOf(row.path))) map.set(keyOf(row.path), row)
    byPath.set(rows, map)
  }
  return map.get(keyOf(path))
}

/**
 * Extracts a title hint from clipboard `text/html` ONLY when `html` contains a single `<a>`
 * element whose `href` matches `expectedHref` (with no meaningful sibling text outside it).
 * Synchronous, zero IPC — gives closed-vault Docs link pastes their human title immediately.
 */
export function extractHtmlTitleHint(html: string | undefined, expectedHref: string): string | null {
  if (html === undefined || html.trim() === '') return null
  const wanted = expectedHref.trim()
  if (wanted === '') return null
  if (typeof document !== 'undefined') {
    const tpl = document.createElement('template')
    tpl.innerHTML = html
    const anchors = tpl.content.querySelectorAll('a[href]')
    if (anchors.length !== 1) return null
    const anchor = anchors[0]!
    const href = anchor.getAttribute('href')?.trim() ?? ''
    if (href !== wanted) return null
    const wholeText = (tpl.content.textContent ?? '').trim()
    const anchorText = (anchor.textContent ?? '').trim()
    if (anchorText === '' || wholeText !== anchorText) return null
    return anchorText
  }
  return null
}

function vaultMatchesRoot(vault: DocsVaultRef, root: string, repo?: string | null): boolean {
  const folder = nameOf(root).toLowerCase()
  if (vault.kind === 'vault') return vault.vault.toLowerCase() === folder
  if (repo != null && repo !== '') return vault.repo.toLowerCase() === repo.toLowerCase()
  return docsLinkVaultLabel({ vault, item: { kind: 'vault-root' } }).toLowerCase() === folder
}

/** Resolves a parsed Docs link against one vault's candidate list, guarding against cross-vault collisions. */
export function resolveDocsLinkInVault(
  target: DocsLinkTarget,
  root: string,
  candidates: readonly LinkCandidate[],
  repo?: string | null,
): LinkCandidate | null {
  if (target.item.kind === 'vault-root') return null
  if (target.item.kind === 'id') {
    if (target.vault.kind === 'vault' && !vaultMatchesRoot(target.vault, root, repo)) return null
    if (target.vault.kind === 'repo' && repo != null && repo !== '' && !vaultMatchesRoot(target.vault, root, repo)) return null
    const wanted = target.item.id.toLowerCase()
    return candidates.find((row) => row.insert.toLowerCase() === wanted) ?? null
  }
  if (!vaultMatchesRoot(target.vault, root, repo)) return null
  const cleanRoot = root.replace(/[\\/]+$/, '')
  return rowOf(`${cleanRoot}/${target.item.relPath}`, candidates) ?? null
}

/** Builds a portable Docs URL for a path belonging to another vault of this window (never `../../other-vault/`). */
export function crossVaultDocsUrl(path: string, row: LinkCandidate | undefined, options: PathPasteOptions): string {
  const custom = options.buildCrossVaultLink?.(path, row)
  if (custom != null) return custom
  const matchedRoot = options.roots !== undefined ? rootOfPath(options.roots, path) : null
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const inferredRoot = matchedRoot !== null ? matchedRoot.replace(/\\/g, '/').replace(/\/+$/, '') : normalized.slice(0, Math.max(0, normalized.lastIndexOf('/')))
  const vaultName = nameOf(inferredRoot) || 'vault'

  let item: DocsItemRef
  if (row !== undefined && isPageId(row.insert)) {
    item = { kind: 'id', id: canonicalPageId(row.insert) }
  } else {
    const prefix = `${inferredRoot}/`
    const rel = keyOf(normalized).startsWith(`${keyOf(inferredRoot)}/`) ? normalized.slice(prefix.length) : nameOf(normalized)
    item = isSafeRelPath(rel) ? { kind: 'path', relPath: rel } : { kind: 'vault-root' }
  }
  return buildDocsLink({ vault: { kind: 'vault', vault: vaultName }, item })
}

/**
 * Formats a pasted `https://docs.yaseenarshad.com/open#...` URL for the editor:
 * - Same-vault page/card/folder (no drawing/line anchor): `[[ID]]` / `[[Page]]`.
 * - Any other vault (open or closed) or deep anchor: `[Title](url)`.
 * Returns null if `line` is not a Docs URL.
 */
export function docsLinkFor(line: string, options: PathPasteOptions, html?: string): string | null {
  const trimmed = line.trim()
  const target = parseDocsLink(trimmed)
  if (target === null) return null

  const hasDeepAnchor = target.item.drawingIndex !== undefined || target.item.line !== undefined
  if (!hasDeepAnchor) {
    const own = resolveDocsLinkInVault(target, options.root, options.candidates.candidates, options.repo)
    if (own !== null) return `[[${own.insert}]]`
  }

  let title = extractHtmlTitleHint(html, trimmed)
  if (title === null && options.roots !== undefined && options.candidatesOf !== undefined) {
    for (const r of options.roots) {
      if (keyOf(r) === keyOf(options.root)) continue
      const cand = options.candidatesOf(`${r.replace(/[\\/]+$/, '')}/_`)
      if (cand == null) continue
      const other = resolveDocsLinkInVault(target, r, cand.candidates)
      if (other !== null) {
        title = fileLabel(other.name)
        break
      }
    }
  }
  if (title === null || title === '') title = docsLinkItemLabel(target)
  return `[${escapeMarkdownLabel(title)}](${trimmed})`
}

/** The Markdown of the link to `path`, or null when it is no link of this vault (then the paste stays text). */
export function linkFor(path: string, options: PathPasteOptions): string | null {
  if (!inVault(path, options)) {
    // Another vault of this window (YAZ-6786 D3): portable Docs link instead of fragile `../../other-vault/`.
    const other = options.candidatesOf?.(path)
    const row = other == null ? undefined : rowOf(path, other.candidates)
    if (row === undefined) return null
    const url = crossVaultDocsUrl(path, row, options)
    return `[${escapeMarkdownLabel(fileLabel(row.name))}](${url})`
  }
  const insert = rowOf(path, options.candidates.candidates)?.insert
  if (insert !== undefined) return `[[${insert}]]`
  // A file no tab can show (D5): a same-vault relative Markdown link. A click opens its default app (YAZ-1311).
  const name = nameOf(path)
  if (!name.includes('.') || fileKind(name) !== null) return null
  return markdownLink(name, options.pagePath, path)
}

/** `[label](relative href)`: the label's brackets escaped. */
const markdownLink = (label: string, from: string, to: string): string => `[${escapeMarkdownLabel(label)}](${relativeHref(from, to)})`

/** A Markdown link's target as a page, folder or file of a vault of the window (D8, D14, YAZ-6786), or null: the web, another folder, a missing file. */
export function hrefTarget(href: string, options: PathPasteOptions): string | null {
  const docs = parseDocsLink(href)
  if (docs !== null) {
    if (docs.item.drawingIndex !== undefined || docs.item.line !== undefined) return null
    const own = resolveDocsLinkInVault(docs, options.root, options.candidates.candidates, options.repo)
    if (own?.path !== undefined) return own.path
    if (options.roots !== undefined && options.candidatesOf !== undefined) {
      for (const r of options.roots) {
        if (keyOf(r) === keyOf(options.root)) continue
        const cand = options.candidatesOf(`${r.replace(/[\\/]+$/, '')}/_`)
        if (cand == null) continue
        const found = resolveDocsLinkInVault(docs, r, cand.candidates)
        if (found?.path !== undefined) return found.path
      }
    }
    return null
  }
  const target = hrefPath(href, options.pagePath)
  return target === null ? null : rowOf(target, (options.candidatesOf?.(target) ?? options.candidates).candidates)?.path ?? null
}

/** A Markdown link's target as an absolute path in a vault of this window, found or not (D19); null for the web or anywhere else. */
export function vaultHref(href: string, options: PathPasteOptions): string | null {
  const target = hrefPath(href, options.pagePath)
  return target !== null && (inVault(target, options) || options.candidatesOf?.(target) != null) ? target : null
}

/** A local `href` as an absolute path: decoded, `#` and `?` dropped, resolved from `pagePath`'s folder; null for the web. */
export function hrefPath(href: string, pagePath: string): string | null {
  if (/^[a-z][a-z\d+.-]+:/i.test(href) && !/^file:/i.test(href)) return null
  let path: string
  try {
    path = decodeURIComponent(href.replace(/^file:\/\/(localhost)?(\/(?=[A-Za-z]:))?/i, '').replace(/[?#].*$/, ''))
  } catch {
    return null
  }
  const absolute = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) ? path : `${pagePath.replace(/[\\/][^\\/]*$/, '')}/${path}`
  // A folder's page names its folder, as a pasted path does.
  return collapse(absolute).replace(/\/\.folder\.md$/, '')
}

/** `.` and `..` folded away: `/v/a/../b.md` is `/v/b.md`. */
function collapse(path: string): string {
  const parts: string[] = []
  for (const part of path.split(/[\\/]/)) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

/** `to` from the folder of `from`, each name URL-encoded: `../finance/budget%20v2.zip`. */
export function relativeHref(from: string, to: string): string {
  const source = from.split(/[\\/]/).slice(0, -1)
  const target = to.split(/[\\/]/)
  let same = 0
  // The shared folders are found as the rest of the paths are: case does not count (YAZ-3634).
  while (same < source.length && same < target.length - 1 && keyOf(source[same]!) === keyOf(target[same]!)) same += 1
  // Parentheses too: an unmatched one would end the Markdown link early.
  const encode = (name: string) => encodeURIComponent(name).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return [...source.slice(same).map(() => '..'), ...target.slice(same).map(encode)].join('/')
}
