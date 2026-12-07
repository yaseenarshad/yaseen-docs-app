import { rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { isRecord } from '@shared/guards'
import { parseFrontmatter, splitFrontmatter } from '@shared/frontmatter'
import { rewriteIds, type IdChange } from '@shared/linkRewrite'
import { cardFileId, cardFileTitle, isCardKind } from '@shared/cardFileFormat'
import { PAGE_ID_KEY, canonicalPageId, isPageId, isNumberId, isOldId, lettersKept, lettersOwn, pageIdNumber, numberId, vaultPageId } from '@shared/pageId'
import { TITLE_KEY, pageFileName, titleOf } from '@shared/pageName'
import { isSyncConflictCopy } from '@shared/syncConflict'
import { VAULT_CONFIG_DIR, isFolderSettingsPath, type IdsState, type IndexRecord, type RenameFileResponse } from '@shared/types'
import { withSuppressedEdit } from '../fs/externalEditSuppress'
import { readFile, writeFile } from '../fs/file'
import { renameFile } from '../fs/rename'
import { readConfigDetailed, writeConfig } from '../vaultConfig'
import { namedIds } from './diary'
import { givesIds } from './idSweep'
import { highestNumber, mintIds } from './mint'
import { idsOwnedBy, ownOnly, walk } from './scan'

/**
 * THE TWO CHANGES OF EVERY ID IN A VAULT (YAZ-2677 🔒 D5, D6), each asked for by the user in
 * Settings and so run at once on this Mac (R32):
 *
 *  - "Change letters" (`reletter`): each number ID with letters the vault had before takes the
 *    letters it has now. The number never changes, and an old 12-character ID has no letters (S87).
 *  - "Give old IDs numbers" (`backfill`): each old ID takes the vault's next number.
 *
 * Both are ONE PASS over the vault's Markdown files (`rewriteVault`): `rewriteIds` with the file's
 * own `id:` line, then the file's name where the app built it from the title and the ID (R8, R26).
 *
 * 🔒 SAFE TO RUN AGAIN, AND TO STOP ANYWHERE. Each write is a compare-and-set against the bytes and
 * mtime read (as the sweep's), a file that names no changed ID keeps each byte, and the content is
 * written BEFORE the name: a run that stopped between the two is finished by the next, which finds
 * the new ID under the old name (`former`).
 *
 * 🔒 Only in a vault that says yes, asked before EVERY file (`givesIds`, YAZ-2523 V4): a no stops a
 * pass that is running (`Pass.stopped`), and the next run finishes it.
 */

/** Hears each file that took a new name, at once: the bridge repairs its open tab, its favorite and each stored path (S86). */
export type Renamed = (res: RenameFileResponse) => Promise<unknown>

/** What a pass did, for the index: it must not wait for the watcher to tell what the user just asked for. */
export interface Pass {
  /** Each file that names a changed ID and could not be written. */
  left: string[]
  /** Each file written or renamed, by the path it has now. */
  changed: string[]
  /** Each path a renamed file left. */
  gone: string[]
  /** The vault said no during the pass: the files after that one were not looked at. */
  stopped: boolean
}

const newPass = (): Pass => ({ left: [], changed: [], gone: [], stopped: false })

/**
 * THE NAME FOLLOWS THE ID (R8, R26): the path of the page at `file` when its name is the one the app
 * builds from `title` and one of `from` (`pageFileName`), with `to` in its place. Undefined when it
 * keeps its name: any other name is the user's, and a folder's settings file has one name.
 */
export function pathWithId(file: string, title: string, from: readonly string[], to: string): string | undefined {
  if (isFolderSettingsPath(file)) return undefined
  const name = path.basename(file)
  return from.some((before) => before !== to && name === pageFileName(title, before)) ? path.join(path.dirname(file), pageFileName(title, to)) : undefined
}

/**
 * THE ONE REWRITE OF A FILE (`rewriteIds`), for the clash fix and for both passes here: a
 * compare-and-set, tried one more time when the file changed under it. Resolves to the content the
 * file holds now and how many IDs changed; null for a file that cannot be read; rejects for one
 * that names a changed ID and could not be written.
 */
export function rewriteFile(file: string, change: IdChange, opts?: { own?: boolean }): Promise<{ content: string; changed: number } | null> {
  const attempt = async (): Promise<{ content: string; changed: number } | null> => {
    const page = await readFile(file).catch(() => null)
    if (page === null) return null
    const next = rewriteIds(page.content, change, opts)
    if (next.changed > 0) await withSuppressedEdit(file, () => writeFile({ path: file, content: next.content, expectedMtime: page.mtime }))
    return next
  }
  return attempt().catch(attempt)
}

/** The IDs that the ID a file holds now had before: its file name can still be built from one of them. */
type Former = (id: string) => readonly string[]

/** The path `file` takes when its name was built from its title and an ID it had before; undefined when it keeps its name. */
function nameAfter(file: string, content: string, former: Former): string | undefined {
  const { properties, error } = parseFrontmatter(splitFrontmatter(content).frontmatter)
  // A card file's name is built from its CARD's ID and title (YAZ-5037), never from a page `id:` it kept (pick 6).
  if (error === undefined && isCardKind(properties)) {
    const card = cardFileId(content)
    return card === null || !isPageId(card) ? undefined : pathWithId(file, cardFileTitle(content), former(canonicalPageId(card)), canonicalPageId(card))
  }
  const held = error === undefined ? properties[PAGE_ID_KEY] : undefined
  if (!isPageId(held)) return undefined
  const id = canonicalPageId(held)
  return pathWithId(file, titleOf({ [TITLE_KEY]: properties[TITLE_KEY] }, ''), former(id), id)
}

/**
 * One file of the pass: its content by `change` (`rewriteFile`, with its own `id:` line), then its
 * name. A file that names a changed ID and could not be written goes to `pass.left`; a file that
 * cannot be read is left as the index leaves it.
 */
async function rewriteOne(file: string, change: IdChange, former: Former, renamed: Renamed | undefined, pass: Pass): Promise<void> {
  const done = await rewriteFile(file, change, { own: true }).catch(() => undefined)
  if (done === undefined) pass.left.push(file)
  if (done === undefined || done === null) return
  const newPath = nameAfter(file, done.content, former)
  // A neighbour holds the new name, or the rename failed: the page keeps its name, and its ID is right.
  const res = newPath === undefined ? undefined : await renameFile({ oldPath: file, newPath }).catch(() => undefined)
  if (res !== undefined) pass.gone.push(file)
  if (res !== undefined || done.changed > 0) pass.changed.push(res?.newPath ?? file)
  if (res !== undefined) await renamed?.(res)
}

/** The pass over `files`, one at a time: the same on each Mac. It stops at the first file where the vault says yes no more (`Pass.stopped`). */
async function rewriteFiles(root: string, files: readonly string[], change: (file: string) => IdChange, former: Former, renamed: Renamed | undefined, pass: Pass): Promise<void> {
  for (const file of files) {
    if (pass.stopped || !(await givesIds(root))) {
      pass.stopped = true
      return
    }
    await rewriteOne(file, change(file), former, renamed, pass)
  }
}

/**
 * Each Markdown file of the vault as it is on disk now, in path order: the index can be a moment behind. A file of a
 * vault inside this one is that vault's (YAZ-4922 🔒 D1): a change of every ID of this vault does not reach it.
 */
async function markdownFiles(root: string): Promise<string[]> {
  const files: string[] = []
  await walk(root, files).catch(() => undefined)
  return ownOnly(files.filter((f) => !isSyncConflictCopy(f)).sort(), idsOwnedBy(root))
}

// ---------- change letters ----------

/** `ids.json` after the vault takes `to` (S81, S85): the letters of before go to the front of `was`, and `to` leaves it. Each other key stays (R10). */
export function configWithLetters(config: Record<string, unknown>, letters: readonly string[], to: string): Record<string, unknown> {
  const was = lettersOwn(letters).filter((before) => before !== to)
  return { ...config, letters: to, ...(was.length > 0 ? { was } : {}) }
}

/** Are `to` letters a kept group of the vault (YAZ-4922 D2)? Then they cannot become its letters: two pages would hold one ID. */
export const isKept = (letters: readonly string[], to: string): boolean => lettersKept(letters).includes(to)

/**
 * Each number ID with letters the vault had before becomes the same number with the letters of
 * now (`letters`, the current ones first). `ids.json` already holds them: this is the second step
 * of "Change letters", and the whole of "Finish" (S83).
 *
 * 🔒 ONLY THE VAULT'S OWN PAGES (YAZ-4922, Yaseen: "Yes, leave them"): a link follows only when a page, a folder or a
 * board of this vault holds that ID — read off the disk (`heldIds`) and from the index (`known`: the boards' IDs). A
 * link to a page the vault does not hold (a page of the vault around this folder, say) keeps its ID as written. Held
 * IDs are compared in the letters of now, so a run that stopped after a page took them still draws its links.
 */
export async function reletter(root: string, letters: readonly string[], renamed?: Renamed, known: Iterable<string | undefined> = []): Promise<Pass> {
  const pass = newPass()
  if (lettersOwn(letters).length < 2) return pass
  const files = await markdownFiles(root)
  const held = await heldIds(files, letters, known)
  const change = (id: string): string | undefined => {
    const to = vaultPageId(id, letters)
    return to !== undefined && held.has(to) ? to : undefined
  }
  await rewriteFiles(root, files, () => change, (id) => formerLetters(id, letters), renamed, pass)
  return pass
}

/** Each ID that a file of `files` holds on its own `id:` line, or that `known` names, as an ID of the vault in the letters of now. */
async function heldIds(files: readonly string[], letters: readonly string[], known: Iterable<string | undefined>): Promise<Set<string>> {
  const held = new Set<string>()
  const add = (id: unknown): void => {
    const own = isPageId(id) ? vaultPageId(canonicalPageId(id), letters) : undefined
    if (own !== undefined) held.add(own)
  }
  for (const id of known) add(id)
  for (const file of files) {
    const page = await readFile(file).catch(() => null)
    if (page === null) continue
    const { properties, error } = parseFrontmatter(splitFrontmatter(page.content).frontmatter)
    if (error === undefined) add(properties[PAGE_ID_KEY])
  }
  return held
}

/** `id` with each of the letters the vault had before. An old ID had none. */
function formerLetters(id: string, letters: readonly string[]): string[] {
  const number = pageIdNumber(id)
  return number === undefined ? [] : lettersOwn(letters).slice(1).map((before) => numberId(before, number))
}

/**
 * What Settings shows about a vault's IDs (`IdsState`), from the index in memory. `stale` counts a
 * file when its own ID, an ID it names, or its built file name still has letters the vault had before.
 */
export function idsStateOf(records: Iterable<IndexRecord>, letters: readonly string[], unfinished: boolean): IdsState {
  // An ID with letters of before reads as another ID (the current letters); a kept one reads as itself (YAZ-4922 D2).
  const before = (id: string | undefined): boolean => {
    const own = id !== undefined && isNumberId(id) ? vaultPageId(id, letters) : undefined
    return own !== undefined && own !== canonicalPageId(id as string)
  }
  const state: IdsState = { letters: letters[0], pages: 0, stale: 0, old: 0, unfinished }
  for (const r of records) {
    if (isSyncConflictCopy(r.path)) continue
    const id = vaultPageId(r.id, letters)
    if (id === undefined) continue
    if (!isNumberId(id)) state.old++
    else state.pages++
    if (lettersOwn(letters).length < 2) continue
    const title = titleOf({ [TITLE_KEY]: r.properties[TITLE_KEY] }, '')
    const named = pathWithId(r.path, title, formerLetters(id, letters), id) !== undefined
    if (before(r.id) || named || namedIds(r).some(before)) state.stale++
  }
  return state
}

// ---------- give old IDs numbers ----------

/** The plan of a backfill (D6): each old ID to the number ID it takes, saved in the vault BEFORE any page is written. */
export const BACKFILL_FILE = 'ids-backfill.json'

/** Is a plan in the vault at `root`: did a backfill stop with files left (`IndexResponse.unfinished`)? */
export const planLeft = (root: string): Promise<boolean> => stat(path.join(root, VAULT_CONFIG_DIR, BACKFILL_FILE)).then((st) => st.isFile(), () => false)

/** The plan in the vault, as far as it is one: an old ID to a number ID of this vault. Anything else is dropped. */
async function readPlan(root: string, letters: readonly string[]): Promise<Map<string, string>> {
  const held = await readConfigDetailed(root, BACKFILL_FILE).catch(() => undefined)
  const plan = new Map<string, string>()
  if (held?.state !== 'ok' || !isRecord(held.value)) return plan
  for (const [old, to] of Object.entries(held.value)) {
    const id = vaultPageId(to, letters)
    if (isOldId(old) && id !== undefined && isNumberId(id)) plan.set(old, id)
  }
  return plan
}

/**
 * "Give old IDs numbers" (🔒 D6, S88 to S90). Each page, and each folder's settings file, that holds
 * an old 12-character ID takes the vault's next number: oldest file first (`ctime`, the file's
 * creation time), then the path, after the highest number in use, and all with ONE write of this
 * Mac's count file (R19).
 *
 * 🔒 THE PLAN (`BACKFILL_FILE`) is the map from each old ID to its number, on disk before any page
 * changes. A run that stopped is finished by the next with the SAME numbers: a page in the plan
 * takes the number of the plan, and only a page that is not in it is given a new one. The plan
 * goes when a run ends with no file left; while it is there, Settings shows the row "Old IDs" (`planLeft`).
 *
 * 🔒 A PAGE TAKES ITS ID FIRST, THEN ITS LINKS FOLLOW: part A writes each old page's own `id:` line
 * (and its name), part B each link, `also_in` entry and folder-value key of the vault. So an old ID
 * that remains after a stop still works: its page holds it, and no link to it was changed (S90).
 */
export async function backfill(root: string, records: Iterable<IndexRecord>, letters: readonly string[], renamed?: Renamed): Promise<Pass> {
  const pass = newPass()
  const all = [...records]
  const mine = idsOwnedBy(root)
  const olds = (await ownOnly(all, (r) => mine(r.path)))
    .filter((r) => !isSyncConflictCopy(r.path) && isOldId(r.id) && r.frontmatterError === undefined)
    .sort((a, b) => a.ctime - b.ctime || (a.path < b.path ? -1 : 1))
  const plan = await readPlan(root, letters)
  // Two pages with one old ID are a copy: the sweep gives one of them its own number afterwards.
  const fresh = [...new Set(olds.map((r) => r.id as string))].filter((id) => !plan.has(id))
  if (fresh.length > 0) {
    // Higher than each number in the vault AND each the plan already holds.
    const floor = Math.max(highestNumber(all, letters), highestNumber([...plan.values()].map((id) => ({ id })), letters))
    const numbers = await mintIds(root, fresh.length, floor)
    if (numbers === null) return pass
    fresh.forEach((id, i) => plan.set(id, numbers[i]))
    await writeConfig(root, BACKFILL_FILE, Object.fromEntries(plan))
  }
  if (plan.size === 0) return pass
  const former: Former = (id) => [...plan].filter(([, to]) => to === id).map(([old]) => old)
  // Part A, oldest first: the page's own ID. Its links wait for part B.
  const idOf = new Map(olds.map((r) => [r.path, r.id as string]))
  await rewriteFiles(root, [...idOf.keys()], (file) => new Map([[idOf.get(file) as string, plan.get(idOf.get(file) as string) as string]]), former, renamed, pass)
  // Part B: each file as it is named now. A file part A could not write is tried again here.
  pass.left = []
  await rewriteFiles(root, await markdownFiles(root), () => plan, former, renamed, pass)
  if (pass.left.length === 0 && !pass.stopped) await rm(path.join(root, VAULT_CONFIG_DIR, BACKFILL_FILE), { force: true }).catch(() => undefined)
  return pass
}
