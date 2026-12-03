import { buildDocsLink, isSafeRelPath, type CopyDocsLinkRequest, type DocsItemRef, type DocsLinkTarget } from '@shared/links'
import { stripSlash } from '@shared/types'
import { api } from '../api'
import type { NoticeKind, NoticeType } from './notice'

function fallbackUrl(req: CopyDocsLinkRequest): string {
  const cleanPath = stripSlash(req.path)
  const cleanRoot = req.root != null ? stripSlash(req.root) : null
  const slash = cleanPath.lastIndexOf('/')
  const parentDir = slash > 0 ? cleanPath.slice(0, slash) : cleanPath
  const vaultRoot = cleanRoot ?? parentDir
  const vaultName = vaultRoot.slice(vaultRoot.lastIndexOf('/') + 1) || 'vault'
  const extras = {
    ...(req.drawingIndex !== undefined ? { drawingIndex: req.drawingIndex } : {}),
    ...(req.line !== undefined ? { line: req.line } : {}),
  }
  let item: DocsItemRef
  if (req.cardId !== undefined && req.cardId.trim() !== '') {
    item = { kind: 'id', id: req.cardId.trim(), ...extras }
  } else if (cleanPath === vaultRoot) {
    item = { kind: 'vault-root' }
  } else {
    const rel = cleanPath.startsWith(`${vaultRoot}/`) ? cleanPath.slice(vaultRoot.length + 1) : cleanPath.slice(slash + 1)
    item = isSafeRelPath(rel) ? { kind: 'path', relPath: rel, ...extras } : { kind: 'vault-root' }
  }
  const target: DocsLinkTarget = { vault: { kind: 'vault', vault: vaultName }, item }
  return buildDocsLink(target)
}

/**
 * Copies a portable shareable Docs link (`https://docs.yaseenarshad.com/open#...`) via main's
 * `CONTRACT.link.copy` (which writes both `text/plain` and `text/html` atomically), falling back
 * to `navigator.clipboard.writeText` in unit tests without the preload bridge. Always reports
 * success or failure via `onNotice`.
 */
export async function copyDocsLink(
  req: CopyDocsLinkRequest,
  onNotice?: (message: string, kind?: NoticeKind, type?: NoticeType) => void,
): Promise<boolean> {
  try {
    if (typeof window !== 'undefined' && typeof window.yaseenDocs?.link?.copy === 'function') {
      await api.link.copy(req)
    } else {
      const url = fallbackUrl(req)
      await navigator.clipboard.writeText(url)
    }
    onNotice?.('Copied link', 'info', 'clipboard')
    return true
  } catch (error: unknown) {
    onNotice?.(`Can't copy link: ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}
