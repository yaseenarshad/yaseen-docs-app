import { buildDocsLink, isSafeRelPath, isValidItemId, isValidRepoSlug } from '@shared/links'
import { FOLDER_SETTINGS_FILE, type IndexRecord } from '@shared/types'
import { INDEX_STATE_NAME } from '../search/vaultData'
import type { VaultStore } from '../store'
import type { PhoneIndex } from '../sync/phoneIndex'

export type MobileLinkIndex =
  | { byPath: Readonly<Record<string, IndexRecord>>; folders: readonly IndexRecord[] }
  | { records: Readonly<Record<string, IndexRecord>> }

/**
 * Builds a portable `https://docs.yaseenarshad.com/open#…` link for an item in a synced mobile vault.
 * Prefers the item's canonical ID from `PhoneIndex` when present, falling back to its vault-relative path.
 */
export function buildMobileDocsLink(
  repo: string,
  target: { path: string; id?: string | null; isFolder?: boolean },
  index?: MobileLinkIndex | null,
): string | null {
  if (!isValidRepoSlug(repo)) return null

  const explicitId = target.id?.trim() ?? ''
  if (explicitId.length > 0 && isValidItemId(explicitId)) {
    return buildDocsLink({ vault: { kind: 'repo', repo }, item: { kind: 'id', id: explicitId } })
  }

  if (target.isFolder) {
    const cleanFolder = target.path.replace(/^\/+|\/+$/g, '')
    const folderRecord =
      index && 'folders' in index
        ? index.folders.find((f) => f.folder === cleanFolder)
        : index && 'records' in index
          ? index.records[cleanFolder === '' ? FOLDER_SETTINGS_FILE : `${cleanFolder}/${FOLDER_SETTINGS_FILE}`]
          : undefined
    if (folderRecord?.id && isValidItemId(folderRecord.id)) {
      return buildDocsLink({ vault: { kind: 'repo', repo }, item: { kind: 'id', id: folderRecord.id } })
    }
    if (cleanFolder === '') {
      return buildDocsLink({ vault: { kind: 'repo', repo }, item: { kind: 'vault-root' } })
    }
    if (!isSafeRelPath(cleanFolder)) return null
    return buildDocsLink({ vault: { kind: 'repo', repo }, item: { kind: 'path', relPath: cleanFolder } })
  }

  const record = index && 'byPath' in index ? index.byPath[target.path] : index && 'records' in index ? index.records[target.path] : undefined
  if (record?.id && isValidItemId(record.id)) {
    return buildDocsLink({ vault: { kind: 'repo', repo }, item: { kind: 'id', id: record.id } })
  }

  const cleanPath = target.path.replace(/^\/+|\/+$/g, '')
  if (!isSafeRelPath(cleanPath)) return null
  return buildDocsLink({ vault: { kind: 'repo', repo }, item: { kind: 'path', relPath: cleanPath } })
}

/** Loads the vault's stored `PhoneIndex` on demand and builds a portable Docs link (for first-load callers like `holdFolder`). */
export async function buildMobileDocsLinkFromStore(
  store: Pick<VaultStore, 'getState'>,
  vaultKey: string,
  repo: string,
  target: { path: string; id?: string | null; isFolder?: boolean },
): Promise<string | null> {
  const index = (await store.getState<PhoneIndex>(vaultKey, INDEX_STATE_NAME).catch(() => null)) ?? null
  return buildMobileDocsLink(repo, target, index ? { records: index.records } : null)
}
