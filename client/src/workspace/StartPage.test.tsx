/**
 * The new tab page (YAZ-2663 D3, D4): three columns off the open history, the favorites and the
 * Files tree. The bridge is the jsdom stub pattern (App.test.tsx), so the real storage, tree feed
 * and api modules run against it. The rules of the third column are `recentlyClosed.test.ts`'s.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { defaultAppState, defaultFolderState, defaultRightPanelIdentity, type AppState, type FocusFolder, type ListScope, type OpenStat, type TreeNode, type WindowIdentity } from '@shared/types'
import { storage } from '../lib/storage'
import { useVaultListsHere } from '../lists/useVaultListsHere'
import { StartPage as Page, type StartPageProps } from './StartPage'
import { useEscapeLast } from '../lib/escapeOrder'
import { recentlyClosed } from './recentlyClosed'
import startCss from './startPage.css?inline'
import { HOVER_PREVIEW_DWELL_MS } from '../sidebar/HoverPreviewHost'
import { placeOf } from '../test-placeName'

// The REAL rules of the third column behind a counter (R5): a test can say when the page ran them.
vi.mock('./recentlyClosed', async (importOriginal) => {
  const real = await importOriginal<typeof import('./recentlyClosed')>()
  return { ...real, recentlyClosed: vi.fn(real.recentlyClosed) }
})
// The sidebar's page panel (YAZ-3403): a stand-in that says which page it shows.
vi.mock('../sidebar/PagePreview', () => ({ default: ({ name }: { name: string }) => <div className="page-preview" aria-label={`Preview of ${name}`} /> }))

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const NOW = 1_800_000_000_000
const HOUR = 3_600_000

let root: Root | null = null
let container: HTMLElement | null = null
/** A fresh vault per test: the tree feed keeps the newest tree of each root for the life of the module. */
let seq = 0
const vault = (name = 'v') => `/${name}${++seq}`

const file = (path: string, kind: 'markdown' | 'pdf' | 'drawing' | null = 'markdown'): TreeNode => ({ type: 'file', name: path.slice(path.lastIndexOf('/') + 1), path, size: 1, mtime: 1, kind })
const dir = (path: string, children: TreeNode[] = []): TreeNode => ({ type: 'dir', name: path.slice(path.lastIndexOf('/') + 1), path, children })
const used = (score: number, ago = 0): OpenStat => ({ score, last: NOW - ago })

interface Fixture {
  /** Each vault's tree, by its root: the keys are the vaults of the window, in its order. */
  trees: Record<string, TreeNode[]>
  opens?: Record<string, Record<string, OpenStat>>
  /** Each vault's closed pages (YAZ-3487 D9): file → when it closed. */
  closed?: Record<string, Record<string, number>>
  favorites?: Record<string, string[]>
  favoritesOrder?: string[]
}

function installBridge({ trees, opens = {}, closed = {}, favorites = {}, favoritesOrder = [] }: Fixture) {
  const stateChanged = new Set<(next: AppState) => void>()
  const favoritesChanged = new Set<(change: { root: string; scope: ListScope }) => void>()
  const roots = Object.keys(trees)
  // The first two vaults have a name of their own: what the app calls them, and what a row's tag says (S20).
  const state: AppState = { ...defaultAppState(), favoritesOrder, folders: Object.fromEntries(roots.map((vaultRoot, at) => [vaultRoot, { ...defaultFolderState(), opens: opens[vaultRoot] ?? {}, closed: closed[vaultRoot] ?? {}, name: ['Pages', 'Work'][at] ?? null }])) }
  const bridge = {
    tree: vi.fn(async (vaultRoot: string) => ({ root: vaultRoot, tree: trees[vaultRoot] ?? [], generatedAt: 1 })),
    // App's reader of the window's lists asks for focus too (`useVaultListsHere`); this page shows none of it.
    focus: { get: vi.fn(async () => [] as string[]), set: vi.fn(async () => undefined), onChanged: vi.fn(() => () => undefined) },
    // The focus folders (YAZ-4460): none unless a test seeds them.
    focusFolders: { get: vi.fn(async (_root: string, _scope?: unknown): Promise<FocusFolder[]> => []), set: vi.fn(async (_root: string, _scope: unknown, _folders: readonly FocusFolder[]) => undefined), onChanged: vi.fn((_listener: (change: { root: string; scope: ListScope }) => void) => () => undefined) },
    favoriteFolders: { get: vi.fn(async (_root: string, _scope?: unknown): Promise<FocusFolder[]> => []), set: vi.fn(async (_root: string, _scope: unknown, _folders: readonly FocusFolder[]) => undefined), onChanged: vi.fn((_listener: (change: { root: string; scope: ListScope }) => void) => () => undefined) },
    favorites: {
      get: vi.fn(async (vaultRoot: string, _scope?: ListScope): Promise<string[]> => favorites[vaultRoot] ?? []),
      onChanged: vi.fn((listener: (change: { root: string; scope: ListScope }) => void) => {
        favoritesChanged.add(listener)
        return () => favoritesChanged.delete(listener)
      }),
    },
    shell: { openDefault: vi.fn(async ({ path }: { path: string }) => ({ path })) },
    state: {
      get: vi.fn(async () => state),
      onChange: vi.fn((listener: (next: AppState) => void) => {
        stateChanged.add(listener)
        return () => stateChanged.delete(listener)
      }),
    },
    window: { identity: vi.fn(async (): Promise<WindowIdentity> => ({ id: 'w1', root: roots[0], roots, file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files' })), open: vi.fn(async () => undefined) },
  }
  Object.defineProperty(window, 'yaseenDocs', { value: bridge, configurable: true, writable: true })
  return {
    bridge,
    state,
    trees,
    favorites,
    favoritesChanged,
    emitState: (next: AppState) => act(async () => stateChanged.forEach((listener) => listener(next))),
    emitFavorites: (vaultRoot: string) => act(async () => favoritesChanged.forEach((listener) => listener({ root: vaultRoot, scope: 'vault' }))),
  }
}

/** The page's props with no Favorites: the test's `StartPage` reads them as App does. */
type Props = Omit<StartPageProps, 'favorites'> & Partial<Pick<StartPageProps, 'favorites'>>
const NO_SWITCH = { focus: false, favorites: false }
const quiet = (): void => undefined
/**
 * The page as App draws it (YAZ-4450): its Favorites come from App's one reader of the window's lists, `useVaultListsHere`,
 * over the same bridge — one read for each vault when it joins, and one more on each `favorites:changed`.
 */
function StartPage(props: Props) {
  const lists = useVaultListsHere(props.roots, quiet, NO_SWITCH)
  return <Page {...props} favorites={props.favorites ?? { byRoot: lists.favoritesByRoot, paths: lists.favoritePaths, scope: lists.favoritesScope }} />
}

/** The doors of App, each a spy; `focusRef` is the box that the page fills with its way in (S33). */
const doors = (roots: readonly string[]): Props => ({ roots, titles: new Map(), onOpen: vi.fn(), onOpenBackground: vi.fn(), onShowInFiles: vi.fn(), onRowMenu: vi.fn(), onBack: vi.fn(), onBackToSearch: vi.fn(), focusRef: { current: null }, onNotice: vi.fn() })

/** `Page` is what draws the page: the page itself, or a part that holds state for it, as App does. */
async function mount(fixture: Fixture, over: Partial<Props> = {}, Shown: (props: Props) => ReactNode = StartPage) {
  const b = installBridge(fixture)
  await storage.init()
  const props: Props = { ...doors(Object.keys(fixture.trees)), ...over }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => root?.render(<Shown {...props} />))
  return { ...b, el: container, props }
}

type Col = 'recent' | 'favorites' | 'closed'
const column = (el: HTMLElement, col: Col) => el.querySelector<HTMLElement>(`.start__column[data-col="${col}"]`)!
const rowsOf = (el: HTMLElement, col: Col) => [...column(el, col).querySelectorAll<HTMLButtonElement>('button.start__row')]
const paths = (el: HTMLElement, col: Col) => rowsOf(el, col).map((row) => row.dataset.path)
const part = (row: HTMLElement, name: string) => row.querySelector(`.${name}`)?.textContent ?? null
/** A folder row, by the class that draws it as one. */
const isDir = (row: HTMLElement) => row.classList.contains('start__row--dir')
const emptyLine = (el: HTMLElement, col: Col) => column(el, col).querySelector('.start__empty')?.textContent ?? null
const row = (el: HTMLElement, path: string) => [...el.querySelectorAll<HTMLButtonElement>('button.start__row')].find((button) => button.dataset.path === path)!
const click = (target: Element, init: MouseEventInit = {}) => act(async () => void target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init })))
/** One key on the row that has the keyboard focus; the event says whether the page took the key from the browser. */
const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => void document.activeElement?.dispatchEvent(event))
  return event
}
/** Where the keyboard focus is: the column and the row number of a row of the page, or null. */
const at = () => {
  const on = document.activeElement
  return on instanceof HTMLElement && on.matches('button.start__row') ? `${on.dataset.col} ${on.dataset.row}` : null
}
const cell = (el: HTMLElement, col: Col, n: number) => rowsOf(el, col)[n]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('StartPage', () => {
  it('YAZ-6779: every row shows a FileIcon inside `.start__name` (with `data-open` for expanded folders) and hides board extensions when icons are on', async () => {
    const v = vault()
    const { el } = await mount({
      trees: {
        [v]: [
          dir(`${v}/Projects`, [file(`${v}/Projects/child.md`)]),
          file(`${v}/Sketch.excalidraw`, 'drawing'),
          file(`${v}/plan.md`),
        ],
      },
      opens: { [v]: { [`${v}/Sketch.excalidraw`]: used(1, HOUR), [`${v}/plan.md`]: used(1, 2 * HOUR) } },
      favorites: { [v]: [`${v}/Projects`, `${v}/Sketch.excalidraw`, `${v}/plan.md`] },
    })
    const [sketch, plan] = rowsOf(el, 'recent')
    expect([part(sketch, 'start__name'), part(plan, 'start__name')]).toEqual(['Sketch.excalidraw', 'plan'])
    expect(sketch.querySelector('.name-ending')?.className).toBe('name-ending')
    expect(plan.querySelector('.name-ending')).toBeNull()
    expect(sketch.querySelector<HTMLElement>('.start__name > .file-icon')?.dataset.kind).toBe('drawing')
    expect(plan.querySelector<HTMLElement>('.start__name > .file-icon')?.dataset.kind).toBe('markdown')
    // Folder icon updates `data-open` when toggled open on StartPage.
    const proj = rowsOf(el, 'favorites')[0]!
    const folderIcon = () => proj.querySelector<HTMLElement>('.start__name > .file-icon--dir')!
    expect(folderIcon().dataset.kind).toBe('folder')
    expect(folderIcon().hasAttribute('data-open')).toBe(false)
    act(() => {
      proj.querySelector<HTMLElement>('.tree__chevron')?.click()
    })
    expect(folderIcon().hasAttribute('data-open')).toBe(true)
  })

  it('S11, S12, S24: three columns; "Recent" shows the 8 pages last on show, the newest first, from every vault, each with its name, its folder and how long ago; the old line is gone', async () => {
    const v = vault()
    const w = vault('w')
    const pages = Array.from({ length: 7 }, (_, at) => `${v}/n${at}.md`)
    const { el } = await mount(
      {
        trees: { [v]: [dir(`${v}/Projects`, [dir(`${v}/Projects/Alpha`, [file(`${v}/Projects/Alpha/plan.md`)])]), ...pages.map((path) => file(path))], [w]: [file(`${w}/x.md`), file(`${w}/report.pdf`, 'pdf')] },
        opens: {
          [v]: { [`${v}/Projects/Alpha/plan.md`]: used(1, 2 * HOUR), ...Object.fromEntries(pages.map((path, at) => [path, used(1, (at + 3) * HOUR)])) },
          [w]: { [`${w}/x.md`]: used(1, 30_000), [`${w}/report.pdf`]: used(1, 26 * HOUR) },
        },
      },
      { titles: new Map([[`${v}/Projects/Alpha/plan.md`, 'The plan']]) },
    )
    expect([...el.querySelectorAll('.start__column')].map((col) => [(col as HTMLElement).dataset.col, col.querySelector('h2')?.textContent])).toEqual([
      ['closed', 'Recently closed'], // first, and "Recent" reads "Recently viewed" (YAZ-3487 D12, D13)
      ['recent', 'Recently viewed'],
      ['favorites', 'Favorites'],
    ])
    // 10 pages in the record of two vaults: the 8 newest, and the two oldest (n6, report.pdf) are not here.
    expect(paths(el, 'recent')).toEqual([`${w}/x.md`, `${v}/Projects/Alpha/plan.md`, ...pages.slice(0, 6)])
    const [x, plan, n0] = rowsOf(el, 'recent')
    // The name is the page's title; a page at the top of its vault names no folder.
    expect([part(plan, 'start__name'), part(plan, 'start__where'), part(plan, 'start__when')]).toEqual(['The plan', 'Projects / Alpha', '2h'])
    expect([part(x, 'start__name'), part(x, 'start__where'), part(x, 'start__when')]).toEqual(['x', null, 'now'])
    // YAZ-5402: the folder icon before the folder; the tooltip says the kind and the path.
    expect(placeOf(plan.querySelector('.start__where'))).toEqual({ kind: 'folder', icon: 'folder', title: 'Folder: Projects / Alpha' })
    expect(part(n0, 'start__when')).toBe('3h')
    // Each row is a button that says its column and its place in it (the arrow keys of YAZ-2674 read them).
    expect(rowsOf(el, 'recent').map((button) => [button.type, button.dataset.col, button.dataset.row])).toEqual(Array.from({ length: 8 }, (_, at) => ['button', 'recent', String(at)]))
    // S24
    expect(el.textContent).not.toContain('Select a file from the sidebar.')
    expect(el.querySelector('.editor-msg')).toBeNull()
  })

  it('S13, S20: "Favorites" shows the first 8 in the order of the Favorites tab, files and folders; with two vaults each row names its vault', async () => {
    const v = vault()
    const w = vault('w')
    const mine = [`${v}/Projects`, ...Array.from({ length: 6 }, (_, at) => `${v}/f${at}.md`)]
    const { el } = await mount({
      trees: { [v]: [dir(`${v}/Projects`), ...mine.slice(1).map((path) => file(path))], [w]: [file(`${w}/x.md`), file(`${w}/y.md`)] },
      // `not-here.md` is a favorite this machine has no file for: it draws no row and takes no place.
      favorites: { [v]: [mine[0], `${v}/not-here.md`, ...mine.slice(1)], [w]: [`${w}/x.md`, `${w}/y.md`] },
      // The order across the vaults (YAZ-2631 D1): the other vault's first favorite leads.
      favoritesOrder: [`${w}/x.md`, mine[0]],
    })
    expect(paths(el, 'favorites')).toEqual([`${w}/x.md`, ...mine])
    expect(paths(el, 'favorites')).toHaveLength(8) // 9 favorites have a file: `y.md` is the ninth
    const [x, projects] = rowsOf(el, 'favorites')
    expect([part(x, 'start__name'), part(x, 'tree__vault'), isDir(x)]).toEqual(['x', 'Work', false])
    expect([part(projects, 'start__name'), part(projects, 'tree__vault'), isDir(projects)]).toEqual(['Projects', 'Pages', true])
    // A favorites row says no time.
    expect(part(x, 'start__when')).toBeNull()
  })

  it('S20: with one vault no row names it', async () => {
    const v = vault()
    const { el } = await mount({ trees: { [v]: [file(`${v}/a.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(4) } }, favorites: { [v]: [`${v}/a.md`] } })
    expect(el.querySelectorAll('button.start__row')).toHaveLength(2)
    expect(el.querySelector('.tree__vault')).toBeNull()
  })

  it('YAZ-3487 S31, S35, S40: "Recently closed" shows the 8 pages closed last, the newest first, from every vault, each with how long ago; a page a tab shows now — here or in another window — is not there', async () => {
    const v = vault()
    const w = vault('w')
    const pages = Array.from({ length: 9 }, (_, n) => `${v}/n${n}.md`)
    const b = installBridge({ trees: { [v]: pages.map((path) => file(path)), [w]: [file(`${w}/x.md`), file(`${w}/open-there.md`)] } })
    // Another window shows `open-there.md` in a tab: it is no closed page now (S37).
    b.state.windows = [{ id: 'w2', root: w, roots: [w], file: `${w}/open-there.md`, tabs: [`${w}/open-there.md`], rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files', bounds: { x: 0, y: 0, width: 800, height: 600 } }]
    b.state.folders[v].closed = Object.fromEntries(pages.map((path, n) => [path, NOW - (n + 1) * HOUR]))
    b.state.folders[w].closed = { [`${w}/x.md`]: NOW - 30_000, [`${w}/open-there.md`]: NOW, [`${w}/gone.md`]: NOW }
    await storage.init()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const el = container
    // This window shows `n0.md` in a tab (S35, S36): it is not there either.
    await act(async () => root?.render(<StartPage {...doors([v, w])} openTabs={[`${v}/n0.md`]} />))
    // `gone.md` is not on the disk (S38); `n0` and `open-there` are open; of the rest, the 8 newest.
    expect(paths(el, 'closed')).toEqual([`${w}/x.md`, ...pages.slice(1, 8)])
    const [x, n1] = rowsOf(el, 'closed')
    expect([part(x, 'start__when'), part(x, 'tree__vault'), part(n1, 'start__when')]).toEqual(['now', 'Work', '2h'])
    expect(emptyLine(el, 'closed')).toBeNull()
  })

  it('YAZ-3487 D14: a right-click on a row of "Recently closed" asks for the row menu with its two items (the fourth argument is true)', async () => {
    const v = vault()
    const { el, props } = await mount({ trees: { [v]: [file(`${v}/a.md`)] }, closed: { [v]: { [`${v}/a.md`]: NOW - HOUR } } })
    act(() => void rowsOf(el, 'closed')[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 })))
    expect(vi.mocked(props.onRowMenu).mock.calls).toEqual([[`${v}/a.md`, 10, 20, true]])
  })

  it('S18, R1: a page that is gone from the disk gives no row and no error; the page asks for ONE tree of each vault when it shows, and none for a row', async () => {
    const v = vault()
    const errors = vi.spyOn(console, 'error')
    const { el, bridge, trees } = await mount({
      trees: { [v]: [file(`${v}/here.md`), file(`${v}/leaving.md`)] },
      opens: { [v]: { [`${v}/here.md`]: used(4, HOUR), [`${v}/gone.md`]: used(9), [`${v}/leaving.md`]: used(5, 2 * HOUR) } },
      closed: { [v]: { [`${v}/leaving.md`]: NOW - HOUR, [`${v}/here.md`]: NOW - 2 * HOUR, [`${v}/gone.md`]: NOW } },
      favorites: { [v]: [`${v}/gone-favorite.md`] },
    })
    expect(bridge.tree.mock.calls).toEqual([[v]])
    expect(paths(el, 'recent')).toEqual([`${v}/here.md`, `${v}/leaving.md`])
    expect(paths(el, 'closed')).toEqual([`${v}/leaving.md`, `${v}/here.md`])
    expect(paths(el, 'favorites')).toEqual([])
    // A newer tree lands on the window's one feed, whoever asked for it: the row of a page that left goes.
    trees[v] = [file(`${v}/here.md`)]
    const { fetchTree } = await import('../lib/treeFeed')
    await act(async () => void (await fetchTree(v)))
    expect(paths(el, 'recent')).toEqual([`${v}/here.md`])
    expect(paths(el, 'closed')).toEqual([`${v}/here.md`])
    expect(errors).not.toHaveBeenCalled()
  })

  it('YAZ-4470 11: the favorite folders come first, each name over its rows one step in; the keys walk the rows, never the name', async () => {
    const v = vault()
    const trees = { [v]: [file(`${v}/a.md`), file(`${v}/b.md`), file(`${v}/top.md`)] }
    const folders = [{ id: 'f', name: 'Client files', paths: [`${v}/a.md`, `${v}/b.md`] }]
    const { el } = await mount({ trees }, { favorites: { byRoot: { [v]: [`${v}/top.md`] }, paths: [`${v}/top.md`], scope: 'vault', folders } })
    expect(paths(el, 'favorites')).toEqual([`${v}/a.md`, `${v}/b.md`, `${v}/top.md`])
    const groups = [...column(el, 'favorites').querySelectorAll('.start__group')]
    expect(groups.map((g) => g.textContent)).toEqual(['Client files'])
    expect(groups[0].tagName).not.toBe('BUTTON')
    expect(row(el, `${v}/a.md`).style.paddingLeft).toBe('40px')
    expect(row(el, `${v}/top.md`).style.paddingLeft).toBe('')
    expect(row(el, `${v}/top.md`).dataset.row).toBe('2')
  })

  it('YAZ-4450 D2, D3: the column shows the list it is handed — the Favorites tab\'s — and an empty workspace list names the workspace', async () => {
    const [v, w] = [vault(), vault()]
    const trees = { [v]: [file(`${v}/a.md`)], [w]: [file(`${w}/x.md`)] }
    const { el, bridge } = await mount({ trees, favorites: { [v]: [`${v}/a.md`] } }, { favorites: { byRoot: { [v]: [], [w]: [] }, paths: [], scope: 'workspace' } })
    expect(emptyLine(el, 'favorites')).toBe('No favorites in this workspace yet. Right-click a file or folder → Add to favorites.')
    await act(async () => root?.render(<StartPage {...doors([v, w])} favorites={{ byRoot: { [v]: [], [w]: [`${w}/x.md`] }, paths: [`${w}/x.md`], scope: 'workspace' }} />))
    expect(paths(el, 'favorites')).toEqual([`${w}/x.md`])
    void bridge
  })

  it('S19: an empty column shows its one grey line, and only after its tree and its favorites answered', async () => {
    const v = vault()
    let land: (tree: { root: string; tree: TreeNode[]; generatedAt: number }) => void = () => undefined
    let list: (favorites: string[]) => void = () => undefined
    const b = installBridge({ trees: { [v]: [] } })
    b.bridge.tree.mockImplementation(() => new Promise((resolve) => (land = resolve)))
    // The list on show waits; the other scope's read (YAZ-4471, for "Show it in") answers at once.
    b.bridge.favorites.get.mockImplementation((_root: string, scope?: unknown) => (scope === 'vault' ? new Promise((resolve) => (list = resolve)) : Promise.resolve([])))
    await storage.init()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const el = container
    await act(async () => root?.render(<StartPage {...doors([v])} />))
    // Nothing answered yet: three headings, and no line that says "empty" of a list nobody has read.
    expect(el.querySelectorAll('.start__column h2')).toHaveLength(3)
    expect(el.querySelector('.start__empty')).toBeNull()
    await act(async () => land({ root: v, tree: [], generatedAt: 1 }))
    // "Recently closed" reads only the tree and the app state (YAZ-3487 S41): it says so with the tree.
    expect([emptyLine(el, 'recent'), emptyLine(el, 'favorites'), emptyLine(el, 'closed')]).toEqual(['Pages you open show here.', null, 'Pages you close show here.'])
    await act(async () => list([]))
    expect([emptyLine(el, 'recent'), emptyLine(el, 'favorites'), emptyLine(el, 'closed')]).toEqual(['Pages you open show here.', 'No favorites yet. Right-click a file or folder → Add to favorites.', 'Pages you close show here.'])
    expect(el.querySelector('button.start__row')).toBeNull()
  })

  it('⇧⌘-click on a file opens it in a new window (YAZ-4444 D32); on a folder it opens none and works as before', async () => {
    const v = vault()
    const { el, props, bridge } = await mount({
      trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`)] },
      opens: { [v]: { [`${v}/a.md`]: used(1) } },
      favorites: { [v]: [`${v}/Projects`] },
    })
    await click(row(el, `${v}/a.md`), { metaKey: true, shiftKey: true })
    expect(bridge.window.open.mock.calls).toEqual([[{ root: v, file: `${v}/a.md` }]])
    expect([vi.mocked(props.onOpen).mock.calls, vi.mocked(props.onOpenBackground).mock.calls]).toEqual([[], []])
    await click(row(el, `${v}/Projects`), { metaKey: true, shiftKey: true })
    expect(bridge.window.open).toHaveBeenCalledTimes(1)
    expect(vi.mocked(props.onOpenBackground).mock.calls).toEqual([[`${v}/Projects`]])
  })

  it('S21, S22: a click on a file opens it, ⌘-click opens it in the background; a click on a folder shows it in Files; a file with no viewer in the app opens in its default app', async () => {
    const v = vault()
    const { el, props, bridge } = await mount({
      trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`), file(`${v}/data.zip`, null)] },
      opens: { [v]: { [`${v}/a.md`]: used(1) } },
      favorites: { [v]: [`${v}/Projects`, `${v}/data.zip`] },
    })
    await click(row(el, `${v}/a.md`))
    expect([vi.mocked(props.onOpen).mock.calls, vi.mocked(props.onOpenBackground).mock.calls]).toEqual([[[`${v}/a.md`]], []])
    await click(row(el, `${v}/a.md`), { metaKey: true })
    expect([vi.mocked(props.onOpen).mock.calls, vi.mocked(props.onOpenBackground).mock.calls]).toEqual([[[`${v}/a.md`]], [[`${v}/a.md`]]])
    // S22: a click on a folder shows it in Files. ⌘-click opens its page in a background tab, the rule of a search row (D7; YAZ-2662 S3).
    await click(row(el, `${v}/Projects`))
    await click(row(el, `${v}/Projects`), { metaKey: true })
    expect(vi.mocked(props.onShowInFiles).mock.calls).toEqual([[`${v}/Projects`]])
    expect(vi.mocked(props.onOpenBackground).mock.calls).toEqual([[`${v}/a.md`], [`${v}/Projects`]])
    // As its row of the Favorites tab does (YAZ-1577 D2): no tab for a file the app cannot show.
    await click(row(el, `${v}/data.zip`))
    expect(bridge.shell.openDefault.mock.calls).toEqual([[{ path: `${v}/data.zip` }]])
    expect([vi.mocked(props.onOpen).mock.calls.length, vi.mocked(props.onOpenBackground).mock.calls.length]).toEqual([1, 2]) // the folder page of the ⌘-click above is the second
    bridge.shell.openDefault.mockRejectedValueOnce({ code: 'IO_ERROR', message: 'no app for .zip' })
    await click(row(el, `${v}/data.zip`))
    expect(vi.mocked(props.onNotice).mock.calls).toEqual([[`Can't open "data.zip": no app for .zip`, 'error']])
  })

  it('S27, S32: a right-click on a row asks for the row menu of the sidebar with the path and the mouse point; the page draws no menu of its own and opens nothing', async () => {
    const v = vault()
    const { el, props } = await mount({ trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(1) } }, favorites: { [v]: [`${v}/Projects`] } })
    const rightClick = (target: Element, clientX: number, clientY: number) => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY })
      act(() => void target.dispatchEvent(event))
      return event
    }
    // The browser's own menu does not show over the row.
    expect(rightClick(row(el, `${v}/a.md`), 412, 96).defaultPrevented).toBe(true)
    rightClick(row(el, `${v}/Projects`), 640, 120)
    // The fourth argument says the row is no row of "Recently closed" (YAZ-3487 D14).
    expect(vi.mocked(props.onRowMenu).mock.calls).toEqual([
      [`${v}/a.md`, 412, 96, false],
      [`${v}/Projects`, 640, 120, false],
    ])
    expect(el.querySelector('.ctx-menu, [role="menu"]')).toBeNull()
    expect([vi.mocked(props.onOpen).mock.calls.length, vi.mocked(props.onShowInFiles).mock.calls.length]).toEqual([0, 0])
  })

  it('S28, S29: "Add to favorites" puts the row in "Favorites" at once; "Remove from favorites" takes it out of "Favorites"', async () => {
    const v = vault()
    const { el, favorites, emitFavorites } = await mount({ trees: { [v]: [file(`${v}/a.md`), file(`${v}/b.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(5, HOUR), [`${v}/b.md`]: used(4, 2 * HOUR) } }, favorites: { [v]: [`${v}/b.md`] } })
    expect([paths(el, 'recent'), paths(el, 'favorites')]).toEqual([[`${v}/a.md`, `${v}/b.md`], [`${v}/b.md`]])
    // The menu item writes the list of the vault, and main says `favorites:changed` (the sidebar's `toggleFavorite`).
    favorites[v] = [`${v}/b.md`, `${v}/a.md`]
    await emitFavorites(v)
    expect([paths(el, 'recent'), paths(el, 'favorites')]).toEqual([[`${v}/a.md`, `${v}/b.md`], [`${v}/b.md`, `${v}/a.md`]])
    favorites[v] = [`${v}/a.md`]
    await emitFavorites(v)
    expect(paths(el, 'favorites')).toEqual([`${v}/a.md`])
  })

  it('R1: the favorites of each vault are read ONE time when the page shows, and again on `favorites.onChanged` for a vault of the window; the record follows the app state; nothing listens after the page goes', async () => {
    const v = vault()
    const w = vault('w')
    const { el, bridge, state, favorites, favoritesChanged, emitState, emitFavorites } = await mount({
      trees: { [v]: [file(`${v}/a.md`), file(`${v}/b.md`)], [w]: [file(`${w}/x.md`)] },
      opens: { [v]: { [`${v}/a.md`]: used(5, HOUR), [`${v}/b.md`]: used(1, 2 * HOUR) } },
    })
    // The list on show is read once for each vault; the other scope's is read once too, for the menus' "Show it in"
    // checks (YAZ-4471), and a change of the list on show reads that scope alone.
    const shown = () => bridge.favorites.get.mock.calls.filter(([, scope]) => scope === 'vault')
    expect(shown()).toEqual([[v, 'vault'], [w, 'vault']])
    expect(bridge.favorites.get.mock.calls.filter(([, scope]) => scope === 'workspace')).toEqual([[v, 'workspace'], [w, 'workspace']])
    // "Add to favorites" in any window (S28 of YAZ-2673): the row shows in "Favorites".
    favorites[v] = [`${v}/a.md`]
    await emitFavorites('/another-window')
    expect(bridge.favorites.get).toHaveBeenCalledTimes(4)
    await emitFavorites(v)
    expect(shown()).toEqual([[v, 'vault'], [w, 'vault'], [v, 'vault']])
    expect(paths(el, 'favorites')).toEqual([`${v}/a.md`])
    // A use that the main process added (a page came on show in any window) is on the page at once.
    await emitState({ ...state, folders: { ...state.folders, [w]: { ...defaultFolderState(), opens: { [`${w}/x.md`]: used(1) } } } })
    expect(paths(el, 'recent')).toEqual([`${w}/x.md`, `${v}/a.md`, `${v}/b.md`])
    expect(shown()).toHaveLength(3)
    expect(bridge.tree.mock.calls).toEqual([[v], [w]])

    act(() => root?.unmount())
    root = null
    expect(favoritesChanged.size).toBe(0)
    const listens = vi.spyOn(storage, 'getOpens')
    await emitState(state)
    expect(listens).not.toHaveBeenCalled()
  })

  it('R5: the columns are cut when what they read changes, not on each render — a broadcast of the app state that changes no record, and a new render by App, run the closed list no second time; a new use, and a new name of a vault, are on the page at once', async () => {
    const v = vault()
    const w = vault('w')
    const { el, props, state, emitState } = await mount({ trees: { [v]: [file(`${v}/a.md`), file(`${v}/b.md`)], [w]: [file(`${w}/x.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(5, HOUR), [`${v}/b.md`]: used(1, 2 * HOUR) } } })
    const runs = vi.mocked(recentlyClosed).mock.calls
    const settled = runs.length
    expect(settled).toBeGreaterThan(0)
    // Each broadcast is a new COPY of all the app state: a change of a different key (the width of the sidebar) is no change of a record.
    await emitState({ ...(JSON.parse(JSON.stringify(state)) as AppState), settingsSavedAt: 1 })
    await emitState(JSON.parse(JSON.stringify(state)) as AppState)
    // App renders again — a resize of the window, a drag of the sidebar edge — and hands the page the props it had.
    for (let n = 0; n < 3; n++) await act(async () => root?.render(<StartPage {...props} />))
    expect(runs.length).toBe(settled)
    expect(paths(el, 'recent')).toEqual([`${v}/a.md`, `${v}/b.md`])
    // A use that main added, and the vault's new name: each is a change of what the page reads.
    await emitState({ ...state, folders: { ...state.folders, [w]: { ...state.folders[w], opens: { [`${w}/x.md`]: used(1) } } } })
    expect(runs.length).toBe(settled + 1)
    expect(rowsOf(el, 'recent').map((button) => [button.dataset.path, part(button, 'tree__vault')])).toEqual([[`${w}/x.md`, 'Work'], [`${v}/a.md`, 'Pages'], [`${v}/b.md`, 'Pages']])
    await emitState({ ...state, folders: { ...state.folders, [v]: { ...state.folders[v], name: 'Journal' } } })
    expect(rowsOf(el, 'recent').map((button) => part(button, 'tree__vault'))).toEqual(['Journal', 'Journal'])
  })

  /** "Recent" has three rows, "Favorites" none, and the third column two: `a` and `b` were closed. */
  const keysFixture = (v: string): Fixture => ({
    trees: { [v]: [file(`${v}/a.md`), file(`${v}/b.md`), file(`${v}/c.md`)] },
    opens: { [v]: { [`${v}/a.md`]: used(5, HOUR), [`${v}/b.md`]: used(4, 2 * HOUR), [`${v}/c.md`]: used(1, 3 * HOUR) } },
    closed: { [v]: { [`${v}/a.md`]: NOW - HOUR, [`${v}/b.md`]: NOW - 2 * HOUR } },
  })

  it('S33: the way in. The door that the page hands App puts the keyboard focus on the first row of the first column that has rows; with no row it says no; it is gone with the page', async () => {
    const v = vault()
    const { el, props } = await mount({ trees: { [v]: [dir(`${v}/Projects`), file(`${v}/f.md`)] }, favorites: { [v]: [`${v}/Projects`, `${v}/f.md`] } })
    expect(paths(el, 'recent')).toEqual([])
    let taken = false
    act(() => void (taken = props.focusRef.current?.() ?? false))
    expect([taken, at()]).toEqual([true, 'favorites 0'])
    act(() => root?.unmount())
    expect(props.focusRef.current).toBeNull()
    container?.remove()

    const empty = await mount({ trees: { [vault()]: [] } })
    expect([empty.props.focusRef.current?.(), at()]).toEqual([false, null])
  })

  it('S35: ↑ and ↓ walk the rows of one column and stop at both ends', async () => {
    const v = vault()
    const { el } = await mount(keysFixture(v))
    act(() => cell(el, 'recent', 0).focus())
    expect(press('ArrowUp').defaultPrevented).toBe(true) // the page does not scroll under the key
    expect(at()).toBe('recent 0')
    const walk = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp'].map((key) => (press(key), at()))
    expect(walk).toEqual(['recent 1', 'recent 2', 'recent 2', 'recent 1'])
  })

  it('S36, S37, YAZ-6492: → and ← go to the next column that has rows, at the same row number or at its last row; → on the last column does nothing; ← on the first column goes back, while idle Esc bubbles unhandled so useEscapeLast closes the sidebar', async () => {
    const v = vault()
    const { el, props } = await mount(keysFixture(v))
    // The columns stand "Recently closed", "Recently viewed", "Favorites" (YAZ-3487 D13).
    expect([paths(el, 'closed').length, paths(el, 'recent').length, paths(el, 'favorites').length]).toEqual([2, 3, 0])
    act(() => cell(el, 'recent', 2).focus())
    // "Recently closed" has two rows: ← lands on its last one. "Favorites" has no row: → from "Recently viewed" does nothing.
    const walk = ['ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].map((key) => (press(key), at()))
    expect(walk).toEqual(['closed 1', 'recent 1', 'recent 1', 'recent 0', 'closed 0'])
    expect(props.onBack).not.toHaveBeenCalled()
    press('ArrowLeft')
    expect(props.onBack).toHaveBeenCalledTimes(1)
    const heard = vi.fn()
    window.addEventListener('keydown', heard)
    const esc = press('Escape')
    window.removeEventListener('keydown', heard)
    expect([vi.mocked(props.onBack).mock.calls.length, esc.defaultPrevented, heard.mock.calls.length]).toEqual([1, false, 1])
    // The way back is to where the keyboard came from (YAZ-2663 D8): App's door, not always the search bar.
    expect(props.onBackToSearch).not.toHaveBeenCalled()
    // A key with ⌘, Ctrl or Alt is not the page's: a shortcut of the window stays one.
    const chord = press('ArrowDown', { metaKey: true, altKey: true })
    expect([chord.defaultPrevented, at()]).toEqual([false, 'closed 0'])
  })

  it('YAZ-2663 D12: in a narrow page area the columns are ONE column (S23), so ↓ on the last row of a column goes on to the first row of the next one that has rows, and ↑ on the first row to the last row of the one before; ← goes back from each of them, and → does nothing', async () => {
    const v = vault()
    const { el, props } = await mount(keysFixture(v))
    // The page area after ⌘+ a few times, or in a narrow window: at or under the width where the columns stack.
    Object.defineProperty(el.querySelector('.start'), 'clientWidth', { value: 600, configurable: true })
    act(() => cell(el, 'closed', 0).focus())
    const walk = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp'].map((key) => (press(key), at()))
    expect(walk).toEqual(['closed 1', 'recent 0', 'recent 1', 'recent 2', 'recent 2', 'recent 1', 'recent 0', 'closed 1', 'closed 0'])
    expect([press('ArrowRight').defaultPrevented, at()]).toEqual([true, 'closed 0'])
    act(() => cell(el, 'recent', 0).focus())
    press('ArrowLeft')
    expect(props.onBack).toHaveBeenCalledTimes(1)
    act(() => cell(el, 'closed', 0).focus())
    press('ArrowUp')
    expect(at()).toBe('closed 0') // the first row of the page: ↑ stops
  })

  it('S38: Enter on a file opens it, ⌘Enter opens it in a background tab, and Shift+Enter shows the row in Files; Enter on a folder shows it in Files; ⌘ is read before Shift', async () => {
    const v = vault()
    const { el, props, bridge } = await mount({
      trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`), file(`${v}/data.zip`, null)] },
      opens: { [v]: { [`${v}/a.md`]: used(1) } },
      favorites: { [v]: [`${v}/Projects`, `${v}/data.zip`] },
    })
    const calls = () => [props.onOpen, props.onOpenBackground, props.onShowInFiles].map((door) => vi.mocked(door).mock.calls.flat())
    act(() => row(el, `${v}/a.md`).focus())
    // The key is the page's: the button's own click, which Enter also makes in the browser, does not open the row a second time.
    expect(press('Enter').defaultPrevented).toBe(true)
    expect(calls()).toEqual([[`${v}/a.md`], [], []])
    press('Enter', { metaKey: true })
    press('Enter', { metaKey: true, shiftKey: true })
    expect(calls()).toEqual([[`${v}/a.md`], [`${v}/a.md`, `${v}/a.md`], []])
    press('Enter', { shiftKey: true })
    expect(calls()).toEqual([[`${v}/a.md`], [`${v}/a.md`, `${v}/a.md`], [`${v}/a.md`]])
    // A folder (S22): Enter, and Shift+Enter, show it in Files. ⌘Enter opens its page in a background tab, as ⌘-click does (YAZ-2662 S3).
    act(() => row(el, `${v}/Projects`).focus())
    press('Enter')
    press('Enter', { shiftKey: true })
    expect(calls()).toEqual([[`${v}/a.md`], [`${v}/a.md`, `${v}/a.md`], [`${v}/a.md`, `${v}/Projects`, `${v}/Projects`]])
    press('Enter', { metaKey: true })
    expect(calls()).toEqual([[`${v}/a.md`], [`${v}/a.md`, `${v}/a.md`, `${v}/Projects`], [`${v}/a.md`, `${v}/Projects`, `${v}/Projects`]])
    // A file that the app cannot show: Enter opens it in its default app, and Shift+Enter shows it in Files (YAZ-2662 S8).
    act(() => row(el, `${v}/data.zip`).focus())
    press('Enter')
    press('Enter', { shiftKey: true })
    await act(async () => undefined)
    expect(bridge.shell.openDefault.mock.calls).toEqual([[{ path: `${v}/data.zip` }]])
    expect(calls()).toEqual([[`${v}/a.md`], [`${v}/a.md`, `${v}/a.md`, `${v}/Projects`], [`${v}/a.md`, `${v}/Projects`, `${v}/Projects`, `${v}/data.zip`]])
  })

  it('a held Enter or Space on a row acts one time, as on a search row (YAZ-2669): each repeat of the press is taken and does nothing', async () => {
    const v = vault()
    const onPreview = vi.fn()
    const { el, props, bridge } = await mount({ trees: { [v]: [file(`${v}/a.md`), file(`${v}/data.zip`, null)] }, opens: { [v]: { [`${v}/a.md`]: used(1) } }, favorites: { [v]: [`${v}/data.zip`] } }, { onPreview })
    const held = (key: string, init: KeyboardEventInit = {}) => [press(key, { ...init, repeat: true }), press(key, { ...init, repeat: true })].map((event) => event.defaultPrevented)
    // A file with no viewer in the app: one press opens its default app ONE time, however long the key is down.
    act(() => row(el, `${v}/data.zip`).focus())
    press('Enter')
    expect(held('Enter')).toEqual([true, true])
    await act(async () => undefined)
    expect(bridge.shell.openDefault).toHaveBeenCalledTimes(1)
    // The panel does not show and close at the rate of the key; ⌘Enter and Shift+Enter do not act again either.
    act(() => row(el, `${v}/a.md`).focus())
    press(' ')
    expect(held(' ')).toEqual([true, true])
    expect(onPreview.mock.calls).toEqual([[`${v}/a.md`]])
    expect([held('Enter', { metaKey: true }), held('Enter', { shiftKey: true })]).toEqual([[true, true], [true, true]])
    expect([props.onOpen, props.onOpenBackground, props.onShowInFiles].map((door) => vi.mocked(door).mock.calls.length)).toEqual([0, 0, 0])
    // An arrow that is held walks on: that is what a held arrow is for.
    act(() => cell(el, 'recent', 0).focus())
    expect(press('ArrowRight', { repeat: true }).defaultPrevented).toBe(true)
    expect(at()).toBe('favorites 0')
  })

  it('S39: Space on a file shows the preview panel on it; the panel follows the keyboard focus 120 ms after its last move, and shows nothing on a folder at once; Space again closes it; Esc with a panel on show closes the panel only; a row that opens, and the page that goes, close it', async () => {
    // This test alone waits on a timer: the clock of `beforeEach` fakes the date only.
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)
    const v = vault()
    /** What App's door was told, in order. App holds the path, and hands it back. */
    const told: (string | null)[] = []
    let close: () => void = () => undefined
    const WithPanel = (props: Props) => {
      const [path, setPath] = useState<string | null>(null)
      close = () => setPath(null)
      return <StartPage {...props} previewPath={path} onPreview={(next) => (told.push(next), setPath(next))} />
    }
    const { el, props } = await mount(
      { trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`), file(`${v}/b.md`), file(`${v}/c.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(1, HOUR), [`${v}/b.md`]: used(1, 2 * HOUR), [`${v}/c.md`]: used(1, 3 * HOUR) } }, favorites: { [v]: [`${v}/Projects`] } },
      {},
      WithPanel,
    )
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
    act(() => cell(el, 'recent', 0).focus())
    // With the preview off a move tells the panel nothing.
    press('ArrowDown')
    press('ArrowUp')
    wait(500)
    expect(told).toEqual([])
    expect(press(' ').defaultPrevented).toBe(true)
    expect(told).toEqual([`${v}/a.md`])
    // Two moves: the panel reads no file on the way, and shows the last one 120 ms after the last move.
    press('ArrowDown')
    wait(100)
    press('ArrowDown')
    wait(119)
    expect(told).toEqual([`${v}/a.md`])
    wait(1)
    expect([told, at()]).toEqual([[`${v}/a.md`, `${v}/c.md`], 'recent 2'])
    // → to a folder row: no panel is drawn, at once. Space there is the folder's (D13: it opens it, and this one holds nothing), and the preview stays on. Back on a file the panel shows again.
    press('ArrowRight')
    expect([told.at(-1), at()]).toEqual([null, 'favorites 0'])
    press(' ')
    wait(500)
    expect(told).toHaveLength(3)
    press('ArrowLeft')
    wait(120)
    expect([told.at(-1), at()]).toEqual([`${v}/a.md`, 'recent 0'])
    // Esc with the panel on show closes the panel only; the next Esc bubbles to useEscapeLast without calling onBack.
    const closePreview = press('Escape')
    expect([closePreview.defaultPrevented, told.at(-1), vi.mocked(props.onBack).mock.calls.length, at()]).toEqual([true, null, 0, 'recent 0'])
    const idleEsc = press('Escape')
    expect([idleEsc.defaultPrevented, vi.mocked(props.onBack).mock.calls.length]).toEqual([false, 0])
    // Space shows, and Space again closes. A move after that tells the panel nothing.
    press(' ')
    press(' ')
    press('ArrowDown')
    wait(500)
    expect(told.slice(-2)).toEqual([`${v}/a.md`, null])
    // The ✕ of the panel is App's, and it closes the panel while a move waits: the page reads that
    // the panel is gone. The move that waits, and a later move, do not show it again.
    press(' ')
    const shown = told.length
    press('ArrowDown')
    act(() => close())
    wait(500)
    press('ArrowUp')
    wait(500)
    expect([told.length - shown, told.at(-1), at()]).toEqual([0, `${v}/b.md`, 'recent 1'])
    // ⌘Enter does its own work and closes the panel (YAZ-2662 S36); the page stays.
    press(' ')
    press('Enter', { metaKey: true })
    expect([told.at(-1), vi.mocked(props.onOpenBackground).mock.calls]).toEqual([null, [[`${v}/b.md`]]])
    // The page goes with the preview on: the panel goes too, and a move that waits shows nothing later.
    press(' ')
    press('ArrowDown')
    act(() => root?.unmount())
    root = null
    wait(500)
    expect(told.at(-1)).toBeNull()
  })

  it('S39, S40: with no door to a preview panel Space on a file does nothing, and the button is not clicked; Space on a folder is taken too, and asks no door (D13: it opens the folder here)', async () => {
    const v = vault()
    const { el, props } = await mount({ trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(1) } }, favorites: { [v]: [`${v}/Projects`] } })
    for (const path of [`${v}/a.md`, `${v}/Projects`]) {
      act(() => row(el, path).focus())
      expect([path, press(' ').defaultPrevented]).toEqual([path, true])
    }
    expect([props.onOpen, props.onShowInFiles, props.onBack, props.onBackToSearch].map((door) => vi.mocked(door).mock.calls.length)).toEqual([0, 0, 0, 0])
  })

  it('YAZ-2663 D13: Space on a folder row opens the folder in its column — each row that it holds, one step in, with no folder text beside it; Space again closes it. A folder inside it opens the same way; the rows inside are rows like the others; a click on the chevron does what Space does', async () => {
    const v = vault()
    const { el, props } = await mount({
      trees: { [v]: [dir(`${v}/Log`, [dir(`${v}/Log/Week`, [file(`${v}/Log/Week/mon.md`)]), file(`${v}/Log/daily.md`), file(`${v}/Log/open.md`)]), file(`${v}/a.md`)] },
      opens: { [v]: { [`${v}/a.md`]: used(1) } },
      favorites: { [v]: [`${v}/Log`, `${v}/a.md`] },
    })
    const fav = () => paths(el, 'favorites').map((path) => path?.slice(v.length))
    const open = (path: string) => row(el, path).getAttribute('aria-expanded')
    expect([fav(), open(`${v}/Log`)]).toEqual([['/Log', '/a.md'], 'false'])
    act(() => row(el, `${v}/Log`).focus())
    expect(press(' ').defaultPrevented).toBe(true)
    // The folder is open: its rows stand below it, as the Files tree holds them, and the keyboard stays on the folder row.
    expect([fav(), open(`${v}/Log`), document.activeElement === row(el, `${v}/Log`)]).toEqual([['/Log', '/Log/Week', '/Log/daily.md', '/Log/open.md', '/a.md'], 'true', true])
    expect(row(el, `${v}/Log/daily.md`).querySelector('.start__where')).toBeNull()
    expect(vi.mocked(props.onShowInFiles)).not.toHaveBeenCalled() // Space opens it HERE: Files is not asked
    // ↓ walks into it. Space on a folder inside opens that folder too.
    press('ArrowDown')
    expect(document.activeElement).toBe(row(el, `${v}/Log/Week`))
    press(' ')
    expect(fav()).toEqual(['/Log', '/Log/Week', '/Log/Week/mon.md', '/Log/daily.md', '/Log/open.md', '/a.md'])
    // A row inside is a row like the others: Enter opens a file, and Enter on a folder shows it in Files.
    press('ArrowDown')
    press('Enter')
    expect(vi.mocked(props.onOpen).mock.calls).toEqual([[`${v}/Log/Week/mon.md`]])
    act(() => row(el, `${v}/Log/Week`).focus())
    press('Enter')
    expect(vi.mocked(props.onShowInFiles).mock.calls).toEqual([[`${v}/Log/Week`]])
    // Space again closes the folder, and the folders inside it stay as they were for the next time.
    act(() => row(el, `${v}/Log`).focus())
    press(' ')
    expect([fav(), open(`${v}/Log`)]).toEqual([['/Log', '/a.md'], 'false'])
    // The mouse: a click on the chevron opens and closes, and opens no page and shows nothing in Files.
    const asked = vi.mocked(props.onShowInFiles).mock.calls.length
    act(() => void row(el, `${v}/Log`).querySelector('.tree__chevron')?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect([fav().length, vi.mocked(props.onShowInFiles).mock.calls.length]).toEqual([6, asked])
  })

  it('YAZ-2663 D13: a folder is open in ONE column — the same folder in a different column stays closed; the arrows between the columns go by the rows on show', async () => {
    const v = vault()
    const { el } = await mount({
      trees: { [v]: [dir(`${v}/Log`, [file(`${v}/Log/daily.md`), file(`${v}/Log/open.md`)]), file(`${v}/a.md`)] },
      opens: { [v]: { [`${v}/Log`]: used(1), [`${v}/a.md`]: used(1, 1000) } },
      favorites: { [v]: [`${v}/Log`] },
    })
    expect([paths(el, 'recent').length, paths(el, 'favorites').length]).toEqual([2, 1])
    act(() => cell(el, 'favorites', 0).focus())
    press(' ')
    expect([paths(el, 'recent').length, paths(el, 'favorites').length]).toEqual([2, 3])
    press('ArrowDown')
    press('ArrowDown')
    expect(at()).toBe('favorites 2')
    press('ArrowLeft') // "Recent" has two rows: its last one
    expect(at()).toBe('recent 1')
  })

  it('Esc with the row menu open lets the menu close; with QuickLook open closes QuickLook only; otherwise closes the sidebar directly (YAZ-6492)', async () => {
    const v = vault()
    const aside = document.createElement('aside')
    document.body.appendChild(aside)
    const onStep = vi.fn()
    const WithEsc = (props: Props) => {
      const [path, setPath] = useState<string | null>(null)
      useEscapeLast(() => ({ aside, searchShown: false, canClose: true }), onStep)
      return <StartPage {...props} previewPath={path} onPreview={setPath} />
    }
    const { el, props } = await mount(keysFixture(v), {}, WithEsc)
    try {
      act(() => cell(el, 'recent', 0).focus())
      // The row menu of the sidebar, open over the page: it closes on an Escape that reaches the window.
      const menu = document.createElement('div')
      menu.className = 'ctx-menu'
      document.body.append(menu)
      const heard = vi.fn()
      window.addEventListener('keydown', heard)
      const esc = press('Escape')
      window.removeEventListener('keydown', heard)
      menu.remove()
      expect([esc.defaultPrevented, heard.mock.calls.length, vi.mocked(props.onBack).mock.calls.length, onStep.mock.calls.length]).toEqual([false, 1, 0, 0])
      // With QuickLook preview open: 1st Esc closes preview only (sidebar stays open).
      press(' ')
      expect(press('Escape').defaultPrevented).toBe(true)
      expect(onStep).not.toHaveBeenCalled()
      // Next Esc with no menu and no preview: closes the sidebar directly via useEscapeLast.
      expect(press('Escape').defaultPrevented).toBe(true)
      expect(onStep).toHaveBeenCalledExactlyOnceWith('closeSidebar')
      expect(props.onBack).not.toHaveBeenCalled()
    } finally {
      aside.remove()
    }
  })

  it('S41: a letter typed on a row asks for the caret in the search bar and leaves the key to the browser, which types it there; a key with ⌘, Ctrl or Alt is no letter', async () => {
    const v = vault()
    const { el, props } = await mount(keysFixture(v))
    act(() => cell(el, 'recent', 0).focus())
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) press('a', init)
    press('Tab')
    press('Shift', { shiftKey: true })
    expect(props.onBackToSearch).not.toHaveBeenCalled()
    const typed = [press('a'), press('P', { shiftKey: true }), press('3')]
    expect(props.onBackToSearch).toHaveBeenCalledTimes(3)
    // Not taken from the browser: the text input of this key goes to what has the focus by then.
    expect(typed.map((event) => event.defaultPrevented)).toEqual([false, false, false])
    expect(props.onBack).not.toHaveBeenCalled() // a letter is the search's, wherever the keyboard came from (D8)
  })

  it('the page goes while the keyboard is on one of its rows (Enter opened a page that a tab holds already): the caret goes into the page on show, not to nothing', async () => {
    const v = vault()
    const { el } = await mount(keysFixture(v))
    // An editor stand-in: layoutless jsdom always answers `offsetParent: null`, so it declares its own.
    const instance = document.createElement('div')
    instance.className = 'editor-instance'
    instance.innerHTML = '<div class="ProseMirror" tabindex="-1"></div>'
    const doc = instance.firstElementChild as HTMLElement
    Object.defineProperty(doc, 'offsetParent', { get: () => document.body })
    document.body.appendChild(instance)
    try {
      act(() => cell(el, 'recent', 0).focus())
      await act(async () => root?.unmount())
      root = null
      expect(document.activeElement).toBe(doc)
    } finally {
      instance.remove()
    }
  })

  it('the page goes while the keyboard is on one of its rows, and the page on show has no text (a PDF): the caret does NOT go into a page of the right panel', async () => {
    const v = vault()
    const { el } = await mount(keysFixture(v))
    // As App draws them: the page stands in the tab stack, and the right panel is no part of that stack.
    el.className = 'tabstack'
    const editor = () => {
      const instance = document.createElement('div')
      instance.className = 'editor-instance'
      instance.innerHTML = '<div class="ProseMirror" tabindex="-1"></div>'
      Object.defineProperty(instance.firstElementChild, 'offsetParent', { get: () => document.body })
      return instance
    }
    const right = editor()
    document.body.insertBefore(right, el) // before the stack in the document: the first editor on show
    try {
      act(() => cell(el, 'recent', 0).focus())
      await act(async () => root?.render(null))
      expect(document.activeElement).not.toBe(right.firstElementChild)
      // With a page on show in the stack too, the caret goes into THAT page.
      await act(async () => root?.render(<StartPage {...doors([v])} />))
      const main = editor()
      el.appendChild(main)
      act(() => cell(el, 'recent', 0).focus())
      await act(async () => root?.render(null))
      expect(document.activeElement).toBe(main.firstElementChild)
    } finally {
      right.remove()
    }
  })

  it('YAZ-3403 S1, S6, S12 to S15, D2: a rest of 400 ms on a page row opens the sidebar\'s page panel; a folder row opens none; a key, the pointer leaving and a scroll close it; with the setting off, or while the Space panel shows, no panel opens', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)
    const v = vault()
    const fixture: Fixture = { trees: { [v]: [dir(`${v}/Projects`), file(`${v}/a.md`)] }, opens: { [v]: { [`${v}/a.md`]: used(2, HOUR), [`${v}/Projects`]: used(1, 2 * HOUR) } } }
    const scope = () => ({ root: v, wikilinks: {} as never, textVars: {} })
    const panel = () => document.querySelector('.page-preview')?.getAttribute('aria-label') ?? null
    const enter = (target: Element) => act(() => void target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    const leave = (target: Element) => act(() => void target.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
    const rest = async (target: Element, ms = HOVER_PREVIEW_DWELL_MS) => {
      enter(target)
      await act(async () => void vi.advanceTimersByTime(ms))
      await act(async () => void (await import('../sidebar/PagePreview')))
    }
    const { el } = await mount(fixture, { hoverPreview: true, previewScope: scope })
    const page = row(el, `${v}/a.md`)
    await rest(page, HOVER_PREVIEW_DWELL_MS - 1)
    expect(panel()).toBeNull() // not before the dwell
    await act(async () => void vi.advanceTimersByTime(1))
    await act(async () => void (await import('../sidebar/PagePreview')))
    expect(panel()).toBe('Preview of a') // S1
    leave(page)
    expect(panel()).toBeNull() // S12: the pointer leaves
    await rest(row(el, `${v}/Projects`))
    expect(panel()).toBeNull() // S6: a folder row
    await rest(page)
    expect(panel()).toBe('Preview of a')
    act(() => void page.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })))
    expect(panel()).toBeNull() // S12: any key
    leave(page)
    await rest(page)
    expect(panel()).toBe('Preview of a')
    act(() => void el.querySelector('.start')!.dispatchEvent(new Event('scroll')))
    expect(panel()).toBeNull() // S13: a scroll
    leave(page)

    // S15: Preview on hover (or New tab page) off — no panel.
    await act(async () => root?.render(<StartPage {...doors([v])} hoverPreview={false} previewScope={scope} />))
    await rest(row(el, `${v}/a.md`))
    expect(panel()).toBeNull()
    leave(row(el, `${v}/a.md`))
    // S14: while the Space panel shows, a rest opens no small panel.
    await act(async () => root?.render(<StartPage {...doors([v])} hoverPreview previewScope={scope} previewPath={`${v}/a.md`} onPreview={vi.fn()} />))
    await rest(row(el, `${v}/a.md`))
    expect(panel()).toBeNull()
  })

  it('S23: in a narrow page area the columns stand one below the other', () => {
    // The page measures ITSELF, not the window: the sidebar and the right panel make it narrow too.
    expect(startCss).toMatch(/\.start\s*\{[^}]*container-type:\s*inline-size;/s)
    expect(startCss).toMatch(/\.start__columns\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/s)
    expect(startCss).toMatch(/@container\s*\(max-width:\s*\d+px\)\s*\{\s*\.start__columns\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s)
  })

  it('YAZ-6779: Recently closed column and card files render FileIcon glyphs alongside other columns', async () => {
    const v = vault()
    const cardFile = { ...file(`${v}/Flash.md`), cardFile: true }
    const { el } = await mount({
      trees: { [v]: [dir(`${v}/Notes`), cardFile, file(`${v}/Closed.md`)] },
      opens: { [v]: { [`${v}/Flash.md`]: used(2, HOUR) } },
      closed: { [v]: { [`${v}/Closed.md`]: NOW - HOUR } },
      favorites: { [v]: [`${v}/Notes`] },
    })
    const closedRow = el.querySelector<HTMLElement>(`.start__column[data-column="closed"] .start__row[data-path="${v}/Closed.md"]`)
    expect(closedRow?.querySelector('.start__name .file-icon[data-kind="markdown"]')).not.toBeNull()
    const cardRow = el.querySelector<HTMLElement>(`.start__column[data-column="recent"] .start__row[data-path="${v}/Flash.md"]`)
    expect(cardRow?.querySelector('.start__name .file-icon[data-kind="card"]')).not.toBeNull()
  })
})
