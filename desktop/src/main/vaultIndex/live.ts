import path from 'node:path'
import { canonicalPageId, IDS_FILE, PAGE_ID_KEY, idLettersOf, idsAnswer, isIdLetters, isNumberId, numberId, vaultPageId } from '@shared/pageId'
import { FOLDER_SETTINGS_FILE, isFolderSettingsPath, type IdGroup, type IdsState, type IndexRecord, type IndexResponse, type WatchEvent } from '@shared/types'
import { boardIdOf, formerBoardIdsOf } from '@shared/drawingAssets'
import { isFiniteNumber, isRecord } from '@shared/guards'
import { isDrawing } from '@shared/fileKind'
import { isSyncConflictCopy, plainConflictRecord } from '@shared/syncConflict'
import { readBoardHead } from '../fs/boardHead'
import { BridgeFailure, fsCall, isMarkdown, requireAbsPath } from '../fs/fsUtils'
import { subscribe } from '../fs/watchers'
import { writeConfig } from '../vaultConfig'
import { checkLine, fixNotice, type ClashFix } from './clash'
import { see } from './diary'
import { CARD_MOVE_WAIT_MS, ID_WAIT_STEP_MS, restoreFolderId, sweepIds, type SweepResult, type WaitEntry } from './idSweep'
import { loadIndexCache, schedulePersist } from './cache'
import { changeIds, highestFrom, highestNumber, seenFrom, vaultIds } from './mint'
import { reconcile, SCAN_CONCURRENCY, type ColdStartDiff } from './reconcile'
import { backfill, configWithLetters, idsStateOf, isKept, planLeft, reletter, type Pass, type Renamed } from './reletter'
import { fileTitle } from '@shared/indexRecord'
import { idsOwnedBy, ownOnly, scanFile, walk } from './scan'

interface Entry {
  records: Map<string, IndexRecord>
  unsubscribe: () => void
  idle?: NodeJS.Timeout
  /** Live scans the watcher has started but not finished — `getIndex` drains these before it answers (YAZ-986). */
  inFlight: Set<Promise<unknown>>
  /** What the cold-start reconcile found (GRO-2223); dropped with the entry on idle eviction. */
  coldDiff?: ColdStartDiff
  /** Every folder the build walked into: the ones a yes would write to (`wouldWrite`). */
  dirs: string[]
  /** Whether the vault said yes to IDs when last asked (YAZ-2523 🔒 V4): a yes that arrives later starts the pass. */
  ids: boolean
  /** Each file this Mac left for lower-ranked Macs, with first-deferred time and rank deadline (YAZ-2677 R31, YAZ-6828). Gone with the entry: a restart starts the wait again (S66). */
  waits: Map<string, WaitEntry>
  /** Each page that took a card ID another page still holds, keyed `<path>\n<id>`, with the time first seen (YAZ-4960 `SweepOptions.cardWaits`). Gone with the entry. */
  cardWaits: Map<string, number>
  /** The ONE timer of this vault that sweeps the files in `waits` and `cardWaits` again when their wait is over (R34). */
  wait?: NodeJS.Timeout
  /** Target wall-clock timestamp (ms) of the currently armed `wait` timer. */
  waitAt?: number
  /** Wall-clock time (ms) when `wait` was armed, paired with `waitDelay` to detect OS sleep/clock jumps (YAZ-6828). */
  waitSetAt?: number
  /** Delay (ms) passed to `setTimeout` when `wait` was armed. */
  waitDelay?: number
  /** Each ID two Macs gave that two pages still hold, and the path of the page that keeps it (YAZ-2677 S46): the index hands the ID out for that page only. */
  kept: Map<string, string>
  /** Each board's ID as its head holds it (YAZ-3943 4C), by path; a board with no ID is not here. Never cached: the build reads the heads again. */
  boards: Map<string, string>
  /** Each ID a board held before a two-Mac merge (YAZ-4071 7I, `formerIds`), to the ID it holds now; read with `boards`. */
  formerIds: Map<string, string>
  /** Reverse index of `formerIds` (current ID → set of former IDs) so `getIndex` is O(boards) instead of O(boards × formerIds) (YAZ-6027). */
  formerByCurrent: Map<string, Set<string>>
  /** Monotonic mutation counter for `snapshot` caching (YAZ-6027). */
  version: number
  /** Last built `IndexResponse` snapshot, reused when `version`, `ids`, `letters`, `saved`, and `unfinished` match. */
  snapshot?: {
    version: number
    ids: boolean
    lettersKey: string
    saved: boolean
    unfinished: boolean
    response: IndexResponse
  }
  /**
   * Which folders answer for their own IDs (YAZ-4922 🔒 D1, `idsOwnedBy`), as read for what the index SHOWS: the counts
   * of the box and of Settings. Cleared when a folder comes or goes and when the app writes an `ids.json`. A write
   * (the sweep, a change of letters) never reads it: each of its passes reads the folders again.
   */
  answers: Map<string, Promise<boolean>>
  /** Recent unlinked markdown pages with a Page ID, keyed by canonical ID (YAZ-6438). */
  recentPageUnlinksById: Map<string, RecentPath>
  /** Recent added markdown page paths with timestamps for add-then-unlink matching (YAZ-6438). */
  recentPageAdds: Map<string, { at: number }>
  /** Recent unlinked non-ID markdown pages, keyed by `size:mtime` (YAZ-6438). */
  recentNonIdUnlinks: Map<string, RecentNonIdGroup>
  /** Recent added non-ID markdown pages, keyed by `size:mtime` for add-then-unlink matching (YAZ-6438). */
  recentNonIdAdds: Map<string, RecentNonIdGroup>
  /** Recent unlinked boards with a Board ID, keyed by canonical ID (YAZ-6438). */
  recentBoardUnlinks: Map<string, RecentPath>
  /** Recent added board paths with timestamps for add-then-unlink matching (YAZ-6438). */
  recentBoardAdds: Map<string, { at: number }>
}

interface RecentPath {
  path: string
  at: number
}

interface RecentNonIdGroup {
  paths: Set<string>
  at: number
}

const DEFAULT_IDLE_MS = 10 * 60 * 1000
/** Wall-clock overrun past a wait timer's expected fire time that signals OS sleep or clock jump (YAZ-6828). */
const WAKE_JUMP_THRESHOLD_MS = 30 * 1000
/** Window within which an unlink+add (or add+unlink) pair counts as an external rename (YAZ-6438). */
const EXTERNAL_RENAME_WINDOW_MS = 5_000
/** Maximum entries kept in each recent unlink/add map per live index. */
const EXTERNAL_RENAME_MAX_ENTRIES = 256

const statKey = (size: number, mtime: number): string => `${size}:${mtime}`

function pruneRecent<V extends { at: number }>(map: Map<string, V>, now: number): void {
  for (const [key, value] of map) if (now - value.at > EXTERNAL_RENAME_WINDOW_MS) map.delete(key)
}

function setBounded<V extends { at: number }>(map: Map<string, V>, key: string, value: V, now: number): void {
  pruneRecent(map, now)
  if (map.has(key)) map.delete(key)
  while (map.size >= EXTERNAL_RENAME_MAX_ENTRIES) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
  map.set(key, value)
}

function recordNonId(map: Map<string, RecentNonIdGroup>, key: string, filePath: string, now: number): void {
  pruneRecent(map, now)
  const existing = map.get(key)
  if (existing !== undefined) {
    existing.paths.add(filePath)
    existing.at = now
    map.delete(key)
    map.set(key, existing)
    return
  }
  setBounded(map, key, { paths: new Set([filePath]), at: now }, now)
}

function matchAddedPage(root: string, entry: Entry, record: IndexRecord, now: number): void {
  if (isFolderSettingsPath(record.path) || isSyncConflictCopy(record.path)) return
  if (record.id !== undefined) {
    const key = canonicalPageId(record.id)
    pruneRecent(entry.recentPageUnlinksById, now)
    const unlinked = entry.recentPageUnlinksById.get(key)
    if (unlinked !== undefined && unlinked.path !== record.path) {
      entry.recentPageUnlinksById.delete(key)
      externalRenamed?.(root, unlinked.path, record.path)
      return
    }
    setBounded(entry.recentPageAdds, record.path, { at: now }, now)
    return
  }
  const key = statKey(record.size, record.mtime)
  pruneRecent(entry.recentNonIdUnlinks, now)
  const unlinked = entry.recentNonIdUnlinks.get(key)
  if (unlinked !== undefined) {
    if (unlinked.paths.size === 1) {
      const [oldPath] = unlinked.paths
      if (oldPath !== undefined && oldPath !== record.path) {
        entry.recentNonIdUnlinks.delete(key)
        externalRenamed?.(root, oldPath, record.path)
        return
      }
    }
    return
  }
  recordNonId(entry.recentNonIdAdds, key, record.path, now)
}

function matchUnlinkedPage(root: string, entry: Entry, prev: IndexRecord, now: number): void {
  if (isFolderSettingsPath(prev.path) || isSyncConflictCopy(prev.path)) return
  if (prev.id !== undefined) {
    const key = canonicalPageId(prev.id)
    pruneRecent(entry.recentPageAdds, now)
    for (const [addedPath] of entry.recentPageAdds) {
      if (addedPath === prev.path) continue
      const candidate = entry.records.get(addedPath)
      if (candidate?.id !== undefined && canonicalPageId(candidate.id) === key) {
        entry.recentPageAdds.delete(addedPath)
        externalRenamed?.(root, prev.path, addedPath)
        return
      }
    }
    setBounded(entry.recentPageUnlinksById, key, { path: prev.path, at: now }, now)
    return
  }
  const key = statKey(prev.size, prev.mtime)
  pruneRecent(entry.recentNonIdAdds, now)
  pruneRecent(entry.recentNonIdUnlinks, now)
  const added = entry.recentNonIdAdds.get(key)
  if (added !== undefined && !entry.recentNonIdUnlinks.has(key)) {
    if (added.paths.size === 1) {
      const [newPath] = added.paths
      const candidate = newPath === undefined ? undefined : entry.records.get(newPath)
      if (newPath !== undefined && newPath !== prev.path && candidate !== undefined && candidate.id === undefined) {
        entry.recentNonIdAdds.delete(key)
        externalRenamed?.(root, prev.path, newPath)
        return
      }
    }
  }
  recordNonId(entry.recentNonIdUnlinks, key, prev.path, now)
}

function matchAddedBoard(root: string, entry: Entry, file: string, id: string, now: number): void {
  if (isSyncConflictCopy(file)) return
  const key = canonicalPageId(id)
  pruneRecent(entry.recentBoardUnlinks, now)
  const unlinked = entry.recentBoardUnlinks.get(key)
  if (unlinked !== undefined && unlinked.path !== file) {
    entry.recentBoardUnlinks.delete(key)
    externalRenamed?.(root, unlinked.path, file)
    return
  }
  setBounded(entry.recentBoardAdds, file, { at: now }, now)
}

function matchUnlinkedBoard(root: string, entry: Entry, file: string, id: string, now: number): void {
  if (isSyncConflictCopy(file)) return
  const key = canonicalPageId(id)
  entry.recentBoardAdds.delete(file)
  pruneRecent(entry.recentBoardAdds, now)
  for (const [addedPath] of entry.recentBoardAdds) {
    if (addedPath === file) continue
    const candidateId = entry.boards.get(addedPath)
    if (candidateId !== undefined && canonicalPageId(candidateId) === key) {
      entry.recentBoardAdds.delete(addedPath)
      externalRenamed?.(root, file, addedPath)
      return
    }
  }
  setBounded(entry.recentBoardUnlinks, key, { path: file, at: now }, now)
}

/** One live index per root, kept fresh by the shared watcher; dropped after `idleMs` without a `getIndex`. */
const entries = new Map<string, Entry>()
/** First-call scans in flight, so concurrent callers share one walk. */
const pending = new Map<string, Promise<Entry>>()
let idleMs = DEFAULT_IDLE_MS

function onEvent(root: string, entry: Entry, ev: WatchEvent): void {
  switch (ev.type) {
    case 'add':
    case 'change': {
      if (isDrawing(ev.path)) {
        const read = readBoard(root, entry, ev.path, ev.type === 'add').finally(() => entry.inFlight.delete(read))
        entry.inFlight.add(read)
        return
      }
      if (!isMarkdown(ev.path)) return
      const isAdd = ev.type === 'add'
      const hadRecord = entry.records.has(ev.path)
      const held = entry.records.get(ev.path)?.id
      const scan = scanFile(root, ev.path)
        .then(
          (record) => {
            entry.records.set(ev.path, record)
            entry.version++
            const now = Date.now()
            // The diary pages each link to an ID this Mac made, with the time (YAZ-2677 R27).
            if (entry.ids) see(root, record, now)
            if (isAdd && !hadRecord) matchAddedPage(root, entry, record, now)
            // Every other indexed page is known to hold what it holds; this one, what it held before.
            void sweep(root, entry, [record], (p) => (p === ev.path ? held : entry.records.get(p)?.id))
          },
          () => {
            if (entry.records.delete(ev.path)) entry.version++
          },
        )
        .finally(() => {
          entry.inFlight.delete(scan)
          schedulePersist(root, entry.records)
        })
      entry.inFlight.add(scan)
      return
    }
    case 'addDir':
      entry.dirs.push(ev.path)
      entry.answers.clear()
      entry.version++
      // A folder that appears is given its settings file, and so its id (D13).
      void sweep(root, entry, [], (p) => entry.records.get(p)?.id, [ev.path])
      return
    case 'unlink': {
      const now = Date.now()
      const prevBoardId = entry.boards.get(ev.path)
      if (entry.boards.delete(ev.path)) {
        entry.version++
        boardsChanged?.(root)
        if (prevBoardId !== undefined) matchUnlinkedBoard(root, entry, ev.path, prevBoardId, now)
      }
      const prevRecord = entry.records.get(ev.path)
      const id = isFolderSettingsPath(ev.path) ? prevRecord?.id : undefined
      if (entry.records.delete(ev.path)) {
        entry.version++
        entry.recentPageAdds.delete(ev.path)
        if (prevRecord !== undefined) matchUnlinkedPage(root, entry, prevRecord, now)
      }
      entry.waits.delete(ev.path)
      for (const key of entry.cardWaits.keys()) if (key.startsWith(`${ev.path}\n`)) entry.cardWaits.delete(key)
      schedulePersist(root, entry.records)
      if (id !== undefined && !isTransientReadOnlyRoot?.(root)) void restoreFolderId(root, ev.path, id)
      return
    }
    case 'unlinkDir': {
      entry.answers.clear()
      entry.version++
      const prefix = ev.path + path.sep
      for (const p of entry.records.keys()) if (p.startsWith(prefix)) entry.records.delete(p)
      for (const p of entry.waits.keys()) if (p.startsWith(prefix)) entry.waits.delete(p)
      for (const key of entry.cardWaits.keys()) if (key.startsWith(prefix)) entry.cardWaits.delete(key)
      // The windows read the index again for a folder that went (`useIndex`): its boards go with it, with no word.
      for (const p of entry.boards.keys()) if (p.startsWith(prefix)) entry.boards.delete(p)
      for (const p of entry.recentPageAdds.keys()) if (p.startsWith(prefix)) entry.recentPageAdds.delete(p)
      for (const p of entry.recentBoardAdds.keys()) if (p.startsWith(prefix)) entry.recentBoardAdds.delete(p)
      entry.dirs = entry.dirs.filter((dir) => dir !== ev.path && !dir.startsWith(prefix))
      schedulePersist(root, entry.records)
      return
    }
    default:
      return
  }
}

/** A board's ID off its head (YAZ-3943 4C): only the first 1 KB is read. Undefined for none, and for a file that is gone. `was`: its `formerIds` (YAZ-4071 7I). */
type BoardIds = { id: string | undefined; was: string[] }
const boardIdAt = (file: string): Promise<BoardIds> =>
  readBoardHead(file).then(
    (head) => ({ id: boardIdOf(head?.block), was: formerBoardIdsOf(head?.block) }),
    () => ({ id: undefined, was: [] }),
  )

/** Takes the IDs a board held before (YAZ-4071 7I); true when one is new to the index. */
function learnFormer(entry: Entry, { id, was }: BoardIds): boolean {
  let learned = false
  if (id !== undefined)
    for (const w of was.map(canonicalPageId)) {
      const prev = entry.formerIds.get(w)
      if (prev === id) continue
      if (prev !== undefined) entry.formerByCurrent.get(prev)?.delete(w)
      entry.formerIds.set(w, id)
      let set = entry.formerByCurrent.get(id)
      if (set === undefined) entry.formerByCurrent.set(id, (set = new Set()))
      set.add(w)
      learned = true
    }
  return learned
}

/** The IDs of `boards`, in order, with at most SCAN_CONCURRENCY heads open (YAZ-4074 6A item 19: all at once hit EMFILE, read as "no ID"). */
async function boardIdsAt(boards: readonly string[]): Promise<BoardIds[]> {
  const ids: BoardIds[] = []
  let next = 0
  const worker = async () => {
    while (next < boards.length) {
      const i = next++
      ids[i] = await boardIdAt(boards[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, boards.length) }, worker))
  return ids
}

/** The board at `file` as its head says now; the windows hear of a change of its ID (`onBoardIds`). */
async function readBoard(root: string, entry: Entry, file: string, isAdd = false): Promise<void> {
  if (isSyncConflictCopy(file)) {
    if (entry.boards.delete(file)) {
      entry.version++
      boardsChanged?.(root)
    }
    return
  }
  const prevId = entry.boards.get(file)
  const ids = await boardIdAt(file)
  const { id } = ids
  if (!learnFormer(entry, ids) && prevId === id) return
  if (id === undefined) entry.boards.delete(file)
  else entry.boards.set(file, id)
  entry.version++
  boardsChanged?.(root)
  if (isAdd && prevId === undefined && id !== undefined) matchAddedBoard(root, entry, file, id, Date.now())
}

/**
 * Hears that the boards with an ID changed in the vault at `root` (YAZ-3943 4C): a board took one, or one with an ID came,
 * went or moved. A board is no page, so the windows do not read the index again for its events: the bridge tells them.
 */
let boardsChanged: ((root: string) => void) | undefined

/** One listener, set by the bridge at startup. */
export function onBoardIds(listener: ((root: string) => void) | undefined): void {
  boardsChanged = listener
}

/**
 * TWO BOARDS WITH ONE ID (YAZ-4129 6B3): a Finder copy of a board keeps the board's ID. The board that keeps it is the one
 * with the oldest `createdAt`; between equal ones (a copy has its original's block), the one the index knew first: at a
 * cold start, the first in path order, as for pages (`idSweep.ts`). The other one gets a new ID on its next save
 * (`fs/drawing.ts`), never on an open (4C). Only boards that share an ID cost a head read here.
 */
async function boardKeepers(entry: Entry): Promise<Map<string, string>> {
  const holders = new Map<string, string[]>()
  for (const [p, id] of entry.boards) {
    if (isSyncConflictCopy(p)) continue
    const paths = holders.get(id)
    if (paths === undefined) holders.set(id, [p])
    else paths.push(p)
  }
  const keepers = new Map<string, string>()
  for (const [id, paths] of holders) keepers.set(id, paths.length === 1 ? paths[0]! : await oldestBoard(paths))
  return keepers
}

/** Of `paths` in the order the index knew them, the board with the oldest `createdAt`; the first one when they are equal. */
async function oldestBoard(paths: readonly string[]): Promise<string> {
  const born = await Promise.all(paths.map((p) => readBoardHead(p).then((head) => (isRecord(head?.block) && isFiniteNumber(head.block.createdAt) ? head.block.createdAt : Infinity), () => Infinity)))
  let best = 0
  for (let i = 1; i < paths.length; i++) if (born[i]! < born[best]!) best = i
  return paths[best]!
}

/** The board of the live index at `root` that keeps `id` (YAZ-4129 6B3), or undefined when no index of `root` knows it. */
export async function boardIdKeeper(root: string, id: string): Promise<string | undefined> {
  const entry = entries.get(root)
  if (entry === undefined) return undefined
  const paths = [...entry.boards].flatMap(([p, held]) => (held === id && !isSyncConflictCopy(p) ? [p] : []))
  return paths.length <= 1 ? paths[0] : oldestBoard(paths)
}

/** The ID a save just gave the board at `file` (YAZ-3943 4C), taken by each live index AT ONCE: the watcher's echo comes later. */
export function indexBoard(file: string, id: string): void {
  if (isSyncConflictCopy(file)) return
  for (const [root, entry] of entries) {
    if (!inside(root, file) || entry.boards.get(file) === id) continue
    entry.boards.set(file, id)
    entry.version++
    boardsChanged?.(root)
  }
}

/** Hears each clash this Mac fixed (YAZ-2677 S45): the bridge shows `notice` in the vault's windows, and a file that took a new name is repaired like any rename. */
type FixListener = (root: string, fixes: readonly ClashFix[], notice: string | null) => void
let fixed: FixListener | undefined

/** One listener, set by the bridge at startup. `notice` is null when the caller tells the result itself ("Check for duplicates"). */
export function onIdFixes(listener: FixListener | undefined): void {
  fixed = listener
}

/** Hears each external file rename detected by the live watcher (YAZ-6438): the bridge runs `afterRename`. */
type ExternalRenameListener = (root: string, oldPath: string, newPath: string) => void
let externalRenamed: ExternalRenameListener | undefined

/** One listener, set by the bridge at startup. */
export function onExternalRename(listener: ExternalRenameListener | undefined): void {
  externalRenamed = listener
}

/** Hears each cold-start reconcile diff (`cacheStatus === 'hit'`, YAZ-6501): keeps `vaultIndex` decoupled from `store`. */
type ColdStartDiffListener = (diff: ColdStartDiff) => void
let coldStartDiffListener: ColdStartDiffListener | undefined

/** One listener, set at startup (`registerExternalEdits`). */
export function onColdStartDiff(listener: ColdStartDiffListener | undefined): void {
  coldStartDiffListener = listener
}

let isTransientReadOnlyRoot: ((root: string) => boolean) | undefined

/** One checker, set by the bridge at startup: skips automatic ID sweeps and writes for transient read-only roots (YAZ-4502). */
export function setReadOnlyRootChecker(checker: ((root: string) => boolean) | undefined): void {
  isTransientReadOnlyRoot = checker
}

/**
 * A sweep the INDEX starts — a file arrived, the index was built, a yes arrived by the sync — and
 * so one whose numbers wait on a Mac that is not the vault's first (YAZ-2677 🔒 D8, R31). What the
 * USER asks for sweeps with no `waits` (`giveIdsNow`, `checkDuplicates`, R32).
 */
function sweep(
  root: string,
  entry: Entry,
  among: readonly IndexRecord[],
  knew: (path: string) => string | undefined,
  dirs: readonly string[] = [],
  over: readonly string[] = [],
  cardOver?: ReadonlySet<string>,
  firedAt?: number,
): Promise<void> {
  if (isTransientReadOnlyRoot?.(root)) return Promise.resolve()
  return sweepIds(root, entry.records, among, knew, dirs, { waits: entry.waits, indexed: () => Promise.all([...entry.inFlight]), cardWaits: entry.cardWaits, ...(cardOver !== undefined && { cardOver }) }).then((result) => {
    // Delete only entries whose deadline was already reached at `firedAt`: if a newly-synced count file increased
    // this Mac's rank mid-wait, `sweepIds` pushed `dueAt > firedAt` and the file stays queued cleanly (YAZ-6828).
    if (firedAt !== undefined) {
      for (const file of over) {
        const wait = entry.waits.get(file)
        if (wait !== undefined && wait.dueAt <= firedAt) entry.waits.delete(file)
      }
      if (cardOver !== undefined) {
        for (const key of cardOver) {
          if (!entry.waits.has(cardWaitFile(key))) entry.cardWaits.delete(key)
        }
      }
    }
    armWait(root, entry)
    report(root, entry, result, true)
  })
}

/** What a sweep found about two pages with one ID goes to the index (which page the ID opens meanwhile, S46) and to the bridge (S45). */
function report(root: string, entry: Entry, { fixes, kept }: SweepResult, notice: boolean): void {
  let changed = false
  for (const [id, keeper] of kept) {
    if (entry.kept.get(id) !== keeper) {
      entry.kept.set(id, keeper)
      changed = true
    }
  }
  for (const { id } of fixes) if (entry.kept.delete(id)) changed = true
  if (changed) entry.version++
  if (fixes.length > 0) fixed?.(root, fixes, notice ? fixNotice(fixes) : null)
}

/** Extracts the file path prefix from a `cardWaits` key (`<path>\n<id>`). */
const cardWaitFile = (key: string): string => key.slice(0, key.indexOf('\n'))

function clearWaitTimer(entry: Entry): void {
  if (entry.wait !== undefined) {
    clearTimeout(entry.wait)
    entry.wait = undefined
  }
  entry.waitAt = undefined
  entry.waitSetAt = undefined
  entry.waitDelay = undefined
}

/** Shifts all queued background ID waits forward on wake so Wi-Fi and sync pull before stamping (YAZ-6828). */
function deferWaitsForWake(root: string, entry: Entry, now: number): void {
  if (entry.waits.size === 0) return
  const floor = now + ID_WAIT_STEP_MS
  for (const [file, wait] of entry.waits) {
    entry.waits.set(file, { since: Math.max(wait.since, now), dueAt: Math.max(wait.dueAt, floor) })
  }
  clearWaitTimer(entry)
  armWait(root, entry)
}

/** Called from Electron's `powerMonitor.on('resume')` (and tests) so a waking Mac never stamps stale pre-sleep files immediately (YAZ-6828). */
export function notifyIndexWake(now = Date.now()): void {
  for (const [root, entry] of entries) deferWaitsForWake(root, entry, now)
}

/**
 * The vault's one timer (R34, updated for N-Mac deadlines & sleep-wake guard in YAZ-6828): set for the earliest due
 * file in `waits` or `cardWaits`, re-armed only if an earlier deadline arrives, and cleared when the index goes.
 */
function armWait(root: string, entry: Entry): void {
  if (entries.get(root) !== entry) return
  if (entry.waits.size === 0 && entry.cardWaits.size === 0) {
    clearWaitTimer(entry)
    return
  }
  let first = Infinity
  for (const { dueAt } of entry.waits.values()) first = Math.min(first, dueAt)
  for (const [key, since] of entry.cardWaits) {
    if (entry.waits.has(cardWaitFile(key))) continue
    first = Math.min(first, since + CARD_MOVE_WAIT_MS)
  }
  if (first === Infinity) {
    clearWaitTimer(entry)
    return
  }
  if (entry.wait !== undefined && entry.waitAt !== undefined && entry.waitAt <= first) return
  clearWaitTimer(entry)
  const setAt = Date.now()
  const delay = Math.max(0, first - setAt)
  entry.waitAt = first
  entry.waitSetAt = setAt
  entry.waitDelay = delay
  entry.wait = setTimeout(() => {
    const expectedAt = (entry.waitSetAt ?? setAt) + (entry.waitDelay ?? delay)
    entry.wait = undefined
    entry.waitAt = undefined
    entry.waitSetAt = undefined
    entry.waitDelay = undefined
    const firedAt = Date.now()
    // Wall-clock sleep/NTP jump fallback: if the timer woke far past its scheduled time, give sync a fresh grace window.
    if (entry.waits.size > 0 && firedAt - expectedAt > WAKE_JUMP_THRESHOLD_MS) {
      deferWaitsForWake(root, entry, firedAt)
      return
    }
    const due = [...entry.waits].filter(([, wait]) => firedAt >= wait.dueAt).map(([file]) => file)
    const cardOver = new Set(
      [...entry.cardWaits]
        .filter(([key, since]) => !entry.waits.has(cardWaitFile(key)) && firedAt - since >= CARD_MOVE_WAIT_MS)
        .map(([key]) => key),
    )
    const files = new Set([...due, ...[...cardOver].map(cardWaitFile)])
    const among = [...files].flatMap((file) => entry.records.get(file) ?? [])
    const dirs = due.filter((file) => isFolderSettingsPath(file) && !entry.records.has(file)).map((file) => path.dirname(file))
    void sweep(root, entry, among, (p) => entry.records.get(p)?.id, dirs, due, cardOver, firedAt)
  }, delay)
  entry.wait.unref()
}

// TOMBSTONE (⚡ YAZ-815, ruled by Yasin): `readTypes(root)` stood here — a per-`getIndex` read of
// `.obsidian/types.json`, whose assignments rode `IndexResponse.types` to a typing rung nothing
// ever fed. A foreign app's file is not our schema: `.yaseendocs/properties.json` is the vault's
// own, and this index no longer reads anything out of `.obsidian` at all. (It was never cached
// either — the payload is `{version, root, records}` — so there is nothing to invalidate and no
// CACHE_VERSION bump here.)

/**
 * What a yes would write (`IndexResponse.ask`, YAZ-2523 🔒 V2): a page with no id that can take
 * one, and a folder with no settings file or no id in the one it has. An id is one of the vault
 * with `letters` (YAZ-2677 R5): any other is another tool's, and a yes writes over it (R7).
 */
function wouldWrite(records: ReadonlyMap<string, IndexRecord>, dirs: readonly string[], letters: readonly string[]): NonNullable<IndexResponse['ask']> {
  const pages = [...records.values()].filter((r) => !isFolderSettingsPath(r.path) && !isSyncConflictCopy(r.path) && r.kind !== 'card' && vaultPageId(r.id, letters) === undefined && r.frontmatterError === undefined)
  const groups = idGroups(records.values())
  // The box offers to keep them (YAZ-4922 🔒 D2) when some group is not an ID of the vault yet: then a folder whose settings file holds a number ID keeps it too.
  const keeps = groups.some((group) => vaultPageId(numberId(group.letters, 1), letters) === undefined)
  return {
    pages: pages.length,
    folders: dirs.filter((dir) => {
      const id = records.get(path.join(dir, FOLDER_SETTINGS_FILE))?.id
      return vaultPageId(id, letters) === undefined && !(keeps && isNumberId(id))
    }).length,
    foreign: pages.filter((r) => r.properties[PAGE_ID_KEY] !== undefined).length,
    ...(keeps && { groups, bare: pages.filter((r) => r.id === undefined).length }),
  }
}

/** The number IDs `records` hold, by their letters as written (YAZ-4922 D2): the biggest group first, then by letters. */
function idGroups(records: Iterable<IndexRecord>): IdGroup[] {
  const counts = new Map<string, number>()
  for (const r of records) if (!isSyncConflictCopy(r.path) && isNumberId(r.id)) counts.set(r.id.slice(0, r.id.indexOf('-')), (counts.get(r.id.slice(0, r.id.indexOf('-'))) ?? 0) + 1)
  return [...counts].map(([letters, count]) => ({ letters, count })).sort((a, b) => b.count - a.count || (a.letters < b.letters ? -1 : 1))
}

/**
 * The records and folders of `entry` whose IDs are the vault's own (YAZ-4922 🔒 D1): a vault inside it keeps its
 * pages' IDs, so a yes of this vault would write nothing there. For what the index shows; the reads are kept in `answers`.
 */
async function ownPart(root: string, entry: Entry): Promise<{ records: Map<string, IndexRecord>; dirs: string[] }> {
  const mine = idsOwnedBy(root, entry.answers)
  const records = await ownOnly([...entry.records], ([p]) => mine(p))
  return { records: new Map(records), dirs: await ownOnly(entry.dirs, (dir) => mine(path.join(dir, FOLDER_SETTINGS_FILE))) }
}

async function build(root: string): Promise<Entry> {
  const dirs: string[] = []
  const entry: Entry = {
    records: new Map(),
    unsubscribe: () => undefined,
    inFlight: new Set(),
    dirs,
    ids: false,
    waits: new Map(),
    cardWaits: new Map(),
    kept: new Map(),
    boards: new Map(),
    formerIds: new Map(),
    formerByCurrent: new Map(),
    version: 1,
    answers: new Map(),
    recentPageUnlinksById: new Map(),
    recentPageAdds: new Map(),
    recentNonIdUnlinks: new Map(),
    recentNonIdAdds: new Map(),
    recentBoardUnlinks: new Map(),
    recentBoardAdds: new Map(),
  }
  const files: string[] = []
  const boards: string[] = []
  // Persistent cache (GRO-2223): loaded BEFORE subscribing, overlapped with the walk — the cache
  // lives in userData, never the vault, so the watcher ordering below does not apply to it, and
  // reading it early keeps the multi-MB read ahead of the watcher's initial walk that floods the
  // fs threadpool on subscribe.
  const [cached] = await Promise.all([loadIndexCache(root), fsCall(root, () => walk(root, files, dirs, boards))])
  // A corrupt cache is an anomaly worth one line (vaultConfig idiom); `miss` and
  // `version-mismatch` are expected states (first open / semantics bump) and stay silent.
  if (cached.status === 'corrupt') console.warn(`[index-cache] cache for ${root} is corrupt; ignoring it and rescanning`)
  // Subscribe before reading so a write that lands mid-scan is re-scanned rather than lost.
  entry.unsubscribe = subscribe(root, (ev) => onEvent(root, entry, ev))
  try {
    // Reuse records the D2 stat sweep validates, rescan the rest. Any cache failure comes back
    // as a non-hit load and reconcile degrades to today's full scan.
    // In path order: between two boards with one ID and one `createdAt`, the first one keeps it (6B3).
    // Sync conflict copies of boards never own board IDs or formerIds (YAZ-6828).
    const liveBoards = boards.filter((p) => !isSyncConflictCopy(p)).sort()
    const [{ records, diff }, ids] = await Promise.all([reconcile(root, files, cached), boardIdsAt(liveBoards)])
    liveBoards.forEach((file, i) => {
      if (ids[i]!.id !== undefined) entry.boards.set(file, ids[i]!.id!)
      learnFormer(entry, ids[i]!)
    })
    entry.records = records
    entry.coldDiff = diff
    if (diff.cacheStatus === 'hit') coldStartDiffListener?.(diff)
    const { letters, ...held } = await vaultIds(root)
    let answer = held.answer
    const own = await ownPart(root, entry)
    // A vault that already uses IDs carries over with no question (YAZ-2523 🔒 V11): some page holds
    // an id and a yes would write nothing, so yes is saved. One that cannot be written to stays
    // unanswered, and so does one whose `ids.json` is not valid JSON: it is not written over. Each
    // other key of the file stays (YAZ-2677 R10), and an answer that arrived meanwhile stands.
    const ask = wouldWrite(own.records, own.dirs, letters)
    if (answer === undefined && !isTransientReadOnlyRoot?.(root) && ask.pages === 0 && ask.folders === 0 && [...own.records.values()].some((r) => !isFolderSettingsPath(r.path) && !isSyncConflictCopy(r.path) && vaultPageId(r.id, letters) !== undefined)) {
      let now: boolean | undefined
      answer = await saveIds(root, (config) => ((now = idsAnswer(config)) === undefined ? { ...config, enabled: true } : undefined)).then(
        () => now ?? true,
        () => undefined,
      )
    }
    entry.ids = answer === true
    // The diary sees each link the index holds (YAZ-2677 R27): one it saw before keeps its time.
    const now = Date.now()
    if (entry.ids) for (const r of records.values()) see(root, r, now)
  } catch (err) {
    entry.unsubscribe()
    throw err
  }
  entries.set(root, entry)
  // Not awaited: a vault of id-less pages must not hold up its first index (YAZ-2293 D3).
  void sweep(root, entry, [...entry.records.values()], (p) => cached.records?.get(p)?.id, dirs)
  schedulePersist(root, entry.records)
  return entry
}

function evict(root: string): void {
  const entry = entries.get(root)
  if (entry === undefined) return
  clearTimeout(entry.idle)
  // The wait goes with the index (YAZ-2677 R34): the next index of the vault starts it again (S66).
  clearWaitTimer(entry)
  entry.waits.clear()
  entry.cardWaits.clear()
  entry.recentPageUnlinksById.clear()
  entry.recentPageAdds.clear()
  entry.recentNonIdUnlinks.clear()
  entry.recentNonIdAdds.clear()
  entry.recentBoardUnlinks.clear()
  entry.recentBoardAdds.clear()
  // Flush-ish: one last persist so an evicted index leaves a fresh cache behind (GRO-2223).
  schedulePersist(root, entry.records)
  entry.unsubscribe()
  entries.delete(root)
}

function touch(root: string, entry: Entry): void {
  clearTimeout(entry.idle)
  // An index with a file that waits for its number is kept until the wait is over (YAZ-2677 R34): evicted, the wait would start again and never end.
  entry.idle = setTimeout(() => (entry.wait === undefined ? evict(root) : touch(root, entry)), idleMs)
  entry.idle.unref()
}

/**
 * Index of every markdown page under `root` (GRO-2128). The first call walks the tree and
 * subscribes to the root's watcher; later calls return the live map (sorted by path) with a
 * fresh `generatedAt`. Transport-agnostic: no HTTP here — the Desktop bridge calls this directly.
 */
export async function getIndex(root: string): Promise<IndexResponse> {
  const entry = await liveEntry(root)
  // The vault's kind is applied HERE, where the index is handed out (YAZ-2523 🔒 V5): the live
  // records hold what is in the files, whatever the answer was when they were read. So are its
  // letters (YAZ-2677 R5): they, too, can change after a record was read.
  const { answer, letters, saved } = await vaultIds(root)
  const ids = answer === true
  if (ids && !entry.ids) sweepIndexed(root)
  entry.ids = ids
  const unfinished = ids ? await planLeft(root) : false
  const lettersKey = letters.join('\0')
  const version = entry.version
  const cached = entry.snapshot
  if (cached !== undefined && cached.version === version && cached.ids === ids && cached.lettersKey === lettersKey && cached.saved === saved && cached.unfinished === unfinished) {
    return { ...cached.response, generatedAt: Date.now() }
  }
  const sorted = [...entry.records.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  // One map holds pages and folder settings files alike; the file name tells them apart (YAZ-2290 D8).
  const records: IndexRecord[] = []
  const folders: IndexRecord[] = []
  const current = `${letters[0]}-`
  const kept = keptIds(entry, letters)
  for (const r of sorted) {
    const projected = isSyncConflictCopy(r.path) ? plainConflictRecord(r) : ids ? owned(r, letters, current, kept) : plain(r)
    ;(isFolderSettingsPath(r.path) ? folders : records).push(projected)
  }
  // `ask` goes out while the answer is not yes (YAZ-2677 🔒 D2): the box in Settings shows the counts for a vault that said no too,
  // and asks for the letters the vault's file already holds (S9).
  let response: IndexResponse
  if (!ids) {
    const own = await ownPart(root, entry)
    response = { root, records, folders, generatedAt: Date.now(), ids, ask: { ...wouldWrite(own.records, own.dirs, letters), ...(saved && { letters: letters[0] }) } }
  } else {
    // A board's ID goes out as a page's does (R5): with the current letters, and not at all when it is another vault's.
    // An ID two boards hold goes out for its keeper alone (YAZ-4129 6B3), so `[[ID]]` opens that board.
    // The IDs it held before a two-Mac merge go out with it (YAZ-4071 7I): a link to one still opens it.
    const keepers = await boardKeepers(entry)
    const boards = [...entry.boards]
      .flatMap(([p, held]) => {
        const id = vaultPageId(held, letters)
        if (id === undefined || keepers.get(held) !== p) return []
        const rawWas = entry.formerByCurrent.get(held)
        const was = rawWas === undefined ? [] : [...new Set([...rawWas].flatMap((w) => vaultPageId(w, letters) ?? []))].sort()
        return [{ path: p, id, ...(was.length > 0 && { was }) }]
      })
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    response = { root, records, folders, generatedAt: Date.now(), ids, letters, boards, ...(unfinished && { unfinished: true as const }) }
  }
  // Only cache when no mutation landed during the awaits above (avoids stamping stale data with a newer version).
  if (entry.version === version) entry.snapshot = { version, ids, lettersKey, saved, unfinished, response }
  return response
}

/** `p` is under `root` (a vault is never its own record). */
const inside = (root: string, p: string): boolean => p.startsWith(root + path.sep)

/**
 * An in-app move (`fs:rename`, and the `moveEntry` of a paste and an import), taken by each live
 * index AT ONCE (YAZ-3258): the next `getIndex` holds the new paths, so the next move of a gesture
 * and a quick ⌘Z read them (S3, S33). The watcher's echo comes later (0.3–4 s on NFS,
 * docs/DEVELOPMENT.md) and scans the same files again, which changes nothing; only the echo runs the
 * ID sweep and the diary, and keeps the list of folders, as for any add.
 * A page is scanned at its new path: a rename can change its name, and so its title. A folder's pages
 * keep their records with the new path and folder, as a move changes no byte of them; a folder's
 * settings file is scanned, because the folder's name is its title. A folder that comes from outside
 * every live index is walked. Never throws.
 */
export async function indexMoved(oldPath: string, newPath: string, kind: 'file' | 'dir'): Promise<void> {
  const live = [...entries].filter(([root]) => inside(root, oldPath) || inside(root, newPath))
  // A scan the watcher started lands first, so it cannot put back a path this takes away.
  await Promise.all(live.map(([, entry]) => Promise.all([...entry.inFlight])))
  const moved = new Map<string, IndexRecord>()
  // A board keeps its ID in a move (YAZ-3943 4C): the bytes are the same. One from outside every live index is read by the echo.
  const boards = new Map<string, string>()
  for (const [, entry] of live) {
    for (const [p, r] of entry.records) {
      if (p !== oldPath && !p.startsWith(oldPath + path.sep)) continue
      moved.set(p, r)
      entry.records.delete(p)
    }
    for (const [p, id] of entry.boards) {
      if (p !== oldPath && !p.startsWith(oldPath + path.sep)) continue
      boards.set(p, id)
      entry.boards.delete(p)
    }
  }
  for (const [root, entry] of live) {
    if (boards.size > 0) {
      if (inside(root, newPath)) for (const [p, id] of boards) entry.boards.set(newPath + p.slice(oldPath.length), id)
      boardsChanged?.(root)
    }
    if (inside(root, newPath)) {
      const scan = (p: string): Promise<void> => scanFile(root, p).then((r) => void entry.records.set(p, r), () => undefined)
      if (kind === 'file') {
        if (isMarkdown(newPath)) await scan(newPath)
      } else if (moved.size === 0) {
        const files: string[] = []
        await walk(newPath, files).catch(() => undefined)
        await Promise.all(files.map(scan))
      } else {
        for (const [p, r] of moved) {
          const to = newPath + p.slice(oldPath.length)
          if (r.name === FOLDER_SETTINGS_FILE) await scan(to)
          else entry.records.set(to, { ...r, path: to, folder: path.relative(root, path.dirname(to)).split(path.sep).join('/') })
        }
      }
    }
    entry.version++
    schedulePersist(root, entry.records)
  }
}

/**
 * A tidy-up write the app made itself (`FileWriteRequest.quiet`: a link rewrite, a folder's values),
 * taken by each live index AT ONCE, as a move is (`indexMoved`): a quick ⌘Z finds the page whose link
 * the move rewrote (S33). An edit the user made waits for the watcher: its echo tells the ID sweep the
 * ID the page held before the edit (YAZ-2293 D4), and a scan here would hide it. Never throws.
 */
export async function indexWrote(p: string): Promise<void> {
  if (!isMarkdown(p)) return
  for (const [root, entry] of entries) {
    if (!inside(root, p)) continue
    await Promise.all([...entry.inFlight])
    await scanFile(root, p).then((r) => {
      entry.records.set(p, r)
      entry.version++
    }, () => undefined)
    schedulePersist(root, entry.records)
  }
}

/** The live index of `root`: built on the first call, with each scan the watcher has started already in it. */
async function liveEntry(root: string): Promise<Entry> {
  let entry = entries.get(root)
  if (entry === undefined) {
    let scan = pending.get(root)
    if (scan === undefined) {
      scan = build(root).finally(() => pending.delete(root))
      pending.set(root, scan)
    }
    entry = await scan
  }
  touch(root, entry)
  // Drain scans the watcher has already started: a create that beat this call is in this snapshot,
  // never invisible until the next fs event (YAZ-986) — the live twin of awaiting the first build.
  if (entry.inFlight.size > 0) await Promise.all([...entry.inFlight])
  return entry
}

// The door's answer to "what is the highest number in this vault?" (YAZ-2677 R16) comes from the
// live records, in memory: a new page reads no file for it. Also a number a page held by hand (S37).
highestFrom(async (root, letters) => highestNumber((await liveEntry(root)).records.values(), letters))
// A vault inside this one counts above this one's pages (YAZ-4922 D1, gap 3): only an index already held is asked.
seenFrom((root, letters) => {
  const entry = entries.get(root)
  return entry === undefined ? undefined : highestNumber(entry.records.values(), letters)
})

/**
 * A record as a vault that does not use IDs hands it out (YAZ-2523 🔒 V12): no id, its file name as its title. `id` and `title` stay among its properties.
 * No cards either (YAZ-4946 D8: only a vault that gives IDs has cards): a ```` ```card ```` block there is a code block.
 */
function plain({ id: _id, cards: _cards, ...r }: IndexRecord): IndexRecord {
  r.title = fileTitle(r)
  return r
}

/**
 * A record as the vault with `letters` hands it out (YAZ-2677 R5): its id as an ID of THIS vault.
 * One with the letters the vault had before goes out with the `current` ones, so every link and
 * lookup finds it by one spelling; one with any other letters is another tool's `id` and goes out
 * as none (R7). The record itself, untouched, in every other case — almost all of them.
 *
 * An ID two Macs gave, while two pages still hold it (`kept`, YAZ-2677 S46): only the page that
 * keeps it goes out with it, so a link by that ID opens the keeper on every Mac until the one Mac
 * that must fix it has run. The other page goes out as a page that has no id yet.
 */
function owned(r: IndexRecord, letters: readonly string[], current: string, kept: ReadonlyMap<string, string>): IndexRecord {
  if (r.id === undefined) return r
  const id = r.id.startsWith(current) ? r.id : vaultPageId(r.id, letters)
  if (id === r.id && kept.size === 0) return r
  const keeper = id === undefined ? undefined : kept.get(id)
  if (id === r.id && (keeper === undefined || keeper === r.path)) return r
  const { id: _id, ...rest } = r
  return id === undefined || (keeper !== undefined && keeper !== r.path) ? rest : { ...rest, id }
}

/** `entry.kept` without each ID whose keeper holds it no more: that clash is over, or its keeper moved, and the ID goes out as the files hold it. */
function keptIds(entry: Entry, letters: readonly string[]): ReadonlyMap<string, string> {
  for (const [id, keeper] of entry.kept) if (vaultPageId(entry.records.get(keeper)?.id, letters) !== id) entry.kept.delete(id)
  return entry.kept
}

/**
 * Sweeps every page the live index holds for `root`, and every folder there now — for a vault that
 * said yes after its index was built (YAZ-2523 🔒 V4). A yes that arrived by the sync, or from
 * another window: the numbers wait where this Mac is not the vault's first (YAZ-2677 S65).
 */
function sweepIndexed(root: string): void {
  const entry = entries.get(root)
  if (entry === undefined) return
  const now = Date.now()
  for (const r of entry.records.values()) see(root, r, now)
  const dirs: string[] = []
  const all = (): Promise<void> => sweep(root, entry, [...entry.records.values()], (p) => entry.records.get(p)?.id, dirs)
  void walk(root, [], dirs).then(all, all)
}

/**
 * The switch in Settings (YAZ-2677 🔒 D2, R10, R12): the vault's answer goes into its `ids.json`,
 * and with a yes its ID letters, in capitals. Every key the save does not change stays — `letters`
 * and `was` most of all. A file that is not valid JSON is not written over (`INVALID_CONFIG`).
 * The index refetches off the write, as off any change of the file.
 */
export async function saveIdsAnswer(root: unknown, enabled: unknown, letters?: unknown): Promise<boolean> {
  const r = requireAbsPath(root, 'root')
  if (typeof enabled !== 'boolean') throw new BridgeFailure('BAD_REQUEST', "'enabled' must be true or false")
  if (letters !== undefined && (typeof letters !== 'string' || !isIdLetters(letters))) throw new BridgeFailure('BAD_REQUEST', "'letters' must be 2 to 5 letters")
  // A yes with letters keeps the IDs the pages already hold (YAZ-4922 🔒 D2): their groups, counted where it is asked.
  const groups = enabled && letters !== undefined ? idGroups((await ownPart(r, await liveEntry(r))).records.values()) : []
  let moved = false
  await saveIds(r, (config) => {
    if (letters === undefined || !enabled) return { ...config, enabled, ...(letters !== undefined && { letters: letters.toUpperCase() }) }
    const next = keepGroups(config, path.basename(r), groups, letters.toUpperCase())
    moved = next.moved
    return { ...config, enabled, ...next.config }
  })
  return moved
}

/**
 * GIVE IDS, KEEPING THE IDS THAT ARE THERE (YAZ-4922 🔒 D2, gap 1): the keys of `ids.json` for a yes with the letters
 * `to`, where the pages hold number IDs in `groups` (`idGroups`, the biggest first). Where no group is new to the
 * vault, only `letters` changes: the box as it always was.
 *  - `to` are the letters of a group: that group is the vault's, as it is. 0 pages change.
 *  - Other letters: the biggest group MOVES to them (`moved`): its letters go into `was`, and "Change letters"
 *    (`reletter`) then moves its numbers, links and file names. The number of each page stays.
 *  - Each other group is KEPT (`kept`, `KEPT_MARK`): its IDs stay as they are, and none gets a fresh number.
 * A page with no ID is the only one the sweep gives a number.
 */
function keepGroups(config: Record<string, unknown>, vaultName: string, groups: readonly IdGroup[], to: string): { config: Record<string, unknown>; moved: boolean } {
  const held = idLettersOf(config, vaultName).letters
  const fresh = groups.filter((group) => vaultPageId(numberId(group.letters, 1), held) === undefined)
  if (fresh.length === 0) return { config: { letters: to }, moved: false }
  const main = groups.some((group) => group.letters === to) ? to : groups[0].letters
  const moved = main !== to
  const was = [...new Set([...(Array.isArray(config.was) ? config.was.filter((entry): entry is string => isIdLetters(entry)).map((entry) => entry.toUpperCase()) : []), ...(moved ? [main] : [])])].filter((entry) => entry !== to)
  const kept = [...new Set([...(Array.isArray(config.kept) ? config.kept.filter((entry): entry is string => isIdLetters(entry)).map((entry) => entry.toUpperCase()) : []), ...groups.map((group) => group.letters)])].filter((entry) => entry !== main && entry !== to && !was.includes(entry))
  return { config: { letters: to, ...(was.length > 0 && { was }), ...(kept.length > 0 && { kept }) }, moved }
}

/**
 * "Give IDs" from the box in Settings (YAZ-2677 R32, S64; YAZ-4922 🔒 D2): the answer and the letters are saved,
 * keeping the IDs the pages hold (`keepGroups`). Where the biggest group takes other letters, its numbers, links and
 * file names follow first (`changeLetters` with the letters the vault has now). Then every page with no ID is given
 * its number on this Mac (`giveIdsNow`). `renamed` hears each file that took a new name, as "Change letters" does.
 */
export async function turnIdsOn(root: string, letters: string, renamed?: Renamed): Promise<void> {
  if (await saveIdsAnswer(root, true, letters)) await changeLetters(root, letters, renamed).catch(() => undefined)
  await giveIdsNow(root)
}

/**
 * A change of `ids.json` by the app (`changeIds`, the ONE write of that file), written as the app writes a vault's config: each window of the vault hears of it at once.
 * A folder that answers now is a vault inside each vault around it (YAZ-4922 D1): what their indexes show is read again.
 */
const saveIds = (r: string, change: (config: Record<string, unknown>) => Record<string, unknown> | undefined): Promise<void> =>
  changeIds(r, change, async (config) => {
    await writeConfig(r, IDS_FILE, config)
    for (const entry of entries.values()) {
      entry.answers.clear()
      entry.version++
    }
  })

/** The live index of a vault that uses IDs, and its letters; refused for any other. */
async function idsVault(root: unknown): Promise<{ r: string; entry: Entry; letters: string[]; saved: boolean }> {
  const r = requireAbsPath(root, 'root')
  const entry = await liveEntry(r)
  const { answer, letters, saved } = await vaultIds(r)
  if (answer !== true) throw new BridgeFailure('BAD_REQUEST', 'this vault does not use IDs', { path: r })
  return { r, entry, letters, saved }
}

/**
 * The state of `root` after a pass. The index takes what the pass did at once: the watcher tells it
 * the same a moment later, and Settings must not show the counts of before meanwhile.
 */
async function stateAfter(root: string, entry: Entry, { changed, gone }: Pass): Promise<IdsState> {
  for (const file of gone) entry.records.delete(file)
  for (const file of changed) await scanFile(root, file).then((record) => entry.records.set(file, record), () => undefined)
  if (changed.length > 0 || gone.length > 0) {
    entry.version++
    schedulePersist(root, entry.records)
  }
  return idsStateOf((await ownPart(root, entry)).records.values(), (await vaultIds(root)).letters, await planLeft(root))
}

/** What the rows "ID letters" and "Old IDs" of Settings show (YAZ-2677 🔒 D5, D6, `IdsState`): of the vault's own pages, none of a vault inside it (YAZ-4922 D1). */
export async function idsState(root: unknown): Promise<IdsState> {
  const { r, entry, letters } = await idsVault(root)
  return idsStateOf((await ownPart(r, entry)).records.values(), letters, await planLeft(r))
}

/**
 * "Change letters" (YAZ-2677 🔒 D5, S79 to S87), at once on this Mac (R32). FIRST `ids.json` takes
 * the new letters and keeps the letters of before in `was` (S81): from then on each page opens,
 * whatever happens next, because the index reads an ID with letters of before as an ID of the
 * vault (S82, S83). THEN each file follows (`reletter`). The letters the vault already has write
 * nothing into `ids.json` and finish a change that stopped (S83, S85). The same change on two Macs
 * writes the same bytes (S84): no number is taken, and nothing depends on the time.
 */
export async function changeLetters(root: unknown, letters: unknown, renamed?: Renamed): Promise<IdsState> {
  if (typeof letters !== 'string' || !isIdLetters(letters)) throw new BridgeFailure('BAD_REQUEST', "'letters' must be 2 to 5 letters")
  const { r, entry, letters: held, saved } = await idsVault(root)
  const to = letters.toUpperCase()
  if (isKept(held, to)) throw new BridgeFailure('BAD_REQUEST', `${to} are the letters of a group this vault keeps as it is`)
  // A vault with no letters in its file saves them here, and keeps its default in `was` (R11): a page that carries the default follows.
  if (to !== held[0] || !saved) await saveIds(r, (config) => configWithLetters(config, held, to))
  // The boards' IDs come from the index (their heads), the vault's own only (D1); the pages' are read off the disk by the pass itself.
  const mine = idsOwnedBy(r, entry.answers)
  const boards = (await ownOnly([...entry.boards], ([p]) => mine(p))).map(([, id]) => id)
  return stateAfter(r, entry, await reletter(r, (await vaultIds(r)).letters, renamed, boards))
}

/**
 * "Give old IDs numbers" (YAZ-2677 🔒 D6, S88 to S90), at once on this Mac (R32): `backfill` over
 * the pages the index holds. Never throws for a file it could not write: the state says what is left.
 */
export async function giveOldIdsNumbers(root: unknown, renamed?: Renamed): Promise<IdsState> {
  const { r, entry, letters } = await idsVault(root)
  return stateAfter(r, entry, await backfill(r, entry.records.values(), letters, renamed))
}

/**
 * "Give IDs" (YAZ-2677 R32, S64): the user asked on THIS Mac, so every page and folder of `root`
 * is given its number now, whichever Mac is the vault's first. A Mac that only sees the yes
 * arrive sweeps by `sweepIndexed`, and waits. Resolves when the pass is done; never throws.
 */
export async function giveIdsNow(root: string): Promise<void> {
  const entry = await liveEntry(root).catch(() => undefined)
  if (entry === undefined) return
  // This Mac said the yes: `getIndex` need not start the pass that waits.
  entry.ids = true
  const now = Date.now()
  for (const r of entry.records.values()) see(root, r, now)
  const dirs: string[] = []
  await walk(root, [], dirs).catch(() => undefined)
  report(root, entry, await sweepIds(root, entry.records, [...entry.records.values()], (p) => entry.records.get(p)?.id, dirs), true)
}

/**
 * "Check for duplicates" (YAZ-2677 🔒 D7, S55 to S57): the pages of `root` that share an ID are
 * swept now, on this Mac (R32), and what happened is told in one line. A clash that another Mac
 * must fix is told and not touched. A page with no ID is not given one here.
 */
export async function checkDuplicates(root: unknown): Promise<string> {
  const r = requireAbsPath(root, 'root')
  const entry = await liveEntry(r)
  const { answer, letters } = await vaultIds(r)
  if (answer !== true) throw new BridgeFailure('BAD_REQUEST', 'this vault does not use IDs', { path: r })
  const holders = new Map<string, IndexRecord[]>()
  for (const record of entry.records.values()) {
    if (isSyncConflictCopy(record.path)) continue
    const id = vaultPageId(record.id, letters)
    if (id !== undefined) holders.set(id, [...(holders.get(id) ?? []), record])
  }
  const among = [...holders.values()].filter((group) => group.length > 1).flat()
  const result = await sweepIds(r, entry.records, among, (p) => entry.records.get(p)?.id)
  // The line below tells the result: no notice beside it.
  report(r, entry, result, false)
  return checkLine(result)
}

/**
 * The cold-start reconcile diff for `root` (GRO-2223) — the E1c rename-detection consumer
 * (GRO-2242) reads it after the first `getIndex`. Undefined before the first build and again
 * once idle eviction drops the entry. Trust `added`/`removed`/`changed` only when
 * `cacheStatus === 'hit'`: on any other status there was no before-snapshot and they are empty.
 */
export function getColdStartDiff(root: string): ColdStartDiff | undefined {
  return entries.get(root)?.coldDiff
}

/** Test hook: drops the cached index of one vault and its watcher subscription — the app of that Mac quits. */
export function _evict(root: string): void {
  evict(root)
}

/** Test hook: drops every cached index and its watcher subscription. */
export function _evictAll(): void {
  for (const root of [...entries.keys()]) evict(root)
}

/** Test hook: idle period before an unused index is evicted (omit to restore the 10-minute default). */
export function _setIdleMs(ms: number = DEFAULT_IDLE_MS): void {
  idleMs = ms
}
