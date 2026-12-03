import { lstat, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { cardsById } from '@shared/cardLinks'
import { fileKind, isSkipped } from '@shared/fileKind'
import { docsLinkItemLabel, isSafeRelPath, type DocsLinkTarget, type OpenFileLanding } from '@shared/links'
import { canonicalPageId, vaultPageId } from '@shared/pageId'
import { isFolderSettingsPath, stripSlash, type IndexResponse } from '@shared/types'
import type { VaultRepoCache } from './vaultRepoMap'

/**
 * Resolves a portable `DocsLinkTarget` (`r=`/`v=` + `id=`/`p=`) to a verified local `OpenFileLanding`
 * inside a known vault on this Mac (YAZ-6786 D2 / P7, P8, P14).
 *
 * Electron-free and pure over its injected dependencies so unit tests exercise every bucket,
 * priority tier, symlink escape, dot-entry block, and missing-sync branch deterministically.
 */

export type DocsLinkResolution =
  | {
      kind: 'resolved'
      vaultRoot: string
      landing: OpenFileLanding
    }
  | {
      kind: 'missing-vault'
      vaultLabel: string
      repo: string | null
      itemLabel: string
    }
  | {
      kind: 'missing-item'
      vaultRoot: string
      repo: string | null
      itemLabel: string
    }
  | {
      kind: 'rejected'
      reason: string
    }

export interface ResolveDocsLinkDeps {
  repoCache: VaultRepoCache
  orderedRoots: readonly string[]
  getIndex: (root: string) => Promise<IndexResponse>
  /** Optional override for unit tests; defaults to real filesystem stat/lstat/realpath. */
  fs?: {
    stat: typeof stat
    lstat: typeof lstat
    realpath: typeof realpath
  }
}

const defaultFs = { stat, lstat, realpath }

/** Checks whether `candidateReal` stays strictly inside `rootReal` (never escapes via symlink or `..`). */
function isRealPathInside(rootReal: string, candidateReal: string): boolean {
  const cleanRoot = stripSlash(rootReal)
  const cleanCand = stripSlash(candidateReal)
  return cleanCand === cleanRoot || cleanCand.startsWith(`${cleanRoot}${path.sep}`)
}

/** Looks up an item ID across all 4 index buckets: pages, folder pages, boards, and inline cards. */
function findById(index: IndexResponse, rawId: string): OpenFileLanding | null {
  const letters = index.letters ?? []
  const canonical = canonicalPageId(rawId)
  const mapped = letters.length > 0 ? vaultPageId(rawId, letters) : undefined
  const wanted = new Set<string>([rawId.toLowerCase(), canonical.toLowerCase()])
  if (mapped !== undefined) wanted.add(mapped.toLowerCase())

  const matchesId = (id: string | undefined, was?: readonly string[]): boolean => {
    if (id !== undefined && wanted.has(id.toLowerCase())) return true
    if (was !== undefined && was.some((w) => wanted.has(w.toLowerCase()))) return true
    return false
  }

  // 1. Pages & card files (`index.records`; former letters already mapped via `vaultPageId` above)
  for (const record of index.records) {
    if (matchesId(record.id)) {
      return { path: record.path }
    }
  }

  // 2. Folder pages (`index.folders` holds `<dir>/.folder.md`; route to `<dir>` with `isFolderPage: true`)
  for (const folder of index.folders) {
    if (matchesId(folder.id)) {
      const dirPath = isFolderSettingsPath(folder.path) ? path.dirname(folder.path) : folder.path
      return { path: stripSlash(dirPath), isFolderPage: true }
    }
  }

  // 3. Boards (`.excalidraw`, `.drawio`, `.drawio.svg`)
  for (const board of index.boards ?? []) {
    if (matchesId(board.id, board.was)) {
      return { path: board.path }
    }
  }

  // 4. Inline cards inside pages (`records[].cards[]`)
  const cards = cardsById(index.records, letters)
  for (const key of wanted) {
    const hit = cards.get(key)
    if (hit !== undefined) {
      return { path: hit.path, cardId: hit.id }
    }
  }
  for (const record of index.records) {
    for (const card of record.cards ?? []) {
      if (card.id !== null && wanted.has(card.id.toLowerCase())) {
        return { path: record.path, cardId: card.id }
      }
    }
  }

  return null
}

/** Resolves a `DocsLinkTarget` inside an already-known local `vaultRoot` (also used after Sync or Folder Pick). */
export async function resolveItemInVault(
  vaultRoot: string,
  target: DocsLinkTarget,
  deps: Pick<ResolveDocsLinkDeps, 'getIndex' | 'fs'>,
): Promise<DocsLinkResolution> {
  const fs = deps.fs ?? defaultFs
  const cleanRoot = stripSlash(path.resolve(vaultRoot))
  const repo = target.vault.kind === 'repo' ? target.vault.repo : null
  const itemLabel = docsLinkItemLabel(target)

  const rootReal = await fs.realpath(cleanRoot).catch(() => null)
  if (rootReal === null) {
    return { kind: 'missing-item', vaultRoot: cleanRoot, repo, itemLabel }
  }

  if (target.item.kind === 'vault-root') {
    return {
      kind: 'resolved',
      vaultRoot: cleanRoot,
      landing: { path: cleanRoot, isFolderPage: false },
    }
  }

  const extras = {
    ...(target.item.drawingIndex !== undefined ? { drawingIndex: target.item.drawingIndex } : {}),
    ...(target.item.line !== undefined ? { line: target.item.line } : {}),
  }

  if (target.item.kind === 'id') {
    const index = await deps.getIndex(cleanRoot)
    const found = findById(index, target.item.id)
    if (found === null) {
      return { kind: 'missing-item', vaultRoot: cleanRoot, repo, itemLabel }
    }
    const targetReal = await fs.realpath(found.path).catch(() => null)
    if (targetReal === null) {
      return { kind: 'missing-item', vaultRoot: cleanRoot, repo, itemLabel }
    }
    if (!isRealPathInside(rootReal, targetReal)) {
      return { kind: 'rejected', reason: 'Link target escapes the vault root' }
    }
    return {
      kind: 'resolved',
      vaultRoot: cleanRoot,
      landing: { ...found, ...extras },
    }
  }

  // Relative path resolution (`p=...`) with strict security checks (P14).
  const relPath = target.item.relPath
  if (!isSafeRelPath(relPath)) {
    return { kind: 'rejected', reason: `Invalid path in link: ${relPath}` }
  }
  const segments = relPath.split('/')
  if (segments.some((seg) => isSkipped(seg))) {
    return { kind: 'rejected', reason: `Hidden or system path is not allowed: ${relPath}` }
  }

  const candidate = path.resolve(cleanRoot, ...segments)
  if (!isRealPathInside(cleanRoot, candidate)) {
    return { kind: 'rejected', reason: `Path escapes vault root: ${relPath}` }
  }

  const st = await fs.lstat(candidate).catch(() => null)
  if (st === null) {
    return { kind: 'missing-item', vaultRoot: cleanRoot, repo, itemLabel }
  }

  const targetReal = await fs.realpath(candidate).catch(() => null)
  if (targetReal === null || !isRealPathInside(rootReal, targetReal)) {
    return { kind: 'rejected', reason: `Link target escapes the vault root: ${relPath}` }
  }

  const realStat = st.isSymbolicLink() ? await fs.stat(targetReal).catch(() => null) : st
  if (realStat === null) {
    return { kind: 'missing-item', vaultRoot: cleanRoot, repo, itemLabel }
  }

  if (realStat.isDirectory()) {
    return {
      kind: 'resolved',
      vaultRoot: cleanRoot,
      landing: { path: stripSlash(candidate), isFolderPage: true, ...extras },
    }
  }

  if (!realStat.isFile()) {
    return { kind: 'rejected', reason: `Unsupported link target: ${relPath}` }
  }

  if (fileKind(path.basename(candidate)) === null) {
    return { kind: 'rejected', reason: `Unsupported file type: ${path.basename(candidate)}` }
  }

  return {
    kind: 'resolved',
    vaultRoot: cleanRoot,
    landing: { path: candidate, ...extras },
  }
}

/** Full portable link resolution: finds the local vault on this Mac, then resolves the item inside it. */
export async function resolveDocsLink(
  target: DocsLinkTarget,
  deps: ResolveDocsLinkDeps,
): Promise<DocsLinkResolution> {
  const vaultRoot = await deps.repoCache.findLocalVault(target.vault, deps.orderedRoots)
  if (vaultRoot === null) {
    return {
      kind: 'missing-vault',
      vaultLabel: target.vault.kind === 'repo' ? target.vault.repo : target.vault.vault,
      repo: target.vault.kind === 'repo' ? target.vault.repo : null,
      itemLabel: docsLinkItemLabel(target),
    }
  }
  return resolveItemInVault(vaultRoot, target, deps)
}
