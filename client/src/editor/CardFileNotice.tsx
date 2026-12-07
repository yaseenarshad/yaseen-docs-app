import { useSyncExternalStore, type ReactNode } from 'react'
import { isSyncConflictCopy, originalCandidatesOfSyncConflictCopy } from '@shared/syncConflict'
import { dirname } from '../lib/paths'
import type { WikilinkResolveSource } from './wikilink/wikilinkPlugin'

/**
 * The ONE notice bar at the top of a card file's tab (YAZ-5037), in the notice colours: what is wrong with a card file
 * that is not valid ("This card file holds 3 cards."), or that the file is no longer one. It deletes nothing. Its
 * actions slot holds the fixes ("Split into 3 card files", "Move into the card", …: `CardFileView`).
 */
export function CardFileNotice({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="card-file-notice" role="status">
      <span className="card-file-notice__text">{text}</span>
      <span className="card-file-notice__actions">{children}</span>
    </div>
  )
}

/**
 * Top-of-tab notices for a Markdown editor tab: the sync conflict copy banner with live "Open original" button
 * (YAZ-6828 W4, YAZ-6839) and the "no longer a card file" notice.
 */
export function MarkdownNotices({
  path,
  inFolderPage,
  wasCard,
  wikilinks,
  onOpenFile,
}: {
  path: string
  inFolderPage: boolean
  wasCard: boolean
  wikilinks: WikilinkResolveSource
  onOpenFile?: (path: string) => void
}) {
  const conflictCopy = !inFolderPage && isSyncConflictCopy(path)
  const originalPath = useSyncExternalStore(wikilinks.subscribe, () => {
    if (!conflictCopy) return null
    const candidates = originalCandidatesOfSyncConflictCopy(path)
    if (candidates.length === 0) return null
    for (const candidate of candidates) {
      const want = candidate.toLowerCase()
      const pageHit = wikilinks.records.find((r) => r.path.toLowerCase() === want)?.path
      if (pageHit !== undefined) return pageHit
      // Folder tabs open by directory path (`EditorBody` `inTree === 'dir'`), not the hidden `.folder.md` file (YAZ-6839).
      const folderHit = wikilinks.folders.find((f) => f.path.toLowerCase() === want)?.path
      if (folderHit !== undefined) return dirname(folderHit)
    }
    return null
  })
  return (
    <>
      {conflictCopy && (
        <CardFileNotice text="Sync conflict copy — IDs, links, and cards stay on the original file.">
          {originalPath !== null && onOpenFile !== undefined && (
            <button type="button" onClick={() => onOpenFile(originalPath)}>
              Open original
            </button>
          )}
        </CardFileNotice>
      )}
      {wasCard && <CardFileNotice text="This file is no longer a card file." />}
    </>
  )
}
