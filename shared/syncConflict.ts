import type { IndexRecord } from './types'

/**
 * SYNC CONFLICT COPIES (YAZ-5056, updated in YAZ-6828). GitHub AutoSync keeps both sides of a conflict: the file at
 * its own path holds the remote's version, and the local one is kept beside it as
 * `<name> (conflict <host>, <YYYY-MM-DD>[ <n>])<ext>` (`freeCopyName` in AutoSync's `git/resolve.ts`). The Docs app's
 * own GitHub sync names its copy the same way with no host, `<name> (conflict, <YYYY-MM-DD>[ <n>])<ext>`
 * (`freeCopyName` in `desktop/src/main/git/resolve.ts`, YAZ-5089).
 *
 * YAZ-6828: Yaseen Docs never mutates sync conflict copies on disk in background or maintenance passes, and projects
 * them as plain inert records at the index boundary so real files always keep IDs, links, cards, boards, and stats.
 * Pure: no DOM, no Node.
 */

/**
 * `<anything> (conflict[ <host>], <YYYY-MM-DD>[ <n>])` and an optional extension at the end of a path.
 * Allows parenthesized macOS mDNS hostnames such as `MacBook Pro (2)` in strictly linear O(n) time (no nested
 * overlapping quantifiers — YAZ-6838).
 */
const CONFLICT_COPY_RE =
  / \(conflict(?: (?:[^()/\\]+|\([^()/\\]*\)[^()/\\]*)(?:\([^()/\\]*\)[^()/\\]*)*)?, \d{4}-\d{2}-\d{2}(?: \d+)?\)(\.[^./\\]+)?$/

/** Is the file at `p` (a path or a file name) a sync conflict copy, by its name? */
export const isSyncConflictCopy = (p: string): boolean => CONFLICT_COPY_RE.test(p)

/**
 * The sibling original path for a sync conflict copy, or null when `p` is not a conflict copy.
 * Example: `/v/Note (conflict Mac-B, 2026-12-07).md` -> `/v/Note.md`.
 */
export function originalOfSyncConflictCopy(p: string): string | null {
  if (!CONFLICT_COPY_RE.test(p)) return null
  return p.replace(CONFLICT_COPY_RE, '$1')
}

/**
 * Candidate original paths for a sync conflict copy, most specific first.
 * Docs' built-in sync strips a leading dot from hidden files (`.folder.md` -> `folder (conflict, ...).md`), so when the
 * derived basename has no leading dot, the hidden-dot sibling is returned as a second candidate.
 */
export function originalCandidatesOfSyncConflictCopy(p: string): string[] {
  const direct = originalOfSyncConflictCopy(p)
  if (direct === null) return []
  const slash = Math.max(direct.lastIndexOf('/'), direct.lastIndexOf('\\'))
  const dir = slash === -1 ? '' : direct.slice(0, slash + 1)
  const name = slash === -1 ? direct : direct.slice(slash + 1)
  return name.startsWith('.') ? [direct] : [direct, `${dir}.${name}`]
}

/**
 * Plain-file index projection for a sync conflict copy (YAZ-6828): keeps the file visible in the sidebar, searchable
 * by filename, and openable in the editor, while stripping its `id`, `cards`, `kind`, `inlineDrawings`, `also_in`,
 * `aliases`, `links`, and `embeds` so real files always own IDs, links, folder shortcuts, Review Inbox, Friends stats,
 * and rename rewrites.
 */
export function plainConflictRecord(r: IndexRecord): IndexRecord {
  const { id: _id, cards: _cards, kind: _kind, inlineDrawings: _inlineDrawings, ...rest } = r
  let properties = rest.properties
  if ('also_in' in properties) {
    const { also_in: _alsoIn, ...kept } = properties
    properties = kept
  }
  return { ...rest, properties, title: rest.basename, aliases: [], links: [], embeds: [] }
}
