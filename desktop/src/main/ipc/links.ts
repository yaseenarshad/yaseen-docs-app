import { stat } from 'node:fs/promises'
import path from 'node:path'
import { CONTRACT } from '@shared/ipc'
import {
  buildDocsLink,
  docsLinkItemLabel,
  docsLinkToAppUrl,
  isAppLink,
  isSafeRelPath,
  parseDocsLink,
  parseOpenLink,
  type CopyDocsLinkRequest,
  type CopyDocsLinkResult,
  type DocsItemRef,
  type DocsLinkTarget,
  type DocsVaultRef,
  type OpenFileLanding,
} from '@shared/links'
import { isFolderSettingsPath, rootOfPath, stripSlash, type IndexResponse } from '@shared/types'
import { BridgeFailure, requireAbsPath } from '../fs/fsUtils'
import { resolveItemInVault, type DocsLinkResolution } from '../links/resolveDocsLink'
import type { VaultRepoCache } from '../links/vaultRepoMap'
import type { Store } from '../store'
import { handle } from './envelope'

/**
 * Main-owned IPC handlers for portable Docs links (YAZ-6786):
 * - `link:copy`: builds a portable `https://docs.yaseenarshad.com/open#...` URL and writes both
 *   `text/plain` and `text/html` (`<a href="...">Title</a>`) atomically via Electron's clipboard
 *   (avoiding Chromium transient user-activation expiry after async IPC).
 * - `link:open-docs-url`: routes a Docs URL or `yaseendocs://` link directly in-app.
 * - `link:open-path-in-vault`: routes a local path to its Vault App Shim / window (replaces legacy `askToAdd`).
 * - `link:sync-and-retry`: Case A recovery — runs built-in GitHub sync pull and re-resolves the target.
 * - `link:pick-folder-and-retry`: Case B recovery — picks a local folder, registers it, and resolves the target.
 */

export interface LinksIpcDeps {
  store: Store
  repoCache: VaultRepoCache
  getIndex: (root: string) => Promise<IndexResponse>
  writeClipboard: (data: { text: string; html: string }) => void | Promise<void>
  handleLink: (url: string) => void
  routeResolved: (vaultRoot: string, landing: OpenFileLanding) => void
  syncNow: (root: string) => Promise<{ state: string; detail?: string }>
  pickFolder: () => Promise<string | null>
  /** Optional stat override for tests. */
  isDir?: (p: string) => Promise<boolean>
}

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** Human-readable display label when the caller does not pass an explicit `title`. */
function fallbackTitle(targetPath: string, isDir: boolean): string {
  const base = path.basename(stripSlash(targetPath))
  if (isDir) return base
  return base.replace(/\.(md|markdown|excalidraw|drawio\.svg|drawio)$/i, '') || base
}

function parseCopyRequest(raw: unknown): CopyDocsLinkRequest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BridgeFailure('BAD_REQUEST', 'invalid copy-link request')
  }
  const r = raw as Record<string, unknown>
  const targetPath = requireAbsPath(r.path, 'path')
  let root: string | null | undefined
  if (r.root !== undefined && r.root !== null) root = requireAbsPath(r.root, 'root')
  else root = r.root as null | undefined

  const title = typeof r.title === 'string' && r.title.trim() !== '' ? r.title.trim() : undefined
  const cardId = typeof r.cardId === 'string' && r.cardId.trim() !== '' ? r.cardId.trim() : undefined
  const drawingIndex =
    typeof r.drawingIndex === 'number' && Number.isInteger(r.drawingIndex) && r.drawingIndex >= 0
      ? r.drawingIndex
      : undefined
  const line =
    typeof r.line === 'number' && Number.isInteger(r.line) && r.line >= 1
      ? r.line
      : undefined
  const buildOnly = r.buildOnly === true ? true : undefined
  return { path: targetPath, root, title, cardId, drawingIndex, line, buildOnly }
}

/** Finds the canonical ID and title for `targetPath` inside `index` (if indexed). */
function lookupIndexedItem(
  index: IndexResponse,
  targetPath: string,
  isDir: boolean,
  explicitCardId?: string,
): { id?: string; title?: string } {
  const cleanTarget = stripSlash(targetPath)

  if (explicitCardId !== undefined) {
    const wanted = explicitCardId.toLowerCase()
    for (const rec of index.records) {
      if (rec.id?.toLowerCase() === wanted) {
        return { id: rec.id, title: typeof rec.title === 'string' && rec.title !== '' ? rec.title : undefined }
      }
      for (const card of rec.cards ?? []) {
        if (card.id !== null && card.id.toLowerCase() === wanted) {
          return { id: card.id, title: card.title || undefined }
        }
      }
    }
    return { id: explicitCardId }
  }

  if (isDir) {
    for (const folder of index.folders) {
      const folderDir = stripSlash(isFolderSettingsPath(folder.path) ? path.dirname(folder.path) : folder.path)
      if (folderDir === cleanTarget) {
        return { id: folder.id, title: typeof folder.title === 'string' && folder.title !== '' ? folder.title : undefined }
      }
    }
    return {}
  }

  for (const rec of index.records) {
    if (stripSlash(rec.path) === cleanTarget) {
      return { id: rec.id, title: typeof rec.title === 'string' && rec.title !== '' ? rec.title : undefined }
    }
  }
  for (const board of index.boards ?? []) {
    if (stripSlash(board.path) === cleanTarget) {
      return { id: board.id }
    }
  }
  return {}
}

/** Collects all known vault roots from `store` so `rootOfPath` can match a path even when `req.root` is omitted. */
function knownRootsFromStore(store: Store): string[] {
  const state = store.get()
  const roots = new Set<string>()
  for (const w of state.windows) for (const r of w.roots) roots.add(stripSlash(r))
  for (const r of state.recents) roots.add(stripSlash(r.path))
  for (const r of Object.keys(state.folders)) roots.add(stripSlash(r))
  for (const s of state.vaultSets) for (const r of s.roots) roots.add(stripSlash(r))
  return [...roots]
}

/** Builds `{ url, title }` for a local file/folder/card/drawing without side effects. */
export async function buildDocsLinkForPath(
  req: CopyDocsLinkRequest,
  deps: Pick<LinksIpcDeps, 'store' | 'repoCache' | 'getIndex' | 'isDir'>,
): Promise<CopyDocsLinkResult> {
  const cleanPath = stripSlash(path.resolve(req.path))
  const isDir = deps.isDir ? await deps.isDir(cleanPath) : await stat(cleanPath).then((s) => s.isDirectory()).catch(() => false)

  const vaultRoot = req.root != null
    ? stripSlash(path.resolve(req.root))
    : rootOfPath(knownRootsFromStore(deps.store), cleanPath) ?? (isDir ? cleanPath : stripSlash(path.dirname(cleanPath)))

  const repo = await deps.repoCache.repoForVault(vaultRoot)
  const vault: DocsVaultRef = repo !== null ? { kind: 'repo', repo } : { kind: 'vault', vault: path.basename(vaultRoot) }

  const extras = {
    ...(req.drawingIndex !== undefined ? { drawingIndex: req.drawingIndex } : {}),
    ...(req.line !== undefined ? { line: req.line } : {}),
  }

  // Try index lookup for canonical ID and title (never throws if vault index fails).
  let indexed: { id?: string; title?: string } = {}
  try {
    const index = await deps.getIndex(vaultRoot)
    indexed = lookupIndexedItem(index, cleanPath, isDir, req.cardId)
  } catch {
    indexed = req.cardId !== undefined ? { id: req.cardId } : {}
  }

  let item: DocsItemRef
  if (indexed.id !== undefined) {
    item = { kind: 'id', id: indexed.id, ...extras }
  } else if (cleanPath === vaultRoot) {
    item = { kind: 'vault-root' }
  } else {
    const rel = path.relative(vaultRoot, cleanPath).split(path.sep).join('/')
    if (rel === '' || !isSafeRelPath(rel)) {
      throw new BridgeFailure('BAD_REQUEST', 'Path is outside the specified vault root')
    }
    item = { kind: 'path', relPath: rel, ...extras }
  }

  const target: DocsLinkTarget = { vault, item }
  const url = buildDocsLink(target)
  const title = req.title ?? indexed.title ?? fallbackTitle(cleanPath, isDir)
  return { url, title }
}

/** Parses either `https://docs.yaseenarshad.com/open#...` or `yaseendocs://open?...`. */
function parseAnyDocsTarget(rawUrl: string): DocsLinkTarget | null {
  return parseDocsLink(rawUrl) ?? parseOpenLink(rawUrl)
}

export function registerLinksIpc(deps: LinksIpcDeps): void {
  handle(CONTRACT.link.copy, async (rawReq: unknown): Promise<CopyDocsLinkResult> => {
    const req = parseCopyRequest(rawReq)
    const built = await buildDocsLinkForPath(req, deps)
    if (req.buildOnly !== true) {
      const html = `<a href="${escapeHtml(built.url)}">${escapeHtml(built.title)}</a>`
      await deps.writeClipboard({ text: built.url, html })
    }
    return built
  })

  handle(CONTRACT.link.openDocsUrl, async (rawUrl: unknown): Promise<void> => {
    if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
      throw new BridgeFailure('BAD_REQUEST', "'url' must be a non-empty string")
    }
    const trimmed = rawUrl.trim()
    const parsed = parseDocsLink(trimmed)
    if (parsed !== null) {
      deps.handleLink(docsLinkToAppUrl(parsed))
      return
    }
    if (isAppLink(trimmed)) {
      deps.handleLink(trimmed)
      return
    }
    throw new BridgeFailure('BAD_REQUEST', 'Not a recognized Docs link')
  })

  handle(CONTRACT.link.openPathInVault, async (rawReq: unknown): Promise<void> => {
    if (typeof rawReq !== 'object' || rawReq === null || Array.isArray(rawReq)) {
      throw new BridgeFailure('BAD_REQUEST', 'invalid open-path-in-vault request')
    }
    const r = rawReq as Record<string, unknown>
    const targetPath = requireAbsPath(r.path, 'path')
    const rootOverride = r.rootOverride !== undefined && r.rootOverride !== null ? requireAbsPath(r.rootOverride, 'rootOverride') : null
    const vaultRoot = rootOverride ?? rootOfPath(knownRootsFromStore(deps.store), targetPath) ?? stripSlash(path.dirname(targetPath))
    const isFolderPage = r.isFolderPage === true ? true : undefined
    deps.routeResolved(vaultRoot, { path: targetPath, ...(isFolderPage !== undefined ? { isFolderPage } : {}) })
  })

  handle(CONTRACT.link.syncAndRetry, async (rawReq: unknown): Promise<{ ok: boolean; reason?: string }> => {
    if (typeof rawReq !== 'object' || rawReq === null || Array.isArray(rawReq)) {
      throw new BridgeFailure('BAD_REQUEST', 'invalid sync-and-retry request')
    }
    const r = rawReq as Record<string, unknown>
    const vaultRoot = requireAbsPath(r.vaultRoot, 'vaultRoot')
    if (typeof r.url !== 'string') throw new BridgeFailure('BAD_REQUEST', "'url' must be a string")
    const target = parseAnyDocsTarget(r.url)
    if (target === null) return { ok: false, reason: 'Invalid Docs link' }

    const syncRes = await deps.syncNow(vaultRoot)
    const resolved: DocsLinkResolution = await resolveItemInVault(vaultRoot, target, { getIndex: deps.getIndex })
    if (resolved.kind === 'resolved') {
      deps.routeResolved(resolved.vaultRoot, resolved.landing)
      return { ok: true }
    }
    if (syncRes.state === 'attention' || syncRes.state === 'off') {
      return { ok: false, reason: syncRes.detail ?? 'GitHub sync is not enabled or needs attention for this vault.' }
    }
    return {
      ok: false,
      reason: `Still not found in ${path.basename(vaultRoot)} after syncing. It may have been deleted or not pushed yet.`,
    }
  })

  handle(CONTRACT.link.pickFolderAndRetry, async (rawReq: unknown): Promise<{ ok: boolean; cancelled?: true; reason?: string }> => {
    if (typeof rawReq !== 'object' || rawReq === null || Array.isArray(rawReq)) {
      throw new BridgeFailure('BAD_REQUEST', 'invalid pick-folder-and-retry request')
    }
    const r = rawReq as Record<string, unknown>
    if (typeof r.url !== 'string') throw new BridgeFailure('BAD_REQUEST', "'url' must be a string")
    const target = parseAnyDocsTarget(r.url)
    if (target === null) return { ok: false, reason: 'Invalid Docs link' }

    const picked = await deps.pickFolder()
    if (picked === null) return { ok: false, cancelled: true }

    const cleanPicked = stripSlash(path.resolve(picked))
    deps.store.pushRecent(cleanPicked)
    deps.repoCache.invalidate(cleanPicked)

    const resolved = await resolveItemInVault(cleanPicked, target, { getIndex: deps.getIndex })
    if (resolved.kind === 'resolved') {
      deps.routeResolved(resolved.vaultRoot, resolved.landing)
      return { ok: true }
    }
    return {
      ok: false,
      reason: `Opened ${path.basename(cleanPicked)}, but could not find ${docsLinkItemLabel(target)} there.`,
    }
  })
}
