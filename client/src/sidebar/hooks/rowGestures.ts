/**
 * What the rows do (YAZ-2202, moved out of `Sidebar.tsx` as-is): the multi-select both trees share,
 * the file clipboard, the inline create and rename inputs, and the two drags — a row, or the
 * selection, onto a folder (a move on disk; folders and the selection since YAZ-3251) and a top row
 * along its tab's list.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react'
import { isMarkdown, isSkipped } from '@shared/fileKind'
import { BETWEEN_VAULTS, CLIP_CHANGED, rootOfPath, type FileClipState, type SidebarLens, type SidebarTab, type TreeNode } from '@shared/types'
import { api, BridgeRequestError } from '../../api'
import { playGestureSound } from '../../lib/gestureSound'
import { storage } from '../../lib/storage'
import type { MovedGesture } from '../../lib/moveHistory'
import { gestureNotice, namedItems, onDisk, unlessFailed, type NoticeKind, type NoticeType } from '../../lib/notice'
import { pageName, pathTitles } from '../../lib/pageLabel'
import { basename } from '../../lib/paths'
import { EMPTY_SELECTION, orderedSelection, selectionReducer } from '../../lib/selection'
import { findDirNode, treeHasPath } from '../../lib/treeState'
import type { Move } from '../../links/shortcuts'
import { createPage, folderPath } from '../../views/scaffold'
import { setSidebarDrag } from '../sidebarDrag'
import { boardPath, renamedPath, targetDirFor, untitledNames, type CreateKind } from '../createEntry'
import { createCardFile } from '../../review/newCardFile'
import { dragPill, pillLabel } from '../dragPill'
import { HOLD_HINT, intoHint, levelItems, LIFT_PX, liftHint, liftRow, liftsAt, movedOrder, overFor, type RowLift } from '../rowLift'
import type { MenuTargets, SidebarClipboard, SidebarVault } from '../Sidebar'
import type { CreatePlace, PendingCreate, PendingRename, ReorderOver, TreeFileMove, TreeReorder, TreeSelection } from '../Tree'

/**
 * A new board (YAZ-3028 D9): name first, then birth. `fs:create-board` writes the empty scene or the
 * empty diagram and never over a file. What was typed is the file NAME — a board has no title and no
 * page ID. An EMPTY name (`''`, the box's seed alone) is `Untitled`, then `Untitled 2`, …: only that
 * case steps past a name that is taken; a typed name that is taken is refused, and the box says so.
 */
async function createBoardFile(vault: string, parentDir: string, typed: string, kind: 'drawing' | 'diagram', seed: string): Promise<string> {
  if (typed !== '') return (await api.createBoard({ root: vault, path: boardPath(parentDir, typed, kind) })).path
  for (const name of untitledNames(seed)) {
    try {
      return (await api.createBoard({ root: vault, path: boardPath(parentDir, name, kind) })).path
    } catch (err) {
      if (!(err instanceof BridgeRequestError && err.code === 'ALREADY_EXISTS')) throw err
    }
  }
  throw new Error(`Every name from "${untitledNames(seed)[0]}" to "${untitledNames(seed).at(-1)}" is taken here`)
}

/** No copy recorded (YAZ-3131): the one empty value, so a reset on an empty one is no render. */
const NO_COPIES: ReadonlyMap<string, string> = new Map()

/** `tree` is every row the panel can hold — the forest (YAZ-2602 D3) — or null until every vault's tree has landed. */
export function useSelection(lens: SidebarTab, tree: TreeNode[] | null, roots: readonly string[], selectionRef: { current: ReadonlySet<string> }, bodyRef: RefObject<HTMLDivElement | null>) {
  // Multi-select (YAZ-1336, 🔒 D1): the selected PATHS — files and, since YAZ-1578, folders —
  // shared by BOTH lenses, one entry per path however many rows draw it (🔒 D3). It lives HERE
  // and nowhere else on purpose: the Sidebar (which calls this hook) is mounted on one vault of the window and
  // only while the sidebar is open, so a selection is honestly about rows currently on screen and
  // cannot outlive them (a collapse ends it). It may hold rows of two vaults (YAZ-2602 S18).
  const [selectedPaths, dispatchSelection] = useReducer(selectionReducer, EMPTY_SELECTION)
  // The copy each path was picked in (YAZ-3131 Decision 3): a row of Focus or Favorites can stand
  // under two top rows, and only the picked one lights. A plain click starts it again, and a tab
  // change empties it, so it holds at most one entry for each pick since the last plain click.
  const [copies, setCopies] = useState<ReadonlyMap<string, string>>(NO_COPIES)

  // A vault that leaves the window ends the selection (YAZ-2602 S50): the rows it was about moved.
  const before = useRef(roots)
  useEffect(() => {
    const left = before.current.some((vault) => !roots.includes(vault))
    before.current = roots
    if (left) dispatchSelection({ type: 'clear' })
  }, [roots])

  // A selection is about the rows on screen (YAZ-1336), so whatever REPLACES them ends it: the
  // other lens is a different reading of the vault, and the Search tab (YAZ-2638 D2) draws the
  // search tree (YAZ-2620), which has a highlight of its own and no multi-select. `clear` on an
  // empty selection returns the same set, so the mount pass and every ordinary render below cost nothing.
  useEffect(() => {
    dispatchSelection({ type: 'clear' })
    setCopies(NO_COPIES)
  }, [lens])

  // The loaded tree is the canonical disk truth for BOTH lenses,
  // so a path it no longer has cannot stay selected. A selected path is a file OR a folder
  // (YAZ-1578, 🔒 D1), hence `treeHasPath` here and nowhere else. Reference-stable when nothing
  // was dropped, which is every refresh that changed something else.
  useEffect(() => {
    if (tree === null) return
    dispatchSelection({ type: 'prune', exists: (path) => treeHasPath(tree, path) })
  }, [tree])

  // ⌘⇧C's window onto the selection (🔒 D4, YAZ-1338): App holds the box, this panel keeps it
  // current — and EMPTIES it on the way out, so a collapsed or root-switched sidebar can never
  // hand the chord a selection nobody can see. A ref, so this costs no render on either side.
  useEffect(() => {
    selectionRef.current = selectedPaths
    return () => {
      selectionRef.current = EMPTY_SELECTION
    }
  }, [selectionRef, selectedPaths])

  /**
   * The whole selection as a list, ordered by the PANEL (YAZ-1337, as ⚡ YAZ-1338 rules it): the
   * rows on screen first, in the order the eye reads them — never click order, which is not an
   * order the user can see — and every still-selected path with no row appended after them, so
   * collapsing a folder over a selected page hides the row and keeps the page. The one rule lives
   * in `orderedSelection`, which ⌘⇧C reads too: the menu and the chord cannot spell one selection
   * two ways.
   */
  const orderedSelectedPaths = useCallback((): string[] => orderedSelection(selectedPaths, bodyRef.current), [selectedPaths])

  /** The multi-select as both trees take it (YAZ-1336): the set, plus its two gestures — toggle (shift) and set (any other click, D9). */
  const toggleSelection = useCallback((path: string, top?: string) => {
    dispatchSelection({ type: 'toggle', path })
    if (top !== undefined) setCopies((prev) => (prev.get(path) === top ? prev : new Map(prev).set(path, top)))
  }, [])
  const setSelection = useCallback((path: string, top?: string) => {
    dispatchSelection({ type: 'set', path })
    setCopies((prev) => (top === undefined ? NO_COPIES : prev.size === 1 && prev.get(path) === top ? prev : new Map([[path, top]])))
  }, [])
  const selection: TreeSelection = useMemo(() => ({ paths: selectedPaths, copies, toggle: toggleSelection, set: setSelection }), [selectedPaths, copies, toggleSelection, setSelection])

  return { selectedPaths, dispatchSelection, orderedSelectedPaths, selection }
}

/** How long a drag holds over a closed folder before it opens (YAZ-3251 D8). */
export const SPRING_MS = 700

/** How far the pointer moves from the press before a row lifts (YAZ-3467 D1; one value with the smooth drag, YAZ-5916 Q2). Chromium alone lifts it at about 4 px. */
export { LIFT_PX }

/** Which half of `row` the pointer is in — jsdom's zero rect and 0 clientY read as `after`. */
const edgeOf = (clientY: number, row: HTMLElement): 'before' | 'after' => {
  const r = row.getBoundingClientRect()
  return clientY < r.top + r.height / 2 ? 'before' : 'after'
}

/**
 * What a row drag carries (YAZ-3251 D5, Finder's rule): a selected row takes the whole selection,
 * in on-screen order (`ordered`); any other row goes alone. A row inside another row that goes is
 * left out — the folder carries it (S5) — and a row that never moves on disk (`fixed`: a vault
 * row) stays (S8). A shortcut row never starts a drag, and a click on one selects nothing, so no
 * selection holds one (YAZ-2290 D2).
 */
export function dragSet(path: string, selected: ReadonlySet<string>, ordered: () => string[], fixed: (path: string) => boolean): string[] {
  return outermost((selected.has(path) ? ordered() : [path]).filter((p) => !fixed(p)))
}

/** The paths, in their order, less each one inside another of them: the folder carries it (YAZ-3251 S5; a delete too, YAZ-3272 D21). */
export function outermost(paths: readonly string[]): string[] {
  return paths.filter((p) => !paths.some((other) => p.startsWith(`${other}/`)))
}

/** The moves that a drop of `paths` into `dir` makes: none for an item already there (S7), nor for a folder into itself or a folder inside it (S6). */
export function movesInto(dir: string, paths: readonly string[], folders: readonly string[]): Move[] {
  return paths.flatMap((oldPath): Move[] => {
    const newPath = `${dir}/${basename(oldPath)}`
    if (newPath === oldPath || dir === oldPath || dir.startsWith(`${oldPath}/`)) return []
    return [{ oldPath, newPath, kind: folders.includes(oldPath) ? 'dir' : 'file' }]
  })
}

/** The same items, in any order: a drop of this window's own OS drag (YAZ-3254 D4), told apart by its paths. */
const sameItems = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((path) => b.includes(path))

/** The class a lit drop target wears (YAZ-3251 D2): the root header has its own. */
const dropClass = (el: HTMLElement): string => (el.classList.contains('sidebar__header') ? 'sidebar__header--drop' : 'tree__row--drop')

export function useTreeDrag(
  onRenameFile: (oldPath: string, newPath: string, kind: TreeNode['type']) => Promise<void>,
  /** A drop of two or more rows (YAZ-3250 D1): App's door for a list of moves. */
  onMoveEntries: (moves: Move[]) => Promise<void>,
  /** The list the shown tab's top rows reorder, and its writer (YAZ-2631 D3). */
  orderRef: RefObject<readonly string[]>,
  saveOrder: (next: string[]) => void,
  rootOf: (path: string) => string,
  onNotice: (message: string, kind?: NoticeKind) => void,
  /** What a drag carries (D5): the selection, in on-screen order, and its `set`. */
  selection: TreeSelection,
  orderedSelectedPaths: () => string[],
  /** Every folder of the window, so a move names its kind; and the vault rows, which never move on disk. */
  dirs: readonly string[],
  vaultRows: ReadonlyMap<string, string>,
  /**
   * The drags with Finder (YAZ-3252): a row's name for the pill (D6), the door for Finder's items
   * dropped into a folder (YAZ-3253 D3), and App's box for rows dragged out (YAZ-3254 D9B).
   */
  finder: { nameOf: (path: string) => string; onImport: (dir: string, paths: string[]) => void; onDraggedOut: (paths: string[]) => void },
  /**
   * The Focus tab's focus folders (YAZ-4460 F5): a release of a reorder first asks here, with the row under it and the
   * focus folder row under it (`data-focus-folder`); true means it is done, false gives the tab's own reorder.
   */
  focusDrop?: (from: string, over: ReorderOver | null, folder: string | null) => boolean,
  /** The Files tab's Manual order (YAZ-5916 D1): a folder's new order of item names, saved in the vault. */
  saveFolderOrder?: (dir: string, names: string[]) => void,
  /** A Manual reorder was written (YAZ-5917): its item's name, how to write the order back and forward again, and the vault for Files reorders. */
  onReordered?: (name: string, undo: () => void, redo: () => void, vault?: string) => void,
  /** The vault's read-only file-action door (YAZ-5989): Files manual reorder writes `.yaseendocs/files-order.json` in the vault. */
  allowFileAction?: (root: string) => Promise<boolean>,
  /** Non-row ⌘-drop targets for Files Manual mode (YAZ-6782): single-vault header and blank sidebar body (respecting `filesOnly`). */
  blankTargets?: { headerDir: string | null; blankDir: string | null; blankLight: () => HTMLElement | null },
) {
  // Drag-to-move (E1b; folders and the selection since YAZ-3251): the dragged paths and the lit
  // target live in REFS (D2), so a hover renders nothing — the lit row wears its class by DOM.
  // Since YAZ-3254 D4 a row drag is the OS drag: no `dragend` comes back, so the ref also clears
  // on a drop in the window and on the first pointer move after the drag (see the effect below).
  const dragging = useRef<string[]>([])
  // A drop came inside the window while a row drag was in flight (S30): no box asks after it.
  const droppedInside = useRef(false)
  // The row drag's OS drag left the window, and has not come back (S26; audit 4, 13): see the effect below.
  const leftWindow = useRef(false)
  const lit = useRef<{ dir: string | null; el: HTMLElement | null }>({ dir: null, el: null })
  const spring = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Where the last press came down (YAZ-3467 D1): a row lifts only LIFT_PX from it.
  const press = useRef({ x: 0, y: 0 })
  // The lift of a row whose `dragstart` came, while its pointer is not LIFT_PX from the press yet. Null: none.
  // `vertical`: a reorder, which lifts only on a move that is mostly up or down (YAZ-5916 Q2); a move lifts any way.
  const armed = useRef<{ fire: () => void; vertical: boolean } | null>(null)
  // What the callbacks read at the moment of the gesture, so the `move` they make keeps ONE identity.
  const live = useRef({ onRenameFile, onMoveEntries, rootOf, onNotice, selection, orderedSelectedPaths, dirs, vaultRows, finder, saveOrder, focusDrop, saveFolderOrder, onReordered, allowFileAction, blankTargets })
  live.current = { onRenameFile, onMoveEntries, rootOf, onNotice, selection, orderedSelectedPaths, dirs, vaultRows, finder, saveOrder, focusDrop, saveFolderOrder, onReordered, allowFileAction, blankTargets }
  // Drag-to-reorder (YAZ-2631 D3), ONE for the tab that is shown. Since YAZ-3467 D2 it is mouse events, not the
  // page's HTML5 drag: the dragged top row, the hovered row and edge, and the pill live in refs. The hovered row
  // and edge are state too, ONLY to draw the line: they change when the row or the edge does, not at each move.
  const reorderFrom = useRef<string | null>(null)
  const reorderAt = useRef<ReorderOver | null>(null)
  const pill = useRef<HTMLImageElement | null>(null)
  // The smooth drag's lift (YAZ-5916 Q1): the row's `li` follows the pointer and its list parts; null before the lift's
  // first move found its list, and for a row in no list.
  const lifted = useRef<RowLift | null>(null)
  // A Files row's Manual drag (`folder`, D2: it reorders its folder, ⌘ moves into one) or a list's top row (`list`).
  const liftKind = useRef<'list' | 'folder'>('list')
  const [reorderOver, setReorderOver] = useState<ReorderOver | null>(null)

  const fileMove = useMemo((): TreeFileMove & { into: (dir: string, paths: readonly string[]) => void } => {
    /**
     * The ONE place the lit target changes (D2): the old target loses its class, the new one gains
     * it, and a spring armed for the old one is cleared (D8). `open` arms a new one: a closed folder.
     */
    const light = (dir: string | null, el: HTMLElement | null, open?: () => void) => {
      const now = lit.current
      if (now.dir === dir && now.el === el) return
      now.el?.classList.remove(dropClass(now.el))
      el?.classList.add(dropClass(el))
      lit.current = { dir, el }
      if (spring.current !== null) clearTimeout(spring.current)
      spring.current = open === undefined ? null : setTimeout(() => {
        spring.current = null
        open()
      }, SPRING_MS)
    }
    /**
     * A drop lands here: never in a dragged folder, nor in a folder inside one (S6). With no row drag
     * in flight, a drag from Finder (`files`: its `types` hold `Files`) lands in any folder (YAZ-3253).
     */
    const accepts = (dir: string, files = false) => (dragging.current.length > 0 ? !dragging.current.some((path) => dir === path || dir.startsWith(`${path}/`)) : files)
    const end = () => {
      dragging.current = []
      setSidebarDrag([])
      light(null, null)
    }
    /** The moves into `dir`, through the door the context menu's rename uses for one row, and App's list door for more (YAZ-3250 D1): links follow. */
    const send = (dir: string, paths: readonly string[]) => {
      const { dirs: folders, onRenameFile: renameOne, onMoveEntries: moveAll } = live.current
      const moves = movesInto(dir, paths, folders)
      const [one] = moves
      if (moves.length === 1) void renameOne(one.oldPath, one.newPath, one.kind)
      else if (moves.length > 1) void moveAll(moves)
    }
    const drop = (dir: string) => {
      const paths = dragging.current
      const ok = accepts(dir)
      end()
      if (!ok) return
      const { rootOf: vaultOf, onNotice: say } = live.current
      // A drag moves inside ONE vault (YAZ-2602 R11): a folder, or a vault row, of a different vault refuses it (S9).
      if (paths.some((path) => vaultOf(path) !== vaultOf(dir))) return say(BETWEEN_VAULTS)
      // An item already in this folder is no move (S7).
      send(dir, paths)
    }
    /**
     * The row lifts, and since YAZ-3254 D4 it is the OS drag: main starts one that Finder takes
     * (copies). The paths stay in the ref, so a drop back in this window is told apart by them (`dropFiles`).
     */
    const lift = (path: string, top?: string) => {
      if (dragging.current.length > 0) return
      const { selection: picked, orderedSelectedPaths: ordered, vaultRows: vaults, finder: out, onNotice: say } = live.current
      const paths = dragSet(path, picked.paths, ordered, (p) => vaults.has(p))
      dragging.current = paths
      // YAZ-4748 D4: a diagram's frame takes the drop of these pages.
      setSidebarDrag(paths)
      droppedInside.current = false
      leftWindow.current = false
      // An unselected row first becomes the selection (S4), then goes alone.
      if (!picked.paths.has(path)) picked.set(path, top)
      if (paths.length === 0) return
      api.file.dragOut({ paths, icon: dragPill(pillLabel(paths.map(out.nameOf))) }).catch((err: unknown) => {
        // No OS drag started: nothing is in flight.
        if (dragging.current === paths) end()
        say(`Can't drag: ${err instanceof Error ? err.message : String(err)}`, 'error')
      })
    }
    return {
      accepts,
      into: (dir: string, paths: readonly string[]) => {
        const { rootOf: vaultOf, onNotice: say } = live.current
        if (paths.some((path) => vaultOf(path) !== vaultOf(dir))) return say(BETWEEN_VAULTS)
        send(dir, paths)
      },
      /**
       * Where every row drag to move begins (D5). The Tree stops the page's own drag at `dragstart`,
       * and that only ARMS the row (YAZ-3467 D1): it lifts at the first move LIFT_PX from the press.
       */
      start: (path, top) => {
        armed.current = { fire: () => lift(path, top), vertical: false }
      },
      end,
      hover: light,
      leave: (dir) => {
        if (lit.current.dir === dir) light(null, null)
      },
      drop,
      /**
       * Files dropped on a folder (YAZ-3253 D3). This window's own drag comes back as files (YAZ-3254
       * D4): the same paths are a move in the app. Items all of the target's vault came from a second
       * window of it: App's door, so links follow (S23). Anything else is Finder's: `fs:import` (S17).
       */
      dropFiles: (dir, files) => {
        // A hidden item is skipped with no notice, wherever it comes from (S20): main's own rule.
        const paths = files.map((file) => api.file.pathFor(file)).filter((path) => path !== '' && !isSkipped(basename(path)))
        if (dragging.current.length > 0 && sameItems(dragging.current, paths)) return drop(dir)
        end()
        if (paths.length === 0) return
        const { rootOf: vaultOf, finder: out } = live.current
        const vault = vaultOf(dir)
        if (paths.every((path) => path.startsWith(`${vault}/`))) return send(dir, paths)
        out.onImport(dir, paths)
      },
    }
  }, [])
  /**
   * The reorder of a row as mouse events (YAZ-3467 D2, D3), smooth since YAZ-5916 Q1 (`rowLift.ts`). It lifts LIFT_PX
   * from the press, mostly up or down (Q2); then the row's `li` follows the pointer and the rows of its own list slide
   * aside to open the gap where it lands. Two kinds:
   * - `list`: a top row of a list that reorders (Focus, Favorites, the vault rows of Files; YAZ-2631 D3) and an item of
   *   a focus or favorite folder. Over its own list the gap is the marker. Off it — another list's top row
   *   (`data-reorder`), a focus folder (`data-focus-folder`) — the gap closes, the pill follows the pointer, and the old
   *   line or the folder's light shows where it lands (R5; YAZ-4460 F5).
   * - `folder`: any row of Files under Manual (D2). It only reorders inside its own folder: the gap opens only among
   *   its own folder's items, and no folder takes it. With ⌘ held the gap closes and the folder under the pointer
   *   lights (a page row: its folder); the release moves the row, or the selection it is in, into that folder. A small
   *   hint says so ("Hold ⌘ to move into a folder").
   * The release drops; Esc, the window's blur, and a move with no button end it with no drop (R7, R8).
   */
  const reorderGesture = useMemo(() => {
    const show = (next: ReorderOver | null) => {
      const now = reorderAt.current
      if (now === next || (now !== null && next !== null && now.path === next.path && now.edge === next.edge)) return
      reorderAt.current = next
      setReorderOver(next)
    }
    /** The top row of a list that reorders under the pointer, and the half of it the pointer is in; null over anything else (R5). */
    const overAt = (target: EventTarget | null, y: number): ReorderOver | null => {
      const row = target instanceof Element ? target.closest<HTMLElement>('.tree__row[data-reorder]') : null
      const path = row?.dataset.path
      return row === null || path === undefined ? null : { path, edge: edgeOf(y, row) }
    }
    /** The focus folder row under the pointer (YAZ-4460 F5): it lights as a drop target, by DOM. */
    let folderLit: HTMLElement | null = null
    const folderAt = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>('[data-focus-folder]') : null)
    const lightFolder = (el: HTMLElement | null) => {
      if (folderLit === el) return
      folderLit?.classList.remove('focus-folder--drop')
      el?.classList.add('focus-folder--drop')
      folderLit = el
    }
    const hint = liftHint()
    /** The row under the pointer when it is of `from`'s own folder, as a slot of its level (a drop with no lift). */
    const sameFolderAt = (target: EventTarget | null, y: number, from: string): { paths: string[]; fixed: boolean[]; from: number; slot: number } | null => {
      const row = target instanceof Element ? target.closest<HTMLElement>('.tree__row[data-path]') : null
      const list = row?.closest<HTMLElement>('li')?.parentElement ?? null
      const path = row?.dataset.path
      if (row == null || list === null || path === undefined) return null
      const level = levelItems(list)
      const at = level.paths.indexOf(path)
      const i = level.paths.indexOf(from)
      if (at < 0 || i < 0) return null
      return { ...level, from: i, slot: edgeOf(y, row) === 'before' ? at : at + 1 }
    }
    /** The folder a ⌘ drop lands in (D2): the folder row under the pointer, a page row's folder, the single-vault header, or blank sidebar space (YAZ-6782); null for none that takes it. */
    let into: { dir: string; el: HTMLElement } | null = null
    const intoAt = (target: EventTarget | null, from: string): { dir: string; el: HTMLElement } | null => {
      if (!(target instanceof Element)) return null
      let dir: string | null = null
      let el: HTMLElement | null = null
      const row = target.closest<HTMLElement>('.tree__row[data-path]')
      if (row !== null) {
        const path = row.dataset.path
        if (path === undefined || row.dataset.shortcut !== undefined) return null
        dir = path
        el = row
        if (!row.classList.contains('tree__row--dir')) {
          dir = path.slice(0, path.lastIndexOf('/'))
          el = row.closest('ul.tree')?.parentElement?.querySelector<HTMLElement>(':scope > .tree__row--dir') ?? row.closest('.sidebar')?.querySelector<HTMLElement>('.sidebar__header') ?? null
        }
      } else {
        const blank = live.current.blankTargets
        const header = target.closest<HTMLElement>('.sidebar__header')
        if (header !== null && blank?.headerDir != null) {
          dir = blank.headerDir
          el = header
        } else if (target.closest('.sidebar__body') !== null && blank?.blankDir != null) {
          dir = blank.blankDir
          el = blank.blankLight()
        }
      }
      // Never into itself or a folder inside it (S6), never where it stands already (S7), never into another vault (R11).
      if (dir === null || el === null || dir === from || dir.startsWith(`${from}/`) || dir === from.slice(0, from.lastIndexOf('/'))) return null
      const { rootOf: vaultOf } = live.current
      return vaultOf(dir) === vaultOf(from) ? { dir, el } : null
    }
    const lightInto = (next: { dir: string; el: HTMLElement } | null) => {
      if (into?.el === next?.el) return
      into?.el.classList.remove('tree__row--drop', 'sidebar__header--drop')
      next?.el.classList.add(next.el.classList.contains('sidebar__header') ? 'sidebar__header--drop' : 'tree__row--drop')
      into = next
    }
    const showPill = (on: boolean, x = 0, y = 0) => {
      const img = pill.current
      if (img === null) return
      img.style.visibility = on ? '' : 'hidden'
      if (on) img.style.setProperty('transform', `translate(${x + 12}px, ${y + 8}px)`)
    }
    /** Everything of the gesture off; the lift slides home (`cancel`) unless the drop already settled it. */
    const end = () => {
      lightFolder(null)
      lightInto(null)
      hint.remove()
      lifted.current?.cancel()
      lifted.current = null
      reorderFrom.current = null
      pill.current?.remove()
      pill.current = null
      show(null)
    }
    /** The last pointer of the drag, so a ⌘ press or release with no move redraws (D2). */
    let last: { x: number; y: number; target: EventTarget | null } = { x: 0, y: 0, target: null }
    const track = (x: number, y: number, target: EventTarget | null, meta: boolean) => {
      last = { x, y, target }
      const from = reorderFrom.current
      const lift = lifted.current
      if (from === null) return
      if (liftKind.current === 'folder') {
        const next = meta ? intoAt(target, from) : null
        lightInto(next)
        lift?.move(x, y, meta)
        hint.show(x, y, meta ? (next === null ? 'Point at a folder' : intoHint(next.el.querySelector('.tree__label, .sidebar__root-name')?.textContent ?? '')) : HOLD_HINT)
        return
      }
      // A list (R5): over its own list the gap is the marker; anywhere else the old line, the focus folder's light and the pill.
      const away = lift === null || !(target instanceof Node && lift.list.contains(target))
      show(away ? overAt(target, y) : null)
      if (live.current.focusDrop !== undefined) lightFolder(away ? folderAt(target) : null)
      lift?.move(x, y, away)
      showPill(away, x, y)
    }
    return {
      lift: (path: string, row: HTMLElement | undefined, kind: 'list' | 'folder') => {
        end() // a reorder still in flight goes first, with its pill (audit 5)
        reorderFrom.current = path
        liftKind.current = kind
        lifted.current = row === undefined || !row.isConnected ? null : liftRow(row, press.current.y)
        if (kind === 'list') {
          const img = document.createElement('img')
          img.className = 'tree__reorder-pill'
          img.alt = ''
          img.src = dragPill(pillLabel([live.current.finder.nameOf(path)]))
          // With a lift the row itself is the picture: the pill shows only off its list.
          if (lifted.current !== null) img.style.visibility = 'hidden'
          document.body.append(img)
          pill.current = img
        }
      },
      track: (e: MouseEvent) => {
        if (e.buttons === 0) return end()
        track(e.clientX, e.clientY, e.target, e.metaKey)
      },
      /** ⌘ went down or up while a Files row drags (D2): the gap closes or opens again where the pointer is. */
      meta: (on: boolean) => {
        if (reorderFrom.current !== null && liftKind.current === 'folder') track(last.x, last.y, last.target, on)
      },
      /** The release drops on the row under IT, not on the last move's (audit 3): a release off the list saves nothing. */
      drop: (e: MouseEvent) => {
        const from = reorderFrom.current
        if (from === null) return end()
        track(e.clientX, e.clientY, e.target, e.metaKey)
        const lift = lifted.current
        if (liftKind.current === 'folder') {
          const target = into
          if (e.metaKey) {
            end()
            if (target !== null) {
              const { selection: picked, orderedSelectedPaths: ordered, vaultRows: vaults } = live.current
              fileMove.into(target.dir, dragSet(from, picked.paths, ordered, (p) => vaults.has(p)))
            }
            return
          }
          // The gap's slot; with no lift (no layout), the half of the row of the same folder under the pointer.
          const under = lift === null ? sameFolderAt(e.target, e.clientY, from) : null
          const level = lift ?? under
          const slot = lift !== null ? lift.slot() : (under?.slot ?? null)
          const order = level === null ? [] : movedOrder(level.paths.map((path, i) => ({ path, fixed: level.fixed[i] })), level.from, slot)
          lifted.current = null
          end()
          lift?.settle()
          if (level === null || slot === null || order.every((item, i) => item.path === level.paths[i])) return
          const dir = from.slice(0, from.lastIndexOf('/'))
          const save = live.current.saveFolderOrder
          if (save === undefined) return
          const after = order.filter((item) => !item.fixed).map((item) => basename(item.path))
          const before = level.paths.filter((_, i) => !level.fixed[i]).map((path) => basename(path))
          const vault = live.current.rootOf(dir)
          const run = () => {
            save(dir, after)
            // One step of the window's undo list (YAZ-5917): ⌘Z writes the folder's order as it was, once.
            live.current.onReordered?.(live.current.finder.nameOf(from), () => save(dir, before), () => save(dir, after), vault)
          }
          const ask = live.current.allowFileAction
          if (ask !== undefined) void ask(vault).then((ok) => ok && run())
          else run()
          return
        }
        const away = lift === null || !(e.target instanceof Node && lift.list.contains(e.target))
        const over = away ? reorderAt.current : overFor(lift.slot(), lift.from, lift.paths)
        const folder = away ? (folderAt(e.target)?.dataset.focusFolder ?? null) : null
        // The drop on its own list settles into the gap; any other drop puts the row back.
        if (!away) lifted.current = null
        end()
        if (!away) lift?.settle()
        if (live.current.focusDrop?.(from, over, folder) === true) return
        if (over === null || over.path === from) return
        const order = orderRef.current
        if (!order.includes(from)) return // not a row of the shown tab's list (YAZ-2631 R24): nothing is written
        const without = order.filter((p) => p !== from)
        const i = without.indexOf(over.path)
        if (i < 0) return
        const at = over.edge === 'before' ? i : i + 1
        if (order[at] === from) return // the row already stands there: nothing is written
        const next = [...without.slice(0, at), from, ...without.slice(at)]
        const before = [...order]
        const save = live.current.saveOrder
        save(next)
        // One step of the window's undo list (YAZ-5917): ⌘Z writes the list's order as it was.
        live.current.onReordered?.(live.current.finder.nameOf(from), () => save(before), () => save(next))
      },
      end,
    }
  }, [orderRef, fileMove])
  // A spring left armed when the panel goes would open a folder of a tree that is gone.
  useEffect(
    () => () => {
      if (spring.current !== null) clearTimeout(spring.current)
      pill.current?.remove()
    },
    [],
  )
  /**
   * After the OS drag (YAZ-3254 D4) no `dragend` comes back. A drop inside the window is marked in the
   * CAPTURE phase, so a drop a handler stops still counts (S30), and the drag clears once the drop's
   * targets ran. The first pointer move with no button down is the drag's end: the moves before the
   * OS drag takes over still hold the button. Where the drag ended is told by where it was last
   * (audit 4, 13): the OS drag fires `dragenter` and `dragover` while it is over the window, and a
   * `dragleave` with no `relatedTarget` when it leaves. Only a drag that left, and did not drop
   * inside, ended outside the window, and App's box asks (D9B, S26). A cancelled drag outside looks
   * the same (S29). A drag that ends over a place that takes no drop, and a quick flick whose button
   * came up before the OS drag began, never left: nothing asks (S30). A drag that another window of
   * the app took left too, but main says so (`file:drag-landed`, YAZ-3263): it counts as a drop inside.
   *
   * On macOS main also watches the button (YAZ-3294 D24): at the release it pushes `file:drag-ended`
   * with the drag's paths, and that ends the drag at once, the pointer still over Finder (S80). It
   * also says whether the release was over Finder or the desktop: a drop anywhere else asks nothing (YAZ-5840 D1). The
   * first move stays the fallback (S82). One end per drag: whichever comes first; the other finds
   * no drag and does nothing. A push of other paths is no end of this drag.
   */
  useEffect(() => {
    const marked = () => {
      if (dragging.current.length > 0) droppedInside.current = true
    }
    const dropped = () => {
      if (dragging.current.length > 0) fileMove.end()
    }
    const over = () => {
      leftWindow.current = false
    }
    const left = (e: DragEvent) => {
      if (e.relatedTarget === null) leftWindow.current = true
    }
    // `overFinder`: main's word at the release (YAZ-5840 D1). A drop on another app, the Dock or the menu bar
    // made no copy, and asks nothing. The first move, the fallback (S82), has no such word: it asks as before.
    const ended = (overFinder = true) => {
      const paths = dragging.current
      const outside = leftWindow.current && !droppedInside.current && overFinder
      fileMove.end()
      if (outside) live.current.finder.onDraggedOut(paths)
    }
    const moved = (e: MouseEvent) => {
      // An armed row (YAZ-3467 D1): a release first was a click; LIFT_PX from the press, it lifts.
      // A reorder lifts only on a move that is mostly up or down (YAZ-5916 Q2): a sideways wobble stays a click.
      const pending = armed.current
      if (pending !== null) {
        const dx = e.clientX - press.current.x
        const dy = e.clientY - press.current.y
        if (e.buttons === 0) armed.current = null
        else if (pending.vertical ? liftsAt(dx, dy) : Math.hypot(dx, dy) >= LIFT_PX) {
          armed.current = null
          pending.fire()
        }
      }
      if (reorderFrom.current !== null) return reorderGesture.track(e)
      if (pending !== null || e.buttons !== 0 || dragging.current.length === 0) return
      ended()
    }
    const pressed = (e: MouseEvent) => {
      press.current = { x: e.clientX, y: e.clientY }
      armed.current = null
      if (reorderFrom.current !== null) reorderGesture.end()
    }
    // A reorder's release is no click (audit 1): Chromium still clicks a row after its stopped
    // `dragstart`, and the old HTML5 drag never did. A click follows a release only on the row the
    // press was on: so only a release on the dragged row arms this, and it takes only the next click,
    // and only on that row. Any other click, or the next task, clears it.
    // Since YAZ-5916 a lifted row takes no pointer events, so the release lands on the row under it and Chromium
    // clicks the rows' common parent: a lift's release takes the next click of this task anywhere in the page.
    let releasedOn: Element | null = null
    const swallow = (e: MouseEvent) => {
      const row = releasedOn
      releasedOn = null
      window.removeEventListener('click', swallow, true)
      if (row === null || !(e.target instanceof Node) || !row.contains(e.target)) return
      e.stopPropagation()
      e.preventDefault()
    }
    // The release: an armed row was a click (D1); a reorder drops on the row under it (D2).
    const released = (e: MouseEvent) => {
      armed.current = null
      const from = reorderFrom.current
      if (from === null) return
      const hadLift = lifted.current !== null
      reorderGesture.drop(e)
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.tree__row') : null
      if (!hadLift && row?.dataset.path !== from) return
      releasedOn = hadLift ? document.body : row
      window.addEventListener('click', swallow, true)
      setTimeout(() => {
        releasedOn = null
        window.removeEventListener('click', swallow, true)
      })
    }
    // Esc, or the window losing focus, ends a reorder and saves nothing (D2). That Esc is the reorder's
    // alone (audit 2): the row under it does not also clear the selection.
    const keyed = (e: KeyboardEvent) => {
      if (e.key === 'Meta' && reorderFrom.current !== null) return reorderGesture.meta(true)
      if (e.key !== 'Escape' || reorderFrom.current === null) return
      e.preventDefault()
      e.stopPropagation()
      reorderGesture.end()
    }
    const unkeyed = (e: KeyboardEvent) => {
      if (e.key === 'Meta' && reorderFrom.current !== null) reorderGesture.meta(false)
    }
    const blurred = () => {
      armed.current = null
      if (reorderFrom.current !== null) reorderGesture.end()
    }
    window.addEventListener('drop', marked, true)
    window.addEventListener('drop', dropped)
    window.addEventListener('dragenter', over, true)
    window.addEventListener('dragover', over, true)
    window.addEventListener('dragleave', left, true)
    window.addEventListener('mousemove', moved, true)
    window.addEventListener('mousedown', pressed, true)
    window.addEventListener('mouseup', released, true)
    window.addEventListener('keydown', keyed, true)
    window.addEventListener('keyup', unkeyed, true)
    window.addEventListener('blur', blurred)
    const offLanded = api.file.onDragLanded(({ paths }) => {
      if (dragging.current.length > 0 && sameItems(dragging.current, paths)) droppedInside.current = true
    })
    const offEnded = api.file.onDragEnded(({ paths, overFinder }) => {
      if (dragging.current.length > 0 && sameItems(dragging.current, paths)) ended(overFinder)
    })
    return () => {
      offLanded()
      offEnded()
      window.removeEventListener('drop', marked, true)
      window.removeEventListener('drop', dropped)
      window.removeEventListener('dragenter', over, true)
      window.removeEventListener('dragover', over, true)
      window.removeEventListener('dragleave', left, true)
      window.removeEventListener('mousemove', moved, true)
      window.removeEventListener('click', swallow, true)
      window.removeEventListener('mousedown', pressed, true)
      window.removeEventListener('mouseup', released, true)
      window.removeEventListener('keydown', keyed, true)
      window.removeEventListener('keyup', unkeyed, true)
      window.removeEventListener('blur', blurred)
    }
  }, [fileMove, reorderGesture])

  const reorder: TreeReorder = useMemo(
    () => ({
      over: reorderOver,
      // The reorder arms as a move does (YAZ-3467 D2), and lifts LIFT_PX from the press.
      start: (path, row) => {
        armed.current = { fire: () => reorderGesture.lift(path, row, 'list'), vertical: true }
      },
    }),
    [reorderOver, reorderGesture],
  )
  /** A Files row's Manual drag (YAZ-5916 D2): it reorders its own folder; ⌘ moves it into one. One identity for the hook's life. */
  const manual: TreeReorder = useMemo(
    () => ({
      over: null,
      start: (path, row) => {
        armed.current = { fire: () => reorderGesture.lift(path, row, 'folder'), vertical: true }
      },
    }),
    [reorderGesture],
  )

  return { fileMove, reorder, manual }
}

/** Two answers about the clipboard that say the same: the verb and the paths, in order. */
const sameClip = (a: FileClipState, b: FileClipState): boolean => a === b || (a !== null && b !== null && a.op === b.op && a.paths.length === b.paths.length && a.paths.every((p, i) => p === b.paths[i]))

export function useFileClipboard(
  /** The first vault's root: where ⌘V pastes with no selection, in a window with one vault. */
  root: string,
  /** The vault that holds a path (YAZ-2602): a paste is judged by the vault it lands in. */
  vaultOf: (path: string) => SidebarVault,
  /** The vault rows' paths; empty with one vault. */
  vaultRows: ReadonlyMap<string, string>,
  menu: MenuTargets | null,
  selection: TreeSelection,
  orderedSelectedPaths: () => string[],
  dirs: string[],
  refresh: (root: string) => void,
  openTo: (file: string, top?: string) => void,
  clipboardRef: { current: SidebarClipboard | null },
  onNotice: (message: string, kind?: NoticeKind, type?: NoticeType) => void,
  /** A Paste of a Cut, a move in from Finder (YAZ-3255 D10): App records it and says the toast with Undo. */
  onMoved: (gesture: MovedGesture, text: string, skipped: boolean) => void,
  /** ⌘⌫ (YAZ-3272 D20): the Sidebar's delete door — the question, then App's list delete door. */
  askDelete: (paths: string[]) => void,
  /** A paste into a read-only vault asks first (YAZ-4939): App's sheet, true = go on. Absent: every paste goes. */
  allowFileAction?: (root: string) => Promise<boolean>,
) {
  /**
   * Main's ONE app-wide file clipboard (🔒 D1): `{ count, op, paths }` or null, pushed to every
   * window on every change, so a menu opened here can label "Paste N items" for a copy made in
   * another window on another vault. Session-only, never persisted. A window opened AFTER a clip
   * reads the current state on mount (`clipState`), so its Paste is labelled from the start. It reads
   * again on each window focus (YAZ-3265 D13): back from a ⌘C in Finder, main answers Finder's files,
   * and "Paste N items" counts them. A Paste of Finder's files is a copy: not on the undo list (D14). This cached value
   * only labels the menu and gates ⌘V: each paste reads the clip FRESH and pastes that one (YAZ-3266, `pasteInto`).
   */
  const [clip, setClip] = useState<FileClipState>(null)
  /** Pushes seen so far: a read lands only when none came since it began (a push is newer than the read). */
  const pushes = useRef(0)
  /** False once unmounted: a read that answers late writes no state. */
  const live = useRef(true)
  /**
   * Read main's clip now (`clipState`) and keep it, unless a push came while the read was in flight. The same clipboard
   * keeps its value: a focus that changed nothing leaves an open Paste sheet open. Answers what main said.
   */
  const readClip = useCallback(async (): Promise<FileClipState> => {
    const at = pushes.current
    const state = await api.file.clipState()
    if (live.current && pushes.current === at) setClip((was) => (sameClip(was, state) ? was : state))
    return state
  }, [])
  useEffect(() => {
    // Subscribe FIRST, then read: a push that lands while a read is in flight is newer than the
    // read and must win — each read counts the pushes and lands only when none came since it began.
    live.current = true
    const unsubscribe = api.file.onClipChanged((state) => {
      pushes.current += 1
      setClip(state)
    })
    // An empty clipboard is the honest fallback of a failed read; the next push corrects it.
    const read = () => void readClip().catch(() => undefined)
    read()
    window.addEventListener('focus', read)
    return () => {
      live.current = false
      unsubscribe()
      window.removeEventListener('focus', read)
    }
  }, [readClip])

  /**
   * Cut / Copy: hand the ordered paths to main (🔒 D1) and SAY SO — every clipboard write confirms
   * (YAZ-1341), and a refusal is reported, never swallowed. The selection stands: acting on it is
   * not the same as ending it (YAZ-1337). It says the items by kind and names them, as every gesture
   * toast does: "Cut 1 folder and 2 files (Projects, Todo.md, Plan.md)" (YAZ-3293 D23, YAZ-3305).
   */
  const clipTo = useCallback(
    (paths: string[], op: 'copy' | 'cut') => {
      const what = namedItems(paths.map((path) => onDisk(path, dirs.includes(path) ? 'dir' : 'file')))
      api.file.clip({ paths, op }).then(
        () => onNotice(op === 'cut' ? `Cut ${what}` : `Copied ${what}`, op, 'clipboard'),
        (err: unknown) => onNotice(`Can't ${op}: ${err instanceof Error ? err.message : String(err)}`, 'error'),
      )
    },
    [onNotice, dirs],
  )

  /**
   * Paste into `dir` (🔒 D2–D4): PER-ENTRY results, so one bad entry never hides the rest — the
   * notice counts both halves and names the first failure. The target opens (the synthetic-child
   * idiom `startCreate` uses) and the tree refreshes EXPLICITLY: a copy moves nothing, so no
   * `fileRenamed` broadcast repairs it, and the watcher's add echo is a courtesy, not a contract
   * (`refresh` is idempotent). A CUT is a move, and a COPY lands as main wrote it: neither removes a
   * value from a page (YAZ-4713 C9 — a value no page shows is listed in the page's properties, with Clear).
   * The vault is the one `dir` is in (YAZ-2602 S46): a paste from another vault of this window is
   * judged as a paste from another window is.
   */
  const runPaste = useCallback(
    // `top`: the copy of Focus or Favorites the paste came from (YAZ-3131 S21), which opens the folder there too.
    // `confirmed`: the clip a fresh read answered (YAZ-3266). It decides the undo record and the sound, and main
    // pastes only it: another clip on the clipboard by now pastes nothing and fails `CONFLICT`.
    async (dir: string, confirmed: NonNullable<FileClipState>, top?: string) => {
      const { root: vault, index } = vaultOf(dir)
      try {
        const res = await api.file.paste({ targetDir: dir, expect: { op: confirmed.op, paths: confirmed.paths } })
        openTo(`${dir}/x`, top)
        refresh(vault)
        // Each item that did not land, by its page name; the titles are read only when one did not.
        const titles = res.failed.length === 0 ? undefined : pathTitles(index.records, index.folders)
        const failed = titles === undefined ? [] : res.failed.map((f) => `${pageName(vault, f.from, titles)} — ${f.message}`)
        // A Paste of a Cut is a move gesture (YAZ-3255 S39): its moves go on the undo list.
        const gesture: MovedGesture | null = confirmed.op !== 'cut' ? null : { moves: res.pasted.map(({ from, to, kind }) => ({ oldPath: from, newPath: to, kind })) }
        // What landed, by kind and by its name on disk (YAZ-3293 D23): a copy may have a new free name.
        const pasted = res.pasted.map(({ to, kind }) => onDisk(to, kind))
        const text = gestureNotice(res.pasted.length === 0 ? null : `Pasted ${namedItems(pasted)}`, failed, "Couldn't paste")
        // Nothing ran: EVERY entry was a cut into the folder it is already in (skipped silently, D2) — nothing went wrong.
        if (text === null) onNotice('Nothing to paste', 'info')
        else if (res.pasted.length === 0) onNotice(text, 'error')
        // What landed is said with Undo when it was a move (D11). A copy plays its land sound here;
        // a move plays it in App's `onMoved`, so the gesture has ONE sound (YAZ-3267 D15, S54).
        else if (gesture === null) {
          playGestureSound('land')
          // A paste that skipped an item has no type: it shows with Copy toasts off (YAZ-3303 D2).
          onNotice(text, 'paste', unlessFailed('clipboard', res.failed))
        }
        else onMoved(gesture, text, res.failed.length > 0)
      } catch (err: unknown) {
        // The clipboard changed after the read (YAZ-3266): nothing was pasted. Say so, and read it again for the menu's label.
        if (err instanceof BridgeRequestError && err.code === 'CONFLICT') {
          onNotice(CLIP_CHANGED, 'info')
          void readClip().catch(() => undefined)
        } else onNotice(`Can't paste: ${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },
    [vaultOf, refresh, openTo, onNotice, onMoved, readClip],
  )

  /**
   * Paste's one door, the menu's and ⌘V's: it pastes at once — a paste clears no value (YAZ-4713 C9), so D21's sheet is gone.
   * The clip is read FRESH first (YAZ-3266), never taken from the window's cached `clip`: the system clipboard can change
   * with no event (text copied in a page), and main pastes what it holds at paste time. That one answer decides the
   * undo record and the sound, and the paste carries it, so main runs that clip or nothing.
   */
  const pasteInto = useCallback(
    async (dir: string, top?: string) => {
      const target = vaultOf(dir).root
      if (allowFileAction !== undefined && !(await allowFileAction(target))) return
      let now: FileClipState
      try {
        now = await readClip()
      } catch (err: unknown) {
        return onNotice(`Can't paste: ${err instanceof Error ? err.message : String(err)}`, 'error')
      }
      if (now === null) return onNotice('Nothing to paste', 'info')
      // A paste of a CUT moves the items out of their vault (YAZ-4985): each other vault they leave asks too — one of this
      // window, or one the app knows that only ANOTHER window shows (the cut was made there). App's door reads that vault's
      // own Read only. A path in no vault the app knows is no vault's file.
      if (allowFileAction !== undefined && now.op === 'cut') {
        const known = storage.listVaults().map((vault) => vault.path)
        const from = new Set(now.paths.flatMap((path) => {
          const here = vaultOf(path).root
          const vault = path.startsWith(`${here}/`) ? here : rootOfPath(known, path)
          return vault !== null && vault !== target ? [vault] : []
        }))
        for (const vault of from) if (!(await allowFileAction(vault))) return
      }
      await runPaste(dir, now, top)
    },
    [runPaste, readClip, onNotice, vaultOf, allowFileAction],
  )

  /**
   * ⌘V's target (D6, YAZ-1674): beside the FIRST ordered selected row — a dir → into it, a file →
   * its parent (the "New page" rule, `targetDirFor`) — or the vault root with no selection at all.
   * With two or more vaults no selection names no vault (YAZ-2602 S10): null, and nothing is pasted.
   */
  const pasteTargetDir = useCallback((): string | null => {
    const first = orderedSelectedPaths()[0]
    if (first === undefined) return vaultRows.size > 0 ? null : root
    return targetDirFor({ type: dirs.includes(first) || vaultRows.has(first) ? 'dir' : 'file', path: first }, root)
  }, [orderedSelectedPaths, dirs, vaultRows, root])

  /**
   * The chords' handle (D6 amended, YAZ-1674): App's window listener asks these two verbs; the
   * rules stay HERE. Cut / Copy need a selection ≥1 (since D9 a plain click is one); Paste needs
   * a non-empty clipboard; an open context menu owns the verbs outright (its items ARE them).
   * Rewritten whenever a rule input changes, emptied on unmount (`selectionRef`'s idiom) — a
   * collapsed sidebar has no tree to paste into or read an order from. A selection that holds a
   * vault row has no Cut and no Copy (YAZ-2602 S18): a vault is not a file to clip.
   *
   * ⌘⌫ (YAZ-3272 D20) is the third verb, on Cut's rules: a selection, no open menu, no vault row in it
   * (a vault is no file, S72). It asks the delete door for the ordered selection, as the menu's Delete does.
   */
  useEffect(() => {
    /** Cut, Copy and Delete act on a selection with no vault row in it, while no context menu stands. */
    const onSelection = (): boolean => menu === null && selection.paths.size > 0 && ![...selection.paths].some((path) => vaultRows.has(path))
    clipboardRef.current = {
      cutOrCopy: (op) => {
        if (!onSelection()) return false
        clipTo(orderedSelectedPaths(), op)
        return true
      },
      delete: () => {
        if (!onSelection()) return false
        askDelete(orderedSelectedPaths())
        return true
      },
      paste: () => {
        if (menu !== null || clip === null) return false
        const dir = pasteTargetDir()
        if (dir === null) onNotice('Select a vault or a folder first')
        // The copy of the first selected row (YAZ-3131 S21): the folder opens in that copy too.
        else void pasteInto(dir, selection.copies?.get(orderedSelectedPaths()[0] ?? ''))
        return true
      },
    }
    return () => {
      clipboardRef.current = null
    }
  }, [clipboardRef, menu, selection, vaultRows, clip, clipTo, orderedSelectedPaths, pasteInto, pasteTargetDir, onNotice, askDelete])

  /**
   * Finder's items dropped into `dir` (YAZ-3253 D3, D9A): `fs:import` moves them in, or copies them
   * from another disk; the app clipboard is not touched. Then the paste's own steps: the folder
   * opens, the tree reads again (the watcher's echo is a courtesy), and ONE notice counts what
   * landed and names the first item that did not (S19). An item of another open vault says the rule
   * of drags between vaults (S22). Items that come from outside every vault left no folder of it,
   * and no value is cleared (YAZ-4713 C9). Copies are not moves: only `moved` goes on the undo list, and
   * its toast has Undo (YAZ-3255 S18, S40).
   */
  const importFiles = useCallback(
    async (dir: string, paths: string[]) => {
      const { root: vault } = vaultOf(dir)
      // Finder's drop is a paste from outside: a read-only vault asks first (YAZ-4939).
      if (allowFileAction !== undefined && !(await allowFileAction(vault))) return
      try {
        const { moved, copied, failed } = await api.file.import({ paths, targetDir: dir })
        if (moved.length + copied.length > 0) {
          openTo(`${dir}/x`)
          refresh(vault)
        }
        // What landed, by kind and by name on disk (YAZ-3293 D23).
        const named = (items: typeof moved) => namedItems(items.map(({ to, kind }) => onDisk(to, kind)))
        const done =
          moved.length + copied.length === 0 ? null
          : copied.length === 0 ? `Moved ${named(moved)} from Finder`
          : moved.length === 0 ? `Copied ${named(copied)} from another disk`
          : `Moved ${named(moved)}, copied ${named(copied)} from another disk`
        if (done === null && failed.length > 0 && failed.every((f) => f.message === BETWEEN_VAULTS)) return onNotice(BETWEEN_VAULTS, 'info')
        const text = gestureNotice(done, failed.map((f) => `${basename(f.from)} — ${f.message}`), "Couldn't move")
        // Every item hidden (S20): nothing landed, and nothing to say.
        if (text === null) return
        if (done === null) onNotice(text, 'error')
        // Copies only: the land sound is played here; with a move it is App's, in `onMoved` (YAZ-3267 D15, S54).
        else if (moved.length === 0) {
          playGestureSound('land')
          onNotice(text, 'paste', unlessFailed('clipboard', failed))
        }
        else onMoved({ moves: moved.map(({ from, to, kind }) => ({ oldPath: from, newPath: to, kind })) }, text, failed.length > 0)
      } catch (err: unknown) {
        onNotice(`Can't move: ${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },
    [vaultOf, refresh, openTo, onNotice, onMoved, allowFileAction],
  )

  return { clip, clipTo, pasteInto, importFiles }
}

export function useInlineEdits(
  /** The top of a list tab, in a window with one vault: its root. Null with two or more, where no one folder stands above the rows. */
  root: string | null,
  /** The vault that holds a path (YAZ-2602 R4): a new page is made as the vault it is made in makes one. */
  vaultOf: (path: string) => SidebarVault,
  menu: MenuTargets | null,
  setMenu: (menu: MenuTargets | null) => void,
  favoriteNodes: TreeNode[],
  focusNodes: TreeNode[],
  onLensChange: (lens: SidebarLens) => void,
  refresh: (root: string) => void,
  onOpenFile: (path: string) => void,
  onRenameFile: (oldPath: string, newPath: string, kind: TreeNode['type']) => Promise<void>,
  onRetitle: (path: string, title: string, kind: TreeNode['type']) => Promise<void>,
  openTo: (file: string, top?: string) => void,
  /** A placed create's item, made on disk (YAZ-4782): it joins the Focus or the Favorites list at `place`. */
  onPlace?: (place: CreatePlace, path: string) => void,
  /** A New … in a read-only vault asks first (YAZ-4939), before the name field opens: App's sheet, true = go on. Absent: the field opens at once. */
  allowFileAction?: (root: string) => Promise<boolean>,
) {
  const [creating, setCreating] = useState<{ kind: CreateKind; seed: string; parentDir: string; top: string | null; place?: CreatePlace } | null>(null)
  const [renamingEntry, setRenamingEntry] = useState<{ path: string; kind: 'file' | 'dir'; top: string | null } | null>(null)

  /**
   * The name field for a new `kind` in `targetDir`, as the right-click "New …" opens it: the menu's row, or the New… box
   * (⌘N, YAZ-3556 D4), which asks for it in Files with no menu open.
   */
  const startCreateNow = useCallback(
    (kind: CreateKind, seed: string, at: { targetDir: string; lens: SidebarLens; top: string | null; place?: CreatePlace | null }) => {
      const menu = at
      // A New … on the Focus or the Favorites tab with a place in its list (YAZ-4782: a pinned file row, a focus folder,
      // blank space): the field opens there, on the tab, and the item joins the list there (`submitCreate`). The tab
      // stays: no hop to Files, and no folder to open — the row, the folder or the list's end is on show.
      if (at.place != null) {
        setCreating({ kind, seed, parentDir: at.targetDir, top: at.top, place: at.place })
        return
      }
      // Favorites and Focus each show a SUBSET of the vault (YAZ-1766 3B1, YAZ-2619 S36): a target dir
      // the tab does not hold — or the root on a tab with no rows — would give the input nowhere to
      // mount, so the create moves to Files, where the `openTo` below opens that dir.
      // A FOLDER made at the root goes there too: it is no item of the list, so the tab would never
      // show it. A page made there opens as a tab, so it stays (YAZ-2619 R18, YAZ-2845 D2).
      // The reveal hop's rule (D10), applied to the other gesture that needs a row. With two or more
      // vaults a vault's root is held only as its row (YAZ-2602), and neither tab has that row (YAZ-2631 D1).
      const shown = menu.lens === 'favorites' ? favoriteNodes : menu.lens === 'focus' ? focusNodes : null
      // A dir at or under the right-clicked row's top row is on show in that copy (YAZ-4782): `shown` holds the top level
      // alone, and a pinned folder in a focus or a favorite folder — and its subfolders — stand in that folder's tree instead.
      const inCopy = menu.top !== null && (menu.targetDir === menu.top || menu.targetDir.startsWith(`${menu.top}/`))
      const toFiles = shown !== null && !inCopy && (menu.targetDir === root ? shown.length === 0 || kind === 'dir' : findDirNode(shown, menu.targetDir) === null)
      // The input renders inside the target dir's children, so that dir must be open — and its
      // vault's row with it; `openTo` opens every dir ABOVE the given path, so a synthetic child opens targetDir itself.
      // In a copy of Focus or Favorites it opens there too, and in that copy alone (YAZ-3131 S20).
      openTo(`${menu.targetDir}/x`, shown === null || toFiles ? undefined : (menu.top ?? undefined))
      if (toFiles) onLensChange('files')
      // The copy this tab's row stands under means nothing in Files, which draws each row once (YAZ-2845 D1).
      setCreating({ kind, seed, parentDir: menu.targetDir, top: toFiles ? null : menu.top })
    },
    [root, favoriteNodes, focusNodes, onLensChange, openTo],
  )

  /** The door every New … takes (YAZ-4939): a read-only vault asks first, then the field opens. */
  const startCreateAt = useCallback(
    (kind: CreateKind, seed: string, at: { targetDir: string; lens: SidebarLens; top: string | null; place?: CreatePlace | null }) => {
      if (allowFileAction === undefined) startCreateNow(kind, seed, at)
      else void allowFileAction(vaultOf(at.targetDir).root).then((ok) => ok && startCreateNow(kind, seed, at))
    },
    [allowFileAction, vaultOf, startCreateNow],
  )

  const startCreate = useCallback(
    (kind: CreateKind, seed = '') => {
      if (menu === null || menu.targetDir === null) return
      startCreateAt(kind, seed, { targetDir: menu.targetDir, lens: menu.lens, top: menu.top, place: menu.place })
      setMenu(null)
    },
    [menu, startCreateAt],
  )

  const submitCreate = useCallback(
    async (name: string) => {
      if (creating === null) return
      const { root: vault, index } = vaultOf(creating.parentDir)
      // A board needs no index: it has no title and no ID (YAZ-3028 D9).
      if (creating.kind === 'drawing' || creating.kind === 'diagram') {
        const board = await createBoardFile(vault, creating.parentDir, name, creating.kind, creating.seed)
        setCreating(null)
        refresh(vault)
        if (creating.place !== undefined) onPlace?.(creating.place, board)
        onOpenFile(board)
        return
      }
      // Until the index lands the vault's kind is not known (YAZ-2523 🔒 V5), and it decides what is written.
      if (index.resolve === null) throw new Error('Vault index is still loading — try again in a moment')
      // What was typed is the TITLE (YAZ-2420 🔒 D6, D20): the name on disk is built from it.
      // In a vault that does not use IDs it is the name itself (YAZ-2523 🔒 V3).
      let page: string | null = null
      let made: string
      // A card file (YAZ-5101): what was typed is its title, on its card line (YAZ-5308), and the file is named
      // after it (`cardFileName`). Its tab opens in Edit card, on the empty card.
      if (creating.kind === 'card') made = page = await createCardFile(creating.parentDir, name)
      else if (creating.kind === 'dir') {
        made = folderPath(creating.parentDir, name, index.ids)
        await api.createDir({ path: made, ...(index.ids && { title: name }) })
      } else made = page = await createPage(creating.parentDir, name, index.ids)
      setCreating(null)
      refresh(vault)
      // In the list where the New … was picked (YAZ-4782), before the page opens, so its tab lights the new row.
      if (creating.place !== undefined) onPlace?.(creating.place, made)
      if (page !== null) onOpenFile(page)
    },
    [creating, refresh, onOpenFile, vaultOf, onPlace],
  )

  const cancelCreate = useCallback(() => setCreating(null), [])

  const submitRename = useCallback(
    async (name: string) => {
      if (renamingEntry === null) return
      const { path, kind } = renamingEntry
      setRenamingEntry(null)
      // App owns the whole flow (and routes failures to the passive notice — never a dialog);
      // the tree row follows via the watcher's unlink+add refresh. What was typed for a page or
      // a folder is its TITLE (YAZ-2420 🔒 D16); for any other file, its name.
      if (kind === 'dir' || isMarkdown(path)) return onRetitle(path, name, kind)
      const target = renamedPath(path, name)
      if (target === path) return // same name = no-op
      await onRenameFile(path, target, 'file')
    },
    [renamingEntry, onRenameFile, onRetitle],
  )

  const renaming: PendingRename | null = useMemo(
    () => (renamingEntry === null ? null : { path: renamingEntry.path, top: renamingEntry.top, title: vaultOf(renamingEntry.path).index.ids, onSubmit: submitRename, onCancel: () => setRenamingEntry(null) }),
    [renamingEntry, submitRename, vaultOf],
  )

  const pending: PendingCreate | null = useMemo(
    () =>
      creating === null
        ? null
        : {
            kind: creating.kind,
            seed: creating.seed,
            parentDir: creating.parentDir,
            top: creating.top,
            ...(creating.place !== undefined && { place: creating.place }),
            onSubmit: submitCreate,
            onCancel: cancelCreate,
          },
    [creating, submitCreate, cancelCreate],
  )

  return { setRenamingEntry, startCreate, startCreateAt, renaming, pending }
}
