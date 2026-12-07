import { parseFrontmatter, setFrontmatterProperty, splitFrontmatter } from './frontmatter'
import { PAGE_ID_KEY, vaultPageId } from './pageId'

/**
 * FRONTMATTER PAGE-ID MERGE RULE (YAZ-6828 W3). When an external tool or agent creates a page without an `id:` and
 * two Macs independently stamp different vault IDs onto it before syncing, git's line merge sees a clash on the `id:`
 * line and creates a conflict copy for an otherwise cleanly mergeable page.
 *
 * This pure pre-pass runs before `mergePageComments` / `lineMerge` in Docs' built-in git resolver:
 *  - Only applies when BOTH `theirs` and `mine` hold different valid vault IDs (`vaultPageId(..., letters)`).
 *  - Either `base` existed and had NO valid vault ID, OR `base === null` (add/add) and both sides have identical
 *    bodies and identical non-`id` frontmatter properties.
 *  - Returns `{ theirs, mine, droppedId }` where `mine`'s `id:` is rewritten to `theirs`'s `id:` so git merges cleanly.
 *    The caller (`resolve.ts`) MUST verify no other local file in the vault references `droppedId` before applying.
 */
export interface PageIdMergeCandidate {
  theirs: string
  mine: string
  /** Canonical vault ID that `mine` would drop in favor of `theirs` (caller checks for offline links first). */
  droppedId: string
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    return Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, stableValue(v)])
  }
  return value
}

function stableNonIdProps(props: Record<string, unknown>): string {
  const entries = Object.entries(props)
    .filter(([k]) => k !== PAGE_ID_KEY)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => [k, stableValue(v)])
  return JSON.stringify(entries)
}

export function planPageIdMerge(
  base: string | null,
  theirs: string,
  mine: string,
  letters: readonly string[],
): PageIdMergeCandidate | null {
  if (letters.length === 0) return null
  const tSplit = splitFrontmatter(theirs)
  const mSplit = splitFrontmatter(mine)
  const tFm = parseFrontmatter(tSplit.frontmatter)
  const mFm = parseFrontmatter(mSplit.frontmatter)
  if (tFm.error !== undefined || mFm.error !== undefined) return null
  const tId = vaultPageId(tFm.properties[PAGE_ID_KEY], letters)
  const mId = vaultPageId(mFm.properties[PAGE_ID_KEY], letters)
  if (tId === undefined || mId === undefined || tId === mId) return null

  if (base !== null) {
    const bFm = parseFrontmatter(splitFrontmatter(base).frontmatter)
    if (bFm.error !== undefined) return null
    if (vaultPageId(bFm.properties[PAGE_ID_KEY], letters) !== undefined) return null
  } else {
    if (tSplit.body !== mSplit.body) return null
    if (stableNonIdProps(tFm.properties) !== stableNonIdProps(mFm.properties)) return null
  }

  const rawTarget = tFm.properties[PAGE_ID_KEY]
  const targetValue = typeof rawTarget === 'string' ? rawTarget : tId
  const nextMine = setFrontmatterProperty(mine, PAGE_ID_KEY, targetValue)
  return { theirs, mine: nextMine, droppedId: mId }
}
