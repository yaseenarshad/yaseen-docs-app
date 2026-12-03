/**
 * The App shell: Welcome on a null root with no auto-dialog (C2, GRO-2164) and openRoot
 * switching the window's folder in place (C3, GRO-2165). Editor and Sidebar are mocked to
 * observable stubs; the bridge is the jsdom stub pattern (storage.test.ts), so the real
 * storage / api / hook modules run against it.
 */
import { FolderView } from './views/FolderView'
import type { WikilinkResolveSource } from './editor/wikilink/wikilinkPlugin'
import type { RendererCommand } from '@shared/automationNavigation'
import { useAutomationSurface } from './automation/surfaces'
import { openCodeAt } from './code/codeOpener'
import { FORMATS_CHAPTER_TITLE, requestCourse } from './course/openCourse'
import { showTourPlace } from './course/tourBus'
import { COURSE } from './course/script'
import { cardSkillReadOnlyVault } from './vault/cardSkill'
import { CARD_FORMATS_OPEN } from './editor/card/cardFormatHint'
import { defaultCourseState } from '@shared/courseState'
import { LINK_NOTICE_MS, type NoticeKind, type NoticeType } from './lib/notice'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { StrictMode, act, useContext } from 'react'
import { TitleIsName } from './lib/titleRule'
import { createRoot, type Root } from 'react-dom/client'
import { dailyPageName } from '@shared/dailyPage'
import { IDS_FILE } from '@shared/pageId'
import { VAULT_SETTINGS_FILE, workspaceSettingsKey } from '@shared/vaultSettings'
import { DEFAULT_SETTINGS, defaultAppState, defaultFolderState, defaultRightPanelIdentity, type AppState, type FilesAction, type FolderPagesSettings, type FocusFolder, type InboxCarry, type ListScope, type IndexRecord, type IndexResponse, type MovedTab, type MemoryTabFacts, type PageView, type RestoreSessionResult, type SidebarTab, type StartView, type TabAction, type TabRef, type TreeNode, type TreeResponse, type UpdateState, type VaultAppSidebarStart, type WindowEntry, type WindowIdentity, type ZoomStep } from '@shared/types'
import frameDark from '@milkdown/crepe/theme/frame-dark.css?inline'
import frameLight from '@milkdown/crepe/theme/frame.css?inline'
import { CREPE_THEME_STYLE_ID } from './editor/crepeTheme'
import * as continuity from './lib/renameContinuity'
import * as renameLinks from './links/renameLinks'
import { storage } from './lib/storage'
import { clearPlaces, readCollapsed, readPlace, readWidth, savePlace } from './sidebar/tabPlace'
import { registerPageView } from './lib/pageView'
import { fetchTree } from './lib/treeFeed'
import { flushWindow } from './lib/windowFlush'
import type { MutableViewOnlyLinkSource, ViewOnlyLinkSource } from './editor/wikilink/viewOnlyLinkSource'

interface SidebarStubProps {
  /** The first vault of `vaults`, read off them by the stub: the vault the panel is keyed on. */
  root: string
  /** The window's vaults in the order they were added (YAZ-2602 D1): each with its name, its watcher and its index source. */
  vaults: { root: string; name: string; watch: unknown; index: unknown; review: boolean; dueCount: number; reviewing: boolean; tooLarge?: readonly string[]; readOnly?: boolean; unlockedUntil?: number | null; app?: true }[]
  /** "Hide card skill" on the card skill's row (YAZ-5108). */
  onHideCardSkill?: () => void
  /** "Duplicate into <vault>…" on the card skill's row (YAZ-5109). */
  onDuplicateCardSkill?: (vault: string) => void
  /** Right-click → "Share" on a board row (YAZ-3040). */
  onShareFile?: (path: string) => void
  /** The Recents vault filter (YAZ-4450 D6): App's, for the window's session. */
  recentVault?: string | null
  onRecentVault?: (root: string | null) => void
  /** "Hide all others" in Favorites/Focus (YAZ-6574, YAZ-6682). */
  focusOnly?: string | null
  onFocusOnly?: (id: string | null) => void
  /** "Hide all others" in Files (YAZ-5790): the folder shown alone, App's for the window's session. */
  filesOnly?: string | null
  onFilesOnly?: (dir: string | null) => void
  collapsed?: boolean
  /** A Files window's header button (YAZ-3357 D8): Tabs Mission Control. */
  onShowAllTabs?: () => void
  onToNormalWindow?: () => void
  sidebarZoom?: number
  onSidebarZoom?: (percent: number) => void
  exploreSize?: number
  onExploreSize?: (size: number) => void
  defaultSidebarZoom?: number
  defaultExploreSize?: number
  onSetDefaultZooms?: (sidebar: number, explore: number) => void
  /** A Files window's floating preview (YAZ-3357 D9): its popup, or 'overlay'. */
  previewFloat?: unknown
  /** The vault rows the user closed (YAZ-2602 R9): App's, for the session. */
  closedVaults: readonly string[]
  onSetVaultOpen: (root: string, open: boolean) => void
  /** "Add vault to this window" (YAZ-2602 D2): resolves whether the vault was added. */
  onAddVault: (path: string) => Promise<boolean>
  /** Its "Open folder…": the system picker, and the picked folder is added. */
  onPickVault: () => void
  /** "Remove from this window" (YAZ-2602 D7). */
  onRemoveVault: (root: string) => void
  /** A drag of a vault row (YAZ-2631 D5): the window's vaults in the new order. */
  onReorderVaults: (next: string[]) => void
  activeFile: string | null
  activeTab?: string | null
  onOpenFile: (path: string) => void
  /** A double click on a row (YAZ-2648 D2): the workspace's openKept. */
  onKeepFile: (path: string) => void
  onOpenFileBackground: (path: string) => void
  /** The vault whose folder could not be read. */
  onRootMissing: (root: string) => void
  onFileMissing: () => void
  /** The updater's state (YAZ-2976 D4): App's one read, which the footer's pill shows. */
  update: UpdateState
  /** The pill's click: App mounts the "What's new" sheet (D5). */
  onOpenWhatsNew: () => void
  /** The ONE rename door (⚡ YAZ-888): the inline rename AND the drag-move both arrive through it. */
  onRenameFile: (oldPath: string, newPath: string, kind: 'file' | 'dir') => Promise<void>
  /** A drop of two or more rows (YAZ-3250 D1): the door for a list of moves. */
  onMoveEntries: (moves: { oldPath: string; newPath: string; kind: 'file' | 'dir' }[]) => Promise<void>
  /** A move the Sidebar made itself (YAZ-3255 D10): a Paste of a Cut, a Finder move-in. App records it and says it with Undo. */
  onMoved: (gesture: { moves: { oldPath: string; newPath: string; kind: 'file' | 'dir' }[] }, text: string, skipped: boolean) => void
  /** A Manual reorder (YAZ-5917): App puts it on the undo list and says it with Undo. */
  onReordered?: (step: { name: string; undo: () => void; redo: () => void; vault?: string }) => void
  /** A title edit (YAZ-2420 D16) arrives at that same door. */
  onRetitle: (path: string, title: string, kind: 'file' | 'dir') => Promise<void>
  onDeleteEntries: (paths: string[], asked?: boolean) => Promise<void>
  /** App's read-only door (YAZ-4939, YAZ-4985): true = go on. */
  onFileAction?: (root: string) => Promise<boolean>
  /** The vault lock's choices (YAZ-4985). */
  onUnlockVault?: (root: string, choice: 'ten' | 'hour' | 'until') => void
  onLockVault?: (root: string) => void
  onDraggedOut: (paths: string[]) => void
  pendingSearchFocus: boolean
  pendingSearchClear: boolean
  /** The sidebar put the caret in the bar (YAZ-801): App lowers the flag. */
  onSearchFocusHandled: () => void
  /** ⌘O (YAZ-1767 D8): a counter, bumped per request; 0 = none pending for this root. */
  switcherOpenRequest: number
  /** The lens tabs (YAZ-847): App owns the value and the write-through; the sidebar only reports clicks. */
  lens: SidebarTab
  onLensChange: (lens: SidebarTab) => void
  onCollapse: () => void
  revealRequest?: { id: number; path: string; focus?: boolean }
  onRevealConsumed?: (id: number) => void
  /** The row menu a row of the new tab page asked for (YAZ-2663 D6): the Sidebar opens its own menu for the path, at the point. */
  menuRequest?: { id: number; path: string; x: number; y: number } | null
  onMenuConsumed?: (id: number) => void
  /** The name field the New… box asked for (YAZ-3556 D4): the Sidebar opens the right-click "New …" field in the folder. */
  createRequest?: { id: number; kind: 'file' | 'drawing' | 'diagram'; dir: string } | null
  onCreateConsumed?: (id: number) => void
  /** The way out of the empty search bar (YAZ-2663 D7, S33): the keyboard focus goes to the new tab page, when one shows and has a row. */
  onLeaveToPage?: () => boolean
  /** A folder search row (🔒 D3, YAZ-1491): App flips to Files and issues a reveal request for the dir — with `focus` when the keyboard asked (YAZ-2662 D1, D8). */
  onRevealInFiles?: (path: string, focus?: boolean) => void
  /** The preview panel of the search (YAZ-2662 D5): the path that App draws, and the one door that names it or clears it. */
  previewPath: string | null
  onPreview: (path: string | null) => void
  /** The sidebar's own width in px (YAZ-738), applied to its aside only (YAZ-2194). */
  width: number
  /** The aside itself, which a resize drag writes its live width to (YAZ-2239). */
  asideRef?: React.Ref<HTMLElement>
  viewOnlyLinks: ViewOnlyLinkSource
  /**
   * ⌘⇧C's read-only window into the sidebar's selection (YAZ-1338, 🔒 D4): App owns the
   * listener (the sidebar unmounts on collapse), the Sidebar owns the state (🔒 D1) and
   * writes it here; App only ever reads.
   */
  selectionRef: { current: ReadonlySet<string> }
  onNotice: (message: string, icon?: NoticeKind, type?: NoticeType) => void
  /** ⌘C / ⌘X / ⌘V's handle (D6 amended, YAZ-1674): App asks, the Sidebar (here a stub) answers. */
  clipboardRef: { current: { cutOrCopy: (op: 'copy' | 'cut') => boolean; paste: () => boolean; delete: () => boolean } | null }
  /** Whether this vault has card review on (YAZ-4967): the Inbox row and the review items exist only then. */
  review: boolean
  /** The Inbox row (YAZ-4967): App counts the cards due and owns the one review session. */
  dueCount: number
  reviewing: boolean
  onOpenInbox: () => void
  /** An Inbox row's click (YAZ-2602 R5): the vault whose row it is. */
  onInbox: (root: string) => void
  // YAZ-5054: an Inbox row's "Open in new window".
  onInboxNewWindow?: (root: string) => void
  /** "Review this folder" (YAZ-2322): the sidebar hands the folder's ABSOLUTE path. */
  onReviewFolder: (dirPath: string) => void
  /** "Review this page" (YAZ-4967): the page's absolute path. */
  onReviewPage: (path: string) => void
  /** The vault menu's "Open in this window" (YAZ-1798 D11): the one in-place switch. */
  onOpenVaultHere: (path: string) => Promise<boolean>
  /** The Sessions tab's doors (YAZ-3147 D3, D5): App restores, saves and updates; the new row's name field is App's request. */
  onRestoreSession: (id: string) => void
  onSaveSession: () => void
  onUpdateSession: (id: string) => void
  sessionNameRequest: string | null
  onSessionNameConsumed: () => void
  /** The footer's calendar button (YAZ-3607 D7): a background tab on ⌘-click (YAZ-3776). */
  onOpenDailyPage?: (background: boolean) => void
}

const captured = vi.hoisted(() => ({
  sidebar: null as SidebarStubProps | null,
  /** Sidebar stub renders — one per App render while the sidebar is open. */
  sidebarRenders: 0,
  editorOpeners: [] as { path: string | null; open: (path: string) => void }[],
  /** Each Editor stub render's link opener (YAZ-3936): where an open gesture's action sends a link. */
  linkOpeners: [] as { path: string | null; open?: (path: string, where?: 'thisTab' | 'newTab' | 'backgroundTab') => void }[],
  /** The page title's commit, as the newest editor was handed it (YAZ-2420 D16). */
  editorRetitle: undefined as ((path: string, title: string, kind: 'file' | 'dir') => void) | undefined,
  /** The title fields' rule (YAZ-5580), as the newest editor reads it from App: is a title typed for a path its file's name? */
  titleIsName: undefined as ((path: string) => boolean) | undefined,
  viewOnlyLinks: [] as Array<ViewOnlyLinkSource | undefined>,
  /** The new tab page (YAZ-2663 D3), as App last handed it its doors; null while it does not show. */
  startPage: null as { roots: readonly string[]; onOpen: (path: string) => void; onOpenBackground: (path: string) => void; onShowInFiles: (path: string) => void; onBack: () => void; onRowMenu: (path: string, x: number, y: number) => void; onBackToSearch: () => void; focusRef: { current: (() => boolean) | null }; previewPath?: string | null; onPreview?: (path: string | null) => void } | null,
  /** The door of the new tab page stub (YAZ-2663 S33): whether its first row took the keyboard focus. */
  startPageFocus: vi.fn(() => true),
  /** One entry per Editor stub render, with the vault it was handed (YAZ-2602): its root, its index source, the window's new-page folder — and the table of contents setting with its door (YAZ-2700 D2). */
  /** Each main tab's zoom door (YAZ-3647 D2), by tab id, as the newest Editor stub render was handed it. */
  zoomDoors: new Map<string, (tabId: string, zoom: string | null, quiet: boolean, label: string | null) => void>(),
  /** The card flow mounts the REAL page editor (`./editor/Editor`); every other test the stub. */
  realEditor: false,
  crepes: [] as import('@milkdown/crepe').Crepe[],
  jumpedLines: [] as { path: string | null; line: number }[],
  editors: [] as { path: string | null; root: string; wikilinks: unknown; sync?: { state: string } | null; newPageFolderFor?: (sourcePath: string) => string; onUserEdit?: (path: string) => void; tableOfContents?: string; tocOnByDefault?: boolean; contentWidth?: string; onChangeTableOfContents?: (mode: 'auto' | 'pinned' | 'off') => void; tableOfContentsWidth?: number; onChangeTableOfContentsWidth?: (width: number) => void; onChangeCommentsOrder?: (order: 'newest' | 'oldest') => void; startView?: PageView; vaultReadOnly?: boolean; onVaultLock?: (step: () => Promise<unknown> | void) => () => void; folderPages?: FolderPagesSettings }[],
}))

vi.mock('./code/codeOpener', () => ({
  openCodeAt: vi.fn((path: string, _place: { lineNumber: number; column: number }, open: (path: string) => void) => open(path)),
}))

vi.mock('./editor/Editor', async (importOriginal) => {
  const real = await importOriginal<typeof import('./editor/Editor')>()
  return {
  /** The REAL page editor while `captured.realEditor` is on (the card flow), else the stub. */
  Editor: (props: Parameters<typeof real.Editor>[0]) => (captured.realEditor ? <real.Editor {...props} /> : <EditorStub {...(props as unknown as Parameters<typeof EditorStub>[0])} />),
  }
})
/** Each real editor's Crepe, newest last (the card flow drives its ProseMirror view). */
vi.mock('./editor/createCrepe', async (importOriginal) => {
  const real = await importOriginal<typeof import('./editor/createCrepe')>()
  return {
    ...real,
    createCrepe: (opts: Parameters<typeof real.createCrepe>[0]) => {
      const crepe = real.createCrepe(opts)
      captured.crepes.push(crepe)
      return crepe
    },
  }
})
const EditorStub = ({ folderPages, vaultReadOnly, onVaultLock, root, path, onOpenFile, onOpenFileBackground, onOpenLink, viewOnlyLinks, onRetitle, wikilinks, sync, newPageFolderFor, onUserEdit, tableOfContents, tocOnByDefault, contentWidth, onChangeTableOfContents, tableOfContentsWidth, onChangeTableOfContentsWidth, onChangeCommentsOrder, startView, tabId, onZoom }: { tabId?: string; onZoom?: (tabId: string, zoom: string | null, quiet: boolean, label: string | null) => void; root: string; path: string | null; onOpenFile: (path: string) => void; onOpenFileBackground?: (path: string) => void; onOpenLink?: (path: string, where?: 'thisTab' | 'newTab' | 'backgroundTab') => void; viewOnlyLinks?: ViewOnlyLinkSource; onRetitle?: (path: string, title: string, kind: 'file' | 'dir') => void; wikilinks?: unknown; sync?: { state: string } | null; newPageFolderFor?: (sourcePath: string) => string; onUserEdit?: (path: string) => void; tableOfContents?: string; tocOnByDefault?: boolean; contentWidth?: string; onChangeTableOfContents?: (mode: 'auto' | 'pinned' | 'off') => void; tableOfContentsWidth?: number; onChangeTableOfContentsWidth?: (width: number) => void; onChangeCommentsOrder?: (order: 'newest' | 'oldest') => void; startView?: PageView; vaultReadOnly?: boolean; onVaultLock?: (step: () => Promise<unknown> | void) => () => void; folderPages?: FolderPagesSettings }) => {
    captured.editors.push({ vaultReadOnly, onVaultLock, path, root, wikilinks, sync, newPageFolderFor, onUserEdit, tableOfContents, tocOnByDefault, contentWidth, onChangeTableOfContents, tableOfContentsWidth, onChangeTableOfContentsWidth, onChangeCommentsOrder, startView, folderPages })
    if (tabId !== undefined && onZoom !== undefined) captured.zoomDoors.set(tabId, onZoom)
    captured.editorOpeners.push({ path, open: onOpenFile })
    captured.linkOpeners.push({ path, open: onOpenLink })
    captured.editorRetitle = onRetitle
    captured.titleIsName = useContext(TitleIsName)
    captured.viewOnlyLinks.push(viewOnlyLinks)
    useAutomationSurface(tabId === undefined ? null : `editor:${tabId}`, {
      ready: true,
      inspect: () => ({}),
      jumpToLine: (line) => captured.jumpedLines.push({ path, line }),
    })
    if (path === '/v/Automation Folder') return <FolderView path={path} root={root} source={wikilinks as WikilinkResolveSource} onOpenFile={onOpenFile} onRetitle={() => {}} commentsOrder="oldest" onChangeCommentsOrder={() => {}} />
    return (
      <div data-editor data-root={root} data-path={path ?? ''}>
        <button type="button" data-open-right-current onClick={() => onOpenFile('/v/c.md')} />
        <button type="button" data-open-right-background onClick={() => onOpenFileBackground?.('/v/d.md')} />
      </div>
    )
  }
// The new tab page reads the favorites and the trees itself (StartPage.test.tsx): here it is a stub that shows whether App mounts it.
vi.mock('./workspace/StartPage', async () => {
  const { useEffect } = await import('react')
  return {
    StartPage: (props: NonNullable<typeof captured.startPage>) => {
      // In an effect, each render: StrictMode runs the clean-up of a mount one time before the page stays.
      useEffect(() => {
        captured.startPage = props
        // The page fills App's box with its way in, and empties it when it goes (YAZ-2663 S33).
        props.focusRef.current = captured.startPageFocus
        return () => {
          captured.startPage = null
          props.focusRef.current = null
        }
      })
      return <div data-start-page data-roots={props.roots.join(' ')} />
    },
  }
})
vi.mock('./sidebar/Sidebar', () => ({
  Sidebar: (props: Omit<SidebarStubProps, 'root' | 'review' | 'dueCount' | 'reviewing' | 'onOpenInbox'>) => {
    // The first vault's own, as a window with one vault reads them: its folder and its Inbox row (YAZ-2602 R5).
    const { root, review, dueCount, reviewing } = props.vaults[0]
    captured.sidebar = { ...props, root, review, dueCount, reviewing, onOpenInbox: () => props.onInbox(root) }
    captured.sidebarRenders++
    return <aside ref={props.asideRef} className="sidebar" data-sidebar data-root={root} />
  },
}))

/** The sidebar element when visible (mounted and not animated shut in `.sidebar-shell--collapsed`, YAZ-6146). */
const visibleSidebar = (el: HTMLElement): HTMLElement | null =>
  el.querySelector<HTMLElement>('.sidebar-shell:not(.sidebar-shell--collapsed) [data-sidebar]')

import { App, preloadTabBoard, replayNotice } from './App'
import { CARD_PREVIEW } from './editor/card/cardOpen'
import { CARD_OPEN, cardBlockViewOfDom } from './editor/card/cardBlockView'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { cardRecords } from '@shared/cardLine'
import { splitFrontmatter } from '@shared/frontmatter'
import { getMarkdownForSave } from './editor/createCrepe'
import { dropAllPageWindows, keepPageWindow, pageWindowKey, pageWindowMemory, openPageWindow } from './views/view/PageWindow'
import { MOVE_ROW_TITLE_MAX } from './tabs/windowLabel'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

/** The full `window.yaseenDocs` surface the App tree touches, all observable. `files` backs readFile/writeFile (the E1c rewrite path). */
type IdentityFixture = Omit<WindowIdentity, 'roots' | 'rightPanel' | 'sidebarCollapsed' | 'sidebarLens'> & Partial<Pick<WindowIdentity, 'roots' | 'rightPanel' | 'sidebarCollapsed' | 'sidebarLens'>>

function installBridge(state: AppState, identity: IdentityFixture, files: Record<string, { content: string; mtime: number }> = {}) {
  const automationRequests = new Set<(request: RendererCommand) => void>()
  const stateChanged = new Set<(next: AppState) => void>()
  const windowViews = new Set<() => (StartView | null)[]>()
  const windowTabs = new Set<() => MemoryTabFacts[]>()
  const menuOpenRoot = new Set<(path: string) => void>()
  const menuOpenFolder = new Set<() => void>()
  const menuSearch = new Set<() => void>()
  const menuExplore = new Set<() => void>()
  const menuSwitchVault = new Set<() => void>()
  const menuSettings = new Set<() => void>()
  const menuToggleSidebar = new Set<() => void>()
  const menuCloseTab = new Set<() => void>()
  const menuNextTab = new Set<() => void>()
  const menuPrevTab = new Set<() => void>()
  const menuTabOverview = new Set<() => void>()
  const menuBack = new Set<() => void>()
  const menuForward = new Set<() => void>()
  // Window › Open Back / Forward in New Tab (YAZ-4156 7).
  const menuBackNewTab = new Set<() => void>()
  const menuForwardNewTab = new Set<() => void>()
  const menuNewTab = new Set<() => void>()
  const windowGlow = new Set<(on: boolean) => void>()
  const menuNewWindow = new Set<() => void>()
  // ⌘N and ⌘D (YAZ-3556 D1).
  const menuNewItem = new Set<() => void>()
  const menuGoTo = new Set<() => void>()
  // File › Open Today's Daily Page (YAZ-3607 D11).
  const menuDailyPage = new Set<() => void>()
  const menuZoom = new Set<(step: ZoomStep) => void>()
  const menuWhatsNew = new Set<() => void>()
  // The board gestures (YAZ-3037): Export Excalidraw Drawing… is the one App routes itself during a review.
  const menuExportDrawing = new Set<() => void>()
  const menuShareLink = new Set<() => void>()
  const linkOpenFile = new Set<(payload: string | { path: string; cardId?: string; drawingIndex?: number; line?: number }) => void>()
  const linkRecovery = new Set<(req: import('@shared/links').DocsLinkRecoveryRequest) => void>()
  const linkNotice = new Set<(message: string) => void>()
  const linkTakeTab = new Set<(tab: MovedTab) => void>()
  // Another window's tab board (YAZ-3343 D3, D10, D13): it picks, closes or sends this window's tabs by ref.
  const linkFocusTab = new Set<(ref: TabRef) => void>()
  const linkCloseTabs = new Set<(refs: TabRef[]) => void>()
  const linkSendTab = new Set<(req: { to: string; ref: TabRef }) => void>()
  const linkSetRoots = new Set<(roots: string[]) => void>()
  const linkPopOutTab = new Set<(ref: TabRef) => void>()
  const linkAddVaultAndTake = new Set<(req: { vault: string; from: string; ref: TabRef }) => void>()
  const linkHighlightTab = new Set<(ref: TabRef | null) => void>()
  const linkTabAction = new Set<(req: { ref: TabRef; action: TabAction }) => void>()
  const linkFromFiles = new Set<(action: FilesAction) => void>()
  const linkTakeInbox = new Set<(carry: InboxCarry) => void>()
  const linkOpenTarget = new Set<(req: { root: string; target: 'inbox' | 'today' }) => void>()
  const linkSidebarStart = new Set<(req: { root?: string; sidebarStart: VaultAppSidebarStart }) => void>()
  const fileRenamed = new Set<(ev: { oldPath: string; newPath: string; kind?: 'file' | 'dir' }) => void>()
  const fileDeleted = new Set<(ev: { path: string; kind: 'file' | 'dir' }) => void>()
  const dragLanded = new Set<(ev: { paths: string[] }) => void>()
  const menuSub = (set: Set<() => void>) =>
    vi.fn((l: () => void) => {
      set.add(l)
      return () => set.delete(l)
    })
  const bridge = {
    automation: { onRequest: vi.fn((listener: (request: RendererCommand) => void) => { automationRequests.add(listener); return () => automationRequests.delete(listener) }), ready: vi.fn(async () => {}), reply: vi.fn(async () => {}) },
    tree: vi.fn(async (root: string): Promise<TreeResponse> => ({ root, tree: [], generatedAt: 1 })),
    // Empty index (GRO-2190): WikilinkIndexBridge reads it for wikilink resolution.
    index: vi.fn(async (root: string): Promise<IndexResponse> => ({ root, records: [], folders: [], generatedAt: 1, ids: true })),
    // No cold diff by default (E1c, GRO-2242): the external-rename tests stub a hit.
    coldDiff: vi.fn(async (_root?: string): Promise<unknown> => null),
    readFile: vi.fn(async (path: string) => {
      const f = files[path]
      if (f === undefined) return Promise.reject({ code: 'NOT_FOUND', message: 'path does not exist', path })
      return { path, content: f.content, mtime: f.mtime, size: f.content.length }
    }),
    // The tab board's pages (YAZ-2648 D6): no page has a head here, so a page shows its title.
    readHeads: vi.fn(async (paths: readonly string[]) => paths.map(() => null)),
    writeFile: vi.fn(async ({ path, content }: { path: string; content: string }) => {
      files[path] = { content, mtime: (files[path]?.mtime ?? 0) + 1 }
      return { path, mtime: files[path].mtime, size: content.length }
    }),
    // Like the real `wx` write it NEVER overwrites: an existing path rejects ALREADY_EXISTS.
    createFile: vi.fn(async (req: string | { path: string; content?: string }) => {
      const { path, content } = typeof req === 'string' ? { path: req, content: '' } : req
      if (files[path] !== undefined) return Promise.reject({ code: 'ALREADY_EXISTS', message: 'path already exists', path })
      files[path] = { content: content ?? '', mtime: 1 }
      return { path, mtime: 1, size: (content ?? '').length }
    }),
    // Today's daily page in the main process (YAZ-4269 D2), as it is in a vault without IDs and the flat layout: the
    // page named by the title in the daily pages folder, found when it is there, else made.
    makeDailyPage: vi.fn(async (vault: string) => {
      const title = dailyPageName(state.settings.dailyPageFormat, new Date()).trim()
      const path = `${vault}/${state.settings.dailyPageFolder}/${title}.md`
      const created = files[path] === undefined
      if (created) files[path] = { content: '', mtime: 1 }
      return { path, title, id: null, created, others: [] }
    }),
    pickFolder: vi.fn(async () => ({ cancelled: true as const })),
    watch: vi.fn((_root?: string, _listener?: unknown): (() => void) => () => undefined),
    state: {
      get: vi.fn(async () => state),
      setSettings: vi.fn(async () => undefined),
      pushRecent: vi.fn(async () => undefined),
      removeRecent: vi.fn(async () => undefined),
      setFolder: vi.fn(async () => undefined),
      setFolds: vi.fn(async () => undefined),
      setTocSource: vi.fn(async () => undefined),
      setTocSwitch: vi.fn(async () => undefined),
      setBaseGroups: vi.fn(async () => undefined),
      // The tab board's canvas (YAZ-3343 D1): the switch and the moved cards.
      setTabCanvas: vi.fn(async () => undefined),
      setCourse: vi.fn(async () => undefined),
      onChange: vi.fn((listener: (next: AppState) => void) => {
        stateChanged.add(listener)
        return () => stateChanged.delete(listener)
      }),
    },
    window: {
      identity: vi.fn(async (): Promise<WindowIdentity> => ({
        ...identity,
        roots: identity.roots ?? (identity.root === null ? [] : [identity.root]),
        rightPanel: identity.rightPanel ?? defaultRightPanelIdentity(),
        sidebarCollapsed: identity.sidebarCollapsed ?? false,
        sidebarLens: identity.sidebarLens ?? 'favorites',
      })),
      setIdentity: vi.fn(async (_patch: Partial<Omit<WindowIdentity, 'id'>>) => undefined),
      open: vi.fn(),
      // ⌘⇧N (YAZ-2951 D5): the window saves its page, then asks main for the copy with its page view.
      duplicate: vi.fn(async (_view?: PageView) => undefined),
      // A tab's "Move to new window" (YAZ-2933): main opens the window; the tab leaves this one after.
      popOut: vi.fn(async (_path: string, _carry?: { view?: PageView }) => undefined),
      pageClosed: vi.fn(async (_files: readonly string[]) => undefined),
      // A tab's "Move to ▸ <window>" (YAZ-3091 D1): main hands the tab to that window; the tab leaves this one after.
      moveTo: vi.fn(async (_to: string, _path: string, _carry?: { view?: PageView; name?: string }) => undefined),
      // The Inbox tab's moves (YAZ-5054): main opens the window or hands it on; the Inbox leaves this one after.
      inboxToNewWindow: vi.fn(async (_carry: InboxCarry) => undefined),
      moveInboxTo: vi.fn(async (_to: string, _carry: InboxCarry) => undefined),
      closeSelf: vi.fn(async () => undefined),
      // "Move to ▸" (YAZ-3091 D8): a row under the pointer lights up its window; another window's row lights up this one.
      highlight: vi.fn(async (_to: string | null) => undefined),
      // The tab board's doors to other windows (YAZ-3343 D3, D13, D14).
      focusTab: vi.fn(async (_to: string, _ref: TabRef) => undefined),
      closeTabs: vi.fn(async (_to: string, _refs: readonly TabRef[]) => undefined),
      moveTab: vi.fn(async (_from: string, _to: string, _ref: TabRef, _at?: number) => undefined),
      // A tab let go off every window (YAZ-3637 D3): main opens one there, or moves this one, or saw the point on a window.
      tearOff: vi.fn(async (_path: string, _carry: unknown, _point: { x: number; y: number }, _alone: boolean): Promise<'none' | 'moved' | 'opened'> => 'opened'),
      setName: vi.fn(async (_id: string, _name: string | null) => undefined),
      // The board's frames and empty canvas (YAZ-3343 D21, D22).
      closeOther: vi.fn(async (_id: string) => undefined),
      openBehind: vi.fn(async () => 'w-new'),
      // The Files window's doors (YAZ-3357).
      openFiles: vi.fn(async (_root: string | null) => undefined),
      openFromFiles: vi.fn(async (_action: FilesAction) => undefined),
      filesWide: vi.fn(async (_open: boolean) => undefined),
      filesPreview: vi.fn(async (_req: unknown) => undefined),
      filesToNormal: vi.fn(async () => undefined),
      setRoots: vi.fn(async (_id: string, _roots: readonly string[]) => undefined),
      popOutTab: vi.fn(async (_from: string, _ref: TabRef) => undefined),
      addVaultAndTake: vi.fn(async (_to: string, _vault: string, _from: string, _ref: TabRef) => undefined),
      showWindow: vi.fn(async (_id: string) => undefined),
      hiddenWindows: vi.fn(async (): Promise<string[]> => []),
      onHiddenWindows: vi.fn(() => () => undefined),
      minimizedWindows: vi.fn(async (): Promise<string[]> => []),
      onMinimizedWindows: vi.fn(() => () => undefined),
      highlightTab: vi.fn(async (_to: string, _ref: TabRef | null) => undefined),
      tabAction: vi.fn(async (_to: string, _ref: TabRef, _action: unknown) => undefined),
      onGlow: vi.fn((l: (on: boolean) => void) => {
        windowGlow.add(l)
        return () => windowGlow.delete(l)
      }),
      // Main's one open-recent door (YAZ-1767 D1): a vault window's picks and Open Recent land here (YAZ-1914 D1).
      openRecent: vi.fn(async (_path: string) => true),
      // Main saves the CALLING window's vaults under the name (YAZ-2602 D8): a reorder asks it for the workspace that matches (YAZ-2631 D5).
      saveSet: vi.fn(async (_name: string) => true),
      // A saved workspace's door (YAZ-2602 S65): main raises its window, else the empty caller hears `link:set-roots` (YAZ-3886).
      openSet: vi.fn(async (_id: string): Promise<{ opened: boolean; missing: string[] }> => ({ opened: true, missing: [] })),
      // Sessions (YAZ-3147 D2): main saves the CALLING window's tabs and answers the id; a restore answers what exists.
      saveSession: vi.fn(async (_name: string, _replaceId?: string): Promise<string | null> => 's-new'),
      restoreSession: vi.fn(async (_id: string): Promise<RestoreSessionResult> => ({ tabs: [], roots: [], missing: [] })),
      onFlush: vi.fn(() => () => undefined),
      // The memory reload (YAZ-3737 D4): main asks the page for every tab's view, in strip order.
      onViews: vi.fn((l: () => (StartView | null)[]) => {
        windowViews.add(l)
        return () => windowViews.delete(l)
      }),
      // Settings › Memory (YAZ-3946): main asks the page for every tab's facts, in strip order.
      onTabs: vi.fn((l: () => MemoryTabFacts[]) => {
        windowTabs.add(l)
        return () => windowTabs.delete(l)
      }),
    },
    menu: {
      onOpenFolder: menuSub(menuOpenFolder),
      onOpenRoot: vi.fn((l: (path: string) => void) => {
        menuOpenRoot.add(l)
        return () => menuOpenRoot.delete(l)
      }),
      onSearch: menuSub(menuSearch),
      onExplore: menuSub(menuExplore),
      onSwitchVault: menuSub(menuSwitchVault),
      onSettings: menuSub(menuSettings),
      onToggleSidebar: menuSub(menuToggleSidebar),
      onCloseTab: menuSub(menuCloseTab),
      onNextTab: menuSub(menuNextTab),
      onPrevTab: menuSub(menuPrevTab),
      onTabOverview: menuSub(menuTabOverview),
      onBack: menuSub(menuBack),
      onForward: menuSub(menuForward),
      onBackNewTab: menuSub(menuBackNewTab),
      onForwardNewTab: menuSub(menuForwardNewTab),
      onNewTab: menuSub(menuNewTab),
      onNewWindow: menuSub(menuNewWindow),
      onNewItem: menuSub(menuNewItem),
      onGoTo: menuSub(menuGoTo),
      onDailyPage: menuSub(menuDailyPage),
      onKeySheet: menuSub(new Set()),
      onZoom: vi.fn((l: (step: ZoomStep) => void) => {
        menuZoom.add(l)
        return () => menuZoom.delete(l)
      }),
      onWhatsNew: menuSub(menuWhatsNew),
      onExportImage: menuSub(new Set()),
      onExportDrawing: menuSub(menuExportDrawing),
      onShareLink: menuSub(menuShareLink),
      onCanvasBackground: vi.fn(() => () => undefined),
    },
    link: {
      onOpenFile: vi.fn((l: (payload: string | { path: string; cardId?: string; drawingIndex?: number; line?: number }) => void) => {
        linkOpenFile.add(l)
        return () => linkOpenFile.delete(l)
      }),
      onRecovery: vi.fn((l: (req: import('@shared/links').DocsLinkRecoveryRequest) => void) => {
        linkRecovery.add(l)
        return () => linkRecovery.delete(l)
      }),
      copy: vi.fn(async (req: { path: string }) => ({ url: `https://docs.yaseenarshad.com/open#v=v&p=${encodeURIComponent(req.path)}`, title: 'Doc' })),
      openDocsUrl: vi.fn(async () => undefined),
      openPathInVault: vi.fn(async () => undefined),
      syncAndRetry: vi.fn(async () => ({ ok: true })),
      pickFolderAndRetry: vi.fn(async () => ({ ok: true })),
      onNotice: vi.fn((l: (message: string) => void) => {
        linkNotice.add(l)
        return () => linkNotice.delete(l)
      }),
      onTakeTab: vi.fn((l: (tab: MovedTab) => void) => {
        linkTakeTab.add(l)
        return () => linkTakeTab.delete(l)
      }),
      onFocusTab: vi.fn((l: (ref: TabRef) => void) => {
        linkFocusTab.add(l)
        return () => linkFocusTab.delete(l)
      }),
      onCloseTabs: vi.fn((l: (refs: TabRef[]) => void) => {
        linkCloseTabs.add(l)
        return () => linkCloseTabs.delete(l)
      }),
      onSendTab: vi.fn((l: (req: { to: string; ref: TabRef; at?: number }) => void) => {
        linkSendTab.add(l)
        return () => linkSendTab.delete(l)
      }),
      onSetRoots: vi.fn((l: (roots: string[]) => void) => {
        linkSetRoots.add(l)
        return () => linkSetRoots.delete(l)
      }),
      onPopOutTab: vi.fn((l: (ref: TabRef) => void) => {
        linkPopOutTab.add(l)
        return () => linkPopOutTab.delete(l)
      }),
      onAddVaultAndTake: vi.fn((l: (req: { vault: string; from: string; ref: TabRef }) => void) => {
        linkAddVaultAndTake.add(l)
        return () => linkAddVaultAndTake.delete(l)
      }),
      onHighlightTab: vi.fn((l: (ref: TabRef | null) => void) => {
        linkHighlightTab.add(l)
        return () => linkHighlightTab.delete(l)
      }),
      onTabAction: vi.fn((l: (req: { ref: TabRef; action: TabAction }) => void) => {
        linkTabAction.add(l)
        return () => linkTabAction.delete(l)
      }),
      // A Files window's click run in this window (YAZ-3357 D2).
      onOpenFromFiles: vi.fn((l: (action: FilesAction) => void) => {
        linkFromFiles.add(l)
        return () => linkFromFiles.delete(l)
      }),
      // Another window's Inbox moved here (YAZ-5054).
      onTakeInbox: vi.fn((l: (carry: InboxCarry) => void) => {
        linkTakeInbox.add(l)
        return () => linkTakeInbox.delete(l)
      }),
      // A Vault App launcher target (`?open=inbox` or `?open=today`, YAZ-5967 / YAZ-6503).
      onOpenTarget: vi.fn((l: (req: { root: string; target: 'inbox' | 'today' }) => void) => {
        linkOpenTarget.add(l)
        return () => linkOpenTarget.delete(l)
      }),
      // A Vault App or Workspace App Start View (YAZ-6682).
      onSidebarStart: vi.fn((l: (req: { root?: string; sidebarStart: VaultAppSidebarStart }) => void) => {
        linkSidebarStart.add(l)
        return () => linkSidebarStart.delete(l)
      }),
      ready: vi.fn(async () => undefined),
    },
    // In-app rename (Links E1, GRO-2194) + external repair (E1c, GRO-2242): App subscribes to
    // the renamed push on mount; the banner's Update goes through repairRename.
    file: {
      rename: vi.fn(async ({ oldPath, newPath }: { oldPath: string; newPath: string }) => ({ oldPath, newPath })),
      // A title edit (YAZ-2420 D16): the name main would build is each test's to say; by default the path stands.
      retitle: vi.fn(async ({ path }: { path: string; title: string }) => ({ oldPath: path, newPath: path, kind: 'file' as 'file' | 'dir' })),
      repairRename: vi.fn(async ({ oldPath, newPath }: { oldPath: string; newPath: string }) => ({ oldPath, newPath, kind: 'file' as const })),
      onRenamed: vi.fn((l: (ev: { oldPath: string; newPath: string; kind?: 'file' | 'dir' }) => void) => {
        fileRenamed.add(l)
        return () => fileRenamed.delete(l)
      }),
      // In-app delete (GRO-2272): the invoke plus the push every window receives.
      delete: vi.fn(async ({ path }: { path: string }) => ({ path, kind: 'file' as 'file' | 'dir', trashed: null as string | null })),
      // The Undo of a delete (YAZ-3268 D16): the Trash entry goes back to its old place.
      putBack: vi.fn(async ({ path }: { trashed: string; path: string }) => ({ path, kind: 'file' as 'file' | 'dir' })),
      onDeleted: vi.fn((l: (ev: { path: string; kind: 'file' | 'dir' }) => void) => {
        fileDeleted.add(l)
        return () => fileDeleted.delete(l)
      }),
      // A drop in this window tells main its paths, and main says when this window's drag out landed in another window (YAZ-3263).
      pathFor: vi.fn((file: File) => `/Users/yasin/Downloads/${file.name}`),
      droppedHere: vi.fn(async (_req: { paths: string[] }) => undefined),
      onDragLanded: vi.fn((l: (ev: { paths: string[] }) => void) => {
        dragLanded.add(l)
        return () => dragLanded.delete(l)
      }),
      // The mouse button's release after a drag out (YAZ-3294 D24): the sidebar's to hear.
      onDragEnded: vi.fn((_l: (ev: { paths: string[] }) => void) => () => undefined),
    },
    // No declarations (GRO-2202): the sidebar reads them for "New ▸"; empty = no menu change.
    properties: {
      get: vi.fn(async (r: string) => ({ root: r, version: 1, properties: {} })),
      onChange: vi.fn(() => () => undefined),
    },
    // Sync off (YAZ-1081 3A): App owns one `useGithubSync`, which subscribes on mount. `off` is
    // the real default for a vault nobody switched on — no chip state to assert here, and no
    // attention banner. The sync UI's own tests are SyncIndicator/SettingsDialog/syncAttention.
    github: {
      status: vi.fn(async (r: string) => ({ root: r, state: 'off' as const })),
      syncNow: vi.fn(async (r: string) => ({ root: r, state: 'off' as const })),
      setEnabled: vi.fn(async (r: string) => ({ root: r, state: 'off' as const })),
      onStatus: vi.fn(() => () => undefined),
      history: vi.fn(async () => []),
      version: vi.fn(),
      restore: vi.fn(async () => undefined),
    },
    // YAZ-5041: the window tells main when no page is on show (the Inbox tab, the blank tab), for the app menu.
    hotkeys: { noPageInFront: vi.fn(async () => undefined) },
    // Settings › Sharing (YAZ-3040): not set up, nothing shared.
    share: {
      status: vi.fn(async () => ({ state: 'off' as const, url: null, workersDevUrl: null, customDomain: null, accountName: null, workerName: null, bucketName: null, readyAt: null, demo: false })),
      list: vi.fn(async () => []),
      get: vi.fn(async () => null),
      onChanged: vi.fn(() => () => undefined),
      onSetupProgress: vi.fn(() => () => undefined),
    },
    // Settings › Storage (YAZ-3039): a plain folder, no git.
    storage: {
      stats: vi.fn(async (r: string) => ({ root: r, boards: { bytes: 0, count: 0 }, pictures: { bytes: 0, count: 0 }, other: { bytes: 0, count: 0 }, git: null, large: [], embedded: { bytes: 0, boards: 0 } })),
      shrink: vi.fn(async () => ({ shrunk: 0, skipped: 0, bytesMoved: 0 })),
    },
    // No `review.json` (YAZ-4967), so card review has its defaults: each vault owns one `useReviewSettings`, which reads and subscribes on vault open.
    vaultConfig: { read: vi.fn(async (_root?: string, _name?: string): Promise<unknown> => null), write: vi.fn(async () => undefined), onChange: vi.fn(() => () => undefined) },
    // "Duplicate into <vault>…" (YAZ-5109): main copies the card skill into the vault as `Card skill`.
    cardSkill: { duplicate: vi.fn(async (vault: string, _again: boolean): Promise<{ made: string } | { exists: string }> => ({ made: `${vault}/Card skill` })) },
    // A vault's IDs (YAZ-2677): main saves the answer and runs the duplicate check.
    ids: {
      set: vi.fn(async (_root?: string, _enabled?: boolean, _letters?: string): Promise<void> => undefined),
      check: vi.fn(async (_root?: string) => 'No duplicates.'),
      // The rows "ID letters" and "Old IDs" (YAZ-2677 D5, D6).
      state: vi.fn(async (_root?: string) => ({ letters: 'YAZ', pages: 0, stale: 0, old: 0 })),
      reletter: vi.fn(async (_root?: string, letters = 'YAZ') => ({ letters, pages: 0, stale: 0, old: 0 })),
      backfill: vi.fn(async (_root?: string) => ({ letters: 'YAZ', pages: 0, stale: 0, old: 0 })),
      onChanged: vi.fn(() => () => undefined),
    },
    // The sounds of a gesture (YAZ-3267 D15): App asks once per gesture that lands or trashes something.
    app: { sound: vi.fn(async (_kind: 'land' | 'trash') => undefined), home: vi.fn(async () => '/Users/me') },
    // Focus and Favorites of each vault (YAZ-3264 D1): App reads them now, the sidebar draws them. Empty here.
    favorites: { get: vi.fn(async (_root: string): Promise<string[]> => []), set: vi.fn(async () => undefined), onChanged: vi.fn(() => () => undefined) },
    newPlaces: { get: vi.fn(async (_root: string) => [null, null, null]), set: vi.fn(async () => undefined), onChanged: vi.fn(() => () => undefined) },
    icons: { get: vi.fn(async (_root: string) => ({ paths: {} })), set: vi.fn(async () => undefined), onChanged: vi.fn(() => () => undefined) },
    focus: { get: vi.fn(async (_root: string): Promise<string[]> => []), set: vi.fn(async () => undefined), onChanged: vi.fn(() => () => undefined) },
    // The focus folders (YAZ-4460): none unless a test seeds them.
    focusFolders: { get: vi.fn(async (_root: string, _scope?: unknown): Promise<FocusFolder[]> => []), set: vi.fn(async (_root: string, _scope: unknown, _folders: readonly FocusFolder[]) => undefined), onChanged: vi.fn((_listener: (change: { root: string; scope: ListScope }) => void) => () => undefined) },
    favoriteFolders: { get: vi.fn(async (_root: string, _scope?: unknown): Promise<FocusFolder[]> => []), set: vi.fn(async (_root: string, _scope: unknown, _folders: readonly FocusFolder[]) => undefined), onChanged: vi.fn((_listener: (change: { root: string; scope: ListScope }) => void) => () => undefined) },
    // No update (YAZ-2976): App reads the state once and follows its pushes; nothing to show here.
    update: {
      state: vi.fn(async (): Promise<UpdateState> => ({ kind: 'idle' })),
      onState: vi.fn(() => () => undefined),
      pages: vi.fn(async () => ({ current: '1.0.13', checks: true, releases: [] })),
      check: vi.fn(async (): Promise<UpdateState> => ({ kind: 'idle' })),
      restart: vi.fn(async () => undefined),
    },
  }
  Object.defineProperty(window, 'yaseenDocs', { value: bridge, configurable: true, writable: true })
  return {
    bridge,
    emitAutomation: (request: RendererCommand) => automationRequests.forEach((listener) => listener(request)),
    emitStateChanged: (next: AppState) => stateChanged.forEach((listener) => listener(next)),
    emitOpenRoot: (path: string) => menuOpenRoot.forEach((l) => l(path)),
    emitOpenFolder: () => menuOpenFolder.forEach((l) => l()),
    emitSearch: () => menuSearch.forEach((l) => l()),
    emitExplore: () => menuExplore.forEach((l) => l()),
    emitSwitchVault: () => menuSwitchVault.forEach((l) => l()),
    emitSettings: () => menuSettings.forEach((l) => l()),
    emitToggleSidebar: () => menuToggleSidebar.forEach((l) => l()),
    emitCloseTab: () => menuCloseTab.forEach((l) => l()),
    emitNextTab: () => menuNextTab.forEach((l) => l()),
    emitPrevTab: () => menuPrevTab.forEach((l) => l()),
    emitTabOverview: () => menuTabOverview.forEach((l) => l()),
    emitBackNewTab: () => menuBackNewTab.forEach((l) => l()),
    emitForwardNewTab: () => menuForwardNewTab.forEach((l) => l()),
    emitNewTab: () => menuNewTab.forEach((l) => l()),
    emitGlow: (on: boolean) => windowGlow.forEach((l) => l(on)),
    /** main's views ask before a memory reload: what the page answers. */
    askViews: () => [...windowViews][0]?.() ?? [],
    /** main's tabs ask for Settings › Memory: what the page answers. */
    askTabs: () => [...windowTabs][0]?.() ?? null,
    emitNewWindow: () => menuNewWindow.forEach((l) => l()),
    emitNewItem: () => menuNewItem.forEach((l) => l()),
    emitGoTo: () => menuGoTo.forEach((l) => l()),
    emitDailyPage: () => menuDailyPage.forEach((l) => l()),
    emitWhatsNew: () => menuWhatsNew.forEach((l) => l()),
    emitZoom: (step: ZoomStep) => menuZoom.forEach((l) => l(step)),
    emitExportDrawing: () => menuExportDrawing.forEach((l) => l()),
    emitShareLink: () => menuShareLink.forEach((l) => l()),
    emitLinkOpenFile: (payload: string | { path: string; cardId?: string; drawingIndex?: number; line?: number }) => linkOpenFile.forEach((l) => l(payload)),
    emitRecovery: (req: import('@shared/links').DocsLinkRecoveryRequest) => linkRecovery.forEach((l) => l(req)),
    emitLinkNotice: (message: string) => linkNotice.forEach((l) => l(message)),
    emitTakeTab: (tab: MovedTab) => linkTakeTab.forEach((l) => l(tab)),
    emitFocusTab: (ref: TabRef) => linkFocusTab.forEach((l) => l(ref)),
    emitCloseTabsHere: (refs: TabRef[]) => linkCloseTabs.forEach((l) => l(refs)),
    emitSendTab: (req: { to: string; ref: TabRef; at?: number; background?: true }) => linkSendTab.forEach((l) => l(req)),
    emitSetRoots: (roots: string[]) => linkSetRoots.forEach((l) => l(roots)),
    emitPopOutTab: (ref: TabRef) => linkPopOutTab.forEach((l) => l(ref)),
    emitAddVaultAndTake: (req: { vault: string; from: string; ref: TabRef }) => linkAddVaultAndTake.forEach((l) => l(req)),
    emitHighlightTab: (ref: TabRef | null) => linkHighlightTab.forEach((l) => l(ref)),
    emitTabAction: (req: { ref: TabRef; action: TabAction }) => linkTabAction.forEach((l) => l(req)),
    emitFromFiles: (action: FilesAction) => linkFromFiles.forEach((l) => l(action)),
    emitTakeInbox: (carry: InboxCarry) => linkTakeInbox.forEach((l) => l(carry)),
    emitOpenTarget: (req: { root: string; target: 'inbox' | 'today' }) => linkOpenTarget.forEach((l) => l(req)),
    emitSidebarStart: (req: { root?: string; sidebarStart: VaultAppSidebarStart }) => linkSidebarStart.forEach((l) => l(req)),
    emitFileRenamed: (oldPath: string, newPath: string, kind?: 'file' | 'dir') => fileRenamed.forEach((l) => l({ oldPath, newPath, kind })),
    emitDragLanded: (paths: string[]) => dragLanded.forEach((l) => l({ paths })),
    emitFileDeleted: (path: string, kind: 'file' | 'dir' = 'file') => fileDeleted.forEach((l) => l({ path, kind })),
  }
}

let root: Root | null = null
let container: HTMLElement | null = null
/** The tab board with "Show all windows" OFF (it is on by default, YAZ-3343 D19): this window's folder groups. */
const FOLDER_BOARD = { allWindows: false, snap: true, cards: [], frames: [] }

// The tab board is a lazy chunk (YAZ-3343 D4), loaded on idle in the app: here it is loaded once up front, so a board renders as it opens.
beforeAll(async () => {
  await preloadTabBoard()
})

/**
 * Unmounts the App of the test and removes its box. A second `mount` in one test calls it first: an App left
 * mounted shares `window`, the storage and `captured.sidebar` with every later test, and on a slow CI runner
 * its late renders took the sidebar slot from them (YAZ-3430).
 */
function unmountApp() {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
}

async function mount(
  state: AppState,
  identity: IdentityFixture,
  files: Record<string, { content: string; mtime: number }> = {},
  /** Runs BEFORE the first render, for stubs the mount itself consumes (the index). */
  tweak?: (b: ReturnType<typeof installBridge>) => void,
) {
  unmountApp()
  const b = installBridge(state, identity, files)
  tweak?.(b)
  await storage.init()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root?.render(<StrictMode><App /></StrictMode>))
  // Settle in-flight bridge fetches (WikilinkIndexBridge's index read) inside act.
  await act(async () => {})
  return { ...b, el: container }
}

const recent = (path: string, lastOpened = 1) => ({ path, lastOpened })
/**
 * The identity write of a window with no copies and no display names (YAZ-3057): each path once, the strip
 * with the same paths and the active one marked, and the right panel.
 */
const wrote = (tabs: string[], file: string | null, rightPanel = defaultRightPanelIdentity()) =>
  ({ tabs, tabStrip: tabs.map((path) => (path === file ? { path, active: true } : { path })), file, rightPanel })
const withFolder = (state: AppState, folderRoot: string, lastFile: string | null): AppState => ({
  ...state,
  folders: { ...state.folders, [folderRoot]: { ...defaultFolderState(), lastFile } },
})

/** Settings shows one section to a page (YAZ-2709): the page of the section named, by its nav item, as a user reaches it. */
const settingsPage = (el: HTMLElement, title: string) => act(() => [...el.querySelectorAll<HTMLButtonElement>('.settings-nav__item')].find((b) => b.textContent === title)!.click())

afterEach(() => {
  const apps = document.body.querySelectorAll('.app').length
  unmountApp()
  captured.sidebar = null
  captured.startPage = null
  captured.editorOpeners = []
  captured.linkOpeners = []
  captured.viewOnlyLinks = []
  captured.editors = []
  captured.realEditor = false
  captured.crepes = []
  captured.jumpedLines = []
  history.replaceState(null, '', '/')
  delete document.documentElement.dataset.theme
  document.getElementById(CREPE_THEME_STYLE_ID)?.remove()
  delete (window as unknown as Record<string, unknown>).yaseenDocs
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
  vi.restoreAllMocks()
  // One App at a time (YAZ-3430): a test that left another mounted fails here, not a later test at random.
  expect(apps).toBeLessThanOrEqual(1)
})

/**
 * How long a wait for a render holds on a slow CI runner. Inside the 30 s test limit. The stalls past 5 s that
 * set it (main's CI at b06bd5f4, PR #181) were the Apps a sessions test left mounted (YAZ-3430), not slowness.
 */
const SLOW_RUNNER_MS = 15_000

describe('App per-window sidebar visibility (YAZ-1280)', () => {
  it('boots from window identity and View › Toggle Sidebar reuses the one local toggle path', async () => {
    const { bridge, el, emitToggleSidebar } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true })
    expect(visibleSidebar(el)).toBeNull()
    act(() => emitToggleSidebar())
    expect(visibleSidebar(el)).not.toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
  })

  it('⌘B on app chrome toggles nothing: Toggle sidebar is the menu\'s ⌘⇧B since YAZ-3564 D10, and the menu sends it (above)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: false })
    const event = new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true, cancelable: true })
    act(() => void el.querySelector('.app')?.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(false)
    expect(el.querySelector('[data-sidebar]')).not.toBeNull()
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ sidebarCollapsed: true })
  })
})

describe('App close/quit handshake (YAZ-2174)', () => {
  it('hands the window flush to the bridge, so the writers below App join the handshake', async () => {
    const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: false })
    expect(bridge.window.onFlush).toHaveBeenCalledWith(flushWindow)
  })
})

/**
 * ⌘⇧C copies paths (YAZ-1334 → YAZ-1338, 🔒 D4): the sidebar's multi-selection when one is
 * standing, else the active file — so the chord works with the sidebar collapsed too. App owns
 * the listener and reads the selection through the `selectionRef` window the (here mocked)
 * Sidebar maintains; with no rows in the DOM the copy falls back to the set's own order.
 */
describe('App ⌘⇧C copy path (YAZ-1338)', () => {
  function installClipboard() {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    return writeText
  }
  const chord = () => new KeyboardEvent('keydown', { key: 'c', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })

  it('with no selection it copies the ACTIVE file’s path, consumes the key, and SAYS SO (YAZ-1341)', async () => {
    const writeText = installClipboard()
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })
    const event = chord()
    act(() => void el.querySelector('.app')?.dispatchEvent(event))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/v/a.md')
    expect(event.defaultPrevented).toBe(true)
    await act(async () => {})
    expect(el.querySelector('.link-notice')?.textContent).toBe('Copied path')
  })

  it('with a selection standing it copies THOSE paths newline-joined, not the active file', async () => {
    const writeText = installClipboard()
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })
    const ref = captured.sidebar?.selectionRef
    expect(ref).toBeDefined()
    act(() => {
      if (ref) ref.current = new Set(['/v/pages/b.md', '/v/c.md'])
    })
    act(() => void el.querySelector('.app')?.dispatchEvent(chord()))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/v/pages/b.md\n/v/c.md')
    await act(async () => {})
    expect(el.querySelector('.link-notice')?.textContent).toBe('Copied 2 paths')
  })

  it('YAZ-2663 D9: with the keyboard focus on a row of the new tab page it copies the path of THAT row — no page is on show there — and a selection of the sidebar does not win over it', async () => {
    const writeText = installClipboard()
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const row = document.createElement('button')
    row.className = 'start__row'
    row.dataset.path = '/v/Projects/Plan.md'
    el.querySelector('[data-start-page]')?.append(row)
    row.focus()
    const event = chord()
    act(() => void row.dispatchEvent(event))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/v/Projects/Plan.md')
    expect(event.defaultPrevented).toBe(true)
    await act(async () => {})
    expect(el.querySelector('.link-notice')?.textContent).toBe('Copied path')
    // The row that the keyboard is on is what the user looks at: it is copied, not the rows selected in the sidebar.
    const ref = captured.sidebar?.selectionRef
    act(() => {
      if (ref) ref.current = new Set(['/v/pages/b.md', '/v/c.md'])
    })
    act(() => void row.dispatchEvent(chord()))
    expect(writeText).toHaveBeenLastCalledWith('/v/Projects/Plan.md')
    // The focus is off the page: the selection of the sidebar is copied, as before.
    row.blur()
    act(() => void el.querySelector('.app')?.dispatchEvent(chord()))
    expect(writeText).toHaveBeenLastCalledWith('/v/pages/b.md\n/v/c.md')
  })

  it('with nothing selected and nothing open it does nothing and leaves the key alone', async () => {
    const writeText = installClipboard()
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const event = chord()
    act(() => void el.querySelector('.app')?.dispatchEvent(event))
    expect(writeText).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})

/**
 * ⌘C / ⌘X / ⌘V for the sidebar's FILE clipboard (D6 amended, YAZ-1674): ⌘⇧C's sibling. The keys
 * are App's window listener — a panel listener needs focus inside the panel, and after a click
 * on the open file it sits in the editor (YAZ-961), on blank space nowhere focusable — with the
 * SAME ownership boundary: a field, a contenteditable (the editor) or a modal keeps the key and
 * text copy/paste is untouched. The Sidebar's handle holds the rules and answers whether it
 * acted; App swallows the key exactly then.
 */
describe('App ⌘C / ⌘X / ⌘V file clipboard (YAZ-1674, D6 amended)', () => {
  const chord = (key: string, over: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true, cancelable: true, ...over })
  const handle = () => ({ cutOrCopy: vi.fn((_op: 'copy' | 'cut') => true), paste: vi.fn(() => true), delete: vi.fn(() => true) })
  const arm = (h: ReturnType<typeof handle>) => {
    const ref = captured.sidebar?.clipboardRef
    expect(ref).toBeDefined()
    if (ref) ref.current = h
  }
  const open = () => mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })

  it('acts from the body, from a tree row and from blank space alike: copy / cut / paste reach the handle and the key is swallowed', async () => {
    const { el } = await open()
    const h = handle()
    arm(h)
    const row = document.createElement('button')
    row.className = 'tree__row'
    el.querySelector('[data-sidebar]')?.appendChild(row)
    const fromBody = chord('c')
    act(() => void el.querySelector('.app')?.dispatchEvent(fromBody))
    const fromRow = chord('x')
    act(() => void row.dispatchEvent(fromRow))
    const fromBlank = chord('v')
    act(() => void document.body.dispatchEvent(fromBlank))
    expect(h.cutOrCopy.mock.calls).toEqual([['copy'], ['cut']])
    expect(h.paste).toHaveBeenCalledTimes(1)
    expect([fromBody, fromRow, fromBlank].map((e) => e.defaultPrevented)).toEqual([true, true, true])
  })

  it('does NOTHING from a contenteditable (the editor) or an input — text copy/paste keeps working, the key is left alone', async () => {
    const { el } = await open()
    const h = handle()
    arm(h)
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const input = document.createElement('input')
    el.querySelector('.app')?.append(editable, input)
    const events = [chord('c'), chord('v'), chord('x'), chord('v')]
    act(() => {
      editable.dispatchEvent(events[0]!)
      editable.dispatchEvent(events[1]!)
      input.dispatchEvent(events[2]!)
      input.dispatchEvent(events[3]!)
    })
    expect(h.cutOrCopy).not.toHaveBeenCalled()
    expect(h.paste).not.toHaveBeenCalled()
    expect(events.every((e) => !e.defaultPrevented)).toBe(true)
  })

  it('Shift or ⌥ held is not ours (⌘⇧C is Copy path), and a handle that declines leaves the key alone', async () => {
    const { el } = await open()
    const h = { cutOrCopy: vi.fn(() => false), paste: vi.fn(() => false), delete: vi.fn(() => false) }
    arm(h)
    const shifted = chord('c', { shiftKey: true })
    const alted = chord('v', { altKey: true })
    const declined = chord('v')
    act(() => {
      el.querySelector('.app')?.dispatchEvent(shifted)
      el.querySelector('.app')?.dispatchEvent(alted)
      el.querySelector('.app')?.dispatchEvent(declined)
    })
    expect(h.cutOrCopy).not.toHaveBeenCalled()
    expect(h.paste).toHaveBeenCalledTimes(1) // asked…
    expect(declined.defaultPrevented).toBe(false) // …and not swallowed, because it said no
    expect(alted.defaultPrevented).toBe(false)
  })

  it('with the sidebar collapsed (no handle) the keys are not ours at all', async () => {
    const { el } = await open()
    const ref = captured.sidebar?.clipboardRef
    if (ref) ref.current = null
    const ev = chord('v')
    act(() => void el.querySelector('.app')?.dispatchEvent(ev))
    expect(ev.defaultPrevented).toBe(false)
  })

  /** ⌘⌫ (YAZ-3272 D20): the same window listener and boundary; the Sidebar's handle holds the rules (a selection, no menu, no vault row). */
  it('⌘⌫ asks the handle to delete and is swallowed when it acted (S66); plain ⌫ asks nothing (S68); a page, a field and a declining handle keep the key (S69, S72)', async () => {
    const { el } = await open()
    const h = handle()
    arm(h)
    const plain = chord('Backspace', { metaKey: false })
    act(() => void document.body.dispatchEvent(plain))
    expect(h.delete).not.toHaveBeenCalled()
    expect(plain.defaultPrevented).toBe(false)

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const input = document.createElement('input')
    el.querySelector('.app')?.append(editable, input)
    const inEditor = chord('Backspace')
    const inField = chord('Backspace')
    act(() => {
      editable.dispatchEvent(inEditor)
      input.dispatchEvent(inField)
    })
    expect(h.delete).not.toHaveBeenCalled()
    expect([inEditor, inField].map((e) => e.defaultPrevented)).toEqual([false, false])

    const key = chord('Backspace')
    act(() => void document.body.dispatchEvent(key))
    expect(h.delete).toHaveBeenCalledTimes(1)
    expect(key.defaultPrevented).toBe(true)
    expect(h.cutOrCopy).not.toHaveBeenCalled()

    h.delete.mockReturnValue(false)
    const declined = chord('Backspace')
    act(() => void document.body.dispatchEvent(declined))
    expect(h.delete).toHaveBeenCalledTimes(2)
    expect(declined.defaultPrevented).toBe(false)
  })
})

/**
 * The notice's glyph (D10 amended, YAZ-1674): `onNotice(text, icon?)` — the kind rides on the
 * toast as `data-icon` and draws an aria-hidden SVG before the text, so `textContent` and the
 * `role="status"` announcement stay the bare text. No kind → `'info'`, which is what every caller
 * that never changed gets.
 */
describe('App Settings › Notifications (YAZ-3303)', () => {
  const open = (settings: Partial<AppState['settings']>) => {
    const state = defaultAppState()
    state.settings = { ...state.settings, ...settings }
    return mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })
  }
  const toast = (el: HTMLElement) => el.querySelector('.link-notice')
  const gesture = { moves: [{ oldPath: '/v/a.md', newPath: '/v/sub/a.md', kind: 'file' as const }] }

  it('D2: a typed toast whose switch is Off never shows, and the toast on screen stays; an untyped toast and an error show (S14, S15, S20, S22)', async () => {
    const { el } = await open({ noticeClipboard: false, noticeLists: false })
    act(() => captured.sidebar?.onNotice('Saved workspace "W"'))
    act(() => captured.sidebar?.onNotice('Copied path', 'info', 'clipboard'))
    act(() => captured.sidebar?.onNotice('Added to favorites', 'favorite', 'lists'))
    expect(toast(el)?.textContent).toBe('Saved workspace "W"')
    act(() => captured.sidebar?.onNotice("Couldn't paste: Plan — already exists", 'error'))
    expect(toast(el)?.textContent).toBe("Couldn't paste: Plan — already exists")
  })

  it('D2: with "Move, rename or delete" Off, a move says nothing, and a move that skipped an item still shows with Undo (S17, S18)', async () => {
    const { el } = await open({ noticeUndo: false })
    act(() => captured.sidebar?.onMoved(gesture, 'Moved 1 file (a.md)', false))
    expect(toast(el)).toBeNull()
    act(() => captured.sidebar?.onMoved(gesture, 'Moved 1 file (a.md), skipped 1: b.md — already exists', true))
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Moved 1 file (a.md), skipped 1: b.md — already exists')
    expect(el.querySelector('.link-notice__action')?.textContent).toBe('Undo')
  })

  it('YAZ-5917: a Manual reorder says what moved with Undo; ⌘Z puts the order back once, and ⌘⇧Z writes it again', async () => {
    const { el } = await open({})
    const undo = vi.fn()
    const redo = vi.fn()
    act(() => captured.sidebar?.onReordered?.({ name: 'Plan', undo, redo }))
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Moved “Plan”')
    expect(el.querySelector('.link-notice__action')?.textContent).toBe('Undo')
    const key = (shiftKey: boolean) => act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey, bubbles: true, cancelable: true })))
    await key(false)
    expect(undo).toHaveBeenCalledOnce()
    expect(redo).not.toHaveBeenCalled()
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Moved “Plan” back')
    expect(el.querySelector('.link-notice__action')?.textContent).toBe('Redo')
    await key(true)
    expect(redo).toHaveBeenCalledOnce()
    // The toast's own Undo runs the same step.
    await act(async () => el.querySelector<HTMLButtonElement>('.link-notice__action')?.click())
    expect(undo).toHaveBeenCalledTimes(2)
  })

  it('D2: with "Move, rename or delete" Off, a rename that fails still says why (S19)', async () => {
    const { bridge, el } = await open({ noticeUndo: false, confirmRename: false })
    bridge.file.rename.mockRejectedValueOnce({ code: 'ALREADY_EXISTS', message: 'path already exists', path: '/v/b.md' })
    await act(async () => await captured.sidebar?.onRenameFile('/v/a.md', '/v/b.md', 'file'))
    expect(toast(el)?.textContent).toMatch(/^Can't rename: .*already exists$/)
  })

  it('D5: Show for 15 s keeps a plain toast 15 s (S5)', async () => {
    const { el } = await open({ noticeLength: '15s' })
    vi.useFakeTimers()
    try {
      act(() => captured.sidebar?.onNotice('Copied path', 'info', 'clipboard'))
      act(() => vi.advanceTimersByTime(14_000))
      expect(toast(el)?.textContent).toBe('Copied path')
      act(() => vi.advanceTimersByTime(1_000))
      expect(toast(el)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('D5, D8: "Until closed" keeps a toast, with no count, until ✕ (S8, S13)', async () => {
    const closed = await open({ noticeLength: 'closed' })
    vi.useFakeTimers()
    try {
      act(() => captured.sidebar?.onNotice('Copied path', 'info', 'clipboard'))
      act(() => vi.advanceTimersByTime(60_000))
      expect(closed.el.querySelector('.link-notice__clock')).toBeNull()
      act(() => closed.el.querySelector<HTMLButtonElement>('.link-notice__close')?.click())
      expect(toast(closed.el)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('App notice icon (D10 amended, YAZ-1674)', () => {
  const open = () => mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })

  it.each(['copy', 'cut', 'paste', 'error', 'info'] as const)('renders data-icon="%s" and an aria-hidden svg before the bare text', async (icon) => {
    const { el } = await open()
    act(() => captured.sidebar?.onNotice(`hello ${icon}`, icon))
    const toast = el.querySelector<HTMLElement>('.link-notice')
    expect(toast?.dataset.icon).toBe(icon)
    expect(toast?.getAttribute('role')).toBe('status')
    expect(toast?.textContent).toBe(`hello ${icon}`)
    const svg = toast?.querySelector('svg.link-notice__icon')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(toast?.firstElementChild).toBe(svg)
  })

  it('defaults to info when the caller names no kind', async () => {
    const { el } = await open()
    act(() => captured.sidebar?.onNotice('plain'))
    expect(el.querySelector<HTMLElement>('.link-notice')?.dataset.icon).toBe('info')
    expect(el.querySelector('.link-notice')?.textContent).toBe('plain')
  })
})

describe('App on a null root (C2, GRO-2164)', () => {
  it('boots to the Welcome screen with the recents and never auto-opens the folder dialog', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), recents: [recent('/vaults/pages')] }, { id: 'w1', root: null, file: null, tabs: [] })
    expect(el.querySelector('.welcome__title')?.textContent?.trim()).toBe('Yaseen Docs')
    expect([...el.querySelectorAll('.welcome__recent-path')].map((s) => s.textContent)).toEqual(['/vaults/pages'])
    expect(bridge.pickFolder).not.toHaveBeenCalled()
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect(el.querySelector('[data-sidebar]')).toBeNull()
    expect(el.querySelector('.tabbar')).toBeNull() // the tab strip never shows on Welcome (rule 2)
  })

  it('clicking a live recent opens that folder in place, blank — its remembered last file stays unread (YAZ-3487 D7)', async () => {
    const state = withFolder({ ...defaultAppState(), recents: [recent('/vaults/pages')] }, '/vaults/pages', '/vaults/pages/a.md')
    const { bridge, el } = await mount(state, { id: 'w1', root: null, file: null, tabs: [] })
    await act(async () => el.querySelector<HTMLButtonElement>('.welcome__recent')?.click())
    expect(el.querySelector('.welcome')).toBeNull()
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/vaults/pages')
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect(el.querySelector('[data-start-page]')?.getAttribute('data-roots')).toBe('/vaults/pages')
    expect(location.hash).toBe('')
    expect(bridge.state.pushRecent).toHaveBeenCalledWith('/vaults/pages')
  })

  it('clicking a dead recent marks the row, drops the MRU entry and does not switch the window', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), recents: [recent('/vaults/gone')] }, { id: 'w1', root: null, file: null, tabs: [] })
    bridge.tree.mockRejectedValue({ code: 'NOT_FOUND', message: 'path does not exist' })
    await act(async () => el.querySelector<HTMLButtonElement>('.welcome__recent')?.click())
    expect(bridge.state.removeRecent).toHaveBeenCalledWith('/vaults/gone')
    expect(bridge.state.pushRecent).not.toHaveBeenCalled()
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
    expect(el.querySelector('.welcome__recent-when')?.textContent).toBe('Folder not found')
    expect(el.querySelector('[data-sidebar]')).toBeNull()
  })
})

describe('App: a workspace on the Welcome screen (YAZ-3886)', () => {
  const work = { id: 'set-1', name: 'Work', roots: ['/v', '/w'], lastUsed: Date.now() }

  it('a click asks main\'s openSet door; main\'s push then puts EVERY vault of the workspace in this window, not only the first', async () => {
    const { bridge, el, emitSetRoots } = await mount({ ...defaultAppState(), vaultSets: [work] }, { id: 'w1', root: null, file: null, tabs: [] })
    expect(el.querySelector('.welcome__label')?.textContent).toBe('Workspaces')
    await act(async () => el.querySelector<HTMLButtonElement>('.welcome__recent')?.click())
    expect(bridge.window.openSet).toHaveBeenCalledExactlyOnceWith('set-1')
    await act(async () => emitSetRoots(['/v', '/w']))
    expect(el.querySelector('.welcome')).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith({ roots: ['/v', '/w'] })
    expect(bridge.state.pushRecent).toHaveBeenCalledWith('/w')
  })

  it('when main raises the window that shows the workspace, no push comes: the Welcome screen stays, its row live', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), vaultSets: [work] }, { id: 'w1', root: null, file: null, tabs: [] })
    await act(async () => el.querySelector<HTMLButtonElement>('.welcome__recent')?.click())
    expect(bridge.window.openSet).toHaveBeenCalledExactlyOnceWith('set-1')
    expect(el.querySelector('.welcome')).not.toBeNull()
    expect(el.querySelector<HTMLButtonElement>('.welcome__recent')?.disabled).toBe(false)
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
  })

  it('a folder of the workspace that is gone is named in a notice; with none left the row greys', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), vaultSets: [work] }, { id: 'w1', root: null, file: null, tabs: [] })
    bridge.window.openSet.mockResolvedValueOnce({ opened: true, missing: ['/w'] })
    await act(async () => el.querySelector<HTMLButtonElement>('.welcome__recent')?.click())
    expect(el.querySelector('.link-notice')?.textContent).toBe('Not found: w')
    bridge.window.openSet.mockResolvedValueOnce({ opened: false, missing: ['/v', '/w'] })
    await act(async () => el.querySelector<HTMLButtonElement>('.welcome__recent')?.click())
    expect(el.querySelector<HTMLButtonElement>('.welcome__recent')?.disabled).toBe(true)
    expect(el.querySelector('.welcome__recent-when')?.textContent).toBe('Folders not found')
  })
})

describe('App openRoot from Welcome (C3, GRO-2165; YAZ-1914 D1)', () => {
  it('File › Open Recent switches the Welcome window in place: sidebar keyed, blank — the folder\'s lastFile stays unread (YAZ-3487 D7)', async () => {
    const state = withFolder(defaultAppState(), '/w', '/w/b.md')
    const { bridge, el, emitOpenRoot } = await mount(state, { id: 'w1', root: null, file: null, tabs: [] })
    await act(async () => emitOpenRoot('/w'))
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/w')
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect([...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)).toEqual([])
    expect(location.hash).toBe('')
    expect(bridge.state.pushRecent).toHaveBeenCalledWith('/w')
    expect(bridge.window.openRecent).not.toHaveBeenCalled()
    // The window entry records the switch (D6, tabs rule 13): ONE write clears root's file+tabs, and no tab follows.
    expect(bridge.window.setIdentity.mock.calls).toEqual([[{ root: '/w', file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarLens: 'files' }]])
    expect(captured.sidebar?.lens).toBe('files') // the Welcome window's stored lens was Favorites; the vault lands on Files (YAZ-1846 D2)
  })

  it('YAZ-3487 D15: with "Open on: Its last page" File › Open Recent opens the folder on its lastFile, as before D7', async () => {
    const state = withFolder(defaultAppState(), '/w', '/w/b.md')
    state.settings = { ...state.settings, vaultOpensOn: 'last' }
    const { el, emitOpenRoot } = await mount(state, { id: 'w1', root: null, file: null, tabs: [] })
    await act(async () => emitOpenRoot('/w'))
    expect(el.querySelector('[data-editor]')?.getAttribute('data-path')).toBe('/w/b.md')
  })

  it('switching to a folder with no remembered last file leaves no file open', async () => {
    const { bridge, el, emitOpenRoot } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    await act(async () => emitOpenRoot('/w'))
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect(el.querySelector('[data-start-page]')?.getAttribute('data-roots')).toBe('/w')
    expect(location.hash).toBe('')
    expect(bridge.window.setIdentity.mock.calls).toEqual([[{ root: '/w', file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarLens: 'files' }]])
  })

  it('a dead recent chosen from the menu drops the MRU entry and leaves the window on Welcome', async () => {
    const { bridge, el, emitOpenRoot } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    bridge.tree.mockRejectedValue({ code: 'NOT_FOUND', message: 'path does not exist' })
    await act(async () => emitOpenRoot('/gone'))
    expect(bridge.state.removeRecent).toHaveBeenCalledWith('/gone')
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
    expect(el.querySelector('.welcome')).not.toBeNull()
  })

  it('a folder picked on Welcome (Open Folder…) switches the window in place (S5)', async () => {
    const { bridge, el, emitOpenFolder } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    bridge.pickFolder.mockResolvedValueOnce({ path: '/w' } as never)
    await act(async () => emitOpenFolder())
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/w')
    expect(bridge.window.openRecent).not.toHaveBeenCalled()
  })
})

describe('App vault-open rule in a vault window (YAZ-1914 D1 — never overwrite the open vault)', () => {
  const VAULT = { id: 'w1', root: '/v', file: '/v/old.md', tabs: ['/v/old.md', '/v/z.md'] }

  const expectUntouched = (bridge: ReturnType<typeof installBridge>['bridge'], el: HTMLElement): void => {
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/v')
    expect([...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)).toEqual(['old', 'z'])
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ root: expect.anything() }))
    expect(bridge.state.pushRecent).not.toHaveBeenCalled() // main's door bumps the MRU, not this window
  }

  it('File › Open Recent hands the path to main\'s open-recent door and leaves this window alone (S7)', async () => {
    const { bridge, el, emitOpenRoot } = await mount(defaultAppState(), VAULT)
    await act(async () => emitOpenRoot('/w'))
    expect(bridge.window.openRecent).toHaveBeenCalledExactlyOnceWith('/w')
    expectUntouched(bridge, el)
  })

  it('a folder picked with Open Folder… goes through the same door (S1/S2)', async () => {
    const { bridge, el, emitOpenFolder } = await mount(defaultAppState(), VAULT)
    bridge.pickFolder.mockResolvedValueOnce({ path: '/w' } as never)
    await act(async () => emitOpenFolder())
    expect(bridge.window.openRecent).toHaveBeenCalledExactlyOnceWith('/w')
    expectUntouched(bridge, el)
  })

  it('a cancelled dialog does nothing (S11)', async () => {
    const { bridge, el, emitOpenFolder } = await mount(defaultAppState(), VAULT)
    await act(async () => emitOpenFolder())
    expect(bridge.pickFolder).toHaveBeenCalledOnce()
    expect(bridge.window.openRecent).not.toHaveBeenCalled()
    expectUntouched(bridge, el)
  })

  it('a dead folder (the door answers false) or a failed door leaves the window as it is (S10)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { bridge, el, emitOpenRoot } = await mount(defaultAppState(), VAULT)
    bridge.window.openRecent.mockResolvedValueOnce(false)
    await act(async () => emitOpenRoot('/gone'))
    bridge.window.openRecent.mockRejectedValueOnce(new Error('ipc down'))
    await act(async () => emitOpenRoot('/w'))
    expect(error).toHaveBeenCalledWith('[open-vault] openRecent failed:', expect.any(Error))
    expectUntouched(bridge, el)
    error.mockRestore()
  })
})

describe('App boot on a window entry with a file (D2, GRO-2168)', () => {
  it('the entry file wins over the folder lastFile: a ⌘-click window opens on the clicked file', async () => {
    const state = withFolder(defaultAppState(), '/v', '/v/last.md')
    const { el } = await mount(state, { id: 'w2', root: '/v', file: '/v/picked.md', tabs: ['/v/picked.md'] })
    expect(el.querySelector('[data-editor]')?.getAttribute('data-path')).toBe('/v/picked.md')
  })
})

describe('App window title (C3, GRO-2165; vault first, YAZ-2555 D6)', () => {
  it('is the app name on Welcome, then the folder once it opens (blank, YAZ-3487 D7), then "<folder> — <file>" once a file opens', async () => {
    const { emitOpenRoot, emitLinkOpenFile } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    expect(document.title).toBe('Yaseen Docs')
    await act(async () => emitOpenRoot('/vaults/w'))
    expect(document.title).toBe('w')
    await act(async () => emitLinkOpenFile('/vaults/w/Page.md'))
    expect(document.title).toBe('w — Page')
  })

  it('is the folder alone with no file open', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/vaults/empty', file: null, tabs: [] })
    expect(document.title).toBe('empty')
  })

  it('a FOLDER tab named like a file keeps its whole name, in the title and on the strip, once the Files tree says so (YAZ-2290)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/vaults/named', file: '/vaults/named/Pages.md', tabs: ['/vaults/named/Pages.md'] })
    bridge.tree.mockResolvedValueOnce({ root: '/vaults/named', tree: [{ type: 'dir', name: 'Pages.md', path: '/vaults/named/Pages.md', children: [] }], generatedAt: 2 })
    await act(async () => void (await fetchTree('/vaults/named')))
    expect(document.title).toBe('named — Pages.md')
    expect(el.querySelector('.tabbar [role="tab"]')?.textContent).toBe('Pages.md')
  })
})

describe('App deep links (E1, GRO-2171)', () => {
  it('link:open-file selects the file through the same path as a sidebar click: editor, hash, identity', async () => {
    const { bridge, el, emitLinkOpenFile } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    await act(async () => emitLinkOpenFile('/v/sub/linked.md'))
    expect(el.querySelector('[data-editor]')?.getAttribute('data-path')).toBe('/v/sub/linked.md')
    expect(location.hash).toBe('#/v/sub/linked.md')
    expect(bridge.state.setFolder).toHaveBeenCalledWith('/v', { lastFile: '/v/sub/linked.md' })
    expect(bridge.window.setIdentity).toHaveBeenCalledWith(wrote(['/v/sub/linked.md'], '/v/sub/linked.md'))
  })

  it('link:notice shows the transient banner, which dismisses itself after LINK_NOTICE_MS', async () => {
    const { el, emitLinkNotice } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    vi.useFakeTimers()
    try {
      act(() => emitLinkNotice("Can't open /v/a.txt: not a markdown file"))
      expect(el.querySelector('.link-notice')?.textContent).toBe("Can't open /v/a.txt: not a markdown file")
      act(() => vi.advanceTimersByTime(LINK_NOTICE_MS))
      expect(el.querySelector('.link-notice')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
  it('File › Share Link ⌘⇧L opens the Share dialog on the active board (YAZ-3037 menu, YAZ-3040 dialog)', async () => {
    const { bridge, el, emitShareLink } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/Plan.excalidraw', tabs: ['/v/Plan.excalidraw'] })
    await act(async () => emitShareLink())
    await vi.waitFor(() => expect(el.querySelector('[role="dialog"][aria-label="Share Plan"]')).not.toBeNull(), { timeout: SLOW_RUNNER_MS }) // a lazy chunk: slow on a loaded CI runner
    // The dialog asks for the link after it mounts, so a slow CI runner sees the dialog before the ask.
    await vi.waitFor(() => expect(bridge.share.get).toHaveBeenCalledWith({ root: '/v', path: '/v/Plan.excalidraw' }))
  })

  it('File › Share Link does nothing on a page: no dialog, no question to main, no notice (YAZ-3040)', async () => {
    const { bridge, el, emitShareLink } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    await act(async () => emitShareLink())
    expect(el.querySelector('[role="dialog"][aria-label^="Share "]')).toBeNull()
    expect(bridge.share.get).not.toHaveBeenCalled()
    expect(el.querySelector('.link-notice')).toBeNull()
  })
})

describe('App rename push (Links E1, GRO-2194)', () => {
  it('file:renamed remaps the active tab in place: strip label, editor, hash, title and ONE identity mirror', async () => {
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/B.md', tabs: ['/v/B.md', '/v/x.md'] })
    vi.mocked(bridge.window.setIdentity).mockClear()
    await act(async () => emitFileRenamed('/v/B.md', '/v/C.md'))
    expect([...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)).toEqual(['C', 'x'])
    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('C')
    expect(el.querySelector('[data-editor]')?.getAttribute('data-path')).toBe('/v/C.md')
    expect(location.hash).toBe('#/v/C.md')
    expect(document.title).toBe('v — C')
    expect(bridge.window.setIdentity).toHaveBeenCalledTimes(1)
    expect(bridge.window.setIdentity).toHaveBeenCalledWith(wrote(['/v/C.md', '/v/x.md'], '/v/C.md'))
  })

  it('a rename of a file this window does not show changes nothing (no identity write)', async () => {
    const { bridge, emitFileRenamed } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/x.md', tabs: ['/v/x.md'] })
    vi.mocked(bridge.window.setIdentity).mockClear()
    await act(async () => emitFileRenamed('/other/B.md', '/other/C.md'))
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
  })

  it('carries before one workspace repair and follows right-panel file/directory paths', async () => {
    const order: string[] = []
    const carry = vi.spyOn(continuity, 'carryEditorAcrossRename').mockImplementation(() => void order.push('carry'))
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/main.md',
      tabs: ['/v/main.md'],
      rightPanel: { open: true, width: 440, items: ['/v/Docs/a.md'], expanded: '/v/Docs/a.md' },
    })
    vi.mocked(bridge.window.setIdentity).mockImplementation(async () => void order.push('workspace'))
    await act(async () => emitFileRenamed('/v/Docs/a.md', '/v/Docs/b.md', 'file'))
    expect(order).toEqual(['carry', 'workspace'])
    expect(el.querySelector('.right-panel__header')?.textContent).toContain('b')

    await act(async () => emitFileRenamed('/v/Docs', '/v/Pages', 'dir'))
    expect(el.querySelector('.right-panel__header')?.getAttribute('title')).toBe('/v/Pages/b.md')
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/main.md'], '/v/main.md', { open: true, width: 440, items: ['/v/Pages/b.md'], expanded: '/v/Pages/b.md' }))
    carry.mockRestore()
  })

  it('a folder table\'s page window follows a rename of its page or of a folder above it, and closes on a delete (YAZ-4544)', async () => {
    const { emitFileRenamed, emitFileDeleted } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/x.md', tabs: ['/v/x.md'] })
    const key = pageWindowKey('t1', '/v/F', 'Table')
    keepPageWindow(key, pageWindowMemory('/v/F/a.md'))
    await act(async () => emitFileRenamed('/v/F/a.md', '/v/F/b.md', 'file'))
    expect(openPageWindow(key)?.path).toBe('/v/F/b.md')
    await act(async () => emitFileRenamed('/v/F', '/v/G', 'dir'))
    // A folder rename moves the window to the folder's new key, so the renamed page still shows it (YAZ-4635 P5).
    const moved = pageWindowKey('t1', '/v/G', 'Table')
    expect(openPageWindow(key)).toBeUndefined()
    expect(openPageWindow(moved)?.path).toBe('/v/G/b.md')
    await act(async () => emitFileDeleted('/v/G/b.md'))
    expect(openPageWindow(moved)).toBeUndefined()
    keepPageWindow(key, pageWindowMemory('/v/H/c.md'))
    await act(async () => emitFileDeleted('/v/H', 'dir'))
    expect(openPageWindow(key)).toBeUndefined()
    dropAllPageWindows()
  })
})

describe('"Hide all others" in Files (YAZ-5790)', () => {
  it('App keeps the folder for the window\'s session: a rename or a move of it, or of a folder above it, follows it; another folder\'s does not; a delete of it shows all again; nothing is written', async () => {
    const { bridge, emitFileRenamed, emitFileDeleted } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(captured.sidebar?.filesOnly).toBeNull()
    const writes = bridge.window.setIdentity.mock.calls.length
    await act(async () => captured.sidebar?.onFilesOnly?.('/v/Docs/Plans'))
    expect(captured.sidebar?.filesOnly).toBe('/v/Docs/Plans')
    await act(async () => emitFileRenamed('/v/Docs/Plans', '/v/Docs/Ideas', 'dir'))
    expect(captured.sidebar?.filesOnly).toBe('/v/Docs/Ideas')
    await act(async () => emitFileRenamed('/v/Docs', '/v/Archive/Docs', 'dir'))
    expect(captured.sidebar?.filesOnly).toBe('/v/Archive/Docs/Ideas')
    await act(async () => emitFileRenamed('/v/Other', '/v/Elsewhere', 'dir'))
    await act(async () => emitFileRenamed('/v/Archive/Docs/Ideas.md', '/v/Archive/Docs/Ideas2.md', 'file'))
    expect(captured.sidebar?.filesOnly).toBe('/v/Archive/Docs/Ideas')
    await act(async () => emitFileDeleted('/v/Archive/Docs/Ideas/old.md'))
    await act(async () => emitFileDeleted('/v/Other', 'dir'))
    expect(captured.sidebar?.filesOnly).toBe('/v/Archive/Docs/Ideas')
    await act(async () => emitFileDeleted('/v/Archive/Docs/Ideas', 'dir'))
    expect(captured.sidebar?.filesOnly).toBeNull()
    expect(bridge.window.setIdentity.mock.calls.length).toBe(writes)
  })

  it('YAZ-6064 Bug 1: switching vaults via onOpenVaultHere clears filesOnly immediately', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    await act(async () => captured.sidebar?.onFilesOnly?.('/v/Docs/Plans'))
    expect(captured.sidebar?.filesOnly).toBe('/v/Docs/Plans')
    await act(async () => void (await captured.sidebar?.onOpenVaultHere('/w')))
    expect(captured.sidebar?.filesOnly).toBeNull()
  })

  it('YAZ-6064 D2: per-tab sidebarCollapsed remembers open/closed per tab across switches without corrupting saved TabPlace', async () => {
    clearPlaces()
    try {
      const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarPlace: 'tab' } }
      const { el, emitToggleSidebar } = await mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], sidebarCollapsed: false })
      const tabButtons = () => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
      expect(visibleSidebar(el)).not.toBeNull()
      // Switch to Tab B and collapse the sidebar there.
      act(() => tabButtons()[1]!.click())
      act(() => emitToggleSidebar())
      expect(visibleSidebar(el)).toBeNull()
      // Switch back to Tab A: sidebar reopens.
      act(() => tabButtons()[0]!.click())
      expect(visibleSidebar(el)).not.toBeNull()
      // Save a TabPlace for Tab B's id and verify switching A -> B -> A preserves it and collapses/reopens the sidebar.
      const tabA = captured.sidebar?.activeTab ?? null
      expect(tabA).not.toBeNull()
      expect(readCollapsed(tabA)).toBe(false)
      act(() => tabButtons()[1]!.click())
      expect(visibleSidebar(el)).toBeNull()
      // Verify switching back to Tab A reopens the sidebar again.
      act(() => tabButtons()[0]!.click())
      expect(visibleSidebar(el)).not.toBeNull()
      // Seed a place on Tab A and verify readPlace stays intact across a round-trip to collapsed Tab B.
      const saved = { lens: 'focus' as const, expanded: ['/v/Docs'], shut: { focus: new Set<string>(), favorites: new Set<string>() }, scrollTop: 24, selected: [], filesOnly: null, focusOnly: null, closedVaults: [] }
      savePlace(tabA, saved)
      act(() => tabButtons()[1]!.click())
      expect(visibleSidebar(el)).toBeNull()
      act(() => tabButtons()[0]!.click())
      expect(visibleSidebar(el)).not.toBeNull()
      expect(readPlace(tabA)).toEqual(saved)
    } finally {
      clearPlaces()
    }
  })

  it('YAZ-6105: pressing Cmd+T from a collapsed-sidebar tab keeps that tab collapsed when returning to it', async () => {
    clearPlaces()
    try {
      const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarPlace: 'tab' } }
      const { el, emitToggleSidebar } = await mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'], sidebarCollapsed: false })
      const tabButtons = () => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
      const tabA = captured.sidebar?.activeTab ?? null
      expect(tabA).not.toBeNull()
      // Collapse sidebar on Tab A.
      act(() => emitToggleSidebar())
      expect(visibleSidebar(el)).toBeNull()
      expect(readCollapsed(tabA)).toBe(true)
      // Open New tab (Cmd+T / "+" button): opens sidebar on Search.
      act(() => el.querySelector<HTMLButtonElement>('.tabbar__new')?.click())
      expect(visibleSidebar(el)).not.toBeNull()
      // Switch back to Tab A: sidebar must collapse again and Tab A's collapsed state must still be true.
      act(() => tabButtons()[0]!.click())
      expect(visibleSidebar(el)).toBeNull()
      expect(readCollapsed(tabA)).toBe(true)
    } finally {
      clearPlaces()
    }
  })

  it('YAZ-6146: sidebar shell snaps width once and runs GPU FLIP transform animations across tab switches', async () => {
    clearPlaces()
    const animCalls: Array<{ el: HTMLElement; frames: Keyframe[]; anim: { cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null; oncancel: (() => void) | null } }> = []
    const origAnimate = HTMLElement.prototype.animate
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
      const anim = { cancel: vi.fn(), onfinish: null as (() => void) | null, oncancel: null as (() => void) | null }
      animCalls.push({ el: this, frames: Array.isArray(frames) ? frames : [], anim })
      return anim as unknown as Animation
    }
    try {
      const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarPlace: 'tab' } }
      const { el, emitToggleSidebar } = await mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], sidebarCollapsed: false })
      const shell = el.querySelector<HTMLElement>('.sidebar-shell')!
      const workspace = el.querySelector<HTMLElement>('.workspace')!
      const aside = el.querySelector<HTMLElement>('[data-sidebar]')!
      expect(shell).not.toBeNull()
      expect(shell.classList.contains('sidebar-shell--collapsed')).toBe(false)
      expect(shell.style.width).toBe('260px')
      expect(shell.getAttribute('aria-hidden')).toBeNull()
      expect(animCalls).toHaveLength(0) // initial mount does not animate

      // Switch to Tab B and collapse: same shell element stays mounted, snaps to 0px, and glides out on the GPU.
      const tabButtons = () => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
      act(() => tabButtons()[1]!.click())
      act(() => emitToggleSidebar())
      expect(el.querySelector('.sidebar-shell')).toBe(shell)
      expect(shell.classList.contains('sidebar-shell--collapsed')).toBe(true)
      expect(shell.style.width).toBe('0px')
      expect(shell.getAttribute('aria-hidden')).toBe('true')
      expect(shell.hasAttribute('inert')).toBe(true)
      expect(shell.style.overflow).toBe('visible')
      expect(animCalls.map((c) => c.el)).toEqual([workspace, aside])
      expect(animCalls[0]!.frames).toEqual([{ transform: 'translateX(260px)' }, { transform: 'translateX(0)' }])
      expect(animCalls[1]!.frames).toEqual([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(-100%)', opacity: 0.4 }])
      // Finishing the close animation restores shell overflow/opacity cleanly.
      animCalls[1]!.anim.onfinish?.()
      expect(shell.style.overflow).toBe('')
      expect(shell.style.opacity).toBe('')

      // Switch back to Tab A: shell snaps back to 260px and glides in on the GPU.
      animCalls.length = 0
      act(() => tabButtons()[0]!.click())
      expect(shell.classList.contains('sidebar-shell--collapsed')).toBe(false)
      expect(shell.style.width).toBe('260px')
      expect(shell.getAttribute('aria-hidden')).toBeNull()
      expect(animCalls.map((c) => c.el)).toEqual([aside, workspace])
      expect(animCalls[0]!.frames).toEqual([{ transform: 'translateX(-100%)', opacity: 0.4 }, { transform: 'translateX(0)', opacity: 1 }])
      expect(animCalls[1]!.frames).toEqual([{ transform: 'translateX(-260px)' }, { transform: 'translateX(0)' }])
    } finally {
      HTMLElement.prototype.animate = origAnimate
      clearPlaces()
    }
  })

  it('per-tab sidebar width saves and restores across tab switches when sidebarPerTabWidth is enabled, and stays shared when disabled', async () => {
    clearPlaces()
    const animCalls: Array<{ el: HTMLElement; frames: Keyframe[]; anim: { cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null; oncancel: (() => void) | null } }> = []
    const origAnimate = HTMLElement.prototype.animate
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
      const anim = { cancel: vi.fn(), onfinish: null as (() => void) | null, oncancel: null as (() => void) | null }
      animCalls.push({ el: this, frames: Array.isArray(frames) ? frames : [], anim })
      return anim as unknown as Animation
    }
    try {
      const resizeBy = (el: HTMLElement, dx: number) => {
        act(() => void el.querySelector('.sidebar-resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 0 })))
        act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: dx })))
        act(() => void window.dispatchEvent(new MouseEvent('mouseup', { clientX: dx })))
      }
      // Enabled (default when sidebarPlace === 'tab'): Tab A and Tab B keep distinct widths.
      const enabledState: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarPlace: 'tab', sidebarPerTabWidth: true } }
      const { el, emitStateChanged } = await mount(enabledState, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], sidebarCollapsed: false })
      const tabButtons = () => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
      const shell = () => el.querySelector<HTMLElement>('.sidebar-shell')!
      const workspace = el.querySelector<HTMLElement>('.workspace')!
      const tabA = captured.sidebar?.activeTab ?? null
      expect(shell().style.width).toBe('260px')
      // Resize Tab A to 340px (manual drag-resize must NOT trigger FLIP animation).
      resizeBy(el, 80)
      expect(shell().style.width).toBe('340px')
      expect(readWidth(tabA)).toBe(340)
      expect(animCalls).toHaveLength(0)
      act(() => tabButtons()[1]!.click())
      resizeBy(el, -120)
      expect(shell().style.width).toBe('220px')
      expect(animCalls).toHaveLength(0)
      // Switch back to Tab A (220px -> 340px): triggers GPU FLIP translateX(-120px) -> 0 on .workspace with temporary will-change.
      act(() => tabButtons()[0]!.click())
      expect(shell().style.width).toBe('340px')
      expect(animCalls).toHaveLength(1)
      expect(animCalls[0]!.el).toBe(workspace)
      expect(animCalls[0]!.frames).toEqual([{ transform: 'translateX(-120px)' }, { transform: 'translateX(0)' }])
      expect(workspace.style.willChange).toBe('transform')
      animCalls[0]!.anim.onfinish?.()
      expect(workspace.style.willChange).toBe('')
      // Unrelated state:changed broadcasts must NOT clobber Tab A's restored 340px width.
      act(() => emitStateChanged({ ...enabledState, settingsSavedAt: 1 }))
      expect(shell().style.width).toBe('340px')
      act(() => tabButtons()[1]!.click())
      expect(shell().style.width).toBe('220px')

      // Disabled (`sidebarPerTabWidth: false`): switching tabs keeps the current width and does not restore per-tab widths.
      clearPlaces()
      const disabledState: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarPlace: 'tab', sidebarPerTabWidth: false } }
      const second = await mount(disabledState, { id: 'w2', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], sidebarCollapsed: false })
      const tabs2 = () => [...second.el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
      const shell2 = () => second.el.querySelector<HTMLElement>('.sidebar-shell')!
      resizeBy(second.el, 60)
      expect(shell2().style.width).toBe('320px')
      act(() => tabs2()[1]!.click())
      resizeBy(second.el, -40)
      expect(shell2().style.width).toBe('280px')
      act(() => tabs2()[0]!.click())
      expect(shell2().style.width).toBe('280px')
    } finally {
      HTMLElement.prototype.animate = origAnimate
      clearPlaces()
    }
  })
})

describe('App appearance (Desktop K, GRO-2218)', () => {
  it('defaults to System, which reads as light here (jsdom has no matchMedia): data-theme + light Crepe vars on <html>/head', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.getElementById(CREPE_THEME_STYLE_ID)?.textContent).toBe(frameLight)
  })

  it('a stored Dark setting themes the very first render: data-theme="dark" and the dark Crepe frame vars', async () => {
    const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, theme: 'dark' } }
    await mount(state, { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.getElementById(CREPE_THEME_STYLE_ID)?.textContent).toBe(frameDark)
  })
})

describe('App content width (YAZ-1176)', () => {
  it('exposes the stored preset on the app container from the first render', async () => {
    const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, contentWidth: 'medium' } }
    const { el } = await mount(state, { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(el.querySelector('.app')?.getAttribute('data-content-width')).toBe('medium')
  })

  it('applies another window\'s content-width change live through the existing state broadcast', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(el.querySelector('.app')?.getAttribute('data-content-width')).toBe('narrow')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, contentWidth: 'full' } }))
    expect(el.querySelector('.app')?.getAttribute('data-content-width')).toBe('full')
  })
})

describe('App section indent settings (YAZ-2709)', () => {
  it('hands the step width and the grey-lines choice to the editor CSS on the app container, and another window\'s change lands live', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const app = el.querySelector<HTMLElement>('.app')!
    // sectionIndent.css reads the step as a plain number (`--section-step-setting`) and the lines as an attribute.
    expect([app.style.getPropertyValue('--section-step-setting'), app.getAttribute('data-section-lines')]).toEqual(['30', 'always'])
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sectionStep: 36, sectionLines: 'hover' } }))
    expect([app.style.getPropertyValue('--section-step-setting'), app.getAttribute('data-section-lines')]).toEqual(['36', 'hover'])
  })
})

describe('App shown hidden words (YAZ-5005, the app\'s look as the fallback since YAZ-5484)', () => {
  it('puts the app\'s Shown hidden words, next mark and Clean look on the app container as VARIABLES (no attribute: a vault\'s surface overrides them without a clash): Highlight by default, Underline live from a change, with no card drawn again', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const app = el.querySelector<HTMLElement>('.app')!
    expect(app.style.getPropertyValue('--shown-hidden-words')).toBe('highlight')
    expect(app.style.getPropertyValue('--mark-next-hidden')).toBe('on')
    expect(app.style.getPropertyValue('--card-clean')).toBe('off')
    for (const name of ['data-shown-hidden-words', 'data-mark-next-hidden', 'data-card-clean']) expect(app.hasAttribute(name), name).toBe(false)
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, shownHiddenWords: 'underline', markNextHidden: false, cardSpacing: 'clean' } }))
    expect(el.querySelector<HTMLElement>('.app')).toBe(app)
    expect(app.style.getPropertyValue('--shown-hidden-words')).toBe('underline')
    expect(app.style.getPropertyValue('--mark-next-hidden')).toBe('off')
    expect(app.style.getPropertyValue('--card-clean')).toBe('on')
    expect(app.style.getPropertyValue('--inbox-card-pad')).toBe('44px')
  })
})

describe('App guide lines and folding defaults (YAZ-4094, YAZ-4119 fix 3)', () => {
  it('puts Settings › "Bullet threading default" on <html> as `data-threading`, off by default, and not on `.app`: each page pane decides on its own host (YAZ-4432)', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const html = document.documentElement
    expect(html.dataset.threading).toBe('off')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, bulletThreading: true } }))
    expect(html.dataset.threading).toBe('on')
    expect(el.querySelector('.app')?.hasAttribute('data-threading')).toBe(false)
  })

  it('puts the defaults, the show choice and the darkness on <html>, where a preview portalled to <body> sees them, and another window\'s change lands live', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const html = document.documentElement
    const read = () => [html.dataset.guideLines, html.dataset.guideLinesShow, html.dataset.folding, html.style.getPropertyValue('--guide-line-darkness'), html.style.getPropertyValue('--guide-line-darkness-hover')]
    expect(read()).toEqual(['on', 'always', 'on', '15%', '35%'])
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, guideLinesOnByDefault: false, guideLinesShow: 'near', foldingOnByDefault: false, guideLineDarkness: 90 } }))
    expect(read()).toEqual(['off', 'near', 'off', '90%', '100%'])
    // Not on `.app` any more: one place for each.
    expect(el.querySelector('.app')?.hasAttribute('data-guide-lines')).toBe(false)
  })
})

describe('App sidebar zoom from the menu keys (YAZ-3389 D6, YAZ-6490)', () => {
  it('with no page focused, ⌘+ at 200 writes nothing, and ⌘0 writes 100 to this window identity without touching settings; Set as default updates Mac-local defaults only', async () => {
    const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, theme: 'dark' } }
    const { bridge, emitStateChanged, emitZoom } = await mount(state, { id: 'w1', root: '/v', file: null, tabs: [], zoom: 200, exploreSize: 150, tocZoom: 125 })
    expect(captured.sidebar?.sidebarZoom).toBe(200)
    expect(captured.sidebar?.exploreSize).toBe(150)
    act(() => emitZoom(1))
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ zoom: expect.anything() })
    expect(bridge.state.setSettings).not.toHaveBeenCalled()
    act(() => emitZoom(-1))
    expect(captured.sidebar?.sidebarZoom).toBe(150)
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith({ zoom: 150 })
    // Another window's settings broadcast (e.g. changing newWindowSidebarZoom) does not change this window's zoom:
    act(() => emitStateChanged({ ...state, settings: { ...state.settings, newWindowSidebarZoom: 90, newWindowExploreSize: 110 } }))
    expect(captured.sidebar?.sidebarZoom).toBe(150)
    expect(captured.sidebar?.exploreSize).toBe(150)
    // Set as default saves this window's Sidebar zoom & Search size into settings:
    act(() => captured.sidebar!.onSetDefaultZooms!(150, 150))
    expect(bridge.state.setSettings).toHaveBeenCalledExactlyOnceWith({ ...DEFAULT_SETTINGS, theme: 'dark', newWindowSidebarZoom: 150, newWindowExploreSize: 150 })
    act(() => emitZoom(0))
    expect(captured.sidebar?.sidebarZoom).toBe(100)
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith({ zoom: 100 })
  })
})

describe('App table of contents setting (YAZ-2700 D2)', () => {
  const editor = () => captured.editors.filter((e) => e.path === '/v/a.md').at(-1)

  it('hands each editor the stored setting with the content width; another window\'s change arrives at once; Pin and Unpin write the one field through a door that never changes', async () => {
    const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, contentWidth: 'medium' } }
    const { bridge, emitStateChanged } = await mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    // The default: what a state file from before the feature loads as.
    expect([editor()?.tableOfContents, editor()?.contentWidth]).toEqual(['auto', 'medium'])
    const door = editor()?.onChangeTableOfContents
    // Settings › Editor › Table of contents › "Table of contents default" Off, in a different window (YAZ-3558 D2).
    expect(editor()?.tocOnByDefault).toBe(true)
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, contentWidth: 'medium', tocOnByDefault: false } }))
    expect([editor()?.tocOnByDefault, editor()?.tableOfContents]).toEqual([false, 'auto'])
    expect(bridge.state.setSettings).not.toHaveBeenCalled()
    // "Pin" in the card: writes sparse tableOfContents to the vault's settings.json, and the editor follows; the default stays Off (S11).
    await act(async () => door?.('pinned'))
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith('/v', VAULT_SETTINGS_FILE, expect.objectContaining({ version: 1, tableOfContents: 'pinned' }), ['version', 'tableOfContents'])
    expect(editor()?.tableOfContents).toBe('pinned')
    // "Unpin".
    await act(async () => door?.('auto'))
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith('/v', VAULT_SETTINGS_FILE, expect.objectContaining({ version: 1, tableOfContents: 'auto' }), ['version', 'tableOfContents'])
    expect(editor()?.tableOfContents).toBe('auto')
    // The retained editors are memo: a door that changed with the settings would render each of them.
    expect(editor()?.onChangeTableOfContents).toBe(door)
  })

  it('hands each editor the stored width of the names column; another window\'s drag arrives at once; a drag here writes the one field through a door that never changes (YAZ-2752 D1)', async () => {
    const state: AppState = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, tableOfContents: 'pinned' } }
    const { bridge, emitStateChanged } = await mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    // The default: what a state file from before the feature loads as.
    expect(editor()?.tableOfContentsWidth).toBe(200)
    const door = editor()?.onChangeTableOfContentsWidth
    // The release of a drag in a different window.
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, tableOfContents: 'pinned', tableOfContentsWidth: 320 } }))
    expect(editor()?.tableOfContentsWidth).toBe(320)
    expect(bridge.state.setSettings).not.toHaveBeenCalled()
    // The release of a drag here: writes sparse tableOfContentsWidth to the vault's settings.json.
    await act(async () => door?.(260))
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith('/v', VAULT_SETTINGS_FILE, expect.objectContaining({ version: 1, tableOfContentsWidth: 260 }), ['version', 'tableOfContentsWidth'])
    expect(editor()?.tableOfContentsWidth).toBe(260)
    expect(editor()?.onChangeTableOfContentsWidth).toBe(door)
  })

  it('hands the "Level lines" choice to toc.css as an attribute on the app container; another window\'s change lands live, and no editor renders for it (YAZ-2762 D5)', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const app = el.querySelector<HTMLElement>('.app')!
    // The default: what a state file from before the feature loads as.
    expect(app.getAttribute('data-toc-lines')).toBe('hover')
    const renders = captured.editors.length
    for (const tocLines of ['always', 'off', 'hover'] as const) {
      act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, tocLines } }))
      expect(app.getAttribute('data-toc-lines')).toBe(tocLines)
    }
    // It is a gate in the stylesheet and no prop of an editor: the open page is not drawn again, and the other gates stay.
    expect(captured.editors.length).toBe(renders)
    expect([app.getAttribute('data-section-lines'), app.getAttribute('data-content-width')]).toEqual(['always', 'narrow'])
  })

  it('hands the sidebar\'s "Level lines" choice to app.css as an attribute on the app container; another window\'s change lands live, apart from the TOC\'s, and no editor renders for it (YAZ-3309 D3)', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const app = el.querySelector<HTMLElement>('.app')!
    expect(app.getAttribute('data-sidebar-lines')).toBe('hover')
    const renders = captured.editors.length
    for (const sidebarLines of ['always', 'off', 'hover'] as const) {
      act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, tocLines: 'off', sidebarLines } }))
      expect(app.getAttribute('data-sidebar-lines')).toBe(sidebarLines)
      expect(app.getAttribute('data-toc-lines')).toBe('off')
    }
    expect(captured.editors.length).toBe(renders)
  })

  it('hands the sidebar\'s line style to app.css as an attribute, and its own thread colour as `--sidebar-thread-color` only when one is set; another window\'s change lands live, and no editor renders for it (YAZ-3309 D7–D9)', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const app = el.querySelector<HTMLElement>('.app')!
    const colour = () => app.style.getPropertyValue('--sidebar-thread-color')
    // The defaults: plain lines, and no colour of its own, so app.css falls back to `--thread-color`, then the accent.
    expect(app.getAttribute('data-sidebar-line-style')).toBe('plain')
    expect(colour()).toBe('')
    const renders = captured.editors.length
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarLineStyle: 'thread', sidebarThreadColor: '#00aa55', threadColor: '#ff0000' } }))
    expect(app.getAttribute('data-sidebar-line-style')).toBe('thread')
    expect(colour()).toBe('#00aa55')
    // The editor's thread colour is its own variable, beside it.
    expect(app.style.getPropertyValue('--thread-color')).toBe('#ff0000')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarLineStyle: 'thread', threadColor: '#ff0000' } }))
    expect(colour()).toBe('')
    expect(app.style.getPropertyValue('--thread-color')).toBe('#ff0000')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS } }))
    expect(app.getAttribute('data-sidebar-line-style')).toBe('plain')
    expect(captured.editors.length).toBe(renders)
  })

  it("hands the sidebar's icon set, file icons, folder icons, arrow and icon colours to app.css; a change lands live and renders no editor (YAZ-3440 D4, D5, D6)", async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const app = el.querySelector<HTMLElement>('.app')!
    const attrs = () => ['icon-set', 'file-icons', 'folder-icons', 'arrow'].map((name) => app.getAttribute(`data-sidebar-${name}`))
    // The defaults: Material, "Colour", plain folder icons (YAZ-3554 D5), the arrow at once, and the built-in colours.
    expect(attrs()).toEqual(['material', 'quiet', 'plain', 'instant'])
    expect(app.style.getPropertyValue('--kind-pdf')).toBe('')
    const renders = captured.editors.length
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarIconSet: 'line', sidebarFileIcons: 'grey', sidebarFolderIcons: 'off', sidebarArrowMotion: 'smooth', sidebarIconColors: { pdf: '#123456' } } }))
    expect(attrs()).toEqual(['line', 'grey', 'off', 'smooth'])
    expect(app.style.getPropertyValue('--kind-pdf')).toBe('#123456')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarFileIcons: 'off' } }))
    expect(attrs()).toEqual(['material', 'off', 'plain', 'instant'])
    expect(app.style.getPropertyValue('--kind-pdf')).toBe('')
    expect(captured.editors.length).toBe(renders)
  })

  it('YAZ-5100 round 2: names the kinds with a picked colour for app.css (`data-icon-colors`), and puts a picked card colour on the root too, for the hover preview outside `.app`', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const app = el.querySelector<HTMLElement>('.app')!
    expect(app.hasAttribute('data-icon-colors')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--kind-card')).toBe('')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarIconColors: { card: '#cc3366', folder: '#112233' } } }))
    expect(app.getAttribute('data-icon-colors')).toBe('card folder')
    expect(app.style.getPropertyValue('--kind-folder')).toBe('#112233')
    expect(document.documentElement.style.getPropertyValue('--kind-card')).toBe('#cc3366')
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS } }))
    expect(app.hasAttribute('data-icon-colors')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--kind-card')).toBe('')
  })
})

describe('App sidebar resize (YAZ-738)', () => {
  const drag = (el: HTMLElement, dx: number) => {
    el.querySelector('.sidebar-resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 0 }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: dx }))
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: dx }))
  }
  const sideW = () => captured.sidebar?.width
  /** One App render as the stub counts it: `mount` renders under StrictMode, which renders twice. */
  const STRICT_RENDER = 2

  it('a drag widens the sidebar live and persists the new width once', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(sideW()).toBe(260)
    act(() => drag(el, 120))
    expect(sideW()).toBe(380)
    expect(bridge.window.setIdentity.mock.calls.filter(([p]) => 'sidebarWidth' in p)).toEqual([[{ sidebarWidth: 380 }]])
  })

  it('YAZ-3511 D18, edge case 62: a drag goes well past 520 px and stops where the page keeps 360 px', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 })
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => drag(el, 640))
    expect(sideW()).toBe(900)
    act(() => drag(el, 5000))
    expect(sideW()).toBe(1600 - 360)
    expect(bridge.window.setIdentity.mock.calls.filter(([p]) => 'sidebarWidth' in p).at(-1)).toEqual([{ sidebarWidth: 1240 }])
  })

  it('YAZ-3719 1A: while the edge is held, no frame takes the mouse, so a release over a diagram still ends the drag', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => void el.querySelector('.sidebar-resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 0 })))
    expect(document.body.classList.contains('drag-held')).toBe(true)
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { clientX: 0 })))
    expect(document.body.classList.contains('drag-held')).toBe(false)
  })

  it('YAZ-3719 1B: a right press on the edge starts no drag: its release can go to the native menu and never come', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => void el.querySelector('.sidebar-resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2, clientX: 0 })))
    expect(document.body.classList.contains('drag-held')).toBe(false)
    act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: 120 })))
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { clientX: 120 })))
    expect(sideW()).toBe(260)
    expect(bridge.window.setIdentity.mock.calls.filter(([p]) => 'sidebarWidth' in p)).toEqual([])
  })

  it('the width goes to the sidebar alone, never to the whole window as an inherited variable (YAZ-2194)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => drag(el, 120))
    expect(el.querySelector<HTMLElement>('.app')?.style.getPropertyValue('--side-w')).toBe('')
  })

  it('a 20-move drag writes the width straight to the sidebar and renders App once, when it ends (YAZ-2239)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    const aside = el.querySelector<HTMLElement>('[data-sidebar]')!
    act(() => void el.querySelector('.sidebar-resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 0 })))
    const before = captured.sidebarRenders
    for (let dx = 6; dx <= 120; dx += 6) act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: dx })))
    expect(captured.sidebarRenders).toBe(before)
    expect(aside.style.width).toBe('380px')
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { clientX: 120 })))
    expect(captured.sidebarRenders).toBe(before + STRICT_RENDER)
    expect(sideW()).toBe(380)
    expect(bridge.window.setIdentity.mock.calls.filter(([p]) => 'sidebarWidth' in p)).toEqual([[{ sidebarWidth: 380 }]])
  })

  it('the right panel still flips to overlay live, at the move that crosses the threshold (YAZ-2239)', async () => {
    // 1,100 px: sidebar 260 + panel 440 + workspace minimum 360 = 1,060 fits; 320 + 440 + 360 = 1,120 does not.
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1100 })
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'], rightPanel: { open: true, width: 440, items: ['/v/b.md'], expanded: '/v/b.md' } })
    expect(el.querySelector('.right-panel--overlay')).toBeNull()
    act(() => void el.querySelector('.sidebar-resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 0 })))
    const before = captured.sidebarRenders
    act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: 20 })))
    expect(el.querySelector('.right-panel--overlay')).toBeNull()
    act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: 60 })))
    expect(el.querySelector('.right-panel--overlay')).not.toBeNull()
    act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: 80 })))
    expect(captured.sidebarRenders).toBe(before + STRICT_RENDER) // the flip, and nothing else
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { clientX: 80 })))
    expect(el.querySelector('.right-panel--overlay')).not.toBeNull()
    expect(sideW()).toBe(340)
  })

  it('dragging well past the minimum collapses the sidebar instead of writing a sliver width', async () => {
    const { bridge, el, emitToggleSidebar } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => drag(el, 50 - 260))
    expect(visibleSidebar(el)).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: true })
    expect(bridge.window.setIdentity.mock.calls.filter(([p]) => 'sidebarWidth' in p)).toEqual([])
    act(() => emitToggleSidebar())
    expect(visibleSidebar(el)).not.toBeNull()
    expect(sideW()).toBe(260)
  })
})

/**
 * The sidebar's lens (🔒 D4, YAZ-847): App-owned, persisted as window identity (YAZ-1628), and passed down — never a
 * Sidebar-local flag. The sidebar is mounted `key={root}` and only while it is open, so the
 * collapse → reopen step below is the whole reason the value lives here.
 */
describe('App sidebar lens (🔒 D4, YAZ-847)', () => {
  it('mounts the sidebar on the STORED lens (the fixture\'s Favorites)', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(captured.sidebar?.lens).toBe('favorites')
  })

  it('a stored `files` boots straight onto Files', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarLens: 'files' })
    expect(captured.sidebar?.lens).toBe('files')
  })

  it('a tab click writes through to this window\'s identity and comes back down as the new lens', async () => {
    const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => captured.sidebar?.onLensChange('files'))
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarLens: 'files' })
    expect(captured.sidebar?.lens).toBe('files')
  })

  it('the lens survives collapse → reopen, because the value is App\'s and not the sidebar\'s', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => captured.sidebar?.onLensChange('files'))
    // The strip's Show-sidebar button exists only while the sidebar is hidden (YAZ-1759).
    expect(el.querySelector('[aria-label="Show sidebar"]')).toBeNull()
    act(() => captured.sidebar?.onCollapse())
    expect(visibleSidebar(el)).toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('.tabbar-nav__btn[aria-label="Show sidebar"]')?.click())
    expect(visibleSidebar(el)).not.toBeNull()
    expect(captured.sidebar?.lens).toBe('files')
  })
})

describe('App Move to new window (YAZ-2933)', () => {
  const rightClick = (target: Element) =>
    act(() => void target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  const items = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')]
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent)

  it('is the first item of a tab menu; a click asks main for the window, THEN the tab leaves this one (D2, D4)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    rightClick(el.querySelectorAll('.tabbar__tab')[1]!)
    expect(items(el)[0]?.textContent).toBe('Move to new window')
    let tabsWhenAsked: (string | null)[] = []
    bridge.window.popOut.mockImplementationOnce(async () => {
      tabsWhenAsked = tabNames(el)
    })
    await act(async () => items(el)[0]!.click())
    expect(bridge.window.popOut).toHaveBeenCalledWith('/v/b.md', { view: undefined, name: undefined }) // a tab whose editor is not open has no page view, and this tab has no display name
    expect(tabsWhenAsked).toEqual(['a', 'b']) // the tab is still here while main opens the window
    expect(tabNames(el)).toEqual(['a'])
    expect(el.querySelector('.ctx-menu__item')).toBeNull()
  })

  it('YAZ-2949 D7, S19: a tab with a display name asks main to take the name along; a duplicate of it shows the page name (S18)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    rightClick(el.querySelectorAll('.tabbar__tab')[1]!)
    await act(async () => items(el).find((b) => b.textContent === 'Set display name')!.click())
    const input = el.querySelector<HTMLInputElement>('.tabbar__rename')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Outline')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(tabNames(el)).toEqual(['a', 'Outline'])
    rightClick(el.querySelectorAll('.tabbar__tab')[1]!)
    await act(async () => items(el).find((b) => b.textContent === 'Duplicate tab')!.click())
    expect(tabNames(el)).toEqual(['a', 'Outline', 'b'])
    rightClick(el.querySelectorAll('.tabbar__tab')[1]!)
    await act(async () => items(el)[0]!.click())
    expect(bridge.window.popOut).toHaveBeenCalledWith('/v/b.md', expect.objectContaining({ name: 'Outline' }))
  })

  it('a refusal leaves the tab where it is and says why (D2)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    bridge.window.popOut.mockRejectedValueOnce(new Error('path is in no vault of this window'))
    rightClick(el.querySelectorAll('.tabbar__tab')[1]!)
    await act(async () => items(el)[0]!.click())
    expect(tabNames(el)).toEqual(['a', 'b'])
    expect(el.textContent).toContain("Can't move to a new window: path is in no vault of this window")
  })
})

describe('App ‹ › close the tab board, as the keys do (YAZ-3647 D7, polish YAZ-3681)', () => {
  const activeTab = (el: HTMLElement) => el.querySelector<HTMLElement>('.tabbar__tab:has([aria-selected="true"])')?.dataset.tab
  const nav = (el: HTMLElement, label: 'Back' | 'Forward') => el.querySelector<HTMLButtonElement>(`.tabbar-nav__btn[aria-label="${label}"]`)!
  const board = (el: HTMLElement) => el.querySelector('.taboverview') !== null

  // A zoom step: the tab and the page in front stay the same, so only the button itself can close the board.
  it('a click on ‹ or ›, and a row of their menu, take the step and close the board, also for a zoom step in one tab', async () => {
    const { el, emitTabOverview } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const tab = activeTab(el)!
    act(() => captured.zoomDoors.get(tab)!(tab, 'k1:0', false, 'Day 1'))
    act(() => emitTabOverview())
    expect(board(el)).toBe(true)
    act(() => nav(el, 'Back').click())
    expect([activeTab(el), board(el)]).toEqual([tab, false])
    act(() => emitTabOverview())
    act(() => nav(el, 'Forward').click())
    expect(board(el)).toBe(false)
    act(() => emitTabOverview())
    act(() => void nav(el, 'Back').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
    act(() => el.querySelector<HTMLButtonElement>('.ctx-menu .ctx-menu__item')!.click())
    expect(board(el)).toBe(false)
    expect(nav(el, 'Back').disabled).toBe(true)
  })
})

describe('App Window › Open Back / Forward in New Tab (YAZ-4156 7)', () => {
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeName = (el: HTMLElement) => el.querySelector('.tabbar [role="tab"][aria-selected="true"]')?.textContent

  it('opens the nearest step that way in a new tab behind, as a ⌘-click on ‹ ›; with no step that way it does nothing', async () => {
    const { el, emitBackNewTab, emitForwardNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => emitBackNewTab())
    act(() => emitForwardNewTab())
    expect(tabNames(el)).toEqual(['a', 'b'])
    // A step to "b": "a" is behind it now.
    act(() => el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')[1]!.click())
    act(() => emitForwardNewTab())
    expect(tabNames(el)).toEqual(['a', 'b'])
    act(() => emitBackNewTab())
    expect([tabNames(el), activeName(el)]).toEqual([['a', 'b', 'a'], 'b'])
  })
})

describe('App tab board across windows (YAZ-3343)', () => {
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeName = (el: HTMLElement) => el.querySelector('.tabbar [role="tab"][aria-selected="true"]')?.textContent
  const entry = (over: Partial<WindowEntry> & Pick<WindowEntry, 'id' | 'root'>): WindowEntry => ({ roots: over.root === null ? [] : [over.root], file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files', bounds: { x: 0, y: 0, width: 800, height: 600 }, ...over })
  const ME = { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'] }
  const W2 = entry({ id: 'w2', root: '/v', file: '/v/x.md', tabs: ['/v/x.md', '/v/y.md'], name: 'Research' })
  const withWindows = (over: Partial<AppState> = {}): AppState => ({ ...defaultAppState(), windows: [entry(ME), W2], ...over })

  it('D3, D10, D13: another window\'s board picks a tab here by ref — it shows and this board closes; closes tabs by ref; sends one through the "Move to ▸" door, which saves it first', async () => {
    const { bridge, el, emitTabOverview, emitFocusTab, emitCloseTabsHere, emitSendTab } = await mount(withWindows(), ME)
    act(() => emitTabOverview())
    expect(el.querySelector('.taboverview')).not.toBeNull()
    act(() => emitFocusTab({ path: '/v/b.md', copy: 0 }))
    expect(activeName(el)).toBe('b')
    expect(el.querySelector('.taboverview')).toBeNull()
    // A ref this strip does not hold is nothing to close.
    act(() => emitCloseTabsHere([{ path: '/v/c.md', copy: 0 }, { path: '/v/c.md', copy: 1 }]))
    expect(tabNames(el)).toEqual(['a', 'b'])
    await act(async () => emitSendTab({ to: 'w2', ref: { path: '/v/a.md', copy: 0 } }))
    await act(async () => {})
    // A board's drop is a QUIET move (D20): main raises nothing, w2 adds it in the background.
    expect(bridge.window.moveTo).toHaveBeenCalledExactlyOnceWith('w2', '/v/a.md', expect.objectContaining({ name: undefined, background: true }))
    expect(tabNames(el)).toEqual(['b'])
  })

  it('YAZ-3637 D4: a drop on another window\'s strip sends the tab LOUD, to the slot; one dropped here lands at the slot, active; D1, D3, D5: a tab let go off every window tears off — the tab leaves for `opened`, stays for `none`', async () => {
    const { bridge, el, emitSendTab, emitTakeTab } = await mount(withWindows(), ME)
    await act(async () => emitSendTab({ to: 'w2', ref: { path: '/v/c.md', copy: 0 }, at: 1 }))
    await act(async () => {})
    expect(bridge.window.moveTo).toHaveBeenCalledExactlyOnceWith('w2', '/v/c.md', expect.objectContaining({ at: 1 }))
    expect(bridge.window.moveTo.mock.lastCall?.[2]).not.toHaveProperty('background')
    expect(tabNames(el)).toEqual(['a', 'b'])
    act(() => emitTakeTab({ path: '/v/z.md', at: 0 }))
    expect(tabNames(el)).toEqual(['z', 'a', 'b'])
    expect(activeName(el)).toBe('z')
    // Another window's tab dropped on this strip: this window asks main to have it sent here, to the slot the strip
    // shows (1, before "a") — not the end, where a drop off the strip lands.
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    const foreign = (readable: boolean) => ({ types: ['application/x-yaseen-workspace-page', 'application/x-yaseen-from-w2.0'], effectAllowed: 'move', dropEffect: 'none', getData: vi.fn(() => (readable ? JSON.stringify({ path: '/v/x.md', owner: 'main', from: 'w2', copy: 0 }) : '')), setData: vi.fn() })
    const fire = (target: Element, type: string, data: unknown, init: MouseEventInit = {}) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
      Object.defineProperty(event, 'dataTransfer', { value: data })
      act(() => void target.dispatchEvent(event))
      return event
    }
    // jsdom has no layout, and the strip reads a drop's slot from where the layout puts each tab (YAZ-3808 6A): tab i
    // stands at 100·i, 100 px wide, so x 145 is the left half of "a".
    const tabEls = [...el.querySelectorAll<HTMLElement>('.tabbar [data-tab]')]
    tabEls.forEach((tab, i) => Object.defineProperties(tab, { offsetLeft: { configurable: true, value: i * 100 }, offsetWidth: { configurable: true, value: 100 } }))
    const a = tabEls[1]
    expect(fire(a, 'dragover', foreign(false), { clientX: 145 }).defaultPrevented).toBe(true)
    await act(async () => void fire(a, 'drop', foreign(true), { clientX: 145 }))
    expect(bridge.window.moveTab).toHaveBeenCalledExactlyOnceWith('w2', 'w1', { path: '/v/x.md', copy: 0 }, 1)
    expect(fire(strip, 'dragover', foreign(false)).defaultPrevented).toBe(true)
    // Off the strip the whole window takes it, at the strip's end, and lights up while the drag is over; no pane below
    // sees it. A tab whose vault no window shows any more (a stale index) is not taken anywhere, and nothing lights.
    const app = el.querySelector<HTMLElement>('.app')!
    const below = vi.fn()
    app.addEventListener('drop', below)
    expect(fire(app, 'dragover', foreign(false)).defaultPrevented).toBe(true)
    expect(el.querySelector('.window-glow')).not.toBeNull()
    await act(async () => void fire(app, 'drop', foreign(true)))
    expect(bridge.window.moveTab).toHaveBeenLastCalledWith('w2', 'w1', { path: '/v/x.md', copy: 0 }, 3)
    expect(below).not.toHaveBeenCalled()
    expect(el.querySelector('.window-glow')).toBeNull()
    const elsewhere = { ...foreign(false), types: ['application/x-yaseen-workspace-page', 'application/x-yaseen-from-w2.7'] }
    expect(fire(app, 'dragover', elsewhere).defaultPrevented).toBe(false)
    expect(el.querySelector('.window-glow')).toBeNull()
    bridge.window.moveTab.mockClear()
    // This window's own tab over the page (D8): nothing below the strip sees it, so the editor draws no drop line.
    const own = { types: ['application/x-yaseen-workspace-page', 'application/x-yaseen-from-w1.0'], effectAllowed: 'move', dropEffect: 'none', getData: vi.fn(() => ''), setData: vi.fn() }
    const page = vi.fn()
    app.addEventListener('dragover', page)
    expect(fire(app, 'dragover', own).defaultPrevented).toBe(false)
    expect(page).not.toHaveBeenCalled()
    // Let go off every window: main opens a window there, and the tab leaves; `moved` and `none` keep it.
    const tabs = () => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')]
    fire(tabs()[2], 'dragstart', foreign(true))
    await act(async () => void fire(tabs()[2], 'dragend', { dropEffect: 'none', types: [] }, { screenX: 900, screenY: 300 }))
    await act(async () => {})
    expect(bridge.window.tearOff).toHaveBeenCalledExactlyOnceWith('/v/b.md', expect.objectContaining({ name: undefined }), { x: 900, y: 300 }, false)
    expect(tabNames(el)).toEqual(['z', 'a'])
    bridge.window.tearOff.mockResolvedValueOnce('none')
    fire(tabs()[1], 'dragstart', foreign(true))
    await act(async () => void fire(tabs()[1], 'dragend', { dropEffect: 'none', types: [] }, { screenX: 20, screenY: 20 }))
    await act(async () => {})
    expect(tabNames(el)).toEqual(['z', 'a'])
    expect(el.textContent).not.toContain("Can't move")
    expect(bridge.window.closeSelf).not.toHaveBeenCalled()
  })

  it('YAZ-3637 D5: the only tab of a window with nothing else open, let go off every window, moves the window: `moved` keeps the tab and the window', async () => {
    const ALONE = { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }
    const { bridge, el } = await mount(withWindows({ windows: [entry(ALONE), W2] }), ALONE)
    bridge.window.tearOff.mockResolvedValueOnce('moved')
    const tab = el.querySelector<HTMLElement>('.tabbar__tab')!
    const event = new MouseEvent('dragend', { bubbles: true, cancelable: true, screenX: 900, screenY: 300 })
    Object.defineProperty(event, 'dataTransfer', { value: { dropEffect: 'none', types: [] } })
    await act(async () => void tab.dispatchEvent(event))
    await act(async () => {})
    expect(bridge.window.tearOff).toHaveBeenCalledExactlyOnceWith('/v/a.md', expect.anything(), { x: 900, y: 300 }, true)
    expect(tabNames(el)).toEqual(['a'])
    expect(bridge.window.closeSelf).not.toHaveBeenCalled()
  })

  it('YAZ-3808 6H: a tab board card let go on another window\'s strip leaves this window QUIETLY, to that slot: the tab moves, and opening it is a click there', async () => {
    const { bridge, el, emitSendTab } = await mount(withWindows(), ME)
    await act(async () => emitSendTab({ to: 'w2', ref: { path: '/v/c.md', copy: 0 }, at: 1, background: true }))
    await act(async () => {})
    expect(bridge.window.moveTo).toHaveBeenCalledExactlyOnceWith('w2', '/v/c.md', expect.objectContaining({ at: 1, background: true }))
    expect(tabNames(el)).toEqual(['a', 'b'])
  })

  it('YAZ-3637 D6: a tab of a vault this window does not show asks to add that vault, as a link does (YAZ-3609 D21); added, the tab moves here, to the slot; cancelled, nothing moves', async () => {
    const W3 = entry({ id: 'w3', root: '/o', file: '/o/s.md', tabs: ['/o/s.md'] })
    const { bridge, el } = await mount(withWindows({ windows: [entry(ME), W2, W3] }), ME)
    const app = el.querySelector<HTMLElement>('.app')!
    const other = (readable: boolean) => ({ types: ['application/x-yaseen-workspace-page', 'application/x-yaseen-from-w3.0'], effectAllowed: 'move', dropEffect: 'none', getData: vi.fn(() => (readable ? JSON.stringify({ path: '/o/s.md', owner: 'main', from: 'w3', copy: 0 }) : '')), setData: vi.fn() })
    const fire = (type: string, data: unknown) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: data })
      act(() => void app.dispatchEvent(event))
      return event
    }
    expect(fire('dragover', other(false)).defaultPrevented).toBe(true)
    await act(async () => void fire('drop', other(true)))
    const sheet = () => el.querySelector('#confirm-add-vault-for-tab-text')
    const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)
    expect(sheet()?.textContent).toContain('This tab (s) is not in this vault. It is in another vault (o)')
    expect(bridge.window.moveTab).not.toHaveBeenCalled()
    act(() => button('Cancel')?.click())
    expect(sheet()).toBeNull()
    await act(async () => void fire('drop', other(true)))
    await act(async () => button('Add vault to this window')?.click())
    await act(async () => {})
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/v', '/o'] })
    expect(bridge.window.moveTab).toHaveBeenCalledExactlyOnceWith('w3', 'w1', { path: '/o/s.md', copy: 0 }, 3)
  })

  it('YAZ-3808 6B: another window\'s board asks this window to add a vault and take a tab: it adds the vault by its own rules, then takes the tab quietly; a vault it cannot add moves nothing', async () => {
    const W3 = entry({ id: 'w3', root: '/o', file: '/o/s.md', tabs: ['/o/s.md'] })
    const { bridge, emitAddVaultAndTake } = await mount(withWindows({ windows: [entry(ME), W2, W3] }), ME)
    await act(async () => emitAddVaultAndTake({ vault: '/o', from: 'w3', ref: { path: '/o/s.md', copy: 0 } }))
    await act(async () => {})
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/v', '/o'] })
    // Quiet, as a board move: no slot.
    expect(bridge.window.moveTab).toHaveBeenCalledExactlyOnceWith('w3', 'w1', { path: '/o/s.md', copy: 0 })
    // Inside a vault it shows: refused, and nothing moves.
    await act(async () => emitAddVaultAndTake({ vault: '/v/sub', from: 'w3', ref: { path: '/v/sub/s.md', copy: 0 } }))
    await act(async () => {})
    expect(bridge.window.moveTab).toHaveBeenCalledOnce()
  })

  it('D13, D20: a tab moved here QUIETLY joins the strip in the background — the page on show and an open board stay; "Move to ▸" still shows it', async () => {
    const { el, emitTabOverview, emitTakeTab } = await mount(withWindows(), ME)
    act(() => emitTabOverview())
    act(() => emitTakeTab({ path: '/v/z.md', name: 'Moved', background: true }))
    expect(tabNames(el)).toEqual(['a', 'b', 'c', 'Moved'])
    expect(activeName(el)).toBe('a')
    expect(el.querySelector('.taboverview')).not.toBeNull()
    act(() => emitTakeTab({ path: '/v/y.md' }))
    expect(activeName(el)).toBe('y')
    expect(el.querySelector('.taboverview')).toBeNull()
  })

  it('D8, D10, D14: with "Show all windows" on the board shows the other windows\' frames, a named one by its name; Kill all asks "Close N tabs in M windows?" and closes the others there; the title leads with this window\'s name', async () => {
    const state = withWindows({ tabCanvas: { allWindows: true, snap: true, cards: [], frames: [] }, windows: [entry({ ...ME, name: 'Desk' }), W2] })
    const { bridge, el, emitTabOverview } = await mount(state, ME)
    expect(document.title.startsWith('Desk — ')).toBe(true)
    act(() => emitTabOverview())
    expect([...el.querySelectorAll('.taboverview__frame-name')].map((n) => n.textContent)).toEqual(['Desk', 'Research'])
    act(() => el.querySelector<HTMLButtonElement>('.taboverview__kill')?.click())
    expect(document.querySelector('.confirm .confirm__text')?.textContent).toBe('Close 5 tabs in 2 windows? Your text is saved. The tabs do not come back.')
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.confirm .confirm__btn')].find((b) => b.textContent === 'Kill 5 tabs')?.click())
    expect(tabNames(el)).toEqual([])
    expect(bridge.window.closeTabs).toHaveBeenCalledExactlyOnceWith('w2', [{ path: '/v/x.md', copy: 0 }, { path: '/v/y.md', copy: 0 }])
  })

  it('YAZ-3343 D21, D22, S48, S53: a frame\'s "Close all tabs" / "Close window" take two clicks in the menu, no sheet — another window by main\'s doors, this one by its own; an empty window takes a vault chip\'s pick', async () => {
    const state = withWindows({ tabCanvas: { allWindows: true, snap: true, cards: [], frames: [] } })
    const { bridge, el, emitTabOverview, emitSetRoots } = await mount(state, ME)
    act(() => emitTabOverview())
    const item = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((b) => b.textContent === label)
    const twice = (win: string, first: string, second: string) => {
      act(() => void el.querySelector(`.taboverview__frame[data-win="${win}"]`)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
      act(() => item(first)?.click())
      act(() => item(second)?.click())
    }
    twice('w2', 'Close all tabs', 'Click again to close 2 tabs')
    expect(document.querySelector('.confirm')).toBeNull()
    expect(bridge.window.closeTabs).toHaveBeenCalledExactlyOnceWith('w2', [{ path: '/v/x.md', copy: 0 }, { path: '/v/y.md', copy: 0 }])
    twice('w2', 'Close window', 'Click again to close')
    expect(bridge.window.closeOther).toHaveBeenCalledExactlyOnceWith('w2')
    twice('w1', 'Close all tabs', 'Click again to close 3 tabs')
    expect(tabNames(el)).toEqual([])
    // Empty now: a vault chip's pick switches this window's vaults.
    act(() => emitSetRoots(['/w']))
    expect(bridge.window.setIdentity).toHaveBeenCalledWith(expect.objectContaining({ roots: ['/w'] }))
  })

  it('YAZ-3487 D1, S6, S14: main\'s push takes an EMPTY window — the blank tab is no tab — onto the vaults, on Files; a window with a tab, or a right-panel item, stays as it is', async () => {
    const empty = { id: 'w9', root: '/v', file: null, tabs: [], startEmpty: true as const, sidebarLens: 'favorites' as const }
    const first = await mount(withWindows(), empty)
    expect(tabNames(first.el)).toEqual(['New tab'])
    act(() => first.emitSetRoots(['/w']))
    expect(first.bridge.window.setIdentity).toHaveBeenCalledWith(expect.objectContaining({ roots: ['/w'] }))
    expect(first.bridge.window.setIdentity).toHaveBeenLastCalledWith(expect.objectContaining({ sidebarLens: 'files' }))
    act(() => root?.unmount())
    container?.remove()

    const busy = await mount(withWindows(), ME)
    busy.bridge.window.setIdentity.mockClear()
    act(() => busy.emitSetRoots(['/w']))
    expect(busy.bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ roots: ['/w'] }))
  })

  it('YAZ-4450 D6: the Recents vault filter lasts for the window\'s session — it stays while the sidebar hides and shows — and a window left with one vault drops it, so it never comes back with the second vault', async () => {
    const { emitToggleSidebar, emitSetRoots, el } = await mount(withWindows(), { id: 'w9', root: '/v', roots: ['/v', '/w'], file: null, tabs: [], startEmpty: true as const, sidebarLens: 'recents' })
    expect(captured.sidebar?.recentVault).toBeNull()
    act(() => captured.sidebar?.onRecentVault?.('/w'))
    expect(captured.sidebar?.recentVault).toBe('/w')
    act(() => emitToggleSidebar())
    expect(visibleSidebar(el)).toBeNull()
    act(() => emitToggleSidebar())
    expect(captured.sidebar?.recentVault).toBe('/w')
    await act(async () => emitSetRoots(['/v']))
    expect(captured.sidebar?.recentVault).toBeNull()
    await act(async () => emitSetRoots(['/v', '/w']))
    expect(captured.sidebar?.recentVault).toBeNull()
  })

  it('YAZ-3487: a NEW window on two vaults starts with each vault row closed, as "Collapse all" leaves them; any other window has them open', async () => {
    const fresh = await mount(withWindows(), { id: 'w9', root: '/v', roots: ['/v', '/w'], file: null, tabs: [], startEmpty: true as const, startCollapsed: true as const })
    expect(captured.sidebar?.closedVaults).toEqual(['/v', '/w'])
    act(() => root?.unmount())
    container?.remove()
    await mount(withWindows(), { id: 'w8', root: '/v', roots: ['/v', '/w'], file: null, tabs: [] })
    expect(captured.sidebar?.closedVaults).toEqual([])
    void fresh
  })

  it('YAZ-3487 D10: a tab MOVED to a new window is no close; "Open in this window" closes the tabs it drops', async () => {
    const { bridge, el } = await mount(withWindows(), ME)
    const before = tabNames(el)
    act(() => void el.querySelectorAll('.tabbar__tab')[0]?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
    await act(async () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((b) => b.textContent === 'Move to new window')?.click())
    await act(async () => {})
    expect(tabNames(el)).toHaveLength(before.length - 1)
    expect(bridge.window.pageClosed).not.toHaveBeenCalled()
    await act(async () => void (await captured.sidebar?.onOpenVaultHere('/w')))
    expect(bridge.window.pageClosed).toHaveBeenCalledExactlyOnceWith(['/v/b.md', '/v/c.md'])
  })

  it('YAZ-3343 D22, S47: a window opened EMPTY from the board (its first identity says so) boots with no tab — not the vault\'s last file — and a tab moved in quietly is its ONE tab, active', async () => {
    const empty = { id: 'w9', root: '/v', file: null, tabs: [], startEmpty: true as const }
    const { el, emitTakeTab } = await mount(withFolder(withWindows(), '/v', '/v/today.md'), empty)
    // The blank tab only (⌘T's, YAZ-2655 D10) — no page.
    expect(tabNames(el)).toEqual(['New tab'])
    act(() => emitTakeTab({ path: '/v/today.md', background: true }))
    expect(tabNames(el)).toEqual(['today'])
    expect(activeName(el)).toBe('today')
  })

  it('an empty window that is NOT one by choice opens blank too: the vault\'s last file stays unread (YAZ-3487 D7, S28)', async () => {
    const { el } = await mount(withFolder(withWindows(), '/v', '/v/today.md'), { id: 'w9', root: '/v', file: null, tabs: [] })
    expect(tabNames(el)).toEqual([])
  })

  it('YAZ-3343 D37, S38: "Move to new window" asked by another window\'s board pops this tab out QUIETLY (behind), its text saved first; the strip\'s own stays in front', async () => {
    const { bridge, el, emitPopOutTab } = await mount(withWindows(), ME)
    await act(async () => emitPopOutTab({ path: '/v/b.md', copy: 0 }))
    await act(async () => {})
    expect(bridge.window.popOut).toHaveBeenCalledExactlyOnceWith('/v/b.md', expect.objectContaining({ background: true }))
    expect(tabNames(el)).toEqual(['a', 'c'])
    act(() => void el.querySelectorAll('.tabbar__tab')[0]?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
    await act(async () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((b) => b.textContent === 'Move to new window')?.click())
    await act(async () => {})
    expect(bridge.window.popOut).toHaveBeenLastCalledWith('/v/a.md', expect.not.objectContaining({ background: true }))
  })

  it('YAZ-3343 D33, S29: another window\'s board highlighting a tab of THIS window lights it in the strip; null puts it out', async () => {
    const { el, emitHighlightTab } = await mount(withWindows(), ME)
    const lit = () => [...el.querySelectorAll('.tabbar__tab--lit [role="tab"]')].map((t) => t.textContent)
    act(() => emitHighlightTab({ path: '/v/c.md', copy: 0 }))
    expect(lit()).toEqual(['c'])
    act(() => emitHighlightTab(null))
    expect(lit()).toEqual([])
  })

  it('YAZ-3343 D31, S36, S37: another window\'s board asks a tab action of THIS window\'s tab — a copy, a display name — and this window runs it', async () => {
    const { el, emitTabAction } = await mount(withWindows(), ME)
    act(() => emitTabAction({ ref: { path: '/v/b.md', copy: 0 }, action: { kind: 'duplicate' } }))
    expect(tabNames(el)).toEqual(['a', 'b', 'b', 'c'])
    act(() => emitTabAction({ ref: { path: '/v/c.md', copy: 0 }, action: { kind: 'set-name', name: 'Roadmap' } }))
    expect(tabNames(el)).toEqual(['a', 'b', 'b', 'Roadmap'])
  })

  it('D14: "Move to ▸" calls a named window by its name', async () => {
    const { el } = await mount(withWindows(), ME)
    act(() => void el.querySelectorAll('.tabbar__tab')[0]?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((b) => b.textContent === 'Move to')?.click())
    expect([...el.querySelectorAll('.ctx-menu__sub [role="menuitem"]')].map((b) => b.textContent)).toContain('Research')
  })
})

describe('App Move to ▸ a window (YAZ-3091)', () => {
  const VIEW: PageView = { scrollTop: 420, zoomKey: 'l2 a:1', folds: ['abc:0', 'h:def:0'], magnification: 125 }
  const rightClick = (target: Element | undefined) =>
    act(() => void target?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  const items = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')]
  const item = (el: HTMLElement, label: string) => items(el).find((b) => b.textContent === label)
  const flyout = (el: HTMLElement) => [...el.querySelectorAll('.ctx-menu__sub [role="group"]')].map((g) => [...g.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent))
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeTab = (el: HTMLElement) => el.querySelector<HTMLElement>('.tabbar__tab:has([aria-selected="true"])')?.dataset.tab
  const entry = (over: Partial<WindowEntry> & Pick<WindowEntry, 'id' | 'root'>): WindowEntry => ({ roots: over.root === null ? [] : [over.root], file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files', bounds: { x: 0, y: 0, width: 800, height: 600 }, ...over })
  /** This window w1 on /v, and the other windows the cache knows. */
  const withWindows = (...others: WindowEntry[]): AppState => ({ ...defaultAppState(), windows: [entry({ id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] }), ...others] })
  const W2 = entry({ id: 'w2', root: '/v', file: '/v/x.md', tabs: ['/v/x.md', '/v/y.md'] })
  /** Opens the "Move to ▸" flyout of strip tab `index`. */
  const openMoveTo = (el: HTMLElement, index: number) => {
    rightClick(el.querySelectorAll('.tabbar__tab')[index])
    act(() => item(el, 'Move to')?.click())
  }

  it('S1-S6, D7: the flyout lists only the other windows that show the page\'s vault, as "<vault> — <page> · N tabs", then "Right panel"', async () => {
    const state = withWindows(
      W2,
      entry({ id: 'w3', root: '/other', file: '/other/o.md', tabs: ['/other/o.md'] }), // S3: another vault only
      entry({ id: 'w4', root: null }), // S5: a Welcome window
      entry({ id: 'w5', root: '/z', roots: ['/z', '/v'], file: null, tabs: [] }), // S4, S6: two vaults, no tab
      entry({ id: 'w6', root: '/v', file: '/v/x.md', tabs: ['/v/x.md'], tabStrip: [{ path: '/v/x.md' }, { path: '/v/x.md', name: 'Draft', active: true }] }), // S6: copies count; the active copy's name
    )
    const { el } = await mount(state, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    openMoveTo(el, 1)
    // D7 (revised, D8): no vault (each listed window shows this one), the page on show and the other tabs. w6's
    // display name of its active copy names it; w2 and a window with copies only differ by that.
    expect(flyout(el)).toEqual([['x + 1 more tab', 'Empty window', 'Draft + 1 more tab'], ['Right panel']])
    act(() => root?.unmount())
    container?.remove()
    history.replaceState(null, '', '/')
    // S1: no other window: only "Right panel".
    const one = await mount(withWindows(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    openMoveTo(one.el, 1)
    expect(flyout(one.el)).toEqual([['Right panel']])
  })

  it('YAZ-3104: a long page name is cut, so the row cannot widen the flyout over the tab menu; the tab count stays', async () => {
    const long = `/v/${'a very long page name '.repeat(5)}.md`
    const { el } = await mount(withWindows(entry({ id: 'w2', root: '/v', file: long, tabs: [long, '/v/y.md'] })), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    openMoveTo(el, 1)
    const [row] = flyout(el)[0]
    // The page part is cut to MOVE_ROW_TITLE_MAX characters with "…"; the count after it is never cut.
    expect(row).toBe(`${'a very long page name '.repeat(5).slice(0, MOVE_ROW_TITLE_MAX - 1).trimEnd()}… + 1 more tab`)
  })

  it('D8: the row under the pointer lights up its window, and leaving the row or closing the menu puts it out; a glow push from another window shows the ring here', async () => {
    const { bridge, el, emitGlow } = await mount(withWindows(W2), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    openMoveTo(el, 1)
    const row = item(el, 'x + 1 more tab')!
    act(() => void row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(bridge.window.highlight).toHaveBeenLastCalledWith('w2')
    act(() => void row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })))
    expect(bridge.window.highlight).toHaveBeenLastCalledWith(null)
    act(() => void row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(bridge.window.highlight).toHaveBeenLastCalledWith(null)
    // The other side: this window is the one a row points at.
    expect(el.querySelector('.window-glow')).toBeNull()
    act(() => emitGlow(true))
    expect(el.querySelector('.window-glow')).not.toBeNull()
    act(() => emitGlow(false))
    expect(el.querySelector('.window-glow')).toBeNull()
  })

  it('S8, S9, S10: a window row saves the page, THEN asks main to move it with its view and name, THEN the tab leaves this window', async () => {
    const { bridge, el } = await mount(withWindows(W2), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const tab = el.querySelector<HTMLElement>('.tabbar__tab')!.dataset.tab!
    const scroller = document.createElement('div')
    scroller.className = 'editor-host'
    el.querySelector(`.tabstack__layer[data-tab="${tab}"]`)!.appendChild(scroller)
    const off = registerPageView(scroller, () => VIEW)
    const order: string[] = []
    vi.spyOn(continuity, 'flushRenamedPath').mockImplementation(async (path) => void order.push(`flush ${path}`))
    bridge.window.moveTo.mockImplementationOnce(async () => void order.push(`move ${tabNames(el).join(',')}`))
    openMoveTo(el, 0)
    await act(async () => item(el, 'x + 1 more tab')!.click())
    expect(order).toEqual(['flush /v/a.md', 'move a,b']) // the tab is still here while main hands it over
    expect(bridge.window.moveTo).toHaveBeenCalledExactlyOnceWith('w2', '/v/a.md', { view: VIEW, name: undefined })
    expect(tabNames(el)).toEqual(['b'])
    expect(bridge.window.closeSelf).not.toHaveBeenCalled()
    off()
  })

  it('YAZ-3105: a window whose blank tab is open is not empty: the move closes only the tab, and the window stays', async () => {
    const { bridge, el, emitNewTab } = await mount(withWindows(W2), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => emitNewTab())
    openMoveTo(el, 0)
    await act(async () => item(el, 'x + 1 more tab')!.click())
    expect(bridge.window.moveTo).toHaveBeenCalledTimes(1)
    expect(bridge.window.closeSelf).not.toHaveBeenCalled()
    expect(tabNames(el)).not.toContain('a')
    expect(tabNames(el)).toContain('New tab')
  })

  it('S15: the only tab, with an empty right panel, closes the window through its real close; S16: with pages in the right panel the window stays', async () => {
    const { bridge, el } = await mount(withWindows(W2), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    openMoveTo(el, 0)
    await act(async () => item(el, 'x + 1 more tab')!.click())
    expect(bridge.window.moveTo).toHaveBeenCalledWith('w2', '/v/a.md', expect.anything())
    expect(bridge.window.closeSelf).toHaveBeenCalledTimes(1)
    act(() => root?.unmount())
    container?.remove()
    history.replaceState(null, '', '/')
    const right = await mount(withWindows(W2), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'], rightPanel: { open: true, width: 440, items: ['/v/c.md'], expanded: '/v/c.md' } })
    openMoveTo(right.el, 0)
    await act(async () => item(right.el, 'x + 1 more tab')!.click())
    expect(right.bridge.window.moveTo).toHaveBeenCalledTimes(1)
    expect(right.bridge.window.closeSelf).not.toHaveBeenCalled()
    expect(tabNames(right.el)).toEqual([])
  })

  it('S19: a refusal keeps the tab and says why; S20: a failed save moves nothing and says why', async () => {
    const { bridge, el } = await mount(withWindows(W2), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    bridge.window.moveTo.mockRejectedValueOnce(new Error('that window is closed or shows no vault of this page'))
    openMoveTo(el, 1)
    await act(async () => item(el, 'x + 1 more tab')!.click())
    expect(tabNames(el)).toEqual(['a', 'b'])
    expect(el.textContent).toContain("Can't move to that window: that window is closed or shows no vault of this page")
    vi.spyOn(continuity, 'flushRenamedPath').mockRejectedValueOnce(new Error('disk full'))
    openMoveTo(el, 1)
    await act(async () => item(el, 'x + 1 more tab')!.click())
    expect(bridge.window.moveTo).toHaveBeenCalledTimes(1)
    expect(tabNames(el)).toEqual(['a', 'b'])
    expect(el.textContent).toContain("Can't move to that window: disk full")
    expect(bridge.window.closeSelf).not.toHaveBeenCalled()
  })

  it('S17: from a page of the tab board, the tab leaves the board, and the board stays open', async () => {
    // This window's board alone ("Show all windows" off), so its pages are this window's tabs.
    const { bridge, el } = await mount({ ...withWindows(W2), tabCanvas: FOLDER_BOARD }, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!.click())
    const pages = () => [...el.querySelectorAll<HTMLElement>('.taboverview__page')]
    rightClick(pages().find((p) => p.querySelector('.taboverview__title')?.textContent === 'b'))
    act(() => item(el, 'Move to')?.click())
    await act(async () => item(el, 'x + 1 more tab')!.click())
    expect(bridge.window.moveTo).toHaveBeenCalledWith('w2', '/v/b.md', expect.anything())
    expect(el.querySelector('.taboverview')).not.toBeNull()
    expect(pages().map((p) => p.querySelector('.taboverview__title')?.textContent)).toEqual(['a'])
  })

  it('S8-S11, S14, D5: the target adds the moved tab at the end, active, a copy when the page is open, with its name and page view; the board closes', async () => {
    const { bridge, el, emitTakeTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!.click())
    expect(el.querySelector('.taboverview')).not.toBeNull()
    bridge.window.setIdentity.mockClear()
    await act(async () => emitTakeTab({ path: '/v/a.md', view: VIEW, name: 'Outline' }))
    expect(el.querySelector('.taboverview')).toBeNull()
    expect(tabNames(el)).toEqual(['a', 'b', 'Outline'])
    const moved = el.querySelectorAll<HTMLElement>('.tabbar__tab')[2].dataset.tab!
    expect(activeTab(el)).toBe(moved)
    expect(captured.editors.find((e) => e.startView !== undefined)).toMatchObject({ path: '/v/a.md', startView: VIEW })
    // Stored with the window, name and all (YAZ-3057): a reload keeps the moved tab.
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(expect.objectContaining({ tabStrip: [{ path: '/v/a.md' }, { path: '/v/b.md' }, { path: '/v/a.md', name: 'Outline', active: true }], file: '/v/a.md' }))
    // S9, S10: no name and no page view: a plain tab that opens fresh.
    captured.editors = []
    await act(async () => emitTakeTab({ path: '/v/c.md' }))
    expect(tabNames(el)).toEqual(['a', 'b', 'Outline', 'c'])
    expect(captured.editors.filter((e) => e.startView !== undefined)).toEqual([])
  })

  it('S12: a page of the target\'s right panel leaves the panel and becomes the new tab', async () => {
    const { bridge, emitTakeTab, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'], rightPanel: { open: true, width: 440, items: ['/v/c.md', '/v/d.md'], expanded: '/v/c.md' } })
    await act(async () => emitTakeTab({ path: '/v/c.md', name: 'Moved' }))
    expect(tabNames(el)).toEqual(['a', 'Moved'])
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(expect.objectContaining({ tabs: ['/v/a.md', '/v/c.md'], rightPanel: expect.objectContaining({ items: ['/v/d.md'] }) }))
  })
})

describe('App new windows carry the page view (YAZ-2951 D2, D5)', () => {
  const VIEW: PageView = { scrollTop: 420, zoomKey: 'l2 a:1', folds: ['abc:0', 'h:def:0'], magnification: 125 }
  const rightClick = (target: Element) =>
    act(() => void target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  /** The scroller of tab `index` in the strip, as the real editor draws it, answering for its page view. */
  const answerFor = (el: HTMLElement, index: number, view: PageView): (() => void) => {
    const tab = el.querySelectorAll<HTMLElement>('.tabbar__tab')[index]!.dataset.tab!
    const scroller = document.createElement('div')
    scroller.className = 'editor-host'
    el.querySelector(`.tabstack__layer[data-tab="${tab}"]`)!.appendChild(scroller)
    return registerPageView(scroller, () => view)
  }

  it('⌘⇧N (YAZ-3343, which replaced S11/S13): asks main for a new window with NO view and saves nothing first; a refusal says why', async () => {
    const { bridge, el, emitNewWindow } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const flush = vi.spyOn(continuity, 'flushRenamedPath')
    await act(async () => emitNewWindow())
    expect(bridge.window.duplicate).toHaveBeenCalledExactlyOnceWith()
    expect(flush).not.toHaveBeenCalled()
    bridge.window.duplicate.mockRejectedValueOnce(new Error('no room'))
    await act(async () => emitNewWindow())
    expect(el.textContent).toContain("Can't open a new window: no room")
  })

  it('⌘⇧N\'s new window (its first identity says it opens empty) boots on the blank tab with the caret in the search, the same vaults, no page', async () => {
    const { el } = await mount(withFolder(defaultAppState(), '/v', '/v/a.md'), { id: 'w2', root: '/v', file: null, tabs: [], startEmpty: true })
    expect([...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)).toEqual(['New tab'])
    expect(captured.sidebar?.root ?? '/v').toBe('/v')
  })

  it('"Move to new window" passes the page\'s view to main (D2, S16)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const off = answerFor(el, 0, VIEW)
    rightClick(el.querySelectorAll('.tabbar__tab')[0]!)
    await act(async () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')][0]!.click())
    expect(bridge.window.popOut).toHaveBeenCalledExactlyOnceWith('/v/a.md', { view: VIEW })
    off()
  })

  it('the boot tab of a new window starts with the view main gave it, when it shows that file; any other tab starts fresh (S12)', async () => {
    await mount(defaultAppState(), { id: 'w2', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], startView: { path: '/v/a.md', view: VIEW } })
    expect(captured.editors.find((e) => e.path === '/v/a.md')).toMatchObject({ startView: VIEW })
    expect(captured.editors.filter((e) => e.path !== '/v/a.md' && e.startView !== undefined)).toEqual([])
    act(() => root?.unmount())
    root = null
    captured.editors = []
    history.replaceState(null, '', '/') // the first window's `#/v/a.md` would win as the active tab
    // A view for another file than the active one (a link opened the window elsewhere) is not used.
    await mount(defaultAppState(), { id: 'w2', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md'], startView: { path: '/v/a.md', view: VIEW } })
    expect(captured.editors.filter((e) => e.startView !== undefined)).toEqual([])
  })

  it('the boot page view is read when the window mounts, not on each render of App', async () => {
    const read = vi.spyOn(storage, 'getStartView')
    const { el, emitNextTab } = await mount(defaultAppState(), { id: 'w2', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], startView: { path: '/v/a.md', view: VIEW } })
    const atMount = read.mock.calls.length
    expect(atMount).toBeGreaterThan(0)
    // ⌃Tab to the other tab renders App again.
    await act(async () => emitNextTab())
    expect(el.querySelector('.tabbar__tab--active')?.textContent).toContain('b')
    expect(read.mock.calls.length).toBe(atMount)
    read.mockRestore()
  })
})

describe('App Duplicate tab (YAZ-2940 D5–D7)', () => {
  const rightClick = (target: Element | undefined) =>
    act(() => void target?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  const duplicateItem = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((item) => item.textContent === 'Duplicate tab')
  const stripLabels = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeTab = (el: HTMLElement) => el.querySelector<HTMLElement>('.tabbar__tab:has([aria-selected="true"])')?.dataset.tab

  it('S1, D7, YAZ-2951 D1: from the strip, the copy opens right after its source and shows, and its editor starts with the source\'s page view; the copy is stored (YAZ-3057 D1)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const source = el.querySelector<HTMLElement>('.tabbar__tab')!.dataset.tab!
    // The source's scroller, as the real editor draws it inside its layer, answering for its page view.
    const scroller = document.createElement('div')
    scroller.className = 'editor-host'
    el.querySelector(`.tabstack__layer[data-tab="${source}"]`)!.appendChild(scroller)
    const view: PageView = { scrollTop: 420, zoomKey: 'l2 a:1', folds: ['abc:0', 'h:def:0'], magnification: 125 }
    const off = registerPageView(scroller, () => view)
    bridge.window.setIdentity.mockClear()
    rightClick(el.querySelector('.tabbar__tab')!)
    act(() => duplicateItem(el)!.click())
    expect(stripLabels(el)).toEqual(['a', 'a', 'b'])
    const copy = el.querySelectorAll<HTMLElement>('.tabbar__tab')[1].dataset.tab!
    expect(copy).not.toBe(source)
    expect(activeTab(el)).toBe(copy)
    expect(el.querySelector(`.tabstack__layer[data-tab="${copy}"]`)?.classList.contains('tabstack__layer--hidden')).toBe(false)
    expect(el.querySelector(`.tabstack__layer[data-tab="${source}"]`)?.classList.contains('tabstack__layer--hidden')).toBe(true)
    expect(captured.editors.find((e) => e.startView !== undefined)).toMatchObject({ path: '/v/a.md', startView: view })
    expect(bridge.window.setIdentity).toHaveBeenCalledExactlyOnceWith({ tabs: ['/v/a.md', '/v/b.md'], tabStrip: [{ path: '/v/a.md' }, { path: '/v/a.md', active: true }, { path: '/v/b.md' }], file: '/v/a.md', rightPanel: defaultRightPanelIdentity() })
    off()
  })

  it('S5: from a page of the tab board, the copy stands beside its source on the board, and the board stays open', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!.click())
    const pages = () => [...el.querySelectorAll<HTMLElement>('.taboverview__page')]
    rightClick(pages().find((p) => p.querySelector('.taboverview__title')?.textContent === 'b'))
    await act(async () => duplicateItem(el)!.click())
    expect(el.querySelector('.taboverview')).not.toBeNull()
    expect(pages().map((p) => p.querySelector('.taboverview__title')?.textContent)).toEqual(['a', 'b', 'b'])
    expect(stripLabels(el)).toEqual(['a', 'b', 'b'])
    expect(activeTab(el)).toBe(pages()[2].dataset.tab)
    // The next trip to a page still closes it.
    await act(async () => pages()[0].click())
    expect(el.querySelector('.taboverview')).toBeNull()
  })
})

describe('App Show in sidebar request ownership (YAZ-1023)', () => {
  const rightClick = (target: Element) =>
    act(() => void target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  const showInSidebar = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((item) => item.textContent === 'Show in sidebar')

  it('opens a collapsed sidebar on the captured lens and targets an inactive tab without activating it', async () => {
    const { bridge, el } = await mount(
      defaultAppState(),
      { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'], sidebarCollapsed: true, sidebarLens: 'files' },
    )
    rightClick(el.querySelectorAll('.tabbar__tab')[1]!)
    act(() => showInSidebar(el)?.click())
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toEqual({ id: 1, path: '/v/b.md' })
    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('a')
  })

  it('gives repeated requests for the same path a new identity', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const tab = el.querySelector('.tabbar__tab')!
    rightClick(tab)
    act(() => showInSidebar(el)?.click())
    expect(captured.sidebar?.revealRequest?.id).toBe(1)
    rightClick(tab)
    act(() => showInSidebar(el)?.click())
    expect(captured.sidebar?.revealRequest).toEqual({ id: 2, path: '/v/a.md' })
  })

  it('the sidebar’s Reveal-in-Files request flips the lens to FILES and issues a reveal request, ids shared with the tab menu (YAZ-1491)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    expect(captured.sidebar?.lens).toBe('favorites') // the fixture's lens: the row was chosen from Favorites
    act(() => captured.sidebar?.onRevealInFiles?.('/v/sub'))
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toEqual({ id: 1, path: '/v/sub' })
    // The tab menu's next gesture continues the SAME counter — one reveal channel, not two.
    rightClick(el.querySelector('.tabbar__tab')!)
    act(() => showInSidebar(el)?.click())
    expect(captured.sidebar?.revealRequest).toEqual({ id: 2, path: '/v/a.md' })
  })

  it('Enter on a folder of the search tree, and Shift+Enter on a row, ask with `focus`: the request says so, and one from a menu does not (YAZ-2662 D1, D8, S12)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => captured.sidebar?.onLensChange('search'))
    act(() => captured.sidebar?.onRevealInFiles?.('/v/sub', true))
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toEqual({ id: 1, path: '/v/sub', focus: true })
    // S12: "Show in sidebar" — of a row, and of a tab — asks for the row alone.
    act(() => captured.sidebar?.onRevealInFiles?.('/v/sub'))
    expect(captured.sidebar?.revealRequest).toStrictEqual({ id: 2, path: '/v/sub', focus: undefined })
    rightClick(el.querySelector('.tabbar__tab')!)
    act(() => showInSidebar(el)?.click())
    expect(captured.sidebar?.revealRequest).toStrictEqual({ id: 3, path: '/v/a.md' })
    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('a') // no tab opened
  })

  it('consumes handled work without replaying it after collapse/reopen, while later gestures keep monotonic IDs', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    rightClick(el.querySelector('.tabbar__tab')!)
    act(() => showInSidebar(el)?.click())
    expect(captured.sidebar?.revealRequest?.id).toBe(1)
    act(() => captured.sidebar?.onRevealConsumed?.(1))
    expect(captured.sidebar?.revealRequest).toBeNull()

    act(() => captured.sidebar?.onCollapse())
    act(() => el.querySelector<HTMLButtonElement>('.tabbar-nav__btn[aria-label="Show sidebar"]')?.click())
    expect(captured.sidebar?.revealRequest).toBeNull()

    rightClick(el.querySelector('.tabbar__tab')!)
    act(() => showInSidebar(el)?.click())
    expect(captured.sidebar?.revealRequest?.id).toBe(2)
  })
})

/**
 * ⌘N and ⌘D (YAZ-3556 D1–D9): the New… box on "Default location for new pages", whose ⏎ shows Files and asks the Sidebar
 * for the name field; the jump to `settings.goTo` for each kind of place, and a path the vault does not have. The
 * Welcome window has no vault: both keys do nothing there. Each test has a vault of its own: the tree feed keeps a tree per root.
 */
describe('App ⌘N New… box and ⌘D Show in sidebar (YAZ-3556)', () => {
  let n = 0
  const page = (path: string): TreeNode => ({ type: 'file', name: path.slice(path.lastIndexOf('/') + 1), path, size: 1, mtime: 1, kind: 'markdown' })
  const folder = (path: string, children: TreeNode[]): TreeNode => ({ type: 'dir', name: path.slice(path.lastIndexOf('/') + 1), path, children })
  /** A fresh vault holding Projects/plan.md, the window on it with the sidebar hidden, and the settings given. */
  /**
   * YAZ-5486: a default folder is the VAULT's (`new-places.json` › newPage); the app's own vault-relative folder is no
   * vault's, so these windows read it from the vault's file.
   */
  const mountWith = async (settings: Partial<AppState['settings']>) => {
    const v = `/goto-${++n}`
    const { newPageLocation, newPageFolder, ...app } = settings
    const vaultPlaces = newPageLocation === undefined ? null : { version: 1, places: [null, null, null], newPage: { location: newPageLocation, folder: newPageFolder ?? '' } }
    const m = await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, ...app } }, { id: 'w1', root: v, file: null, tabs: [], sidebarCollapsed: true, sidebarLens: 'favorites' }, {}, (b) => {
      b.bridge.tree.mockImplementation(async (root: string) => ({ root, tree: [folder(`${v}/Projects`, [page(`${v}/Projects/plan.md`)])], generatedAt: 1 }))
      b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === VAULT_SETTINGS_FILE && vaultPlaces !== null ? { version: 1, newPlaces: vaultPlaces } : null))
    })
    return { ...m, v }
  }
  const settle = () => act(async () => {})

  it('the Welcome window: neither key does anything', async () => {
    const { el, emitNewItem, emitGoTo } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    act(() => emitNewItem())
    act(() => emitGoTo())
    await settle()
    expect(el.querySelector('.new-item')).toBeNull()
    expect(el.querySelector('[data-sidebar]')).toBeNull()
    expect(el.querySelector('.link-notice')).toBeNull()
  })

  it('⌘N opens the box on the default folder; ⏎ shows the hidden sidebar on Files and asks for the name field there, one request per box', async () => {
    const { el, bridge, v, emitNewItem } = await mountWith({ newPageLocation: 'folder', newPageFolder: 'Projects' })
    act(() => emitNewItem())
    await settle()
    expect(el.querySelector('.new-item__place')?.textContent).toBe('Projects')
    expect(el.querySelector('.new-item__tile[aria-checked="true"]')?.textContent).toBe('Page')
    act(() => void el.querySelector('.new-item')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
    // ⏎ moves to the place row, ⏎ there makes it (YAZ-4252).
    act(() => void el.querySelector('.new-item')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    act(() => void el.querySelector('.new-item')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(el.querySelector('.new-item')).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    expect(captured.sidebar?.lens).toBe('files')
    // The name field starts with "New item name starts with" (YAZ-4246): the Dated page's MM_DD- by default.
    expect(captured.sidebar?.createRequest).toEqual({ id: 1, kind: 'drawing', dir: `${v}/Projects`, seed: expect.stringMatching(/^\d{2}_\d{2}- $/) })
    act(() => captured.sidebar?.onCreateConsumed?.(1))
    expect(captured.sidebar?.createRequest).toBeNull()
    // The box opens again on Page (D7).
    act(() => emitNewItem())
    await settle()
    expect(el.querySelector('.new-item__tile[aria-checked="true"]')?.textContent).toBe('Page')
  })

  it('⌘N › Folder: ⏎ asks the sidebar for the folder name field with the name template (YAZ-4252)', async () => {
    const { el, v, emitNewItem } = await mountWith({ newPageLocation: 'folder', newPageFolder: 'Projects', newPageTitleTemplate: 'Plan {MM}- ' })
    act(() => emitNewItem())
    await settle()
    const key = (k: string) => act(() => void el.querySelector('.new-item')?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))
    for (let i = 0; i < 3; i++) key('ArrowRight')
    expect(el.querySelector('.new-item__tile[aria-checked="true"]')?.textContent).toBe('Folder')
    key('Enter')
    key('Enter')
    expect(captured.sidebar?.createRequest).toEqual({ id: 1, kind: 'dir', dir: `${v}/Projects`, seed: expect.stringMatching(/^Plan \d{2}- $/) })
  })

  it('⌘N with a default folder the vault does not have: the box shows the vault folder and says so (D3)', async () => {
    const { el, emitNewItem } = await mountWith({ newPageLocation: 'folder', newPageFolder: 'Inbox' })
    act(() => emitNewItem())
    await settle()
    expect(el.querySelector('.new-item .confirm__status')?.textContent).toMatch(/“Inbox” is not in this vault/)
  })

  it('⌘D on a tab shows the hidden sidebar on that tab', async () => {
    const { bridge, emitGoTo } = await mountWith({ goTo: { kind: 'tab', tab: 'recents' } })
    act(() => emitGoTo())
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    expect(captured.sidebar?.lens).toBe('recents')
  })

  it('⌘D on a folder shows it in Files, with the keyboard on its row', async () => {
    const { v, emitGoTo } = await mountWith({ goTo: { kind: 'folder', path: 'Projects' } })
    act(() => emitGoTo())
    await settle()
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toEqual({ id: 1, path: `${v}/Projects`, focus: true })
  })

  it('⌘D on a file opens it as a sidebar click does and shows its row', async () => {
    const { el, v, emitGoTo } = await mountWith({ goTo: { kind: 'file', path: 'Projects/plan.md' } })
    act(() => emitGoTo())
    await settle()
    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('plan')
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toEqual({ id: 1, path: `${v}/Projects/plan.md`, focus: false })
  })

  it('⌘D on a path the vault does not have says so, and shows nothing', async () => {
    const { el, emitGoTo } = await mountWith({ goTo: { kind: 'folder', path: 'Gone' } })
    act(() => emitGoTo())
    await settle()
    expect(el.querySelector('.link-notice__text')?.textContent).toMatch(/Can't go to "Gone": no such folder in/)
    expect(visibleSidebar(el)).toBeNull()
  })
})

describe('App ⌘-click on the daily page button (YAZ-3776)', () => {
  let n = 0
  const page = (path: string): TreeNode => ({ type: 'file', name: path.slice(path.lastIndexOf('/') + 1), path, size: 1, mtime: 1, kind: 'markdown' })
  /** Today's name at the press, as App reads it: a run across midnight still agrees. */
  const today = () => dailyPageName(DEFAULT_SETTINGS.dailyPageFormat, new Date()).trim()
  /** A vault without IDs: plan.md and garden.md in two tabs, plan.md in front, the sidebar on Recents, and a Daily folder that holds what was made. */
  const mountDaily = async () => {
    const v = `/daily-${++n}`
    const files: Record<string, { content: string; mtime: number }> = {}
    const m = await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, dailyPages: true, dailyPageFolder: 'Daily' } }, { id: 'w1', root: v, file: `${v}/Projects/plan.md`, tabs: [`${v}/Projects/plan.md`, `${v}/Projects/garden.md`], sidebarLens: 'recents' }, files, (b) => {
      b.bridge.index.mockImplementation(async (root: string) => ({ root, records: [], folders: [], generatedAt: 1, ids: false }))
      b.bridge.tree.mockImplementation(async (root: string) => ({
        root,
        tree: [
          { type: 'dir', name: 'Daily', path: `${v}/Daily`, children: Object.keys(files).filter((path) => path.startsWith(`${v}/Daily/`)).map(page) },
          { type: 'dir', name: 'Projects', path: `${v}/Projects`, children: [page(`${v}/Projects/garden.md`), page(`${v}/Projects/plan.md`)] },
        ],
        generatedAt: 1,
      }))
    })
    return { ...m, v, files }
  }
  const press = async (background: boolean) => {
    act(() => captured.sidebar?.onOpenDailyPage?.(background))
    await act(async () => {})
    await act(async () => {})
  }
  const tabs = (el: HTMLElement) => [...el.querySelectorAll('[role="tab"]')].map((tab) => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? '*' : ''}`)

  it('makes today\'s page and opens it in a background tab next to the current one (YAZ-3808 D3): the tab in front and the sidebar stay; a second ⌘-click adds nothing (D1, D2)', async () => {
    const { el, v, files, bridge } = await mountDaily()
    expect(tabs(el)).toEqual(['plan*', 'garden'])
    await press(true)
    expect(Object.keys(files)).toEqual([`${v}/Daily/${today()}.md`])
    expect(tabs(el)).toEqual(['plan*', today(), 'garden'])
    expect(captured.sidebar?.lens).toBe('recents')
    expect(captured.sidebar?.revealRequest ?? null).toBeNull()
    await press(true)
    expect(bridge.makeDailyPage).toHaveBeenCalledTimes(1)
    expect(tabs(el)).toEqual(['plan*', today(), 'garden'])
  })

  it('a plain click still opens the page in front and shows its row in Files', async () => {
    const { el, v } = await mountDaily()
    await press(false)
    // The open tabs are kept ones, so the page comes in a tab of its own, in front.
    expect(tabs(el)).toEqual(['plan', `${today()}*`, 'garden'])
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toEqual({ id: 1, path: `${v}/Daily/${today()}.md`, focus: false })
  })

  it('YAZ-6503: a ?open=today launcher opens today\'s daily page without expanding a collapsed sidebar or revealing in Files', async () => {
    const v = `/daily-${++n}`
    const dailyPath = `${v}/Daily/${today()}.md`
    const files: Record<string, { content: string; mtime: number }> = { [dailyPath]: { content: '# Today\n', mtime: 1 } }
    const { el, bridge, emitOpenTarget } = await mount(
      { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, dailyPages: true, dailyPageFolder: 'Daily' } },
      { id: 'w1', root: v, file: `${v}/Projects/plan.md`, tabs: [`${v}/Projects/plan.md`], sidebarCollapsed: true, sidebarLens: 'recents' },
      files,
      (b) => {
        b.bridge.index.mockImplementation(async (root: string) => ({ root, records: [], folders: [], generatedAt: 1, ids: false }))
        b.bridge.tree.mockImplementation(async (root: string) => ({
          root,
          tree: [
            { type: 'dir', name: 'Daily', path: `${v}/Daily`, children: [page(dailyPath)] },
            { type: 'dir', name: 'Projects', path: `${v}/Projects`, children: [page(`${v}/Projects/plan.md`)] },
          ],
          generatedAt: 1,
        }))
      },
    )
    expect(visibleSidebar(el)).toBeNull()
    act(() => emitOpenTarget({ root: v, target: 'today' }))
    await act(async () => {})
    await act(async () => {})
    expect(tabs(el)).toEqual(['plan', `${today()}*`])
    // Sidebar stays collapsed and never switches to Files or requests a reveal.
    expect(visibleSidebar(el)).toBeNull()
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ sidebarCollapsed: false }))
    expect(captured.sidebar?.lens).toBe('recents')
    expect(captured.sidebar?.revealRequest ?? null).toBeNull()
  })

  it('YAZ-6503: a ?open=today launcher when today\'s daily note is already active keeps an open sidebar on its current tab with no reveal jump', async () => {
    const v = `/daily-${++n}`
    const dailyPath = `${v}/Daily/${today()}.md`
    const files: Record<string, { content: string; mtime: number }> = { [dailyPath]: { content: '# Today\n', mtime: 1 } }
    const { el, emitOpenTarget } = await mount(
      { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, dailyPages: true, dailyPageFolder: 'Daily' } },
      { id: 'w1', root: v, file: dailyPath, tabs: [dailyPath, `${v}/Projects/plan.md`], sidebarCollapsed: false, sidebarLens: 'recents' },
      files,
      (b) => {
        b.bridge.index.mockImplementation(async (root: string) => ({ root, records: [], folders: [], generatedAt: 1, ids: false }))
        b.bridge.tree.mockImplementation(async (root: string) => ({
          root,
          tree: [
            { type: 'dir', name: 'Daily', path: `${v}/Daily`, children: [page(dailyPath)] },
            { type: 'dir', name: 'Projects', path: `${v}/Projects`, children: [page(`${v}/Projects/plan.md`)] },
          ],
          generatedAt: 1,
        }))
      },
    )
    expect(tabs(el)).toEqual([`${today()}*`, 'plan'])
    expect(captured.sidebar?.lens).toBe('recents')
    act(() => emitOpenTarget({ root: v, target: 'today' }))
    await act(async () => {})
    await act(async () => {})
    expect(tabs(el)).toEqual([`${today()}*`, 'plan'])
    expect(captured.sidebar?.lens).toBe('recents')
    expect(captured.sidebar?.revealRequest ?? null).toBeNull()
  })

  it('YAZ-4985: in a read-only vault today\'s page is a New page, so it asks first; Cancel makes nothing, "Unlock for 10 minutes" makes it', async () => {
    const { el, v, files, bridge } = await mountDaily()
    bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
    await act(async () => (bridge.vaultConfig.onChange.mock.calls as unknown as [(c: { root: string; name: string }) => void][]).forEach(([listener]) => listener({ root: v, name: 'read-only.json' })))
    await act(async () => {})
    const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)
    await press(false)
    expect(el.querySelector('#confirm-read-only-vault-text')).not.toBeNull()
    await act(async () => button('Cancel')?.click())
    await act(async () => {})
    expect(bridge.makeDailyPage).not.toHaveBeenCalled()
    await press(false)
    await act(async () => button('Unlock for 10 minutes')?.click())
    await act(async () => {})
    await act(async () => {})
    expect(Object.keys(files)).toEqual([`${v}/Daily/${today()}.md`])
  })
})

describe('App settings dialog (YAZ-1679)', () => {
  it('Yaseen Docs › Settings… (⌘,) mounts the ONE dialog, and its × unmounts it', async () => {
    const { el, emitSettings } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(el.querySelector('.settings-dialog')).toBeNull()
    // Async: the lazy dialog chunk and its own reads settle inside act (YAZ-3044 A36, YAZ-6008 D3).
    await act(async () => emitSettings())
    await vi.waitFor(() => expect(el.querySelector('.settings-dialog')).not.toBeNull())
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Close settings"]')?.click())
    expect(el.querySelector('.settings-dialog')).toBeNull()
  })
})

describe('App "What\'s new" sheet (YAZ-2976 D4, D5, D8)', () => {
  /** The lazy chunk lands on a later tick than the click: settle until the sheet is in (or give up after 2 s — a loaded CI runner took more than 100 ms to import it), then let its pages read answer. */
  const settle = async (el: HTMLElement) => {
    for (let i = 0; i < 400 && el.querySelector('.whats-new') === null; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    await act(async () => {}) // and its pages read answers
  }

  it('Help › What\'s New… and the pill open the ONE lazy sheet; closing it leaves the pill\'s state (S19)', async () => {
    const ready = { kind: 'ready' as const, version: '1.0.13' }
    const { el, emitWhatsNew } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, {}, (b) => b.bridge.update.state.mockResolvedValue(ready))
    await act(async () => {})
    expect(captured.sidebar?.update).toEqual(ready)
    expect(el.querySelector('.whats-new')).toBeNull()

    act(() => emitWhatsNew())
    await settle(el)
    expect([...el.querySelectorAll('.whats-new__actions button')].map((b) => b.textContent)).toEqual(['Later', 'Restart to update'])
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.whats-new__actions button')][0].click())
    expect(el.querySelector('.whats-new')).toBeNull()
    expect(captured.sidebar?.update).toEqual(ready)

    act(() => captured.sidebar?.onOpenWhatsNew())
    await settle(el)
    expect(el.querySelector('.whats-new')).not.toBeNull()
  })

  it('the Welcome window has no sidebar and no pill, but menu:whats-new (Help › What\'s New…, or Check for Updates… with an update) opens the sheet with its button (S6)', async () => {
    const manual = { kind: 'manual' as const, version: '1.0.13' }
    const { el, emitWhatsNew } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] }, {}, (b) => b.bridge.update.state.mockResolvedValue(manual))
    await act(async () => {})
    expect([el.querySelector('.welcome'), el.querySelector('.update-pill')]).toEqual([expect.anything(), null])
    act(() => emitWhatsNew())
    await settle(el)
    expect([...el.querySelectorAll('.whats-new__actions button')].map((b) => b.textContent)).toEqual(['Later', 'Download'])
  })
})

describe('App ⌘⇧F explore (YAZ-2571)', () => {
  /** The stack is its own chunk, and a layer leaves after its 100 ms motion: wait for the DOM to say so, 3 s at most. */
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 300 && !done(); i++) await act(async () => await new Promise((r) => setTimeout(r, 10)))
    expect(done()).toBe(true)
  }
  const esc = () => act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  it('File › Explore Vault… mounts the stack (its own chunk) with the caret in its search; Esc closes one layer, then the stack', async () => {
    const { el, emitExplore } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    expect(el.querySelector('.explore')).toBeNull()
    act(() => emitExplore())
    await until(() => el.querySelector('.explore') !== null)
    const stack = el.querySelector<HTMLElement>('.explore') as HTMLElement
    expect(stack.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(stack.querySelector('.explore__input'))
    expect(stack.querySelectorAll('.explore__layer')).toHaveLength(1)
    esc()
    expect(el.querySelector('.explore')).toBeNull()
  })

  it('YAZ-4994 decision: the Explore key again, with layers open, adds a NEW search on top; it never closes Explore', async () => {
    const { el, emitExplore } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => emitExplore())
    await until(() => el.querySelector('.explore') !== null)
    expect(el.querySelectorAll('.explore__layer')).toHaveLength(1)
    act(() => emitExplore())
    expect(el.querySelector('.explore')).not.toBeNull()
    expect(el.querySelectorAll('.explore__layer')).toHaveLength(2)
    expect(el.querySelectorAll('.explore__input')).toHaveLength(2)
    expect(document.activeElement).toBe(el.querySelectorAll('.explore__input')[1])
    // Esc goes back one layer: the first search is still there.
    esc()
    await until(() => el.querySelectorAll('.explore__layer').length === 1)
    expect(document.activeElement).toBe(el.querySelector('.explore__input'))
  })

  it('⌘K with the stack open closes the whole stack first, then runs its sidebar search (Yaseen: "⌘K keeps its sidebar search"); the keyboard is not given back', async () => {
    const { el, emitExplore, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => emitExplore())
    await until(() => el.querySelector('.explore') !== null)
    act(() => emitSearch())
    expect(el.querySelector('.explore')).toBeNull()
    expect(captured.sidebar?.lens).toBe('search')
    expect(captured.sidebar?.pendingSearchFocus).toBe(true)
    // Not back in the page: the sidebar's search bar is asked for the caret instead.
    expect(document.activeElement?.closest('.milkdown')).toBeNull()
  })
})

describe('App ⌘K search (D4, YAZ-804)', () => {
  it('from a collapsed sidebar it un-collapses through the global setting and mounts the sidebar with the focus flag already true', async () => {
    const { bridge, el, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true })
    expect(visibleSidebar(el)).toBeNull()
    act(() => emitSearch())
    expect(visibleSidebar(el)).not.toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    expect(captured.sidebar?.pendingSearchFocus).toBe(true)
    expect(captured.sidebar?.lens).toBe('search') // S3 (YAZ-2638): the sidebar shows first, and it mounts on the Search tab
  })

  it('YAZ-2663 D10: a new tab asks for a NEW search — the bar is emptied — and ⌘K does not', async () => {
    const { emitSearch, emitNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => emitSearch())
    expect([captured.sidebar?.pendingSearchFocus, captured.sidebar?.pendingSearchClear]).toEqual([true, false])
    act(() => captured.sidebar?.onSearchFocusHandled())
    act(() => emitNewTab())
    expect([captured.sidebar?.pendingSearchFocus, captured.sidebar?.pendingSearchClear]).toEqual([true, true])
    act(() => captured.sidebar?.onSearchFocusHandled())
    expect([captured.sidebar?.pendingSearchFocus, captured.sidebar?.pendingSearchClear]).toEqual([false, false])
  })

  it('with the sidebar already open it shows the Search tab and raises the focus flag (YAZ-2638 S2)', async () => {
    const { bridge, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(captured.sidebar?.pendingSearchFocus).toBe(false)
    act(() => emitSearch())
    expect(captured.sidebar?.lens).toBe('search')
    expect(captured.sidebar?.pendingSearchFocus).toBe(true)
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ sidebarCollapsed: false })
  })

  it('S15 (YAZ-2638): the Search tab is never stored — ⌘K and a click on the tab show it, `storage.setSidebarLens` never gets `search`, and the stored lens is the last lens', async () => {
    const setLens = vi.spyOn(storage, 'setSidebarLens')
    const { bridge, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => emitSearch())
    expect(captured.sidebar?.lens).toBe('search')
    expect(storage.getSidebarLens()).toBe('favorites') // the fixture's lens: what a window that starts again opens on
    // Esc in the bar: the sidebar asks for the lens the window last showed.
    act(() => captured.sidebar?.onLensChange(storage.getSidebarLens()))
    expect(captured.sidebar?.lens).toBe('favorites')
    act(() => captured.sidebar?.onLensChange('files'))
    // S5: a click on the Search tab.
    act(() => captured.sidebar?.onLensChange('search'))
    expect(captured.sidebar?.lens).toBe('search')
    expect(storage.getSidebarLens()).toBe('files')
    expect(setLens.mock.calls).toEqual([['files']]) // the Esc asked for the lens that is stored: nothing to write
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ sidebarLens: 'search' }))
  })

  it('S4, S5 (YAZ-2638): a click on the Search tab asks for the caret as ⌘K does — `onLensChange(\'search\')` raises the focus flag, also while the Search tab shows', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['favorites', false])
    act(() => captured.sidebar?.onLensChange('search'))
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])
    act(() => captured.sidebar?.onSearchFocusHandled()) // the bar took the caret
    expect(captured.sidebar?.pendingSearchFocus).toBe(false)
    // The Search tab shows already: the click asks again.
    act(() => captured.sidebar?.onLensChange('search'))
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])
    act(() => captured.sidebar?.onSearchFocusHandled())
    // A lens asks for no caret.
    act(() => captured.sidebar?.onLensChange('files'))
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['files', false])
  })

  it('YAZ-4994: the search key toggles: again, with the keyboard in the search, the sidebar is as the key found it and the page has the keyboard', async () => {
    const { el, bridge, emitSearch, emitToggleSidebar } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true })
    const page = document.createElement('button')
    el.appendChild(page)
    page.focus()
    act(() => emitSearch())
    expect(captured.sidebar?.lens).toBe('search')
    // The search bar takes the keyboard (the stub's own box stands in for it).
    const bar = el.querySelector<HTMLElement>('[data-sidebar]') as HTMLElement
    bar.tabIndex = -1
    bar.focus()
    act(() => emitSearch())
    expect(visibleSidebar(el)).toBeNull() // the key opened the sidebar: it closes again
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith({ sidebarCollapsed: true })
    expect(document.activeElement).toBe(page)
    act(() => emitToggleSidebar())
    expect(captured.sidebar?.lens).toBe('favorites') // the lens the window last showed
  })

  it('YAZ-4994: from an open sidebar the second press keeps the sidebar and shows its lens again; with the keyboard out of the sidebar the key goes back INTO the search', async () => {
    const { el, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarLens: 'files' })
    const page = document.createElement('button')
    el.appendChild(page)
    page.focus()
    act(() => emitSearch())
    act(() => captured.sidebar?.onSearchFocusHandled())
    // The keyboard went back to the page (a click in it): the Search tab shows, and the key asks for the bar again.
    act(() => emitSearch())
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])
    const bar = el.querySelector<HTMLElement>('[data-sidebar]') as HTMLElement
    bar.tabIndex = -1
    bar.focus()
    act(() => emitSearch())
    expect(captured.sidebar?.lens).toBe('files')
    expect(el.querySelector('[data-sidebar]')).not.toBeNull()
    expect(document.activeElement).toBe(page)
  })

  it('YAZ-4995, Yaseen\'s example: ⌘K opens the search → Esc shows the files → Esc closes the sidebar; another Esc never opens it', async () => {
    const { el, bridge, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarLens: 'files' })
    const esc = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      act(() => void (document.activeElement ?? document.body).dispatchEvent(event))
      return event
    }
    act(() => emitSearch())
    expect(captured.sidebar?.lens).toBe('search')
    // The keyboard in the sidebar (the stub's box stands in for its search and its rows).
    const aside = el.querySelector<HTMLElement>('[data-sidebar]') as HTMLElement
    aside.tabIndex = -1
    aside.focus()
    expect(esc().defaultPrevented).toBe(true)
    expect(captured.sidebar?.lens).toBe('files')
    expect(visibleSidebar(el)).not.toBeNull()
    expect(esc().defaultPrevented).toBe(true)
    expect(visibleSidebar(el)).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith({ sidebarCollapsed: true })
    expect(esc().defaultPrevented).toBe(false)
    expect(visibleSidebar(el)).toBeNull()
  })

  it('YAZ-4995: Esc with the caret in the page text, or with a menu open, does not close the sidebar', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarLens: 'files' })
    const text = document.createElement('div')
    text.setAttribute('contenteditable', 'true')
    el.appendChild(text)
    text.focus()
    act(() => void text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(visibleSidebar(el)).not.toBeNull()
    // A menu that closes on the window's Esc: this Esc is the menu's.
    text.remove()
    const menu = document.createElement('div')
    menu.className = 'ctx-menu'
    document.body.appendChild(menu)
    act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(visibleSidebar(el)).not.toBeNull()
    menu.remove()
    act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(visibleSidebar(el)).toBeNull()
  })

  it('YAZ-6492: Esc closes an overlay Right Panel before the left sidebar (from page or inside Right Panel, and even if sidebar is closed); docked Right Panel stays open', async () => {
    // Narrow window -> right panel opens in overlay mode
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 })
    const { el } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      rightPanel: { open: true, width: 440, items: ['/v/b.md'], expanded: '/v/b.md' },
    })
    expect(el.querySelector('.right-panel--overlay')).not.toBeNull()
    expect(visibleSidebar(el)).not.toBeNull()

    // Focus inside the overlay Right Panel -> 1st Esc closes ONLY the overlay Right Panel (no double-trigger to sidebar)
    const rightHide = el.querySelector<HTMLButtonElement>('.right-panel__hide')!
    rightHide.focus()
    act(() => void rightHide.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(el.querySelector('.right-panel--overlay')).toBeNull()
    expect(visibleSidebar(el)).not.toBeNull()

    // Reopen Right Panel (overlay), focus in main document -> 1st Esc closes overlay Right Panel, 2nd Esc closes left sidebar
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Show right panel"]')?.click())
    expect(el.querySelector('.right-panel--overlay')).not.toBeNull()
    const instance = document.createElement('div')
    instance.className = 'editor-instance'
    const pm = document.createElement('div')
    pm.className = 'ProseMirror'
    pm.setAttribute('contenteditable', 'true')
    pm.tabIndex = -1
    pm.textContent = 'hello'
    instance.appendChild(pm)
    el.appendChild(instance)
    pm.focus()

    act(() => void pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(el.querySelector('.right-panel--overlay')).toBeNull()
    expect(visibleSidebar(el)).not.toBeNull()

    act(() => void pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(visibleSidebar(el)).toBeNull()
    expect(document.activeElement).toBe(pm)

    // With left sidebar already closed, reopen Right Panel (narrow enough to overlay: 440 + 360 = 800 > 700) -> Esc still closes it
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 700 })
    act(() => void window.dispatchEvent(new Event('resize')))
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Show right panel"]')?.click())
    expect(el.querySelector('.right-panel--overlay')).not.toBeNull()
    act(() => void pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(el.querySelector('.right-panel--overlay')).toBeNull()

    // Wide window -> docked Right Panel is NOT closed by Esc; Esc closes sidebar instead
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 })
    act(() => void window.dispatchEvent(new Event('resize')))
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Show right panel"]')?.click())
    expect(el.querySelector('[aria-label="Right panel"]')).not.toBeNull()
    expect(el.querySelector('.right-panel--overlay')).toBeNull()
    act(() => void pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(el.querySelector('[aria-label="Right panel"]')).not.toBeNull()
    instance.remove()
  })

  it('YAZ-6492: Esc from a Markdown or Monaco editor closes the sidebar in 1 press even when sidebar is on Search, keeping focus and selection intact', async () => {
    const { el, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarLens: 'files' })
    act(() => emitSearch())
    expect(captured.sidebar?.lens).toBe('search')

    const instance = document.createElement('div')
    instance.className = 'editor-instance'
    const pm = document.createElement('div')
    pm.className = 'ProseMirror'
    pm.setAttribute('contenteditable', 'true')
    pm.tabIndex = -1
    pm.textContent = 'selected words'
    instance.appendChild(pm)
    el.appendChild(instance)
    pm.focus()
    const range = document.createRange()
    range.setStart(pm.firstChild!, 0)
    range.setEnd(pm.firstChild!, 8)
    const sel = document.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    act(() => void pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(visibleSidebar(el)).toBeNull()
    expect(document.activeElement).toBe(pm)
    expect(sel.toString()).toBe('selected')
    instance.remove()
    sel.removeAllRanges()
  })

  it('S16 (YAZ-2638): a switch to a different vault from the Search tab lands on Files (YAZ-1846), on a sidebar of its own key — so the text is gone', async () => {
    const { el, emitSearch } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => emitSearch())
    expect([captured.sidebar?.lens, el.querySelector('[data-sidebar]')?.getAttribute('data-root')]).toEqual(['search', '/v'])
    // The vault menu's "Open in this window" (YAZ-1798): the one in-place switch of a window that has a vault.
    await act(async () => void (await captured.sidebar?.onOpenVaultHere('/w')))
    expect([captured.sidebar?.lens, el.querySelector('[data-sidebar]')?.getAttribute('data-root')]).toEqual(['files', '/w'])
  })
})

describe('App ⌘O vault switcher (YAZ-1767 D8)', () => {
  it('from a collapsed sidebar it un-collapses first (the ⌘K handshake) and mounts the sidebar with a request pending', async () => {
    const { bridge, el, emitSwitchVault } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true })
    expect(visibleSidebar(el)).toBeNull()
    act(() => emitSwitchVault())
    expect(visibleSidebar(el)).not.toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    expect(captured.sidebar?.switcherOpenRequest).toBe(1)
  })

  it('with the sidebar open each ⌘O bumps the counter; the sidebar starts at 0', async () => {
    const { bridge, emitSwitchVault } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(captured.sidebar?.switcherOpenRequest).toBe(0)
    act(() => emitSwitchVault())
    expect(captured.sidebar?.switcherOpenRequest).toBe(1)
    act(() => emitSwitchVault())
    expect(captured.sidebar?.switcherOpenRequest).toBe(2)
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ sidebarCollapsed: false })
  })

  it('a request is pinned to the root it was made on: after an in-place root change (the vault folder moved) the remounted sidebar reads 0', async () => {
    const { emitSwitchVault, emitFileRenamed } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => emitSwitchVault())
    expect(captured.sidebar?.switcherOpenRequest).toBe(1)
    await act(async () => emitFileRenamed('/v', '/w', 'dir'))
    expect(captured.sidebar?.root).toBe('/w')
    expect(captured.sidebar?.switcherOpenRequest).toBe(0)
    // A fresh request on the new root counts again.
    act(() => emitSwitchVault())
    expect(captured.sidebar?.switcherOpenRequest).toBe(2)
  })

  it('a reorder of the vaults mounts no sidebar again, so it changes no request: the panel that was asked is not toggled (YAZ-2631 D5)', async () => {
    const { emitSwitchVault } = await mount(defaultAppState(), { id: 'w1', root: '/v', roots: ['/v', '/w'], file: null, tabs: [] })
    act(() => emitSwitchVault())
    expect(captured.sidebar?.switcherOpenRequest).toBe(1)
    for (const order of [['/w', '/v'], ['/v', '/w']]) {
      act(() => captured.sidebar?.onReorderVaults(order))
      expect(captured.sidebar?.switcherOpenRequest).toBe(1)
    }
    act(() => emitSwitchVault())
    expect(captured.sidebar?.switcherOpenRequest).toBe(2)
  })

  it('on Welcome (no root) it is a no-op — nothing to switch from', async () => {
    const { bridge, el, emitSwitchVault } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    act(() => emitSwitchVault())
    expect(el.querySelector('[data-sidebar]')).toBeNull()
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ sidebarCollapsed: false })
  })
})

describe('App tabs (I2, GRO-2234)', () => {
  /** The strip's labels left→right. */
  const stripLabels = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeLabel = (el: HTMLElement) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent
  /** Mounted editor layers as [path, hidden?] pairs (rule 6: visited tabs stay mounted, inactive hidden). */
  const layers = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.tabstack__layer')].map((l) => [
      l.querySelector('[data-editor]')?.getAttribute('data-path'),
      l.classList.contains('tabstack__layer--hidden'),
    ])

  it('boots from the identity snapshot: every stored tab in the strip, ONLY the active editor mounted (rule 15)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md'] })
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('b')
    expect(layers(el)).toEqual([['/v/b.md', false]])
  })

  it('owns one ready navigation-only source and threads that same object to retained editors', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const sources = captured.viewOnlyLinks.filter((source): source is ViewOnlyLinkSource => source !== undefined)
    expect(sources.length).toBeGreaterThan(0)
    expect(new Set(sources).size).toBe(1)
    expect(sources[0]?.ready).toBe(true)
    expect('records' in sources[0]!).toBe(false)
  })

  it.each([
    ['/v/data.json', '/v/report.PDF', ['data.json', 'report.PDF'], 'v — data.json'],
    ['/v/report.PDF', '/v/data.json', ['report.PDF', 'data.json'], 'v — report.PDF'],
    ['/v/photo.PNG', '/v/data.json', ['photo.PNG', 'data.json'], 'v — photo.PNG'],
  ] as const)('restores view-only tabs with exact extension labels and title for %s', async (active, other, labels, title) => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: active, tabs: [active, other] })
    expect(stripLabels(el)).toEqual(labels)
    expect(activeLabel(el)).toBe(labels[0])
    expect(layers(el)).toEqual([[active, false]])
    expect(document.title).toBe(title)
  })

  it('routes text/PDF through current and background tabs: a plain click adds no duplicate path, a second ⌘-click a copy (YAZ-3943 5B)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/data.json', tabs: ['/v/data.json'] })
    act(() => captured.sidebar?.onOpenFileBackground('/v/report.PDF'))
    expect(stripLabels(el)).toEqual(['data.json', 'report.PDF'])
    act(() => captured.sidebar?.onOpenFileBackground('/v/report.PDF'))
    expect(stripLabels(el)).toEqual(['data.json', 'report.PDF', 'report.PDF'])
    expect(activeLabel(el)).toBe('data.json')
    expect(layers(el)).toEqual([['/v/data.json', false]])

    act(() => captured.sidebar?.onOpenFile('/v/report.PDF'))
    expect(stripLabels(el)).toEqual(['data.json', 'report.PDF', 'report.PDF'])
    expect(activeLabel(el)).toBe('report.PDF')
    expect(layers(el)).toEqual([
      ['/v/data.json', true],
      ['/v/report.PDF', false],
    ])
    // The strip names each copy; the window's file list each page once.
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(expect.objectContaining({ tabs: ['/v/data.json', '/v/report.PDF'], file: '/v/report.PDF' }))
    expect(document.title).toBe('v — report.PDF')
  })

  it('a pasted #hash wins as the active tab and is prepended when missing from the stored tabs (rule 12)', async () => {
    history.replaceState(null, '', '#/v/pasted.md')
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    expect(stripLabels(el)).toEqual(['pasted', 'a'])
    expect(el.querySelector('[data-editor]')?.getAttribute('data-path')).toBe('/v/pasted.md')
    expect(location.hash).toBe('#/v/pasted.md')
  })

  it('the strip shows with a folder open even with zero tabs; the editor shows the empty state', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(el.querySelector('.tabbar')).not.toBeNull()
    expect(stripLabels(el)).toEqual([])
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
  })

  it('the sidebar ⌘-click path (I3, GRO-2235) opens a BACKGROUND tab: appended, not activated, not mounted', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => captured.sidebar?.onOpenFileBackground('/v/b.md'))
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('a') // activation (and so focus) never moves
    expect(layers(el)).toEqual([['/v/a.md', false]]) // b's editor lazy-mounts on first activation
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/a.md', '/v/b.md'], '/v/a.md'))
  })

  it('dragging a tab reorders the strip through the reducer and mirrors ONE {tabs, file} write (I3)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const [tabA, tabB] = [...el.querySelectorAll<HTMLElement>('.tabbar__tab')]
    // jsdom rects are all-zero: clientX 5 lands past b's midpoint — a moves to the end.
    act(() => void tabA.dispatchEvent(new MouseEvent('dragstart', { bubbles: true, cancelable: true })))
    act(() => void tabB.dispatchEvent(new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 5 })))
    expect(stripLabels(el)).toEqual(['b', 'a'])
    expect(activeLabel(el)).toBe('a') // reorder never activates
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/b.md', '/v/a.md'], '/v/a.md'))
  })

  it('a sidebar click opens in the PREVIEW tab (YAZ-2648 D1): a new tab next to the current one (YAZ-3808 D3), no kept tab replaced; the next click reuses it; a double click or the first edit keeps it (D2)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/x.md'] })
    const previewLabels = () => [...el.querySelectorAll('.tabbar__tab--preview [role="tab"]')].map((t) => t.textContent)
    act(() => captured.sidebar?.onOpenFile('/v/b.md'))
    expect(stripLabels(el)).toEqual(['a', 'b', 'x'])
    expect(previewLabels()).toEqual(['b'])
    // a was not replaced: its editor stays mounted, hidden.
    expect(layers(el)).toEqual([
      ['/v/a.md', true],
      ['/v/b.md', false],
    ])
    // ONE explicit identity write carries BOTH halves — never the legacy {file}-only patch.
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/a.md', '/v/b.md', '/v/x.md'], '/v/b.md'))
    expect(bridge.state.setFolder).toHaveBeenLastCalledWith('/v', { lastFile: '/v/b.md' })

    // The next click takes the preview tab's slot: b's editor is GONE (→ autosave flush on unmount).
    act(() => captured.sidebar?.onOpenFile('/v/c.md'))
    expect(stripLabels(el)).toEqual(['a', 'c', 'x'])
    expect(previewLabels()).toEqual(['c'])
    expect(layers(el)).toEqual([
      ['/v/a.md', true],
      ['/v/c.md', false],
    ])

    // A double click keeps it: the mark is the session's (D4). The next click gets a NEW preview tab.
    act(() => captured.sidebar?.onKeepFile('/v/c.md'))
    expect(previewLabels()).toEqual([])
    act(() => captured.sidebar?.onOpenFile('/v/d.md'))
    expect(stripLabels(el)).toEqual(['a', 'c', 'd', 'x'])
    expect(previewLabels()).toEqual(['d'])

    // The first edit of the page keeps it too; an edit in a kept tab changes nothing.
    act(() => captured.editors.filter((editor) => editor.path === '/v/d.md').at(-1)?.onUserEdit?.('/v/d.md'))
    expect(previewLabels()).toEqual([])
    expect(stripLabels(el)).toEqual(['a', 'c', 'd', 'x'])
  })

  it('the blank tab (YAZ-2655): ⌘T and "+" show "New tab" last and active over an empty page, with the caret asked into the search bar; the next page fills it as a KEPT tab (S70, S71, S74, S81)', async () => {
    const { bridge, el, emitNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => emitNewTab())
    expect(stripLabels(el)).toEqual(['a', 'b', 'New tab'])
    expect(activeLabel(el)).toBe('New tab')
    // The new tab page a window with no tabs has (YAZ-2663 S11); a's editor stays mounted, hidden behind it.
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
    expect(layers(el)).toEqual([['/v/a.md', true]])
    // D11: the Search tab, with its bar asked to take the caret. The sidebar highlights no row: every row opens.
    expect(captured.sidebar?.lens).toBe('search')
    expect(captured.sidebar?.pendingSearchFocus).toBe(true)
    expect(captured.sidebar?.activeFile).toBeNull()
    // S81: the title shows the vault only.
    expect(document.title).toBe('v')

    // S79: Esc in the search bar goes back to the lens the window showed, as ever; the blank tab stays.
    act(() => captured.sidebar?.onLensChange('files'))
    expect(captured.sidebar?.lens).toBe('files')
    expect(activeLabel(el)).toBe('New tab')
    const writes = bridge.window.setIdentity.mock.calls.length

    // S74: again — by the "+" this time — and there is still one, and the bar is asked for again.
    act(() => captured.sidebar?.onSearchFocusHandled())
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="New tab"]')?.click())
    expect(stripLabels(el)).toEqual(['a', 'b', 'New tab'])
    expect(captured.sidebar?.pendingSearchFocus).toBe(true)

    // S71: the page the user opens fills it — a kept tab where the blank tab stood, in ONE ordinary write.
    act(() => captured.sidebar?.onOpenFile('/v/c.md'))
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    expect(activeLabel(el)).toBe('c')
    expect(el.querySelector('.tabbar__tab--preview')).toBeNull()
    expect(el.querySelector('.tabstack > [data-start-page]')).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledTimes(writes + 1)
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/a.md', '/v/b.md', '/v/c.md'], '/v/c.md'))
    expect(document.title).toBe('v — c')
  })

  it('the blank tab goes away unused (YAZ-2655): for a page that is open already, for a click on a tab, for ⌘W and its ✕ — which close it alone — and when the board opens; ⌘-click leaves it active (S72, S73, S75, S78, S80)', async () => {
    const { bridge, el, emitNewTab, emitCloseTab, emitTabOverview } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const tab = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')].find((t) => t.textContent === label)
    // S72: a page that is open already — here the very tab that was active before.
    act(() => emitNewTab())
    act(() => captured.sidebar?.onOpenFile('/v/a.md'))
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('a')
    // S73: a click on a tab.
    act(() => emitNewTab())
    act(() => tab('b')?.click())
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('b')
    // S75: ⌘W closes the blank tab only, and b is active again; so does its ✕.
    act(() => emitNewTab())
    act(() => emitCloseTab())
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('b')
    act(() => emitNewTab())
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Close New tab"]')?.click())
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('b')
    // S78: ⌘-click opens a kept tab in the background, before the blank tab, which stays active.
    act(() => emitNewTab())
    act(() => captured.sidebar?.onOpenFileBackground('/v/c.md'))
    expect(stripLabels(el)).toEqual(['a', 'b', 'c', 'New tab'])
    expect(activeLabel(el)).toBe('New tab')
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/a.md', '/v/b.md', '/v/c.md'], '/v/b.md'))
    // S80: the board opens without it, and it is no page of the board.
    act(() => emitTabOverview())
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    expect([...el.querySelectorAll('.taboverview__title')].map((t) => t.textContent)).toEqual(['a', 'b', 'c'])
    // ⌘T from the board: the board closes for the blank tab.
    act(() => emitNewTab())
    expect(el.querySelector('.taboverview')).toBeNull()
    expect(activeLabel(el)).toBe('New tab')
  })

  it('⌘T in a window with no tabs shows the blank tab (S77); ⌘W then closes it, and only the next ⌘W the window', async () => {
    const { bridge, el, emitNewTab, emitCloseTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    act(() => emitNewTab())
    expect(stripLabels(el)).toEqual(['New tab'])
    expect(captured.sidebar?.pendingSearchFocus).toBe(true)
    act(() => emitCloseTab())
    expect(stripLabels(el)).toEqual([])
    expect(bridge.window.closeSelf).not.toHaveBeenCalled()
    act(() => emitCloseTab())
    expect(bridge.window.closeSelf).toHaveBeenCalledTimes(1)
  })

  it('the new tab page (YAZ-2663 D3) shows under the blank tab and in a window with no tabs, and only then (S11, R1); a click on a file row fills the blank tab as a KEPT tab, and ⌘-click opens a background tab and the page stays (S21)', async () => {
    const { el, emitNewTab, emitCloseTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    // A tab shows: the page is not mounted.
    expect(captured.startPage).toBeNull()
    act(() => emitNewTab())
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
    act(() => captured.startPage?.onOpenBackground('/v/c.md'))
    expect(stripLabels(el)).toEqual(['a', 'c', 'New tab'])
    expect(activeLabel(el)).toBe('New tab')
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
    act(() => captured.startPage?.onOpen('/v/b.md'))
    expect(stripLabels(el)).toEqual(['a', 'c', 'b'])
    expect(activeLabel(el)).toBe('b')
    expect(el.querySelector('.tabbar__tab--preview')).toBeNull()
    expect(el.querySelector('[data-start-page]')).toBeNull()
    expect(captured.startPage).toBeNull()
    // The last tab closes: the window with no tabs shows the same page.
    for (let left = 3; left > 0; left--) act(() => emitCloseTab())
    expect(stripLabels(el)).toEqual([])
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
  })

  it('a folder row of the new tab page shows the folder in Files, open, with the keyboard focus on its row — the sidebar shows first when it is hidden — and opens no tab (YAZ-2663 S22)', async () => {
    const { el, emitNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true, sidebarLens: 'favorites' })
    expect(visibleSidebar(el)).toBeNull()
    act(() => captured.startPage?.onShowInFiles('/v/Projects'))
    expect(visibleSidebar(el)).not.toBeNull()
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toMatchObject({ path: '/v/Projects', focus: true })
    expect(stripLabels(el)).toEqual([])
    // From the blank tab, where ⌘T put the Search tab on show: Files again, a new request, and the blank tab stays.
    const first = captured.sidebar?.revealRequest?.id
    act(() => emitNewTab())
    expect(captured.sidebar?.lens).toBe('search')
    act(() => captured.startPage?.onShowInFiles('/v/Projects/Alpha'))
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toMatchObject({ path: '/v/Projects/Alpha', focus: true })
    expect(captured.sidebar?.revealRequest?.id).not.toBe(first)
    expect(stripLabels(el)).toEqual(['New tab'])
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
  })

  it('the keys of the new tab page (YAZ-2663 D7): from the empty search bar the sidebar asks the page for the focus, and only a page that shows answers (S33); ← on the first column, Esc and a typed letter put the caret in the search bar (S37, S41); Shift+Enter shows a file in Files with the keyboard focus on its row (S38)', async () => {
    const { el, emitNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'], sidebarLens: 'files' })
    captured.startPageFocus.mockClear()
    // A tab shows, and no page: the way out of the bar leads nowhere, and the key stays the bar's.
    expect(captured.sidebar?.onLeaveToPage?.()).toBe(false)
    act(() => emitNewTab())
    expect(captured.sidebar?.onLeaveToPage?.()).toBe(true)
    expect(captured.startPageFocus).toHaveBeenCalledTimes(1)
    captured.startPageFocus.mockReturnValueOnce(false) // no column has a row
    expect(captured.sidebar?.onLeaveToPage?.()).toBe(false)

    // The way back, from any tab of the sidebar and from a hidden sidebar: the Search tab, and the caret in its bar.
    act(() => captured.sidebar?.onLensChange('favorites'))
    act(() => captured.sidebar?.onSearchFocusHandled())
    act(() => captured.sidebar?.onCollapse())
    expect(visibleSidebar(el)).toBeNull()
    act(() => captured.startPage?.onBackToSearch())
    expect(visibleSidebar(el)).not.toBeNull()
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])

    // The way back is to where the keyboard came from (YAZ-2663 D8). From a row of a sidebar tree — → on a
    // file row of Files, Focus or Favorites — ← and Esc put the focus on that row again, and the tab of the sidebar stays.
    act(() => captured.sidebar?.onLensChange('favorites'))
    act(() => captured.sidebar?.onSearchFocusHandled())
    const treeRow = document.createElement('button')
    treeRow.className = 'tree__row'
    el.querySelector('[data-sidebar]')?.append(treeRow)
    treeRow.focus()
    expect(captured.sidebar?.onLeaveToPage?.()).toBe(true)
    act(() => (document.activeElement as HTMLElement).blur()) // the page took the focus
    act(() => captured.startPage?.onBack())
    expect([document.activeElement, captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual([treeRow, 'favorites', false])
    // That is one trip: with no way in since, back is the search bar. So it is when the row is gone, and when the keyboard came from the bar.
    act(() => captured.startPage?.onBack())
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])
    act(() => captured.sidebar?.onLensChange('favorites'))
    act(() => captured.sidebar?.onSearchFocusHandled())
    treeRow.focus()
    expect(captured.sidebar?.onLeaveToPage?.()).toBe(true)
    treeRow.remove()
    act(() => captured.startPage?.onBack())
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])
    // A typed letter is the search's, wherever the keyboard came from.
    act(() => captured.sidebar?.onLensChange('files'))
    act(() => captured.sidebar?.onSearchFocusHandled())
    act(() => captured.startPage?.onBackToSearch())
    expect([captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]).toEqual(['search', true])

    // Shift+Enter on a file row: the door of the folder row (S22), with the keyboard focus on the row. The blank tab stays.
    act(() => captured.startPage?.onShowInFiles('/v/b.md'))
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.revealRequest).toMatchObject({ path: '/v/b.md', focus: true })
    expect(stripLabels(el)).toEqual(['a', 'New tab'])
    // Space on a file of the page shows the preview panel of the search (S39; YAZ-2662 D5) on the page's own path:
    // the search follows its own highlight, so the two do not share one. The ✕ of the panel clears it.
    expect([captured.startPage?.previewPath, el.querySelector('.quicklook')]).toEqual([null, null])
    act(() => captured.startPage?.onPreview?.('/v/archive.zip'))
    expect([captured.startPage?.previewPath, captured.sidebar?.previewPath]).toEqual(['/v/archive.zip', null])
    expect(el.querySelector('.tabstack > .quicklook .quicklook__title')?.textContent).toBe('archive.zip')
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull() // S26: the panel is over the page, which stays
    act(() => el.querySelector<HTMLButtonElement>('.quicklook button')?.click())
    expect([captured.startPage?.previewPath, el.querySelector('.quicklook')]).toEqual([null, null])
  })

  it('the preview panel draws the file of the LAST one that asked (YAZ-2663 S39): the search names a file while the panel shows a row of the new tab page — the panel is the search\'s, and the page reads that its own is gone; the panel of the page writes nothing of the window (S5)', async () => {
    const { bridge, el, emitNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => emitNewTab())
    const writes = bridge.window.setIdentity.mock.calls.length
    const drawn = () => [...el.querySelectorAll('.quicklook__title')].map((t) => t.textContent)
    act(() => captured.startPage?.onPreview?.('/v/archive.zip'))
    expect(drawn()).toEqual(['archive.zip'])
    // ⌘K, a word, ↓ and Space: the search asks for its file. Its Esc then closes the panel.
    act(() => captured.sidebar?.onPreview('/v/book.epub'))
    expect(drawn()).toEqual(['book.epub'])
    expect([captured.startPage?.previewPath, captured.sidebar?.previewPath]).toEqual([null, '/v/book.epub'])
    act(() => captured.sidebar?.onPreview(null))
    expect(drawn()).toEqual([])
    // The other way: the page asks while the search holds a file. The panel is the page's until the page lets it go.
    act(() => captured.sidebar?.onPreview('/v/book.epub'))
    act(() => captured.startPage?.onPreview?.('/v/archive.zip'))
    expect(drawn()).toEqual(['archive.zip'])
    act(() => captured.startPage?.onPreview?.(null))
    expect(drawn()).toEqual(['book.epub'])
    // S5: a panel is no page on show. Nothing went to the window identity, so the record got no use.
    expect(bridge.window.setIdentity.mock.calls.length).toBe(writes)
  })

  it('a right-click on a row of the new tab page asks the sidebar for its row menu of that path at the mouse; the sidebar shows first when it is hidden, and a consumed request does not replay (YAZ-2663 S27, S31)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true, sidebarLens: 'favorites' })
    expect(visibleSidebar(el)).toBeNull()
    act(() => captured.startPage?.onRowMenu('/v/a.md', 412, 96))
    // S31: the sidebar mounts with the request already set, on the tab it had: a row menu changes no tab.
    expect(visibleSidebar(el)).not.toBeNull()
    expect(captured.sidebar?.lens).toBe('favorites')
    expect(captured.sidebar?.menuRequest).toMatchObject({ path: '/v/a.md', x: 412, y: 96 })
    expect(captured.sidebar?.revealRequest ?? null).toBeNull()
    const first = captured.sidebar!.menuRequest!.id
    act(() => captured.sidebar?.onMenuConsumed?.(first))
    expect(captured.sidebar?.menuRequest).toBeNull()
    // The same row again is a new request; the answer to the old one does not take it away.
    act(() => captured.startPage?.onRowMenu('/v/a.md', 10, 20))
    expect(captured.sidebar?.menuRequest).toMatchObject({ path: '/v/a.md', x: 10, y: 20 })
    expect(captured.sidebar?.menuRequest?.id).not.toBe(first)
    act(() => captured.sidebar?.onMenuConsumed?.(first))
    expect(captured.sidebar?.menuRequest).not.toBeNull()
    expect(stripLabels(el)).toEqual([])
  })

  it('the preview panel of the search (YAZ-2662 S31, S43): the path that the sidebar names shows in a panel over the page area, the last of the stack and no layer of it — no tab opens, no page changes and nothing is stored; the ✕ closes it, and the sidebar reads that', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const before = { strip: stripLabels(el), layers: layers(el), writes: bridge.window.setIdentity.mock.calls.length }
    expect([captured.sidebar?.previewPath, el.querySelector('.quicklook')]).toEqual([null, null])
    act(() => captured.sidebar?.onPreview('/v/archive.zip'))
    const panel = el.querySelector('.tabstack > .quicklook')
    expect(panel).toBe(el.querySelector('.tabstack')?.lastElementChild)
    expect([panel?.querySelector('.quicklook__title')?.textContent, panel?.querySelector('.quicklook__body')?.textContent]).toEqual(['archive.zip', 'No preview for this file.'])
    expect(captured.sidebar?.previewPath).toBe('/v/archive.zip')
    expect({ strip: stripLabels(el), layers: layers(el), writes: bridge.window.setIdentity.mock.calls.length }).toEqual(before)
    expect([activeLabel(el), captured.sidebar?.activeFile, el.querySelector('.tabbar__tab--preview')]).toEqual(['a', '/v/a.md', null])
    // The panel follows the highlight: the next path takes its place.
    act(() => captured.sidebar?.onPreview('/v/book.epub'))
    expect([...el.querySelectorAll('.quicklook__title')].map((t) => t.textContent)).toEqual(['book.epub'])
    act(() => el.querySelector<HTMLButtonElement>('.quicklook button[aria-label="Close preview"]')?.click())
    expect([el.querySelector('.quicklook'), captured.sidebar?.previewPath]).toEqual([null, null])
    expect({ strip: stripLabels(el), layers: layers(el), writes: bridge.window.setIdentity.mock.calls.length }).toEqual(before)
  })

  it('the preview panel over the blank tab (YAZ-2662 S45): it shows over the empty page, and the blank tab stays', async () => {
    const { el, emitNewTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => emitNewTab())
    act(() => captured.sidebar?.onPreview('/v/archive.zip'))
    expect(el.querySelector('.tabstack > .quicklook .quicklook__title')?.textContent).toBe('archive.zip')
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull() // the empty page is the new tab page (YAZ-2663 D3, S26)
    expect([stripLabels(el), activeLabel(el)]).toEqual([['a', 'New tab'], 'New tab'])
    act(() => captured.sidebar?.onPreview(null))
    expect(el.querySelector('.quicklook')).toBeNull()
    expect(activeLabel(el)).toBe('New tab')
  })

  it('the preview panel gives way to the tab board (YAZ-2662 S67): the board closes the panel, the sidebar reads that, a path named under the board shows no panel, and none comes back when the board closes', async () => {
    const { el, emitTabOverview } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const shown = () => [el.querySelector('.quicklook') !== null, captured.sidebar?.previewPath, el.querySelector('.taboverview') !== null]
    act(() => captured.sidebar?.onPreview('/v/archive.zip'))
    expect(shown()).toEqual([true, '/v/archive.zip', false])
    await act(async () => emitTabOverview())
    expect(shown()).toEqual([false, null, true])
    await act(async () => captured.sidebar?.onPreview('/v/archive.zip'))
    expect(shown()).toEqual([false, null, true])
    await act(async () => emitTabOverview())
    expect(shown()).toEqual([false, null, false])
    // With the board closed the door is the door again.
    act(() => captured.sidebar?.onPreview('/v/archive.zip'))
    expect(shown()).toEqual([true, '/v/archive.zip', false])
  })

  it('Esc with the keyboard focus inside the preview panel (YAZ-2662 S66): the panel closes and the caret is asked back into the search bar, by the door of ⌘K; the ✕ with the caret outside the panel moves no caret', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const show = () => {
      act(() => captured.sidebar?.onLensChange('search'))
      act(() => captured.sidebar?.onSearchFocusHandled())
      act(() => captured.sidebar?.onPreview('/v/archive.zip'))
      return el.querySelector<HTMLElement>('.quicklook')!
    }
    const state = () => [el.querySelector('.quicklook') !== null, captured.sidebar?.previewPath, captured.sidebar?.lens, captured.sidebar?.pendingSearchFocus]
    show()
    expect(state()).toEqual([true, '/v/archive.zip', 'search', false])
    act(() => el.querySelector<HTMLButtonElement>('.quicklook button[aria-label="Close preview"]')?.click())
    expect(state()).toEqual([false, null, 'search', false])
    // A click in the panel left the keyboard focus on it.
    const panel = show()
    act(() => panel.focus())
    act(() => void panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(state()).toEqual([false, null, 'search', true])
  })

  it('the strip\'s slide (YAZ-2656 S88) is the strip\'s own: a closed tab slides shut as a ghost and no editor renders for it; with the right panel closed the row keeps its end free (S93)', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) })
    try {
      const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
      expect(el.querySelector('.tabbar-row')?.className).toContain('tabbar-row--end')
      act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Close b"]')?.click())
      expect(stripLabels(el)).toEqual(['a'])
      expect(el.querySelector('.tabbar__tab--out')?.textContent).toBe('b')
      const renders = captured.editors.length
      await act(async () => new Promise((done) => setTimeout(done, 200)))
      expect(el.querySelector('.tabbar__tab--out')).toBeNull()
      expect(captured.editors.length).toBe(renders)
    } finally {
      delete (window as unknown as Record<string, unknown>).matchMedia
    }
  })

  it('the tab board (YAZ-2648 D5): the grid button and the menu key open it over the stack with every editor still mounted; a page opens its tab and closes it; a page ✕ and an island ✕ leave it open; going to a page closes it', async () => {
    const { el, emitTabOverview } = await mount({ ...defaultAppState(), tabCanvas: FOLDER_BOARD }, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/Docs/c.md', '/v/Docs/d.md'] })
    const overview = () => el.querySelector('.taboverview')
    const page = (label: string) => [...el.querySelectorAll<HTMLElement>('.taboverview__page')].find((c) => c.querySelector('.taboverview__title')?.textContent === label)
    const button = el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!
    expect(button.getAttribute('aria-pressed')).toBe('false')

    act(() => button.click())
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect([...el.querySelectorAll('.taboverview__title')].map((t) => t.textContent)).toEqual(['a', 'b', 'c', 'd'])
    expect(page('a')?.getAttribute('aria-current')).toBe('page')
    // The page under it is hidden, never unmounted: its scroll, caret and unsaved text stay.
    expect(layers(el)).toEqual([['/v/a.md', true]])
    expect(stripLabels(el)).toEqual(['a', 'b', 'c', 'd']) // the strip stays

    // A page: its tab becomes the active one and the board closes.
    act(() => page('b')?.click())
    expect(overview()).toBeNull()
    expect(activeLabel(el)).toBe('b')
    expect(layers(el)).toEqual([
      ['/v/a.md', true],
      ['/v/b.md', false],
    ])

    // ⌘⇧M (Window › Tab Overview) opens it, and closes it again.
    act(() => emitTabOverview())
    expect(overview()).not.toBeNull()
    act(() => emitTabOverview())
    expect(overview()).toBeNull()

    // A page's ✕ on the ACTIVE tab closes that tab and the board stays; so does an island's ✕, which closes every tab of its folder.
    act(() => emitTabOverview())
    act(() => page('b')?.querySelector<HTMLButtonElement>('.taboverview__close')?.click())
    act(() => page('b')?.querySelector<HTMLButtonElement>('.taboverview__close')?.click())
    expect(stripLabels(el)).toEqual(['a', 'c', 'd'])
    expect(overview()).not.toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('[role="group"][aria-label="Docs"] .taboverview__island-close')?.click())
    act(() => el.querySelector<HTMLButtonElement>('[role="group"][aria-label="Docs"] .taboverview__island-close')?.click())
    expect(stripLabels(el)).toEqual(['a'])
    expect(overview()).not.toBeNull()
    // A sidebar click is a trip to a page.
    act(() => captured.sidebar?.onOpenFile('/v/c.md'))
    expect(overview()).toBeNull()
    expect(activeLabel(el)).toBe('c')
  })

  it('"Kill all tabs" (YAZ-2739 D1 to D4): the board\'s button and the grid button\'s menu open ONE sheet with the count; Cancel keeps every tab and the board; the confirm closes every tab — the ones the filter hides too — and the board with them', async () => {
    const { el, emitTabOverview } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/Docs/c.md'] })
    const board = () => el.querySelector('.taboverview')
    const sheetText = () => document.querySelector('.confirm .confirm__text')?.textContent ?? null
    const sheetButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.confirm .confirm__btn')].find((b) => b.textContent === label)
    const fromMenu = () => {
      act(() => void el.querySelector('[aria-label="Show all open tabs"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
      act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === 'Kill all tabs')?.click())
    }

    // The board's button asks, and closes nothing; Cancel leaves the tabs and the board as they were.
    act(() => emitTabOverview())
    act(() => el.querySelector<HTMLButtonElement>('.taboverview__kill')?.click())
    expect(sheetText()).toBe('Kill all 3 tabs? Your text is saved. The tabs do not come back.')
    expect(sheetButton('Kill 3 tabs')?.className).toContain('confirm__btn--danger')
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    act(() => sheetButton('Cancel')?.click())
    expect(sheetText()).toBeNull()
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    expect(board()).not.toBeNull()

    // The grid button's menu asks through the same sheet. Text in the filter hides pages and saves none of them.
    const filter = el.querySelector<HTMLInputElement>('.taboverview__filter')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(filter, 'c')
      filter.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect([...el.querySelectorAll('.taboverview__title')].map((t) => t.textContent)).toEqual(['c'])
    fromMenu()
    expect(sheetText()).toBe('Kill all 3 tabs? Your text is saved. The tabs do not come back.')
    act(() => sheetButton('Kill 3 tabs')?.click())
    expect(sheetText()).toBeNull()
    expect(stripLabels(el)).toEqual([])
    expect(board()).toBeNull()
  })

  it('"Kill all tabs" with the board closed, and with ONE tab (YAZ-2739 S11, S16, R4, R11): the sheet names the one tab; a sheet whose last tab goes closes; with no tab the menu asks nothing', async () => {
    const { el, emitCloseTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    const sheetText = () => document.querySelector('.confirm .confirm__text')?.textContent ?? null
    const sheetButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.confirm .confirm__btn')].find((b) => b.textContent === label)
    const fromMenu = () => {
      act(() => void el.querySelector('[aria-label="Show all open tabs"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
      act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === 'Kill all tabs')?.click())
    }

    fromMenu()
    expect(sheetText()).toBe('Kill the 1 open tab? Your text is saved. The tab does not come back.')
    expect(sheetButton('Kill 1 tab')).toBeDefined()
    // ⌘W under the sheet closes the last tab: there is nothing left to ask about.
    act(() => emitCloseTab())
    expect(stripLabels(el)).toEqual([])
    expect(sheetText()).toBeNull()

    fromMenu()
    expect(sheetText()).toBeNull()
  })

  it('the ways off the tab board: every trip to a page closes it, the page ALREADY open too (S46, YAZ-2657 A2); ⌘W closes the tab and it (S47); its last tab closes it (S44, R18). A rename of the open page, an island\'s ✕ — ONE identity write — and "Move to ▸ Right panel" from a strip tab\'s menu leave it open (R12, R30)', async () => {
    const { bridge, el, emitTabOverview, emitNextTab, emitCloseTab, emitLinkOpenFile, emitFileRenamed } = await mount({ ...defaultAppState(), tabCanvas: FOLDER_BOARD }, { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/x.md', '/v/Docs/c.md', '/v/Docs/d.md', '/v/Docs/e.md'] })
    const board = () => el.querySelector('.taboverview')
    const open = () => {
      if (board() === null) act(() => emitTabOverview())
      expect(board()).not.toBeNull()
    }
    const stripTab = (label: string) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab [role="tab"]')].find((tab) => tab.textContent === label)
    /** With the board open: do it, and say whether the board is gone and which tab is the active one. */
    const after = async (trip: () => void) => {
      open()
      await act(async () => trip())
      return [board() === null, activeLabel(el)]
    }

    // S46: a tab of the strip, ⌃Tab, a deep link.
    expect(await after(() => stripTab('b')?.click())).toEqual([true, 'b'])
    expect(await after(() => emitNextTab())).toEqual([true, 'x'])
    expect(await after(() => emitLinkOpenFile('/v/Docs/c.md'))).toEqual([true, 'c'])

    // A rename of the open page, or of a folder above it, is no trip: the board stays (YAZ-2657 A5).
    expect(await after(() => emitFileRenamed('/v/Docs', '/v/Papers', 'dir'))).toEqual([false, 'c'])
    expect(await after(() => emitFileRenamed('/v/Papers/c.md', '/v/Papers/c2.md', 'file'))).toEqual([false, 'c2'])

    // A trip to the page ALREADY open: the active tab does not change, and the board still closes.
    expect(await after(() => stripTab('c2')?.click())).toEqual([true, 'c2'])
    expect(await after(() => captured.sidebar?.onOpenFile('/v/Papers/c2.md'))).toEqual([true, 'c2'])
    expect(await after(() => captured.sidebar?.onKeepFile('/v/Papers/c2.md'))).toEqual([true, 'c2'])
    expect(await after(() => emitLinkOpenFile('/v/Papers/c2.md'))).toEqual([true, 'c2'])

    // An island's ✕ closes its three tabs — the active one with them — in ONE identity write, and the board stays (YAZ-2657 A10).
    open()
    bridge.window.setIdentity.mockClear()
    // Two clicks (D27, S34): the first arms "Close 3", the second closes.
    act(() => el.querySelector<HTMLButtonElement>('[role="group"][aria-label="Papers"] .taboverview__island-close')?.click())
    expect(await after(() => el.querySelector<HTMLButtonElement>('[role="group"][aria-label="Papers"] .taboverview__island-close')?.click())).toEqual([false, 'x'])
    expect(stripLabels(el)).toEqual(['a', 'b', 'x'])
    expect(bridge.window.setIdentity).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tabs: ['/v/a.md', '/v/b.md', '/v/x.md'], file: '/v/x.md' }))

    // S47: ⌘W closes the active tab, and then the board.
    expect(await after(() => emitCloseTab())).toEqual([true, 'b'])
    expect(stripLabels(el)).toEqual(['a', 'b'])

    // R30: "Move to ▸ Right panel" (YAZ-3091 D3) in the menu of the ACTIVE tab of the strip moves the page and leaves the board, as the board's own does (YAZ-2657 A4).
    open()
    act(() => void stripTab('b')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === 'Move to')?.click())
    expect(await after(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === 'Right panel')?.click())).toEqual([false, 'a'])
    expect(stripLabels(el)).toEqual(['a'])

    // ⌃Tab with one tab goes to the page already open.
    expect(await after(() => emitNextTab())).toEqual([true, 'a'])

    // S44: the last tab closes from the board: the board closes, and the window shows the empty state.
    open()
    act(() => el.querySelector<HTMLButtonElement>('.taboverview__page .taboverview__close')?.click())
    act(() => el.querySelector<HTMLButtonElement>('.taboverview__page .taboverview__close')?.click())
    expect(board()).toBeNull()
    expect(stripLabels(el)).toEqual([])
    expect(el.querySelector('.tabstack > [data-start-page]')).not.toBeNull()
  })

  it('S11: a link in a page opens in THAT tab — a kept tab too — and makes no tab; Back returns (the page\'s door is `navigate`, not the sidebar\'s)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => el.querySelector<HTMLButtonElement>('[data-path="/v/a.md"] [data-open-right-current]')?.click())
    expect(stripLabels(el)).toEqual(['c', 'b'])
    expect(activeLabel(el)).toBe('c')
    expect(el.querySelector('.tabbar__tab--preview')).toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click())
    expect(stripLabels(el)).toEqual(['a', 'b'])
  })

  it('the board\'s zoom (YAZ-2648): the layer it opened from zooms out as it hides; a chosen page is active at once, its layer zooms in under the leaving board, and the board is gone when the zoom is over', async () => {
    // jsdom has no matchMedia, and there the board closes at once (every other test). Here motion is allowed.
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) })
    try {
      const { el, emitTabOverview } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
      const classes = () => [...el.querySelectorAll<HTMLElement>('.tabstack__layer')].map((l) => [l.querySelector('[data-editor]')?.getAttribute('data-path'), l.className.replace(/tabstack__layer(--)?/g, '').trim()])
      const renders = captured.editors.length
      act(() => emitTabOverview())
      expect(classes()).toEqual([['/v/a.md', 'hidden zoom-out']])

      act(() => [...el.querySelectorAll<HTMLElement>('.taboverview__page')][1].click())
      // The tab is the active one already, and both editors are on show's side of the zoom.
      expect(activeLabel(el)).toBe('b')
      expect(el.querySelector<HTMLElement>('.taboverview')?.dataset.zoom).toBe('out')
      expect(classes()).toEqual([
        ['/v/a.md', 'hidden'],
        ['/v/b.md', 'zoom-in'],
      ])
      const mountedB = captured.editors.length
      await act(async () => new Promise((done) => setTimeout(done, 300)))
      expect(el.querySelector('.taboverview')).toBeNull()
      expect(classes()).toEqual([
        ['/v/a.md', 'hidden'],
        ['/v/b.md', ''],
      ])
      // The zoom rendered no editor: a's never again, and b's only as its tab was first shown.
      expect(captured.editors.slice(renders).some((editor) => editor.path === '/v/a.md')).toBe(false)
      expect(captured.editors.length).toBe(mountedB)
    } finally {
      delete (window as unknown as Record<string, unknown>).matchMedia
    }
  })

  it('opening an already-open path ACTIVATES its tab (rule 3); both visited editors stay mounted, the inactive one hidden', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => captured.sidebar?.onOpenFile('/v/b.md'))
    expect(stripLabels(el)).toEqual(['a', 'b']) // no duplicate, no reorder
    expect(layers(el)).toEqual([
      ['/v/a.md', true],
      ['/v/b.md', false],
    ])
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/a.md', '/v/b.md'], '/v/b.md'))
    // Title and hash follow the ACTIVE tab (rule 12).
    expect(document.title).toBe('v — b')
    expect(location.hash).toBe('#/v/b.md')
  })

  it('clicking tabs switches without unmounting: both layers survive a round-trip (rule 6)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')[1]?.click())
    expect(activeLabel(el)).toBe('b')
    act(() => el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')[0]?.click())
    expect(activeLabel(el)).toBe('a')
    expect(layers(el)).toEqual([
      ['/v/a.md', false],
      ['/v/b.md', true],
    ])
  })

  it('✕ on the active tab activates its right neighbour, else left (rule 7)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'] })
    act(() => el.querySelector<HTMLButtonElement>('.tabbar__tab--active .tabbar__close')?.click())
    expect(stripLabels(el)).toEqual(['a', 'c'])
    expect(activeLabel(el)).toBe('c')
    act(() => el.querySelector<HTMLButtonElement>('.tabbar__tab--active .tabbar__close')?.click())
    expect(stripLabels(el)).toEqual(['a'])
    expect(activeLabel(el)).toBe('a')
  })

  it('⌘W ladder: active tab → neighbours → empty state with the window ALIVE → closeSelf (rule 7)', async () => {
    const { bridge, el, emitCloseTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'] })
    act(() => emitCloseTab())
    expect(activeLabel(el)).toBe('c') // right neighbour of the closed b
    act(() => emitCloseTab())
    expect(activeLabel(el)).toBe('a') // c had nothing to its right: left neighbour
    act(() => emitCloseTab())
    expect(stripLabels(el)).toEqual([])
    expect(el.querySelector('[data-start-page]')).not.toBeNull() // the new tab page shows
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote([], null))
    expect(bridge.window.closeSelf).not.toHaveBeenCalled() // the window stays alive
    act(() => emitCloseTab())
    expect(bridge.window.closeSelf).toHaveBeenCalledTimes(1) // zero tabs: the WINDOW closes
  })

  it('⌘W on the Welcome screen closes the window through the real close path', async () => {
    const { bridge, emitCloseTab } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    act(() => emitCloseTab())
    expect(bridge.window.closeSelf).toHaveBeenCalledTimes(1)
  })

  it('Next/Previous Tab cycle with wraparound (rule 9)', async () => {
    const { el, emitNextTab, emitPrevTab } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/c.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'] })
    act(() => emitNextTab())
    expect(activeLabel(el)).toBe('a') // wrapped past the end
    act(() => emitPrevTab())
    expect(activeLabel(el)).toBe('c') // and back
  })

  it('a deep link activates an already-open file\'s tab; a new file opens in the PREVIEW tab, like a sidebar click (rule 10, YAZ-2648 D1)', async () => {
    const { el, emitLinkOpenFile } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => emitLinkOpenFile('/v/b.md'))
    expect(stripLabels(el)).toEqual(['a', 'b'])
    expect(activeLabel(el)).toBe('b')
    act(() => emitLinkOpenFile('/v/c.md'))
    expect(stripLabels(el)).toEqual(['a', 'b', 'c']) // no kept tab is replaced
    expect(activeLabel(el)).toBe('c')
  })

  it('a link opens where its gesture\'s action says (YAZ-3936): this tab, a new tab in front, a background tab; a new tab is a copy when another tab shows the page (YAZ-3943 5B)', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const openLink = (path: string, where: 'thisTab' | 'newTab' | 'backgroundTab') => act(() => captured.linkOpeners.filter((o) => o.path === '/v/a.md').at(-1)?.open?.(path, where))
    openLink('/v/c.md', 'backgroundTab') // next to the current tab: Open new tabs' default (YAZ-3808 D2)
    expect(stripLabels(el)).toEqual(['a', 'c', 'b'])
    expect(activeLabel(el)).toBe('a')
    openLink('/v/b.md', 'backgroundTab') // b has a tab: a copy behind, after c (the chain)
    expect(stripLabels(el)).toEqual(['a', 'c', 'b', 'b'])
    expect(activeLabel(el)).toBe('a')
    openLink('/v/b.md', 'newTab') // a copy in front, as browsers do
    expect(stripLabels(el)).toEqual(['a', 'c', 'b', 'b', 'b'])
    expect(activeLabel(el)).toBe('b')
    openLink('/v/a.md', 'thisTab') // a plain click still goes to the open tab
    expect(stripLabels(el)).toEqual(['a', 'c', 'b', 'b', 'b'])
    expect(activeLabel(el)).toBe('a')
    act(() => captured.linkOpeners.filter((o) => o.path === '/v/a.md').at(-1)?.open?.('/v/d.md', 'newTab'))
    expect(stripLabels(el)).toHaveLength(6)
    expect(activeLabel(el)).toBe('d')
    const four = stripLabels(el)
    act(() => captured.linkOpeners.filter((o) => o.path === '/v/d.md').at(-1)?.open?.('/v/e.md', 'thisTab'))
    expect(stripLabels(el)).toEqual(four.map((label) => (label === 'd' ? 'e' : label))) // this tab: d's tab shows e
    expect(activeLabel(el)).toBe('e')
  })

  it('a tab\'s menu offers "Copy path" and no "Copy ID", for a page whose id the window\'s index holds as for a page with none, a PDF and an image (YAZ-2420 D31)', async () => {
    const page = (path: string, id?: string): IndexRecord => {
      const name = path.slice(path.lastIndexOf('/') + 1)
      return { path, ...(id === undefined ? {} : { id }), name, basename: name.replace(/\.md$/i, ''), title: name.replace(/\.md$/i, ''), folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [] }
    }
    const tabs = ['/v/a.md', '/v/b.md', '/v/report.PDF', '/v/photo.PNG']
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs }, {}, (b) =>
      b.bridge.index.mockResolvedValue({ root: '/v', records: [page('/v/a.md', 'k3m9x2pq7abc'), page('/v/b.md')], folders: [], generatedAt: 1, ids: true }),
    )
    const menuOf = (path: string) => {
      const tab = el.querySelector<HTMLElement>(`[role="tab"][title$="${path}"]`)?.closest<HTMLElement>('.tabbar__tab')
      act(() => void tab?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
      return [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map((item) => item.textContent)
    }
    for (const path of tabs) {
      expect(menuOf(path), path).toContain('Copy path')
      expect(menuOf(path), path).not.toContain('Copy ID')
    }
  })

  it('E: the window title, the tab strip, the right panel, the rename sheet and a notice all name a page by its title, off the window\'s index (YAZ-2420 D14)', async () => {
    const ABDUL = '/v/up-001-abdul-k3m9x2pq7abc.md'
    const page = (path: string, title: string): IndexRecord => {
      const name = path.slice(path.lastIndexOf('/') + 1)
      return { path, name, basename: name.replace(/\.md$/i, ''), title, folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [] }
    }
    const { el, bridge } = await mount(
      defaultAppState(),
      { id: 'w1', root: '/v', file: ABDUL, tabs: [ABDUL, '/v/b.md'], rightPanel: { open: true, width: 440, items: ['/v/c.md'], expanded: '/v/c.md' } },
      {},
      (b) => b.bridge.index.mockResolvedValue({ root: '/v', records: [page('/v/b.md', 'b'), page('/v/c.md', 'Side Page'), page(ABDUL, 'UP-001 - Abdul')], folders: [], generatedAt: 1, ids: true }),
    )
    expect(document.title).toBe('v — UP-001 - Abdul')
    expect(stripLabels(el)).toEqual(['UP-001 - Abdul', 'b'])
    expect(el.querySelector('.right-panel__label')?.textContent).toBe('Side Page')
    await act(async () => void captured.sidebar?.onRenameFile(ABDUL, '/v/renamed.md', 'file'))
    expect(el.querySelector('.confirm__text')?.textContent).toBe("Rename 'UP-001 - Abdul' to 'renamed'? No other pages link to it.")
    bridge.file.delete.mockRejectedValueOnce(new Error('boom'))
    await act(async () => void captured.sidebar?.onDeleteEntries([ABDUL]))
    expect(el.querySelector('.link-notice')?.textContent).toBe('Can\'t move "UP-001 - Abdul" to the Trash — nothing was deleted')
  })

  it('the active file vanishing on disk closes its tab; the neighbour takes over', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    act(() => captured.sidebar?.onFileMissing())
    expect(stripLabels(el)).toEqual(['b'])
    expect(activeLabel(el)).toBe('b')
  })
})

describe('App right-panel shell (YAZ-1272)', () => {
  it('restores the shell and switches between split and overlay from available width', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 })
    const identity = {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      rightPanel: { open: true, width: 440, items: ['/v/b.md'], expanded: '/v/b.md' },
    }
    const { el } = await mount(defaultAppState(), identity)
    expect(el.querySelector('[aria-label="Right panel"]')).not.toBeNull()
    expect(el.querySelector('.right-panel--overlay')).toBeNull()
    expect(el.querySelector('.right-panel__header')?.textContent).toBe('b')
    act(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 })
      window.dispatchEvent(new Event('resize'))
    })
    expect(el.querySelector('.right-panel--overlay')).not.toBeNull()
  })

  it('shows the right-edge reopen control when hidden and mirrors one open-state change', async () => {
    const { bridge, el } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      rightPanel: defaultRightPanelIdentity(),
    })
    const show = el.querySelector<HTMLButtonElement>('[aria-label="Show right panel"]')
    expect(show).not.toBeNull()
    act(() => show?.click())
    expect(el.querySelector('[aria-label="Right panel"]')).not.toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/a.md'], '/v/a.md', { ...defaultRightPanelIdentity(), open: true }))
  })

  it('hosts the existing Editor in retained right layers with right-local plain and background navigation', async () => {
    const { el } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      rightPanel: { open: true, width: 440, items: ['/v/b.md'], expanded: '/v/b.md' },
    })
    expect(el.querySelectorAll('[data-editor][data-path="/v/a.md"]')).toHaveLength(1)
    expect(el.querySelectorAll('[data-editor][data-path="/v/b.md"]')).toHaveLength(1)
    const rightB = el.querySelector<HTMLElement>('[data-testid="right-layer-/v/b.md"]')
    expect(rightB).not.toBeNull()
    act(() => rightB?.querySelector<HTMLButtonElement>('[data-open-right-current]')?.click())
    expect(el.querySelector('[data-testid="right-layer-/v/b.md"]')).toBeNull()
    expect(el.querySelector('[data-testid="right-layer-/v/c.md"]')).not.toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Back in right panel"]')?.click())
    expect(el.querySelector('[data-testid="right-layer-/v/b.md"]')).not.toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Forward in right panel"]')?.click())
    const rightC = el.querySelector<HTMLElement>('[data-testid="right-layer-/v/c.md"]')
    expect(rightC).not.toBeNull()
    act(() => rightC?.querySelector<HTMLButtonElement>('[data-open-right-background]')?.click())
    expect([...el.querySelectorAll('.right-panel__header')].map((header) => header.textContent)).toEqual(['c', 'd'])
    expect(el.querySelector('[data-testid="right-layer-/v/d.md"]')).toBeNull()
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.right-panel__header')][1]?.click())
    expect(el.querySelector('[data-testid="right-layer-/v/c.md"]')?.classList.contains('right-panel__editor-layer--hidden')).toBe(true)
    expect(el.querySelector('[data-testid="right-layer-/v/d.md"]')?.classList.contains('right-panel__editor-layer--hidden')).toBe(false)
  })

  it('keeps each retained right editor navigation callback stable across header switches', async () => {
    captured.editorOpeners = []
    const { el } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      rightPanel: { open: true, width: 440, items: ['/v/b.md', '/v/c.md'], expanded: '/v/b.md' },
    })
    const before = captured.editorOpeners.filter((entry) => entry.path === '/v/b.md').at(-1)?.open
    expect(before).toBeDefined()

    act(() => [...el.querySelectorAll<HTMLButtonElement>('.right-panel__header')][1]?.click())

    const after = captured.editorOpeners.filter((entry) => entry.path === '/v/b.md').at(-1)?.open
    expect(after).toBe(before)
  })

  it('does not rerender retained editor trees when only a right header collapses or expands', async () => {
    captured.editorOpeners = []
    const { el } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      rightPanel: { open: true, width: 440, items: ['/v/b.md'], expanded: '/v/b.md' },
    })
    const count = (path: string) => captured.editorOpeners.filter((entry) => entry.path === path).length
    const before = { main: count('/v/a.md'), right: count('/v/b.md') }

    const header = el.querySelector<HTMLButtonElement>('.right-panel__header')!
    act(() => header.click())
    expect({ main: count('/v/a.md'), right: count('/v/b.md') }).toEqual(before)

    act(() => header.click())
    expect({ main: count('/v/a.md'), right: count('/v/b.md') }).toEqual(before)
  })

  it('wires the keyboard-equivalent move commands through one-owner workspace transfers', async () => {
    const { el, bridge } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md', '/v/b.md'],
      rightPanel: { open: true, width: 440, items: ['/v/c.md'], expanded: '/v/c.md' },
    })
    const tabA = el.querySelector<HTMLElement>('[role="tab"][title="/v/a.md"]')?.closest<HTMLElement>('.tabbar__tab')
    act(() => void tabA?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Move to')?.click())
    const moveToRight = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Right panel')
    act(() => moveToRight?.click())
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/b.md'], '/v/b.md', { open: true, width: 440, items: ['/v/c.md', '/v/a.md'], expanded: '/v/a.md' }))

    const rightC = [...el.querySelectorAll<HTMLElement>('.right-panel__header')].find((item) => item.textContent?.includes('c'))
    act(() => void rightC?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    const moveToMain = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Move to main tabs')
    act(() => moveToMain?.click())
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote(['/v/b.md', '/v/c.md'], '/v/c.md', { open: true, width: 440, items: ['/v/a.md'], expanded: '/v/a.md' }))
  })
})

describe('App external-rename banner (Links E1c, GRO-2242)', () => {
  const record = (path: string, over: Partial<IndexRecord> = {}): IndexRecord => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    return { path, name, basename: name.replace(/\.md$/i, ''), title: name.replace(/\.md$/i, ''), folder: '', ext: 'md', size: 7, ctime: 1, mtime: 100, properties: {}, aliases: [], tags: [], links: [], embeds: [], ...over }
  }
  /** A references B; B2 is the externally renamed B — the post-rename index snapshot. */
  const records = [record('/v/A.md', { links: ['B'], size: 20, mtime: 5 }), record('/v/B2.md')]
  const coldDiff = {
    root: '/v',
    scannedAt: 1,
    cacheStatus: 'hit' as const,
    added: [{ path: '/v/B2.md', size: 7, mtime: 100 }],
    removed: [{ path: '/v/B.md', size: 7, mtime: 100 }],
    changed: [],
  }

  // These two mount by hand (not via mount()): the index/coldDiff stubs must be in place
  // BEFORE the first render, or the first snapshot lands empty and the cold read is spent.

  it('the cold-start feed banners passively: names root-relative, N from the engine, no rewrite before confirmation', async () => {
    const files = { '/v/A.md': { content: 'See [[B]] and [[B|Bee]].\n', mtime: 1 } }
    const b = installBridge(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, files)
    b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids: true })
    b.bridge.coldDiff.mockResolvedValue(coldDiff as never)
    await storage.init()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<StrictMode><App /></StrictMode>))
    await act(async () => {})
    const el = container
    const banner = el.querySelector('.rename-banner')
    expect(banner).not.toBeNull()
    expect(banner?.textContent).toContain('Looks like B.md became B2.md — update 1 link?')
    expect(banner?.getAttribute('role')).toBe('status') // passive: a status region, never a dialog
    expect(b.bridge.writeFile).not.toHaveBeenCalled() // confirm-first, ALWAYS (locked)
    expect(b.bridge.file.repairRename).not.toHaveBeenCalled()

    // Update → repair (store/tabs follow via the existing push) + engine rewrite + summary notice.
    await act(async () => el.querySelectorAll<HTMLButtonElement>('.rename-banner button')[0]?.click())
    expect(b.bridge.file.repairRename).toHaveBeenCalledWith({ oldPath: '/v/B.md', newPath: '/v/B2.md' })
    expect(files['/v/A.md'].content).toBe('See [[B2]] and [[B2|Bee]].\n')
    expect(el.querySelector('.link-notice')?.textContent).toBe('Updated links in 1 page')
    expect(el.querySelector('.rename-banner')).toBeNull()
  })

  it('Dismiss drops the hypothesis: no repair, no rewrite, banner gone', async () => {
    const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
    const b = installBridge(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, files)
    b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids: true })
    b.bridge.coldDiff.mockResolvedValue(coldDiff as never)
    await storage.init()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<StrictMode><App /></StrictMode>))
    await act(async () => {})
    const el = container
    expect(el.querySelector('.rename-banner')).not.toBeNull()
    await act(async () => el.querySelectorAll<HTMLButtonElement>('.rename-banner button')[1]?.click())
    expect(el.querySelector('.rename-banner')).toBeNull()
    expect(b.bridge.file.repairRename).not.toHaveBeenCalled()
    expect(b.bridge.writeFile).not.toHaveBeenCalled()
    expect(files['/v/A.md'].content).toBe('See [[B]].\n')
  })
})

/**
 * The ONE rename door (⚡ YAZ-888, amending decision E / GRO-2096 for NAME changes): every
 * gesture — the sidebar's inline rename, its drag-move, the page title — arrives at App as
 * (oldPath, newPath), and the rule is asked here and nowhere else. A changed NAME confirms
 * first with the honest count; a MOVE asks nothing, and clears no value (YAZ-4713 C9).
 */
describe('App rename door (⚡ YAZ-888)', () => {
  const record = (path: string, over: Partial<IndexRecord> = {}): IndexRecord => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const rel = path.slice('/v/'.length)
    return { path, name, basename: name.replace(/\.md$/i, ''), title: name.replace(/\.md$/i, ''), folder: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '', ext: 'md', size: 7, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [], ...over }
  }
  /** A references B by name; R references Docs/N by path — one file case, one folder case. */
  const records = [record('/v/A.md', { links: ['B'] }), record('/v/B.md'), record('/v/R.md', { links: ['Docs/N'] }), record('/v/Docs/N.md')]
  const identity = (): IdentityFixture => ({ id: 'w1', root: '/v', file: null, tabs: [] })
  const feed = (b: ReturnType<typeof installBridge>) => b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids: true })
  const sheetText = (el: HTMLElement) => el.querySelector('.confirm__text')?.textContent
  const sheetBtn = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('.confirm__btn')].find((b) => b.textContent === label)
  /** "Ask before renaming" switched off (YAZ-2420 3C1). */
  const askOff = (): AppState => ({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, confirmRename: false } })

  it('a NAME change asks first, with the honest count — and confirming runs the whole pipeline', async () => {
    const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
    const { bridge, el } = await mount(defaultAppState(), identity(), files, feed)
    await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    expect(sheetText(el)).toBe("Rename 'B' to 'B2'? Links in 1 page will be updated.")
    expect(bridge.file.rename).not.toHaveBeenCalled() // nothing moves before the beat

    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/B.md', newPath: '/v/B2.md' })
    expect(files['/v/A.md'].content).toBe('See [[B2]].\n') // links ALWAYS follow on confirm (locked)
    expect(el.querySelector('.confirm')).toBeNull()
  })

  it('YAZ-2690 D2: Rename with "Don\'t ask me again" ticked renames and turns "Ask before renaming" off — the next rename asks nothing; Cancel with it ticked changes no setting', async () => {
    const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
    const { bridge, el } = await mount(defaultAppState(), identity(), files, feed)
    const tick = () => act(() => el.querySelector<HTMLInputElement>('.confirm__ask input')?.click())
    await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    tick()
    await act(async () => sheetBtn(el, 'Cancel')?.click())
    expect([bridge.file.rename.mock.calls.length, bridge.state.setSettings.mock.calls.length]).toEqual([0, 0])
    await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    expect(el.querySelector<HTMLInputElement>('.confirm__ask input')?.checked).toBe(false) // a new sheet: not ticked
    tick()
    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/B.md', newPath: '/v/B2.md' })
    expect(bridge.state.setSettings).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ confirmRename: false }))
    // The next rename asks nothing.
    await act(async () => await captured.sidebar?.onRenameFile('/v/C.md', '/v/C2.md', 'file'))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/C.md', newPath: '/v/C2.md' })
  })

  it('"Ask before renaming" off: a file rename runs with no sheet, and the links still follow with their notice (YAZ-2420 3C1)', async () => {
    const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
    const { bridge, el } = await mount(askOff(), identity(), files, feed)
    await act(async () => await captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: '/v/B.md', newPath: '/v/B2.md' })
    expect(files['/v/A.md'].content).toBe('See [[B2]].\n')
    // The toast says the rename with its Undo (YAZ-3268 D18), then the links that followed.
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Renamed to "B2". Updated links in 1 page')
  })

  it('YAZ-3303 D2 (YAZ-3335): a rename whose link update skipped a page says so, also with "Move, rename or delete" Off', async () => {
    for (const noticeUndo of [true, false]) {
      const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
      const state = askOff()
      state.settings = { ...state.settings, noticeUndo }
      const { bridge, el } = await mount(state, identity(), files, feed)
      bridge.writeFile.mockImplementation(async ({ path }: { path: string; content: string }) => Promise.reject({ code: 'IO', message: `busy ${path}` }))
      await act(async () => await captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
      expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: '/v/B.md', newPath: '/v/B2.md' })
      expect([noticeUndo, el.querySelector('.link-notice__text')?.textContent]).toEqual([noticeUndo, 'Renamed to "B2". Updated links in 0 pages; 1 skipped (unsaved changes)'])
      act(() => root?.unmount())
    }
  })

  it('YAZ-3337: the toast of an undo or a redo of a move says the links that followed, and a page it skipped (replayNotice)', () => {
    const n = [{ name: 'N.md', kind: 'file' as const }]
    expect(replayNotice('undo', n, [], { updated: 0, skipped: 1 })).toBe('Moved back 1 file (N.md). Updated links in 0 pages; 1 skipped (unsaved changes)')
    expect(replayNotice('redo', n, [], { updated: 1, skipped: 0 })).toBe('Moved 1 file (N.md). Updated links in 1 page')
    expect(replayNotice('undo', n, [])).toBe('Moved back 1 file (N.md)')
    expect(replayNotice('undo', [], ['N — moved again'], { updated: 0, skipped: 1 })).toBe("Can't undo: N — moved again")
  })

  it('YAZ-3303 D2 (YAZ-3337): an undo and a redo of a move whose link update skipped a page say so, also with "Move, rename or delete" Off', async () => {
    const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)) })
    const key = (shiftKey: boolean) => act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: shiftKey ? 'Z' : 'z', metaKey: true, shiftKey, bubbles: true, cancelable: true })))
    const busy = async ({ path }: { path: string; content: string }) => Promise.reject({ code: 'IO', message: `busy ${path}` })
    for (const noticeUndo of [true, false]) {
      // The redo: N goes out of Docs, back in (⌘Z), then out again (⌘⇧Z) while R cannot be written.
      const files = { '/v/R.md': { content: 'See [[Docs/N]].\n', mtime: 1 } }
      const state = askOff()
      state.settings = { ...state.settings, noticeUndo }
      const redo = await mount(state, identity(), files, feed)
      await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: '/v/Docs/N.md', newPath: '/v/N.md', kind: 'file' }]))
      key(false)
      await settle()
      files['/v/R.md'].content = 'See [[Docs/N]].\n'
      redo.bridge.writeFile.mockImplementation(busy)
      key(true)
      await settle()
      expect([noticeUndo, redo.el.querySelector('.link-notice__text')?.textContent]).toEqual([noticeUndo, 'Moved 1 file (N.md). Updated links in 0 pages; 1 skipped (unsaved changes)'])
      act(() => root?.unmount())

      // The undo: N goes from Docs to Other, then back (⌘Z) while R cannot be written. The index first
      // holds the moved link, as the watcher gives it after the move.
      const again = { '/v/R.md': { content: 'See [[Docs/N]].\n', mtime: 1 } }
      const undo = await mount(state, identity(), again, feed)
      await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: '/v/Docs/N.md', newPath: '/v/Other/N.md', kind: 'file' }]))
      const moved = [record('/v/A.md', { links: ['B'] }), record('/v/B.md'), record('/v/R.md', { links: ['Other/N'] }), record('/v/Other/N.md')]
      undo.bridge.index.mockResolvedValue({ root: '/v', records: moved, folders: [], generatedAt: 2, ids: true })
      undo.bridge.writeFile.mockImplementation(busy)
      key(false)
      await settle()
      expect([noticeUndo, undo.el.querySelector('.link-notice__text')?.textContent]).toEqual([noticeUndo, 'Moved back 1 file (N.md). Updated links in 0 pages; 1 skipped (unsaved changes)'])
      act(() => root?.unmount())
    }
  })

  it('a MOVE stays silent: no sheet, the rename runs straight through', async () => {
    const { bridge, el } = await mount(defaultAppState(), identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, feed)
    await act(async () => await captured.sidebar?.onRenameFile('/v/B.md', '/v/Docs/B.md', 'file'))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/B.md', newPath: '/v/Docs/B.md' })
    // A drag of one row is a move gesture of one (YAZ-3250 D1): its toast says so.
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Moved 1 file (B.md)')
    expect(el.querySelector('.link-notice__action')?.textContent).toBe('Undo') // YAZ-3255 D11
  })

  /** A move never deletes values (YAZ-4713 C9): no sheet asks before one, and no page is written for it. */
  describe('a move never deletes values (YAZ-4713 C9)', () => {
    const HIRING = '3y7505rsr6fd'
    const TEAM = 'mzf9cjhn02vm'
    const ARCHIVE = 'a1b2c3d4e5f6'
    const GONE = 'n0f01der0000' // no folder has it
    const NOOR = '/v/Team/Hiring/Noor.md'
    const held = `---\nin:\n  ${TEAM}:\n    Rank: 2\n  ${HIRING}:\n    Status: Interview\n---\nBody\n`
    const snapshot = (noor: Record<string, unknown> = { in: { [TEAM]: { Rank: 2 }, [HIRING]: { Status: 'Interview' } } }) => ({
      root: '/v',
      records: [record(NOOR, { properties: noor }), record('/v/Team/Hiring/Plain.md'), record('/v/Team/Hiring/Lost.md', { properties: { in: { [GONE]: { Rank: 1 } } } })],
      folders: [record('/v/Team/.folder.md', { id: TEAM, title: 'Team' }), record('/v/Team/Archive/.folder.md', { id: ARCHIVE, title: 'Archive' }), record('/v/Team/Hiring/.folder.md', { id: HIRING, title: 'Hiring' })],
      generatedAt: 1,
      ids: true,
    })
    // The disk as it is once the rename has landed: the page is at its new place.
    const moved = () => ({ '/v/Team/Archive/Noor.md': { content: held, mtime: 1 }, '/v/Team/Archive/Plain.md': { content: 'Body\n', mtime: 1 } })
    const mountTeam = (files: Record<string, { content: string; mtime: number }> = moved()) => mount(defaultAppState(), identity(), files, (b) => b.bridge.index.mockResolvedValue(snapshot()))
    const drag = (oldPath: string, newPath: string) => act(async () => await captured.sidebar?.onRenameFile(oldPath, newPath, 'file'))

    it('a page moved to a place where a folder that showed it no longer does: no sheet, the move runs at once, and every value stays — Hiring’s block too (D20 and D21 are gone)', async () => {
      const files = moved()
      const { bridge, el } = await mountTeam(files)
      await drag(NOOR, '/v/Team/Archive/Noor.md')
      expect(el.querySelector('.confirm')).toBeNull()
      expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: NOOR, newPath: '/v/Team/Archive/Noor.md' })
      expect(files['/v/Team/Archive/Noor.md'].content).toBe(held)
      expect(bridge.writeFile).not.toHaveBeenCalled()
    })

    it('any other move — under the same folders, of a page with no values, of one whose block names no folder: no sheet, and no page is read or written', async () => {
      const files = moved()
      const { bridge, el } = await mountTeam(files)
      bridge.readFile.mockClear()
      for (const [from, to] of [
        ['/v/Team/Hiring/Plain.md', '/v/Team/Archive/Plain.md'],
        ['/v/Team/Hiring/Lost.md', '/v/Team/Archive/Lost.md'],
        [NOOR, '/v/Team/Hiring/Sub/Noor.md'],
      ]) {
        await drag(from, to)
        expect(el.querySelector('.confirm')).toBeNull()
        expect(bridge.file.rename).toHaveBeenLastCalledWith({ oldPath: from, newPath: to })
      }
      // A page that holds nothing stale is not read at all.
      expect(bridge.readFile).not.toHaveBeenCalled()
      expect(bridge.writeFile).not.toHaveBeenCalled()
    })

    // The ID vault's half is every other test of this block.
    it('in a vault that does not use IDs a move and a rename ask nothing about values and write nothing: every `in:` block stays byte for byte (YAZ-2523 V13)', async () => {
      // As such a vault's index hands them out: `in` is a property like any other, and no folder has an id.
      const plain = { ...snapshot(), folders: snapshot().folders.map(({ id: _id, ...folder }) => folder), ids: false }
      const places = ['/v/Team/Archive/Noor.md', '/v/Noor.md', '/v/Team/Hiring/Noor Khan.md']
      const files = Object.fromEntries(places.map((place) => [place, { content: held, mtime: 1 }]))
      const { bridge, el } = await mount(askOff(), identity(), files, (b) => b.bridge.index.mockResolvedValue(plain))
      for (const place of places) {
        await drag(NOOR, place)
        expect(el.querySelector('.confirm')).toBeNull()
        expect(bridge.file.rename).toHaveBeenLastCalledWith({ oldPath: NOOR, newPath: place })
        expect(files[place].content).toBe(held)
      }
      expect(bridge.writeFile).not.toHaveBeenCalled()
    })

    it('a rename that only changes the name: the rename sheet as today, never this one', async () => {
      const { el } = await mountTeam()
      await act(async () => void captured.sidebar?.onRenameFile(NOOR, '/v/Team/Hiring/Noor Khan.md', 'file'))
      expect(sheetText(el)).toBe("Rename 'Noor' to 'Noor Khan'? No other pages link to it.")
      expect([...el.querySelectorAll('.confirm__btn')].map((b) => b.textContent)).toEqual(['Cancel', 'Rename'])
      expect(el.querySelector('.confirm__btn--danger')).toBeNull()
    })

    it('a title edit of a page that holds a folder’s values: the rename sheet, never this one, and the values stay (YAZ-2420 D16)', async () => {
      const files = { [NOOR]: { content: held, mtime: 1 } }
      const { bridge, el } = await mountTeam(files)
      await act(async () => void captured.sidebar?.onRetitle(NOOR, 'Noor Khan', 'file'))
      expect(sheetText(el)).toBe("Rename 'Noor' to 'Noor Khan'? No links need updating.")
      expect([...el.querySelectorAll('.confirm__btn')].map((b) => b.textContent)).toEqual(['Cancel', 'Rename'])
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(bridge.file.retitle).toHaveBeenCalledExactlyOnceWith({ path: NOOR, title: 'Noor Khan' })
      expect(files[NOOR].content).toBe(held)
    })

    /** One door for a list of moves (YAZ-3250 D1): one D21 sheet for the whole list, then each move as one drag runs. */
    describe('a list of moves (YAZ-3250 D1)', () => {
      const PLAIN = '/v/Team/Hiring/Plain.md'
      const LOST = '/v/Team/Hiring/Lost.md'
      const moveAll = (moves: { oldPath: string; newPath: string; kind: 'file' | 'dir' }[]) => act(async () => await captured.sidebar?.onMoveEntries(moves))
      const notice = (el: HTMLElement) => el.querySelector('.link-notice__text')?.textContent

      it('nothing to clear: no sheet, each item moves in the order given, an item already in its folder is no move (S7), and one toast says how many moved (S1, S3)', async () => {
        const { bridge, el } = await mountTeam()
        await moveAll([
          { oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' },
          { oldPath: PLAIN, newPath: PLAIN, kind: 'file' },
          { oldPath: NOOR, newPath: '/v/Team/Hiring/Sub/Noor.md', kind: 'file' },
          { oldPath: PLAIN, newPath: '/v/Team/Archive/Plain.md', kind: 'file' },
        ])
        expect(el.querySelector('.confirm')).toBeNull()
        expect(bridge.file.rename.mock.calls.map(([req]) => req.oldPath)).toEqual([LOST, NOOR, PLAIN])
        expect(notice(el)).toBe('Moved 3 files (Lost.md, Noor.md, Plain.md)')
        expect(el.querySelector('.link-notice')?.getAttribute('data-icon')).toBe('paste')
      })

      it('a list whose pages leave folders: no sheet, every move runs, and every value stays (C9)', async () => {
        const files = moved()
        const { bridge, el } = await mountTeam(files)
        const list = [
          { oldPath: NOOR, newPath: '/v/Team/Archive/Noor.md', kind: 'file' as const },
          { oldPath: PLAIN, newPath: '/v/Team/Archive/Plain.md', kind: 'file' as const },
        ]
        await moveAll(list)
        expect(el.querySelector('.confirm')).toBeNull()
        expect(bridge.file.rename.mock.calls.map(([req]) => req)).toEqual(list.map(({ oldPath, newPath }) => ({ oldPath, newPath })))
        expect(files['/v/Team/Archive/Noor.md'].content).toBe(held)
        expect(notice(el)).toBe('Moved 2 files (Noor.md, Plain.md)')
      })

      it('a name that already exists: that item stays, the rest move, and ONE notice names it (S11)', async () => {
        const { bridge, el } = await mountTeam()
        bridge.file.rename.mockImplementation(async ({ oldPath, newPath }: { oldPath: string; newPath: string }) => {
          if (oldPath === PLAIN) throw { code: 'ALREADY_EXISTS', message: 'path already exists', path: newPath }
          return { oldPath, newPath }
        })
        await moveAll([
          { oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' },
          { oldPath: PLAIN, newPath: '/v/Team/Archive/Plain.md', kind: 'file' },
          { oldPath: NOOR, newPath: '/v/Team/Hiring/Sub/Noor.md', kind: 'file' },
        ])
        expect(bridge.file.rename).toHaveBeenCalledTimes(3)
        expect(notice(el)).toBe('Moved 2 files (Lost.md, Noor.md), skipped 1: Plain already exists')
      })

      it('a move gesture that lands one or many items plays ONE land sound; one that moves nothing plays none (YAZ-3267 D15, S54, S56)', async () => {
        const { bridge } = await mountTeam()
        await moveAll([
          { oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' },
          { oldPath: NOOR, newPath: '/v/Team/Hiring/Sub/Noor.md', kind: 'file' },
        ])
        expect(bridge.app.sound.mock.calls).toEqual([['land']])
        await act(async () => await captured.sidebar?.onRenameFile(PLAIN, '/v/Team/Archive/Plain.md', 'file'))
        expect(bridge.app.sound.mock.calls).toEqual([['land'], ['land']])
        bridge.file.rename.mockRejectedValue({ code: 'ALREADY_EXISTS', message: 'path already exists', path: '/v/Team/Archive/Lost.md' })
        await moveAll([{ oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' }])
        await moveAll([{ oldPath: PLAIN, newPath: PLAIN, kind: 'file' }]) // already there: no move (S7)
        expect(bridge.app.sound).toHaveBeenCalledTimes(2)
      })

      it('a drop of two folders reads the vault\u2019s file list once for the whole gesture (audit 6)', async () => {
        const { bridge } = await mountTeam()
        const reads = bridge.tree.mock.calls.length
        await moveAll([
          { oldPath: '/v/Team/Archive', newPath: '/v/Archive', kind: 'dir' },
          { oldPath: '/v/Team/Other', newPath: '/v/Other', kind: 'dir' },
        ])
        expect(bridge.file.rename).toHaveBeenCalledTimes(2)
        expect(bridge.tree.mock.calls.length - reads).toBe(1)
      })

    })

    /** Undo and redo a move (YAZ-3255 D10, D11; S33 to S42): App's per-window list, through the same door. */
    describe('undo and redo a move (YAZ-3255)', () => {
      const ARCHIVED = '/v/Team/Archive/Noor.md'
      const PLAIN = '/v/Team/Hiring/Plain.md'
      const LOST = '/v/Team/Hiring/Lost.md'
      const chord = (shiftKey = false) => new KeyboardEvent('keydown', { key: shiftKey ? 'Z' : 'z', metaKey: true, shiftKey, bubbles: true, cancelable: true })
      /** Let every await of a move list run out. */
      const settle = () => act(async () => {
        for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0))
      })
      const press = async (shiftKey = false, target: EventTarget = document.body) => {
        const event = chord(shiftKey)
        act(() => void target.dispatchEvent(event))
        await settle()
        return event
      }
      const toast = (el: HTMLElement) => ({ text: el.querySelector('.link-notice__text')?.textContent, action: el.querySelector('.link-notice__action')?.textContent })
      const renames = (bridge: ReturnType<typeof installBridge>['bridge']) => bridge.file.rename.mock.calls.map(([req]) => [req.oldPath, req.newPath])
      type Disk = Record<string, { content: string; mtime: number }>
      /** The disk as main moves it: an item that is gone fails NOT_FOUND, a taken place ALREADY_EXISTS (S36). */
      const realDisk = (bridge: ReturnType<typeof installBridge>['bridge'], files: Disk) =>
        bridge.file.rename.mockImplementation(async ({ oldPath, newPath }: { oldPath: string; newPath: string }) => {
          if (files[oldPath] === undefined) throw { code: 'NOT_FOUND', message: 'path does not exist', path: oldPath }
          if (files[newPath] !== undefined) throw { code: 'ALREADY_EXISTS', message: 'path already exists', path: newPath }
          files[newPath] = files[oldPath]
          delete files[oldPath]
          return { oldPath, newPath, kind: 'file' }
        })

      it('a drag, then ⌘Z: it moves back with every value, and the toast says "Moved back 1 file (Noor.md)" with Redo; ⌘⇧Z moves it again (S33, S37, D11; YAZ-4713 C9)', async () => {
        const files: Disk = { [NOOR]: { content: held, mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        await drag(NOOR, ARCHIVED)
        await settle()
        expect(files[ARCHIVED].content).toBe(held)
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Noor.md)', action: 'Undo' })

        const undo = await press()
        expect(undo.defaultPrevented).toBe(true)
        expect(renames(bridge)).toEqual([[NOOR, ARCHIVED], [ARCHIVED, NOOR]])
        expect(files[NOOR].content).toBe(held) // nothing was cleared, so nothing comes back
        expect(toast(el)).toEqual({ text: 'Moved back 1 file (Noor.md)', action: 'Redo' })
        expect(el.querySelector('.link-notice')?.getAttribute('data-icon')).toBe('paste')

        const redo = await press(true)
        expect(redo.defaultPrevented).toBe(true)
        expect(el.querySelector('.confirm')).toBeNull()
        expect(renames(bridge)).toEqual([[NOOR, ARCHIVED], [ARCHIVED, NOOR], [NOOR, ARCHIVED]])
        expect(files[ARCHIVED].content).toBe(held)
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Noor.md)', action: 'Undo' })

        // The redone gesture is on the undo list again: the toast's Undo moves it back.
        await act(async () => el.querySelector<HTMLButtonElement>('.link-notice__action')?.click())
        await settle()
        expect(files[NOOR].content).toBe(held)
        expect(toast(el)).toEqual({ text: 'Moved back 1 file (Noor.md)', action: 'Redo' })
      })

      it('an item that moved again does not move back: "Can\u2019t undo: Plain moved again", and the rest move back; redo moves only what moved back (S36)', async () => {
        const files: Disk = { [LOST]: { content: 'Body\n', mtime: 1 }, [PLAIN]: { content: 'Body\n', mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        await act(async () => await captured.sidebar?.onMoveEntries([
          { oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' },
          { oldPath: PLAIN, newPath: '/v/Team/Archive/Plain.md', kind: 'file' },
        ]))
        await settle()
        expect(toast(el).text).toBe('Moved 2 files (Lost.md, Plain.md)')
        delete files['/v/Team/Archive/Plain.md'] // another window moved it on

        await press()
        // Newest first: Plain, then Lost.
        expect(renames(bridge).slice(2)).toEqual([['/v/Team/Archive/Plain.md', PLAIN], ['/v/Team/Archive/Lost.md', LOST]])
        expect(files[LOST]).toBeDefined()
        expect(toast(el)).toEqual({ text: "Moved back 1 file (Lost.md). Can't undo: Plain moved again", action: 'Redo' })

        await press(true)
        expect(renames(bridge).slice(4)).toEqual([[LOST, '/v/Team/Archive/Lost.md']])
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Lost.md)', action: 'Undo' })
      })

      it('with nothing to undo or redo the key passes through (S35); the editor keeps ⌘Z (S34); a new move empties the redo list (S38)', async () => {
        const files: Disk = { [LOST]: { content: 'Body\n', mtime: 1 }, [PLAIN]: { content: 'Body\n', mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        expect((await press()).defaultPrevented).toBe(false)
        expect((await press(true)).defaultPrevented).toBe(false)
        expect(bridge.file.rename).not.toHaveBeenCalled()

        await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' }]))
        await settle()
        const editor = document.createElement('div')
        editor.setAttribute('contenteditable', 'true')
        el.querySelector('.app')?.append(editor)
        expect((await press(false, editor)).defaultPrevented).toBe(false)
        expect(bridge.file.rename).toHaveBeenCalledTimes(1)

        await press()
        expect(files[LOST]).toBeDefined()
        await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: PLAIN, newPath: '/v/Team/Archive/Plain.md', kind: 'file' }]))
        await settle()
        const calls = bridge.file.rename.mock.calls.length
        expect((await press(true)).defaultPrevented).toBe(false) // the undone Lost move is no longer there to redo
        expect(bridge.file.rename).toHaveBeenCalledTimes(calls)
      })

      it('a Paste of a Cut is in the list: its Undo moves it back, every value with it (S39)', async () => {
        const files: Disk = { [ARCHIVED]: { content: held, mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        act(() => captured.sidebar?.onMoved({ moves: [{ oldPath: NOOR, newPath: ARCHIVED, kind: 'file' }] }, 'Pasted 1 file (Noor.md)', false))
        expect(toast(el)).toEqual({ text: 'Pasted 1 file (Noor.md)', action: 'Undo' })
        await act(async () => el.querySelector<HTMLButtonElement>('.link-notice__action')?.click())
        await settle()
        expect(renames(bridge)).toEqual([[ARCHIVED, NOOR]])
        expect(files[NOOR].content).toBe(held)
        expect(toast(el)).toEqual({ text: 'Moved back 1 file (Noor.md)', action: 'Redo' })
      })

      it('a move in from Finder: Undo puts the items back in their Finder folder through the same door, and Redo moves them in again (S40)', async () => {
        const PLAN = '/v/Team/Plan.md'
        const DOWNLOADS = '/Users/yasin/Downloads/Plan.md'
        const files: Disk = { [PLAN]: { content: 'Body\n', mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        act(() => captured.sidebar?.onMoved({ moves: [{ oldPath: DOWNLOADS, newPath: PLAN, kind: 'file' }] }, 'Moved 1 file (Plan.md) from Finder', false))
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Plan.md) from Finder', action: 'Undo' })
        await press()
        expect(renames(bridge)).toEqual([[PLAN, DOWNLOADS]])
        expect(files[DOWNLOADS]).toBeDefined()
        expect(bridge.writeFile).not.toHaveBeenCalled() // outside the vault: no link and no value is written
        expect(toast(el)).toEqual({ text: 'Moved back 1 file (Plan.md)', action: 'Redo' })
        await act(async () => el.querySelector<HTMLButtonElement>('.link-notice__action')?.click())
        await settle()
        expect(renames(bridge)).toEqual([[PLAN, DOWNLOADS], [DOWNLOADS, PLAN]])
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Plan.md)', action: 'Undo' })
      })

      it('a move in from Finder of a PDF: Undo and Redo move it too — a move over the vault\u2019s edge reads no file list (S37, S40, audit 3)', async () => {
        const PDF = '/v/Team/Scan.pdf'
        const DOWNLOADS = '/Users/yasin/Downloads/Scan.pdf'
        const files: Disk = { [PDF]: { content: '%PDF', mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        act(() => captured.sidebar?.onMoved({ moves: [{ oldPath: DOWNLOADS, newPath: PDF, kind: 'file' }] }, 'Moved 1 file (Scan.pdf) from Finder', false))
        await press()
        expect(renames(bridge)).toEqual([[PDF, DOWNLOADS]])
        expect(toast(el)).toEqual({ text: 'Moved back 1 file (Scan.pdf)', action: 'Redo' })
        await press(true)
        expect(renames(bridge)).toEqual([[PDF, DOWNLOADS], [DOWNLOADS, PDF]])
        expect(files[PDF]).toBeDefined()
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Scan.pdf)', action: 'Undo' })
      })

      it('an undo or a redo that moves nothing for a passing reason keeps its gesture: the next key tries again (audit 21); one whose every item moved again does not', async () => {
        const MOVED = '/v/Team/Archive/Lost.md'
        const files: Disk = { [LOST]: { content: 'Body\n', mtime: 1 } }
        const { bridge, el } = await mountTeam(files)
        realDisk(bridge, files)
        await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: LOST, newPath: MOVED, kind: 'file' }]))
        await settle()
        bridge.file.rename.mockRejectedValueOnce({ code: 'IO_ERROR', message: 'the disk is busy', path: MOVED })
        await press()
        expect(toast(el).text).toBe("Can't undo: Lost — the disk is busy")
        expect((await press()).defaultPrevented).toBe(true)
        expect(files[LOST]).toBeDefined()
        bridge.file.rename.mockRejectedValueOnce({ code: 'IO_ERROR', message: 'the disk is busy', path: LOST })
        await press(true)
        expect((await press(true)).defaultPrevented).toBe(true)
        expect(files[MOVED]).toBeDefined()
        delete files[MOVED] // another window moved it on
        await press()
        expect(toast(el).text).toBe("Can't undo: Lost moved again")
        expect((await press()).defaultPrevented).toBe(false) // the gesture is gone: nothing is left to undo
      })

      it('an undo and a redo that move items play one land sound each; a Paste of a Cut or a move in from Finder plays one through App\u2019s door; one that moves nothing plays none (YAZ-3267 D15, S54, S56)', async () => {
        const files: Disk = { [LOST]: { content: 'Body\n', mtime: 1 }, [PLAIN]: { content: 'Body\n', mtime: 1 } }
        const { bridge } = await mountTeam(files)
        realDisk(bridge, files)
        await act(async () => await captured.sidebar?.onMoveEntries([
          { oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' },
          { oldPath: PLAIN, newPath: '/v/Team/Archive/Plain.md', kind: 'file' },
        ]))
        await settle()
        expect(bridge.app.sound.mock.calls).toEqual([['land']])
        await press()
        expect(bridge.app.sound.mock.calls).toEqual([['land'], ['land']])
        await press(true)
        expect(bridge.app.sound.mock.calls).toEqual([['land'], ['land'], ['land']])
        // An undo that moves nothing: no sound.
        bridge.file.rename.mockRejectedValue({ code: 'IO_ERROR', message: 'the disk is busy', path: LOST })
        await press()
        expect(bridge.app.sound).toHaveBeenCalledTimes(3)
        act(() => captured.sidebar?.onMoved({ moves: [{ oldPath: '/Users/yasin/Downloads/Plan.md', newPath: '/v/Team/Plan.md', kind: 'file' }] }, 'Moved 1 item from Finder', false))
        expect(bridge.app.sound.mock.calls).toEqual([['land'], ['land'], ['land'], ['land']])
      })

      it('the lists empty when the window\u2019s vaults change: ⌘Z then moves nothing (S42, audit 2)', async () => {
        const files: Disk = { [LOST]: { content: 'Body\n', mtime: 1 } }
        const { bridge, emitFileRenamed } = await mountTeam(files)
        realDisk(bridge, files)
        await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' }]))
        await settle()
        await act(async () => emitFileRenamed('/v', '/w', 'dir'))
        expect((await press()).defaultPrevented).toBe(false)
        expect(bridge.file.rename).toHaveBeenCalledTimes(1)
      })

      it('a toast on screen when the lists empty keeps its text and loses its dead Undo button (YAZ-3255 nit)', async () => {
        const files: Disk = { [LOST]: { content: 'Body\n', mtime: 1 } }
        const { bridge, el, emitFileRenamed } = await mountTeam(files)
        realDisk(bridge, files)
        await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: LOST, newPath: '/v/Team/Archive/Lost.md', kind: 'file' }]))
        await settle()
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Lost.md)', action: 'Undo' })
        await act(async () => emitFileRenamed('/v', '/w', 'dir'))
        expect(toast(el)).toEqual({ text: 'Moved 1 file (Lost.md)', action: undefined })
      })
    })

  })

  /** A title edit is the same door (YAZ-2420 D16): the same sheet, the same pipeline, another bridge call. */
  describe('a title edit (YAZ-2420 D16)', () => {
    const ID = 'k3m9x2pq7abc'
    const ABDUL = `/v/abdul-${ID}.md`
    const RENAMED = `/v/up-001-abdul-${ID}.md`
    const titled = [record('/v/A.md', { links: ['Abdul'] }), record('/v/ById.md', { links: [ID] }), record(ABDUL, { id: ID, title: 'Abdul', properties: { id: ID, title: 'Abdul' } })]
    const feedTitled = (b: ReturnType<typeof installBridge>) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records: titled, folders: [], generatedAt: 1, ids: true })
      b.bridge.file.retitle.mockResolvedValue({ oldPath: ABDUL, newPath: RENAMED, kind: 'file' })
    }
    const pages = () => ({ '/v/A.md': { content: 'See [[Abdul]].\n', mtime: 1 }, '/v/ById.md': { content: `See [[${ID}]].\n`, mtime: 1 } })

    it('asks first, counting the pages whose links spell the old title, and confirming retitles through the whole pipeline: `[[Old title]]` becomes `[[New title]]`, an id link is neither counted nor rewritten', async () => {
      const files = pages()
      const { bridge, el } = await mount(defaultAppState(), identity(), files, feedTitled)
      await act(async () => void captured.sidebar?.onRetitle(ABDUL, 'UP-001 - Abdul', 'file'))
      expect(sheetText(el)).toBe("Rename 'Abdul' to 'UP-001 - Abdul'? Links in 1 page will be updated.")
      expect(bridge.file.retitle).not.toHaveBeenCalled() // nothing is written before the beat

      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(bridge.file.retitle).toHaveBeenCalledExactlyOnceWith({ path: ABDUL, title: 'UP-001 - Abdul' })
      expect(bridge.file.rename).not.toHaveBeenCalled()
      expect(files['/v/A.md'].content).toBe('See [[UP-001 - Abdul]].\n')
      expect(files['/v/ById.md'].content).toBe(`See [[${ID}]].\n`)
      // The toast says the rename with its Undo (YAZ-3268 D18), then the links that followed.
      expect(el.querySelector('.link-notice__text')?.textContent).toBe('Renamed to "UP-001 - Abdul". Updated links in 1 page')
    })

    it('"Ask before renaming" off: a title edit runs with no sheet, and the links that spelled the old title still follow (YAZ-2420 3C1)', async () => {
      const files = pages()
      const { bridge, el } = await mount(askOff(), identity(), files, feedTitled)
      await act(async () => await captured.sidebar?.onRetitle(ABDUL, 'UP-001 - Abdul', 'file'))
      expect(el.querySelector('.confirm')).toBeNull()
      expect(bridge.file.retitle).toHaveBeenCalledExactlyOnceWith({ path: ABDUL, title: 'UP-001 - Abdul' })
      expect(files['/v/A.md'].content).toBe('See [[UP-001 - Abdul]].\n')
      // The toast says the rename with its Undo (YAZ-3268 D18), then the links that followed.
      expect(el.querySelector('.link-notice__text')?.textContent).toBe('Renamed to "UP-001 - Abdul". Updated links in 1 page')
    })

    it('the page title commits through the same door as the sidebar', async () => {
      const { bridge, el } = await mount(defaultAppState(), { ...identity(), file: ABDUL, tabs: [ABDUL] }, pages(), feedTitled)
      await act(async () => void captured.editorRetitle?.(ABDUL, 'UP-001 - Abdul', 'file'))
      expect(sheetText(el)).toBe("Rename 'Abdul' to 'UP-001 - Abdul'? Links in 1 page will be updated.")
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(bridge.file.retitle).toHaveBeenCalledExactlyOnceWith({ path: ABDUL, title: 'UP-001 - Abdul' })
    })

    it('a title edit that keeps the file name still rewrites the links: the path main answers with is the one the links are told', async () => {
      const files = pages()
      const { bridge, el } = await mount(defaultAppState(), identity(), files, feedTitled)
      bridge.file.retitle.mockResolvedValue({ oldPath: ABDUL, newPath: ABDUL, kind: 'file' })
      await act(async () => void captured.sidebar?.onRetitle(ABDUL, 'Abdul!', 'file'))
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(files['/v/A.md'].content).toBe('See [[Abdul!]].\n')
    })

    it('a folder is retitled the same way, and named by the title typed', async () => {
      const { bridge, el } = await mount(defaultAppState(), identity(), {}, feed)
      bridge.file.retitle.mockResolvedValue({ oldPath: '/v/Docs', newPath: '/v/pages-2026', kind: 'dir' })
      await act(async () => void captured.sidebar?.onRetitle('/v/Docs', 'Pages 2026', 'dir'))
      expect(sheetText(el)).toBe("Rename 'Docs' to 'Pages 2026'? Links in 1 page will be updated.")
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(bridge.file.retitle).toHaveBeenCalledExactlyOnceWith({ path: '/v/Docs', title: 'Pages 2026' })
    })

    it.each([
      [{ code: 'BAD_REQUEST', message: "this page's properties do not parse", path: ABDUL }, "Can't change the title: this page's properties do not parse"],
      [{ code: 'ALREADY_EXISTS', message: 'a folder with this name already exists', path: RENAMED }, 'Can\'t change the title: "UP-001 - Abdul" already exists'],
    ])('a refused title edit says the title could not be changed, with the reason, and rewrites nothing', async (error, notice) => {
      const files = pages()
      const { bridge, el } = await mount(defaultAppState(), identity(), files, feedTitled)
      bridge.file.retitle.mockRejectedValue(error)
      await act(async () => void captured.sidebar?.onRetitle(ABDUL, 'UP-001 - Abdul', 'file'))
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(el.querySelector('.link-notice')?.textContent).toBe(notice)
      expect(files['/v/A.md'].content).toBe('See [[Abdul]].\n')
    })
  })

  /**
   * ⌘Z and ⌘⇧Z of a delete and a rename (YAZ-3268 D17–D19): one undo list with the moves, newest
   * first. A delete goes back from the Trash through `fs:put-back`; a rename goes back through the
   * door with no sheet, so links follow back.
   */
  describe('undo and redo a delete and a rename (YAZ-3268)', () => {
    const chord = (shiftKey = false) => new KeyboardEvent('keydown', { key: shiftKey ? 'Z' : 'z', metaKey: true, shiftKey, bubbles: true, cancelable: true })
    const settle = () => act(async () => {
      for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const press = async (shiftKey = false) => {
      const event = chord(shiftKey)
      act(() => void document.body.dispatchEvent(event))
      await settle()
      return event
    }
    const toast = (el: HTMLElement) => ({ text: el.querySelector('.link-notice__text')?.textContent, action: el.querySelector('.link-notice__action')?.textContent })
    const icon = (el: HTMLElement) => el.querySelector('.link-notice')?.getAttribute('data-icon')
    const clickToast = async (el: HTMLElement) => {
      await act(async () => el.querySelector<HTMLButtonElement>('.link-notice__action')?.click())
      await settle()
    }
    const TRASH = '/Users/yasin/.Trash'
    type Bridge = ReturnType<typeof installBridge>['bridge']
    /** The Trash as main answers it: each delete lands under a new name, so a second delete of one item has a new `trashed`. */
    const trashing = (bridge: Bridge) => {
      let n = 0
      bridge.file.delete.mockImplementation(async ({ path }: { path: string }) => ({ path, kind: path.endsWith('.md') ? ('file' as const) : ('dir' as const), trashed: `${TRASH}/${path.slice(path.lastIndexOf('/') + 1)} ${++n}` }))
    }
    const putBacks = (bridge: Bridge) => bridge.file.putBack.mock.calls.map(([req]) => [req.trashed, req.path])
    const renames = (bridge: Bridge) => bridge.file.rename.mock.calls.map(([req]) => [req.oldPath, req.newPath])
    const file = (path: string): TreeNode => ({ type: 'file', name: path.slice(path.lastIndexOf('/') + 1), path, size: 1, mtime: 1, kind: 'markdown' })
    const TREE: TreeNode[] = [{ type: 'dir', name: 'Docs', path: '/v/Docs', children: [file('/v/Docs/N.md')] }, file('/v/A.md'), file('/v/B.md'), file('/v/R.md')]
    const mountVault = (state: AppState = defaultAppState()) =>
      mount(state, identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        trashing(b.bridge)
      })

    it('YAZ-4939: a read-only vault asks before a Delete and a Rename; Cancel does nothing; "10 minutes" opens the vault’s file actions that long, then it asks again', async () => {
      // "Ask before renaming" off: the rename sheet would otherwise stand between the vault's sheet and the rename.
      const { bridge, el } = await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, confirmRename: false } }, identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        trashing(b.bridge)
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      const sheet = () => el.querySelector('#confirm-read-only-vault-text')
      const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)
      // Delete asks; Cancel deletes nothing.
      act(() => void captured.sidebar?.onDeleteEntries(['/v/B.md']))
      await act(async () => {})
      expect(sheet()?.textContent).toBe('This vault (v) is read only. Allow this file change?')
      expect([...el.querySelectorAll('.confirm__actions button')].map((b) => b.textContent)).toEqual(['Unlock for 10 minutes', '1 hour', 'Until I lock it', 'Cancel', 'Just this once'])
      expect(bridge.file.delete).not.toHaveBeenCalled()
      await act(async () => button('Cancel')?.click())
      expect(sheet()).toBeNull()
      expect(bridge.file.delete).not.toHaveBeenCalled()
      // Rename asks too; "Unlock for 10 minutes" lets it run.
      act(() => void captured.sidebar?.onRenameFile('/v/B.md', '/v/C.md', 'file'))
      await act(async () => {})
      expect(sheet()).not.toBeNull()
      expect(bridge.file.rename).not.toHaveBeenCalled()
      await act(async () => button('Unlock for 10 minutes')?.click())
      await act(async () => {})
      expect(sheet()).toBeNull()
      expect(renames(bridge)).toEqual([['/v/B.md', '/v/C.md']])
      // Within the 10 minutes a Delete does not ask.
      const now = Date.now()
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 9 * 60_000)
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/A.md']))
      expect(sheet()).toBeNull()
      expect(bridge.file.delete.mock.calls.map(([req]) => req)).toEqual([{ path: '/v/A.md' }])
      // After them it asks again.
      clock.mockReturnValue(now + 10 * 60_000 + 1)
      act(() => void captured.sidebar?.onDeleteEntries(['/v/R.md']))
      await act(async () => {})
      expect(sheet()).not.toBeNull()
      await act(async () => button('Cancel')?.click())
      expect(bridge.file.delete.mock.calls.length).toBe(1)
      clock.mockRestore()
    })

    it('YAZ-4985: "Just this once" (Enter) lets one action through and leaves no allowance: the next action asks again; a pure move by rename asks once; a delete the sidebar asked already does not ask again', async () => {
      const { bridge, el } = await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, confirmRename: false } }, identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        trashing(b.bridge)
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      const sheet = () => el.querySelector('#confirm-read-only-vault-text')
      const enter = () => act(() => void (document.activeElement ?? window).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
      // Two files in one Delete: one action, one ask.
      act(() => void captured.sidebar?.onDeleteEntries(['/v/A.md', '/v/B.md']))
      await act(async () => {})
      expect(sheet()).not.toBeNull()
      enter()
      await settle()
      expect(sheet()).toBeNull()
      expect(bridge.file.delete.mock.calls.map(([req]) => req.path)).toEqual(['/v/A.md', '/v/B.md'])
      // No allowance stayed: the next action asks again.
      act(() => void captured.sidebar?.onDeleteEntries(['/v/R.md']))
      await act(async () => {})
      expect(sheet()).not.toBeNull()
      await act(async () => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Cancel')?.click())
      expect(bridge.file.delete).toHaveBeenCalledTimes(2)
      // A drag's move of one row comes to the rename door, which hands it to the move door: one ask, not two.
      act(() => void captured.sidebar?.onRenameFile('/v/R.md', '/v/Docs/R.md', 'file'))
      await act(async () => {})
      enter()
      await settle()
      expect(sheet()).toBeNull()
      expect(renames(bridge)).toEqual([['/v/R.md', '/v/Docs/R.md']])
      // The sidebar asked before its delete sheet (`asked`): App does not ask again.
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/Docs/R.md'], true))
      expect(sheet()).toBeNull()
      expect(bridge.file.delete).toHaveBeenCalledTimes(3)
    })

    it("YAZ-4985: a vault that only ANOTHER window shows (a cut made there, pasted here) is asked by its own read-only file; its \"10 minutes\" is kept for it and never opens this window's vault", async () => {
      const { el } = await mount({ ...defaultAppState(), recents: [{ path: '/w', lastOpened: 1 }] }, identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      const sheet = () => el.querySelector('#confirm-read-only-vault-text')
      const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)
      let answer: Promise<boolean> | undefined
      act(() => void (answer = captured.sidebar?.onFileAction?.('/w')))
      await act(async () => {})
      expect(sheet()?.textContent).toBe('This vault (w) is read only. Allow this file change?')
      await act(async () => button('Unlock for 10 minutes')?.click())
      await expect(answer).resolves.toBe(true)
      // Within the 10 minutes that vault does not ask again.
      await act(async () => void (answer = captured.sidebar?.onFileAction?.('/w')))
      await expect(answer).resolves.toBe(true)
      expect(sheet()).toBeNull()
      // This window's own read-only vault still asks: the allowance was the other vault's.
      act(() => void (answer = captured.sidebar?.onFileAction?.('/v')))
      await act(async () => {})
      expect(sheet()?.textContent).toBe('This vault (v) is read only. Allow this file change?')
      await act(async () => button('Cancel')?.click())
      await expect(answer).resolves.toBe(false)
      // A folder the app knows as no vault never asks.
      await expect(captured.sidebar?.onFileAction?.('/nowhere')).resolves.toBe(true)
    })

    it('YAZ-5581: the sidebar lock unlocks the whole vault: every editor of the vault edits (no Read only) while it runs; Lock now saves each open page FIRST, then locks it; read-only.json is never written', async () => {
      const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/A.md', tabs: ['/v/A.md'] }, { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      const editor = () => captured.editors.filter((e) => e.root === '/v').at(-1)
      expect(editor()?.vaultReadOnly).toBe(true)
      // An open page's save step, as `useTimedUnlock` registers it: the lock waits for it.
      const order: string[] = []
      let saved!: () => void
      const off = editor()!.onVaultLock!(() => new Promise<void>((resolve) => (saved = () => (order.push('saved'), resolve()))))
      act(() => captured.sidebar?.onUnlockVault?.('/v', 'until'))
      expect(editor()?.vaultReadOnly).toBe(false)
      expect(captured.sidebar?.vaults[0].unlockedUntil).toBe(Infinity)
      act(() => captured.sidebar?.onLockVault?.('/v'))
      await act(async () => {})
      // Still unlocked while the page saves.
      expect(editor()?.vaultReadOnly).toBe(false)
      await act(async () => saved())
      order.push(editor()?.vaultReadOnly === true ? 'locked' : 'open')
      expect(order).toEqual(['saved', 'locked'])
      expect(captured.sidebar?.vaults[0].unlockedUntil).toBeNull()
      expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
      off()
    })

    it('YAZ-4985, YAZ-5581: the sidebar lock and the ask box share ONE allowance: "Unlock for 10 minutes" from the lock lets a move through with no ask, the lock counts it, and at zero the vault locks again by itself; the box\'s "1 hour" shows on the lock', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        const { bridge, el } = await mount(defaultAppState(), identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
          feed(b)
          b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
          b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
        })
        await act(async () => {})
        const sheet = () => el.querySelector('#confirm-read-only-vault-text')
        const lock = () => captured.sidebar?.vaults[0]
        expect([lock()?.readOnly, lock()?.unlockedUntil]).toEqual([true, null])
        act(() => captured.sidebar?.onUnlockVault?.('/v', 'ten'))
        const until = lock()?.unlockedUntil
        expect(until).toBeGreaterThan(Date.now() + 599_000)
        await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: '/v/A.md', newPath: '/v/Docs/A.md', kind: 'file' }, { oldPath: '/v/B.md', newPath: '/v/Docs/B.md', kind: 'file' }]))
        expect(sheet()).toBeNull()
        expect(renames(bridge)).toHaveLength(2)
        // At zero: locked again, and the lock says so.
        await act(async () => vi.advanceTimersByTime(600_000))
        expect(lock()?.unlockedUntil).toBeNull()
        act(() => void captured.sidebar?.onMoveEntries([{ oldPath: '/v/R.md', newPath: '/v/Docs/R.md', kind: 'file' }, { oldPath: '/v/Docs/A.md', newPath: '/v/A.md', kind: 'file' }]))
        await act(async () => {})
        expect(sheet()).not.toBeNull()
        // The box's "1 hour" is the same allowance: the lock shows it.
        await act(async () => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '1 hour')?.click())
        await act(async () => {})
        expect(lock()?.unlockedUntil).toBeGreaterThan(Date.now() + 3_599_000)
        expect(renames(bridge)).toHaveLength(4)
        // "Lock now" from the lock ends it for the box too.
        await act(async () => captured.sidebar?.onLockVault?.('/v'))
        expect(lock()?.unlockedUntil).toBeNull()
        act(() => void captured.sidebar?.onDeleteEntries(['/v/R.md']))
        await act(async () => {})
        expect(sheet()).not.toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('YAZ-4985: an Undo or a Redo in a read-only vault asks first — a Delete made while the vault was not read only does not come back by ⌘Z, and ⌘⇧Z does not delete it again, until "Unlock for 10 minutes"', async () => {
      let on = false
      const { bridge, el } = await mount(defaultAppState(), identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        trashing(b.bridge)
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on } : null))
      })
      await act(async () => {})
      const sheet = () => el.querySelector('#confirm-read-only-vault-text')
      const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)
      const turn = async (next: boolean) => {
        on = next
        await act(async () => (bridge.vaultConfig.onChange.mock.calls as unknown as [(c: { root: string; name: string }) => void][]).forEach(([listener]) => listener({ root: '/v', name: 'read-only.json' })))
        await settle()
      }
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/B.md']))
      expect(bridge.file.delete).toHaveBeenCalledTimes(1)
      await turn(true)
      // ⌘Z asks; Cancel puts nothing back, and the step stays on the undo list.
      await press()
      expect(sheet()).not.toBeNull()
      await act(async () => button('Cancel')?.click())
      await settle()
      expect(putBacks(bridge)).toEqual([])
      await press()
      expect(sheet()).not.toBeNull()
      await act(async () => button('Unlock for 10 minutes')?.click())
      await settle()
      expect(putBacks(bridge)).toEqual([[`${TRASH}/B.md 1`, '/v/B.md']])
      // The redo of the delete: allowed for 10 minutes now, so it runs; past them it asks.
      const now = Date.now()
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 10 * 60_000 + 1)
      await press(true)
      expect(sheet()).not.toBeNull()
      await act(async () => button('Cancel')?.click())
      await settle()
      expect(bridge.file.delete).toHaveBeenCalledTimes(1)
      clock.mockRestore()
    })

    it('YAZ-4985: the Undo of a move in a read-only vault asks first; Cancel moves nothing back', async () => {
      let on = false
      const { bridge, el } = await mount(defaultAppState(), identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on } : null))
      })
      await act(async () => {})
      await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: '/v/A.md', newPath: '/v/Docs/A.md', kind: 'file' }, { oldPath: '/v/B.md', newPath: '/v/Docs/B.md', kind: 'file' }]))
      await settle()
      const before = renames(bridge).length
      expect(before).toBe(2)
      on = true
      await act(async () => (bridge.vaultConfig.onChange.mock.calls as unknown as [(c: { root: string; name: string }) => void][]).forEach(([listener]) => listener({ root: '/v', name: 'read-only.json' })))
      await settle()
      await press()
      expect(el.querySelector('#confirm-read-only-vault-text')).not.toBeNull()
      await act(async () => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Cancel')?.click())
      await settle()
      expect(renames(bridge).length).toBe(before)
    })

    it('YAZ-5989: ConfirmSheet uses keys="sheet", so Enter pressed in an outside input (RenameInline / PageTitle / NewItemBox) opens the sheet without silently confirming "Just this once"', async () => {
      const { bridge, el } = await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, confirmRename: false } }, identity(), { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      const input = document.createElement('input')
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void captured.sidebar?.onRenameFile('/v/B.md', '/v/C.md', 'file')
      })
      el.append(input)
      input.focus()
      // One Enter on the outside input opens the read-only sheet synchronously; with keys="sheet" the bubbling Enter does NOT confirm it.
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      })
      expect(el.querySelector('#confirm-read-only-vault-text')).not.toBeNull()
      expect(renames(bridge)).toEqual([])
      // Focus is now on "Just this once" inside the sheet, so a SECOND Enter inside the sheet confirms it.
      expect(document.activeElement?.textContent).toBe('Just this once')
      act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
      await settle()
      expect(el.querySelector('#confirm-read-only-vault-text')).toBeNull()
      expect(renames(bridge)).toEqual([['/v/B.md', '/v/C.md']])
      input.remove()
    })

    it('YAZ-5989: Settings › Daily pages › Open template asks allowFileAction before creating a missing .template.md in a read-only vault; Cancel writes nothing', async () => {
      const { bridge, el, emitSettings } = await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, dailyPages: true, dailyPageFolder: 'Daily' } }, identity(), { '/v/A.md': { content: 'A\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: [...TREE, { type: 'dir', name: 'Daily', path: '/v/Daily', children: [] }], generatedAt: 1 })
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      await act(async () => emitSettings())
      const nav = [...el.querySelectorAll<HTMLButtonElement>('.settings-nav__item')].find((b) => b.textContent === 'Files')
      act(() => nav?.click())
      const openBtn = () => [...el.querySelectorAll<HTMLButtonElement>('.settings-dialog button')].find((b) => b.textContent === 'Open template')
      expect(openBtn()).toBeDefined()
      await act(async () => openBtn()?.click())
      await settle()
      expect(el.querySelector('#confirm-read-only-vault-text')).not.toBeNull()
      expect(bridge.writeFile).not.toHaveBeenCalled()
      const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('.confirm__actions button')].find((b) => b.textContent === label)
      await act(async () => button('Cancel')?.click())
      await settle()
      expect(bridge.writeFile).not.toHaveBeenCalled()
      expect(el.querySelector('.settings-dialog')).not.toBeNull()
      // Allowing "Just this once" creates the empty template and closes Settings.
      await act(async () => openBtn()?.click())
      await settle()
      expect(el.querySelector('#confirm-read-only-vault-text')).not.toBeNull()
      await act(async () => button('Just this once')?.click())
      await settle()
      expect(bridge.writeFile).toHaveBeenCalledWith({ path: '/v/Daily/.template.md', content: '' })
      expect(el.querySelector('.settings-dialog')).toBeNull()
    })

    it('YAZ-5989: undo/redo of a Files manual reorder asks allowFileAction in a read-only vault; a Focus/Favorites reorder does not', async () => {
      const { el } = await mount(defaultAppState(), identity(), { '/v/A.md': { content: 'A\n', mtime: 1 } }, (b) => {
        feed(b)
        b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
      })
      await act(async () => {})
      const sheet = () => el.querySelector('#confirm-read-only-vault-text')
      const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('.confirm__actions button')].find((b) => b.textContent === label)
      // Files manual reorder carries `vault`: ⌘Z asks; Cancel keeps it on the undo list; Just this once runs undo.
      const undoFiles = vi.fn()
      const redoFiles = vi.fn()
      act(() => captured.sidebar?.onReordered?.({ name: 'A', undo: undoFiles, redo: redoFiles, vault: '/v' }))
      await press()
      expect(sheet()).not.toBeNull()
      expect(undoFiles).not.toHaveBeenCalled()
      await act(async () => button('Cancel')?.click())
      await settle()
      expect(undoFiles).not.toHaveBeenCalled()
      await press()
      expect(sheet()).not.toBeNull()
      await act(async () => button('Just this once')?.click())
      await settle()
      expect(undoFiles).toHaveBeenCalledOnce()
      // Redo also asks in a read-only vault.
      await press(true)
      expect(sheet()).not.toBeNull()
      await act(async () => button('Cancel')?.click())
      await settle()
      expect(redoFiles).not.toHaveBeenCalled()
      // A Focus/Favorites reorder has no `vault`: ⌘Z runs without asking.
      const undoFav = vi.fn()
      act(() => captured.sidebar?.onReordered?.({ name: 'Fav', undo: undoFav, redo: vi.fn() }))
      await press()
      expect(sheet()).toBeNull()
      expect(undoFav).toHaveBeenCalledOnce()
    })

    it('S66 (YAZ-3272, as D23 of YAZ-3293 words it): one row deleted says "Deleted 1 file (Todo.md)" with Undo, by its kind and its name on disk', async () => {
      const { el } = await mountVault()
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/Todo.md']))
      expect(toast(el)).toEqual({ text: 'Deleted 1 file (Todo.md)', action: 'Undo' })
    })

    it('a Delete, then ⌘Z: the item comes back from the Trash, "Put back 1 file (B.md)" with Redo and the land sound; ⌘⇧Z deletes it again and the next Undo uses its new place in the Trash (S58, D18)', async () => {
      const { bridge, el } = await mountVault()
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/B.md']))
      expect(toast(el)).toEqual({ text: 'Deleted 1 file (B.md)', action: 'Undo' })
      expect(bridge.app.sound.mock.calls).toEqual([['trash']])

      const undo = await press()
      expect(undo.defaultPrevented).toBe(true)
      expect(putBacks(bridge)).toEqual([[`${TRASH}/B.md 1`, '/v/B.md']])
      expect(toast(el)).toEqual({ text: 'Put back 1 file (B.md)', action: 'Redo' })
      expect(icon(el)).toBe('paste')
      expect(bridge.app.sound.mock.calls).toEqual([['trash'], ['land']])

      await press(true)
      expect(bridge.file.delete.mock.calls.map(([req]) => req)).toEqual([{ path: '/v/B.md' }, { path: '/v/B.md' }])
      expect(toast(el)).toEqual({ text: 'Deleted 1 file (B.md)', action: 'Undo' })
      expect(bridge.app.sound.mock.calls).toEqual([['trash'], ['land'], ['trash']])
      await clickToast(el)
      expect(putBacks(bridge)).toEqual([[`${TRASH}/B.md 1`, '/v/B.md'], [`${TRASH}/B.md 2`, '/v/B.md']])
    })

    it('"Remove from vault" of many items is ONE step: one ⌘Z puts every item back (S58, D19)', async () => {
      const { bridge, el } = await mountVault()
      await act(async () => void captured.sidebar?.onDraggedOut(['/v/A.md', '/v/Docs']))
      await act(async () => [...el.querySelectorAll<HTMLButtonElement>('.drag-out-ask button')].find((b) => b.textContent === 'Remove from vault')?.click())
      await settle()
      expect(toast(el)).toEqual({ text: 'Deleted 1 folder and 1 file (A.md, Docs)', action: 'Undo' })
      await press()
      expect(putBacks(bridge)).toEqual([[`${TRASH}/Docs 2`, '/v/Docs'], [`${TRASH}/A.md 1`, '/v/A.md']])
      expect(toast(el)).toEqual({ text: 'Put back 1 folder and 1 file (A.md, Docs)', action: 'Redo' })
      expect((await press()).defaultPrevented).toBe(false) // one step, and it is undone
    })

    it('the Trash was emptied since: "Can’t undo: B is no longer in the Trash" (S59); a new file has the old name: that item stays in the Trash and the rest come back (S60)', async () => {
      const { bridge, el } = await mountVault()
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/B.md']))
      bridge.file.putBack.mockRejectedValueOnce({ code: 'NOT_FOUND', message: 'it is no longer in the Trash', path: `${TRASH}/B.md 1` })
      await press()
      expect(toast(el)).toEqual({ text: "Can't undo: B is no longer in the Trash", action: undefined })
      expect(icon(el)).toBe('error')
      expect(bridge.app.sound.mock.calls).toEqual([['trash']]) // nothing came back: no land sound

      await act(async () => void captured.sidebar?.onDraggedOut(['/v/A.md', '/v/R.md']))
      await act(async () => [...el.querySelectorAll<HTMLButtonElement>('.drag-out-ask button')].find((b) => b.textContent === 'Remove from vault')?.click())
      await settle()
      bridge.file.putBack.mockImplementation(async ({ path }: { trashed: string; path: string }) => {
        if (path === '/v/A.md') throw { code: 'ALREADY_EXISTS', message: 'a file with this name already exists', path }
        return { path, kind: 'file' as const }
      })
      await press()
      expect(putBacks(bridge).slice(1)).toEqual([[`${TRASH}/R.md 3`, '/v/R.md'], [`${TRASH}/A.md 2`, '/v/A.md']])
      expect(toast(el)).toEqual({ text: "Put back 1 file (R.md). Can't undo: a file named A is there now", action: 'Redo' })
    })

    it('an item not found in the Trash at delete time: the delete still worked, with no Undo button, and ⌘Z has nothing to undo (S61)', async () => {
      const { bridge, el } = await mountVault()
      bridge.file.delete.mockResolvedValueOnce({ path: '/v/B.md', kind: 'file', trashed: null })
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/B.md']))
      expect(toast(el)).toEqual({ text: 'Deleted 1 file (B.md)', action: undefined })
      expect(bridge.app.sound.mock.calls).toEqual([['trash']])
      expect((await press()).defaultPrevented).toBe(false)
      expect(bridge.file.putBack).not.toHaveBeenCalled()
    })

    it('YAZ-3303 D6: with "Move, rename or delete" Off, a delete says nothing, with or without Undo; the sound still plays and ⌘Z still undoes (S17)', async () => {
      const state = defaultAppState()
      state.settings = { ...state.settings, noticeUndo: false }
      const { bridge, el } = await mountVault(state)
      bridge.file.delete.mockResolvedValueOnce({ path: '/v/B.md', kind: 'file', trashed: null })
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/B.md']))
      expect(toast(el)).toEqual({ text: undefined, action: undefined })
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/Todo.md']))
      expect(toast(el)).toEqual({ text: undefined, action: undefined })
      expect(bridge.app.sound.mock.calls).toEqual([['trash'], ['trash']])
      expect((await press()).defaultPrevented).toBe(true)
    })

    /** The list delete door (YAZ-3272 D21, S67): N items, ONE trash sound, ONE step, ONE toast. */
    it('a Delete of 3 items: each to the Trash in order, one trash sound, "Deleted 1 folder and 2 files (A.md, B.md, Docs)" with Undo; one ⌘Z puts all 3 back (S67)', async () => {
      const { bridge, el } = await mountVault()
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/A.md', '/v/B.md', '/v/Docs']))
      expect(bridge.file.delete.mock.calls.map(([req]) => req.path)).toEqual(['/v/A.md', '/v/B.md', '/v/Docs'])
      expect(bridge.app.sound.mock.calls).toEqual([['trash']])
      expect(toast(el)).toEqual({ text: 'Deleted 1 folder and 2 files (A.md, B.md, Docs)', action: 'Undo' })
      await press()
      expect(putBacks(bridge)).toEqual([[`${TRASH}/Docs 3`, '/v/Docs'], [`${TRASH}/B.md 2`, '/v/B.md'], [`${TRASH}/A.md 1`, '/v/A.md']])
      expect(toast(el)).toEqual({ text: 'Put back 1 folder and 2 files (A.md, B.md, Docs)', action: 'Redo' })
      expect((await press()).defaultPrevented).toBe(false) // one step, and it is undone
    })

    it('a failure on one item does not stop the rest, and one notice counts both; with every item failed, one notice counts them and no sound plays', async () => {
      const { bridge, el } = await mountVault()
      const refuse = (path: string) => ({ code: 'IO_ERROR', message: 'the Trash refused it', path })
      bridge.file.delete.mockImplementationOnce(async ({ path }: { path: string }) => ({ path, kind: 'file' as const, trashed: `${TRASH}/A.md` }))
      bridge.file.delete.mockImplementationOnce(async ({ path }: { path: string }) => Promise.reject(refuse(path)))
      bridge.file.delete.mockImplementationOnce(async ({ path }: { path: string }) => ({ path, kind: 'file' as const, trashed: `${TRASH}/R.md` }))
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/A.md', '/v/B.md', '/v/R.md']))
      expect(bridge.file.delete).toHaveBeenCalledTimes(3)
      expect(toast(el)).toEqual({ text: 'Deleted 2 files (A.md, R.md), skipped 1: B was not moved to the Trash', action: 'Undo' })
      expect(bridge.app.sound.mock.calls).toEqual([['trash']])
      await press()
      expect(putBacks(bridge)).toEqual([[`${TRASH}/R.md`, '/v/R.md'], [`${TRASH}/A.md`, '/v/A.md']])

      bridge.file.delete.mockImplementation(async ({ path }: { path: string }) => Promise.reject(refuse(path)))
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/A.md', '/v/B.md']))
      expect(toast(el)).toEqual({ text: "Can't delete 2 items: A was not moved to the Trash", action: undefined })
      expect(bridge.app.sound.mock.calls).toEqual([['trash'], ['land']]) // no trash sound for nothing deleted
    })

    it('a rename, then ⌘Z: the old name comes back through the door with no sheet, and the links follow back; no sound (S62, D18)', async () => {
      const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
      const { bridge, el } = await mount(defaultAppState(), identity(), files, feed)
      await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
      await act(async () => sheetBtn(el, 'Rename')?.click())
      await settle()
      expect(files['/v/A.md'].content).toBe('See [[B2]].\n')
      expect(toast(el)).toEqual({ text: 'Renamed to "B2". Updated links in 1 page', action: 'Undo' })
      // The index as it stands after the rename: A links to B2.
      bridge.index.mockResolvedValue({ root: '/v', records: [record('/v/A.md', { links: ['B2'] }), record('/v/B2.md'), record('/v/R.md', { links: ['Docs/N'] }), record('/v/Docs/N.md')], folders: [], generatedAt: 2, ids: true })

      const undo = await press()
      expect(undo.defaultPrevented).toBe(true)
      expect(el.querySelector('.confirm')).toBeNull() // no sheet on an undo
      expect(renames(bridge)).toEqual([['/v/B.md', '/v/B2.md'], ['/v/B2.md', '/v/B.md']])
      expect(files['/v/A.md'].content).toBe('See [[B]].\n')
      expect(toast(el)).toEqual({ text: 'Renamed back to "B". Updated links in 1 page', action: 'Redo' })

      bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 3, ids: true })
      await press(true)
      expect(el.querySelector('.confirm')).toBeNull()
      expect(renames(bridge)).toEqual([['/v/B.md', '/v/B2.md'], ['/v/B2.md', '/v/B.md'], ['/v/B.md', '/v/B2.md']])
      expect(files['/v/A.md'].content).toBe('See [[B2]].\n')
      expect(toast(el)).toEqual({ text: 'Renamed to "B2". Updated links in 1 page', action: 'Undo' })
      expect(bridge.app.sound).not.toHaveBeenCalled()
    })

    it('a title edit in an ID vault, then ⌘Z: the old title comes back through `retitle`, with no sheet (S63)', async () => {
      const ID = 'k3m9x2pq7abc'
      const ABDUL = `/v/abdul-${ID}.md`
      const RENAMED = `/v/up-001-abdul-${ID}.md`
      const { bridge, el } = await mount(askOff(), { ...identity(), file: ABDUL, tabs: [ABDUL] }, {}, (b) => {
        b.bridge.index.mockResolvedValue({ root: '/v', records: [record(ABDUL, { id: ID, title: 'Abdul', properties: { id: ID, title: 'Abdul' } })], folders: [], generatedAt: 1, ids: true })
        b.bridge.file.retitle.mockImplementation(async ({ path, title }: { path: string; title: string }) => ({ oldPath: path, newPath: title === 'Abdul' ? ABDUL : RENAMED, kind: 'file' }))
      })
      await act(async () => void captured.editorRetitle?.(ABDUL, 'UP-001 - Abdul', 'file'))
      await settle()
      expect(toast(el)).toEqual({ text: 'Renamed to "UP-001 - Abdul"', action: 'Undo' })
      await press()
      expect(bridge.file.retitle.mock.calls.map(([req]) => req)).toEqual([{ path: ABDUL, title: 'UP-001 - Abdul' }, { path: RENAMED, title: 'Abdul' }])
      expect(toast(el)).toEqual({ text: 'Renamed back to "Abdul"', action: 'Redo' })
      await clickToast(el)
      expect(bridge.file.retitle.mock.calls.at(-1)?.[0]).toEqual({ path: ABDUL, title: 'UP-001 - Abdul' })
      expect(toast(el)).toEqual({ text: 'Renamed to "UP-001 - Abdul"', action: 'Undo' })
    })

    it('the renamed item changed again since: "Can’t undo: Plan moved again", and the step is gone (S64)', async () => {
      const { bridge, el } = await mount(askOff(), identity(), {}, feed)
      await act(async () => await captured.sidebar?.onRenameFile('/v/Draft.md', '/v/Plan.md', 'file'))
      expect(toast(el)).toEqual({ text: 'Renamed to "Plan"', action: 'Undo' })
      bridge.file.rename.mockRejectedValueOnce({ code: 'NOT_FOUND', message: 'path does not exist', path: '/v/Plan.md' })
      await press()
      expect(toast(el)).toEqual({ text: "Can't undo: Plan moved again", action: undefined })
      expect(icon(el)).toBe('error')
      expect((await press()).defaultPrevented).toBe(false)
    })

    it('a new file took the old name since: "Can’t undo: a file named Draft is there now", not "moved again" (YAZ-3268 nit 2)', async () => {
      const { bridge, el } = await mount(askOff(), identity(), {}, feed)
      await act(async () => await captured.sidebar?.onRenameFile('/v/Draft.md', '/v/Plan.md', 'file'))
      expect(toast(el)).toEqual({ text: 'Renamed to "Plan"', action: 'Undo' })
      bridge.file.rename.mockRejectedValueOnce({ code: 'ALREADY_EXISTS', message: 'a file with this name already exists', path: '/v/Draft.md' })
      await press()
      expect(toast(el)).toEqual({ text: "Can't undo: a file named Draft is there now", action: undefined })
      expect(icon(el)).toBe('error')
    })

    it('moves, deletes and renames mixed: ⌘Z takes them back newest first, one per press; ⌘⇧Z redoes them in order (S65)', async () => {
      const { bridge, el } = await mountVault(askOff())
      const log: string[] = []
      bridge.file.rename.mockImplementation(async ({ oldPath, newPath }: { oldPath: string; newPath: string }) => {
        log.push(`rename ${oldPath} ${newPath}`)
        return { oldPath, newPath, kind: 'file' }
      })
      bridge.file.delete.mockImplementation(async ({ path }: { path: string }) => {
        log.push(`delete ${path}`)
        return { path, kind: 'file' as const, trashed: `${TRASH}/${path.slice(3)}` }
      })
      bridge.file.putBack.mockImplementation(async ({ trashed, path }: { trashed: string; path: string }) => {
        log.push(`put back ${trashed} ${path}`)
        return { path, kind: 'file' as const }
      })
      await act(async () => await captured.sidebar?.onMoveEntries([{ oldPath: '/v/R.md', newPath: '/v/Docs/R.md', kind: 'file' }]))
      await settle()
      await act(async () => await captured.sidebar?.onDeleteEntries(['/v/A.md']))
      await act(async () => await captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
      await settle()
      log.length = 0
      await press()
      await press()
      await press()
      expect(log).toEqual(['rename /v/B2.md /v/B.md', `put back ${TRASH}/A.md /v/A.md`, 'rename /v/Docs/R.md /v/R.md'])
      expect(toast(el)).toEqual({ text: 'Moved back 1 file (R.md)', action: 'Redo' })
      expect((await press()).defaultPrevented).toBe(false)
      log.length = 0
      await press(true)
      await press(true)
      await press(true)
      expect(log).toEqual(['rename /v/R.md /v/Docs/R.md', 'delete /v/A.md', 'rename /v/B.md /v/B2.md'])
      expect(toast(el)).toMatchObject({ action: 'Undo' })
      expect(toast(el).text).toMatch(/^Renamed to "B2"/)
      expect((await press(true)).defaultPrevented).toBe(false)
    })
  })

  /** The same four surfaces, the same door, in a vault that does not use IDs (YAZ-2523 V3). The ID vault's half is `a title edit`, above. */
  describe('a name typed in a vault that does not use IDs is the file\u2019s name (YAZ-2523 V3)', () => {
    const feedPlain = (b: ReturnType<typeof installBridge>) => b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids: false })

    it('from the sidebar: a page is renamed to `<dir>/<typed>.md` through the same sheet and pipeline, the links that named it follow, and no title is written', async () => {
      const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
      const { bridge, el } = await mount(defaultAppState(), identity(), files, feedPlain)
      await act(async () => void captured.sidebar?.onRetitle('/v/B.md', 'Meeting pages', 'file'))
      expect(sheetText(el)).toBe("Rename 'B' to 'Meeting pages'? Links in 1 page will be updated.")
      expect(bridge.file.rename).not.toHaveBeenCalled() // nothing moves before the beat
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: '/v/B.md', newPath: '/v/Meeting pages.md' })
      expect(bridge.file.retitle).not.toHaveBeenCalled()
      expect(files['/v/A.md'].content).toBe('See [[Meeting pages]].\n')
    })

    it('from a page\u2019s page title and a table\u2019s Name cell, the editor\u2019s door: the same rename, in the page\u2019s own folder', async () => {
      const files = { '/v/R.md': { content: 'See [[Docs/N]].\n', mtime: 1 } }
      const { bridge, el } = await mount(askOff(), { ...identity(), file: '/v/Docs/N.md', tabs: ['/v/Docs/N.md'] }, files, feedPlain)
      await act(async () => await captured.editorRetitle?.('/v/Docs/N.md', 'v1.2', 'file'))
      expect(el.querySelector('.confirm')).toBeNull()
      expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: '/v/Docs/N.md', newPath: '/v/Docs/v1.2.md' })
      expect(bridge.file.retitle).not.toHaveBeenCalled()
      expect(files['/v/R.md'].content).toBe('See [[Docs/v1.2]].\n')
    })

    it('a page stays a page: a name typed with another file’s suffix is the page `talk.pdf.md`, as "New page" makes it', async () => {
      const { bridge } = await mount(askOff(), identity(), {}, feedPlain)
      await act(async () => await captured.sidebar?.onRetitle('/v/B.md', 'talk.pdf', 'file'))
      expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: '/v/B.md', newPath: '/v/talk.pdf.md' })
    })

    it.each([
      ['the sidebar', () => captured.sidebar?.onRetitle('/v/Docs', 'Pages 2026', 'dir')],
      ['its page title', () => captured.editorRetitle?.('/v/Docs', 'Pages 2026', 'dir')],
    ])('a folder, from %s: a directory rename to the name typed, the links through it follow, and no title is written', async (_, retitle) => {
      const files = { '/v/R.md': { content: 'See [[Docs/N]].\n', mtime: 1 } }
      const { bridge } = await mount(askOff(), identity(), files, feedPlain)
      bridge.file.rename.mockResolvedValue({ oldPath: '/v/Docs', newPath: '/v/Pages 2026', kind: 'dir' } as never)
      await act(async () => await retitle())
      expect(bridge.file.rename).toHaveBeenCalledExactlyOnceWith({ oldPath: '/v/Docs', newPath: '/v/Pages 2026' })
      expect(bridge.file.retitle).not.toHaveBeenCalled()
      expect(files['/v/R.md'].content).toBe('See [[Pages 2026/N]].\n')
    })

    it('a name typed before the vault’s index has landed renames nothing and says so: its kind is not known yet (YAZ-2523)', async () => {
      const { bridge, el } = await mount(askOff(), identity(), {}, (b) => b.bridge.index.mockReturnValue(new Promise(() => undefined)))
      await act(async () => await captured.sidebar?.onRetitle('/v/B.md', 'Meeting pages', 'file'))
      expect(el.querySelector('.link-notice')?.textContent).toBe("Can't rename: couldn't load the current file list")
      expect(bridge.file.rename).not.toHaveBeenCalled()
      expect(bridge.file.retitle).not.toHaveBeenCalled()
    })

    it.each([
      [false, "Rename 'B' to 'C'? Links in 1 page will be updated.", 'See [[C]].\n'],
      [true, "Rename 'B' to 'C'? No other pages link to it.", 'See [[B]].\n'],
    ])('a page that holds `title: B`, renamed with IDs %s: `[[B]]` is counted and rewritten only where the title is an ordinary property (YAZ-2523 V12)', async (ids, asked, after) => {
      const held = [record('/v/A.md', { links: ['B'] }), record('/v/B.md', { properties: { title: 'B' } })]
      const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
      const { el } = await mount(defaultAppState(), identity(), files, (b) => b.bridge.index.mockResolvedValue({ root: '/v', records: held, folders: [], generatedAt: 1, ids }))
      await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/C.md', 'file'))
      expect(sheetText(el)).toBe(asked)
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(files['/v/A.md'].content).toBe(after)
    })

    it.each([
      [false, true],
      [true, false],
    ])('every title field asks App whether a title is a file name (YAZ-5580): with IDs %s, a "/" is said under the field: %s', async (ids, isName) => {
      await mount(askOff(), { ...identity(), file: '/v/B.md', tabs: ['/v/B.md'] }, {}, (b) => b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids }))
      expect(captured.titleIsName?.('/v/B.md')).toBe(isName)
      expect(captured.titleIsName?.('/v/Docs')).toBe(isName)
    })

    it('before the vault’s index lands its kind is not known: no title field says anything yet (the rename door says so) (YAZ-5580)', async () => {
      await mount(askOff(), { ...identity(), file: '/v/B.md', tabs: ['/v/B.md'] }, {}, (b) => b.bridge.index.mockReturnValue(new Promise(() => undefined)))
      expect(captured.titleIsName?.('/v/B.md')).toBe(false)
    })

    it('the name it already has renames nothing; a name a file cannot hold is said in the notice and renames nothing', async () => {
      // A tab is open: the editor of a page hands in the title typed on it (the new tab page has no title to edit).
      const { bridge, el } = await mount(askOff(), { ...identity(), file: '/v/B.md', tabs: ['/v/B.md'] }, {}, feedPlain)
      await act(async () => await captured.sidebar?.onRetitle('/v/B.md', 'B.md', 'file'))
      expect(el.querySelector('.link-notice')).toBeNull()
      await act(async () => await captured.sidebar?.onRetitle('/v/B.md', 'a/b', 'file'))
      expect(el.querySelector('.link-notice')?.textContent).toBe('Can\'t rename: Name cannot contain "/"')
      await act(async () => await captured.editorRetitle?.('/v/Docs', '.hidden', 'dir'))
      expect(el.querySelector('.link-notice')?.textContent).toBe('Can\'t rename: Names starting with "." are hidden')
      expect(el.querySelector('.confirm')).toBeNull()
      expect(bridge.file.rename).not.toHaveBeenCalled()
      expect(bridge.file.retitle).not.toHaveBeenCalled()
    })
  })

  it('Cancel renames nothing and rewrites nothing', async () => {
    const files = { '/v/A.md': { content: 'See [[B]].\n', mtime: 1 } }
    const { bridge, el } = await mount(defaultAppState(), identity(), files, feed)
    await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    await act(async () => sheetBtn(el, 'Cancel')?.click())
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.file.rename).not.toHaveBeenCalled()
    expect(files['/v/A.md'].content).toBe('See [[B]].\n')
  })

  it('clears an open rename confirmation when the window root changes (the vault folder moved)', async () => {
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), identity(), {}, feed)
    await act(async () => void await captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    expect(sheetText(el)).toContain("Rename 'B' to 'B2'?")

    await act(async () => emitFileRenamed('/v', '/w', 'dir'))

    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/w')
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.file.rename).not.toHaveBeenCalled()
  })

  it('silently cancels a deferred old-root catalog request after a root change (the vault folder moved)', async () => {
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), identity(), {}, feed)
    const oldRootRename = captured.sidebar?.onRenameFile
    let resolveOldTree!: (response: TreeResponse) => void
    bridge.tree.mockImplementation((path: string): Promise<TreeResponse> => path === '/v'
      ? new Promise((resolve) => { resolveOldTree = resolve })
      : Promise.resolve({ root: path, tree: [], generatedAt: 2 }))
    let request!: Promise<void>
    await act(async () => {
      request = oldRootRename?.('/v/data.json', '/v/data-v2.json', 'file') ?? Promise.resolve()
      await Promise.resolve()
    })

    await act(async () => emitFileRenamed('/v', '/w', 'dir'))
    await act(async () => {
      resolveOldTree({
        root: '/v',
        tree: [{ type: 'file', name: 'data.json', path: '/v/data.json', kind: 'text', size: 1, mtime: 1 }],
        generatedAt: 1,
      })
      await request
    })

    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/w')
    expect(el.querySelector('.confirm')).toBeNull()
    expect(el.querySelector('.link-notice')).toBeNull()
    expect(bridge.file.rename).not.toHaveBeenCalled()
  })

  it('a FOLDER rename asks too, and its count is the DIR-mode one — pathed links only', async () => {
    const { el } = await mount(defaultAppState(), identity(), {}, feed)
    await act(async () => void captured.sidebar?.onRenameFile('/v/Docs', '/v/Pages', 'dir'))
    expect(sheetText(el)).toBe("Rename 'Docs' to 'Pages'? Links in 1 page will be updated.")
  })

  it('a page nobody links to says so rather than promising an update of nothing', async () => {
    const { el } = await mount(defaultAppState(), identity(), {}, feed)
    await act(async () => void captured.sidebar?.onRenameFile('/v/A.md', '/v/A2.md', 'file'))
    expect(sheetText(el)).toBe("Rename 'A' to 'A2'? No other pages link to it.")
  })

  it('classifies an image as a navigation-only file without adding it to the semantic index', async () => {
    const semanticRecords = [record('/v/A.md', { links: ['photo.png'] })]
    const files = { '/v/A.md': { content: 'See [[photo.png]].\n', mtime: 1 } }
    const count = vi.spyOn(renameLinks, 'countLinkReferences')
    try {
      const { bridge, el } = await mount(defaultAppState(), identity(), files, (b) => {
        b.bridge.index.mockResolvedValue({ root: '/v', records: semanticRecords, folders: [], generatedAt: 1, ids: true })
        b.bridge.tree.mockImplementation(async () => ({
          root: '/v',
          tree: [{ type: 'file', name: 'photo.png', path: '/v/photo.png', kind: 'image', size: 1, mtime: 1 }] as TreeNode[],
          generatedAt: 1,
        }))
      })
      const treeReadsBeforeRename = bridge.tree.mock.calls.filter(([path]) => path === '/v').length
      await act(async () => void captured.sidebar?.onRenameFile('/v/photo.png', '/v/photo-v2.png', 'file'))

      expect(semanticRecords.some((record) => record.path === '/v/photo.png')).toBe(false)
      expect(count).toHaveBeenCalledWith(expect.objectContaining({
        root: '/v',
        oldPath: '/v/photo.png',
        kind: 'file',
        records: semanticRecords,
        viewOnlyCatalog: expect.objectContaining({ entries: [expect.objectContaining({ path: '/v/photo.png', kind: 'image' })] }),
      }))
      expect(sheetText(el)).toBe("Rename 'photo.png' to 'photo-v2.png'? Links in 1 page will be updated.")
      expect(bridge.tree.mock.calls.filter(([path]) => path === '/v')).toHaveLength(treeReadsBeforeRename)

      ;(captured.sidebar?.viewOnlyLinks as MutableViewOnlyLinkSource | undefined)?.reset()
      await act(async () => sheetBtn(el, 'Rename')?.click())
      expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/photo.png', newPath: '/v/photo-v2.png' })
      expect(files['/v/A.md'].content).toBe('See [[photo-v2.png]].\n')
    } finally {
      count.mockRestore()
    }
  })

  it('fetches and pins a fresh catalog when a view-only rename starts before the catalog is ready', async () => {
    const semanticRecords = [record('/v/A.md', { links: ['data.json'] })]
    const files = { '/v/A.md': { content: '[[data.json]]\n', mtime: 1 } }
    let rootReads = 0
    // The window's ONE boot read (sidebar + catalog share it since YAZ-2191) is still on the wire;
    // released at the end so the per-window tree feed is not left waiting on it.
    let release!: () => void
    const pending = new Promise<TreeResponse>((r) => (release = () => r({ root: '/v', tree: [], generatedAt: 0 })))
    const { bridge, el } = await mount(defaultAppState(), identity(), files, (b) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records: semanticRecords, folders: [], generatedAt: 1, ids: true })
      b.bridge.tree.mockImplementation(async (path: string): Promise<TreeResponse> => {
        if (path !== '/v') return { root: path, tree: [], generatedAt: 1 }
        rootReads++
        if (rootReads <= 1) return pending
        return {
          root: '/v',
          tree: [{ type: 'file', name: 'data.json', path: '/v/data.json', kind: 'text', size: 1, mtime: 1 }],
          generatedAt: 2,
        }
      })
    })

    await act(async () => void await captured.sidebar?.onRenameFile('/v/data.json', '/v/data-v2.json', 'file'))
    expect(rootReads).toBe(2)
    expect(sheetText(el)).toBe("Rename 'data.json' to 'data-v2.json'? Links in 1 page will be updated.")
    expect(bridge.file.rename).not.toHaveBeenCalled()

    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(files['/v/A.md'].content).toBe('[[data-v2.json]]\n')
    await act(async () => release())
  })

  it('fresh-snapshots directory descendants and rewrites their explicit links after confirmation', async () => {
    const semanticRecords = [record('/v/A.md', { links: ['Old/data.json'] })]
    const files = { '/v/A.md': { content: '[[Old/data.json]]\n', mtime: 1 } }
    let rootReads = 0
    // The window's ONE boot read (sidebar + catalog share it since YAZ-2191) is still on the wire;
    // released at the end so the per-window tree feed is not left waiting on it.
    let release!: () => void
    const pending = new Promise<TreeResponse>((r) => (release = () => r({ root: '/v', tree: [], generatedAt: 0 })))
    const { bridge, el } = await mount(defaultAppState(), identity(), files, (b) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records: semanticRecords, folders: [], generatedAt: 1, ids: true })
      b.bridge.tree.mockImplementation(async (path: string): Promise<TreeResponse> => {
        if (path !== '/v') return { root: path, tree: [], generatedAt: 1 }
        rootReads++
        if (rootReads <= 1) return pending
        return {
          root: '/v',
          tree: [{ type: 'dir', name: 'Old', path: '/v/Old', children: [
            { type: 'file', name: 'data.json', path: '/v/Old/data.json', kind: 'text', size: 1, mtime: 1 },
          ] }],
          generatedAt: 2,
        }
      })
      b.bridge.file.rename.mockImplementation(async ({ oldPath, newPath }) => ({ oldPath, newPath, kind: 'dir' }))
    })

    await act(async () => void await captured.sidebar?.onRenameFile('/v/Old', '/v/New', 'dir'))
    expect(rootReads).toBe(2)
    expect(sheetText(el)).toBe("Rename 'Old' to 'New'? Links in 1 page will be updated.")
    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/Old', newPath: '/v/New' })
    expect(files['/v/A.md'].content).toBe('[[New/data.json]]\n')
    await act(async () => release())
  })

  it('a FOLDER rename counts the name links to the folder itself — a page\u2019s and another folder\u2019s Page — and confirming rewrites both (YAZ-2290 D10, YAZ-4584 D40)', async () => {
    const TEAM = '---\nfolder_settings:\n  views:\n    - type: page\n      name: Page\n---\n- [[Projects]]\n'
    const files = { '/v/A.md': { content: 'See [[Projects]].\n', mtime: 1 }, '/v/Team/.folder.md': { content: TEAM, mtime: 1 } }
    const page = { views: [{ type: 'page', name: 'Page' }] }
    const { bridge, el } = await mount(defaultAppState(), identity(), files, (b) => {
      b.bridge.index.mockResolvedValue({
        root: '/v',
        records: [record('/v/A.md', { links: ['Projects'] }), record('/v/Projects/Plan.md')],
        folders: [record('/v/Team/.folder.md', { properties: { folder_settings: page }, links: ['Projects'] })],
        generatedAt: 1,
        ids: true,
      })
      b.bridge.tree.mockResolvedValue({
        root: '/v',
        tree: [{ type: 'dir', name: 'Projects', path: '/v/Projects', children: [] }, { type: 'dir', name: 'Team', path: '/v/Team', children: [] }],
        generatedAt: 1,
      })
      b.bridge.file.rename.mockImplementation(async ({ oldPath, newPath }) => ({ oldPath, newPath, kind: 'dir' }))
    })

    await act(async () => void await captured.sidebar?.onRenameFile('/v/Projects', '/v/Work', 'dir'))
    expect(sheetText(el)).toBe("Rename 'Projects' to 'Work'? Links in 2 pages will be updated.")
    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/v/Projects', newPath: '/v/Work' })
    expect(files['/v/A.md'].content).toBe('See [[Work]].\n')
    expect(files['/v/Team/.folder.md'].content).toContain('- [[Work]]')
  })

  it('always refreshes a ready directory catalog so newly visible descendants count and rewrite', async () => {
    const semanticRecords = [record('/v/A.md', { links: ['Old/data.json'] })]
    const files = { '/v/A.md': { content: '[[Old/data.json]]\n', mtime: 1 } }
    const { bridge, el } = await mount(defaultAppState(), identity(), files, (b) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records: semanticRecords, folders: [], generatedAt: 1, ids: true })
      b.bridge.tree.mockResolvedValue({
        root: '/v',
        tree: [{ type: 'dir', name: 'Old', path: '/v/Old', children: [] }],
        generatedAt: 1,
      })
      b.bridge.file.rename.mockImplementation(async ({ oldPath, newPath }) => ({ oldPath, newPath, kind: 'dir' }))
    })
    const readsBeforeRename = bridge.tree.mock.calls.filter(([path]) => path === '/v').length
    bridge.tree.mockResolvedValue({
      root: '/v',
      tree: [{ type: 'dir', name: 'Old', path: '/v/Old', children: [
        { type: 'file', name: 'data.json', path: '/v/Old/data.json', kind: 'text', size: 1, mtime: 2 },
      ] }],
      generatedAt: 2,
    })

    await act(async () => void await captured.sidebar?.onRenameFile('/v/Old', '/v/New', 'dir'))

    expect(bridge.tree.mock.calls.filter(([path]) => path === '/v')).toHaveLength(readsBeforeRename + 1)
    expect(sheetText(el)).toBe("Rename 'Old' to 'New'? Links in 1 page will be updated.")
    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(files['/v/A.md'].content).toBe('[[New/data.json]]\n')
  })

  it('fails closed with a passive notice when the required fresh rename catalog cannot load', async () => {
    const { bridge, el } = await mount(defaultAppState(), identity(), {}, (b) => {
      b.bridge.tree.mockImplementation(async (path: string): Promise<TreeResponse> => {
        if (path === '/v') throw new Error('tree unavailable')
        return { root: path, tree: [], generatedAt: 1 }
      })
    })

    await act(async () => void await captured.sidebar?.onRenameFile('/v/data.json', '/v/data-v2.json', 'file'))
    expect(bridge.tree.mock.calls.filter(([path]) => path === '/v')).toHaveLength(2) // one shared boot read (YAZ-2191) + the rename's own
    expect(bridge.file.rename).not.toHaveBeenCalled()
    expect(el.querySelector('.confirm')).toBeNull()
    expect(el.querySelector('.link-notice')?.textContent).toBe("Can't rename: couldn't load the current file list")
  })

  it('rejects a catalog response for a different root before confirmation or mutation', async () => {
    const { bridge, el } = await mount(defaultAppState(), identity(), {}, (b) => {
      b.bridge.tree.mockResolvedValue({ root: '/other', tree: [], generatedAt: 1 })
    })

    await act(async () => void await captured.sidebar?.onRenameFile('/v/data.json', '/v/data-v2.json', 'file'))

    expect(bridge.file.rename).not.toHaveBeenCalled()
    expect(el.querySelector('.confirm')).toBeNull()
    expect(el.querySelector('.link-notice')?.textContent).toBe("Can't rename: couldn't load the current file list")
  })

  it('uses directory-prefix semantics for a directory whose name looks like a supported file', async () => {
    const semanticRecords = [record('/v/R.md', { links: ['Archive.json/N'] }), record('/v/Archive.json/N.md')]
    const count = vi.spyOn(renameLinks, 'countLinkReferences')
    try {
      const { el } = await mount(defaultAppState(), identity(), {}, (b) =>
        b.bridge.index.mockResolvedValue({ root: '/v', records: semanticRecords, folders: [], generatedAt: 1, ids: true }),
      )
      await act(async () => void captured.sidebar?.onRenameFile('/v/Archive.json', '/v/Renamed.json', 'dir'))

      expect(count).toHaveBeenCalledWith({
        ids: true,
        root: '/v',
        oldPath: '/v/Archive.json',
        kind: 'dir',
        records: semanticRecords,
        folders: [],
        dirs: [],
      })
      expect(sheetText(el)).toBe("Rename 'Archive.json' to 'Renamed.json'? Links in 1 page will be updated.")
    } finally {
      count.mockRestore()
    }
  })
})

describe('App root-missing (C2, GRO-2164)', () => {
  it('the open folder vanishing on disk drops the window to the Welcome screen', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/v')
    expect(el.querySelector('.welcome')).toBeNull()
    act(() => captured.sidebar?.onRootMissing('/v'))
    expect(el.querySelector('.welcome__title')?.textContent?.trim()).toBe('Yaseen Docs')
    expect(el.querySelector('[data-sidebar]')).toBeNull()
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith({ root: null, file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarLens: 'files' })
  })
})

/**
 * Delete wiring (GRO-2272 `B3-`). The ordering test is the point of this block: retire the
 * editor BEFORE the workspace remap, because removing a page unmounts its editor and the unmount
 * flush would write the buffer back to disk, recreating the file that was just trashed.
 */
describe('in-app delete (GRO-2272)', () => {
  it('retires the editor BEFORE remapping the workspace — asserted by call order, not by reading the code', async () => {
    const order: string[] = []
    const retireSpy = vi.spyOn(continuity, 'retireDeletedPath').mockImplementation(() => void order.push('retire'))
    const files = { '/v/a.md': { content: '# a', mtime: 1 }, '/v/b.md': { content: '# b', mtime: 1 } }
    const b = installBridge(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/b.md',
      tabs: ['/v/b.md'],
      rightPanel: { open: true, width: 440, items: ['/v/a.md'], expanded: '/v/a.md' },
    }, files)
    await storage.init()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => root?.render(<App />))
    // setIdentity is the workspace mirror: its first call AFTER the event is the remap.
    b.bridge.window.setIdentity.mockImplementation(async () => void order.push('workspace'))
    await act(async () => b.emitFileDeleted('/v/a.md'))
    expect(order[0]).toBe('retire')
    expect(order).toEqual(['retire', 'workspace'])
    retireSpy.mockRestore()
  })

  it('a file event closes that tab and activates the heir', async () => {
    const files = { '/v/a.md': { content: '# a', mtime: 1 }, '/v/b.md': { content: '# b', mtime: 1 } }
    const b = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] }, files)
    await act(async () => b.emitFileDeleted('/v/a.md'))
    expect(document.title).toContain('b')
  })

  it('a dir event retires and closes every tab under the folder', async () => {
    const retireDir = vi.spyOn(continuity, 'retireDeletedDir')
    const files = { '/v/Docs/a.md': { content: '# a', mtime: 1 }, '/v/x.md': { content: '# x', mtime: 1 } }
    const b = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/Docs/a.md', tabs: ['/v/Docs/a.md', '/v/x.md'] }, files)
    await act(async () => b.emitFileDeleted('/v/Docs', 'dir'))
    expect(retireDir).toHaveBeenCalledWith('/v/Docs')
    expect(document.title).toContain('x')
    retireDir.mockRestore()
  })

  it('the delete path never fetches the index — link rewriting would need it (LOCKED decision C)', async () => {
    // A rename fetches the index to find referencing pages. A delete must NOT: pages linking
    // to a deleted page stay byte-identical. Asserted across BOTH event kinds; the
    // sidebar-triggered call is covered end-to-end in C3, where the menu item exists.
    const files = { '/v/Docs/a.md': { content: '# a', mtime: 1 }, '/v/x.md': { content: '# x', mtime: 1 } }
    const b = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/Docs/a.md', tabs: ['/v/Docs/a.md', '/v/x.md'] }, files)
    b.bridge.index.mockClear()
    await act(async () => b.emitFileDeleted('/v/Docs', 'dir'))
    await act(async () => b.emitFileDeleted('/v/x.md'))
    expect(b.bridge.index).not.toHaveBeenCalled()
    expect(b.bridge.file.rename).not.toHaveBeenCalled()
  })

  it('a delete that sends the item to the Trash plays ONE trash sound; one that fails plays none (YAZ-3267 D15, S55, S56)', async () => {
    const files = { '/v/a.md': { content: '# a', mtime: 1 } }
    const b = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, files)
    await act(async () => await captured.sidebar?.onDeleteEntries(['/v/Docs']))
    expect(b.bridge.app.sound.mock.calls).toEqual([['trash']])
    b.bridge.file.delete.mockRejectedValueOnce({ code: 'IO_ERROR', message: 'trash failed', path: '/v/a.md' })
    await act(async () => await captured.sidebar?.onDeleteEntries(['/v/a.md']))
    expect(b.bridge.app.sound).toHaveBeenCalledTimes(1)
  })

  it('a delete for a path this window does not have open changes nothing', async () => {
    const files = { '/v/a.md': { content: '# a', mtime: 1 } }
    const b = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, files)
    const before = document.title
    await act(async () => b.emitFileDeleted('/v/somewhere-else.md'))
    expect(document.title).toBe(before)
  })
})

// ---------------------------------------------------------------- vault open writes nothing

/**
 * Opening a vault creates no file (YAZ-2290). The stub bridge answers `tree` for any path, so
 * this vault has its `.yaseendocs/` — the case that used to get a `Home.md` written into it.
 */
describe('opening a vault creates no file (YAZ-2290)', () => {
  it('a vault with no Home is left exactly as it is, and nothing probes the dotfolder', async () => {
    const b = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(b.bridge.createFile).not.toHaveBeenCalled()
    expect(b.bridge.tree).not.toHaveBeenCalledWith('/v/.yaseendocs')
  })
})

/**
 * Card review in App (YAZ-4967): each vault counts its due cards for the sidebar's Inbox row and holds one
 * session, which App draws as the Inbox screen over the tab stack.
 */
describe('App card review (YAZ-4967)', () => {
  const H = 3_600_000
  /** A page of `cards`: each `[id, reviews]`, as the index hands them (D4). */
  const page = (name: string, folder: string, ...cards: [string, { at: string; rating: 'again' | 'good' }[]][]): IndexRecord => ({
    path: `/v/${folder === '' ? '' : `${folder}/`}${name}.md`, name: `${name}.md`, basename: name, title: name, folder, ext: 'md', size: 1, ctime: 1, mtime: 1,
    properties: {}, aliases: [], tags: [], links: [], embeds: [], cards: cards.map(([id, reviews]) => ({ id, off: false, next: false, reviews })),
  })
  // Two Remembered an hour ago: out of its same-day steps, so not due (YAZ-5020: a new card needs two in a row).
  const hourAgo = () => [
    { at: new Date(Date.now() - H).toISOString().slice(0, 16) + ':00.000Z', rating: 'good' as const },
    { at: new Date(Date.now() - H + 60_000).toISOString().slice(0, 16) + ':00.000Z', rating: 'good' as const },
  ]
  const RECORDS = () => [
    page('x', '', ['V-1', [{ at: '2020-01-01T09:00:00.000Z', rating: 'good' }]], ['V-2', hourAgo()]), // due; not due
    page('p', 'Work', ['V-3', []]), // new
  ]
  const withIndex = (records: IndexRecord[], ids = true) => (b: ReturnType<typeof installBridge>) =>
    void b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids })
  const TABS: IdentityFixture = { id: 'w1', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md'] }
  const openInbox = () => act(() => captured.sidebar?.onOpenInbox())

  it('a vault with no review.json reviews cards: the sidebar gets the due count — a due card and a new one, not the card answered an hour ago', async () => {
    await mount(defaultAppState(), TABS, {}, withIndex(RECORDS()))
    expect(captured.sidebar?.review).toBe(true)
    expect(captured.sidebar?.dueCount).toBe(2)
    expect(captured.sidebar?.reviewing).toBe(false)
  })

  it('YAZ-5011: the Inbox row opens the Inbox as its own tab, last in the strip; a page tab brings its page to the front and the Inbox stays open behind; the row goes back to it; its ✕ closes it', async () => {
    const { el } = await mount(defaultAppState(), TABS, {}, withIndex(RECORDS()))
    const strip = () => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
    openInbox()
    expect(captured.sidebar?.reviewing).toBe(true)
    await vi.waitFor(() => expect(el.querySelector('.tabstack .card-inbox')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    expect(strip()).toEqual(['a', 'b', 'Inbox*'])
    // A second click goes to the open Inbox tab: one per window, and it stays open.
    openInbox()
    expect(strip()).toEqual(['a', 'b', 'Inbox*'])
    // The active page's tab, under the Inbox: its page comes to the front; the Inbox tab stays, hidden.
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')][1].click())
    expect(strip()).toEqual(['a', 'b*', 'Inbox'])
    expect(captured.sidebar?.reviewing).toBe(false)
    expect(el.querySelector<HTMLElement>('.card-inbox')?.hidden).toBe(true)
    openInbox()
    expect(strip()).toEqual(['a', 'b', 'Inbox*'])
    expect(el.querySelector<HTMLElement>('.card-inbox')?.hidden).toBe(false)
    act(() => el.querySelector<HTMLButtonElement>('.tabbar [aria-label="Close Inbox"]')!.click())
    expect(strip()).toEqual(['a', 'b*'])
    expect(el.querySelector('.card-inbox')).toBeNull()
  })

  it('YAZ-5038: a board tab under the Inbox tab is a tab behind: its layer hides, and File › Share Link finds no board on show; back on its tab, both are as before', async () => {
    const BOARD: IdentityFixture = { id: 'w1', root: '/v', file: '/v/Plan.excalidraw', tabs: ['/v/a.md', '/v/Plan.excalidraw'] }
    const { el, bridge, emitShareLink } = await mount(defaultAppState(), BOARD, {}, withIndex(RECORDS()))
    const layer = () => el.querySelector<HTMLElement>('.tabstack__layer:not(.tabstack__layer--hidden)')
    expect(layer()).toBeInstanceOf(HTMLElement)
    openInbox()
    await vi.waitFor(() => expect(el.querySelector('.card-inbox')?.hasAttribute('hidden')).toBe(false), { timeout: SLOW_RUNNER_MS })
    // No layer of the stack shows: the Inbox is the tab on show.
    expect(layer()).toBeNull()
    await act(async () => emitShareLink())
    expect(el.querySelector('[role="dialog"][aria-label^="Share "]')).toBeNull()
    expect(bridge.share.get).not.toHaveBeenCalled()
    // The board's tab: its layer shows, and Share Link is its own again.
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')][1].click())
    expect(layer()).toBeInstanceOf(HTMLElement)
    await act(async () => emitShareLink())
    await vi.waitFor(() => expect(el.querySelector('[role="dialog"][aria-label="Share Plan"]')).not.toBeNull(), { timeout: SLOW_RUNNER_MS }) // a lazy chunk: slow on a loaded CI runner
  })

  it('YAZ-5041: the Inbox tab to the front tells main no page is in front, so the app menu follows no page; the page tab tells main a page is in front again', async () => {
    const BOARD: IdentityFixture = { id: 'w1', root: '/v', file: '/v/Plan.excalidraw', tabs: ['/v/a.md', '/v/Plan.excalidraw'] }
    const { el, bridge } = await mount(defaultAppState(), BOARD, {}, withIndex(RECORDS()))
    const told = bridge.hotkeys.noPageInFront
    // A page on show: main reads the window's tab, as before; nothing to tell.
    expect(told).not.toHaveBeenCalledWith(true)
    openInbox()
    await vi.waitFor(() => expect(told).toHaveBeenLastCalledWith(true), { timeout: SLOW_RUNNER_MS })
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')][1].click())
    await vi.waitFor(() => expect(told).toHaveBeenLastCalledWith(false))
  })

  it('YAZ-5016: the Inbox tab, dragged first, keeps its place: a page tab and the sidebar\'s Inbox row go to it there; its menu\'s "Close other tabs" keeps it in front; closed and opened again, it stands at the end', async () => {
    const { el } = await mount(defaultAppState(), TABS, {}, withIndex(RECORDS()))
    const strip = () => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
    const tabEl = (name: string) => [...el.querySelectorAll<HTMLElement>('.tabbar .tabbar__tab')].find((t) => t.querySelector('[role="tab"]')?.textContent === name)!
    const drag = (target: Element, type: string, clientX: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX })))
    openInbox()
    await vi.waitFor(() => expect(el.querySelector('.tabstack .card-inbox')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    expect(strip()).toEqual(['a', 'b', 'Inbox*'])
    // jsdom lays out no tab: a point left of the strip is its first slot.
    drag(tabEl('Inbox'), 'dragstart', 0)
    drag(tabEl('a'), 'drop', -1)
    expect(strip()).toEqual(['Inbox*', 'a', 'b'])
    // A page tab to the front, then the sidebar's Inbox row: the Inbox tab comes to the front where it stands.
    act(() => tabEl('b').querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    expect(strip()).toEqual(['Inbox', 'a', 'b*'])
    openInbox()
    expect(strip()).toEqual(['Inbox*', 'a', 'b'])
    // Its menu: only the tab's own items (YAZ-5054: "Move to new window" too; no other window, so no "Move to"). "Close other tabs" closes the page tabs, and the Inbox tab stays in front.
    act(() => void tabEl('Inbox').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    const items = [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    expect(items.map((item) => item.textContent)).toEqual(['Move to new window', 'Close tab', 'Close other tabs', 'Close tabs to the right'])
    act(() => items[2].click())
    expect(strip()).toEqual(['Inbox*'])
    expect(el.querySelector<HTMLElement>('.card-inbox')?.hidden).toBe(false)
    // Closed, then opened again with page tabs open: at the end, as a new tab.
    act(() => captured.sidebar?.onOpenFile('/v/a.md'))
    act(() => el.querySelector<HTMLButtonElement>('.tabbar [aria-label="Close Inbox"]')!.click())
    expect(strip()).toEqual(['a*'])
    openInbox()
    expect(strip()).toEqual(['a', 'Inbox*'])
  })

  it('YAZ-5054: the Inbox tab moves to a new window with its scope, filter and card, and closes here; "Move to ▸" another window the same; the sidebar row opens one in a new window and keeps this one', async () => {
    const win = (id: string, tabs: string[]): WindowEntry => ({ id, root: '/v', roots: ['/v'], file: tabs.at(-1) ?? null, tabs, rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files', bounds: { x: 0, y: 0, width: 800, height: 600 } })
    const { el, bridge } = await mount({ ...defaultAppState(), windows: [win('w1', ['/v/a.md', '/v/b.md']), win('w2', ['/v/x.md'])] }, TABS, {}, withIndex(RECORDS()))
    const strip = () => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
    const menu = () => {
      act(() => void el.querySelector('.tabbar__tab--inbox')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
      return [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    }
    await act(async () => captured.sidebar?.onReviewFolder('/v/Work'))
    await vi.waitFor(() => expect(el.querySelector('.tabstack .card-inbox')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    expect(strip()).toEqual(['a', 'b', 'Inbox · Work*'])
    const toNew = menu().find((item) => item.textContent === 'Move to new window')!
    await act(async () => toNew.click())
    // The card on show goes too (the hook's test); this fixture's page has no card text, so the done screen shows and there is none.
    expect(bridge.window.inboxToNewWindow).toHaveBeenCalledExactlyOnceWith({ root: '/v', folder: 'Work', filter: 'all' })
    await vi.waitFor(() => expect(strip()).toEqual(['a', 'b*']))
    expect(captured.sidebar?.reviewing).toBe(false)
    // "Move to ▸" the other window that shows the vault.
    openInbox()
    await vi.waitFor(() => expect(strip()).toEqual(['a', 'b', 'Inbox*']))
    const moveTo = menu().find((item) => item.textContent === 'Move to')!
    act(() => moveTo.click())
    const row = [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__sub [role="menuitem"]')][0]
    await act(async () => row.click())
    expect(bridge.window.moveInboxTo).toHaveBeenCalledExactlyOnceWith('w2', expect.objectContaining({ root: '/v', filter: 'all' }))
    await vi.waitFor(() => expect(strip()).toEqual(['a', 'b*']))
    // The sidebar row's "Open in new window": a fresh Inbox there; nothing closes here.
    openInbox()
    await act(async () => captured.sidebar?.onInboxNewWindow?.('/v'))
    expect(bridge.window.inboxToNewWindow).toHaveBeenLastCalledWith({ root: '/v' })
    expect(strip()).toEqual(['a', 'b', 'Inbox*'])
  })

  it('YAZ-5054: an Inbox moved here opens on its scope, filter and card once the index is in; a window that has its own Inbox goes to it instead', async () => {
    const { el, emitTakeInbox } = await mount(defaultAppState(), TABS, {}, withIndex(RECORDS()))
    const strip = () => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
    act(() => emitTakeInbox({ root: '/v', filter: 'new', card: { path: '/v/Work/p.md', id: 'V-3' } }))
    await vi.waitFor(() => expect(strip()).toEqual(['a', 'b', 'Inbox*']), { timeout: SLOW_RUNNER_MS })
    await vi.waitFor(() => expect(el.querySelector('.card-inbox')?.textContent).toContain('New cards'), { timeout: SLOW_RUNNER_MS })
    // Its own Inbox stays as it is: the moved one goes to it.
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')][0].click())
    expect(strip()).toEqual(['a*', 'b', 'Inbox'])
    act(() => emitTakeInbox({ root: '/v', folder: 'Work' }))
    await vi.waitFor(() => expect(strip()).toEqual(['a', 'b', 'Inbox*']))
    // A vault this window does not show: nothing opens.
    act(() => el.querySelector<HTMLButtonElement>('.tabbar [aria-label="Close Inbox"]')!.click())
    act(() => emitTakeInbox({ root: '/elsewhere' }))
    expect(strip()).toEqual(['a*', 'b'])
  })

  it('"Review this folder" and "Review this page" start a session over that scope: its first card\'s page is read', async () => {
    const { bridge, el } = await mount(defaultAppState(), TABS, {}, withIndex(RECORDS()))
    const inboxTabs = () => [...el.querySelectorAll('.tabbar .tabbar__tab--inbox [role="tab"]')].map((t) => t.textContent)
    bridge.readFile.mockClear()
    await act(async () => captured.sidebar?.onReviewFolder('/v/Work'))
    expect(captured.sidebar?.reviewing).toBe(true)
    expect(bridge.readFile).toHaveBeenCalledWith('/v/Work/p.md')
    expect(inboxTabs()).toEqual(['Inbox · Work'])
    bridge.readFile.mockClear()
    await act(async () => captured.sidebar?.onReviewPage('/v/x.md'))
    expect(bridge.readFile).toHaveBeenCalledWith('/v/x.md')
    expect(bridge.readFile).not.toHaveBeenCalledWith('/v/Work/p.md')
    // YAZ-5011: the same Inbox tab, with the new scope.
    expect(inboxTabs()).toEqual(['Inbox · x'])
  })

  it('review off in review.json: no Inbox, nothing due, no session', async () => {
    await mount(defaultAppState(), TABS, {}, (b) => {
      b.bridge.vaultConfig.read.mockImplementation(async (_root, name) => (name === VAULT_SETTINGS_FILE ? { version: 1, review: { enabled: false } } : null))
      withIndex(RECORDS())(b)
    })
    expect(captured.sidebar?.review).toBe(false)
    expect(captured.sidebar?.dueCount).toBe(0)
    openInbox()
    expect(captured.sidebar?.reviewing).toBe(false)
  })
})

/**
 * THE PAGE CARD FLOW (YAZ-4962; the App-level test YAZ-4965 names, no Playwright): a page with a card → the Inbox
 * shows it → Space shows the hidden words, then the next side → Remembered writes the review to the card line, as
 * the hover said → ⌘Z takes it back off the line → the done screen when nothing is due. The bridge's file store is
 * the disk: the asserts read the Markdown the app wrote. And the card window opens from the editor's open-card hook.
 */
describe('App: the card flow (YAZ-4962)', () => {
  const PAGE = '/v/cards.md'
  const page = (line: string) => `# Cards\n\n\`\`\`card\nCapital of {{France}}\n---\n{{Paris}}\n\`\`\`\n${line}\n`
  const record = (): IndexRecord => ({
    path: PAGE, name: 'cards.md', basename: 'cards', title: 'Cards', folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1,
    properties: {}, aliases: [], tags: [], links: [], embeds: [], cards: [{ id: 'WIKI-9', off: false, next: false, reviews: [] }],
  })
  const TABS: IdentityFixture = { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }
  const inbox = (el: HTMLElement) => el.querySelector<HTMLElement>('.card-inbox')
  const press = (el: HTMLElement, key: string, init: KeyboardEventInit = {}) =>
    act(async () => void inbox(el)?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))
  const hidden = (el: HTMLElement) => [...el.querySelectorAll('.card-inbox .card__hidden')].map((s) => s.textContent)
  const sides = (el: HTMLElement) => el.querySelectorAll('.card-inbox .card__side').length

  it('a page with a card: the Inbox shows it; Space steps; Remembered writes the review the hover showed; ⌘Z removes it; nothing due: "Inbox complete."', async () => {
    const files = { [PAGE]: { content: page('<!-- card: WIKI-9 -->'), mtime: 1 }, '/v/a.md': { content: '# A\n', mtime: 1 } }
    const { el } = await mount(defaultAppState(), TABS, files, (b) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [record()], folders: [], generatedAt: 1, ids: true }))
    expect(captured.sidebar?.dueCount).toBe(1)
    act(() => captured.sidebar?.onOpenInbox())
    await vi.waitFor(() => expect(el.querySelector('.card-inbox .card__side')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    // The head: the ID, no brackets (YAZ-5037 "Title · ID", the ID first, D20); the card's first line is not said again above the card.
    expect(el.querySelector('.card-inbox .explore__title')).toBeNull()
    expect(el.querySelector('.card-inbox .card__id')?.textContent).toBe('WIKI-9')
    expect(el.querySelector('.card-inbox__place')?.textContent).toBe('0 / 1')
    // The page under the Inbox stays where it was: its tab layer is still mounted.
    expect(el.querySelector('.tabstack__layer [data-editor][data-path="/v/a.md"]')).not.toBeNull()
    // Space (D18): the hidden word of the front, then the back, then its hidden word; then the buttons.
    expect([sides(el), hidden(el)]).toEqual([1, []])
    await press(el, ' ')
    expect([sides(el), hidden(el)]).toEqual([1, ['France']])
    await press(el, ' ')
    expect([sides(el), hidden(el)]).toEqual([2, ['France']])
    // YAZ-5010: the buttons show from the moment the card shows.
    expect(el.querySelectorAll('.card-inbox__answer')).toHaveLength(2)
    await press(el, ' ')
    expect([sides(el), hidden(el)]).toEqual([2, ['France', 'Paris']])
    await vi.waitFor(() => expect(el.querySelectorAll('.card-inbox__answer')).toHaveLength(2))
    const remembered = el.querySelectorAll<HTMLButtonElement>('.card-inbox__answer')[1]
    // A new card's first Remembered keeps it in its same-day steps (YAZ-5020): the hover says "later today".
    expect(remembered.getAttribute('aria-description')).toBe('Remembered · later today')
    // Remembered (0, YAZ-5996/YAZ-6050): the review lands on the card line, written as the line holds reviews (the answer's seconds may
    // end it, YAZ-5033).
    const review = /, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z good(?: \d+s)?/g
    await press(el, '0')
    await vi.waitFor(() => expect(files[PAGE].content).toMatch(/^<!-- card: WIKI-9, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z good(?: \d+s)? -->$/m))
    expect(files[PAGE].content.replace(review, '')).toBe(page('<!-- card: WIKI-9 -->'))
    const once = files[PAGE].content
    // YAZ-5020: still in its steps, the card comes back in this session, from its first step; its second Remembered
    // takes it out of them.
    await vi.waitFor(() => expect([sides(el), hidden(el)]).toEqual([1, []]))
    for (let i = 0; i < 3; i++) await press(el, ' ')
    await vi.waitFor(() => expect(el.querySelectorAll('.card-inbox__answer')).toHaveLength(2))
    expect(el.querySelectorAll<HTMLButtonElement>('.card-inbox__answer')[1].getAttribute('aria-description')).toMatch(/^Remembered · (\d+ days?|today)$/)
    await press(el, '0')
    await vi.waitFor(() => expect(files[PAGE].content.match(review)).toHaveLength(2))
    expect(files[PAGE].content.replace(review, '')).toBe(page('<!-- card: WIKI-9 -->'))
    // Nothing left in the session: the done screen (YAZ-6041 rotating completion title).
    await vi.waitFor(() => expect(el.querySelector('.card-inbox__done-title')?.textContent?.trim()).toBeTruthy())
    // ⌘Z: the last review comes off the line and the card shows again, from its first step.
    await press(el, 'z', { metaKey: true })
    await vi.waitFor(() => expect(files[PAGE].content).toBe(once))
    await vi.waitFor(() => expect(sides(el)).toBe(1))
    expect(hidden(el)).toEqual([])
    // YAZ-5011: Esc does not close the Inbox (a tab; the Esc order goes on to the sidebar); its tab's ✕ does.
    await press(el, 'Escape')
    expect(inbox(el)).not.toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('.tabbar [aria-label="Close Inbox"]')!.click())
    expect(inbox(el)).toBeNull()
    expect(el.querySelector('.tabbar [aria-label="Close Inbox"]')).toBeNull()
  })

  it('the card window opens from the editor\'s open-card hook (`mdapp:card-open`): a card layer of the page, the card read-only; a hook with no page opens nothing', async () => {
    const files = { [PAGE]: { content: page('<!-- card: WIKI-9, title "Capital of France", 2026-01-02T09:00:00.000Z good -->'), mtime: 1 } }
    const { el } = await mount(defaultAppState(), TABS, files, (b) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [record()], folders: [], generatedAt: 1, ids: true }))
    act(() => void document.dispatchEvent(new CustomEvent(CARD_OPEN, { detail: { path: null, cardId: 'WIKI-9', index: 0 } })))
    await act(async () => {})
    expect(document.querySelector('.explore')).toBeNull()
    act(() => void el.querySelector('.tabstack')?.dispatchEvent(new CustomEvent(CARD_OPEN, { bubbles: true, detail: { path: PAGE, cardId: 'WIKI-9', index: 0 } })))
    await vi.waitFor(() => expect(document.querySelector('.explore__layer[data-kind="card"] .card__side')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    const layer = document.querySelector<HTMLElement>('.explore__layer[data-kind="card"]')!
    expect(layer.querySelector('.card > .card-band')?.textContent).toBe('Capital of France')
    expect(layer.querySelector('.card__id')?.textContent).toBe('WIKI-9')
    expect(layer.querySelector('.card-reviews .backlinks__title')?.textContent).toBe('1 Review')
    expect(layer.querySelector('.card-strip__line')?.textContent).toMatch(/^Due /)
  })

  it('YAZ-5152: the preview ask (`mdapp:card-preview`) shows the card as the Inbox does, over the window, inside the app (its Card spacing); Space steps; Esc closes it; nothing is written', async () => {
    const files = { [PAGE]: { content: page('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->'), mtime: 1 } }
    const { el, bridge } = await mount(defaultAppState(), TABS, files, (b) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [record()], folders: [], generatedAt: 1, ids: true }))
    const writesBefore = bridge.writeFile.mock.calls.length
    act(() => void el.querySelector('.tabstack')?.dispatchEvent(new CustomEvent(CARD_PREVIEW, { bubbles: true, detail: { path: PAGE, id: 'WIKI-9', text: 'Capital of {{France}}\n---\n{{Paris}}', notitle: false, reviews: [{ at: '2026-01-02T09:00:00.000Z', rating: 'good' }] } })))
    await vi.waitFor(() => expect(document.querySelector('.card-preview .card-inbox__card .card__side')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    const preview = document.querySelector<HTMLElement>('.card-preview')!
    expect(preview.closest('.app')).not.toBeNull()
    expect(preview.querySelector('.card-preview__label')?.textContent).toBe('Preview')
    await act(async () => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })))
    expect([...preview.querySelectorAll('.card__hidden')].map((h) => h.textContent)).toEqual(['France'])
    await act(async () => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    await vi.waitFor(() => expect(document.querySelector('.card-preview')).toBeNull())
    expect(bridge.writeFile.mock.calls.length).toBe(writesBefore)
  })

  /** YAZ-5152 option A (Yaseen: "Yes, A"): the preview is inside the app, as the Inbox tab is. */
  describe('YAZ-5152 A: the preview fills the page area', () => {
    const TWO: IdentityFixture = { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] }
    const stripLabels = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
    const activeLabel = (el: HTMLElement) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent
    const tabNamed = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')].find((t) => t.textContent === label)!
    const mountTwo = () => {
      const files = { [PAGE]: { content: page('<!-- card: WIKI-9 -->'), mtime: 1 }, '/v/a.md': { content: '# A\n', mtime: 1 }, '/v/b.md': { content: '# B\n', mtime: 1 } }
      return mount(defaultAppState(), TWO, files, (b) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [record()], folders: [], generatedAt: 1, ids: true }))
    }
    const openPreview = async (from: Element) => {
      act(() => void from.dispatchEvent(new CustomEvent(CARD_PREVIEW, { bubbles: true, detail: { path: PAGE, id: 'WIKI-9', text: 'Capital of {{France}}\n---\n{{Paris}}', title: '', notitle: false, reviews: [] } })))
      await vi.waitFor(() => expect(document.querySelector('.card-preview .card-inbox__card .card__side')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
      return document.querySelector<HTMLElement>('.card-preview')!
    }
    const press = (el: Element, init: MouseEventInit = {}) => act(() => void el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, ...init })))
    const gone = () => vi.waitFor(() => expect(document.querySelector('.card-preview')).toBeNull())

    it('the frame stays: the preview is in the tab stack, the sidebar and the tab row show beside it, the tab you came from stays active; ⌘W closes only the preview', async () => {
      const { el, emitCloseTab } = await mountTwo()
      const preview = await openPreview(el.querySelector('.tabstack')!)
      expect(preview.parentElement?.classList.contains('tabstack')).toBe(true)
      expect(el.querySelector('.tabbar-row')).not.toBeNull()
      expect(el.querySelector('aside.sidebar')).not.toBeNull()
      expect([stripLabels(el), activeLabel(el)]).toEqual([['a', 'b'], 'a'])
      act(() => emitCloseTab())
      await gone()
      expect([stripLabels(el), activeLabel(el)]).toEqual([['a', 'b'], 'a'])
    })

    it('ONE click on a tab closes the preview and switches to that tab; ONE click in the sidebar closes it and opens the page', async () => {
      const { el } = await mountTwo()
      await openPreview(el.querySelector('.tabstack')!)
      const b = tabNamed(el, 'b')
      press(b)
      act(() => b.click())
      await gone()
      expect(activeLabel(el)).toBe('b')
      await openPreview(el.querySelector('.tabstack')!)
      press(el.querySelector('aside.sidebar')!)
      act(() => captured.sidebar?.onOpenFile('/v/a.md'))
      await gone()
      expect([stripLabels(el), activeLabel(el)]).toEqual([['a', 'b'], 'a'])
    })

    it('from Explore: Explore hides while the preview shows (its layers kept), and Esc brings it back; a click on a tab leaves both', async () => {
      const { el, emitExplore } = await mountTwo()
      act(() => emitExplore())
      await vi.waitFor(() => expect(document.querySelector('.explore')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
      const explore = document.querySelector<HTMLElement>('.explore')!
      await openPreview(explore)
      expect(explore.hidden).toBe(true)
      await act(async () => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
      await gone()
      expect(document.querySelector('.explore')).toBe(explore)
      expect(explore.hidden).toBe(false)
      await openPreview(explore)
      const b = tabNamed(el, 'b')
      press(b)
      act(() => b.click())
      await gone()
      await vi.waitFor(() => expect(document.querySelector('.explore')).toBeNull())
      expect(activeLabel(el)).toBe('b')
    })
  })

  /**
   * YAZ-5009 round 2 (Yaseen: "esc again doesnt take me back to inbox"), over YAZ-5145 (the Inbox's E opens Explore's own
   * page layer, in edit, landed on the card in Edit card): the whole round trip over App's real wiring — the Inbox tab,
   * its window keys, the Explore stack's keys on its root, the real page editor in the layer and the card's real Edit
   * card, and App's last Esc (`escapeOrder`). Each key goes where the browser sends it: to the element that has the
   * keyboard (`document.activeElement`), not to a chosen component. Esc steps back one step at a time (Edit card, the
   * layer's edit, the layer); ⌘↵ leaves the layer's edit at once (YAZ-4988), then goes back to the Inbox.
   */
  describe.each([
    ['Esc', { key: 'Escape' }, 3],
    ['⌘↵', { key: 'Enter', metaKey: true }, 2],
  ] as const)('YAZ-5145: Inbox › E › the page layer in edit, the card in Edit card › %s › … › back to the Inbox', (_name, done, keys) => {
    const typed = (init: KeyboardEventInit) => act(async () => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })))
    const layer = () => document.querySelector<HTMLElement>('.explore__layer[data-kind="page"]')

    it.each([
      ['the same text', ''],
      ['a changed text', ' (Seine)'],
    ])('with %s: the keys go back one step each, then the Inbox tab is active, at the same card and step', async (_what, added) => {
      captured.realEditor = true
      const files = { [PAGE]: { content: page('<!-- card: WIKI-9 -->'), mtime: 1 }, '/v/a.md': { content: '# A\n', mtime: 1 } }
      const { el } = await mount(defaultAppState(), TABS, files, (b) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [record()], folders: [], generatedAt: 1, ids: true }))
      act(() => captured.sidebar?.onOpenInbox())
      await vi.waitFor(() => expect(el.querySelector('.card-inbox .card__side')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
      await vi.waitFor(() => expect(inbox(el)?.contains(document.activeElement)).toBe(true))
      // One Space: the front's hidden word shows. That is the step to come back to.
      await typed({ key: ' ' })
      expect([sides(el), hidden(el)]).toEqual([1, ['France']])
      // E: Explore's own page layer (no card window), in edit, the card in Edit card, the caret in its text.
      await typed({ key: 'e' })
      expect(document.querySelector('.explore__layer[data-kind="card"]')).toBeNull()
      const editor = () => layer()?.querySelector<HTMLElement>('.explore__body--edit .card .card__editor .ProseMirror') ?? null
      await vi.waitFor(() => expect(editor()?.textContent).toContain('Paris'), { timeout: SLOW_RUNNER_MS })
      await vi.waitFor(() => expect(editor()?.contains(document.activeElement)).toBe(true))
      if (added !== '') {
        const inner = cardBlockViewOfDom(editor()!.closest('.card'))!.cardEditor!.view()!
        act(() => inner.dispatch(inner.state.tr.insertText(added, inner.state.doc.content.size - 1)))
      }
      // The keys before the last: back to reading (Esc: Edit card's Done first), the layer stays, the keyboard in it.
      for (let i = 0; i < keys - 1; i++) {
        await typed(done)
        await act(async () => {})
      }
      await vi.waitFor(() => expect(layer()?.querySelector('.explore__body--edit')).toBeNull(), { timeout: SLOW_RUNNER_MS })
      if (added !== '') await vi.waitFor(() => expect(files[PAGE].content).toContain(`{{Paris}}${added}`), { timeout: SLOW_RUNNER_MS })
      await vi.waitFor(() => expect(layer()?.contains(document.activeElement)).toBe(true))
      // The last key: the layer closes, back to the Inbox tab, at the same card and step.
      await typed(done)
      await vi.waitFor(() => expect(document.querySelector('.explore')).toBeNull())
      const active = el.querySelector('.tabbar [role="tab"][aria-selected="true"]')
      expect(active?.textContent).toBe('Inbox')
      expect(inbox(el)?.hidden).toBe(false)
      expect(el.querySelector('.card-inbox .card__id')?.textContent).toContain('WIKI-9')
      expect([sides(el), hidden(el)]).toEqual([1, ['France']])
      // The keyboard is back in the Inbox: the next Space is the Inbox's.
      expect(inbox(el)?.contains(document.activeElement)).toBe(true)
      await typed({ key: ' ' })
      expect(sides(el)).toBe(2)
      // No tab was opened by the ⌘↵ (a layer from the Inbox goes back, YAZ-5009).
      expect([...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)).toEqual(['a', 'Inbox'])
    }, 30_000)
  })
})

/**
 * THE WHOLE FLOW (YAZ-4965's verification plan) through the REAL page editor: `/card` in the open page takes its ID at
 * once → the page saves → the index reads the save (the watcher) → the Inbox counts and shows it → Remembered writes the
 * review → ⌘Z takes it off. The page stays OPEN in its tab with unsaved typing elsewhere in it while the Inbox writes
 * (the outside-edit merge, YAZ-3704): the typing and the review both reach the file, and the answer lands QUIETLY in
 * the open page — no outside-change bar, no glow (the app's own write, `announcedWrite`).
 */
describe('App: the card flow from /card, through the real editor (YAZ-4965)', () => {
  const PAGE = '/v/cards.md'
  const scan = (path: string, content: string): IndexRecord => ({
    path, name: path.slice(3), basename: path.slice(3, -3), title: path.slice(3, -3), folder: '', ext: 'md', size: content.length, ctime: 1, mtime: 1,
    properties: {}, aliases: [], tags: [], links: [], embeds: [], cards: cardRecords(splitFrontmatter(content).body),
  })

  it('/card → ID at insert → save → index → Inbox → Remembered writes the line, the open page keeps its typing, quietly → ⌘Z', async () => {
    captured.realEditor = true
    const files: Record<string, { content: string; mtime: number }> = { [PAGE]: { content: '# Cards\n\nIntro\n\nx\n', mtime: 1 } }
    const watchers = new Set<(ev: { type: string; path: string; mtime: number }) => void>()
    const { el, bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: PAGE, tabs: [PAGE] }, files, (b) => {
      b.bridge.index.mockImplementation(async () => ({ root: '/v', records: Object.entries(files).map(([p, f]) => scan(p, f.content)), folders: [], generatedAt: Date.now(), ids: true }))
      b.bridge.watch.mockImplementation((_root?: string, listener?: unknown) => {
        watchers.add(listener as (ev: { type: string; path: string; mtime: number }) => void)
        return () => watchers.delete(listener as (ev: { type: string; path: string; mtime: number }) => void)
      })
      ;(b.bridge as unknown as { mintPageId: (path: string) => Promise<string> }).mintPageId = vi.fn(async () => 'WIKI-9')
    })
    // The watcher tells each write, as main's does (the editor skips its own by mtime; the index reads it again).
    // Main's compare-and-set too: a save against bytes that changed is refused, as `fs:write` refuses it.
    bridge.writeFile.mockImplementation(async ({ path, content, expectedMtime }: { path: string; content: string; expectedMtime?: number }) => {
      if (expectedMtime !== undefined && files[path] !== undefined && expectedMtime !== files[path].mtime) return Promise.reject({ code: 'CONFLICT', message: 'changed on disk', path })
      files[path] = { content, mtime: (files[path]?.mtime ?? 0) + 1 }
      const mtime = files[path].mtime
      setTimeout(() => watchers.forEach((l) => l({ type: 'change', path, mtime })), 30)
      return { path, mtime, size: content.length }
    })
    await vi.waitFor(() => expect(captured.crepes.length).toBeGreaterThan(0), { timeout: SLOW_RUNNER_MS })
    const crepe = captured.crepes.at(-1)!
    await vi.waitFor(() => expect(el.querySelector('.ProseMirror')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
    view.hasFocus = () => true
    // `/card` on the last line: the "Card" row inserts an empty card, and the door's ID lands at once.
    const last = view.state.doc.content.size - 1
    await act(async () => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, last - 1, last)).insertText('/card'))
      await new Promise((r) => setTimeout(r, 20))
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)))
    })
    await vi.waitFor(() => expect([...document.querySelectorAll('.milkdown-slash-menu .menu-group li')].map((li) => li.textContent?.trim())).toContain('Card'), { timeout: SLOW_RUNNER_MS })
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
    // The user writes the card (its text, as Edit card's code editor puts it in the block).
    let at = -1
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === 'code_block' && node.attrs.language === 'card') at = pos
      return at === -1
    })
    expect(at).toBeGreaterThan(-1)
    // The card starts empty: its title is no line of its text but a part of its card line, edited in the title band
    // (YAZ-5308 decision D; YAZ-5030's "Title" first line is gone). /card opens Edit card at the Title field; Done
    // (nothing typed) gives the block back to the page, where the card's text is written.
    expect(view.state.doc.nodeAt(at)?.textContent).toBe('')
    const card = cardBlockViewOfDom(view.dom.querySelector('.card'))!
    await act(async () => {
      await card.cardEditor?.ready
      card.done()
    })
    expect(card.editing).toBe(false)
    await act(async () => void view.dispatch(view.state.tr.insertText('Capital of {{France}}\n---\nParis', at + 1)))
    // The autosave writes the card with the ID and created timestamp the door gave at insert, before any sweep.
    const createdCardLine = '<!-- card: WIKI-9, created \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z -->'
    await vi.waitFor(() => expect(files[PAGE].content).toMatch(new RegExp(`^# Cards\\n\\nIntro\\n\\n\`\`\`card\\nCapital of \\{\\{France\\}\\}\\n---\\nParis\\n\`\`\`\\n${createdCardLine}\\n$`)), { timeout: SLOW_RUNNER_MS })
    // The index reads the save: the Inbox row counts the new card.
    await vi.waitFor(() => expect(captured.sidebar?.dueCount).toBe(1), { timeout: SLOW_RUNNER_MS })
    // Unsaved typing in the open page, elsewhere than the card ("Intro" → "Intro, typed").
    let intro = -1
    view.state.doc.descendants((node, pos) => {
      if (intro === -1 && node.textContent === 'Intro') intro = pos + 1 + 'Intro'.length
      return intro === -1
    })
    await act(async () => void view.dispatch(view.state.tr.insertText(', typed', intro)))
    act(() => captured.sidebar?.onOpenInbox())
    const inbox = () => el.querySelector<HTMLElement>('.card-inbox')
    await vi.waitFor(() => expect(inbox()?.querySelector('.card__side')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    const press = (key: string, init: KeyboardEventInit = {}) => act(async () => void inbox()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))
    for (let i = 0; i < 3; i++) await press(' ')
    await vi.waitFor(() => expect(el.querySelectorAll('.card-inbox__answer')).toHaveLength(2))
    await press('0')
    // The review part may end with the answer's seconds (YAZ-5033: ` <n>s`, written when known).
    const reviewed = /^<!-- card: WIKI-9, created \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z good(?: \d+s)? -->$/m
    await vi.waitFor(() => expect(files[PAGE].content).toMatch(reviewed), { timeout: SLOW_RUNNER_MS })
    // The open page took the review, and its next save writes the typing with it: both are in the file.
    await vi.waitFor(() => expect(files[PAGE].content).toContain('Intro, typed'), { timeout: SLOW_RUNNER_MS })
    expect(files[PAGE].content).toMatch(reviewed)
    expect(getMarkdownForSave(crepe)).toMatch(reviewed)
    // The answer is the app's own write: no outside-change bar in the open page, nothing glows.
    expect(el.querySelector('.outside-changes-bar')).toBeNull()
    expect(el.querySelector('.outside-change, [data-outside-change]')).toBeNull()
    // ⌘Z in the Inbox takes the review off the line; the typing stays.
    await press('z', { metaKey: true })
    await vi.waitFor(() => expect(files[PAGE].content).toMatch(new RegExp(`^# Cards\\n\\nIntro, typed\\n\\n\`\`\`card\\nCapital of \\{\\{France\\}\\}\\n---\\nParis\\n\`\`\`\\n${createdCardLine}\\n$`)), { timeout: SLOW_RUNNER_MS })
    await vi.waitFor(() => expect(getMarkdownForSave(crepe)).toMatch(new RegExp(createdCardLine)))
    expect(el.querySelector('.outside-changes-bar')).toBeNull()
  }, 30_000)

  /**
   * YAZ-5026: Edit card with the page's editor, through the real page editor and App's save: bold and a hidden word typed
   * in the card's editor, Done, the exact Markdown in the file; ⌘Z in the page gives the old file back.
   */
  it('YAZ-5026: Edit card → bold and a hidden word in the page`s editor → Done → the exact Markdown in the file → ⌘Z gives the old file back', async () => {
    captured.realEditor = true
    // The card's title (its first line) is in Edit card's Title field (YAZ-5164 part 3): the editor holds the rest.
    const before = '# Cards\n\n```card\nCities\n\nCapital of France\n---\nParis\n```\n<!-- card: WIKI-9 -->\n'
    const files: Record<string, { content: string; mtime: number }> = { [PAGE]: { content: before, mtime: 1 } }
    const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: PAGE, tabs: [PAGE] }, files, (b) => {
      b.bridge.index.mockImplementation(async () => ({ root: '/v', records: Object.entries(files).map(([p, f]) => scan(p, f.content)), folders: [], generatedAt: 1, ids: true }))
    })
    bridge.writeFile.mockImplementation(async ({ path, content }: { path: string; content: string }) => {
      files[path] = { content, mtime: (files[path]?.mtime ?? 0) + 1 }
      return { path, mtime: files[path].mtime, size: content.length }
    })
    await vi.waitFor(() => expect(captured.crepes.length).toBeGreaterThan(0), { timeout: SLOW_RUNNER_MS })
    const crepe = captured.crepes.at(-1)!
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
    await vi.waitFor(() => expect(view.dom.querySelector('.card')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    view.hasFocus = () => true
    // Edit card: the page's own editor in the card, no raw text box.
    const card = cardBlockViewOfDom(view.dom.querySelector('.card'))!
    await act(async () => {
      card.dom.querySelector('.card__edit')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      await card.cardEditor!.ready
    })
    expect(card.dom.querySelector('.cm-editor')).toBeNull()
    const inner = card.cardEditor!.view()!
    const word = (text: string) => {
      let at = -1
      inner.state.doc.descendants((node, pos) => {
        if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text)
        return at < 0
      })
      return TextSelection.create(inner.state.doc, at, at + text.length)
    }
    const keyIn = (init: KeyboardEventInit) => act(async () => void inner.dom.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })))
    // Bold (⌘B) on "Capital", a hidden word (⌘L) on "France", then Done (⌘↵).
    act(() => inner.dispatch(inner.state.tr.setSelection(word('Capital'))))
    await keyIn({ key: 'b', metaKey: true })
    act(() => inner.dispatch(inner.state.tr.setSelection(word('France'))))
    await keyIn({ key: 'l', metaKey: true })
    await keyIn({ key: 'Enter', metaKey: true })
    expect(card.editing).toBe(false)
    const after = '# Cards\n\n```card\nCities\n\n**Capital** of {{France}}\n---\nParis\n```\n<!-- card: WIKI-9 -->\n'
    await vi.waitFor(() => expect(files[PAGE].content).toBe(after), { timeout: SLOW_RUNNER_MS })
    // One ⌘Z in the page takes the whole edit back.
    await act(async () => void view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })))
    await vi.waitFor(() => expect(files[PAGE].content).toBe(before), { timeout: SLOW_RUNNER_MS })
  }, 30_000)

  it('a READ-ONLY vault: the page is locked, yet Remembered writes the review line to the file, and the open page shows no bar', async () => {
    captured.realEditor = true
    const line = '<!-- card: WIKI-9 -->'
    const files: Record<string, { content: string; mtime: number }> = { [PAGE]: { content: `# Cards\n\n\`\`\`card\nCapital of {{France}}\n\`\`\`\n${line}\n`, mtime: 1 } }
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: PAGE, tabs: [PAGE] }, files, (b) => {
      b.bridge.index.mockImplementation(async () => ({ root: '/v', records: Object.entries(files).map(([p, f]) => scan(p, f.content)), folders: [], generatedAt: 1, ids: true }))
      b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
    })
    await vi.waitFor(() => expect(el.querySelector('.ProseMirror')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    // The page is locked (read only for the whole vault).
    await vi.waitFor(() => expect(captured.crepes.at(-1)!.editor.action((ctx) => ctx.get(editorViewCtx)).editable).toBe(false), { timeout: SLOW_RUNNER_MS })
    act(() => captured.sidebar?.onOpenInbox())
    const inbox = () => el.querySelector<HTMLElement>('.card-inbox')
    await vi.waitFor(() => expect(inbox()?.querySelector('.card__side')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    // E Edit card in every vault (YAZ-5145: in a read-only one, Explore's own 'Allow edits?' asks first).
    expect([...el.querySelectorAll('.card-inbox__hints > span')].map((h) => h.textContent)).toContain('Edit card (E)')
    const press = (key: string) => act(async () => void inbox()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
    await press(' ')
    await vi.waitFor(() => expect(el.querySelectorAll('.card-inbox__answer')).toHaveLength(2))
    await press('0')
    // The review part may end with the answer's seconds (YAZ-5033: ` <n>s`, written when known).
    await vi.waitFor(() => expect(files[PAGE].content).toMatch(/^<!-- card: WIKI-9, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z good(?: \d+s)? -->$/m), { timeout: SLOW_RUNNER_MS })
    await vi.waitFor(() => expect(getMarkdownForSave(captured.crepes.at(-1)!)).toMatch(/<!-- card: WIKI-9, \S+ good(?: \d+s)? -->/))
    expect(el.querySelector('.outside-changes-bar')).toBeNull()
    // A review is no file change (YAZ-4948 with YAZ-4985): the read-only ask never comes for the card line.
    expect(el.querySelector('#confirm-read-only-vault-text')).toBeNull()
  }, 30_000)

  /**
   * YAZ-5038 (Yaseen: "i double clicked a word for the tool bar to show up but then i went to the inbox and then the tool
   * bar was still on the screen"): the Inbox tab is a tab like any other. The page tab under it is NOT on show, so its
   * layer hides as a page tab's does behind another tab — and with it everything the page draws: the selection toolbar,
   * its menus and pickers, the find bar, the outline. What the user looks at is the Inbox: the window title says so, and
   * no sidebar row stands as the open page. Back on the page tab, the page shows again as it was, its toolbar too.
   */
  it('YAZ-5038: a word selected on a page shows the toolbar; the Inbox tab to the front hides the page layer with the toolbar in it, as a page tab does; the page tab brings both back', async () => {
    captured.realEditor = true
    const files: Record<string, { content: string; mtime: number }> = { [PAGE]: { content: '# Cards\n\nIntro words\n\n```card\nCapital of {{France}}\n```\n<!-- card: WIKI-9 -->\n', mtime: 1 } }
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: PAGE, tabs: [PAGE] }, files, (b) => {
      b.bridge.index.mockImplementation(async () => ({ root: '/v', records: Object.entries(files).map(([p, f]) => scan(p, f.content)), folders: [], generatedAt: 1, ids: true }))
    })
    await vi.waitFor(() => expect(el.querySelector('.ProseMirror')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    const view = captured.crepes.at(-1)!.editor.action((ctx) => ctx.get(editorViewCtx))
    view.hasFocus = () => true
    // The double click: "words" selected, and the selection toolbar shows, in the page's layer.
    let from = -1
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.text?.includes('words')) from = pos + node.text.indexOf('words')
      return from === -1
    })
    await act(async () => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 'words'.length)))
      await new Promise((r) => setTimeout(r, 60))
    })
    const toolbar = () => el.querySelector<HTMLElement>('.milkdown-toolbar[data-show="true"]')
    await vi.waitFor(() => expect(toolbar()).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    const layerHidden = (node: Element | null) => node?.closest('.tabstack__layer')?.classList.contains('tabstack__layer--hidden')
    expect(layerHidden(toolbar())).toBe(false)
    const titleBefore = document.title
    expect(captured.sidebar?.activeFile).toBe(PAGE)
    // The sidebar's Inbox row: the Inbox tab to the front.
    act(() => captured.sidebar?.onOpenInbox())
    await vi.waitFor(() => expect(el.querySelector('.card-inbox')?.hasAttribute('hidden')).toBe(false), { timeout: SLOW_RUNNER_MS })
    // The page tab is behind: its layer hides, the toolbar with it (the same class every page tab behind another wears).
    expect(layerHidden(el.querySelector('.ProseMirror'))).toBe(true)
    expect(layerHidden(el.querySelector('.milkdown-toolbar'))).toBe(true)
    // What shows is the Inbox: no sidebar row is the open page, and the title names the Inbox tab.
    expect(captured.sidebar?.activeFile).toBeNull()
    expect(document.title).toMatch(/ — Inbox$/)
    // The page tab: the page shows again as it was, its selection and toolbar too, and the title is the page's again.
    act(() => el.querySelector<HTMLButtonElement>(`.tabbar [role="tab"]:not(.tabbar__tab--inbox)`)!.click())
    expect(layerHidden(el.querySelector('.ProseMirror'))).toBe(false)
    expect(el.querySelector('.card-inbox')?.hasAttribute('hidden')).toBe(true)
    expect(captured.sidebar?.activeFile).toBe(PAGE)
    expect(document.title).toBe(titleBefore)
  }, 30_000)
})

/**
 * No box asks about IDs when a vault opens (YAZ-2677 🔒 D1): a vault with no answer, or one that said
 * no, is a viewer, and the app writes nothing into it. Settings is the one place that turns IDs on.
 */
describe('App opens a vault with no question about IDs (YAZ-2677 D1)', () => {
  const VAULT: IdentityFixture = { id: 'w1', root: '/v', file: null, tabs: [] }
  const ASK = { pages: 3, folders: 1, foreign: 0 }
  /** The index's answer for every root. */
  const feed = (ids: boolean, ask?: IndexResponse['ask']) => (b: ReturnType<typeof installBridge>) => void b.bridge.index.mockImplementation(async (root) => ({ root, records: [], folders: [], generatedAt: 1, ids, ask }))
  /** The vault's `ids.json` changed, as main says it: the index is fetched again. */
  const refetch = (bridge: ReturnType<typeof installBridge>['bridge']) =>
    act(async () => (bridge.vaultConfig.onChange.mock.calls as unknown as [(c: { root: string; name: string }) => void][]).forEach(([listener]) => listener({ root: '/v', name: IDS_FILE })))

  it('a vault that has no answer opens with no box, and nothing is written (S1)', async () => {
    const { bridge, el } = await mount(defaultAppState(), VAULT, {}, feed(false, ASK))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
    expect(bridge.writeFile).not.toHaveBeenCalled()
  })

  it('an empty folder with no answer opens with no box (S1)', async () => {
    const { bridge, el } = await mount(defaultAppState(), VAULT, {}, feed(false, { pages: 0, folders: 0, foreign: 0 }))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
  })

  it('a vault that said no, or yes, opens with no box, and nothing is written (S2)', async () => {
    const no = await mount(defaultAppState(), VAULT, {}, feed(false))
    expect(no.el.querySelector('.confirm')).toBeNull()
    expect(no.bridge.vaultConfig.write).not.toHaveBeenCalled()
    act(() => root?.unmount())
    const yes = await mount(defaultAppState(), VAULT, {}, feed(true))
    expect(yes.el.querySelector('.confirm')).toBeNull()
    expect(yes.bridge.vaultConfig.write).not.toHaveBeenCalled()
  })

  it('a later snapshot that still carries `ask`, and the vault opened again, show no box (S1)', async () => {
    const { bridge, el, emitOpenRoot } = await mount(defaultAppState(), VAULT, {}, feed(false, ASK))
    const fetched = bridge.index.mock.calls.length
    await refetch(bridge)
    expect(bridge.index.mock.calls.length).toBeGreaterThan(fetched)
    expect(el.querySelector('.confirm')).toBeNull()
    act(() => captured.sidebar?.onRootMissing('/v'))
    await act(async () => emitOpenRoot('/v'))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
  })
})

/**
 * The Settings switch (YAZ-2523 🔒 V4, V13) reads the vault's answer off the snapshot. On opens the
 * box with the typed ID letters first (YAZ-2677 🔒 D2). The SAVE is main's (`ids:set`): it keeps the
 * keys of `ids.json` that it does not change (R10) and gives the numbers now (R32) — proved in
 * `desktop/src/main/vaultIndex/twoMacs.test.ts`. The front end never writes `ids.json` itself.
 */
describe('App "Give this vault\u2019s pages IDs" in Settings (YAZ-2523 V4, YAZ-2677 D2)', () => {
  const VAULT: IdentityFixture = { id: 'w1', root: '/v', file: null, tabs: [] }
  const ASK = { pages: 1, folders: 2, foreign: 0 }
  const page = (id?: string): IndexRecord => ({ path: '/v/a.md', name: 'a.md', basename: 'a', title: 'a', folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [], ...(id === undefined ? {} : { id }) })
  /** The index's snapshot, and what the vault's `ids.json` holds (null: no file). A vault whose answer is not yes carries `ask`, as main sends it: with the letters the file holds. */
  const feed = (ids: boolean, records: IndexRecord[], file: { letters?: string; [key: string]: unknown } | null = null) => (b: ReturnType<typeof installBridge>) => {
    b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids, ...(!ids && { ask: { ...ASK, ...(file?.letters !== undefined && { letters: file.letters }) } }) })
    b.bridge.vaultConfig.read.mockImplementation(async (_root, name) => (name === IDS_FILE ? file : null))
  }
  const idsButtons = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[data-setting="ids"] .settings__options button')]
  const pressed = (el: HTMLElement) => idsButtons(el).map((b) => b.getAttribute('aria-pressed'))
  const sheetText = (el: HTMLElement) => el.querySelector('.confirm__text')?.textContent
  const sheetBtn = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('.confirm__btn')].find((b) => b.textContent === label)
  /** Type the ID letters into the box's field. */
  const typeLetters = (el: HTMLElement, value: string) =>
    act(() => {
      const field = el.querySelector('.confirm__input') as HTMLInputElement
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(field, value)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const idsReads = (bridge: ReturnType<typeof installBridge>['bridge']) => bridge.vaultConfig.read.mock.calls.filter(([, name]) => name === IDS_FILE)

  it('with no vault open there is no row', async () => {
    const { el, emitSettings } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    act(() => emitSettings())
    settingsPage(el, 'Files')
    expect(el.querySelector('.settings-dialog')).not.toBeNull()
    expect(el.querySelector('[data-setting="ids"]')).toBeNull()
  })

  it('a vault with no answer, or one that said no, reads Off; a click on Off writes nothing and reads nothing', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(false, [page()]))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    expect(pressed(el)).toEqual(['false', 'true'])
    await act(async () => idsButtons(el)[1].click())
    expect(el.querySelector('.confirm')).toBeNull()
    expect(idsReads(bridge)).toEqual([])
    expect(bridge.ids.set).not.toHaveBeenCalled()
  })

  it('On opens the box with the counts of the snapshot and writes nothing; valid letters and "Give IDs" save yes and the letters in capitals (S5, S7, S12)', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(false, [page()], { enabled: false }))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    expect(idsReads(bridge)).toEqual([])
    await act(async () => idsButtons(el)[0].click())
    expect(sheetText(el)).toContain('Give the pages in this vault IDs?')
    expect(sheetText(el)).toContain('the app will write an ID into 1 page, add a hidden settings file to 2 folders, and name the file of each page you make or retitle.')
    expect(bridge.ids.set).not.toHaveBeenCalled()
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(bridge.ids.set).not.toHaveBeenCalled()
    typeLetters(el, 'yaz')
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/v', true, 'YAZ')
    // The front end hands the answer to main, and writes no file itself: one save cannot lose another.
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
    expect(el.querySelector('.confirm')).toBeNull()
  })

  it('Cancel in the box writes nothing, and the switch stays Off (S8)', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(false, [page()]))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    await act(async () => idsButtons(el)[0].click())
    typeLetters(el, 'yaz')
    await act(async () => sheetBtn(el, 'Cancel')?.click())
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.ids.set).not.toHaveBeenCalled()
    expect(pressed(el)).toEqual(['false', 'true'])
  })

  it('a vault that has letters asks for them, and only those letters start the save (S9)', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(false, [page()], { enabled: false, letters: 'YAZ', was: ['OLD'], other: 1 }))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    await act(async () => idsButtons(el)[0].click())
    expect(el.querySelector('.confirm__letters')?.textContent).toBe("Type this vault's ID letters, YAZ, to confirm.")
    typeLetters(el, 'doc')
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(bridge.ids.set).not.toHaveBeenCalled()
    typeLetters(el, 'yaz')
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/v', true, 'YAZ')
  })

  it('a vault whose pages hold IDs reads On; Off asks before it saves no, with no letters handed over (S11)', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(true, [page('k3m9x2pq7abc')], { enabled: true, letters: 'YAZ', was: ['OLD'] }))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    expect(pressed(el)).toEqual(['true', 'false'])
    act(() => idsButtons(el)[1].click())
    expect(bridge.ids.set).not.toHaveBeenCalled()
    await act(async () => sheetBtn(el, 'Turn off')?.click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/v', false, undefined)
  })

  it('an ID vault with no page holding one yet, Cards off: Off saves no at once', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, (b) => {
      feed(true, [], { enabled: true })(b)
      b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === VAULT_SETTINGS_FILE ? { version: 1, review: { enabled: false } } : null))
    })
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    await act(async () => idsButtons(el)[1].click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/v', false, undefined)
  })

  it('YAZ-5154: Off with Cards on asks "Cards will turn off"; Turn off saves IDs off, then Cards off in review.json', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(true, [], { enabled: true }))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    await act(async () => idsButtons(el)[1].click())
    expect(bridge.ids.set).not.toHaveBeenCalled()
    expect(el.querySelector('.confirm__text')?.textContent).toBe('Cards will turn off. Your cards and reviews stay in the files.')
    await act(async () => sheetBtn(el, 'Turn off')?.click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/v', false, undefined)
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith('/v', VAULT_SETTINGS_FILE, expect.objectContaining({ version: 1, review: expect.objectContaining({ enabled: false }) }), ['version', 'review'])
  })

  it('`ids.json` that is not valid JSON: On and Off save nothing, the front end never reads the file, and a notice says why', async () => {
    // Main refuses the save of a file that is not valid JSON, and writes nothing over it.
    const broken = (b: ReturnType<typeof installBridge>) => {
      b.bridge.ids.set.mockRejectedValue(new Error('ids.json is not valid JSON'))
    }
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, (b) => {
      feed(false, [page()])(b)
      broken(b)
    })
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    await act(async () => idsButtons(el)[0].click())
    typeLetters(el, 'yaz')
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/v', true, 'YAZ')
    expect(el.querySelector('.link-notice')?.textContent).toBe("Couldn't save this vault's answer: ids.json is not valid JSON")
    expect(idsReads(bridge)).toEqual([])
    act(() => root?.unmount())
    const on = await mount(defaultAppState(), VAULT, {}, (b) => {
      feed(true, [])(b)
      broken(b)
    })
    act(() => on.emitSettings())
    settingsPage(on.el, 'Links & IDs')
    await act(async () => idsButtons(on.el)[1].click())
    // Cards are on (no review.json): Off asks first (YAZ-5154); IDs refuse, so Cards stay as they were.
    await act(async () => sheetBtn(on.el, 'Turn off')?.click())
    expect(on.el.querySelector('.link-notice')?.textContent).toBe("Couldn't save this vault's answer: ids.json is not valid JSON")
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
    expect(on.bridge.vaultConfig.write).not.toHaveBeenCalled()
  })

  it('a save that fails says so in the notice', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(false, [page()]))
    bridge.ids.set.mockRejectedValueOnce(new Error('disk full'))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    await act(async () => idsButtons(el)[0].click())
    typeLetters(el, 'YAZ')
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(el.querySelector('.link-notice')?.textContent).toBe("Couldn't save this vault's answer: disk full")
  })
})

/** "Check for duplicates" (YAZ-2677 🔒 D7, S55 to S57): the row asks main for the vault of the active tab, and shows its one line. */
describe('App "Duplicate IDs" in Settings (YAZ-2677 D7)', () => {
  const VAULT: IdentityFixture = { id: 'w1', root: '/v', file: null, tabs: [] }
  const feed = (ids: boolean) => (b: ReturnType<typeof installBridge>) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [], folders: [], generatedAt: 1, ids, ...(ids ? { letters: ['YAZ'] } : { ask: { pages: 0, folders: 0, foreign: 0 } }) })
  const row = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-setting="duplicates"]')

  it('the row is there only while the vault uses IDs; a click asks main, and the line shows what it answers', async () => {
    const off = await mount(defaultAppState(), VAULT, {}, feed(false))
    act(() => off.emitSettings())
    settingsPage(off.el, 'Links & IDs')
    expect(row(off.el)).toBeNull()
    act(() => root?.unmount())
    const { bridge, el, emitSettings } = await mount(defaultAppState(), VAULT, {}, feed(true))
    act(() => emitSettings())
    settingsPage(el, 'Links & IDs')
    expect(bridge.ids.check).not.toHaveBeenCalled()
    bridge.ids.check.mockResolvedValueOnce('YAZ-101 is on two pages. The Mac that made "Bar" fixes it when its app runs.')
    await act(async () => row(el)?.querySelector('button')?.click())
    await act(async () => undefined)
    expect(bridge.ids.check).toHaveBeenCalledExactlyOnceWith('/v')
    expect(row(el)?.querySelector('[role="status"]')?.textContent).toBe('YAZ-101 is on two pages. The Mac that made "Bar" fixes it when its app runs.')
  })
})

/**
 * A window with one vault asks main for one vault's worth of each read and each subscription
 * (YAZ-2602 S79): a slot with no vault makes no bridge call. StrictMode runs each mount effect twice.
 */
describe('App with one vault makes the bridge calls it made before (YAZ-2602 S79)', () => {
  it('at boot: one vault\'s worth of each read and each subscription, and a tab switch adds none', async () => {
    const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const asked = () => ({
      index: bridge.index.mock.calls,
      tree: bridge.tree.mock.calls,
      watch: bridge.watch.mock.calls.map(([vault]) => vault),
      properties: bridge.properties.get.mock.calls,
      sync: bridge.github.status.mock.calls,
      config: bridge.vaultConfig.read.mock.calls,
      coldDiff: bridge.coldDiff.mock.calls,
      subscriptions: [bridge.properties.onChange, bridge.github.onStatus, bridge.vaultConfig.onChange].map((spy) => spy.mock.calls.length),
    })
    const boot = {
      index: [['/v']],
      tree: [['/v']],
      watch: ['/v', '/v'],
      properties: [['/v'], ['/v']],
      sync: [['/v'], ['/v']],
      // Unified vault settings (YAZ-6546): read-only.json + settings.json (2 reads × 2 StrictMode mount effects = 4).
      config: [['/v', 'read-only.json'], ['/v', VAULT_SETTINGS_FILE], ['/v', 'read-only.json'], ['/v', VAULT_SETTINGS_FILE]],
      coldDiff: [['/v']],
      // vaultConfig: read-only.json + settings.json (2 × 2) plus WikilinkIndexBridge's `useIndex` (2) = 6.
      subscriptions: [2, 2, 6],
    }
    expect(asked()).toEqual(boot)
    act(() => captured.sidebar?.onOpenFile('/v/b.md'))
    await act(async () => {})
    expect(asked()).toEqual(boot)
  })
})

/**
 * One scope per vault (YAZ-2602 D1): a window that shows two vaults keeps the watcher, the index,
 * the properties, the sync, the review and the IDs answer of EACH, all loaded, and a page reads
 * the ones of the vault that holds it. The identity fixture gives the window its vaults, and the
 * sidebar is a stub that reports the first.
 */
describe('App with two vaults keeps one scope per vault (YAZ-2602 D1)', () => {
  type Bridge = ReturnType<typeof installBridge>
  const page = (path: string, over: Partial<IndexRecord> = {}): IndexRecord => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    return { path, name, basename: name.replace(/\.md$/i, ''), title: name.replace(/\.md$/i, ''), folder: '', ext: 'md', size: 7, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [], ...over }
  }
  /** A page with one new card: due at once (YAZ-4967). */
  const due = (path: string, folder = ''): IndexRecord => page(path, { folder, cards: [{ id: `C-${path}`, off: false, next: false, reviews: [] }] })
  /** Vault `/v` first, `/w` second, one tab in each; the `/v` tab is the active one. */
  const TWO: IdentityFixture = { id: 'w1', root: '/v', roots: ['/v', '/w'], file: '/v/a.md', tabs: ['/v/a.md', '/w/b.md'] }
  /** Each vault's own index answer. */
  const feed = (byRoot: Record<string, Partial<IndexResponse>>) => (b: Bridge) =>
    void b.bridge.index.mockImplementation(async (vault) => ({ root: vault, records: [], folders: [], generatedAt: 1, ids: true, ...byRoot[vault] }))
  /** Each vault's own `review` section in `settings.json`: card review on, or off (YAZ-4967, YAZ-6546; no file would be on). */
  const cardReview = (on: Record<string, boolean>) => (b: Bridge) => void b.bridge.vaultConfig.read.mockImplementation(async (vault, name) => (name === VAULT_SETTINGS_FILE ? { version: 1, review: { enabled: vault !== undefined && on[vault] === true } } : null))
  const PAGES = feed({ '/v': { records: [page('/v/a.md', { title: 'Ay' })] }, '/w': { records: [page('/w/b.md', { title: 'Bee' })] } })
  const callsFor = (spy: { mock: { calls: unknown[][] } }, vault: string) => spy.mock.calls.filter(([first]) => first === vault).length
  const editor = (path: string) => captured.editors.filter((e) => e.path === path).at(-1)
  const renders = (path: string) => captured.editors.filter((e) => e.path === path).length
  const records = (source: unknown) => (source as { records: IndexRecord[] }).records.map((r) => r.path)
  /** Go to a tab. A visited tab keeps its editor, so after `show('/w/b.md')` both editors are mounted. */
  const show = (path: string) => act(() => captured.sidebar?.onOpenFile(path))
  const stripLabels = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeLabel = (el: HTMLElement) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent
  const sheetText = (el: HTMLElement) => el.querySelector('.confirm__text')?.textContent
  const sheetBtn = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('.confirm__btn')].find((b) => b.textContent === label)
  const button = (el: HTMLElement, name: string) => [...el.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)
  const shownEditor = (el: HTMLElement) => el.querySelector('.tabstack__layer:not(.tabstack__layer--hidden) [data-editor]')
  /** Main says a vault's file changed, to every listener of the push. */
  const push = <T,>(spy: { mock: { calls: unknown[][] } }, payload: T) => (spy.mock.calls as [(p: T) => void][]).forEach(([listener]) => listener(payload))

  it('YAZ-5488: the window draws the icon colours of the ACTIVE tab\'s vault (its icons.json); a vault with none draws the app\'s', async () => {
    const { el, emitStateChanged } = await mount(defaultAppState(), TWO, {}, (b) => {
      PAGES(b)
      b.bridge.icons.get.mockImplementation(async (vault: string) => (vault === '/w' ? { paths: {}, colors: { folder: '#aa0000' } } : { paths: {} }))
    })
    await act(async () => {})
    const app = el.querySelector<HTMLElement>('.app')!
    act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, sidebarIconColors: { folder: '#00bb00' } } }))
    expect(app.style.getPropertyValue('--kind-folder')).toBe('#00bb00')
    show('/w/b.md')
    await act(async () => {})
    expect(app.style.getPropertyValue('--kind-folder')).toBe('#aa0000')
    expect(app.getAttribute('data-icon-colors')).toBe('folder')
    show('/v/a.md')
    await act(async () => {})
    expect(app.style.getPropertyValue('--kind-folder')).toBe('#00bb00')
  })

  /**
   * YAZ-5487: TWO vaults with different table looks draw differently, side by side: each page layer (and every surface
   * that wears `textVarsFor`: the hover preview, Quick Look, the right panel, Explore's page layers) carries its vault's
   * whole table look and its name (`--table-look`, which the editor's script reads); `.app` keeps the app's look (the
   * fallback), and no table attribute is on it any more. A vault with no table-look.json reads `.app`'s.
   */
  /**
   * YAZ-5489 (replaces YAZ-4585 D34): TWO vaults with different folder page defaults: each page's editor (and its folder
   * page) gets its vault's folder-pages.json over the app's Settings › Folder pages, the personal parts the app's; a
   * vault with no file the app's whole; the sidebar's folder page file rows follow each vault's switch.
   */
  describe('YAZ-5489: two vaults\' folder page defaults, side by side', () => {
    const FILES: Record<string, unknown> = { '/v': { version: 1, rowHeight: 'tall', showFolderPageFiles: true } }
    const withFiles = (b: Bridge) => {
      PAGES(b)
      b.bridge.vaultConfig.read.mockImplementation(async (vault, name) => (name === VAULT_SETTINGS_FILE && vault !== undefined && FILES[vault] !== undefined ? { version: 1, folderPages: FILES[vault] } : null))
    }
    const pagesOf = (path: string) => captured.editors.filter((e) => e.path === path).at(-1)?.folderPages

    it('each editor its vault\'s; the personal parts and a vault with no file, the app\'s; the sidebar per vault; Settings writes the picked vault', async () => {
      const app = { ...DEFAULT_SETTINGS, folderPages: { ...DEFAULT_SETTINGS.folderPages, rowHeight: 'medium' as const, weekStartsOn: 'monday' as const } }
      const { el, bridge, emitStateChanged, emitSettings } = await mount(defaultAppState(), { ...TWO, file: '/w/b.md' }, {}, withFiles)
      act(() => emitStateChanged({ ...defaultAppState(), settings: app }))
      show('/v/a.md')
      await act(async () => {})
      expect(pagesOf('/v/a.md')).toMatchObject({ rowHeight: 'tall', weekStartsOn: 'monday', showFolderPageFiles: true })
      expect(pagesOf('/w/b.md')).toMatchObject({ rowHeight: 'medium', weekStartsOn: 'monday', showFolderPageFiles: false })
      const pageFilesIn = (captured.sidebar as unknown as { pageFilesIn: (root: string) => boolean }).pageFilesIn
      expect([pageFilesIn('/v'), pageFilesIn('/w')]).toEqual([true, false])
      act(() => emitSettings())
      act(() => [...el.querySelectorAll<HTMLButtonElement>('.settings-nav__item')].find((b) => b.textContent === 'Folder pages')?.click())
      const select = el.querySelector<HTMLSelectElement>('[data-setting="folderPagesVault"] select[aria-label="Vault"]') as HTMLSelectElement
      expect([...select.options].map((o) => o.textContent)).toEqual(['v', 'w'])
      const height = () => [...el.querySelectorAll<HTMLButtonElement>('[data-setting="folderPages.rowHeight"] button')]
      expect(height().find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent).toBe('Tall')
      act(() => height().find((b) => b.textContent === 'Short')!.click())
      expect(bridge.vaultConfig.write.mock.calls).toEqual([['/v', VAULT_SETTINGS_FILE, { version: 1, folderPages: { version: 1, showFolderPageFiles: true } }, ['version', 'folderPages']]])
    })
  })

  describe('YAZ-5487: two vaults\' table looks, side by side', () => {
    const LOOKS: Record<string, unknown> = { '/v': { version: 1, look: { rowBand: 'calendar', dimPast: 'text', headerRow: { color: 'blue', align: 'center' } } }, '/w': { version: 1, look: { rowBand: 'off', nowMark: 'both', textInCells: 'clip', width: 900 } } }
    const withLooks = (looks: Record<string, unknown>) => (b: Bridge) => {
      PAGES(b)
      b.bridge.vaultConfig.read.mockImplementation(async (vault, name) => (name === VAULT_SETTINGS_FILE && vault !== undefined && looks[vault] != null ? { version: 1, tableLook: looks[vault] } : null))
    }
    const look = (el: HTMLElement | null | undefined) => ['--table-row-band', '--table-dim-past', '--table-now-mark', '--table-text', '--table-width-set', '--table-header-hue', '--table-header-aligned'].map((name) => el?.style.getPropertyValue(name))
    const layer = (el: HTMLElement, path: string) => el.querySelector(`.tabstack__layer [data-editor][data-path="${path}"]`)?.closest<HTMLElement>('.tabstack__layer')

    it('page layers: each vault\'s own look and name; `.app` the app\'s, with no table attribute; a vault with no file reads `.app`\'s', async () => {
      const looks = { ...LOOKS }
      const { el, bridge } = await mount(defaultAppState(), TWO, {}, withLooks(looks))
      show('/w/b.md')
      await act(async () => {})
      expect(look(layer(el, '/v/a.md'))).toEqual(['calendar', 'text', 'line', 'wrap', 'off', 'var(--table-fill-solid-blue)', 'on'])
      expect(look(layer(el, '/w/b.md'))).toEqual(['off', 'shade', 'both', 'clip', 'on', 'initial', 'off'])
      expect(layer(el, '/v/a.md')!.style.getPropertyValue('--table-look')).not.toBe(layer(el, '/w/b.md')!.style.getPropertyValue('--table-look'))
      const app = el.querySelector<HTMLElement>('.app')!
      expect(look(app)).toEqual(['all', 'shade', 'line', 'wrap', 'off', '', 'off'])
      expect(el.querySelector('.app[data-table-row-band], .app[data-table-now], .app[data-table-dim-past], .app[data-table-text], .app[data-table-width], .app[data-table-header-color], .app[data-table-sticky-subheaders]')).toBeNull()
      // The file of /w goes: its layers carry only its name, and read `.app`'s; /v keeps its style.
      const before = layer(el, '/v/a.md')!.style.cssText
      looks['/w'] = null
      await act(async () => push(bridge.vaultConfig.onChange, { root: '/w', name: VAULT_SETTINGS_FILE }))
      expect(look(layer(el, '/w/b.md'))).toEqual(['', '', '', '', '', '', ''])
      expect(layer(el, '/w/b.md')!.style.getPropertyValue('--table-look')).not.toBe('')
      expect(layer(el, '/v/a.md')!.style.cssText).toBe(before)
    })

    it('Settings › Tables: the Vault dropdown starts on the active tab\'s vault, and a change writes only that vault\'s table-look.json', async () => {
      const { bridge, el, emitSettings } = await mount(defaultAppState(), { ...TWO, file: '/w/b.md' }, {}, withLooks(LOOKS))
      act(() => emitSettings())
      act(() => [...el.querySelectorAll<HTMLButtonElement>('.settings-nav__item')].find((b) => b.textContent === 'Tables')?.click())
      const select = el.querySelector<HTMLSelectElement>('[data-setting="tableLookVault"] select[aria-label="Vault"]') as HTMLSelectElement
      expect([...select.options].map((o) => o.textContent)).toEqual(['w', 'v'])
      const band = () => [...el.querySelectorAll<HTMLButtonElement>('[data-setting="tableRowBand"] button')]
      expect(band().find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent).toBe('Off')
      act(() => band().find((b) => b.textContent === 'All tables')!.click())
      expect(bridge.vaultConfig.write.mock.calls).toEqual([['/w', VAULT_SETTINGS_FILE, { version: 1, tableLook: { version: 1, look: { nowMark: 'both', textInCells: 'clip', width: 900 } } }, ['version', 'tableLook']]])
      // YAZ-5602 round 2: Time in slot writes the vault's file too (`look.slotTime`), never the app's settings.
      act(() => [...el.querySelectorAll<HTMLButtonElement>('[data-setting="tableSlotTime"] button')].find((b) => b.textContent === 'Count down')!.click())
      expect(bridge.vaultConfig.write.mock.calls.at(-1)).toEqual(['/w', VAULT_SETTINGS_FILE, { version: 1, tableLook: { version: 1, look: { nowMark: 'both', textInCells: 'clip', width: 900, slotTime: 'down' } } }, ['version', 'tableLook']])
      expect(JSON.stringify(bridge.state.setSettings.mock.calls)).not.toContain('tableSlotTime')
    })
  })

  /**
   * YAZ-5484 (replaces YAZ-5005's one card look for the whole app): TWO vaults with different card looks draw
   * differently, side by side, on every surface that shows a card: the page layers (a card in a page, a card file's
   * tab), the hover preview and Quick Look (the layer style, `textVarsFor`), Explore's card layer (the card window),
   * and Preview a card. The Inbox and Settings' preview have their own tests (`CardInbox.test.tsx`,
   * `SettingsDialog.test.tsx`). `.app` keeps the app's look (the fallback); a vault with no card-look.json reads it.
   */
  describe('YAZ-5484: two vaults\' card looks, side by side', () => {
    const LOOKS: Record<string, unknown> = { '/v': { version: 1, hiddenWords: 'box', textSize: 20, spacing: 'clean' }, '/w': { version: 1, hiddenWords: 'underline', markNext: false, nextColour: '#aa3399', tables: 'center' } }
    const withLooks = (looks: Record<string, unknown>) => (b: Bridge) => {
      PAGES(b)
      b.bridge.vaultConfig.read.mockImplementation(async (vault, name) => (name === VAULT_SETTINGS_FILE && vault !== undefined && looks[vault] != null ? { version: 1, cardLook: looks[vault] } : null))
    }
    const look = (el: HTMLElement | null | undefined) => ['--shown-hidden-words', '--mark-next-hidden', '--card-clean', '--card-text-size', '--card-next-hidden', '--card-table-inline', '--inbox-card-pad'].map((name) => el?.style.getPropertyValue(name))
    const V_LOOK = ['box', 'on', 'on', '20px', 'initial', 'initial', '44px']
    const W_LOOK = ['underline', 'off', 'off', 'initial', 'initial', 'auto', 'initial']
    const layer = (el: HTMLElement, path: string) => el.querySelector(`.tabstack__layer [data-editor][data-path="${path}"]`)?.closest<HTMLElement>('.tabstack__layer')

    it('page layers: each vault\'s own look on its layers; `.app` the app\'s; no attribute anywhere', async () => {
      const { el } = await mount(defaultAppState(), TWO, {}, withLooks(LOOKS))
      show('/w/b.md')
      await act(async () => {})
      expect(look(layer(el, '/v/a.md'))).toEqual(V_LOOK)
      expect(look(layer(el, '/w/b.md'))).toEqual(W_LOOK)
      const app = el.querySelector<HTMLElement>('.app')!
      expect(look(app)).toEqual(['highlight', 'on', 'off', '', '', '', ''])
      expect(el.querySelector('[data-shown-hidden-words], [data-mark-next-hidden], [data-card-clean]')).toBeNull()
    })

    it('a vault with NO card-look.json: its layers set no card variable and read `.app`\'s, the app\'s look', async () => {
      const { el, emitStateChanged } = await mount(defaultAppState(), TWO, {}, withLooks({ '/v': LOOKS['/v'] }))
      show('/w/b.md')
      await act(async () => {})
      act(() => emitStateChanged({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, shownHiddenWords: 'underline' } }))
      expect(look(layer(el, '/w/b.md'))).toEqual(['', '', '', '', '', '', ''])
      expect(look(layer(el, '/v/a.md'))).toEqual(V_LOOK)
      expect(el.querySelector<HTMLElement>('.app')!.style.getPropertyValue('--shown-hidden-words')).toBe('underline')
    })

    it('a change of one vault\'s file restyles only its layers', async () => {
      const looks = { ...LOOKS }
      const { el, bridge } = await mount(defaultAppState(), TWO, {}, withLooks(looks))
      show('/w/b.md')
      await act(async () => {})
      const before = layer(el, '/v/a.md')!.style.cssText
      looks['/w'] = { version: 1, hiddenWords: 'box' }
      await act(async () => push(bridge.vaultConfig.onChange, { root: '/w', name: VAULT_SETTINGS_FILE }))
      expect(layer(el, '/w/b.md')!.style.getPropertyValue('--shown-hidden-words')).toBe('box')
      expect(layer(el, '/v/a.md')!.style.cssText).toBe(before)
    })

    it('the hover preview and Quick Look wear the layer style of the file\'s vault', async () => {
      const { el } = await mount(defaultAppState(), TWO, {}, withLooks(LOOKS))
      await act(async () => {})
      // The sidebar's hover preview (PagePreview) wears `textVarsFor` of its path.
      // The stub keeps every prop the Sidebar gets; the hover preview's door is `textVarsFor`.
      const textVarsFor = (captured.sidebar as unknown as { textVarsFor: (path: string) => Record<string, unknown> }).textVarsFor
      const worn = (path: string) => {
        const box = document.createElement('div')
        for (const [name, value] of Object.entries(textVarsFor(path))) if (name.startsWith('--')) box.style.setProperty(name, String(value))
        return look(box)
      }
      expect(worn('/v/x.md')).toEqual(V_LOOK)
      expect(worn('/w/y.md')).toEqual(W_LOOK)
      act(() => captured.sidebar?.onPreview('/w/y.md'))
      expect(look(el.querySelector<HTMLElement>('.quicklook'))).toEqual(W_LOOK)
      act(() => captured.sidebar?.onPreview('/v/x.md'))
      expect(look(el.querySelector<HTMLElement>('.quicklook'))).toEqual(V_LOOK)
    })

    it('the card window (Explore\'s card layer) and Preview a card: the card\'s vault\'s look', async () => {
      const { el } = await mount(defaultAppState(), TWO, {}, withLooks(LOOKS))
      await act(async () => {})
      act(() => void el.querySelector('.tabstack')?.dispatchEvent(new CustomEvent(CARD_OPEN, { bubbles: true, detail: { path: '/w/cards.md', cardId: 'W-1', index: 0 } })))
      await vi.waitFor(() => expect(document.querySelector('.explore__layer[data-kind="card"]')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
      expect(look(document.querySelector<HTMLElement>('.explore__layer[data-kind="card"]'))).toEqual(W_LOOK)
      act(() => void el.querySelector('.tabstack')?.dispatchEvent(new CustomEvent(CARD_OPEN, { bubbles: true, detail: { path: '/v/cards.md', cardId: 'V-1', index: 0 } })))
      await vi.waitFor(() => expect(document.querySelectorAll('.explore__layer[data-kind="card"]').length).toBe(2), { timeout: SLOW_RUNNER_MS })
      expect([...document.querySelectorAll<HTMLElement>('.explore__layer[data-kind="card"]')].map(look)).toEqual([W_LOOK, V_LOOK])
      act(() => void el.querySelector('.tabstack')?.dispatchEvent(new CustomEvent(CARD_PREVIEW, { bubbles: true, detail: { path: '/w/cards.md', id: 'W-1', text: 'Capital of {{Peru}}\n---\n{{Lima}}', title: '', notitle: false, reviews: [] } })))
      await vi.waitFor(() => expect(document.querySelector('.card-preview')).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
      expect(look(document.querySelector<HTMLElement>('.card-preview'))).toEqual(W_LOOK)
    })
  })

  it('YAZ-5485: each vault\'s page spacing on its own layers; a vault with no spacing reads the app\'s values from .app', async () => {
    const files: Record<string, unknown> = { '/v': { version: 2, spacing: { line: 2, blockGap: 8 } } }
    const { el } = await mount(defaultAppState(), TWO, {}, (b) => {
      PAGES(b)
      b.bridge.vaultConfig.read.mockImplementation(async (vault, name) => (name === VAULT_SETTINGS_FILE && vault !== undefined && files[vault] != null ? { version: 1, textFormatting: files[vault] } : null))
    })
    show('/w/b.md')
    await act(async () => {})
    const layer = (path: string) => el.querySelector(`.tabstack__layer [data-editor][data-path="${path}"]`)?.closest<HTMLElement>('.tabstack__layer') as HTMLElement
    expect(layer('/v/a.md').style.getPropertyValue('--edit-line-height')).toBe('2')
    expect(layer('/v/a.md').style.getPropertyValue('--edit-block-gap')).toBe('8px')
    expect(layer('/v/a.md').style.getPropertyValue('--page-bullet-indent')).toBe('2.15em')
    expect(layer('/w/b.md').style.getPropertyValue('--edit-line-height')).toBe('')
    expect(el.querySelector<HTMLElement>('.app')!.style.getPropertyValue('--edit-line-height')).toBe(String(DEFAULT_SETTINGS.lineSpacing))
  })

  it('each page layer carries its own vault\'s text formatting; a change in one vault restyles only its layers, and no editor renders again (YAZ-3067 D12)', async () => {
    const files: Record<string, unknown> = { '/v': { version: 1, text: { size: 18 }, h2: { size: 21 } }, '/w': { version: 1, h2: { size: 30, underline: true } } }
    const { bridge, el } = await mount(defaultAppState(), { ...TWO, rightPanel: { open: true, width: 440, items: ['/w/c.md'], expanded: '/w/c.md' } }, {}, (b) => {
      PAGES(b)
      b.bridge.vaultConfig.read.mockImplementation(async (vault, name) => (name === VAULT_SETTINGS_FILE && vault !== undefined && files[vault] != null ? { version: 1, textFormatting: files[vault] } : null))
    })
    show('/w/b.md')
    await act(async () => {})
    const layer = (path: string) => el.querySelector(`.tabstack__layer [data-editor][data-path="${path}"]`)?.closest<HTMLElement>('.tabstack__layer') as HTMLElement
    const right = () => el.querySelector<HTMLElement>('[data-testid="right-layer-/w/c.md"]') as HTMLElement
    // `--table-look` names the layer's vault (YAZ-5487: the editor's script reads its table look by it); left out here.
    const vars = (node: HTMLElement) => Object.fromEntries([...node.style].filter((name) => name.startsWith('--') && name !== '--table-look').map((name) => [name, node.style.getPropertyValue(name)]))
    expect(layer('/v/a.md').style.getPropertyValue('--table-look')).not.toBe(layer('/w/b.md').style.getPropertyValue('--table-look'))
    expect(vars(layer('/v/a.md'))).toEqual({ '--text-size': '18px', '--h2-size': '21px' })
    expect(vars(layer('/w/b.md'))).toEqual({ '--h2-size': '30px', '--h2-decoration': 'underline' })
    expect(vars(right())).toEqual(vars(layer('/w/b.md')))
    // Nothing on the app container any more: a variable there would reach every vault of the window.
    expect([...el.querySelector<HTMLElement>('.app')!.style].filter((name) => /^--(h\d|text)-/.test(name))).toEqual([])
    const before = { v: renders('/v/a.md'), w: renders('/w/b.md'), c: renders('/w/c.md') }
    const styleOfV = layer('/v/a.md').getAttribute('style')
    // Sync brings a new file into /w: its layers change, the /v layer keeps its style, and no editor renders again.
    files['/w'] = { version: 1, text: { size: 14 } }
    await act(async () => push(bridge.vaultConfig.onChange, { root: '/w', name: VAULT_SETTINGS_FILE }))
    expect(vars(layer('/w/b.md'))).toEqual({ '--text-size': '14px' })
    expect(vars(right())).toEqual({ '--text-size': '14px' })
    expect(layer('/v/a.md').getAttribute('style')).toBe(styleOfV)
    expect({ v: renders('/v/a.md'), w: renders('/w/b.md'), c: renders('/w/c.md') }).toEqual(before)
    // The file is removed: the app's look, no variable at all.
    files['/w'] = null
    await act(async () => push(bridge.vaultConfig.onChange, { root: '/w', name: VAULT_SETTINGS_FILE }))
    expect(vars(layer('/w/b.md'))).toEqual({})
  })

  it('Settings › Text formatting lists the window\'s vaults by name (the folder name with none), starts on the active tab\'s vault, and a change writes only that vault\'s file (YAZ-3068 D15)', async () => {
    const { bridge, el, emitSettings } = await mount(defaultAppState(), { ...TWO, file: '/w/b.md' }, {}, PAGES)
    act(() => emitSettings())
    // Settings opens on General (YAZ-3276 D7); Text formatting is on Appearance.
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.settings-nav__item')].find((b) => b.textContent === 'Appearance')?.click())
    const select = el.querySelector<HTMLSelectElement>('[data-setting="textFormatting"] select[aria-label="Vault"]') as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual(['v', 'w'])
    expect(select.value).toBe('1')
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Text larger"]')?.click())
    expect(bridge.vaultConfig.write.mock.calls).toEqual([['/w', VAULT_SETTINGS_FILE, { version: 1, textFormatting: { version: 2, text: { size: 17 } } }, ['version', 'textFormatting']]])
    // The page layer of /w takes the new size at once; nothing reaches the layer of /v.
    await act(async () => {})
    expect(el.querySelector<HTMLElement>('.tabstack__layer [data-path="/w/b.md"]')?.closest<HTMLElement>('.tabstack__layer')?.style.getPropertyValue('--text-size')).toBe('17px')
  })

  it('the Welcome window (no vault) has no Text formatting group in Settings', async () => {
    const { el, emitSettings } = await mount(defaultAppState(), { id: 'w1', root: null, file: null, tabs: [] })
    act(() => emitSettings())
    expect(el.querySelector('.settings-dialog')).not.toBeNull()
    expect(el.querySelector('[data-setting="textFormatting"]')).toBeNull()
  })

  it('each mounted editor gets the root and the index source of ITS vault, and each vault has its own watcher and index (S30)', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, PAGES)
    show('/w/b.md')
    expect(editor('/v/a.md')?.root).toBe('/v')
    expect(editor('/w/b.md')?.root).toBe('/w')
    expect(editor('/v/a.md')?.wikilinks).not.toBe(editor('/w/b.md')?.wikilinks)
    expect(records(editor('/v/a.md')?.wikilinks)).toEqual(['/v/a.md'])
    expect(records(editor('/w/b.md')?.wikilinks)).toEqual(['/w/b.md'])
    // One index bridge and one of each subscription per vault: each vault is asked as a window with that vault alone asks (S79).
    for (const vault of ['/v', '/w']) {
      expect(callsFor(bridge.index, vault)).toBe(1)
      expect(callsFor(bridge.watch, vault)).toBe(2)
      expect(callsFor(bridge.tree, vault)).toBe(1)
      expect(callsFor(bridge.properties.get, vault)).toBe(2)
      expect(callsFor(bridge.github.status, vault)).toBe(2)
      expect(callsFor(bridge.vaultConfig.read, vault)).toBe(4) // Unified YAZ-6546: read-only.json + settings.json (2 × 2 StrictMode mount effects)
      expect(callsFor(bridge.coldDiff, vault)).toBe(1)
    }
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/v')
  })

  it('a switch between the tabs of two vaults asks main for nothing: both scopes are loaded (S29, S80)', async () => {
    const { bridge } = await mount(defaultAppState(), TWO, {}, PAGES)
    const asked = () => [bridge.index, bridge.tree, bridge.watch, bridge.properties.get, bridge.github.status, bridge.vaultConfig.read, bridge.coldDiff].map((spy) => spy.mock.calls.length)
    const before = asked()
    show('/w/b.md')
    show('/v/a.md')
    show('/w/b.md')
    await act(async () => {})
    expect(asked()).toEqual(before)
  })

  it('a change in vault /w does not render the mounted editor of /v', async () => {
    const { bridge } = await mount(defaultAppState(), TWO, {}, PAGES)
    show('/w/b.md')
    const before = { v: renders('/v/a.md'), w: renders('/w/b.md') }
    act(() => push(bridge.github.onStatus, { root: '/w', state: 'syncing' }))
    expect(renders('/w/b.md')).toBeGreaterThan(before.w)
    expect(renders('/v/a.md')).toBe(before.v)
    expect([editor('/v/a.md')?.sync?.state, editor('/w/b.md')?.sync?.state]).toEqual(['off', 'syncing']) // each page shows its own vault's sync (S43)
    feed({ '/v': { records: [page('/v/a.md')] }, '/w': { records: [page('/w/b.md'), page('/w/c.md')] } })({ bridge } as Bridge)
    await act(async () => push(bridge.vaultConfig.onChange, { root: '/w', name: IDS_FILE }))
    expect(records(editor('/w/b.md')?.wikilinks)).toEqual(['/w/b.md', '/w/c.md'])
    expect(records(editor('/v/a.md')?.wikilinks)).toEqual(['/v/a.md'])
    expect(renders('/v/a.md')).toBe(before.v)
  })

  it('the window title names the vault of the active tab, and the strip names each tab by its own vault\'s index (S36)', async () => {
    const state = { ...defaultAppState(), folders: { '/w': { ...defaultFolderState(), name: 'Work' } } }
    const { el } = await mount(state, TWO, {}, PAGES)
    expect(document.title).toBe('v — Ay')
    expect(stripLabels(el)).toEqual(['Ay', 'Bee'])
    show('/w/b.md')
    expect(document.title).toBe('Work — Bee')
  })

  it('with no tab open the window is the first vault\'s by its name in the title, and the new tab page is handed every vault (YAZ-2663 S12)', async () => {
    const { el } = await mount(defaultAppState(), { ...TWO, file: null, tabs: [] })
    expect(document.title).toBe('v')
    expect(el.querySelector('[data-start-page]')?.getAttribute('data-roots')).toBe('/v /w')
  })

  it('a new page made from a page goes to the folder of that page, in that page\'s vault (S37)', async () => {
    await mount(defaultAppState(), TWO)
    show('/w/b.md')
    const folderFor = editor('/w/b.md')?.newPageFolderFor
    expect(folderFor).toBe(editor('/v/a.md')?.newPageFolderFor) // the window's one getter, stable under every editor
    expect(folderFor?.('/w/sub/x.md')).toBe('sub')
    expect(folderFor?.('/v/deep/er/y.md')).toBe('deep/er')
  })

  it('YAZ-5486: a new [[link]] page goes to ITS vault\'s place (new-places.json); the app\'s folder is no vault\'s', async () => {
    const places: Record<string, unknown> = { '/v': { version: 1, places: [null, null, null], newPage: { location: 'folder', folder: 'Inbox' } } }
    await mount({ ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, newPageLocation: 'folder', newPageFolder: 'Elsewhere' } }, TWO, {}, (b) =>
      b.bridge.vaultConfig.read.mockImplementation(async (vault?: string, name?: string) => (name === VAULT_SETTINGS_FILE && places[vault ?? ''] !== undefined ? { version: 1, newPlaces: places[vault ?? ''] } : null)),
    )
    show('/w/b.md')
    await act(async () => {})
    const folderFor = editor('/w/b.md')?.newPageFolderFor
    expect(folderFor?.('/v/deep/y.md')).toBe('Inbox')
    // /w has no file: not the app's "Elsewhere" (it would be made there), the default: beside the page.
    expect(folderFor?.('/w/sub/x.md')).toBe('sub')
  })

  it('a tab and a right-panel page are a folder by their own vault\'s tree, and each page gets its own vault (S31, S32)', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 })
    const { el } = await mount(
      defaultAppState(),
      { ...TWO, tabs: ['/v/a.md', '/w/Pages.md'], rightPanel: { open: true, width: 440, items: ['/w/Plans.md', '/w/r.md'], expanded: '/w/r.md' } },
      {},
      (b) =>
        void b.bridge.tree.mockImplementation(async (vault) => ({
          root: vault,
          tree: vault === '/w' ? ['Pages.md', 'Plans.md'].map((name): TreeNode => ({ type: 'dir', name, path: `/w/${name}`, children: [] })) : [],
          generatedAt: 1,
        })),
    )
    expect(stripLabels(el)).toEqual(['a', 'Pages.md'])
    expect([...el.querySelectorAll('.right-panel__header')].map((h) => h.textContent)).toEqual(['Plans.md', 'r'])
    expect(el.querySelector('[data-testid="right-layer-/w/r.md"] [data-editor]')?.getAttribute('data-root')).toBe('/w')
  })

  it('a file in no vault of the window uses the first vault\'s scope (S35)', async () => {
    await mount(defaultAppState(), { ...TWO, file: '/elsewhere/x.md', tabs: ['/v/a.md', '/elsewhere/x.md'] })
    show('/v/a.md')
    expect(editor('/elsewhere/x.md')?.root).toBe('/v')
    expect(editor('/elsewhere/x.md')?.wikilinks).toBe(editor('/v/a.md')?.wikilinks)
  })

  it('a rename in /w reads /w\'s index, and counts and rewrites the links of /w\'s pages alone (S30)', async () => {
    const files = {
      '/v/A.md': { content: 'See [[B]].\n', mtime: 1 },
      '/w/C.md': { content: 'See [[B]].\n', mtime: 1 },
      '/w/D.md': { content: 'And [[B]].\n', mtime: 1 },
    }
    const index = feed({
      '/v': { records: [page('/v/A.md', { links: ['B'] }), page('/v/B.md')] },
      '/w': { records: [page('/w/C.md', { links: ['B'] }), page('/w/D.md', { links: ['B'] }), page('/w/B.md')] },
    })
    const { bridge, el } = await mount(defaultAppState(), TWO, files, index)
    bridge.index.mockClear()
    await act(async () => void captured.sidebar?.onRenameFile('/w/B.md', '/w/B2.md', 'file'))
    expect(sheetText(el)).toBe("Rename 'B' to 'B2'? Links in 2 pages will be updated.")
    await act(async () => sheetBtn(el, 'Rename')?.click())
    expect(bridge.file.rename).toHaveBeenCalledWith({ oldPath: '/w/B.md', newPath: '/w/B2.md' })
    expect(bridge.index.mock.calls).toEqual([['/w']])
    expect(files['/w/C.md'].content).toBe('See [[B2]].\n')
    expect(files['/w/D.md'].content).toBe('And [[B2]].\n')
    expect(files['/v/A.md'].content).toBe('See [[B]].\n')
    // The toast says the rename with its Undo (YAZ-3268 D18), then the links that followed.
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Renamed to "B2". Updated links in 2 pages')
  })

  it('a rename that waits for its answer is dropped when the list of vaults changes', async () => {
    const index = feed({ '/v': { records: [page('/v/A.md', { links: ['B'] }), page('/v/B.md')] } })
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), TWO, {}, index)
    await act(async () => void captured.sidebar?.onRenameFile('/v/B.md', '/v/B2.md', 'file'))
    expect(sheetText(el)).toBe("Rename 'B' to 'B2'? Links in 1 page will be updated.")
    await act(async () => emitFileRenamed('/w', '/w2', 'dir'))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.file.rename).not.toHaveBeenCalled()
  })

  it('the Sync, Reviews and IDs settings are the ones of the active tab\'s vault, and a change is saved in that vault (S39)', async () => {
    const index = feed({ '/v': { ids: true, records: [page('/v/a.md', { id: 'k3m9x2pq7abc' })] }, '/w': { ids: false, records: [page('/w/b.md')] } })
    const { bridge, el, emitSettings } = await mount(defaultAppState(), TWO, {}, (b) => {
      index(b)
      cardReview({ '/v': true })(b)
      b.bridge.github.status.mockImplementation(async (vault) => ({ root: vault, state: 'off' as const, enabled: vault === '/v' }))
    })
    // Each of the three rows is on the page of its own section.
    const PAGE: Record<string, string> = { ids: 'Links & IDs', enabled: 'Cards', githubSync: 'Sync' }
    const pressed = (setting: string) => {
      settingsPage(el, PAGE[setting])
      return [...el.querySelectorAll(`[data-setting="${setting}"] button[aria-pressed]`)].map((b) => b.getAttribute('aria-pressed'))
    }
    const turnOn = (setting: string) => el.querySelector<HTMLButtonElement>(`[data-setting="${setting}"] button`)?.click()
    act(() => emitSettings())
    expect({ ids: pressed('ids'), review: pressed('enabled'), sync: pressed('githubSync') }).toEqual({ ids: ['true', 'false'], review: ['true', 'false'], sync: ['true', 'false'] })
    act(() => button(el, 'Close settings')?.click())

    show('/w/b.md')
    act(() => emitSettings())
    expect({ ids: pressed('ids'), review: pressed('enabled'), sync: pressed('githubSync') }).toEqual({ ids: ['false', 'true'], review: ['false', 'true'], sync: ['false', 'true'] })
    // On asks first, and the box names the vault that it acts on (YAZ-2677 S13): the active tab's.
    settingsPage(el, PAGE.ids)
    await act(async () => turnOn('ids'))
    expect(bridge.ids.set).not.toHaveBeenCalled()
    expect(sheetText(el)).toContain('Give the pages in w IDs?')
    act(() => {
      const field = el.querySelector('.confirm__input') as HTMLInputElement
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(field, 'wrk')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => sheetBtn(el, 'Give IDs')?.click())
    expect(bridge.ids.set).toHaveBeenCalledExactlyOnceWith('/w', true, 'WRK')
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
    settingsPage(el, PAGE.enabled)
    // The index still says IDs off here (the bridge is a stub), so Cards ask for IDs first (YAZ-5154).
    await act(async () => turnOn('enabled'))
    act(() => {
      const field = el.querySelector('.confirm__input') as HTMLInputElement
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(field, 'wrk')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => sheetBtn(el, 'Turn on both')?.click())
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith('/w', VAULT_SETTINGS_FILE, expect.objectContaining({ version: 1, review: expect.objectContaining({ enabled: true }) }), ['version', 'review'])
    settingsPage(el, PAGE.githubSync)
    await act(async () => turnOn('githubSync'))
    expect(bridge.github.setEnabled).toHaveBeenCalledExactlyOnceWith('/w', true)
  })

  it('with two or more vaults the Sync, Review, IDs, Storage and shared-boards settings say which vault they act on: the active tab\'s (R10, S39; YAZ-3039, YAZ-3040)', async () => {
    const { el, emitSettings } = await mount(defaultAppState(), TWO, {}, (b) => {
      feed({ '/v': { ids: true }, '/w': { ids: false } })(b)
      cardReview({ '/v': true, '/w': true })(b)
    })
    /** The "Vault: …" line of each page that has one: Files & Links (its "This vault" group), Review and Sync. */
    const named = () =>
      [...el.querySelectorAll<HTMLButtonElement>('.settings-nav__item')]
        .map((item) => item.textContent ?? '')
        .flatMap((title) => {
          settingsPage(el, title)
          return [...el.querySelectorAll('.settings-section__note, .settings-group__hint')].map((n) => n.textContent).filter((text) => text?.startsWith('Vault: ')).map((text) => [title, text])
        })
    act(() => emitSettings())
    // Files names it twice ("Daily pages" and "This vault"), Links & IDs once, and Cards five times (Cards, Inbox, Answers, Daily, Memory — YAZ-6591).
    expect(named()).toEqual([['Files', 'Vault: v'], ['Files', 'Vault: v'], ['Links & IDs', 'Vault: v'], ...Array.from({ length: 5 }, () => ['Cards', 'Vault: v']), ['Sync', 'Vault: v'], ['Storage', 'Vault: v'], ['Sharing', 'Vault: v']])
    act(() => button(el, 'Close settings')?.click())
    show('/w/b.md')
    act(() => emitSettings())
    expect(named()).toEqual([['Files', 'Vault: w'], ['Files', 'Vault: w'], ['Links & IDs', 'Vault: w'], ['Cards', 'Vault: w'], ['Sync', 'Vault: w'], ['Storage', 'Vault: w'], ['Sharing', 'Vault: w']])
  })

  it('two vaults that have no answer on IDs: no box for either, and nothing is written (YAZ-2677 S4)', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, feed({ '/v': { ids: false, ask: { pages: 3, folders: 0, foreign: 0 } }, '/w': { ids: false, ask: { pages: 5, folders: 0, foreign: 0 } } }))
    expect(el.querySelector('.confirm')).toBeNull()
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
  })

  it('a review of a folder of /w runs with /w\'s settings and /w\'s cards while the active tab is in /v; one review per window (S41, S42)', async () => {
    const { bridge } = await mount(defaultAppState(), TWO, {}, (b) => {
      cardReview({ '/v': true, '/w': true })(b)
      feed({ '/v': { records: [due('/v/x.md')] }, '/w': { records: [due('/w/q.md'), due('/w/Work/p.md', 'Work')] } })(b)
    })
    const reviewing = () => captured.sidebar?.vaults.map((vault) => vault.reviewing)
    bridge.readFile.mockClear()
    await act(async () => captured.sidebar?.onReviewFolder('/w/Work'))
    expect(bridge.readFile).toHaveBeenCalledWith('/w/Work/p.md')
    expect(bridge.readFile).not.toHaveBeenCalledWith('/w/q.md')
    expect(reviewing()).toEqual([false, true])
    await act(async () => captured.sidebar?.onOpenInbox())
    expect(reviewing()).toEqual([true, false]) // the review of /w is not waiting under it
  })

  it('the sidebar is handed each vault\'s own Inbox — review, count, state — and a row\'s click opens ITS vault\'s review and closes the other vault\'s; on its own open one it stays (YAZ-5011: the Inbox tab, one per window) (R5, S41)', async () => {
    await mount(defaultAppState(), { ...TWO, roots: ['/v', '/w', '/x'] }, {}, (b) => {
      cardReview({ '/v': true, '/w': true })(b)
      feed({ '/v': { records: [due('/v/x.md')] }, '/w': { records: [due('/w/p.md'), due('/w/q.md')] }, '/x': { records: [due('/x/z.md')] } })(b)
    })
    const rows = () => captured.sidebar?.vaults.map((vault) => [vault.root, vault.review, vault.dueCount, vault.reviewing])
    expect(rows()).toEqual([['/v', true, 1, false], ['/w', true, 2, false], ['/x', false, 0, false]])
    await act(async () => captured.sidebar?.onInbox('/w'))
    expect(rows()).toEqual([['/v', true, 1, false], ['/w', true, 2, true], ['/x', false, 0, false]])
    await act(async () => captured.sidebar?.onInbox('/v'))
    expect(rows()?.map(([, , , reviewing]) => reviewing)).toEqual([true, false, false])
    await act(async () => captured.sidebar?.onInbox('/v'))
    expect(rows()?.map(([, , , reviewing]) => reviewing)).toEqual([true, false, false])
  })

  it('each vault syncs as in its own window: the attention banner is the vault\'s that has a problem, and its prompt names that vault (S43)', async () => {
    const writeText = vi.fn(async (_text: string) => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, PAGES)
    expect(el.querySelector('.sync-banner')).toBeNull()
    act(() => push(bridge.github.onStatus, { root: '/w', state: 'attention', attention: 'no-git' }))
    expect(el.querySelector('.sync-banner strong')?.textContent).toBe("Git isn't installed on this computer.")
    act(() => button(el, 'Copy setup prompt')?.click())
    expect(writeText.mock.calls[0][0]).toContain('/w')
    expect(writeText.mock.calls[0][0]).not.toContain('/v')
    act(() => button(el, 'Dismiss')?.click())
    expect(el.querySelector('.sync-banner')).toBeNull()
  })

  it('a board row\'s "Share" opens the ONE Share dialog on that board, in its own vault, and the dialog asks main about it (YAZ-3040)', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, PAGES)
    await act(async () => captured.sidebar?.onShareFile?.('/w/plans/Roadmap.excalidraw'))
    await vi.waitFor(() => expect(el.querySelector('[role="dialog"][aria-label="Share Roadmap"]')).not.toBeNull())
    expect(bridge.share.get).toHaveBeenCalledWith({ root: '/w', path: '/w/plans/Roadmap.excalidraw' })
    await act(async () => captured.sidebar?.onShareFile?.('/w/pages.md'))
    expect(el.querySelectorAll('[role="dialog"][aria-label^="Share "]')).toHaveLength(1)
  })

  it('a file held back as too large (YAZ-3039): the banner names it, offers no Dismiss, and its sidebar row gets the cloud-off icon', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, PAGES)
    act(() => push(bridge.github.onStatus, { root: '/w', state: 'attention', attention: 'too-large', tooLarge: ['Huge.excalidraw'] }))
    expect(el.querySelector('.sync-banner strong')?.textContent).toBe('A file is too big for GitHub.')
    expect(el.querySelector('.sync-banner')?.textContent).toContain('Huge.excalidraw is over GitHub')
    expect(button(el, 'Dismiss')).toBeFalsy()
    expect(captured.sidebar?.vaults.find((vault) => vault.root === '/w')?.tooLarge).toEqual(['Huge.excalidraw'])
  })

  it('a pass that merged a drawing says so once, and "See changes" opens that drawing\'s Version history in its own vault (YAZ-3039)', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, PAGES)
    const merged = [{ path: 'plans/Roadmap.excalidraw', author: 'Sam', clashes: 0 }]
    act(() => push(bridge.github.onStatus, { root: '/w', state: 'synced', merged }))
    expect(el.querySelector('.link-notice__text')?.textContent).toBe("Merged Sam's changes into “Roadmap”.")
    await act(async () => button(el, 'See changes')?.click())
    await vi.waitFor(() => expect(bridge.github.history).toHaveBeenCalledWith('/w', '/w/plans/Roadmap.excalidraw'))
    expect(el.querySelector('.link-notice')).toBeNull()
  })

  it('the "renamed outside the app" banner of /w names its paths inside /w, and Update repairs /w\'s links (S44)', async () => {
    const files = { '/w/A.md': { content: 'See [[B]].\n', mtime: 1 } }
    const { bridge, el } = await mount(defaultAppState(), TWO, files, (b) => {
      feed({ '/w': { records: [page('/w/A.md', { links: ['B'], size: 20, mtime: 5 }), page('/w/B2.md', { mtime: 100 })] } })(b)
      b.bridge.coldDiff.mockImplementation(async (vault) =>
        vault === '/w' ? { root: '/w', scannedAt: 1, cacheStatus: 'hit', added: [{ path: '/w/B2.md', size: 7, mtime: 100 }], removed: [{ path: '/w/B.md', size: 7, mtime: 100 }], changed: [] } : null,
      )
    })
    expect(el.querySelector('.rename-banner')?.textContent).toContain('Looks like B.md became B2.md — update 1 link?')
    bridge.index.mockClear()
    await act(async () => el.querySelectorAll<HTMLButtonElement>('.rename-banner button')[0]?.click())
    expect(bridge.file.repairRename).toHaveBeenCalledWith({ oldPath: '/w/B.md', newPath: '/w/B2.md' })
    expect(bridge.index.mock.calls).toEqual([['/w']])
    expect(files['/w/A.md'].content).toBe('See [[B2]].\n')
    expect(el.querySelector('.rename-banner')).toBeNull()
  })

  it('vault /w\'s folder is renamed in another window: the vaults of this window follow, with no identity write, and /v is not touched (S48)', async () => {
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), TWO, {}, PAGES)
    show('/w/b.md')
    const before = { source: editor('/w/b.md')?.wikilinks, index: callsFor(bridge.index, '/v'), watch: callsFor(bridge.watch, '/v'), renders: renders('/v/a.md') }
    bridge.window.setIdentity.mockClear()
    await act(async () => emitFileRenamed('/w', '/w2', 'dir'))
    expect(storage.getRoots()).toEqual(['/v', '/w2'])
    expect(storage.getRoot()).toBe('/v')
    expect(el.querySelector('[data-editor][data-path="/w2/b.md"]')?.getAttribute('data-root')).toBe('/w2')
    expect(editor('/w2/b.md')?.wikilinks).toBe(before.source) // the vault kept its slot
    expect(callsFor(bridge.index, '/w2')).toBeGreaterThan(0)
    expect(callsFor(bridge.watch, '/w2')).toBeGreaterThan(0)
    // Main's store moved the entry already: the mirror of the tabs is the only write.
    expect((bridge.window.setIdentity.mock.calls as unknown[][]).map(([patch]) => Object.keys(patch as object).sort())).toEqual([['file', 'rightPanel', 'tabStrip', 'tabs']])
    expect({ index: callsFor(bridge.index, '/v'), watch: callsFor(bridge.watch, '/v'), renders: renders('/v/a.md') }).toEqual({ index: before.index, watch: before.watch, renders: before.renders })
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/v')
  })

  it('the FIRST vault\'s folder is renamed: the window\'s root and its sidebar follow, and /w is not touched', async () => {
    const { bridge, el, emitFileRenamed } = await mount(defaultAppState(), TWO, {}, PAGES)
    show('/w/b.md')
    const before = { index: callsFor(bridge.index, '/w'), watch: callsFor(bridge.watch, '/w'), renders: renders('/w/b.md') }
    await act(async () => emitFileRenamed('/v', '/v2', 'dir'))
    expect(storage.getRoots()).toEqual(['/v2', '/w'])
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/v2')
    expect(el.querySelector('[data-editor][data-path="/v2/a.md"]')?.getAttribute('data-root')).toBe('/v2')
    expect({ index: callsFor(bridge.index, '/w'), watch: callsFor(bridge.watch, '/w'), renders: renders('/w/b.md') }).toEqual(before)
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ roots: expect.anything() }))
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ root: expect.anything() }))
  })

  it('"Open in this window" on a third vault leaves the window on that one vault, blank (YAZ-3487 D7), with the tabs reset and the two scopes unloaded (S61)', async () => {
    const offs: Record<string, ReturnType<typeof vi.fn>[]> = {}
    const { bridge, el } = await mount(withFolder(defaultAppState(), '/z', '/z/last.md'), TWO, {}, (b) => {
      PAGES(b)
      b.bridge.watch.mockImplementation((vault) => {
        const off = vi.fn()
        ;(offs[vault ?? ''] ??= []).push(off)
        return off
      })
    })
    show('/w/b.md')
    const left = [editor('/v/a.md')?.wikilinks, editor('/w/b.md')?.wikilinks]
    expect(left.map(records)).toEqual([['/v/a.md'], ['/w/b.md']])
    bridge.window.setIdentity.mockClear()
    await act(async () => void (await captured.sidebar?.onOpenVaultHere('/z')))
    expect(storage.getRoots()).toEqual(['/z'])
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/z')
    expect(stripLabels(el)).toEqual([])
    expect([...el.querySelectorAll('[data-editor]')]).toEqual([])
    expect(bridge.window.setIdentity.mock.calls).toEqual([[{ root: '/z', file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarLens: 'files' }]])
    // A vault that leaves the window unloads its scope: each of its watcher subscriptions ended.
    for (const vault of ['/v', '/w']) expect(offs[vault].map((off) => off.mock.calls.length)).toEqual(offs[vault].map(() => 1))
    // …and its index left the window's memory: the slot's sources are empty until a vault takes it.
    expect(left.map(records).filter((paths) => paths.some((path) => !path.startsWith('/z/')))).toEqual([])
    expect(offs['/z'].some((off) => off.mock.calls.length === 0)).toBe(true)
    expect(callsFor(bridge.index, '/z')).toBeGreaterThan(0)
    expect(document.title).toBe('z') // blank: the vault alone (YAZ-3487 D7)
  })

  it('the first vault\'s folder is gone: that vault leaves the window with its tabs, and /w stays loaded as it was (S53)', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO, {}, PAGES)
    show('/w/b.md')
    const before = { source: editor('/w/b.md')?.wikilinks, index: callsFor(bridge.index, '/w'), watch: callsFor(bridge.watch, '/w') }
    act(() => captured.sidebar?.onRootMissing('/v'))
    await act(async () => {})
    expect(el.querySelector('.welcome')).toBeNull()
    expect(storage.getRoots()).toEqual(['/w'])
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/w'] })
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/w')
    expect(stripLabels(el)).toEqual(['Bee'])
    expect(editor('/w/b.md')?.wikilinks).toBe(before.source)
    expect({ index: callsFor(bridge.index, '/w'), watch: callsFor(bridge.watch, '/w') }).toEqual({ index: before.index, watch: before.watch })
  })
})

/**
 * A vault is added to the window and removed from it (YAZ-2602 D2, D7). The sidebar asks — its
 * blank-space menu, a `⌘O` row's menu, a vault row's menu — and App owns the list: the checks and
 * their notices, the identity write, and the pages of a vault that leaves. A vault that is not the
 * first comes and goes with no remount of the sidebar and no reload of a vault that stays.
 */
describe('App adds and removes a vault (YAZ-2602 D2, D7)', () => {
  const ONE: IdentityFixture = { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'], sidebarLens: 'files' }
  const TWO: IdentityFixture = { id: 'w1', root: '/v', roots: ['/v', '/w'], file: '/w/b.md', tabs: ['/v/a.md', '/w/b.md', '/w/c.md'] }
  const named = (names: Record<string, string>): AppState => ({ ...defaultAppState(), folders: Object.fromEntries(Object.entries(names).map(([path, name]) => [path, { ...defaultFolderState(), name }])) })
  const add = async (path: string): Promise<boolean | undefined> => {
    let added: boolean | undefined
    await act(async () => void (added = await captured.sidebar?.onAddVault(path)))
    return added
  }
  const noticeText = (el: HTMLElement) => el.querySelector('.link-notice')?.textContent
  const vaultRoots = () => captured.sidebar?.vaults.map((vault) => vault.root)
  const callsFor = (spy: { mock: { calls: unknown[][] } }, vault: string) => spy.mock.calls.filter(([first]) => first === vault).length
  const stripLabels = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeLabel = (el: HTMLElement) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent
  /** What main was asked for one vault: a vault that stays is asked nothing more. */
  const askedOf = (bridge: ReturnType<typeof installBridge>['bridge'], vault: string) =>
    [bridge.index, bridge.tree, bridge.watch, bridge.properties.get, bridge.github.status, bridge.vaultConfig.read, bridge.coldDiff].map((spy) => callsFor(spy, vault))
  /** Each `watch` subscription's unsubscribe, by vault. */
  const watchOffs = (b: ReturnType<typeof installBridge>) => {
    const offs: Record<string, ReturnType<typeof vi.fn>[]> = {}
    b.bridge.watch.mockImplementation((vault) => {
      const off = vi.fn()
      ;(offs[vault ?? ''] ??= []).push(off)
      return off
    })
    return offs
  }

  it('a known vault becomes the last vault: one identity write, the top of the recents, the sidebar not remounted and the first vault not reloaded (S2, S9)', async () => {
    // The vault is open in a second window too (S9): the add does not ask.
    const other = { id: 'w2', root: '/w', roots: ['/w'], file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files' as const, bounds: { x: 0, y: 0, width: 800, height: 600 } }
    const { bridge, el } = await mount({ ...defaultAppState(), recents: [recent('/v', 3), recent('/x', 2), recent('/w', 1)], windows: [other] as AppState['windows'] }, ONE)
    const aside = el.querySelector('[data-sidebar]')
    const before = askedOf(bridge, '/v')
    bridge.window.setIdentity.mockClear()

    expect(await add('/w')).toBe(true)
    expect(storage.getRoots()).toEqual(['/v', '/w'])
    expect(storage.getRoot()).toBe('/v')
    // The tabs, the lens and the focus lists stay: the list of vaults is the only write.
    expect(bridge.window.setIdentity.mock.calls).toEqual([[{ roots: ['/v', '/w'] }]])
    expect(stripLabels(el)).toEqual(['a'])
    expect(bridge.state.pushRecent).toHaveBeenCalledExactlyOnceWith('/w')
    expect(storage.getRecentRoots().map((r) => r.path)).toEqual(['/w', '/v', '/x'])
    expect(vaultRoots()).toEqual(['/v', '/w'])
    expect(captured.sidebar?.vaults.map((vault) => vault.name)).toEqual(['v', 'w'])
    expect(captured.sidebar?.closedVaults).toEqual([]) // the new row is open
    expect(el.querySelector('[data-sidebar]')).toBe(aside)
    expect(askedOf(bridge, '/v')).toEqual(before)
    // The new vault has its own scope: its watcher and its index.
    expect(callsFor(bridge.watch, '/w')).toBeGreaterThan(0)
    expect(callsFor(bridge.index, '/w')).toBeGreaterThan(0)
    expect(el.querySelector('.link-notice')).toBeNull()
  })

  it('"Open folder…" adds the folder the system picker answers, and a cancel changes nothing; File › Open Folder… and Open Recent still open beside (S3, S62)', async () => {
    const { bridge, el, emitOpenFolder, emitOpenRoot } = await mount(defaultAppState(), ONE)
    bridge.window.setIdentity.mockClear()
    await act(async () => captured.sidebar?.onPickVault())
    expect(bridge.pickFolder).toHaveBeenCalledTimes(1)
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()

    bridge.pickFolder.mockResolvedValue({ path: '/picked' } as never)
    await act(async () => captured.sidebar?.onPickVault())
    await act(async () => {})
    expect(storage.getRoots()).toEqual(['/v', '/picked'])
    expect(bridge.window.openRecent).not.toHaveBeenCalled()
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/v')

    // The app menu's two doors are not the sidebar's: the folder opens beside, and the window keeps its vaults.
    bridge.pickFolder.mockResolvedValue({ path: '/beside' } as never)
    await act(async () => emitOpenFolder())
    act(() => emitOpenRoot('/recent'))
    expect(bridge.window.openRecent.mock.calls).toEqual([['/beside'], ['/recent']])
    expect(storage.getRoots()).toEqual(['/v', '/picked'])
  })

  it('refuses a folder that is in the window, inside one of its vaults, or around one, each with its notice and with nothing asked or written (S4, S5, R8)', async () => {
    const { bridge, el } = await mount(named({ '/data/v': 'Pages' }), { id: 'w1', root: '/data/v', file: null, tabs: [] })
    const quiet = () => [bridge.window.setIdentity, bridge.state.pushRecent, bridge.state.removeRecent].map((spy) => spy.mock.calls.length)
    const trees = bridge.tree.mock.calls.length
    const before = quiet()

    expect(await add('/data/v')).toBe(false)
    expect(noticeText(el)).toBe('Pages is already in this window')
    expect(await add('/data/v/')).toBe(false)
    expect(noticeText(el)).toBe('Pages is already in this window')
    expect(await add('/data/v/sub')).toBe(false)
    expect(noticeText(el)).toBe("Can't add sub: it is inside Pages")
    expect(await add('/data')).toBe(false)
    expect(noticeText(el)).toBe("Can't add data: it contains Pages")
    expect(storage.getRoots()).toEqual(['/data/v'])
    expect(quiet()).toEqual(before)
    expect(bridge.tree.mock.calls.length).toBe(trees)

    // By path segment: a folder whose name only starts like a vault's is not inside it.
    expect(await add('/data/vault')).toBe(true)
    expect(storage.getRoots()).toEqual(['/data/v', '/data/vault'])
  })

  it('a folder that is gone on disk is not added: the notice says so and it leaves the recents (S6)', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), recents: [recent('/v', 2), recent('/gone', 1)] }, ONE, {}, (b) =>
      void b.bridge.tree.mockImplementation((vault) => (vault === '/gone' ? Promise.reject({ code: 'NOT_FOUND', message: 'path does not exist' }) : Promise.resolve({ root: vault, tree: [], generatedAt: 1 }))),
    )
    bridge.window.setIdentity.mockClear()
    expect(await add('/gone')).toBe(false)
    expect(noticeText(el)).toBe("Can't add gone: folder not found")
    expect(bridge.state.removeRecent).toHaveBeenCalledExactlyOnceWith('/gone')
    expect(storage.getRecentRoots().map((r) => r.path)).toEqual(['/v'])
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
    expect(bridge.state.pushRecent).not.toHaveBeenCalled()
  })

  it('the ninth vault is refused: a window holds 8 (S7, R7)', async () => {
    const eight = ['/v', '/v2', '/v3', '/v4', '/v5', '/v6', '/v7', '/v8']
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', roots: eight, file: null, tabs: [] })
    bridge.window.setIdentity.mockClear()
    expect(await add('/v9')).toBe(false)
    expect(noticeText(el)).toBe('A window holds 8 vaults at most')
    expect(storage.getRoots()).toEqual(eight)
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
    expect(bridge.state.pushRecent).not.toHaveBeenCalled()
  })

  it('"Remove from this window" closes that vault\'s tabs and right-panel pages by the close path, and nothing on disk changes (S50, S54)', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 })
    const retired = [vi.spyOn(continuity, 'retireDeletedDir'), vi.spyOn(continuity, 'retireDeletedPath')]
    let offs: Record<string, ReturnType<typeof vi.fn>[]> = {}
    const { bridge, el } = await mount({ ...defaultAppState(), recents: [recent('/w', 2), recent('/v', 1)] }, { ...TWO, rightPanel: { open: true, width: 440, items: ['/w/r.md', '/v/r.md'], expanded: '/w/r.md' } }, {}, (b) => void (offs = watchOffs(b)))
    const aside = el.querySelector('[data-sidebar]')
    const before = askedOf(bridge, '/v')
    expect(activeLabel(el)).toBe('b')
    expect(el.querySelector('[data-editor][data-path="/w/b.md"]')).not.toBeNull()
    bridge.window.setIdentity.mockClear()

    act(() => captured.sidebar?.onRemoveVault('/w'))
    await act(async () => {})
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/v'] })
    expect(vaultRoots()).toEqual(['/v'])
    // The pages of /w are closed, and the tab beside the active one took over (S54).
    expect(stripLabels(el)).toEqual(['a'])
    expect(activeLabel(el)).toBe('a')
    expect([...el.querySelectorAll('.right-panel__header')].map((h) => h.textContent)).toEqual(['r'])
    expect([...el.querySelectorAll('[data-editor]')].map((e) => e.getAttribute('data-path'))).toEqual(['/v/a.md'])
    expect(bridge.window.setIdentity).toHaveBeenCalledWith(wrote(['/v/a.md'], '/v/a.md', { open: true, width: 440, items: ['/v/r.md'], expanded: '/v/r.md' }))
    // Each editor of /w went by its unmount, which saves its buffer: none was retired, as a deleted file's is.
    for (const spy of retired) expect(spy).not.toHaveBeenCalled()
    expect(bridge.file.delete).not.toHaveBeenCalled()
    expect(bridge.writeFile).not.toHaveBeenCalled()
    expect(bridge.state.removeRecent).not.toHaveBeenCalled()
    // The vault unloads, the vault that stays is asked nothing, and the sidebar is the one that was there.
    expect(offs['/w'].map((off) => off.mock.calls.length)).toEqual(offs['/w'].map(() => 1))
    expect(askedOf(bridge, '/v')).toEqual(before)
    expect(el.querySelector('[data-sidebar]')).toBe(aside)
    expect(el.querySelector('.link-notice')).toBeNull()
  })

  it('with no tab left after a remove the window shows the empty page (S54)', async () => {
    const { el } = await mount(defaultAppState(), { ...TWO, tabs: ['/w/b.md'] })
    act(() => captured.sidebar?.onRemoveVault('/w'))
    expect(stripLabels(el)).toEqual([])
    expect(el.querySelector('[data-editor]')).toBeNull()
    expect(el.querySelector('[data-start-page]')?.getAttribute('data-roots')).toBe('/v')
  })

  it('removing the first vault makes the next one the window\'s root, and that vault is not reloaded (S52)', async () => {
    const { bridge, el } = await mount(defaultAppState(), TWO)
    const before = askedOf(bridge, '/w')
    bridge.window.setIdentity.mockClear()
    act(() => captured.sidebar?.onRemoveVault('/v'))
    await act(async () => {})
    expect(storage.getRoots()).toEqual(['/w'])
    expect(storage.getRoot()).toBe('/w')
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/w'] })
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ root: expect.anything() }))
    expect(el.querySelector('[data-sidebar]')?.getAttribute('data-root')).toBe('/w')
    expect(stripLabels(el)).toEqual(['b', 'c'])
    expect(askedOf(bridge, '/w')).toEqual(before)
  })

  it('removing the first vault with no tab left keeps that vault\'s remembered file; the empty window is the next vault\'s, the root now, as an empty window is its one vault\'s (S52)', async () => {
    const state: AppState = { ...defaultAppState(), folders: { '/v': { ...defaultFolderState(), lastFile: '/v/a.md' }, '/w': { ...defaultFolderState(), lastFile: '/w/b.md' } } }
    const { bridge, el } = await mount(state, { ...TWO, file: '/v/a.md', tabs: ['/v/a.md'] })
    bridge.state.setFolder.mockClear()
    act(() => captured.sidebar?.onRemoveVault('/v'))
    await act(async () => {})
    expect(stripLabels(el)).toEqual([])
    expect(storage.getRoots()).toEqual(['/w'])
    expect(storage.getLastFile('/v')).toBe('/v/a.md')
    expect(bridge.state.setFolder.mock.calls).toEqual([['/w', { lastFile: null }]])
  })

  it('the only vault cannot be removed: the window keeps it (S51)', async () => {
    const { bridge } = await mount(defaultAppState(), ONE)
    bridge.window.setIdentity.mockClear()
    act(() => captured.sidebar?.onRemoveVault('/v'))
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
  })

  it('a vault whose folder is gone drops out as a removed one does, with a notice that names it, and leaves the recents (S53, R6)', async () => {
    const { bridge, el } = await mount({ ...named({ '/w': 'Work' }), recents: [recent('/v', 2), recent('/w', 1)] }, TWO)
    const before = askedOf(bridge, '/v')
    act(() => captured.sidebar?.onRootMissing('/w'))
    await act(async () => {})
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/v'] })
    expect(stripLabels(el)).toEqual(['a'])
    expect(noticeText(el)).toBe('Work is gone: its folder was not found')
    expect(bridge.state.removeRecent).toHaveBeenCalledExactlyOnceWith('/w')
    expect(storage.getRecentRoots().map((r) => r.path)).toEqual(['/v'])
    expect(el.querySelector('.welcome')).toBeNull()
    expect(askedOf(bridge, '/v')).toEqual(before)

    // A late report for a vault that already left the window changes nothing and says nothing more.
    bridge.state.removeRecent.mockClear()
    act(() => captured.sidebar?.onRootMissing('/w'))
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.state.removeRecent).not.toHaveBeenCalled()
    expect(el.querySelector('.welcome')).toBeNull()
  })

  it.each([
    ['"Remove from this window"', (root: string) => captured.sidebar?.onRemoveVault(root)],
    ['a folder that is gone (S53)', (root: string) => captured.sidebar?.onRootMissing(root)],
  ])('a vault that leaves by %s is a write of the vault list alone, with the sidebar hidden too: its focus list is the vault\'s, in the vault, and the window has none to cut (YAZ-2702 S9, which overturns YAZ-2602 A5)', async (_how, leave) => {
    const { bridge, emitToggleSidebar } = await mount(defaultAppState(), TWO)
    act(() => emitToggleSidebar())
    bridge.window.setIdentity.mockClear()
    act(() => void leave('/w'))
    await act(async () => {})
    expect(storage.getRoots()).toEqual(['/v'])
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ roots: ['/v'] })
    expect(JSON.stringify(bridge.window.setIdentity.mock.calls)).not.toContain('focusList')
  })

  it('YAZ-2631 S46, S47, S49, S53: a drag of a vault row is ONE identity write, the vaults in the new order, and the sidebar is handed them so; the sidebar is not mounted again, no vault is read again and the tabs stay; a saved workspace of other vaults is not written', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), vaultSets: [{ id: 's1', name: 'Three', roots: ['/v', '/w', '/x'], lastUsed: 1 }] }, TWO)
    const aside = el.querySelector('[data-sidebar]')
    const before = ['/v', '/w'].map((vault) => askedOf(bridge, vault))
    bridge.window.setIdentity.mockClear()
    bridge.state.setFolder.mockClear()

    act(() => captured.sidebar?.onReorderVaults(['/w', '/v']))
    await act(async () => {})
    expect(storage.getRoots()).toEqual(['/w', '/v'])
    expect(storage.getRoot()).toBe('/w')
    expect(bridge.window.setIdentity.mock.calls).toEqual([[{ roots: ['/w', '/v'] }]])
    expect(bridge.state.setFolder).not.toHaveBeenCalled()
    expect(bridge.window.saveSet).not.toHaveBeenCalled()
    // The header's label is the names in this order (S53).
    expect(captured.sidebar?.vaults.map((vault) => [vault.root, vault.name])).toEqual([['/w', 'w'], ['/v', 'v']])
    // S47: the panel that was there, and each vault as it was loaded — its tree, its index, its watcher.
    expect(el.querySelector('[data-sidebar]')).toBe(aside)
    expect(['/v', '/w'].map((vault) => askedOf(bridge, vault))).toEqual(before)
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    expect(activeLabel(el)).toBe('b')
    expect(el.querySelector('.link-notice')).toBeNull()
  })

  it('YAZ-2631 S48: the window\'s vaults are exactly a saved workspace, in any order: after the identity write main is asked once to save this window\'s vaults under that workspace\'s name; a save that fails is logged, and the window keeps its order', async () => {
    const vaultSets = [{ id: 's0', name: 'Other', roots: ['/x', '/y'], lastUsed: 2 }, { id: 's1', name: 'Pair', roots: ['/v', '/w'], lastUsed: 1 }]
    const { bridge } = await mount({ ...defaultAppState(), vaultSets }, TWO)
    bridge.window.setIdentity.mockClear()
    act(() => captured.sidebar?.onReorderVaults(['/w', '/v']))
    await act(async () => {})
    expect(bridge.window.setIdentity.mock.calls).toEqual([[{ roots: ['/w', '/v'] }]])
    expect(bridge.window.saveSet.mock.calls).toEqual([['Pair']])
    expect(bridge.window.setIdentity.mock.invocationCallOrder[0]).toBeLessThan(bridge.window.saveSet.mock.invocationCallOrder[0])
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    bridge.window.saveSet.mockRejectedValueOnce(new Error('ipc down'))
    act(() => captured.sidebar?.onReorderVaults(['/v', '/w']))
    await act(async () => {})
    expect(error).toHaveBeenCalledWith('[reorder-vaults] saveSet failed:', expect.any(Error))
    expect(storage.getRoots()).toEqual(['/v', '/w'])
    error.mockRestore()
  })

  it('YAZ-2631 R12: the sidebar is keyed on the vault that was first when it mounted, while that vault is in the window — a different vault at the top mounts nothing again, and nor does the removal of that top vault; the removal of the key\'s vault mounts the sidebar again, and so does "Open in this window" on a different vault', async () => {
    const { el } = await mount(defaultAppState(), { ...TWO, roots: ['/v', '/w', '/x'] })
    const aside = () => el.querySelector('[data-sidebar]')
    const first = aside()
    act(() => captured.sidebar?.onReorderVaults(['/x', '/w', '/v']))
    expect(aside()).toBe(first)
    // `/x` is the first vault now, and not the key: it leaves as a vault behind the key does.
    act(() => captured.sidebar?.onRemoveVault('/x'))
    await act(async () => {})
    expect(vaultRoots()).toEqual(['/w', '/v'])
    expect(aside()).toBe(first)
    // `/v` is the key: when it leaves, the first vault is the key and the sidebar mounts again.
    act(() => captured.sidebar?.onRemoveVault('/v'))
    await act(async () => {})
    expect(aside()).not.toBe(first)
    expect(aside()?.getAttribute('data-root')).toBe('/w')
    const second = aside()
    await act(async () => void (await captured.sidebar?.onOpenVaultHere('/z')))
    expect(aside()).not.toBe(second)
    expect(aside()?.getAttribute('data-root')).toBe('/z')
  })

  it('a vault row the user closed stays closed while the sidebar is hidden and shown again, and a vault that is added again starts open (R9)', async () => {
    const { bridge, emitToggleSidebar } = await mount(defaultAppState(), TWO)
    bridge.window.setIdentity.mockClear()
    bridge.state.setFolder.mockClear()
    act(() => captured.sidebar?.onSetVaultOpen('/w', false))
    expect(captured.sidebar?.closedVaults).toEqual(['/w'])
    // Window-local, for the session: nothing goes to the store.
    expect(bridge.window.setIdentity).not.toHaveBeenCalled()
    expect(bridge.state.setFolder).not.toHaveBeenCalled()
    act(() => emitToggleSidebar())
    act(() => emitToggleSidebar())
    expect(captured.sidebar?.closedVaults).toEqual(['/w'])
    act(() => captured.sidebar?.onSetVaultOpen('/w', true))
    expect(captured.sidebar?.closedVaults).toEqual([])

    act(() => captured.sidebar?.onSetVaultOpen('/w', false))
    act(() => captured.sidebar?.onRemoveVault('/w'))
    expect(await add('/w')).toBe(true)
    expect(captured.sidebar?.closedVaults).toEqual([])
  })
})

describe('App sessions (YAZ-3147 D3, D5)', () => {
  const THREE: IdentityFixture = { id: 'w1', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], sidebarLens: 'files' }
  const stripLabels = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  const activeLabel = (el: HTMLElement) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent
  const noticeText = (el: HTMLElement) => el.querySelector('.link-notice__text')?.textContent ?? null
  const fromGrid = async (el: HTMLElement, label: string) => {
    act(() => void el.querySelector('[aria-label="Show all open tabs"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    await act(async () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === label)?.click())
  }

  it('S3: "Save and close all tabs" saves under "New session" FIRST, then closes every tab, the blank one too, with no sheet; the sidebar shows the Sessions tab and the new row\'s name field is asked for (S1, S2)', async () => {
    const { bridge, el } = await mount(defaultAppState(), THREE)
    act(() => el.querySelector<HTMLButtonElement>('.tabbar__new')?.click()) // the blank tab
    expect(stripLabels(el)).toEqual(['a', 'b', 'c', 'New tab'])
    bridge.window.setIdentity.mockClear()
    await fromGrid(el, 'Save and close all tabs')
    expect(bridge.window.saveSession).toHaveBeenCalledExactlyOnceWith('New session')
    expect(stripLabels(el)).toEqual([]) // the blank tab too
    expect(document.querySelector('.confirm')).toBeNull()
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarLens: 'sessions' })
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(wrote([], null))
    expect(bridge.window.saveSession.mock.invocationCallOrder[0]).toBeLessThan(bridge.window.setIdentity.mock.invocationCallOrder[0])
    expect(captured.sidebar?.lens).toBe('sessions')
    expect(captured.sidebar?.sessionNameRequest).toBe('s-new')
    act(() => captured.sidebar?.onSessionNameConsumed())
    expect(captured.sidebar?.sessionNameRequest).toBeNull()
    expect(noticeText(el)).toBeNull()
  })

  it('"Save tabs as session" keeps the tabs; a refused save (S7) closes nothing and says why; "Save open tabs" with no tab saves nothing (S4); past 40 tabs a notice says so (S8)', async () => {
    const { bridge, el } = await mount(defaultAppState(), THREE)
    await fromGrid(el, 'Save tabs as session')
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    expect(captured.sidebar?.lens).toBe('sessions')

    bridge.window.saveSession.mockResolvedValueOnce(null)
    await fromGrid(el, 'Save and close all tabs')
    expect(stripLabels(el)).toEqual(['a', 'b', 'c'])
    expect(noticeText(el)).toBe("Can't save the tabs") // refused for a reason other than the cap

    act(() => captured.sidebar?.onLensChange('files'))
    for (let i = 0; i < 3; i++) act(() => [...el.querySelectorAll<HTMLButtonElement>('.tabbar__close')][0]?.click())
    expect(stripLabels(el)).toEqual([])
    bridge.window.saveSession.mockClear()
    await act(async () => captured.sidebar?.onSaveSession())
    expect(bridge.window.saveSession).not.toHaveBeenCalled()
    expect(noticeText(el)).toBe('No open tabs to save')
    expect(captured.sidebar?.lens).toBe('files')

    const many = Array.from({ length: 45 }, (_, i) => `/v/n${i}.md`)
    const second = await mount(defaultAppState(), { id: 'w1', root: '/v', file: many[0], tabs: many, sidebarLens: 'files' })
    await act(async () => captured.sidebar?.onSaveSession())
    expect(noticeText(second.el)).toBe('Saved the first 40 tabs')
    // "Save and close all tabs" past 40 tabs closes only the 40 saved ones (S8): no tab goes unsaved.
    await fromGrid(second.el, 'Save and close all tabs')
    expect(stripLabels(second.el)).toEqual(many.slice(40).map((p) => p.slice(3, -3)))
    expect(noticeText(second.el)).toBe('Saved and closed the first 40 tabs. 5 stay open')

    // S7: with 30 sessions the refusal names the cap.
    const full = { ...defaultAppState(), sessions: Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, tabs: [], roots: [], lastUsed: 0 })) }
    const third = await mount(full, THREE)
    third.bridge.window.saveSession.mockResolvedValueOnce(null)
    await fromGrid(third.el, 'Save tabs as session')
    expect(noticeText(third.el)).toBe("Can't save: 30 sessions at most")
  })

  it('a second "Save open tabs" before main answers saves nothing more', async () => {
    const { bridge } = await mount(defaultAppState(), THREE)
    let answer: (id: string | null) => void = () => undefined
    bridge.window.saveSession.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await act(async () => {
      captured.sidebar?.onSaveSession()
      captured.sidebar?.onSaveSession()
    })
    expect(bridge.window.saveSession).toHaveBeenCalledTimes(1)
    await act(async () => answer('s-new'))
    await act(async () => captured.sidebar?.onSaveSession())
    expect(bridge.window.saveSession).toHaveBeenCalledTimes(2)
  })

  it('S2: a save from the grid menu while the sidebar is hidden shows it, on the Sessions tab', async () => {
    const { bridge, el } = await mount(defaultAppState(), { ...THREE, sidebarCollapsed: true })
    await fromGrid(el, 'Save tabs as session')
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    expect(captured.sidebar?.lens).toBe('sessions')
  })

  it('"Update with open tabs" (S28, S29) is the same door with the id; with no tab it is refused with the S4 notice', async () => {
    const { bridge, el } = await mount(defaultAppState(), THREE)
    await act(async () => captured.sidebar?.onUpdateSession('s1'))
    expect(bridge.window.saveSession).toHaveBeenCalledExactlyOnceWith('', 's1')
    expect(noticeText(el)).toBeNull()
    for (let i = 0; i < 3; i++) act(() => [...el.querySelectorAll<HTMLButtonElement>('.tabbar__close')][0]?.click())
    await act(async () => captured.sidebar?.onUpdateSession('s1'))
    expect(bridge.window.saveSession).toHaveBeenCalledOnce()
    expect(noticeText(el)).toBe('No open tabs to save')
  })

  it('"Restore session" (S17, S18, S21, S20): a missing vault joins, the tabs join the end in ONE identity write, the open page opens no copy and becomes active, and one notice counts the skipped tab', async () => {
    const { bridge, el } = await mount(defaultAppState(), THREE)
    bridge.window.restoreSession.mockResolvedValueOnce({ tabs: [{ path: '/v/a.md', active: true }, { path: '/w/x.md', name: 'Ex' }], roots: ['/v', '/w'], missing: ['/v/gone.md'] })
    bridge.window.setIdentity.mockClear()
    await act(async () => captured.sidebar?.onRestoreSession('s1'))
    await act(async () => {})
    expect(bridge.window.restoreSession).toHaveBeenCalledExactlyOnceWith('s1')
    expect(storage.getRoots()).toEqual(['/v', '/w'])
    expect(stripLabels(el)).toEqual(['a', 'b', 'c', 'Ex'])
    expect(activeLabel(el)).toBe('a')
    // The vault's write, then ONE write of the strip (S27).
    expect((bridge.window.setIdentity.mock.calls as unknown as [object][]).filter(([patch]) => 'tabs' in patch)).toHaveLength(1)
    expect(noticeText(el)).toBe("1 tab did not open: the file is gone or its vault can't join")
  })
})

/**
 * Rows dragged out to Finder (YAZ-3254 D9B): Finder took copies, and App's box asks whether the vault
 * keeps them. Its own slot, not the toast's; it stays until answered.
 */
describe('App: the box after a drag out to Finder (YAZ-3254)', () => {
  const record = (path: string, links: string[] = []): IndexRecord => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const rel = path.slice('/v/'.length)
    return { path, name, basename: name.replace(/\.md$/i, ''), title: name.replace(/\.md$/i, ''), folder: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '', ext: 'md', size: 7, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links, embeds: [] }
  }
  /** A links to B; R links to Docs/N by path; B links to A, so A has a page that links to it only while B stays. */
  const records = [record('/v/A.md', ['B']), record('/v/B.md', ['A']), record('/v/R.md', ['Docs/N']), record('/v/Docs/N.md')]
  const file = (path: string): TreeNode => ({ type: 'file', name: path.slice(path.lastIndexOf('/') + 1), path, size: 1, mtime: 1, kind: 'markdown' })
  const TREE: TreeNode[] = [{ type: 'dir', name: 'Docs', path: '/v/Docs', children: [file('/v/Docs/N.md')] }, file('/v/A.md'), file('/v/B.md'), file('/v/R.md')]
  const mountVault = () =>
    mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, {}, (b) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids: true })
      b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
    })
  const draggedOut = (...paths: string[]) => act(async () => void captured.sidebar?.onDraggedOut(paths))
  const box = (el: HTMLElement) => el.querySelector('.drag-out-ask')
  const boxText = (el: HTMLElement) => el.querySelector('.drag-out-ask__text')?.textContent
  const button = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('.drag-out-ask button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)

  it('asks with the count of the pages that link to the items (S26); a later toast does not hide it (S32); ✕ closes it and changes nothing (S28)', async () => {
    const { bridge, el } = await mountVault()
    await draggedOut('/v/B.md', '/v/Docs')
    expect(boxText(el)).toBe('Finder got a copy of 1 folder and 1 file (B.md, Docs). Your vault did not change. 2 pages link to them.')
    expect(el.querySelector('.link-notice')).toBeNull() // its own slot, not the toast
    act(() => captured.sidebar?.onNotice('Copied path'))
    expect(el.querySelector('.link-notice')?.textContent).toBe('Copied path')
    expect(boxText(el)).toBe('Finder got a copy of 1 folder and 1 file (B.md, Docs). Your vault did not change. 2 pages link to them.')
    await act(async () => button(el, 'Keep in vault')?.click())
    expect(box(el)).toBeNull()
    expect(bridge.file.delete).not.toHaveBeenCalled()
  })

  it('the box offers "Keep in vault" first, then "Remove from vault", as text buttons (YAZ-5840 D2)', async () => {
    const { el } = await mountVault()
    await draggedOut('/v/R.md')
    expect([...el.querySelectorAll('.drag-out-ask button')].map((b) => b.textContent)).toEqual(['Keep in vault', 'Remove from vault'])
  })

  it('a read-only vault shows the same words as a toast that fades, with no box and no offer to remove (YAZ-5840 D3)', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, {}, (b) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records, folders: [], generatedAt: 1, ids: true })
      b.bridge.tree.mockResolvedValue({ root: '/v', tree: TREE, generatedAt: 1 })
      b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'read-only.json' ? { on: true } : null))
    })
    await draggedOut('/v/R.md')
    expect(box(el)).toBeNull()
    expect(el.querySelector('.link-notice')?.textContent).toBe('Finder got a copy of 1 file (R.md). Your vault did not change.')
    expect([...el.querySelectorAll('.corner-notices button')].map((b) => b.textContent)).not.toContain('Remove from vault')
    expect(bridge.file.delete).not.toHaveBeenCalled()
  })

  it('one item says "it"; a second drag out replaces the box (S32); an item no page links to says no count', async () => {
    const { el } = await mountVault()
    await draggedOut('/v/B.md')
    expect(boxText(el)).toBe('Finder got a copy of 1 file (B.md). Your vault did not change. 1 page links to it.')
    await draggedOut('/v/R.md')
    expect(el.querySelectorAll('.drag-out-ask')).toHaveLength(1)
    expect(boxText(el)).toBe('Finder got a copy of 1 file (R.md). Your vault did not change.')
  })

  it('"Remove from vault" sends each item to the Trash through the delete door, with no second sheet (S27)', async () => {
    const { bridge, el } = await mountVault()
    await draggedOut('/v/A.md', '/v/Docs')
    await act(async () => button(el, 'Remove from vault')?.click())
    expect(bridge.file.delete.mock.calls.map(([req]) => req)).toEqual([{ path: '/v/A.md' }, { path: '/v/Docs' }])
    expect(el.querySelector('.confirm')).toBeNull()
    expect(box(el)).toBeNull()
  })

  it('"Remove from vault" of many items plays ONE trash sound; one where every item fails plays none (YAZ-3267 D15, S55, S56)', async () => {
    const { bridge, el } = await mountVault()
    await draggedOut('/v/A.md', '/v/Docs')
    await act(async () => button(el, 'Remove from vault')?.click())
    expect(bridge.file.delete).toHaveBeenCalledTimes(2)
    expect(bridge.app.sound.mock.calls).toEqual([['trash']])
    bridge.file.delete.mockRejectedValue({ code: 'IO_ERROR', message: 'trash failed', path: '/v/A.md' })
    await draggedOut('/v/A.md', '/v/B.md')
    await act(async () => button(el, 'Remove from vault')?.click())
    expect(bridge.file.delete).toHaveBeenCalledTimes(4)
    expect(bridge.app.sound).toHaveBeenCalledTimes(1)
    // "Keep in vault" trashes nothing and plays nothing.
    await draggedOut('/v/A.md')
    await act(async () => button(el, 'Keep in vault')?.click())
    expect(bridge.app.sound).toHaveBeenCalledTimes(1)
  })

  it('"Remove from vault" checks the items again at the click: one gone since the box showed is skipped (audit 7)', async () => {
    const { bridge, el } = await mountVault()
    await draggedOut('/v/A.md', '/v/B.md')
    bridge.tree.mockResolvedValue({ root: '/v', tree: TREE.filter((node) => node.path !== '/v/B.md'), generatedAt: 2 })
    await act(async () => button(el, 'Remove from vault')?.click())
    expect(bridge.file.delete.mock.calls.map(([req]) => req)).toEqual([{ path: '/v/A.md' }])
  })

  it('the box is an alert dialog named by its question; Esc closes it and keeps the items; a change of the window\u2019s vaults closes it (audit 7, 20)', async () => {
    const { bridge, el, emitFileRenamed } = await mountVault()
    await draggedOut('/v/A.md')
    // The box waits for the link count; a slow CI runner can take a few more ticks to show it.
    await vi.waitFor(() => expect(box(el)).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    expect(box(el)?.getAttribute('role')).toBe('alertdialog')
    expect(el.querySelector(`#${box(el)?.getAttribute('aria-labelledby')}`)?.textContent).toBe('Finder got a copy of 1 file (A.md). Your vault did not change. 1 page links to it.')
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(box(el)).toBeNull()
    expect(bridge.file.delete).not.toHaveBeenCalled()
    await draggedOut('/v/A.md')
    await act(async () => emitFileRenamed('/v', '/w', 'dir'))
    expect(box(el)).toBeNull()
  })

  it('a drop of files anywhere in the window tells main their paths, so the window they came from asks nothing (YAZ-3263); a drop with no files tells nothing', async () => {
    const { bridge } = await mountVault()
    const drop = (files: File[] | null) => {
      const event = new Event('drop', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: files === null ? null : { files, types: ['Files'] } })
      act(() => void document.body.dispatchEvent(event))
    }
    drop([new File(['a'], 'A.md'), new File(['b'], 'B.md')])
    expect(bridge.file.droppedHere).toHaveBeenLastCalledWith({ paths: ['/Users/yasin/Downloads/A.md', '/Users/yasin/Downloads/B.md'] })
    // Counted from here: an App an earlier test left mounted shares `window` and the bridge.
    const told = bridge.file.droppedHere.mock.calls.length
    drop([])
    drop(null)
    expect(bridge.file.droppedHere).toHaveBeenCalledTimes(told)
  })

  it('main says the drag landed in another window of the app: the box of that drag closes, or never shows when the word comes during its read; a box of other items stays (YAZ-3263)', async () => {
    const { el, emitDragLanded } = await mountVault()
    await draggedOut('/v/A.md')
    // The box waits for the link count; a slow CI runner can take a few more ticks to show it (as in the alert dialog test).
    await vi.waitFor(() => expect(box(el)).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    act(() => emitDragLanded(['/v/B.md']))
    expect(boxText(el)).toBe('Finder got a copy of 1 file (A.md). Your vault did not change. 1 page links to it.')
    act(() => emitDragLanded(['/v/A.md']))
    expect(box(el)).toBeNull()
    // The word comes while the box reads the trees: it never shows.
    await act(async () => {
      captured.sidebar?.onDraggedOut(['/v/B.md', '/v/R.md'])
      emitDragLanded(['/v/B.md', '/v/R.md'])
    })
    expect(box(el)).toBeNull()
  })

  it('an item that is gone before the box shows is left out; with none left there is no box (S31)', async () => {
    const { el } = await mountVault()
    await draggedOut('/v/gone.md', '/v/A.md')
    await vi.waitFor(() => expect(box(el)).not.toBeNull(), { timeout: SLOW_RUNNER_MS })
    expect(boxText(el)).toBe('Finder got a copy of 1 file (A.md). Your vault did not change. 1 page links to it.')
    await act(async () => button(el, 'Keep in vault')?.click())
    await draggedOut('/v/gone.md')
    expect(box(el)).toBeNull()
  })
})

describe('App Files window (YAZ-3357)', () => {
  const entry = (over: Partial<WindowEntry> & Pick<WindowEntry, 'id' | 'root'>): WindowEntry => ({ roots: over.root === null ? [] : [over.root], file: null, tabs: [], rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files', bounds: { x: 0, y: 0, width: 800, height: 600 }, ...over })
  const FILES = { id: 'f', root: '/v', file: null, tabs: [], kind: 'files' as const }
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
  /** The popup cannot be made in jsdom: the overlay fallback stands in (D9). */
  const noPopup = () => vi.spyOn(window, 'open').mockReturnValue(null)
  /** The sidebar's props once App renders it as a Files window's (it hands `onShowAllTabs`): a slow CI runner can read an earlier render. */
  const filesSidebar = async () => {
    await vi.waitFor(() => expect(captured.sidebar?.onShowAllTabs).toBeDefined(), { timeout: SLOW_RUNNER_MS })
    return captured.sidebar!
  }

  it('D1, D2, D4, D7, D8: only the sidebar — no strip, no right panel, no resize edge; its rows open through main, a click previews, Enter and a double click keep, ⌘-click opens in the background', async () => {
    noPopup()
    const state = { ...defaultAppState(), windows: [entry({ ...FILES }), entry({ id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })] }
    const { bridge, el } = await mount(state, FILES)
    expect(el.querySelector('.app--files [data-sidebar]')).not.toBeNull()
    expect(el.querySelector('.tabbar')).toBeNull()
    expect(el.querySelector('.sidebar-resize, .right-panel-reopen, [data-start-page]')).toBeNull()
    expect(document.title).toBe('Files — v')
    const sidebar = await filesSidebar()
    expect(sidebar.onSaveSession).toBeUndefined()
    expect(sidebar.onUpdateSession).toBeUndefined()
    expect(sidebar.previewFloat).toBe('overlay')
    act(() => sidebar.onOpenFile('/v/a.md'))
    act(() => sidebar.onKeepFile('/v/b.md'))
    act(() => sidebar.onOpenFileBackground('/v/c.md'))
    // Enter on a row opens during the Enter key press (bug YAZ-3399: no `window.event`): it keeps the tab.
    const onEnter = (): void => sidebar.onOpenFile('/v/d.md')
    window.addEventListener('keydown', onEnter)
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
    window.removeEventListener('keydown', onEnter)
    act(() => sidebar.onInbox('/v'))
    expect(bridge.window.openFromFiles.mock.calls.map(([action]) => action)).toEqual([
      { kind: 'open', path: '/v/a.md', how: 'preview' },
      { kind: 'open', path: '/v/b.md', how: 'keep' },
      { kind: 'open', path: '/v/c.md', how: 'background', copy: true },
      { kind: 'open', path: '/v/d.md', how: 'keep' },
      { kind: 'inbox', root: '/v' },
    ])
    // Nothing opened here: the Files window stores no tab.
    expect(tabNames(el)).toEqual([])
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith(expect.objectContaining({ tabs: expect.arrayContaining(['/v/a.md']) }))
  })

  it('YAZ-3776: the daily page button in a Files window asks main too: ⌘-click for a background tab with no copy (D2, YAZ-3943 5B), a click as a row click', async () => {
    noPopup()
    const daily = dailyPageName(DEFAULT_SETTINGS.dailyPageFormat, new Date()).trim()
    const state = { ...defaultAppState(), settings: { ...DEFAULT_SETTINGS, dailyPages: true, dailyPageFolder: 'Daily' }, windows: [entry({ ...FILES }), entry({ id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })] }
    const { bridge } = await mount(state, FILES, { [`/v/Daily/${daily}.md`]: { content: '', mtime: 1 } }, (b) => {
      b.bridge.index.mockImplementation(async (root: string) => ({ root, records: [], folders: [], generatedAt: 1, ids: false }))
      b.bridge.tree.mockImplementation(async (root: string) => ({ root, tree: [{ type: 'dir', name: 'Daily', path: '/v/Daily', children: [{ type: 'file', name: `${daily}.md`, path: `/v/Daily/${daily}.md`, size: 1, mtime: 1, kind: 'markdown' }] }], generatedAt: 1 }))
    })
    const sidebar = await filesSidebar()
    // The page is on disk but not in the (empty) index, so main is asked: it finds it on disk, and it opens.
    act(() => sidebar.onOpenDailyPage?.(true))
    await vi.waitFor(() => expect(bridge.window.openFromFiles).toHaveBeenCalledTimes(1), { timeout: SLOW_RUNNER_MS })
    act(() => sidebar.onOpenDailyPage?.(false))
    await vi.waitFor(() => expect(bridge.window.openFromFiles).toHaveBeenCalledTimes(2), { timeout: SLOW_RUNNER_MS })
    expect(bridge.window.openFromFiles.mock.calls.map(([action]) => action)).toEqual([
      { kind: 'open', path: `/v/Daily/${daily}.md`, how: 'background' },
      { kind: 'open', path: `/v/Daily/${daily}.md`, how: 'preview' },
    ])
  })

  it('D13: a Files window hands its sidebar "Make full window", which asks main; a full window hands none', async () => {
    noPopup()
    const { bridge } = await mount({ ...defaultAppState(), windows: [entry({ ...FILES })] }, FILES)
    const toNormal = (await filesSidebar()).onToNormalWindow!
    act(() => toNormal())
    await act(async () => {})
    expect(bridge.window.filesToNormal).toHaveBeenCalledTimes(1)
  })

  it('YAZ-3389 D13, YAZ-6490: the sidebar zoom is the window\'s own — an unclaimed ⌘+ / ⌘0 and the footer write `window:set-identity`, never the shared settings', async () => {
    const { bridge, emitZoom } = await mount({ ...defaultAppState(), windows: [entry({ ...FILES, zoom: 150 })] }, { ...FILES, zoom: 150 })
    expect((await filesSidebar()).sidebarZoom).toBe(150)
    act(() => emitZoom(1))
    expect(captured.sidebar!.sidebarZoom).toBe(200)
    // At the wall nothing is written; the footer's value and ⌘0 are the window's too.
    act(() => emitZoom(1))
    act(() => captured.sidebar!.onSidebarZoom!(125))
    act(() => emitZoom(0))
    expect(bridge.window.setIdentity.mock.calls.filter(([p]) => 'zoom' in p)).toEqual([[{ zoom: 200 }], [{ zoom: 125 }], [{ zoom: 100 }]])
    expect(captured.sidebar!.sidebarZoom).toBe(100)
    expect(bridge.state.setSettings).not.toHaveBeenCalled()
  })

  it('D3, D8: "Show all tabs" opens the board right of the sidebar and main makes the window wide; again closes it and main makes it narrow; ⌘B never hides the sidebar; ⌘T asks for a new window', async () => {
    noPopup()
    const { bridge, el, emitNewTab } = await mount({ ...defaultAppState(), windows: [entry({ ...FILES })] }, FILES)
    await filesSidebar()
    act(() => captured.sidebar!.onShowAllTabs!())
    expect(bridge.window.filesWide.mock.calls).toEqual([[true]])
    // Not in the narrow window (D10): the sidebar keeps its width, and the board waits for the wide one.
    expect(el.querySelector('.app--files-board')).not.toBeNull()
    expect(el.querySelector('.taboverview')).toBeNull()
    await act(async () => {})
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(el.querySelector('.app--files-board .workspace .taboverview')).not.toBeNull()
    // The board has no switch: it always shows every window.
    expect(el.textContent).not.toContain('Show all windows')
    // The button again (or ⌘⇧M) closes it — and the board stays, the sidebar unstretched, until the window is narrow again.
    act(() => captured.sidebar!.onShowAllTabs!())
    expect(bridge.window.filesWide.mock.calls).toEqual([[true], [false]])
    expect(el.querySelector('.app--files-board .taboverview')).not.toBeNull()
    await act(async () => {})
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(el.querySelector('.taboverview')).toBeNull()
    expect(el.querySelector('.app--files-board')).toBeNull()
    act(() => void el.querySelector('.app')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true, cancelable: true })))
    expect(el.querySelector('[data-sidebar]')).not.toBeNull()
    act(() => emitNewTab())
    await act(async () => {})
    expect(bridge.window.duplicate).toHaveBeenCalledTimes(1)
  })

  it('D2: a full window runs a Files window\'s actions with its own doors — keep, background, history and a session', async () => {
    const { el, emitFromFiles, bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    act(() => emitFromFiles({ kind: 'open', path: '/v/b.md', how: 'keep' }))
    expect(tabNames(el)).toEqual(['a', 'b'])
    expect(el.querySelector('.tabbar [role="tab"][aria-selected="true"]')?.textContent).toBe('b')
    act(() => emitFromFiles({ kind: 'open', path: '/v/c.md', how: 'background' }))
    expect(tabNames(el)).toEqual(['a', 'b', 'c'])
    expect(el.querySelector('.tabbar [role="tab"][aria-selected="true"]')?.textContent).toBe('b')
    // YAZ-3943 5B: an open page again — the daily page's open (no `copy`) adds nothing, a ⌘-click's (`copy`) a copy
    act(() => emitFromFiles({ kind: 'open', path: '/v/c.md', how: 'background' }))
    expect(tabNames(el)).toEqual(['a', 'b', 'c'])
    act(() => emitFromFiles({ kind: 'open', path: '/v/c.md', how: 'background', copy: true }))
    expect(tabNames(el)).toEqual(['a', 'b', 'c', 'c'])
    expect(el.querySelector('.tabbar [role="tab"][aria-selected="true"]')?.textContent).toBe('b')
    // History opens this window's history panel on the page; a session restores through this window's own door.
    act(() => emitFromFiles({ kind: 'history', path: '/v/b.md' }))
    // The panel is a lazy chunk: it asks for the page's versions once it has loaded.
    await vi.waitFor(() => expect(bridge.github.history).toHaveBeenCalled())
    expect(JSON.stringify(bridge.github.history.mock.calls[0])).toContain('/v/b.md')
    act(() => emitFromFiles({ kind: 'session', id: 's1' }))
    await act(async () => {})
    expect(bridge.window.restoreSession).toHaveBeenCalledWith('s1')
  })
})

describe('App tab sleep (YAZ-3737 5A, S18; 5B D11, S7)', () => {
  const rightClick = (target: Element | undefined) =>
    act(() => void target?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  const tabEl = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`.tabbar__tab[data-tab="${id}"]`)!
  const layer = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`.tabstack__layer[data-tab="${id}"]`)
  const wait = (ms: number) => act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
  afterEach(() => history.replaceState(null, '', location.pathname))

  it('a tab unseen for the sleep time loses its editor and wears the zzz mark; Duplicate gives the view it slept with (S18); a hover wakes it behind on that view, and a click shows it', async () => {
    // The perf harness's clock (1 s), so the test waits seconds, not minutes.
    history.replaceState(null, '', '?sleepSeconds=1')
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] })
    const [a, b] = [...el.querySelectorAll<HTMLElement>('.tabbar__tab')].map((t) => t.dataset.tab!)
    act(() => tabEl(el, b).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    const scroller = document.createElement('div')
    scroller.className = 'editor-host'
    layer(el, b)!.appendChild(scroller)
    const view: PageView = { scrollTop: 640, zoomKey: null, folds: ['f:0'], magnification: 110, selection: { anchor: 5, head: 5 } }
    const off = registerPageView(scroller, () => view)
    act(() => tabEl(el, a).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    await wait(3500)
    off()
    expect(layer(el, b)).toBeNull()
    expect(tabEl(el, b).querySelector('.tabbar__asleep')).not.toBeNull()
    expect(tabEl(el, a).querySelector('.tabbar__asleep')).toBeNull()
    // S18: a copy of the sleeping tab starts where it slept.
    captured.editors = []
    rightClick(tabEl(el, b))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((item) => item.textContent === 'Duplicate tab')!.click())
    expect(captured.editors.find((e) => e.startView !== undefined)).toMatchObject({ path: '/v/b.md', startView: view })
    const copy = el.querySelector<HTMLElement>('.tabbar__tab:has([aria-selected="true"])')!.dataset.tab!
    // S7: a hover wakes it behind the copy on show, on the same view; the copy stays in front.
    captured.editors = []
    act(() => void tabEl(el, b).dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
    await wait(250)
    expect(layer(el, b)?.classList.contains('tabstack__layer--hidden')).toBe(true)
    expect(captured.editors.find((e) => e.startView !== undefined)).toMatchObject({ path: '/v/b.md', startView: view })
    expect(el.querySelector<HTMLElement>('.tabbar__tab:has([aria-selected="true"])')!.dataset.tab).toBe(copy)
    expect(tabEl(el, b).querySelector('.tabbar__asleep')).toBeNull()
    // The click shows the editor that is there already.
    act(() => tabEl(el, b).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    expect(layer(el, b)?.classList.contains('tabstack__layer--hidden')).toBe(false)
  }, 15_000)

  it('the memory reload (YAZ-3737 D4): main\'s views ask gets every tab in strip order, a sleeping tab with the view it slept with; the tabs ask (YAZ-3946) gets each one\'s title and state', async () => {
    history.replaceState(null, '', '?sleepSeconds=1')
    const title = { path: '/v/a.md', name: 'a.md', basename: 'a', title: 'Start here', folder: '', ext: 'md', size: 7, ctime: 1, mtime: 100, properties: {}, aliases: [], tags: [], links: [], embeds: [] }
    const { el, askViews, askTabs } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'] }, {}, (b) => {
      b.bridge.index.mockResolvedValue({ root: '/v', records: [title], folders: [], generatedAt: 1, ids: true })
    })
    const [a, b] = [...el.querySelectorAll<HTMLElement>('.tabbar__tab')].map((t) => t.dataset.tab!)
    act(() => tabEl(el, b).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    const scroller = document.createElement('div')
    scroller.className = 'editor-host'
    layer(el, b)!.appendChild(scroller)
    const view: PageView = { scrollTop: 640, zoomKey: null, folds: [], magnification: 100, selection: { anchor: 9, head: 9 } }
    const off = registerPageView(scroller, () => view)
    act(() => tabEl(el, a).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    await wait(3500)
    off()
    expect(tabEl(el, b).querySelector('.tabbar__asleep')).not.toBeNull()
    // `a` shows but answers no view here, and `c` was never opened.
    expect(askViews()).toEqual([null, { path: '/v/b.md', view }, null])
    // The tab bar's titles, not file names; `b` was last seen when `a` came back to the front; `c` holds no stamp.
    expect(el.querySelector('.tabbar__tab')!.textContent).toContain('Start here')
    expect(askTabs()!.map(({ path, title, state, sleepsAt }) => [path, title, state, sleepsAt])).toEqual([
      ['/v/a.md', 'Start here', 'shown', null],
      ['/v/b.md', 'b', 'asleep', null],
      ['/v/c.md', 'c', 'unloaded', null], // YAZ-3958: never opened, so no editor
    ])
    expect(askTabs()!.map((t) => typeof t.lastSeen)).toEqual(['object', 'number', 'object'])
  }, 15_000)

  it('S18: Move to new window, Move to ▸ and a tear-off of a sleeping tab carry the view it slept with', async () => {
    history.replaceState(null, '', '?sleepSeconds=1')
    const win = (id: string, file: string, tabs: string[]): WindowEntry => ({ id, root: '/v', roots: ['/v'], file, tabs, rightPanel: defaultRightPanelIdentity(), sidebarCollapsed: false, sidebarLens: 'files', bounds: { x: 0, y: 0, width: 800, height: 600 } })
    const W1 = { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md', '/v/d.md'] }
    const { bridge, el } = await mount({ ...defaultAppState(), windows: [win('w1', W1.file, W1.tabs), win('w2', '/v/x.md', ['/v/x.md', '/v/y.md'])] }, W1)
    const [a, b, c, d] = [...el.querySelectorAll<HTMLElement>('.tabbar__tab')].map((t) => t.dataset.tab!)
    const views = new Map<string, PageView>()
    const offs: Array<() => void> = []
    for (const [i, id] of [b, c, d].entries()) {
      act(() => tabEl(el, id).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
      const scroller = document.createElement('div')
      scroller.className = 'editor-host'
      layer(el, id)!.appendChild(scroller)
      const view: PageView = { scrollTop: 100 * (i + 1), zoomKey: null, folds: [], magnification: 100 }
      views.set(id, view)
      offs.push(registerPageView(scroller, () => view))
    }
    act(() => tabEl(el, a).querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    await wait(3500)
    offs.forEach((off) => off())
    for (const id of [b, c, d]) expect(layer(el, id)).toBeNull()
    const menuItem = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((item) => item.textContent === label)
    // Move to new window.
    rightClick(tabEl(el, b))
    await act(async () => menuItem('Move to new window')!.click())
    await vi.waitFor(() => expect(bridge.window.popOut).toHaveBeenCalledExactlyOnceWith('/v/b.md', expect.objectContaining({ view: views.get(b) })))
    // Move to ▸ the other window.
    rightClick(tabEl(el, c))
    act(() => menuItem('Move to')!.click())
    await act(async () => menuItem('x + 1 more tab')!.click())
    await vi.waitFor(() => expect(bridge.window.moveTo).toHaveBeenCalledExactlyOnceWith('w2', '/v/c.md', expect.objectContaining({ view: views.get(c) })))
    // A tear-off: let go off every window.
    const drop = new MouseEvent('dragend', { bubbles: true, cancelable: true, screenX: 900, screenY: 300 })
    Object.defineProperty(drop, 'dataTransfer', { value: { dropEffect: 'none', types: [] } })
    await act(async () => void tabEl(el, d).dispatchEvent(drop))
    await vi.waitFor(() => expect(bridge.window.tearOff).toHaveBeenCalledExactlyOnceWith('/v/d.md', expect.objectContaining({ view: views.get(d) }), { x: 900, y: 300 }, false))
  }, 15_000)
})

describe('App after a memory reload (YAZ-3737 D4, D12)', () => {
  const view = (scrollTop: number): PageView => ({ scrollTop, zoomKey: null, folds: [], magnification: 100 })
  const NOTICE = 'This window reloaded to free memory (it was 1.7 GB). Your tabs and typing are kept. Undo and Back start fresh.'
  const click = (el: HTMLElement, i: number) => act(() => el.querySelectorAll<HTMLElement>('.tabbar__tab')[i].querySelector<HTMLButtonElement>('[role="tab"]')!.click())

  it('each restored tab starts on the view of its place in the strip (copies too, a moved place gets none); the notice shows once', async () => {
    const tabStrip = [{ path: '/v/a.md', active: true as const }, { path: '/v/b.md' }, { path: '/v/b.md' }, { path: '/v/c.md' }]
    const reloadViews = [{ path: '/v/a.md', view: view(10) }, { path: '/v/b.md', view: view(20) }, { path: '/v/b.md', view: view(30) }, { path: '/v/d.md', view: view(40) }]
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], tabStrip, reloadViews, reloadedAtMb: 1740 })
    for (const i of [1, 2, 3]) click(el, i)
    const started = (path: string) => captured.editors.filter((e) => e.path === path && e.startView !== undefined).map((e) => e.startView!.scrollTop)
    expect(started('/v/a.md')).toContain(10)
    expect(new Set(started('/v/b.md'))).toEqual(new Set([20, 30]))
    expect(started('/v/c.md')).toEqual([]) // its place held another file's view
    expect(el.textContent!.split(NOTICE)).toHaveLength(2)
  })

  it('a reload with no size from main (⌘R, or any later identity) shows no notice', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    expect(el.textContent).not.toContain('This window reloaded')
  })
})

describe('a ghost of a focus folder (YAZ-4460 F6; YAZ-4477; updated YAZ-6786 D3)', () => {
  // The sidebar's FocusFolderList hands a ghost's click to `onAddVaultFor` (FocusFolderList.test.tsx); this is App's half.
  // D3: routes directly to target vault's Vault App Shim / window via `link.openPathInVault` instead of prompting "Add vault to this window?".
  it('a ghost of a vault this Mac knows routes via link.openPathInVault with no add-vault modal; one of an unknown vault shows a notice', async () => {
    const { bridge, el } = await mount({ ...defaultAppState(), recents: [recent('/v', 2), recent('/o', 1)] }, { id: 'w1', root: '/v', file: null, tabs: [] })
    const sidebar = captured.sidebar as unknown as { onAddVaultFor?: (vault: string, rel: string) => void }
    await act(async () => sidebar.onAddVaultFor?.('o', 's.md'))
    expect(el.querySelector('#confirm-add-vault-for-link-text')).toBeNull()
    expect(bridge.link.openPathInVault).toHaveBeenCalledExactlyOnceWith({ path: '/o/s.md', rootOverride: '/o' })
    await act(async () => sidebar.onAddVaultFor?.('zz', 'q.md'))
    expect(el.querySelector('#confirm-add-vault-for-link-text')).toBeNull()
    expect(el.querySelector('.link-notice')?.textContent).toContain('This item is in the vault "zz", which this Mac does not know. Open that folder first.')
  })
})

describe('portable Docs links in App (YAZ-6786 D2, D5B)', () => {
  it('⌥⇧⌘C copies a portable Docs link for the active file via bridge.link.copy', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', metaKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    expect(bridge.link.copy).toHaveBeenCalledExactlyOnceWith({ path: '/v/a.md' })
    expect(el.querySelector('.link-notice')?.textContent).toContain('Copied link')
  })

  it('onOpenLanding opens an inline drawing tab when drawingIndex is set, and onRecovery mounts DocsLinkRecoverySheet', async () => {
    const { emitLinkOpenFile, emitRecovery, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] })
    await act(async () => {
      emitLinkOpenFile({ path: '/v/a.md', drawingIndex: 1 })
    })
    expect(el.querySelectorAll('[role="tab"]').length).toBeGreaterThanOrEqual(2)

    await act(async () => {
      emitRecovery({
        kind: 'missing-vault',
        url: 'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-12',
        target: { vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'OPS-12' } },
        vaultLabel: 'ops',
        repo: 'demandkit/ops',
        itemLabel: 'OPS-12',
      })
    })
    expect(el.querySelector('#docs-link-recovery-text')?.textContent).toContain('Vault ops is not open in Yaseen Docs on this Mac.')
  })
})

describe('App CLI navigation acknowledgement (YAZ-4502)', () => {
  it('opens the requested page and sidebar before replying', async () => {
    const path = '/v/Mochi.md'
    const { bridge, emitAutomation } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true }, { [path]: { content: 'Mochi', mtime: 1 } })
    await act(async () => emitAutomation({ id: 'nav-1', action: 'navigate', target: { path, sidebar: 'favorites', reveal: false } }))
    await vi.waitFor(() => expect(bridge.automation.reply).toHaveBeenCalledTimes(1))
    expect(captured.sidebar?.lens).toBe('favorites')
    expect(captured.sidebar?.activeFile).toBe(path)
    expect(bridge.automation.reply).toHaveBeenCalledExactlyOnceWith({ id: 'nav-1', ok: true, value: expect.objectContaining({ path, sidebar: 'favorites', sidebarCollapsed: false, acknowledged: true }) })
  })
  it('waits for a view the saved file holds until the page has indexed it, then selects it (YAZ-4518)', async () => {
    // The Editor mock renders a real FolderView at this one path.
    const path = '/v/Automation Folder'
    const folderRecord = (views: unknown[]): IndexRecord => ({ path: `${path}/.folder.md`, name: '.folder.md', basename: '.folder', title: 'Automation Folder', folder: 'Automation Folder', ext: 'md', size: 7, ctime: 1, mtime: 2, properties: { folder_settings: { views } }, aliases: [], tags: [], links: [], embeds: [] })
    const { bridge, el, emitAutomation } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: path, tabs: [path], sidebarCollapsed: true }, {}, (b) => {
      b.bridge.tree.mockResolvedValue({ root: '/v', tree: [{ type: 'dir', path, name: 'Automation Folder', children: [] }], generatedAt: 1 })
    })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    await act(async () => {})
    expect([...el.querySelectorAll('.view-tab__btn')].map((node) => node.textContent)).toEqual(['Table', 'Board'])
    await act(async () => { emitAutomation({ id: 'nav-later', action: 'navigate', target: { path, view: 'Later' } }) })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
    await act(async () => {})
    expect(JSON.stringify(bridge.automation.reply.mock.calls)).not.toContain('nav-later')
    // The saved view reaches the page through the index, as any outside edit does.
    bridge.index.mockResolvedValue({ root: '/v', records: [], folders: [folderRecord([{ type: 'table', name: 'Table' }, { type: 'list', name: 'Later' }])], generatedAt: 2, ids: true })
    const listeners = bridge.watch.mock.calls.flatMap(([root, listener]) => (root === '/v' && typeof listener === 'function' ? [listener as (event: unknown) => void] : []))
    await act(async () => { listeners.forEach((listener) => listener({ type: 'change', path: `${path}/.folder.md` })); await new Promise((resolve) => setTimeout(resolve, 400)) })
    await act(async () => {})
    expect(bridge.automation.reply).toHaveBeenCalledWith({ id: 'nav-later', ok: true, value: expect.objectContaining({ path, acknowledged: true }) })
    expect(el.querySelector('.view-tab__btn[aria-selected="true"]')?.textContent).toBe('Later')
  })
  it('picks a folder view by the one shared rule: of "Table" and "table", each name selects its own view (YAZ-4527 P9)', async () => {
    const path = '/v/Automation Folder'
    const views = [{ type: 'table', name: 'Table' }, { type: 'list', name: 'table' }]
    const folder: IndexRecord = { path: `${path}/.folder.md`, name: '.folder.md', basename: '.folder', title: 'Automation Folder', folder: 'Automation Folder', ext: 'md', size: 7, ctime: 1, mtime: 2, properties: { folder_settings: { views } }, aliases: [], tags: [], links: [], embeds: [] }
    const { bridge, el, emitAutomation } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: path, tabs: [path], sidebarCollapsed: true }, {}, (b) => {
      b.bridge.tree.mockResolvedValue({ root: '/v', tree: [{ type: 'dir', path, name: 'Automation Folder', children: [] }], generatedAt: 1 })
      b.bridge.index.mockResolvedValue({ root: '/v', records: [], folders: [folder], generatedAt: 1, ids: true })
    })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    await act(async () => {})
    expect([...el.querySelectorAll('.view-tab__btn')].map((node) => node.textContent)).toEqual(['Table', 'table'])
    for (const name of ['table', 'Table']) {
      await act(async () => { emitAutomation({ id: `nav-${name}`, action: 'navigate', target: { path, view: name } }); await new Promise((resolve) => setTimeout(resolve, 50)) })
      expect(bridge.automation.reply).toHaveBeenLastCalledWith({ id: `nav-${name}`, ok: true, value: expect.objectContaining({ path, acknowledged: true }) })
      expect(el.querySelector('.view-tab__btn[aria-selected="true"]')?.textContent).toBe(name)
    }
  })
  it('preserves the hidden sidebar when only a page was requested', async () => {
    const path = '/v/Journal.md'
    const { bridge, el, emitAutomation } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true }, { [path]: { content: 'Journal', mtime: 1 } })
    await act(async () => emitAutomation({ id: 'nav-2', action: 'navigate', target: { path } }))
    expect(visibleSidebar(el)).toBeNull()
    expect(bridge.automation.reply).toHaveBeenCalledWith({ id: 'nav-2', ok: true, value: expect.objectContaining({ path, sidebarCollapsed: true }) })
  })
  it('tells main the window is ready for navigation once it mounts', async () => {
    const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] })
    expect(bridge.automation.ready).toHaveBeenCalledWith(true)
  })
  it('transient read-only window locks the vault immediately and never writes people.json or read-only.json', async () => {
    const appState = { ...defaultAppState(), settings: { ...defaultAppState().settings, profile: { name: 'Yasin', handle: 'yasin', picture: null } } }
    const { bridge } = await mount(appState, { id: 'w1', root: '/v', file: '/v/Note.md', tabs: ['/v/Note.md'], readOnly: true }, { '/v/Note.md': { content: 'Hello', mtime: 1 } }, (b) => {
      b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === 'people.json' ? { yasin: { name: 'Old Name', handle: 'yasin' } } : null))
    })
    await act(async () => {})
    expect(captured.sidebar?.vaults[0]?.readOnly).toBe(true)
    expect(captured.editors.at(-1)?.vaultReadOnly).toBe(true)
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
  })
  it('opens text files via openCodeAt when target.line is provided', async () => {
    const path = '/v/index.ts'
    const openCodeAtMock = vi.mocked(openCodeAt)
    openCodeAtMock.mockClear()
    const { bridge, emitAutomation } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, { [path]: { content: 'const x = 1\n', mtime: 1 } })
    await act(async () => emitAutomation({ id: 'nav-code-line', action: 'navigate', target: { path, line: 42 } }))
    expect(openCodeAtMock).toHaveBeenCalledWith(path, { lineNumber: 42, column: 1 }, expect.any(Function))
    expect(bridge.automation.reply).toHaveBeenCalledWith({ id: 'nav-code-line', ok: true, value: expect.objectContaining({ path, acknowledged: true }) })
  })
  it('jumps to the requested line in a markdown editor when target.line is provided', async () => {
    const path = '/v/Notes.md'
    const { bridge, emitAutomation } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [] }, { [path]: { content: '# Title\n\nLine three\n', mtime: 1 } })
    await act(async () => emitAutomation({ id: 'nav-md-line', action: 'navigate', target: { path, line: 3 } }))
    expect(captured.jumpedLines).toEqual([{ path, line: 3 }])
    expect(bridge.automation.reply).toHaveBeenCalledWith({ id: 'nav-md-line', ok: true, value: expect.objectContaining({ path, acknowledged: true }) })
  })
})

/**
 * THE CARD SKILL IN THE SIDEBAR (YAZ-5108), one test per row of the issue's table: the app's copy is one more vault of
 * the window — last, `app: true` — while the switch says Show and a vault has reviews on. It never joins the window's
 * own vaults (`setIdentity` roots), Recent vaults, or the 8-vault count. Made-up paths only.
 */
describe('App: the card skill in the sidebar (YAZ-5108)', () => {
  const SKILL = '/demo-profile/card-skill'
  const START = `${SKILL}/Start here.md`
  const skillOn = (settings: Partial<AppState['settings']> = {}): AppState => ({ ...defaultAppState(), settings: { ...defaultAppState().settings, cardSkillInSidebar: true, ...settings } })
  const reviews = (on: boolean) => (b: ReturnType<typeof installBridge>) => b.bridge.vaultConfig.read.mockImplementation(async (root?: string, name?: string) => (name === VAULT_SETTINGS_FILE ? { version: 1, review: { enabled: root === SKILL ? false : on } } : name === 'read-only.json' && root === SKILL ? { on: true } : null))
  const shown = () => captured.sidebar?.vaults.map((vault) => [vault.root, vault.app === true]) ?? []
  const rootsWritten = (bridge: ReturnType<typeof installBridge>['bridge']) => (bridge.window.setIdentity.mock.calls as unknown as [{ roots?: string[] }][]).flatMap(([patch]) => patch.roots ?? [])

  it('reviews off in this vault: no "Card skill" row', async () => {
    await mount(skillOn(), { id: 'w1', root: '/v', file: null, tabs: [], cardSkill: SKILL }, {}, reviews(false))
    expect(shown()).toEqual([['/v', false]])
  })

  it('reviews on, switch on Show: the row shows at the bottom, closed, and the window\'s own vaults stay as they are', async () => {
    const { bridge } = await mount(skillOn(), { id: 'w1', root: '/v', file: null, tabs: [], cardSkill: SKILL }, {}, reviews(true))
    expect(shown()).toEqual([['/v', false], [SKILL, true]])
    expect(captured.sidebar?.vaults.at(-1)).toMatchObject({ name: 'Card skill', review: false, readOnly: true })
    expect(captured.sidebar?.closedVaults).toContain(SKILL)
    expect(storage.getRoots()).toEqual(['/v'])
    expect(rootsWritten(bridge)).not.toContain(SKILL)
    expect((bridge.state.pushRecent.mock.calls as unknown as [string][]).map(([path]) => path)).not.toContain(SKILL)
    expect(storage.listVaults().map((v) => v.path)).not.toContain(SKILL)
  })

  it('a window with two vaults: their rows as today, then "Card skill" last; a reorder never stores it', async () => {
    const { bridge } = await mount(skillOn(), { id: 'w1', root: '/a', roots: ['/a', '/b'], file: null, tabs: [], cardSkill: SKILL }, {}, reviews(true))
    expect(shown()).toEqual([['/a', false], ['/b', false], [SKILL, true]])
    act(() => captured.sidebar?.onReorderVaults(['/b', SKILL, '/a']))
    expect(storage.getRoots()).toEqual(['/b', '/a'])
    expect(rootsWritten(bridge)).not.toContain(SKILL)
  })

  it('Hide from the right-click menu: the row goes, its tabs close, the switch is Hide, and the notice says where it is; "Open Settings" opens Review with the switch', async () => {
    const { bridge, el } = await mount(skillOn(), { id: 'w1', root: '/v', file: START, tabs: ['/v/a.md', START], cardSkill: SKILL }, {}, reviews(true))
    expect(captured.editors.some((e) => e.path === START && e.root === SKILL)).toBe(true)
    await act(async () => captured.sidebar?.onHideCardSkill?.())
    expect(shown()).toEqual([['/v', false]])
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith('/v', VAULT_SETTINGS_FILE, expect.objectContaining({ version: 1, cardSkillInSidebar: false }), ['version', 'cardSkillInSidebar'])
    expect(bridge.window.setIdentity).toHaveBeenLastCalledWith(expect.objectContaining({ tabs: ['/v/a.md'] }))
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Card skill hidden. Turn it on again in Settings › Cards.')
    expect(el.querySelector('.link-notice__action')?.textContent).toBe('Open Settings')
    await act(async () => el.querySelector<HTMLButtonElement>('.link-notice__action')?.click())
    expect(el.querySelector('.settings-nav__item[aria-current="page"]')?.textContent).toBe('Cards')
    const vaultTab = [...el.querySelectorAll<HTMLButtonElement>('.settings-scope__tab')].find((b) => b.textContent?.includes('This vault'))
    act(() => vaultTab?.click())
    const toggle = el.querySelector('[role="group"][aria-label="Card skill in the sidebar"]')
    expect([...(toggle?.querySelectorAll('button') ?? [])].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Show', 'false'], ['Hide', 'true']])
  })

  it('switch back to Show: the row shows again, closed', async () => {
    const { el } = await mount(skillOn({ cardSkillInSidebar: false }), { id: 'w1', root: '/v', file: null, tabs: [], cardSkill: SKILL }, {}, reviews(true))
    expect(shown()).toEqual([['/v', false]])
    await act(async () => (captured.sidebar as unknown as { onOpenSettings: () => void }).onOpenSettings())
    settingsPage(el, 'Cards')
    const show = [...el.querySelectorAll<HTMLButtonElement>('[aria-label="Card skill in the sidebar"] button')].find((b) => b.textContent === 'Show')
    await act(async () => show?.click())
    expect(shown()).toEqual([['/v', false], [SKILL, true]])
    expect(captured.sidebar?.closedVaults).toContain(SKILL)
  })

  it('app restart with a skill tab open, skill shown: the tab comes back, read only in the skill\'s own scope', async () => {
    await mount(skillOn(), { id: 'w1', root: '/v', file: START, tabs: ['/v/a.md', START], cardSkill: SKILL }, {}, reviews(true))
    expect(captured.editors.some((e) => e.path === START && e.root === SKILL)).toBe(true)
  })

  it('app restart with a skill tab open, skill hidden: the tab does not come back', async () => {
    const { bridge } = await mount(skillOn({ cardSkillInSidebar: false }), { id: 'w1', root: '/v', file: START, tabs: ['/v/a.md', START], cardSkill: SKILL }, {}, reviews(true))
    expect(captured.editors.some((e) => e.path === START)).toBe(false)
    expect(bridge.readFile).not.toHaveBeenCalledWith(START)
  })

  it('a file action in the skill is refused at once, with a word on how to change it', async () => {
    const { el } = await mount(skillOn(), { id: 'w1', root: '/v', file: null, tabs: [], cardSkill: SKILL }, {}, reviews(true))
    let allowed: boolean | undefined
    await act(async () => {
      allowed = await captured.sidebar?.onFileAction?.(SKILL)
    })
    expect(allowed).toBe(false)
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('The card skill is read only. Duplicate it into your vault to change it.')
  })

  it('YAZ-5109: "Duplicate into <vault>…" asks main to copy into that vault and says where it landed', async () => {
    const { bridge, el } = await mount(skillOn(), { id: 'w1', root: '/v', file: null, tabs: [], cardSkill: SKILL }, {}, reviews(true))
    await act(async () => captured.sidebar?.onDuplicateCardSkill?.('/v'))
    expect(bridge.cardSkill.duplicate).toHaveBeenCalledExactlyOnceWith('/v', false)
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Duplicated the card skill into v: "Card skill". You can change it there.')
  })

  it('YAZ-5204: "Duplicate into <vault>…" into a read-only vault writes nothing and says why in one line; a writable vault of the window still takes it', async () => {
    const readOnlyV = (b: ReturnType<typeof installBridge>) =>
      b.bridge.vaultConfig.read.mockImplementation(async (root?: string, name?: string) => (name === VAULT_SETTINGS_FILE ? { version: 1, review: { enabled: root !== SKILL } } : name === 'read-only.json' ? { on: root === SKILL || root === '/v' } : null))
    const { bridge, el } = await mount(skillOn(), { id: 'w1', root: '/v', roots: ['/v', '/w'], file: null, tabs: [], cardSkill: SKILL }, {}, readOnlyV)
    await act(async () => captured.sidebar?.onDuplicateCardSkill?.('/v'))
    expect(bridge.cardSkill.duplicate).not.toHaveBeenCalled()
    expect(el.querySelector('#confirm-read-only-vault-text')).toBeNull()
    expect(el.querySelector('.link-notice__text')?.textContent).toBe(cardSkillReadOnlyVault('v'))
    await act(async () => captured.sidebar?.onDuplicateCardSkill?.('/w'))
    expect(bridge.cardSkill.duplicate).toHaveBeenCalledExactlyOnceWith('/w', false)
  })

  it('YAZ-5109: with `Card skill` in the vault already, one sheet asks before a second copy; Cancel makes nothing, the other button makes `Card skill 2`', async () => {
    const { bridge, el } = await mount(skillOn(), { id: 'w1', root: '/v', file: null, tabs: [], cardSkill: SKILL }, {}, (b) => {
      reviews(true)(b)
      b.bridge.cardSkill.duplicate.mockImplementation(async (vault: string, again: boolean) => (again ? { made: `${vault}/Card skill 2` } : { exists: `${vault}/Card skill` }))
    })
    await act(async () => captured.sidebar?.onDuplicateCardSkill?.('/v'))
    expect(el.querySelector('#confirm-card-skill-again-text')?.textContent).toBe('Card skill is already in v. Make a second copy? The app keeps using the first one.')
    const button = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)
    await act(async () => button('Cancel')?.click())
    expect(el.querySelector('#confirm-card-skill-again-text')).toBeNull()
    expect(bridge.cardSkill.duplicate).toHaveBeenCalledTimes(1)
    await act(async () => captured.sidebar?.onDuplicateCardSkill?.('/v'))
    await act(async () => button('Make a second copy')?.click())
    expect(bridge.cardSkill.duplicate).toHaveBeenLastCalledWith('/v', true)
    expect(el.querySelector('.link-notice__text')?.textContent).toBe('Duplicated the card skill into v: "Card skill 2". You can change it there.')
  })
})

describe('App: the card course (YAZ-5120)', () => {
  // YAZ-5272: the offer is for a person new to cards (Yaseen): the vault has cards on and holds no card yet.
  describe('YAZ-5272: only a person new to cards gets the offer', () => {
    const cardIn = (path: string): IndexRecord => ({
      path, name: 'cards.md', basename: 'cards', title: 'Cards', folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1,
      properties: {}, aliases: [], tags: [], links: [], embeds: [], cards: [{ id: 'WIKI-9', off: false, next: false, reviews: [] }],
    })
    const index = (b: ReturnType<typeof installBridge>) =>
      void b.bridge.index.mockImplementation(async (root: string) => ({ root, records: root === '/a' ? [cardIn('/a/cards.md')] : [], folders: [], generatedAt: 1, ids: true }))

    it('a vault with Review on and one card: no course line in its empty Inbox', async () => {
      const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/a', file: '/a/x.md', tabs: ['/a/x.md'] }, { '/a/x.md': { content: '# x', mtime: 1 } }, index)
      await vi.waitFor(() => expect(bridge.index).toHaveBeenCalledWith('/a'))
      await act(async () => new Promise((r) => setTimeout(r, 50)))
      expect(bridge.state.setCourse).not.toHaveBeenCalledWith({ offered: true })
      act(() => captured.sidebar?.onOpenInbox())
      await vi.waitFor(() => expect(el.querySelector('.card-inbox')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
      expect(el.querySelector('.course-offer')).toBeNull()
    })
  })

  it('requestCourse(chapter) from any part opens the course at that chapter', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })
    expect(el.querySelector('.link-notice')?.textContent ?? '').not.toContain('New to cards?')
    act(() => requestCourse('good-card'))
    await vi.waitFor(() => expect(document.querySelector('.course__where')?.textContent).toContain('Chapter 7 of 12'), { timeout: SLOW_RUNNER_MS })
    act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  })

  it('YAZ-5123: the guided tour`s "Show me" opens Settings at Cards, and a file, with the app`s own doors', async () => {
    const { el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md', '/v/b.md'] }, { '/v/a.md': { content: '# a', mtime: 1 }, '/v/b.md': { content: '# b', mtime: 1 } })
    act(() => showTourPlace({ kind: 'settings', page: 'cards' }))
    await vi.waitFor(() => expect(document.querySelector('.settings-nav__item[aria-current="page"]')?.textContent).toBe('Cards'))
    act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    act(() => showTourPlace({ kind: 'file', path: '/v/b.md' }))
    await vi.waitFor(() => expect(el.querySelector('.tabbar__tab--active')?.textContent ?? '').toContain('b'))
  })

  it('YAZ-5201: in a window with vaults A and B, the course stays in the vault it was opened from: B in front during the run makes nothing in B', async () => {
    const files = { '/a/x.md': { content: '# x', mtime: 1 }, '/b/y.md': { content: '# y', mtime: 1 } }
    const { bridge } = await mount(defaultAppState(), { id: 'w1', root: '/a', roots: ['/a', '/b'], file: '/a/x.md', tabs: ['/a/x.md', '/b/y.md'] }, files, (b) => {
      b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) => (name === VAULT_SETTINGS_FILE ? { version: 1, review: { enabled: true } } : null))
      Object.assign(b.bridge, { createDir: vi.fn(async (req: { path: string }) => ({ path: req.path })), mintPageId: vi.fn(async () => 'TST-1') })
    })
    act(() => requestCourse('first-card'))
    await vi.waitFor(() => expect(document.querySelector('.course__where')?.textContent).toContain('Chapter 2 of 12'), { timeout: SLOW_RUNNER_MS })
    expect(bridge.state.setCourse).toHaveBeenCalledWith({ vault: '/a' })
    // The person brings vault B to the front in the middle of the course (the tour lets them use the whole app).
    act(() => showTourPlace({ kind: 'file', path: '/b/y.md' }))
    await vi.waitFor(() => expect(document.querySelector('.tabbar__tab--active')?.textContent ?? '').toContain('y'))
    // YAZ-5366: chapter 2's hands-on part is live steps now. Next up to the first one (c2-13): its check makes the folder.
    const next = () => [...document.querySelectorAll<HTMLButtonElement>('.course button')].find((b) => b.getAttribute('aria-label') === 'Next step')!
    for (let i = 0; i < 40 && !(document.querySelector('.course__caption')?.textContent ?? '').startsWith('Your card is now a real file'); i++) act(() => next().click())
    expect(document.querySelector('.course__caption')?.textContent).toContain('Your card is now a real file')
    const createDir = (bridge as unknown as { createDir: ReturnType<typeof vi.fn> }).createDir
    await vi.waitFor(() => expect(createDir).toHaveBeenCalled(), { timeout: SLOW_RUNNER_MS })
    // The live step's check and the clip's scene may both ask for the folder: every ask is in vault A, none in B.
    expect([...new Set(createDir.mock.calls.map(([req]) => (req as { path: string }).path))]).toEqual(['/a/course-cards'])
    act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    document.querySelectorAll('.course-tour-root').forEach((n) => n.remove())
  })

  it('YAZ-5201: the course opens again at its place in the vault kept with it; when that vault is not in the window, one line and "Start over" in the vault in front', async () => {
    const state: AppState = { ...defaultAppState(), course: { ...defaultCourseState(), chapter: 'inbox', clip: 'c3-04', vault: '/gone' } }
    const { bridge } = await mount(state, { id: 'w1', root: '/a', file: '/a/x.md', tabs: ['/a/x.md'] }, { '/a/x.md': { content: '# x', mtime: 1 } })
    act(() => requestCourse())
    await vi.waitFor(() => expect(document.querySelector('.course__where')?.textContent).toContain('Chapter 3 of 12'), { timeout: SLOW_RUNNER_MS })
    expect([...document.querySelectorAll('.course__note')].map((n) => n.textContent)).toEqual(['gone is not open in this window, so the course makes no files. Start over in a'])
    expect(bridge.state.setCourse).not.toHaveBeenCalledWith(expect.objectContaining({ vault: '/a' }))
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.course button')].find((b) => b.textContent === 'Start over in a')!.click())
    await vi.waitFor(() => expect(document.querySelector('.course__where')?.textContent).toContain('Chapter 1 of 12'))
    expect(bridge.state.setCourse).toHaveBeenCalledWith({ chapter: '', clip: '', vault: '/a' })
    expect(document.querySelector('.course__note')).toBeNull()
    act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  })

  it('YAZ-5114 with YAZ-5120: "Learn the formats" opens the course at the chapter on good cards and formats, not the folder', async () => {
    await mount(defaultAppState(), { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] }, { '/v/a.md': { content: '# a', mtime: 1 } })
    const at = COURSE.findIndex((chapter) => chapter.title === FORMATS_CHAPTER_TITLE)
    expect(at).toBeGreaterThanOrEqual(0)
    act(() => void document.body.dispatchEvent(new CustomEvent(CARD_FORMATS_OPEN, { bubbles: true, detail: { folder: '/demo-profile/card-skill/formats' } })))
    await vi.waitFor(() => expect(document.querySelector('.course__where')?.textContent).toContain(`Chapter ${at + 1} of ${COURSE.length}`))
    act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  })

  describe('Card tips (YAZ-5114) turns off the course offers; the Settings button stays', () => {
    const noCards = (b: ReturnType<typeof installBridge>) => void b.bridge.index.mockResolvedValue({ root: '/v', records: [], folders: [], generatedAt: 1, ids: true })
    const tips = (cardTips: boolean): AppState => ({ ...defaultAppState(), settings: { ...defaultAppState().settings, cardTips } })
    const openInbox = async (el: HTMLElement) => {
      act(() => captured.sidebar?.onOpenInbox())
      await vi.waitFor(() => expect(el.querySelector('.card-inbox')).toBeInstanceOf(HTMLElement), { timeout: SLOW_RUNNER_MS })
    }

    it('On (the default): the empty Inbox of a vault with no card has the course line', async () => {
      const { el } = await mount(tips(true), { id: 'w1', root: '/v', file: null, tabs: [] }, {}, noCards)
      await openInbox(el)
      await vi.waitFor(() => expect(el.querySelector('.course-offer')).not.toBeNull())
    })

    it('Off: no course line in the same empty Inbox; Settings › Cards still has "Open the course"', async () => {
      const { el } = await mount(tips(false), { id: 'w1', root: '/v', file: null, tabs: [] }, {}, noCards)
      await openInbox(el)
      await vi.waitFor(() => expect(el.querySelector('.card-inbox__done-title')?.textContent).toBe('Inbox complete.'), { timeout: SLOW_RUNNER_MS })
      expect(el.querySelector('.course-offer')).toBeNull()
      await act(async () => (captured.sidebar as unknown as { onOpenSettings: () => void }).onOpenSettings())
      settingsPage(el, 'Cards')
      expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Open the course')).toBe(true)
    })
  })
})

describe('App: auto-open sidebar when all tabs close (YAZ-6533)', () => {
  it('keeps sidebar collapsed while tabs remain, opens it on its previous lens when the last tab closes, and lets it close again on Start page', async () => {
    const { bridge, el, emitCloseTab, emitToggleSidebar } = await mount(
      defaultAppState(),
      { id: 'w1', root: '/v', file: '/v/b.md', tabs: ['/v/a.md', '/v/b.md'], sidebarCollapsed: true, sidebarLens: 'favorites' },
      { '/v/a.md': { content: '# A\n', mtime: 1 }, '/v/b.md': { content: '# B\n', mtime: 1 } },
    )
    expect(visibleSidebar(el)).toBeNull()
    // Closing the first of two tabs leaves the sidebar collapsed.
    await act(async () => emitCloseTab())
    expect(visibleSidebar(el)).toBeNull()
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ sidebarCollapsed: false })
    // Closing the last tab opens the sidebar on its prior lens ('favorites').
    await act(async () => emitCloseTab())
    expect(visibleSidebar(el)).not.toBeNull()
    expect(captured.sidebar?.lens).toBe('favorites')
    expect(bridge.window.setIdentity).toHaveBeenCalledWith({ sidebarCollapsed: false })
    // Collapsing again while empty stays collapsed.
    await act(async () => emitToggleSidebar())
    expect(visibleSidebar(el)).toBeNull()
  })

  it('does not auto-open a collapsed sidebar when a window boots already empty', async () => {
    const { bridge, el } = await mount(defaultAppState(), { id: 'w1', root: '/v', file: null, tabs: [], sidebarCollapsed: true, sidebarLens: 'focus' })
    expect(visibleSidebar(el)).toBeNull()
    expect(bridge.window.setIdentity).not.toHaveBeenCalledWith({ sidebarCollapsed: false })
  })
})

describe('App: unified per-vault & multi-vault workspace settings (YAZ-6546, YAZ-6555)', () => {
  it('single-vault window reads chrome & page overrides from settings.json and routes sidebar chrome tweaks to settings.json', async () => {
    const { bridge, el } = await mount(
      defaultAppState(),
      { id: 'w1', root: '/v', file: '/v/a.md', tabs: ['/v/a.md'] },
      {},
      (b) => {
        b.bridge.vaultConfig.read.mockImplementation(async (_root?: string, name?: string) =>
          name === VAULT_SETTINGS_FILE ? { version: 1, sidebarLines: 'always', contentWidth: 'full', tabWidth: 'wide' } : null,
        )
      },
    )
    await act(async () => {})
    const app = el.querySelector<HTMLElement>('.app')!
    expect(app.getAttribute('data-sidebar-lines')).toBe('always')
    expect(app.getAttribute('data-content-width')).toBe('full')
    expect(captured.editors.filter((e) => e.path === '/v/a.md').at(-1)?.contentWidth).toBe('full')

    const sidebarProps = captured.sidebar as unknown as {
      settings: AppState['settings']
      onChangeRowDates?: (next: AppState['settings']['rowDates']) => void
    }
    bridge.state.setSettings.mockClear()
    await act(async () => sidebarProps.onChangeRowDates?.({ ...sidebarProps.settings.rowDates, files: true }))
    expect(bridge.vaultConfig.write).toHaveBeenLastCalledWith(
      '/v',
      VAULT_SETTINGS_FILE,
      expect.objectContaining({ version: 1, rowDates: expect.objectContaining({ files: true }) }),
      ['version', 'rowDates'],
    )
    expect(bridge.state.setSettings).not.toHaveBeenCalled()

    // Editing an unrelated global setting (commentsOrder) while a vault override is active must NOT leak vault overrides into Global defaults
    await act(async () => captured.editors.find((e) => e.path === '/v/a.md')?.onChangeCommentsOrder?.('oldest'))
    expect(bridge.state.setSettings).toHaveBeenCalledTimes(1)
    const savedGlobal = (bridge.state.setSettings.mock.calls as unknown[][])[0]?.[0] as typeof DEFAULT_SETTINGS
    expect(savedGlobal.commentsOrder).toBe('oldest')
    expect(savedGlobal.contentWidth).toBe(DEFAULT_SETTINGS.contentWidth)
    expect(savedGlobal.tabWidth).toBe(DEFAULT_SETTINGS.tabWidth)
  })

  it('multi-vault window keeps workspace chrome stable across tab switches while each page follows its own vault overrides', async () => {
    const wsKey = workspaceSettingsKey(['/v', '/w'], 'ws-1')
    const state: AppState = {
      ...defaultAppState(),
      vaultSets: [{ id: 'ws-1', name: 'Work', roots: ['/v', '/w'], lastUsed: 1 }],
      settings: {
        ...DEFAULT_SETTINGS,
        workspaceSettings: { [wsKey]: { sidebarLines: 'off', tabWidth: 'compact' } },
      },
    }
    const { bridge, el } = await mount(
      state,
      { id: 'w1', root: '/v', roots: ['/v', '/w'], file: '/v/a.md', tabs: ['/v/a.md', '/w/b.md'] },
      {},
      (b) => {
        b.bridge.vaultConfig.read.mockImplementation(async (vault?: string, name?: string) => {
          if (name !== VAULT_SETTINGS_FILE) return null
          if (vault === '/v') return { version: 1, sidebarLines: 'always', contentWidth: 'full' }
          if (vault === '/w') return { version: 1, sidebarLines: 'hover', contentWidth: 'medium' }
          return null
        })
      },
    )
    await act(async () => {})
    const app = el.querySelector<HTMLElement>('.app')!
    expect(app.getAttribute('data-sidebar-lines')).toBe('off')
    expect(app.getAttribute('data-content-width')).toBe('full')

    act(() => captured.sidebar?.onOpenFile('/w/b.md'))
    await act(async () => {})
    expect(app.getAttribute('data-sidebar-lines')).toBe('off')
    expect(app.getAttribute('data-content-width')).toBe('medium')
    expect(captured.editors.filter((e) => e.path === '/v/a.md').at(-1)?.contentWidth).toBe('full')
    expect(captured.editors.filter((e) => e.path === '/w/b.md').at(-1)?.contentWidth).toBe('medium')

    const sidebarProps = captured.sidebar as unknown as {
      settings: AppState['settings']
      onChangeRowDates?: (next: AppState['settings']['rowDates']) => void
    }
    bridge.vaultConfig.write.mockClear()
    await act(async () => sidebarProps.onChangeRowDates?.({ ...sidebarProps.settings.rowDates, files: true }))
    expect(bridge.vaultConfig.write).not.toHaveBeenCalled()
    const portableKey = workspaceSettingsKey(['/v', '/w'], 'ws-1', 'Work')
    expect(bridge.state.setSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        workspaceSettings: expect.objectContaining({
          [portableKey]: expect.objectContaining({ rowDates: expect.objectContaining({ files: true }) }),
        }),
      }),
    )
    const savedWs = ((bridge.state.setSettings.mock.calls as unknown[][]).at(-1)?.[0] as AppState['settings']).workspaceSettings
    expect(savedWs[wsKey]).toBeUndefined()
  })
})

describe('Vault App Start View (YAZ-6682 link:sidebar-start)', () => {
  it('switches to Favorites, opens a collapsed sidebar, and isolates a collection folder', async () => {
    const { emitSidebarStart } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      sidebarLens: 'files',
      sidebarCollapsed: true,
    })
    await act(async () => {})
    expect(captured.sidebar?.collapsed).toBe(true)
    expect(captured.sidebar?.lens).toBe('files')

    await act(async () => {
      emitSidebarStart({
        root: '/v',
        sidebarStart: { tab: 'favorites', folderKind: 'collection', folderId: 'col-eng', onlyFolder: true },
      })
    })
    expect(captured.sidebar?.collapsed).toBe(false)
    expect(captured.sidebar?.lens).toBe('favorites')
    expect(captured.sidebar?.focusOnly).toBe('col-eng')
    expect(captured.sidebar?.filesOnly).toBeNull()
  })

  it('switches to Files and isolates a disk folder via filesOnly, then clears isolation when onlyFolder is false', async () => {
    const { emitSidebarStart } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      sidebarLens: 'favorites',
    })
    await act(async () => {})

    await act(async () => {
      emitSidebarStart({
        root: '/v',
        sidebarStart: { tab: 'files', folderKind: 'disk', folderPath: 'Clients/Acme', onlyFolder: true },
      })
    })
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.filesOnly).toBe('/v/Clients/Acme')
    expect(captured.sidebar?.focusOnly).toBeNull()

    await act(async () => {
      emitSidebarStart({
        root: '/v',
        sidebarStart: { tab: 'files', folderKind: 'disk', folderPath: 'Clients/Acme', onlyFolder: false },
      })
    })
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.filesOnly).toBeNull()
    expect(captured.sidebar?.focusOnly).toBeNull()
    expect(captured.sidebar?.revealRequest?.path).toBe('/v/Clients/Acme')
  })

  it('isolates a disk folder in Focus and gracefully clears isolation when target folder is outside mounted roots', async () => {
    const { emitSidebarStart } = await mount(defaultAppState(), {
      id: 'w1',
      root: '/v',
      file: '/v/a.md',
      tabs: ['/v/a.md'],
      sidebarLens: 'files',
    })
    await act(async () => {})

    await act(async () => {
      emitSidebarStart({
        root: '/v',
        sidebarStart: { tab: 'focus', folderKind: 'disk', folderPath: 'Projects', onlyFolder: true },
      })
    })
    expect(captured.sidebar?.lens).toBe('focus')
    expect(captured.sidebar?.focusOnly).toBe('/v/Projects')

    // Missing/outside vault root is safely cleared by useOnlyFolderPair without throwing.
    await act(async () => {
      emitSidebarStart({
        root: '/missing-vault',
        sidebarStart: { tab: 'files', folderKind: 'disk', folderPath: 'Gone', onlyFolder: true },
      })
    })
    expect(captured.sidebar?.lens).toBe('files')
    expect(captured.sidebar?.filesOnly).toBeNull()
  })

  it('queues link:sidebar-start received before roots mount (boot race) and applies once the vault loads', async () => {
    const { emitSidebarStart, emitSetRoots } = await mount(defaultAppState(), {
      id: 'w1',
      root: null,
      file: null,
      tabs: [],
    })
    await act(async () => {})
    expect(captured.sidebar).toBeNull()

    await act(async () => {
      emitSidebarStart({
        root: '/v',
        sidebarStart: { tab: 'favorites', folderKind: 'collection', folderId: 'boot-col', onlyFolder: true },
      })
    })

    await act(async () => {
      emitSetRoots(['/v'])
    })
    await act(async () => {})

    expect(captured.sidebar?.lens).toBe('favorites')
    expect(captured.sidebar?.focusOnly).toBe('boot-col')
    expect(captured.sidebar?.collapsed).toBe(false)
  })
})
