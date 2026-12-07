import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mergeBoards } from '@shared/boardMerge'
import { mergePageComments, pageRest, type PageMerge } from '@shared/commentMerge'
import { uniteCardLines } from '@shared/cardMerge'
import { uniteInlineDrawings } from '@shared/inlineDrawingMerge'
import { mergeConfigFile } from '@shared/configMerge'
import { mergeLinesApart } from '@shared/lineMerge'
import { parseFrontmatter, splitFrontmatter } from '@shared/frontmatter'
import { lettersOwn, pageIdNumber } from '@shared/pageId'
import { planPageIdMerge } from '@shared/pageIdMerge'
import { titleOf } from '@shared/pageName'
import { isBoard, isDiagram, isDrawing, isMarkdown } from '@shared/fileKind'
import { mergePeopleFile, PEOPLE_FILE } from '@shared/people'
import { isSyncConflictCopy } from '@shared/syncConflict'
import { VAULT_CONFIG_DIR, type GithubSyncMerge } from '@shared/types'
import { FAVORITES_FILE, FAVORITES_WORKSPACE_FILE, mergeFavoritesFile } from '../favorites'
import { ICONS_FILE, mergeIconsFile } from '@shared/vaultIcons'
import { atomicWrite } from '../fs/fsUtils'
import { mergeSharesFile, SHARES_FILE } from '../share/shareLinks'
import { vaultIds } from '../vaultIndex/mint'
import { idsOwnedBy, walk } from '../vaultIndex/scan'
import { git, zList } from './exec'
import { FRIENDS_LIST } from './friendsListRule'

/**
 * A REBASE THAT STOPPED ON CONFLICTS, FINISHED INSTEAD OF ABANDONED — for DRAWINGS (🔒 YAZ-1897
 * D1–D4 in Draw, ported by YAZ-3039 under YAZ-3028 D4).
 *
 * Before this, any conflict aborted the pass and the whole vault stopped syncing until a person
 * untangled it by hand. With drawings in the vault, each two-Mac edit of one drawing would stop
 * sync. Now the conflicted files sync knows how to settle are settled where they stand and the
 * rebase goes on — still a rebase, never a merge commit, so history stays one readable line:
 *  - a DRAWING (`.excalidraw`) merges shape by shape (`mergeBoards`, D1). Git never line-merges a
 *    board at all (D2, `ensureBoardMergeRule`), so every board both machines changed arrives here;
 *  - a DIAGRAM (`.drawio`) KEEPS BOTH (YAZ-1802 D8): the remote's version at the path, ours beside
 *    it as `<name> (conflict, YYYY-MM-DD).drawio`. So does a drawing that will not parse, or two
 *    unrelated new drawings at one path;
 *  - the vault's `shares.json`, `favorites.json` (and `favorites-workspace.json`, YAZ-4450) and `icons.json` (YAZ-3440 D8) merge per entry;
 *  - a board one side deleted and the other edited keeps the edit;
 *  - a PAGE (YAZ-4615 D4, D9 — `shared/commentMerge.ts`): its comments merge by id, and a clashing
 *    number goes to the local comment; when both sides changed the SAME lines of the REST of the page (edits on
 *    different lines merge, next to each other too: git's merge, then `shared/lineMerge.ts`, YAZ-5515), the remote's stays at the path with every comment merged into
 *    it, and ours goes beside it as `<name> (conflict, YYYY-MM-DD).md`, with no comments — so one
 *    page never stops the whole vault's sync again. (This reverses YAZ-3028 D12's "a page never gets
 *    a conflicted copy". A page still never gets a `<<<<<<<` marker.) A `.folder.md` is a page here.
 *    Before all of that, a CARD both sides answered or marked takes the same line on both sides (YAZ-5089,
 *    `shared/cardMerge.ts`): the union of its reviews, a three-way result for its marks — so a review clash makes no copy;
 *  - the vault's `people.json` (YAZ-4615 D1) merges card by card, the newer card winning;
 *  - every OTHER settings file straight in the vault's `.yaseendocs/` (YAZ-5483: `text-formatting.json`,
 *    `link-pills.json`, `review.json`, `new-places.json`, `daily-pages.json`, …, and each one to come) merges KEY BY
 *    KEY (`shared/configMerge.ts`): one side's change wins, a clash takes the remote's value and is logged, and a side
 *    that is not valid JSON is dropped for the valid one. So no settings file stops the vault's sync. Not by key:
 *    the files above with their own merge, and `NOT_BY_KEY` (page IDs, property declarations).
 *
 * Everything else — any other file — is NOT settled here: one such
 * conflict at a stop aborts the whole rebase before anything is written, exactly as Docs did before
 * (`attention/conflict`, "the same lines changed on two machines — nothing was lost, but this needs
 * a human").
 *
 * THE LOSSLESS RULE STILL HOLDS. Anything this cannot settle — a git step that fails, a stop that
 * is not a conflict — aborts the rebase exactly as before, and the caller reports `conflict`.
 * One thing the old abort could NOT protect: an autosave that lands while the rebase is stopped.
 * `rebase --abort` resets it away and an unstaged edit blocks `--continue`, so before either one
 * every dirty tracked file is PARKED by copy (bytes held, file checked out) and written back once
 * the rebase is over — the YAZ-1801 D12 idiom, by copy, never by merge.
 *
 * Stage numbers inside a rebase are easy to get backwards: 2 is the UPSTREAM (theirs), 3 is the
 * local commit being replayed (ours). Every read goes through `checkout-index --temp`, so no file
 * — a 40 MB board, a picture — ever squeezes through a stdout buffer.
 */

/** Where the vault stood before the pass's first merge — Version history's "before the merge" entry (D4). Local only, replaced by the next merge. */
export const BEFORE_MERGE_REF = 'refs/yaseendocs/before-merge'

/**
 * D2: every board both machines changed becomes a conflict, so it reaches `mergeBoards` instead of
 * git's line merge. 🔒 YAZ-1802 D8: a diagram too — a line merge of two `.drawio` files can come out
 * "clean" and still be broken XML, so it is always a conflict, and `mergeText` keeps both copies.
 *
 * Spelled as bracket classes so `B.DRAWIO` / `A.Excalidraw` match too (🔒 YAZ-1802 D17): git folds
 * case in attribute patterns only under `core.ignorecase`, which is per repo — false for a clone
 * made on a case-sensitive volume — so a plain `*.drawio` can silently let one through to a line
 * merge. A vault that already has the old `*.excalidraw -merge` line keeps it; it is harmless.
 */
export const BOARD_MERGE_RULES = ['*.[eE][xX][cC][aA][lL][iI][dD][rR][aA][wW] -merge', '*.[dD][rR][aA][wW][iI][oO] -merge']

const SHARES_PATH = `${VAULT_CONFIG_DIR}/${SHARES_FILE}`
const FAVORITES_PATH = `${VAULT_CONFIG_DIR}/${FAVORITES_FILE}`
/** The workspace Favorites (YAZ-4450 D1) merge by the same rule. */
const FAVORITES_WORKSPACE_PATH = `${VAULT_CONFIG_DIR}/${FAVORITES_WORKSPACE_FILE}`
const ICONS_PATH = `${VAULT_CONFIG_DIR}/${ICONS_FILE}`
const PEOPLE_PATH = `${VAULT_CONFIG_DIR}/${PEOPLE_FILE}`

/**
 * The `.yaseendocs/` files that are not settings and must never merge key by key (YAZ-5483): a vault's ID letters
 * (`letters`, `was` and `kept` hold together, and a page's ID depends on them), a backfill plan (each old ID to ONE
 * number: a key-by-key merge could give two pages one number), and the property declarations (their own strict
 * `version` rule: a newer file is never written by an older build).
 */
const NOT_BY_KEY: ReadonlySet<string> = new Set(['ids.json', 'ids-backfill.json', 'properties.json'])

/**
 * A settings file AutoSync merges key by key (YAZ-5483): a `<name>.json` straight in the vault's `.yaseendocs/`
 * (the vault-config door's only shape), by RULE, so a file added later is covered too. Files in a subfolder (per-Mac
 * ID counters) and the files with their own merge are not.
 */
export const mergesByKey = (rel: string): boolean => {
  if (!rel.startsWith(`${VAULT_CONFIG_DIR}/`)) return false
  const name = rel.slice(VAULT_CONFIG_DIR.length + 1)
  if (name.includes('/') || !name.endsWith('.json') || name === '.json' || NOT_BY_KEY.has(name)) return false
  return rel !== FRIENDS_LIST && rel !== SHARES_PATH && rel !== FAVORITES_PATH && rel !== FAVORITES_WORKSPACE_PATH && rel !== ICONS_PATH && rel !== PEOPLE_PATH
}

/**
 * The file's new contents with every entry of `entries` present, or null when it already has them
 * all. APPEND-ONLY: every line already there is left byte-for-byte. Comparison is on TRIMMED lines,
 * because `-merge ` and a leading-whitespace copy are the same rule to git. Pure, so the rule is
 * testable without a filesystem.
 */
export function withLines(current: string | null, entries: readonly string[]): string | null {
  const lines = current === null ? [] : current.split('\n').map((line) => line.trim())
  const missing = entries.filter((entry) => !lines.includes(entry))
  if (missing.length === 0) return null
  const body = current === null || current === '' ? '' : current.endsWith('\n') ? current : `${current}\n`
  return `${body}${missing.join('\n')}\n`
}

/**
 * Each vault's `info/attributes` path: asked of git once, then every pass is one read (YAZ-2073 5H).
 * Kept for the process's life — it moves only with the repository itself, and a pass on a folder
 * that is no longer a repo stops before it asks.
 */
const attributesFiles = new Map<string, string>()

/**
 * D2, kept in `.git/info/attributes`: this machine only, never committed, and never the user's own
 * `.gitattributes`. Append-only and idempotent, so it runs on every pass — and puts back a rule
 * someone deleted.
 */
export async function ensureBoardMergeRule(bin: string, root: string): Promise<void> {
  let file = attributesFiles.get(root)
  if (file === undefined) {
    const where = await git(bin, root, ['rev-parse', '--git-path', 'info/attributes'])
    if (where.code !== 0) return
    file = path.resolve(root, where.stdout.trim())
    attributesFiles.set(root, file)
  }
  const next = withLines(await readFile(file, 'utf8').catch(() => null), BOARD_MERGE_RULES)
  if (next === null) return
  await mkdir(path.dirname(file), { recursive: true })
  await atomicWrite(file, next)
}

/** The two ends of what a pass is replaying onto: our HEAD before the rebase, and the upstream it replays onto. */
interface RebaseSpan {
  before: string
  upstream: string
}

/** One conflicted file's three versions; null where that side has no file (added on one side, deleted on the other). */
interface Stages {
  base: Buffer | null
  theirs: Buffer | null
  mine: Buffer | null
}

/** What one file's resolution wrote: the paths to stage, and what to tell the user (null = nothing worth saying). */
interface Settled {
  staged: string[]
  report: GithubSyncMerge | null
}

const abs = (root: string, rel: string): string => path.join(root, ...rel.split('/'))

/**
 * Whether git has a rebase STOPPED in this vault (`rebase-merge/` or `rebase-apply/` in the git dir).
 * A `git rebase` that git refused to start — "cannot rebase: You have unstaged changes", when an
 * autosave lands between the pass's commit and its rebase — exits non-zero and leaves neither.
 */
export async function rebaseStopped(bin: string, root: string): Promise<boolean> {
  for (const dir of ['rebase-merge', 'rebase-apply']) {
    const where = await git(bin, root, ['rev-parse', '--git-path', dir])
    if (where.code === 0 && existsSync(path.resolve(root, where.stdout.trim()))) return true
  }
  return false
}

/**
 * Settles a stopped rebase and continues it to the end. Answers what was merged, or null after
 * aborting (lossless) when something could not be settled. Parked saves are back on disk either way,
 * and only a merge that LANDED moves "before the merge" — a failed one leaves the last one's pointer.
 *
 * A rebase that never STARTED is not ours to touch (YAZ-3044 A1): it answers null at once, before
 * anything is parked. Parking there would check the user's page out to the committed text and write
 * it back a moment later — two disk changes in one pass, which can reload a clean tab with old text.
 */
export async function resolveRebase(bin: string, root: string, span: RebaseSpan): Promise<GithubSyncMerge[] | null> {
  if (!(await rebaseStopped(bin, root))) return null
  const parked = new Map<string, Buffer | null>()
  const copies = new Map<string, string>()
  const report = new Map<string, GithubSyncMerge>()
  let landed = false
  try {
    for (;;) {
      const conflicted = [...new Set(zList(await git(bin, root, ['ls-files', '-z', '--unmerged'])).map((line) => line.slice(line.indexOf('\t') + 1)))]
      if (conflicted.length === 0) return null // stopped for something that is not a conflict
      // YAZ-3028 D12: a file sync does not merge stops the pass as it always did — checked BEFORE
      // anything is written, so the abort has nothing of ours to undo. (A page settles: YAZ-4615 D4, D9.)
      if (!conflicted.every(settles)) return null
      for (const rel of conflicted) {
        const settled = await settle(bin, root, rel, copies, () => authorOf(bin, root, span, rel))
        if (settled === null) return null
        if ((await git(bin, root, ['add', '-A', '--', ...settled.staged.map((p) => `:(literal)${p}`)])).code !== 0) return null
        if (settled.report === null) continue
        const prior = report.get(rel)
        report.set(rel, prior === undefined ? settled.report : { ...settled.report, clashes: prior.clashes + settled.report.clashes })
      }
      const step = await nextStep(bin, root, await authorOf(bin, root, span), parked)
      if (step === 'done') break
      if (step === 'failed') return null
    }
    landed = true
    await git(bin, root, ['update-ref', BEFORE_MERGE_REF, span.before])
    return [...report.values()]
  } finally {
    if (!landed) {
      await park(bin, root, parked)
      // Its own exit code is ignored on purpose: if even the abort failed there is nothing more a
      // pass can do, and `attention/conflict` is still the right thing to show.
      await git(bin, root, ['rebase', '--abort'])
    }
    await unpark(root, parked)
  }
}

/**
 * Commits this stop's resolution and moves on. The commit is ours rather than `--continue`'s so it
 * can carry a `Merged-with:` trailer — Version history marks merged versions by it. A resolution that
 * changed nothing (the merge equals the remote) is skipped: `--continue` refuses an empty pick.
 */
async function nextStep(bin: string, root: string, authors: string, parked: Map<string, Buffer | null>): Promise<'done' | 'again' | 'failed'> {
  const nothingStaged = (await git(bin, root, ['diff', '--cached', '--quiet'])).code === 0
  if (!nothingStaged) {
    const message = (await git(bin, root, ['log', '-1', '--format=%B', 'REBASE_HEAD'])).stdout.trim() || 'sync'
    if ((await git(bin, root, ['commit', '-q', '-m', message, '-m', `Merged-with: ${authors}`])).code !== 0) return 'failed'
  }
  await park(bin, root, parked) // as late as possible: a save landing after this is the abort path's to park
  const moved = await git(bin, root, ['-c', 'core.editor=true', 'rebase', nothingStaged ? '--skip' : '--continue'])
  if (moved.code === 0) return 'done'
  return zList(await git(bin, root, ['ls-files', '-z', '--unmerged'])).length > 0 ? 'again' : 'failed'
}

/** One-time vault migration marker in `.yaseendocs/once/<name>.json` (YAZ-6828 W1). */
const isOnceMarker = (rel: string): boolean => {
  const prefix = `${VAULT_CONFIG_DIR}/once/`
  if (!rel.startsWith(prefix) || !rel.endsWith('.json')) return false
  const name = rel.slice(prefix.length)
  return name.length > '.json'.length && !name.includes('/')
}

/**
 * Checks whether any other Markdown file in `root` (in the paused working tree OR in un-replayed local commits at
 * `ORIG_HEAD`, YAZ-6840) references `droppedId` (in current or former vault letters), so W3 `planPageIdMerge` never
 * silently breaks an offline link created before sync. Fails closed (returns true) if walking, reading, or git lookup fails.
 */
async function anyVaultFileMentionsId(
  bin: string,
  root: string,
  rel: string,
  selfAbs: string,
  droppedId: string,
  letters: readonly string[],
): Promise<boolean> {
  const num = pageIdNumber(droppedId)
  const spellings =
    num === undefined
      ? [droppedId]
      : [...new Set([droppedId, ...lettersOwn(letters).map((prefix) => `${prefix}-${num}`)])]
  const escaped = spellings.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp(`(?<![0-9A-Za-z_-])(?:${escaped.join('|')})(?![0-9A-Za-z_-])`, 'i')
  const files: string[] = []
  try {
    await walk(root, files)
  } catch {
    return true
  }
  const candidates = files.filter((file) => file !== selfAbs && !isSyncConflictCopy(file))
  const BATCH = 16
  for (let i = 0; i < candidates.length; i += BATCH) {
    const chunk = candidates.slice(i, i + BATCH)
    const hits = await Promise.all(
      chunk.map((file) =>
        readFile(file, 'utf8').then(
          (text) => pattern.test(text),
          () => true,
        ),
      ),
    )
    if (hits.some(Boolean)) return true
  }
  // Check un-replayed local commits in ORIG_HEAD so a link written in Commit 2 is still visible while rebasing Commit 1.
  const grepArgs = ['grep', '-I', '-F', '-i', '-l', '-z', ...spellings.flatMap((s) => ['-e', s]), 'ORIG_HEAD', '--', ':(icase)*.md', ':(icase)*.markdown']
  const grepped = await git(bin, root, grepArgs).catch(() => null)
  if (grepped === null || (grepped.code !== 0 && grepped.code !== 1)) return true
  if (grepped.code === 0) {
    const prefix = 'ORIG_HEAD:'
    const matchedRels = grepped.stdout
      .split('\0')
      .filter((entry) => entry !== '')
      .map((entry) => (entry.startsWith(prefix) ? entry.slice(prefix.length) : entry))
      .filter((entry) => entry !== rel && !isSyncConflictCopy(entry))
    for (const matchRel of matchedRels) {
      const shown = await git(bin, root, ['show', `ORIG_HEAD:${matchRel}`]).catch(() => null)
      if (shown === null || shown.code !== 0) return true
      if (pattern.test(shown.stdout)) return true
    }
  }
  return false
}

/** Settles one conflicted file on disk; null when it cannot be. */
async function settle(bin: string, root: string, rel: string, copies: Map<string, string>, author: () => Promise<string>): Promise<Settled | null> {
  const stages = await stagesOf(bin, root, rel)
  if (stages === null) return null
  const { base, theirs, mine } = stages
  // YAZ-5083 round 5: the friends list file has one writer (the phone, by GitHub's API): GitHub's side wins, always.
  // No merge, no copy, nothing to tell anyone.
  if (rel === FRIENDS_LIST) {
    if (theirs === null) await rm(abs(root, rel), { force: true })
    else await atomicWrite(abs(root, rel), theirs)
    return { staged: [rel], report: null }
  }
  // YAZ-6828 W1: one-time migration markers (`.yaseendocs/once/*.json`) only record a completion timestamp;
  // keep GitHub's version (including deletion when `theirs === null`) so concurrent marker writes never abort built-in sync.
  if (isOnceMarker(rel)) {
    if (theirs === null) await rm(abs(root, rel), { force: true })
    else await atomicWrite(abs(root, rel), theirs)
    return { staged: [rel], report: null }
  }
  // A board or page deleted on one side, edited on the other: the edit stays (S11). Nothing to tell anyone.
  // (`settles` already let only boards, pages and the list files through; a list file is never deleted by the app.)
  if (theirs === null || mine === null) {
    const kept = theirs ?? mine
    if (kept === null) return null
    await atomicWrite(abs(root, rel), kept)
    return { staged: [rel], report: null }
  }
  if (isMarkdown(rel)) {
    // YAZ-4615 D4, D9: comments by id; the rest merged line by line, kept both ways only when the
    // same lines changed on both sides.
    const b = base?.toString('utf8') ?? null
    let merged: PageMerge | null
    try {
      // YAZ-5089 (decision 5 on YAZ-5055): a card answered or marked on both sides is no clash. Each side takes the union
      // of the card's reviews and the three-way result of its marks first (`shared/cardMerge.ts`); a card file too.
      // YAZ-6142: an inline Excalidraw block edited on both sides merges shape by shape (`shared/inlineDrawingMerge.ts`).
      // YAZ-6828 W3: when base had no vault `id:` (or identical add/add) and both sides stamped different vault IDs,
      // adopt `theirs`'s ID so git merges cleanly — only when no other local file references `mine`'s dropped ID.
      let tText = theirs.toString('utf8')
      let mText = mine.toString('utf8')
      const selfAbs = abs(root, rel)
      const ids = await vaultIds(root).catch(() => null)
      if (ids?.answer === true && (await idsOwnedBy(root)(selfAbs).catch(() => false))) {
        const planned = planPageIdMerge(b, tText, mText, ids.letters)
        if (planned !== null && !(await anyVaultFileMentionsId(bin, root, rel, selfAbs, planned.droppedId, ids.letters))) {
          tText = planned.theirs
          mText = planned.mine
        }
      }
      const [t0, m0] = uniteCardLines(b, tText, mText)
      const [t, m] = uniteInlineDrawings(b, t0, m0)
      merged = mergePageComments(b, t, m)
      if (merged?.copy !== undefined && b !== null) {
        const [restB, restT, restM] = [pageRest(b), pageRest(t), pageRest(m)]
        // YAZ-5515 X2: git calls edits on NEIGHBOURING lines a conflict, so a phone tick, answer or comment next to a
        // line the Mac changed made a copy. After git's merge, edits on different lines merge (`mergeLinesApart`);
        // only the same line changed two ways is kept both ways.
        const lined = (await lineMerge(bin, root, restB, restT, restM)) ?? mergeLinesApart(restB, restT, restM)
        if (lined !== null) merged = mergePageComments(b, t, m, () => lined)
      }
    } catch (err) {
      // YAZ-5512 X1: a throw here stopped the pass, and every pass after it on the same page, so the vault never
      // pushed again. Whatever this page's merge cannot do keeps both whole pages (D9): nothing lost, sync goes on.
      console.warn(`[git-sync] ${rel}: the page merge failed (${err instanceof Error ? err.message : String(err)}); both versions kept`)
      merged = null
    }
    // Comments that are not ours to read (a value of the user's own, a block that does not parse):
    // the whole page is kept both ways, as a board is (D9 — one page never stops the vault's sync).
    if (merged === null) return keepBoth(root, rel, theirs, mine, copies, author)
    await atomicWrite(abs(root, rel), merged.text)
    const renumbered = merged.renumbered.length === 0 ? {} : { renumbered: merged.renumbered }
    const page = { kind: 'page' as const, title: pageTitle(rel, merged.text), ...renumbered }
    if (merged.copy === undefined) return { staged: [rel], report: { path: rel, author: await author(), clashes: 0, ...page } }
    const copy = copies.get(rel) ?? freeCopyName(root, rel)
    copies.set(rel, copy)
    await atomicWrite(abs(root, copy), merged.copy)
    return { staged: [rel, copy], report: { path: rel, author: await author(), clashes: 0, copy, ...page } }
  }
  const merged = mergeText(rel, base?.toString('utf8') ?? null, theirs.toString('utf8'), mine.toString('utf8'))
  if (merged !== null) {
    await atomicWrite(abs(root, rel), merged.json)
    return { staged: [rel], report: merged.clashes === null ? null : { path: rel, author: await author(), clashes: merged.clashes } }
  }
  // A list file that will not parse has no second copy to keep: it is the vault's config, not a board.
  if (!isBoard(rel)) return null
  return keepBoth(root, rel, theirs, mine, copies, author)
}

/** Git's own three-way line merge of three texts; null when the same lines changed, or git fails. */
async function lineMerge(bin: string, root: string, base: string, theirs: string, mine: string): Promise<string | null> {
  let dir: string | null = null
  try {
    dir = await mkdtemp(path.join(tmpdir(), 'yaseendocs-merge-'))
    const [b, t, m] = ['base', 'theirs', 'mine'].map((name) => path.join(dir as string, name))
    await Promise.all([writeFile(b, base), writeFile(t, theirs), writeFile(m, mine)])
    const res = await git(bin, root, ['merge-file', '-p', '--quiet', t, b, m])
    return res.code === 0 ? res.stdout : null
  } catch {
    // No temp folder, or git's answer too large: keep both versions (D9) rather than stop the pass.
    return null
  } finally {
    if (dir !== null) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** D3: keep both. The remote's at the path (it is already everywhere else); ours beside it. */
async function keepBoth(root: string, rel: string, theirs: Buffer, mine: Buffer, copies: Map<string, string>, author: () => Promise<string>): Promise<Settled> {
  const copy = copies.get(rel) ?? freeCopyName(root, rel)
  copies.set(rel, copy)
  await atomicWrite(abs(root, rel), theirs)
  await atomicWrite(abs(root, copy), mine)
  return { staged: [rel, copy], report: { path: rel, author: await author(), clashes: 0, copy, ...(isMarkdown(rel) ? { kind: 'page' as const, title: pageTitle(rel, theirs.toString('utf8')) } : {}) } }
}

/** A page as the notice names it: its `title`, else its file name, and a folder page its folder's name. */
function pageTitle(rel: string, text: string): string {
  const name = path.posix.basename(rel)
  const dir = path.posix.basename(path.posix.dirname(rel))
  const fallback = name === '.folder.md' && dir !== '.' ? dir : path.posix.basename(name, path.posix.extname(name)).replace(/^\.+/, '')
  return titleOf(parseFrontmatter(splitFrontmatter(text).frontmatter).properties, fallback)
}

/** Whether sync may settle a conflict on `rel` at all: a board, a page (YAZ-4615 D4, D9), a once-marker (YAZ-6828), or one of the per-entry list files. */
const settles = (rel: string): boolean =>
  rel === FRIENDS_LIST || isOnceMarker(rel) || isBoard(rel) || isMarkdown(rel) || rel === SHARES_PATH || rel === FAVORITES_PATH || rel === FAVORITES_WORKSPACE_PATH || rel === ICONS_PATH || rel === PEOPLE_PATH || mergesByKey(rel)

/**
 * The merge a file knows how to do, or null for keep-both. `clashes: null` marks a merge nobody
 * needs to hear about (the vault's own list files).
 */
function mergeText(rel: string, base: string | null, theirs: string, mine: string): { json: string; clashes: number | null } | null {
  if (isDrawing(rel)) return base === null ? null : mergeBoards(base, theirs, mine) // S10: two new boards are two boards
  if (isDiagram(rel)) return null // 🔒 YAZ-1802 D8: no diagram merge (yet) — keep both, never a guessed XML splice
  const quiet = (json: string | null) => (json === null ? null : { json, clashes: null })
  if (rel === SHARES_PATH) return quiet(mergeSharesFile(base, theirs, mine))
  if (rel === FAVORITES_PATH || rel === FAVORITES_WORKSPACE_PATH) return quiet(mergeFavoritesFile(base, theirs, mine))
  if (rel === ICONS_PATH) return quiet(mergeIconsFile(base, theirs, mine))
  if (rel === PEOPLE_PATH) return quiet(mergePeopleFile(base, theirs, mine))
  if (mergesByKey(rel)) {
    const merged = mergeConfigFile(base, theirs, mine)
    // Logged, not shown: a setting is not a page, and the remote's value is the one every other machine already has.
    if (merged.clashes.length > 0) console.warn(`[git-sync] ${rel}: both machines changed ${merged.clashes.join(', ')}; the remote's value kept`)
    if (merged.dropped !== null) console.warn(`[git-sync] ${rel}: ${merged.dropped === 'both' ? "neither side is" : `the ${merged.dropped === 'mine' ? 'local' : 'remote'} side is not`} valid JSON; ${merged.dropped === 'theirs' ? "the local side" : "the remote's side"} kept`)
    return quiet(merged.text)
  }
  return null
}

/** `a/Board.excalidraw` → `a/Board (conflict, 2026-09-23).excalidraw`, numbered past anything already there. */
function freeCopyName(root: string, rel: string): string {
  const dir = path.posix.dirname(rel)
  const ext = path.posix.extname(rel)
  // A hidden settings file (`.folder.md`, `.template.md`) gets a copy the sidebar shows: `folder (conflict, …).md`.
  const stem = path.posix.basename(rel, ext).replace(/^\.+/, '')
  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  for (let n = 1; ; n += 1) {
    const name = `${stem} (conflict, ${day}${n === 1 ? '' : ` ${n}`})${ext}`
    const candidate = dir === '.' ? name : `${dir}/${name}`
    if (!existsSync(abs(root, candidate))) return candidate
  }
}

/** All three versions of an unmerged path, written to temp files by git and read back as bytes. */
async function stagesOf(bin: string, root: string, rel: string): Promise<Stages | null> {
  const res = await git(bin, root, ['checkout-index', '--stage=all', '--temp', '--', rel])
  if (res.code !== 0) return null
  const temps = res.stdout.split('\t')[0]?.trim().split(' ') ?? []
  if (temps.length !== 3) return null
  const [base, theirs, mine] = await Promise.all(
    temps.map(async (name) => {
      if (name === '.') return null
      const file = path.join(root, name)
      const bytes = await readFile(file)
      await rm(file, { force: true })
      return bytes
    }),
  )
  return { base, theirs, mine }
}

/**
 * Who made the remote's side, as the notice and the `Merged-with:` trailer say it: "Sara", "Sara
 * and Sam". Of one file when `rel` is given — falling back to everyone upstream when a rename hides
 * that file's own log — else of the whole span.
 */
async function authorOf(bin: string, root: string, span: RebaseSpan, rel?: string): Promise<string> {
  const names = async (only: string[]) => [...new Set(zList(await git(bin, root, ['log', '-z', '--format=%an', `${span.before}..${span.upstream}`, ...only])))]
  const own = rel === undefined ? [] : await names(['--', `:(literal)${rel}`])
  const all = own.length > 0 ? own : await names([])
  if (all.length <= 1) return all[0] ?? 'another machine'
  return `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}

/**
 * Dirty tracked files — a save that landed mid-rebase — held by copy and checked out, so nothing git
 * does next can reset them away. A still-UNMERGED path is not a save: it is git's own conflict text
 * (a page this pass will not settle, YAZ-3028 D4), so it is never parked — the abort puts it back.
 */
async function park(bin: string, root: string, parked: Map<string, Buffer | null>): Promise<void> {
  const unmerged = new Set(zList(await git(bin, root, ['ls-files', '-z', '--unmerged'])).map((line) => line.slice(line.indexOf('\t') + 1)))
  const dirty = zList(await git(bin, root, ['ls-files', '-z', '--modified'])).filter((rel) => !unmerged.has(rel))
  if (dirty.length === 0) return
  for (const rel of dirty) parked.set(rel, await readFile(abs(root, rel)).catch(() => null))
  await git(bin, root, ['checkout', '--', ...dirty.map((p) => `:(literal)${p}`)])
}

/** The parked saves back on disk, newest bytes each (a deleted one deleted again). The next pass commits them. */
async function unpark(root: string, parked: Map<string, Buffer | null>): Promise<void> {
  for (const [rel, bytes] of parked) {
    if (bytes === null) await rm(abs(root, rel), { force: true })
    else await atomicWrite(abs(root, rel), bytes)
  }
}
