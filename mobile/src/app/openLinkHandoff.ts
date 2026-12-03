import { isBoard, isMarkdown } from '@shared/fileKind'
import { docsLinkItemLabel, docsLinkVaultLabel, parseDocsLinkParams, type DocsLinkTarget } from '@shared/links'
import { FOLDER_SETTINGS_FILE } from '@shared/types'
import { INDEX_STATE_NAME } from '../search/vaultData'
import { vaultId, type VaultList, type VaultStore } from '../store'
import { clearPendingOpen, readPendingOpen, type PendingOpenStorage } from '../store/pendingOpenPref'
import type { PhoneIndex } from '../sync/phoneIndex'
import type { Phase } from './AppState'
import type { Route } from './nav'

/**
 * Lazy-loaded deep-link handoff for `/open#…` → `/` (YAZ-6789, D4 Option 1).
 *
 * Dynamically imported ONLY when pending open storage is non-empty, keeping `@shared/links` and
 * resolution logic completely out of the first-load JS budget (`FIRST_LOAD_JS_MAX`).
 */

export interface OpenLinkNotice {
  message: string
  action: 'add-vault' | 'settings' | null
}

export interface OpenLinkHandoffContext {
  phase: Phase
  list: VaultList
  openKey: string | null
  store: Pick<VaultStore, 'getState' | 'checkpoint'>
  syncReady: boolean
  switchVault(vaultKey: string): Promise<void>
  openRoute(route: Route): void
  goHome(): void
  storage?: PendingOpenStorage | null
}

export type OpenLinkHandoffOutcome =
  | { kind: 'none' }
  | { kind: 'wait' }
  | { kind: 'opened'; vaultKey: string; route: Route | 'vault-root' }
  | { kind: 'notice'; notice: OpenLinkNotice }

/** Resolves a validated `DocsLinkTarget` against a synced vault's stored `PhoneIndex` and file list. */
export function resolveTargetRoute(target: DocsLinkTarget, index: PhoneIndex | null, files: readonly string[]): Route | 'vault-root' | null {
  const records = index?.records ?? {}
  const allRecords = Object.values(records)

  if (target.item.kind === 'vault-root') return 'vault-root'

  if (target.item.kind === 'id') {
    const want = target.item.id.toLowerCase()
    for (const r of allRecords) {
      if (r.id !== undefined && r.id.toLowerCase() === want) {
        if (r.name === FOLDER_SETTINGS_FILE) return r.folder === '' ? 'vault-root' : { kind: 'folder', path: r.folder }
        if (r.kind === 'card') return { kind: 'card', path: r.path, id: r.cards?.[0]?.id ?? r.id }
        return { kind: 'page', path: r.path }
      }
    }
    for (const r of allRecords) {
      const card = r.cards?.find((c) => c.id !== null && c.id.toLowerCase() === want)
      if (card && card.id !== null) return { kind: 'card', path: r.path, id: card.id }
    }
    return null
  }

  const rel = target.item.relPath
  if (rel === FOLDER_SETTINGS_FILE) return 'vault-root'

  const suffix = `/${FOLDER_SETTINGS_FILE}`
  if (rel.endsWith(suffix)) {
    const dir = rel.slice(0, -suffix.length)
    const folder = findFolderPath(dir, allRecords, files)
    return folder === null ? null : { kind: 'folder', path: folder }
  }

  const exactRecord = records[rel] ?? allRecords.find((r) => r.path.toLowerCase() === rel.toLowerCase())
  if (exactRecord !== undefined) {
    if (exactRecord.name === FOLDER_SETTINGS_FILE) return exactRecord.folder === '' ? 'vault-root' : { kind: 'folder', path: exactRecord.folder }
    if (exactRecord.kind === 'card') return { kind: 'card', path: exactRecord.path, id: exactRecord.cards?.[0]?.id ?? exactRecord.id ?? '' }
    return { kind: 'page', path: exactRecord.path }
  }

  const matchedFile = files.find((f) => f === rel) ?? files.find((f) => f.toLowerCase() === rel.toLowerCase())
  if (matchedFile !== undefined) {
    if (isBoard(matchedFile)) return { kind: 'drawing', path: matchedFile }
    if (isMarkdown(matchedFile)) return { kind: 'page', path: matchedFile }
  }

  const folder = findFolderPath(rel, allRecords, files)
  if (folder !== null) return { kind: 'folder', path: folder }

  return null
}

function findFolderPath(dir: string, records: readonly { folder: string }[], files: readonly string[]): string | null {
  const lower = dir.toLowerCase()
  const prefix = `${lower}/`
  for (const r of records) {
    if (r.folder === dir) return dir
    if (r.folder.toLowerCase() === lower) return r.folder
    if (r.folder.toLowerCase().startsWith(prefix)) return r.folder.slice(0, dir.length)
  }
  for (const f of files) {
    if (f.startsWith(`${dir}/`)) return dir
    if (f.toLowerCase().startsWith(prefix)) return f.slice(0, dir.length)
  }
  return null
}

/** Processes any pending `/open` link target when the app has finished loading its vault list. */
export async function runOpenLinkHandoff(ctx: OpenLinkHandoffContext): Promise<OpenLinkHandoffOutcome> {
  const raw = readPendingOpen(ctx.storage)
  if (raw === null) return { kind: 'none' }

  const target = parseDocsLinkParams(raw)
  if (target === null) {
    clearPendingOpen(ctx.storage)
    return { kind: 'none' }
  }

  if (target.vault.kind === 'vault') {
    clearPendingOpen(ctx.storage)
    const label = docsLinkVaultLabel(target)
    return {
      kind: 'notice',
      notice: {
        message: `"${label}" is a local Mac-only folder not synced to GitHub and cannot open on the web.`,
        action: null,
      },
    }
  }

  const repo = target.vault.repo
  const itemLabel = docsLinkItemLabel(target)
  const itemPart = target.item.kind === 'vault-root' ? '' : ` ("${itemLabel}")`
  const match = ctx.list.vaults.find((v) => v.repo.toLowerCase() === repo.toLowerCase()) ?? null

  if (match === null) {
    clearPendingOpen(ctx.storage)
    if (ctx.phase === 'ready') {
      return {
        kind: 'notice',
        notice: {
          message: `This link needs ${repo}${itemPart}, which is not added on this browser. Note: iOS Safari and the Home Screen app keep separate storage.`,
          action: 'add-vault',
        },
      }
    }
    return {
      kind: 'notice',
      notice: {
        message: `Sign in and add ${repo}${itemPart} to open this link. Note: iOS Safari and the Home Screen app keep separate storage.`,
        action: null,
      },
    }
  }

  if (ctx.phase !== 'ready') {
    clearPendingOpen(ctx.storage)
    return {
      kind: 'notice',
      notice: {
        message: `Sign in again to open "${itemLabel}" from ${repo}.`,
        action: null,
      },
    }
  }

  const matchKey = vaultId(match)
  if (ctx.openKey !== matchKey) {
    await ctx.switchVault(matchKey)
  }

  if (target.item.kind === 'vault-root') {
    clearPendingOpen(ctx.storage)
    ctx.goHome()
    return { kind: 'opened', vaultKey: matchKey, route: 'vault-root' }
  }

  const index = (await ctx.store.getState<PhoneIndex>(matchKey, INDEX_STATE_NAME)) ?? null
  const checkpoint = await ctx.store.checkpoint(matchKey)
  const files = Object.keys(checkpoint?.shas ?? {})

  if (index === null && files.length === 0 && !ctx.syncReady) {
    return { kind: 'wait' }
  }

  const resolved = resolveTargetRoute(target, index, files)
  clearPendingOpen(ctx.storage)

  if (resolved === 'vault-root') {
    ctx.goHome()
    return { kind: 'opened', vaultKey: matchKey, route: 'vault-root' }
  }
  if (resolved !== null) {
    ctx.openRoute(resolved)
    return { kind: 'opened', vaultKey: matchKey, route: resolved }
  }

  return {
    kind: 'notice',
    notice: {
      message: `Could not find "${itemLabel}" in ${repo}. Sync the vault to get the latest changes.`,
      action: 'settings',
    },
  }
}
