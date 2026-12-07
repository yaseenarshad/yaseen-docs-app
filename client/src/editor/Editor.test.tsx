/**
 * CrepeHost external-change handling (GRO-2186): a property write from a base (GRO-2141)
 * rewrites only the frontmatter block on disk; the open editor must absorb it silently —
 * no replaceAll, no conflict bar, unsaved body edits kept. Mounted with react-dom in jsdom;
 * `api` is mocked so every read / write is observable, `./createCrepe` is replaced by a fake
 * whose markdown state the tests drive by hand (the real editor is covered by
 * roundtrip.test.ts / the outline suites), and the watcher is a fake `WatchSource` whose
 * subscribers are captured so tests can push `change` events by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { ZOOM_EVENT } from './zoomRequest'
import { PageZoomMemory } from './DocumentZoom'
import { createRoot, type Root } from 'react-dom/client'
import { FRIENDS_ENABLED } from '@shared/features'
import type { ContentWidth, FileResponse, IndexRecord, PageView, TableOfContents, TocSource, TreeNode, WatchEvent } from '@shared/types'
import { resolverFor } from '../views/engine'
import type { WatchListener, WatchSource } from '../hooks/useWatch'
import { Editor } from './Editor'
import { created } from '../code/monacoTestKit'
// Loaded up front, so `Editor`'s lazy imports resolve within a settle.
import '../code/CodeEditor'
import './CardFileView'
import '../views/FolderView'
import './FrontmatterPanel'
import '../comments/CommentsSection'
import { createWikilinkResolveSource, type WikilinkResolveSource } from './wikilink/wikilinkPlugin'
import { createViewOnlyLinkSource, type ViewOnlyLinkSource } from './wikilink/viewOnlyLinkSource'
import * as frontmatter from '@shared/frontmatter'
import { announceTwinSave } from '../lib/twinEditors'
import { PageWindow, dropPageWindowsAt, pageWindowLink, pageWindowMemory, renamePageWindows } from '../views/view/PageWindow'
import type { Row } from '../views/engine'
import { readPageView } from '../lib/pageView'
import { writeProperty } from '../views/writeProperty'
import { holdPagePlace, showPagePlace } from './pagePlace'
import { _resetPageUnlockStore, getPageUnlockUntil, registerPageUnlockFlush } from './pageUnlockStore'
import type { NoticeKind } from '../lib/notice'
import { VIEW_ONLY_CHANGE } from './readOnlyEdit'

/**
 * Render counters for the page's heavy sections (YAZ-2196): each is the REAL component, called
 * through a counting wrapper, so every other test sees it render exactly as before.
 */
const renders = vi.hoisted(() => ({ frontmatter: 0, comments: 0, backlinks: 0 }))
vi.mock('./FrontmatterPanel', async (importOriginal) => {
  const real = await importOriginal<typeof import('./FrontmatterPanel')>()
  return { ...real, FrontmatterPanel: (props: Parameters<typeof real.FrontmatterPanel>[0]) => (renders.frontmatter++, real.FrontmatterPanel(props)) }
})
vi.mock('../comments/CommentsSection', async (importOriginal) => {
  const real = await importOriginal<typeof import('../comments/CommentsSection')>()
  return { ...real, CommentsSection: (props: Parameters<typeof real.CommentsSection>[0]) => (renders.comments++, real.CommentsSection(props)) }
})
vi.mock('../links/BacklinksSection', async (importOriginal) => {
  const real = await importOriginal<typeof import('../links/BacklinksSection')>()
  return { ...real, BacklinksSection: (props: Parameters<typeof real.BacklinksSection>[0]) => (renders.backlinks++, real.BacklinksSection(props)) }
})

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return { ...actual, api: { ...actual.api, tree: vi.fn(), readFile: vi.fn(), readPdf: vi.fn(), readImage: vi.fn(), writeFile: vi.fn(), shell: { openLink: vi.fn() }, index: vi.fn(), properties: { get: vi.fn(), onChange: vi.fn() } } }
})

// A code file opens Monaco (YAZ-3448), which does not run in jsdom: the code tab's own fake.
vi.mock('../code/monaco', () => import('../code/monacoTestKit'))

/** A view with nothing in it: the fold-all button reads it as it mounts, and subscribes on its `dom` (YAZ-3938 D9). */
const emptyView = vi.hoisted(() => () => ({ state: null, dispatch: () => {}, dom: document.createElement('div') }))
vi.mock('./createCrepe', () => {
  interface FakeCrepe {
    md: string
    onMarkdownUpdated?: (md: string) => void
    create: () => Promise<void>
    destroy: () => Promise<void>
  }
  return {
    createCrepe: vi.fn((opts: { defaultValue?: string; onMarkdownUpdated?: (md: string) => void }): FakeCrepe & { readonly: boolean; setReadonly: (on: boolean) => void } => ({
      md: opts.defaultValue ?? '',
      onMarkdownUpdated: opts.onMarkdownUpdated,
      create: () => Promise.resolve(),
      destroy: () => Promise.resolve(),
      // The read-only switch (YAZ-3076 D2): what the host last told the editor.
      readonly: false,
      setReadonly(on: boolean) {
        this.readonly = on
      },
    })),
    getMarkdownForSave: vi.fn((crepe: FakeCrepe) => crepe.md),
    setMarkdown: vi.fn((crepe: FakeCrepe, md: string) => {
      crepe.md = md
    }),
    focusEditor: vi.fn(),
    editorViewOf: vi.fn(emptyView),
    // The fake's "plain text" is its markdown: enough to see WHICH editor the page settings menu counts.
    getPlainText: vi.fn((crepe: FakeCrepe) => crepe.md),
    // The fake has no zoom plugin: a page view test says which bullet it is drilled into.
    getZoomKeyOf: vi.fn((): string | null => null),
    getZoomLabelOf: vi.fn((): string | null => null),
    moveCaretIntoZoom: vi.fn(() => false),
    zoomPageTo: vi.fn(() => false),
    // The fake has no ProseMirror: a page view test says where the caret is (YAZ-3737 D3).
    getCaretOf: vi.fn(() => ({ anchor: 0, head: 0 })),
    placeCaret: vi.fn(),
    // The "Allow edits?" box keeps the caret and gives it back (YAZ-4997 round 2): the real pair is in caretBack.test.tsx.
    keepCaretOf: vi.fn(() => ({ kept: 'the caret' })),
    giveCaretBack: vi.fn(),
  }
})

// A start view's place in the text (YAZ-5164): the fake Crepe has no view to measure; the real pair is in pagePlace.test.ts.
vi.mock('./pagePlace', () => ({ showPagePlace: vi.fn(() => false), readPagePlace: vi.fn(() => null), holdPagePlace: vi.fn((_view: unknown, change: () => unknown) => change()), keepPlace: vi.fn((_scroller: unknown, put: () => void) => (put(), () => undefined)) }))

// Line numbers (YAZ-2643): jsdom has no Worker and the fake Crepe has no view. The request answers
// with the real block index, in line; what the host SENDS to the editor is the thing under test.
vi.mock('./lineNumbers/lineNumbers', async () => {
  const { blockLines } = await import('./lineNumbers/blockLines')
  return { requestBlockLines: vi.fn(async (text: string) => blockLines(text)), showLineNumbers: vi.fn() }
})

// Section indent (YAZ-2709): the fake Crepe has no view to send the switch to. The real plugin is
// covered by outline/sectionIndent.test.ts; what the host SENDS is the thing under test here.
vi.mock('./outline/sectionIndent', () => ({ showSectionIndent: vi.fn() }))
// The page's Folding switch (YAZ-4094 F1): the fake Crepe has no fold plugins; the door is what the host wires.
vi.mock('./outline/foldingSwitch', async (importOriginal) => ({ ...(await importOriginal<typeof import('./outline/foldingSwitch')>()), showFolding: vi.fn() }))

// The fold-all button (YAZ-3938): the fake Crepe has no fold plugins. The real command is covered by
// FoldAllButton.test.tsx; what the host WIRES to the button is the thing under test here.
const foldAll = vi.hoisted(() => ({ next: 'collapse' as 'collapse' | 'expand' | 'none', command: vi.fn(() => true) }))
vi.mock('./outline/foldAllHotkeys', () => ({ FOLDS_CHANGED_EVENT: 'yaseendocs:folds-changed', nextDocumentFold: vi.fn(() => foldAll.next), setAllDocumentFolds: vi.fn(() => foldAll.command) }))
/** The drawing tab's host (YAZ-3028): a stand-in that records what Editor hands it. */
const drawingTab = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }))
vi.mock('../drawings/DrawingEditor', () => ({
  DrawingEditor: (props: Record<string, unknown>) => {
    drawingTab.props = props
    return <section className="editor editor--drawing" />
  },
}))

/** The card file tab (YAZ-5037): a stand-in that records what Editor hands it; its own suite is CardFileView.test.tsx. */
const cardTab = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }))
vi.mock('./CardFileView', () => ({
  CardFileView: (props: Record<string, unknown>) => {
    cardTab.props = props
    return <div data-card-file-stub />
  },
}))

// External edits apply as diffs (YAZ-1347): the fake lands the body the way the real apply would.
vi.mock('./external/applyExternalMarkdown', () => ({
  applyExternalMarkdown: vi.fn((crepe: { md: string }, md: string) => {
    crepe.md = md
    return 'applied'
  }),
}))

// The merge of an outside edit over unsaved typing (YAZ-3704 D1): 'conflict' unless a test says it merged.
vi.mock('./external/mergeExternal', () => ({
  mergeExternalMarkdown: vi.fn(() => 'conflict'),
}))

import { api, BridgeRequestError } from '../api'
import { storage } from '../lib/storage'
import { fetchTree } from '../lib/treeFeed'
import { setAllDocumentFolds } from './outline/foldAllHotkeys'
import { createCrepe, editorViewOf, focusEditor, getCaretOf, getPlainText, giveCaretBack, getZoomKeyOf, moveCaretIntoZoom, placeCaret, setMarkdown, zoomPageTo, type CreateCrepeOptions } from './createCrepe'
import { _resetRenameContinuity, carryEditorAcrossRename, registerRenameContinuity, retireDeletedPath } from '../lib/renameContinuity'
import { applyExternalMarkdown } from './external/applyExternalMarkdown'
import { mergeExternalMarkdown } from './external/mergeExternal'
import type { BlockLines } from './lineNumbers/blockLines'
import { requestBlockLines, showLineNumbers, type ShownLines } from './lineNumbers/lineNumbers'
import { showSectionIndent } from './outline/sectionIndent'
import { showFolding } from './outline/foldingSwitch'
import { outlineFoldKeyStem } from './outline/outlineFoldKeys'

/**
 * The cog's open menu (YAZ-4776): a portal on the page, under its cog, so a test finds it by the open cog's
 * `aria-controls`, not inside the cog's pane. `null` while it is closed.
 */
function menuIn(scope: ParentNode): HTMLElement | null {
  const id = scope.querySelector('.page-settings > button[aria-expanded="true"]')?.getAttribute('aria-controls')
  return id == null ? null : document.getElementById(id)
}

interface FakeCrepe {
  md: string
  onMarkdownUpdated?: (md: string) => void
}

const readFile = vi.mocked(api.readFile)
const tree = vi.mocked(api.tree)
const readPdf = vi.mocked(api.readPdf)
const readImage = vi.mocked(api.readImage)
const writeFile = vi.mocked(api.writeFile)
const openLink = vi.mocked(api.shell.openLink)
const createCrepeMock = vi.mocked(createCrepe)
const setMarkdownMock = vi.mocked(setMarkdown)
const applyExternalMock = vi.mocked(applyExternalMarkdown)
const mergeExternalMock = vi.mocked(mergeExternalMarkdown)
const requestBlockLinesMock = vi.mocked(requestBlockLines)
const showLineNumbersMock = vi.mocked(showLineNumbers)
const openFile = vi.fn()

// React's act() refuses to run outside a test renderer unless this flag is set.
;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const PATH = '/vault/page.md'
const FM = '---\nstatus: draft\n---\n'
const FM2 = '---\nstatus: done\n---\n'
const BODY = '# Hello\n\nsome text\n'

let root: Root | null = null
let container: HTMLElement | null = null
let listeners: WatchListener[] = []

const watch: WatchSource = {
  subscribe: (l) => {
    listeners.push(l)
    return () => {
      listeners = listeners.filter((x) => x !== l)
    }
  },
}

const noop = (): void => undefined

/** Mounts <Editor> and settles useFile's load + the fake crepe.create() so autosave is attached. */
async function mount(content: string, mtime = 1, extra: { path?: string; wikilinks?: WikilinkResolveSource; viewOnlyLinks?: ViewOnlyLinkSource; onRetitle?: (path: string, title: string, kind: 'file' | 'dir') => void; onOpenFileBackground?: (path: string) => void; newPageFolderFor?: (sourcePath: string) => string; onUserEdit?: (path: string) => void; onNotice?: (message: string, icon?: NoticeKind) => void; tableOfContents?: TableOfContents; tocOnByDefault?: boolean; guideLinesOnByDefault?: boolean; foldingOnByDefault?: boolean; bulletThreadingOnByDefault?: boolean; onChangeTableOfContents?: (mode: TableOfContents) => void; tableOfContentsWidth?: number; onChangeTableOfContentsWidth?: (width: number) => void; startView?: PageView; behind?: boolean; vaultReadOnly?: boolean; onFileAction?: (root: string) => Promise<boolean>; contentWidth?: ContentWidth } = {}): Promise<HTMLElement> {
  const path = extra.path ?? PATH
  const file: FileResponse = { path, content, mtime, size: content.length }
  readFile.mockResolvedValueOnce(file)
  container = document.createElement('div')
  // A tab layer that is not on show (YAZ-3737 S7: a tab woken by a hover).
  if (extra.behind === true) container.className = 'tabstack__layer tabstack__layer--hidden'
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root?.render(<Editor root="/vault" path={path} watch={watch} onOpenFile={openFile} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={extra.wikilinks ?? createWikilinkResolveSource()} viewOnlyLinks={extra.viewOnlyLinks} onRetitle={extra.onRetitle ?? noop} onOpenFileBackground={extra.onOpenFileBackground} newPageFolderFor={extra.newPageFolderFor} onUserEdit={extra.onUserEdit} onNotice={extra.onNotice} tableOfContents={extra.tableOfContents} tocOnByDefault={extra.tocOnByDefault} guideLinesOnByDefault={extra.guideLinesOnByDefault} foldingOnByDefault={extra.foldingOnByDefault} bulletThreadingOnByDefault={extra.bulletThreadingOnByDefault} onChangeTableOfContents={extra.onChangeTableOfContents} tableOfContentsWidth={extra.tableOfContentsWidth} onChangeTableOfContentsWidth={extra.onChangeTableOfContentsWidth} startView={extra.startView} vaultReadOnly={extra.vaultReadOnly} onFileAction={extra.onFileAction} contentWidth={extra.contentWidth} />))
  await settle()
  await settle()
  return container
}

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

function crepe(): FakeCrepe {
  const fake = createCrepeMock.mock.results.at(-1)?.value as FakeCrepe | undefined
  if (fake === undefined) throw new Error('no crepe instance')
  return fake
}

/** "Types" into the editor: updates the fake's markdown and fires the (debounced-in-real-life) listener. */
function type(md: string): void {
  const fake = crepe()
  act(() => {
    fake.md = md
    fake.onMarkdownUpdated?.(md)
  })
}

async function emit(ev: WatchEvent): Promise<void> {
  await act(async () => {
    listeners.forEach((l) => l(ev))
    await vi.advanceTimersByTimeAsync(0)
  })
}

async function pastDebounce(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(600)
  })
}

/** The next external read of PATH (the watcher handler's fresh read, and reload's). */
function diskHas(content: string, mtime: number): void {
  readFile.mockResolvedValueOnce({ path: PATH, content, mtime, size: content.length })
}

let flushListeners: Array<() => Promise<void> | void> = []
beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: vi.fn(async () => ({ width: 16, height: 9, close: vi.fn() })),
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), clearRect: vi.fn() } as never)
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:editor-pdf') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 99, size: body.content.length }))
  // The dispatch asks the Files tree which paths are folders (YAZ-2290 D3): none, in this vault.
  tree.mockImplementation(async (root) => ({ root, tree: [], generatedAt: 1 }))
  Object.defineProperty(window, 'yaseenDocs', {
    value: {
      window: {
        onFlush: (l: () => Promise<void> | void) => {
          flushListeners.push(l)
          return () => {
            flushListeners = flushListeners.filter((x) => x !== l)
          }
        },
      },
    },
    configurable: true,
    writable: true,
  })
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
  listeners = []
  flushListeners = []
  delete (URL as unknown as Record<string, unknown>).createObjectURL
  delete (URL as unknown as Record<string, unknown>).revokeObjectURL
  delete (globalThis as unknown as Record<string, unknown>).createImageBitmap
  delete (window as unknown as Record<string, unknown>).yaseenDocs
  // reset (not clear): a failing test must not leak queued mockResolvedValueOnce reads into the next mount.
  vi.resetAllMocks()
  _resetPageUnlockStore()
  vi.useRealTimers()
})

describe('the card file route (YAZ-5037 phase 3)', () => {
  const CARD_FILE = '---\nkind: card\n---\n```card\nCapital of {{France}}\n```\n<!-- card: WIKI-9 -->\n'
  beforeEach(() => {
    cardTab.props = null
  })

  it('a file with `kind: card` gets the card file tab, with the ONE read`s file: no second read, no page editor', async () => {
    const view = await mount(CARD_FILE)
    expect(view.querySelector('[data-card-file-stub]')).not.toBeNull()
    expect(readFile).toHaveBeenCalledTimes(1)
    expect((cardTab.props?.file as FileResponse).content).toBe(CARD_FILE)
    expect(createCrepeMock).not.toHaveBeenCalled()
  })

  it('YAZ-5466: the card file tab (and so Explore`s card file, the same editor) gets the comments order setting and its door', async () => {
    await mount(CARD_FILE)
    expect(cardTab.props?.commentsOrder).toBe('oldest')
    expect(typeof cardTab.props?.onChangeCommentsOrder).toBe('function')
  })

  it('a page (another `kind`, or none) still gets the page editor', async () => {
    const view = await mount('---\nkind: page\n---\n```card\nQ\n```\n')
    expect(view.querySelector('[data-card-file-stub]')).toBeNull()
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(view.querySelector('.card-file-notice')).toBeNull()
  })

  it('`kind: card` gone on disk: the page view, on the file the tab read, under the notice "This file is no longer a card file."', async () => {
    const view = await mount(CARD_FILE)
    const page = CARD_FILE.replace('kind: card\n', 'tags: geo\n')
    const onPage = cardTab.props?.onPage as (file: FileResponse) => void
    await act(async () => onPage({ path: PATH, content: page, mtime: 2, size: page.length }))
    await settle()
    expect(view.querySelector('[data-card-file-stub]')).toBeNull()
    expect(view.querySelector('.card-file-notice')?.textContent).toBe('This file is no longer a card file.')
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(crepe().md).toBe('```card\nCapital of {{France}}\n```\n<!-- card: WIKI-9 -->\n')
    expect(readFile).toHaveBeenCalledTimes(1)
  })
})

describe('Editor file-kind dispatch (YAZ-1299)', () => {
  it('threads the navigation-only source only into the Markdown Crepe owner', async () => {
    const viewOnlyLinks = createViewOnlyLinkSource()
    await mount(BODY, 1, { viewOnlyLinks })
    expect((createCrepeMock.mock.calls.at(-1)?.[0] as CreateCrepeOptions | undefined)?.viewOnlyLinks).toBe(viewOnlyLinks)
  })

  it("binds wikilinkNav.createFolder to THIS editor's own path, not the active tab (YAZ-1643)", async () => {
    const newPageFolderFor = vi.fn((sourcePath: string) => (sourcePath === '/vault/Panels/Side.md' ? 'Panels' : 'WRONG'))
    await mount(BODY, 1, { path: '/vault/Panels/Side.md', onOpenFileBackground: noop, newPageFolderFor })
    const nav = (createCrepeMock.mock.calls.at(-1)?.[0] as CreateCrepeOptions | undefined)?.wikilinkNav
    if (nav === undefined) throw new Error('wikilinkNav was not wired')
    expect(newPageFolderFor).not.toHaveBeenCalled() // a getter: resolved at click time, not at mount
    expect(nav.createFolder()).toBe('Panels')
    expect(newPageFolderFor).toHaveBeenCalledExactlyOnceWith('/vault/Panels/Side.md')
  })

  it("YAZ-4985: wikilinkNav asks App's read-only door (`onFileAction`) before a missing page is made, read at the click", async () => {
    const onFileAction = vi.fn(async () => false)
    await mount(BODY, 1, { path: '/vault/Panels/Side.md', onOpenFileBackground: noop, onFileAction })
    const nav = (createCrepeMock.mock.calls.at(-1)?.[0] as CreateCrepeOptions | undefined)?.wikilinkNav
    if (nav?.allowFileAction === undefined) throw new Error('the read-only door was not wired')
    await expect(nav.allowFileAction('/vault')).resolves.toBe(false)
    expect(onFileAction).toHaveBeenCalledExactlyOnceWith('/vault')
  })

  it('routes mixed-case view-only text around every Markdown-only owner', async () => {
    const source = createWikilinkResolveSource()
    const subscribe = vi.spyOn(source, 'subscribe')
    const split = vi.spyOn(frontmatter, 'splitFrontmatter')
    const rename = vi.fn()
    const el = await mount('---\nstatus: idea\n---\nraw\r\n\ttext\r\n', 1, { path: '/vault/data.JSON', wikilinks: source, onRetitle: rename })

    expect(readFile).toHaveBeenCalledExactlyOnceWith('/vault/data.JSON')
    expect(createCrepeMock).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
    expect(flushListeners).toHaveLength(1) // the code tab's document host (YAZ-3448), never the page's autosave
    expect(split).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled() // no backlinks/home semantic feed
    expect(rename).not.toHaveBeenCalled()
    expect(el.querySelector('.page-title')).toBeNull()
    expect(el.querySelector('.frontmatter-panel')).toBeNull()
    expect(el.querySelector('.folder-view')).toBeNull()
    expect(el.querySelector('.backlinks')).toBeNull()
    // The code tab holds the file whole: its frontmatter-looking head is code, never split (YAZ-3448 S9).
    // Mixed breaks take the first one found, LF here (YAZ-3445 S3).
    expect(el.querySelector('.editor--code .code-editor')).not.toBeNull()
    expect(created.models.at(-1)?.getValue(0, true)).toBe('---\nstatus: idea\n---\nraw\n\ttext\n')

    split.mockRestore()
    subscribe.mockRestore()
  })

  it('routes mixed-case PDFs through the dedicated bridge and native viewer without mounting either text or editor stack', async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46])
    readPdf.mockResolvedValueOnce({ path: '/vault/report.PDF', data: bytes, mtime: 1, size: bytes.byteLength })
    const el = await mount('%PDF-1.7', 1, { path: '/vault/report.PDF' })

    expect(readFile).not.toHaveBeenCalled()
    expect(readPdf).toHaveBeenCalledExactlyOnceWith('/vault/report.PDF')
    expect(createCrepeMock).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
    expect(flushListeners).toHaveLength(0)
    expect(el.querySelector('iframe.pdf-viewer__frame')?.getAttribute('title')).toBe('report.PDF')
  })

  it('routes a mixed-case `.excalidraw` to the lazy drawing tab — no text read, no Markdown stack (YAZ-3028 D2)', async () => {
    drawingTab.props = null
    const el = await mount('{}', 1, { path: '/vault/Board.EXCALIDRAW' })
    await settle()
    expect(readFile).not.toHaveBeenCalled()
    expect(createCrepeMock).not.toHaveBeenCalled()
    expect(flushListeners).toHaveLength(0)
    expect(drawingTab.props).toMatchObject({ root: '/vault', path: '/vault/Board.EXCALIDRAW', watch })
    expect(el.querySelector('.editor--drawing')).not.toBeNull()
    expect(el.querySelector('.page-title, .frontmatter-panel, .folder-view, .backlinks')).toBeNull()
  })

  it('routes mixed-case raster images through the exact binary viewer without mounting the Markdown stack', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    readImage.mockResolvedValueOnce({ path: '/vault/photo.PNG', data: bytes, mime: 'image/png', mtime: 1, size: bytes.byteLength })
    const el = await mount('not text', 1, { path: '/vault/photo.PNG' })

    expect(readFile).not.toHaveBeenCalled()
    expect(readPdf).not.toHaveBeenCalled()
    expect(readImage).toHaveBeenCalledExactlyOnceWith('/vault/photo.PNG')
    expect(createCrepeMock).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
    expect(flushListeners).toHaveLength(0)
    expect(el.querySelector('canvas.image-viewer__canvas')).not.toBeNull()
    expect(el.querySelector('.page-title, .frontmatter-panel, .folder-view, .backlinks')).toBeNull()
  })
})

/** The table of contents channel the host handed the faked `createCrepe` (YAZ-2700): the seam to the engine in the three suites below. */
const tocOf = (): NonNullable<CreateCrepeOptions['toc']> => {
  const toc = (createCrepeMock.mock.calls.at(-1)?.[0] as CreateCrepeOptions | undefined)?.toc
  if (toc === undefined) throw new Error('no table of contents channel was handed to createCrepe')
  return toc
}
/** Two rows, as the real engine would publish them (toc/tocPlugin.test.ts): enough for a table of contents. */
const TWO = [
  { level: 1, text: 'Hello' },
  { level: 2, text: 'More' },
] as const

/**
 * The table of contents (YAZ-2700) is wired by CrepeHost: ONE channel goes to `createCrepe` and to
 * the component mounted beside the scroller, and the setting comes down as a prop. The fake Crepe
 * has no engine, so the test publishes the rows the real one would.
 */
describe('CrepeHost table of contents (YAZ-2700)', () => {
  it('hands createCrepe its channel, and draws that channel\'s headings beside the scroller, after the find bar', async () => {
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    expect(el.querySelector('nav.toc')).toBeNull() // one heading so far: nothing to show
    act(() => tocOf().publish(TWO))
    const section = el.querySelector('section.editor')
    expect([...(section?.children ?? [])].map((c) => c.className)).toEqual(['status-chips', 'editor-host', 'find-bar-dock find-bar-dock--page', 'toc'])
    expect(el.querySelector('nav.toc')?.getAttribute('aria-label')).toBe('Table of contents')
    expect(el.querySelectorAll('.toc__line')).toHaveLength(2)
    // Chrome, not content: outside the scroller, so the document zoom never reaches it.
    expect(el.querySelector('.editor-host nav.toc')).toBeNull()
  })

  it('a mount that threads no setting shows none (the default is off)', async () => {
    const el = await mount(BODY)
    act(() => tocOf().publish(TWO))
    expect(el.querySelector('nav.toc')).toBeNull()
  })

  it('the width setting of the names column comes down as a prop too, 200px where none is threaded, and a drag of the column\'s edge goes back up through its door (YAZ-2752)', async () => {
    /** The names column of a 1400px page: jsdom lays nothing out, so the section gets its width before the rows arrive and the first measure runs. */
    const pinnedNames = (el: HTMLElement): HTMLElement => {
      const section = el.querySelector<HTMLElement>('section.editor')
      if (section === null) throw new Error('no section.editor')
      Object.defineProperty(section, 'clientWidth', { configurable: true, value: 1400 })
      act(() => tocOf().publish(TWO))
      return section
    }
    expect(pinnedNames(await mount(BODY, 1, { tableOfContents: 'pinned' })).style.getPropertyValue('--toc-width')).toBe('200px')
    act(() => root?.unmount())
    container?.remove()

    const onChangeTableOfContentsWidth = vi.fn()
    const el = await mount(BODY, 1, { tableOfContents: 'pinned', tableOfContentsWidth: 320, onChangeTableOfContentsWidth })
    const section = pinnedNames(el)
    expect(section.style.getPropertyValue('--toc-width')).toBe('320px')
    act(() => {
      el.querySelector('.toc__resize')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 1000 }))
    })
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 960 }))
      window.dispatchEvent(new MouseEvent('mouseup'))
    })
    expect(section.style.getPropertyValue('--toc-width')).toBe('360px')
    expect(onChangeTableOfContentsWidth).toHaveBeenCalledExactlyOnceWith(360)
  })

  it('Esc inside it hands the caret back to THIS page\'s editor', async () => {
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    act(() => tocOf().publish(TWO))
    act(() => el.querySelector<HTMLButtonElement>('.toc__rail')?.click())
    const name = el.querySelector<HTMLButtonElement>('.toc__name')
    if (name === null) throw new Error('the card did not open')
    vi.mocked(focusEditor).mockClear()
    act(() => {
      name.focus()
      name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(vi.mocked(focusEditor)).toHaveBeenCalledExactlyOnceWith(crepe())
    // A closed card stays mounted for its fade-out (`data-leaving`): no OPEN card is left.
    expect(el.querySelector('.toc__card:not([data-leaving])')).toBeNull()
  })

  it('the channel keeps its identity across a save cycle: the editor is not built again', async () => {
    await mount(BODY, 1, { tableOfContents: 'auto' })
    const before = tocOf()
    const built = createCrepeMock.mock.calls.length
    type(BODY + 'more\n')
    await pastDebounce()
    expect(createCrepeMock.mock.calls.length).toBe(built)
    expect(tocOf()).toBe(before)
  })
})

/**
 * The folded rows of the table of contents (YAZ-3939 D1): saved for THIS page in the app state, never
 * in the page. The flow: fold a row, close the page, open it again: the row is still folded.
 */
describe('CrepeHost table of contents folds (YAZ-3939)', () => {
  const TREE = [
    { level: 1, text: 'Overview' },
    { level: 2, text: 'Goals' },
    { level: 1, text: 'Design' },
    { level: 2, text: 'Keys' },
    { level: 1, text: 'Rollout' },
  ] as const
  let saved: string[]

  beforeEach(() => {
    saved = []
    vi.spyOn(storage, 'getTocFolds').mockImplementation(() => saved)
    vi.spyOn(storage, 'setTocFolds').mockImplementation((_root, _file, keys) => void (saved = [...keys]))
    vi.spyOn(storage, 'setFolds').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.mocked(storage.getTocFolds).mockRestore()
    vi.mocked(storage.setTocFolds).mockRestore()
    vi.mocked(storage.setFolds).mockRestore()
  })

  /** The names column of a 1400px page, as in the width test above. */
  const openNames = (el: HTMLElement): string[] => {
    const section = el.querySelector<HTMLElement>('section.editor')
    if (section === null) throw new Error('no section.editor')
    Object.defineProperty(section, 'clientWidth', { configurable: true, value: 1400 })
    act(() => tocOf().publish(TREE))
    return [...el.querySelectorAll('.toc__name')].map((name) => name.textContent ?? '')
  }

  it('a fold is saved for this page, the page itself never folds or saves, and the next open of the page shows the row folded', async () => {
    const el = await mount(BODY, 1, { tableOfContents: 'pinned' })
    expect(openNames(el)).toEqual(['Overview', 'Goals', 'Design', 'Keys', 'Rollout'])
    const jump = vi.fn()
    tocOf().bind({ jump, current: vi.fn(() => -1), rescan: vi.fn() })
    act(() => el.querySelectorAll<HTMLElement>('.toc__name')[2].querySelector<HTMLElement>('.toc__fold')?.click())
    expect(storage.setTocFolds).toHaveBeenLastCalledWith('/vault', PATH, [`1:${outlineFoldKeyStem('Design')}#0`])
    // The page itself never folds: its own folds are not written.
    expect(storage.setFolds).not.toHaveBeenCalled()
    expect([...el.querySelectorAll('.toc__name')].map((name) => name.textContent)).toEqual(['Overview', 'Goals', 'Design', 'Rollout'])
    expect(jump).not.toHaveBeenCalled()
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()

    act(() => root?.unmount())
    container?.remove()
    const again = await mount(BODY, 1, { tableOfContents: 'pinned' })
    expect(storage.getTocFolds).toHaveBeenLastCalledWith('/vault', PATH)
    expect(openNames(again)).toEqual(['Overview', 'Goals', 'Design', 'Rollout'])
  })
})

/**
 * "TOC made from" (YAZ-2700 D14): what THIS page's table of contents is built from, saved with the
 * page in the app state as its folds are. `storage` is spied, as in the fold tests below; the seam
 * to the engine is the channel the faked `createCrepe` was handed.
 */
describe('CrepeHost table of contents source (YAZ-2700 D14)', () => {
  let saved: TocSource | null

  beforeEach(() => {
    saved = null
    vi.spyOn(storage, 'getTocSource').mockImplementation(() => saved)
    vi.spyOn(storage, 'setTocSource').mockImplementation(() => undefined)
    // The page switch is saved too (YAZ-2950): kept out of the real store, which this file does not set up. No choice: the default decides (YAZ-3558 D1).
    vi.spyOn(storage, 'getTocSwitch').mockImplementation(() => undefined)
    vi.spyOn(storage, 'setTocSwitch').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.mocked(storage.getTocSource).mockRestore()
    vi.mocked(storage.setTocSource).mockRestore()
    vi.mocked(storage.getTocSwitch).mockRestore()
    vi.mocked(storage.setTocSwitch).mockRestore()
  })

  // "TOC made from" by its name: the cog has other pill groups now, "Code block width" and "Table width" (YAZ-4783 layer 2).
  const choices = (el: HTMLElement) => [...(menuIn(el)?.querySelectorAll<HTMLButtonElement>('[aria-label="TOC made from"] button') ?? [])]
  const pressed = (el: HTMLElement) => choices(el).map((button) => `${button.textContent}:${button.getAttribute('aria-pressed')}`)

  it('seeds from the app state: the saved source is in the channel when createCrepe gets it, before any scan, and pressed in the cog', async () => {
    saved = 'bullets'
    let atCreate: TocSource | null | undefined
    // The module fake's own editor, with one look at the channel at the moment the host hands it over.
    createCrepeMock.mockImplementationOnce((options) => {
      atCreate = options.toc?.getSource()
      return { md: options.defaultValue ?? '', onMarkdownUpdated: options.onMarkdownUpdated, create: () => Promise.resolve(), destroy: () => Promise.resolve() } as never
    })
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    expect(storage.getTocSource).toHaveBeenCalledWith('/vault', PATH)
    expect(atCreate).toBe('bullets')
    expect(tocOf().getSource()).toBe('bullets')
    clickCog(el)
    expect(pressed(el)).toEqual(['Auto:false', 'Headings:false', 'Bullets:true'])
    expect(storage.setTocSource).not.toHaveBeenCalled()
  })

  it('a page with no saved source is on Auto', async () => {
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    expect(tocOf().getSource()).toBeNull()
    clickCog(el)
    expect(pressed(el)).toEqual(['Auto:true', 'Headings:false', 'Bullets:false'])
  })

  it('a choice is written for THIS page and handed to the engine at once; Auto is written as null; the editor is not built again', async () => {
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    const built = createCrepeMock.mock.calls.length
    const rescan = vi.fn()
    tocOf().bind({ jump: vi.fn(), current: vi.fn(() => -1), rescan })
    clickCog(el)
    act(() => choices(el)[1].click())
    expect(storage.setTocSource).toHaveBeenLastCalledWith('/vault', PATH, 'headings')
    expect(tocOf().getSource()).toBe('headings')
    expect(rescan).toHaveBeenCalledTimes(1)
    expect(pressed(el)).toEqual(['Auto:false', 'Headings:true', 'Bullets:false'])
    act(() => choices(el)[0].click())
    expect(storage.setTocSource).toHaveBeenLastCalledWith('/vault', PATH, null)
    expect(tocOf().getSource()).toBeNull()
    expect(rescan).toHaveBeenCalledTimes(2)
    expect(createCrepeMock.mock.calls.length).toBe(built)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled() // the page's own file never hears of it
  })

  it('the control shows only where this page shows a table of contents: not with "Table of contents default" Off on a page with no choice, and not once the page turned its own off (YAZ-3558 S2)', async () => {
    saved = 'headings'
    const off = await mount(BODY, 1, { tableOfContents: 'auto', tocOnByDefault: false })
    clickCog(off)
    expect(menuIn(off)).not.toBeNull()
    expect(menuIn(off)?.querySelector('[aria-label="TOC made from"]') ?? null).toBeNull()
    act(() => root?.unmount())
    container?.remove()
    const el = await mount(BODY, 1, { tableOfContents: 'pinned' })
    clickCog(el)
    expect(pressed(el)).toEqual(['Auto:false', 'Headings:true', 'Bullets:false'])
    const row = [...(menuIn(el)?.querySelectorAll<HTMLButtonElement>(':scope > button') ?? [])].find((button) => button.textContent?.includes('Table of contents'))
    if (row === undefined) throw new Error('no "Table of contents" row')
    // The row writes the page (YAZ-4094 G4): its echo lands as `disk`, and the control follows it.
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    diskHas(BODY, 1)
    await act(async () => {
      row.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(menuIn(el)?.querySelector('[aria-label="TOC made from"]') ?? null).toBeNull()
    // Back on: the choice is still the saved one — hiding the control changed nothing.
    diskHas('---\ntoc: false\n---\n' + BODY, 2)
    await act(async () => {
      row.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(pressed(el)).toEqual(['Auto:false', 'Headings:true', 'Bullets:false'])
    expect(storage.setTocSource).not.toHaveBeenCalled()
  })
})

/**
 * The two page switches of YAZ-2700 in the cog: "Heading levels" (D12) and "Table of contents"
 * (D15). "Heading levels" is "Line numbers" again — this page's, kept by CrepeHost for as long as
 * its editor lives, and stored nowhere. "Table of contents" is saved since YAZ-2950, IN the page since
 * YAZ-4094 G4 (`toc: true | false` in its frontmatter), as "Section indent" is.
 */
describe('CrepeHost page switches: Heading levels and Table of contents (YAZ-2700 D12, YAZ-2950)', () => {
  const rows = (el: HTMLElement) => [...(menuIn(el)?.querySelectorAll<HTMLButtonElement>(':scope > button') ?? [])]
  const row = (el: HTMLElement, name: string): HTMLButtonElement => {
    const found = rows(el).find((button) => button.textContent?.startsWith(name))
    if (found === undefined) throw new Error(`no "${name}" row`)
    return found
  }
  /** Every `set…` door of the app state and the browser's own store, as the line-numbers case spies them — but `except`, a door the test spies itself. */
  const watchStores = (except: ReadonlyArray<keyof typeof storage> = []) => {
    const spies = [...(Object.keys(storage) as Array<keyof typeof storage>).filter((key) => key.startsWith('set') && !except.includes(key)).map((key) => vi.spyOn(storage, key)), vi.spyOn(Storage.prototype, 'setItem')]
    return {
      untouched: () => {
        for (const spy of spies) expect(spy, spy.getMockName()).not.toHaveBeenCalled()
      },
      restore: () => spies.forEach((spy) => spy.mockRestore()),
    }
  }
  /** The page opens again under a new path: a new editor, as after a rename or a closed tab. */
  const reopen = async (props: Partial<Parameters<typeof Editor>[0]> = {}): Promise<void> => {
    const renamed = '/vault/renamed.md'
    readFile.mockResolvedValueOnce({ path: renamed, content: BODY, mtime: 1, size: BODY.length })
    act(() => root!.render(<Editor root="/vault" path={renamed} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} {...props} />))
    await settle()
    await settle()
  }
  const pressCmdJ = (): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 'j', metaKey: true, bubbles: true, cancelable: true })
    act(() => void document.body.dispatchEvent(event))
    return event
  }

  it('"Heading levels" sets `data-heading-levels` on the scroller and clears it again, beside "Line numbers" and apart from it; nothing is stored, the Crepe is never recreated, and the page opened again starts with it off (D12)', async () => {
    const el = await mount(BODY)
    const host = el.querySelector<HTMLElement>('.editor-host')!
    const built = createCrepeMock.mock.calls.length
    const stores = watchStores()
    clickCog(el)
    expect(row(el, 'Heading levels').getAttribute('aria-pressed')).toBe('false')
    expect(host.hasAttribute('data-heading-levels')).toBe(false)
    act(() => row(el, 'Heading levels').click())
    expect(host.hasAttribute('data-heading-levels')).toBe(true)
    expect(row(el, 'Heading levels').getAttribute('aria-pressed')).toBe('true')
    expect(host.hasAttribute('data-line-numbers')).toBe(false)
    act(() => row(el, 'Heading levels').click())
    expect(host.hasAttribute('data-heading-levels')).toBe(false)
    act(() => row(el, 'Heading levels').click())
    stores.untouched()
    stores.restore()
    expect(createCrepeMock).toHaveBeenCalledTimes(built)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
    await reopen()
    expect(el.querySelector('.page-title__text')?.textContent).toBe('renamed')
    expect(el.querySelector('.editor-host')!.hasAttribute('data-heading-levels')).toBe(false)
  })

  /** The page's own switch rows write IN the page (YAZ-4094 G4): each click is one read and one write of the file. */
  const clickRow = async (el: HTMLElement, name: string): Promise<void> => {
    await act(async () => {
      row(el, name).click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
  }
  const written = (): string[] => writeFile.mock.calls.map(([body]) => body.content)
  const TOC_OFF = '---\ntoc: false\n---\n'
  const TOC_ON = '---\ntoc: true\n---\n'

  it('"Table of contents" is on for a page until the reader turns THIS page’s off: then no lines, no names and no ⌘J; the switch is written IN the page, `toc: false` and `toc: true`, never in the app state, and the next editor of the page starts with it (YAZ-2950 D1, YAZ-4094 G4)', async () => {
    let mtime = 10
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: ++mtime, size: body.content.length }))
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    act(() => tocOf().publish(TWO))
    expect(el.querySelector('nav.toc')).not.toBeNull()
    expect(pressCmdJ().defaultPrevented).toBe(true)
    const stores = watchStores()
    clickCog(el)
    expect(rows(el).map((button) => `${button.textContent}:${button.getAttribute('aria-pressed')}`)).toEqual(['Read only:false', ...(FRIENDS_ENABLED ? ['Share page with friend or group…:null'] : []), 'Line numbers:false', 'Section indent:false', 'Guide lines✓:true', 'Folding✓:true', 'Bullet threading:false', 'Heading levels:false', 'Table of contents✓:true'])
    diskHas(BODY, 1)
    await clickRow(el, 'Table of contents')
    expect(row(el, 'Table of contents').getAttribute('aria-pressed')).toBe('false')
    expect(el.querySelector('nav.toc')).toBeNull()
    expect(pressCmdJ().defaultPrevented).toBe(false)
    // On again writes `true` — a choice of its own, not the removal of the key.
    diskHas(TOC_OFF + BODY, 11)
    await clickRow(el, 'Table of contents')
    expect(el.querySelectorAll('.toc__line')).toHaveLength(2)
    expect(written()).toEqual([TOC_OFF + BODY, TOC_ON + BODY])
    stores.untouched()
    stores.restore()
    // A new editor on the same page — a duplicated tab, a new window, the app after a restart — reads the page.
    act(() => root?.unmount())
    el.remove()
    const again = await mount(TOC_OFF + BODY, 1, { tableOfContents: 'auto' })
    act(() => tocOf().publish(TWO))
    expect(again.querySelector('nav.toc')).toBeNull()
    clickCog(again)
    expect(row(again, 'Table of contents').getAttribute('aria-pressed')).toBe('false')
  })

  it('"Guide lines" follows Settings › "Guide lines default" until THIS page chooses: the row writes `guide-lines: false` IN the page, and the host carries only the page’s own choice — the app default is `.app`’s (YAZ-4094 D2)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const host = (el: HTMLElement) => el.querySelector<HTMLElement>('.editor-host')!
    const off = await mount(BODY, 1, { guideLinesOnByDefault: false })
    clickCog(off)
    expect(row(off, 'Guide lines').getAttribute('aria-pressed')).toBe('false')
    expect(host(off).hasAttribute('data-guide-lines')).toBe(false)
    act(() => root?.unmount())
    off.remove()
    const el = await mount(BODY)
    clickCog(el)
    expect(row(el, 'Guide lines').getAttribute('aria-pressed')).toBe('true')
    diskHas(BODY, 1)
    await clickRow(el, 'Guide lines')
    expect(written()).toEqual(['---\nguide-lines: false\n---\n' + BODY])
    expect(row(el, 'Guide lines').getAttribute('aria-pressed')).toBe('false')
    expect(host(el).dataset.guideLines).toBe('off')
  })

  it('"Bullet threading" follows Settings › "Bullet threading default" (off) until THIS page chooses: the row writes `bullet-threading` IN the page, both ways, and the host carries only the page’s own choice (YAZ-4432)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const host = (el: HTMLElement) => el.querySelector<HTMLElement>('.editor-host')!
    // No prop: the app default, off. The row is unchecked and the host says nothing, so `:root`'s default draws.
    const el = await mount(BODY)
    clickCog(el)
    expect(row(el, 'Bullet threading').getAttribute('aria-pressed')).toBe('false')
    expect(host(el).hasAttribute('data-threading')).toBe(false)
    diskHas(BODY, 1)
    await clickRow(el, 'Bullet threading')
    expect(written()).toEqual(['---\nbullet-threading: true\n---\n' + BODY])
    expect(row(el, 'Bullet threading').getAttribute('aria-pressed')).toBe('true')
    expect(host(el).dataset.threading).toBe('on')
    act(() => root?.unmount())
    el.remove()
    // The default On: the page's own `false` wins over it.
    writeFile.mockClear()
    const on = await mount(BODY, 1, { bulletThreadingOnByDefault: true })
    clickCog(on)
    expect(row(on, 'Bullet threading').getAttribute('aria-pressed')).toBe('true')
    expect(host(on).hasAttribute('data-threading')).toBe(false)
    diskHas(BODY, 1)
    await clickRow(on, 'Bullet threading')
    expect(written()).toEqual(['---\nbullet-threading: false\n---\n' + BODY])
    expect(row(on, 'Bullet threading').getAttribute('aria-pressed')).toBe('false')
    expect(host(on).dataset.threading).toBe('off')
    act(() => root?.unmount())
    on.remove()
    // A page that chose On stays on under the default Off: a new editor reads the page.
    const again = await mount('---\nbullet-threading: true\n---\n' + BODY, 1, { bulletThreadingOnByDefault: false })
    clickCog(again)
    expect(row(again, 'Bullet threading').getAttribute('aria-pressed')).toBe('true')
    expect(host(again).dataset.threading).toBe('on')
  })

  it('"Folding" off writes `folding: false` IN the page, takes the "Collapse all" button away and tells the editor once; a fold key then shows the message (YAZ-4094 F1, item 12)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const onNotice = vi.fn()
    const el = await mount(BODY, 1, { onNotice })
    const host = el.querySelector<HTMLElement>('.editor-host')!
    expect(el.querySelector('.fold-all__trigger')).not.toBeNull()
    clickCog(el)
    diskHas(BODY, 1)
    await clickRow(el, 'Folding')
    expect(written()).toEqual(['---\nfolding: false\n---\n' + BODY])
    expect(row(el, 'Folding').getAttribute('aria-pressed')).toBe('false')
    expect(host.dataset.folding).toBe('off')
    expect(el.querySelector('.fold-all__trigger')).toBeNull()
    expect(vi.mocked(showFolding)).toHaveBeenLastCalledWith(crepe(), false)
    // The editor was built with the switch on and its message; the host sends the change, never a remount.
    const options = createCrepeMock.mock.calls.at(-1)![0]
    expect(options.foldingOn?.()).toBe(false)
    options.onFoldingBlocked?.()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('Folding is off on this page. Turn it on in the page cog.')
  })

  it('a read-only page still changes its page switches: the row writes the key beside `readonly` (YAZ-4111 choice 2)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const LOCKED = '---\nreadonly: true\n---\n'
    const el = await mount(LOCKED + BODY)
    clickCog(el)
    diskHas(LOCKED + BODY, 1)
    await clickRow(el, 'Guide lines')
    expect(written()).toEqual(['---\nreadonly: true\nguide-lines: false\n---\n' + BODY])
    expect(row(el, 'Guide lines').getAttribute('aria-pressed')).toBe('false')
  })

  it('a read-only page still turns its "Bullet threading" on: the row writes the key beside `readonly` (YAZ-4432, the YAZ-4111 choice 2 rule)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const LOCKED = '---\nreadonly: true\n---\n'
    const el = await mount(LOCKED + BODY)
    clickCog(el)
    diskHas(LOCKED + BODY, 1)
    await clickRow(el, 'Bullet threading')
    expect(written()).toEqual(['---\nreadonly: true\nbullet-threading: true\n---\n' + BODY])
    expect(row(el, 'Bullet threading').getAttribute('aria-pressed')).toBe('true')
    expect(el.querySelector<HTMLElement>('.editor-host')!.dataset.threading).toBe('on')
  })

  it('a page whose frontmatter does not parse: the row changes nothing, writes nothing, and says so in one notice', async () => {
    const onNotice = vi.fn()
    const BAD = '---\na: [\n---\n'
    const el = await mount(BAD + BODY, 1, { onNotice })
    clickCog(el)
    diskHas(BAD + BODY, 1)
    await clickRow(el, 'Guide lines')
    expect(onNotice).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Guide lines could not change: frontmatter is not valid YAML/), 'error')
    expect(writeFile).not.toHaveBeenCalled()
    expect(row(el, 'Guide lines').getAttribute('aria-pressed')).toBe('true')
  })

  it('a toggle in another tab, another window or an agent lands as an outside change of the page, and this editor follows at once (YAZ-4094 G1)', async () => {
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    act(() => tocOf().publish(TWO))
    expect(el.querySelector('nav.toc')).not.toBeNull()
    diskHas(TOC_OFF + BODY, 2)
    diskHas(TOC_OFF + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    await settle()
    expect(el.querySelector('nav.toc')).toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('"Page width" follows Settings › Content width until THIS page chooses: the page\'s step goes on its scroller, a pill writes `page-width` IN the page, Default takes it away, and an outside change lands at once (YAZ-5640)', async () => {
    let mtime = 10
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: ++mtime, size: body.content.length }))
    const host = (el: HTMLElement) => el.querySelector<HTMLElement>('.editor-host')!
    const widths = (el: HTMLElement) => [...(menuIn(el)?.querySelectorAll<HTMLButtonElement>('[aria-label="Page width"] button') ?? [])]
    const pressed = (el: HTMLElement) => widths(el).map((button) => `${button.textContent}:${button.getAttribute('aria-pressed')}`)
    const pick = async (el: HTMLElement, label: string) => {
      await act(async () => {
        widths(el).find((button) => button.textContent === label)!.click()
        await vi.advanceTimersByTimeAsync(0)
      })
      await settle()
    }
    // A Narrow page while Settings says Full: the page's 640 px on its own scroller, over `.app`'s.
    const el = await mount('---\nstatus: draft\npage-width: narrow\n---\n' + BODY, 1, { contentWidth: 'full' })
    expect(host(el).style.getPropertyValue('--content-text-width')).toBe('640px')
    clickCog(el)
    expect(pressed(el)).toEqual(['Default:false', 'Narrow:true', 'Medium:false', 'Full:false'])
    expect(widths(el)[0].title).toBe('Default follows Settings › Appearance › Content width: Full')
    diskHas('---\nstatus: draft\npage-width: narrow\n---\n' + BODY, 1)
    await pick(el, 'Medium')
    expect(host(el).style.getPropertyValue('--content-text-width')).toBe('900px')
    expect(pressed(el)).toEqual(['Default:false', 'Narrow:false', 'Medium:true', 'Full:false'])
    diskHas('---\nstatus: draft\npage-width: medium\n---\n' + BODY, 11)
    await pick(el, 'Default')
    // No key: the scroller sets nothing, so it inherits Settings' width from `.app`.
    expect(host(el).style.getPropertyValue('--content-text-width')).toBe('')
    expect(written()).toEqual(['---\nstatus: draft\npage-width: medium\n---\n' + BODY, FM + BODY])
    expect(menuIn(el)).not.toBeNull() // the menu stays open
    // Another tab or an agent writes Full: this editor follows without a write of its own.
    writeFile.mockClear()
    diskHas('---\nstatus: draft\npage-width: full\n---\n' + BODY, 20)
    diskHas('---\nstatus: draft\npage-width: full\n---\n' + BODY, 20)
    await emit({ type: 'change', path: PATH, mtime: 20 })
    await settle()
    expect(host(el).style.getPropertyValue('--content-text-width')).toBe('200vw') // Full: the window at every page zoom (YAZ-5640 Decision 3)
    expect(pressed(el)).toEqual(['Default:false', 'Narrow:false', 'Medium:false', 'Full:true'])
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('with "Table of contents default" Off the cog still has the row, unchecked: a click turns THIS page on, in the look of "Pin default", with "TOC made from:" and ⌘J; the page writes `toc: true` and another page stays off (YAZ-3558 D1, S2, S3, S10, S13)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const el = await mount(BODY, 1, { tableOfContents: 'auto', tocOnByDefault: false })
    act(() => tocOf().publish(TWO))
    expect(el.querySelector('nav.toc')).toBeNull()
    expect(pressCmdJ().defaultPrevented).toBe(false)
    clickCog(el)
    expect(rows(el).map((button) => `${button.textContent}:${button.getAttribute('aria-pressed')}`)).toEqual(['Read only:false', ...(FRIENDS_ENABLED ? ['Share page with friend or group…:null'] : []), 'Line numbers:false', 'Section indent:false', 'Guide lines✓:true', 'Folding✓:true', 'Bullet threading:false', 'Heading levels:false', 'Table of contents:false'])
    expect(menuIn(el)?.querySelector('[aria-label="TOC made from"]') ?? null).toBeNull()
    diskHas(BODY, 1)
    await clickRow(el, 'Table of contents')
    expect(row(el, 'Table of contents').getAttribute('aria-pressed')).toBe('true')
    expect(menuIn(el)?.querySelector('[aria-label="TOC made from"]') ?? null).not.toBeNull()
    expect(el.querySelectorAll('.toc__line')).toHaveLength(2)
    expect(pressCmdJ().defaultPrevented).toBe(true)
    expect(written()).toEqual([TOC_ON + BODY])
    // Another page with no choice follows the default: off.
    await reopen({ tableOfContents: 'auto', tocOnByDefault: false })
    act(() => tocOf().publish(TWO))
    expect(el.querySelector('nav.toc')).toBeNull()
  })

  it('a page with no choice follows "Table of contents default" at once, in the same editor; a page with a choice keeps it through Off and On (YAZ-3558 S4–S7)', async () => {
    const render = (tocOnByDefault: boolean) => act(() => root!.render(<Editor root="/vault" path={PATH} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} tableOfContents="auto" tocOnByDefault={tocOnByDefault} />))
    let mtime = 1
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: ++mtime, size: body.content.length }))
    const el = await mount(BODY, 1, { tableOfContents: 'auto' })
    act(() => tocOf().publish(TWO))
    expect(el.querySelector('nav.toc')).not.toBeNull()
    // S6: Settings changes (this or another window), the open page with no choice follows, and nothing is written.
    render(false)
    expect(el.querySelector('nav.toc')).toBeNull()
    render(true)
    expect(el.querySelector('nav.toc')).not.toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
    // S4: the page turns its own off; the default goes Off and On again, and the page stays off.
    clickCog(el)
    diskHas(BODY, 1)
    await clickRow(el, 'Table of contents')
    for (const value of [false, true]) {
      render(value)
      expect(el.querySelector('nav.toc')).toBeNull()
    }
    // S5, S7: the page turns its own on; the default goes Off and On again, and the page stays on.
    diskHas(TOC_OFF + BODY, 2)
    await clickRow(el, 'Table of contents')
    for (const value of [false, true]) {
      render(value)
      expect(el.querySelector('nav.toc')).not.toBeNull()
    }
    expect(written()).toEqual([TOC_OFF + BODY, TOC_ON + BODY])
  })
})

describe('CrepeHost frontmatter-only external changes (GRO-2186)', () => {
  it('absorbs a property write while clean: no reload, no conflict bar, next save carries the new frontmatter and mtime', async () => {
    const el = await mount(FM + BODY)
    diskHas(FM2 + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(el.querySelector('.conflict-bar')).toBeNull()
    // The refreshed frontmatter + baseline mtime show up in the next save.
    type('# Hello\n\nedited\n')
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls[0]?.[0]).toEqual({ path: PATH, content: `${FM2}# Hello\n\nedited\n`, expectedMtime: 2 })
  })

  it('absorbs a property write while dirty: body edits kept, no conflict bar, save uses the new frontmatter and mtime', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    diskHas(FM2 + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(crepe().md).toBe('# Hello\n\nunsaved edit\n')
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls[0]?.[0]).toEqual({ path: PATH, content: `${FM2}# Hello\n\nunsaved edit\n`, expectedMtime: 2 })
  })

  it('a real body change on disk while dirty still shows the conflict bar', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    diskHas(FM + '# Someone else\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')?.textContent).toContain('File changed on disk.')
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(crepe().md).toBe('# Hello\n\nunsaved edit\n')
  })

  it('a real body change on disk while dirty merges when the merge can place the typing: no bar, the merged page saves on the new mtime (YAZ-3704 D1)', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    mergeExternalMock.mockImplementationOnce((fake) => {
      ;(fake as unknown as FakeCrepe).md = '# Hello AI\n\nunsaved edit\n'
      return 'merged'
    })
    diskHas(FM + '# Hello AI\n\nsome text\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    // The base is the body as last read; the new body comes without its frontmatter; not quiet.
    expect(mergeExternalMock).toHaveBeenCalledWith(expect.anything(), BODY, '# Hello AI\n\nsome text\n', false)
    expect(el.querySelector('.conflict-bar')).toBeNull()
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls[0]?.[0]).toEqual({ path: PATH, content: `${FM}# Hello AI\n\nunsaved edit\n`, expectedMtime: 2 })
    // The watcher's echo of that save is skipped: nothing is read again.
    const reads = readFile.mock.calls.length
    await emit({ type: 'change', path: PATH, mtime: 99 })
    expect(readFile.mock.calls.length).toBe(reads)
  })

  it('a save the disk refuses goes to the merge first: merged, no bar flashes, the merged page saves (YAZ-3704 D1)', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    const next = FM + '# Hello AI\n\nsome text\n'
    writeFile.mockRejectedValueOnce(new BridgeRequestError('CONFLICT', 'newer on disk', 2))
    diskHas(next, 2) // the save's own check: the body moved, so a real refusal
    diskHas(next, 2) // the editor's read for the merge
    mergeExternalMock.mockImplementationOnce((fake) => {
      ;(fake as unknown as FakeCrepe).md = '# Hello AI\n\nunsaved edit\n'
      return 'merged'
    })
    await pastDebounce()
    expect(mergeExternalMock).toHaveBeenCalledTimes(1)
    expect(el.querySelector('.conflict-bar')).toBeNull()
    // The watcher's event for the same outside write was already landed: no second merge.
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(mergeExternalMock).toHaveBeenCalledTimes(1)
    await pastDebounce()
    expect(writeFile).toHaveBeenLastCalledWith({ path: PATH, content: `${FM}# Hello AI\n\nunsaved edit\n`, expectedMtime: 2 })
  })

  it('Reload lands the last saved body quietly first, so only the outside changes glow, never the dropped typing (YAZ-3704)', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    diskHas(FM + '# Someone else\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')).not.toBeNull()
    diskHas(FM + '# Someone else\n', 2) // reload() reads
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.conflict-bar button')].find((b) => b.textContent === 'Reload')!.click())
    await settle()
    // First the body as last saved, quietly; then the new file, which the change list hears.
    expect(applyExternalMock.mock.calls.map(([, body, quiet]) => [body, quiet])).toEqual([
      [BODY, true],
      ['# Someone else\n', false],
    ])
    expect(el.querySelector('.conflict-bar')).toBeNull()
  })

  it('a save the disk refuses shows the bar when the merge cannot place the typing (YAZ-3704 D2)', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    writeFile.mockRejectedValueOnce(new BridgeRequestError('CONFLICT', 'newer on disk', 2))
    diskHas(FM + '# Someone else\n', 2)
    diskHas(FM + '# Someone else\n', 2)
    await pastDebounce()
    expect(mergeExternalMock).toHaveBeenCalledTimes(1)
    expect(el.querySelector('.conflict-bar')?.textContent).toContain('File changed on disk.')
    expect(crepe().md).toBe('# Hello\n\nunsaved edit\n')
  })

  /** The channel the host handed `createCrepe` (YAZ-3704 D6): the one the one-line note reads. */
  const outsideChannel = () => {
    const channel = createCrepeMock.mock.calls.at(-1)?.[0].outsideChanges
    if (channel === undefined) throw new Error('no outside changes channel')
    return channel
  }

  it('the one-line note of outside changes sits in the conflict bar\'s place and hides while that bar shows (YAZ-3704 D6)', async () => {
    const el = await mount(FM + BODY)
    act(() => outsideChannel().sync({ count: 2, wholePage: false, fadesAt: null }))
    expect(el.querySelector('.outside-changes-bar')?.textContent).toContain('2 outside changes in this page')
    type('# Hello\n\nunsaved edit\n')
    diskHas(FM + '# Someone else\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')?.textContent).toContain('File changed on disk.')
    expect(el.querySelector('.outside-changes-bar')).toBeNull()
    // Keep mine solves the conflict: the page comes back.
    await act(async () => {
      ;[...el.querySelectorAll<HTMLButtonElement>('.conflict-bar button')].find((b) => b.textContent === 'Keep mine')?.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(el.querySelector('.outside-changes-bar')?.textContent).toContain('2 outside changes in this page')
  })

  it('an outside rewrite that rebuilds the page says "whole page"; a quiet rebuild (a copy of this tab) does not (YAZ-3704)', async () => {
    await mount(FM + BODY)
    const markWholePage = vi.spyOn(outsideChannel(), 'markWholePage')
    applyExternalMock.mockReturnValueOnce('rebuilt')
    diskHas(FM + '# Rewritten\n', 2)
    diskHas(FM + '# Rewritten\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(markWholePage).toHaveBeenCalledTimes(1)
    applyExternalMock.mockReturnValueOnce('rebuilt')
    diskHas(FM + '# Rewritten by my other tab\n', 3)
    diskHas(FM + '# Rewritten by my other tab\n', 3)
    await act(async () => {
      announceTwinSave(PATH, 3)
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(applyExternalMock).toHaveBeenLastCalledWith(expect.anything(), '# Rewritten by my other tab\n', true)
    expect(markWholePage).toHaveBeenCalledTimes(1)
  })

  it('the Glow setting reaches the editor through the channel and rebuilds no editor (YAZ-3704 D5)', async () => {
    readFile.mockResolvedValueOnce({ path: PATH, content: FM + BODY, mtime: 1, size: (FM + BODY).length })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const props = { root: '/vault', path: PATH, watch, onOpenFile: openFile, commentsOrder: 'oldest' as const, onChangeCommentsOrder: noop, wikilinks: createWikilinkResolveSource(), onRetitle: noop }
    act(() => root?.render(<Editor {...props} outsideChangeGlow="5m" />))
    await settle()
    await settle()
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(outsideChannel().getGlow()).toBe('5m')
    act(() => root?.render(<Editor {...props} outsideChangeGlow="off" />))
    await settle()
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(outsideChannel().getGlow()).toBe('off')
  })

  it('a page’s own glow wins over the Glow setting; Keep in the bar writes `outside-glow: until-checked` IN the page (YAZ-4272 D2, demo)', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 2, size: body.content.length }))
    const PAGE = '---\noutside-glow: 5m\n---\n'
    const el = await mount(PAGE + BODY)
    expect(outsideChannel().getGlow()).toBe('5m')
    act(() => outsideChannel().sync({ count: 1, wholePage: false, fadesAt: Date.now() + 300_000 }))
    expect(el.querySelector('.outside-changes-bar__fade')?.textContent).toBe('fades in 5:00')
    diskHas(PAGE + BODY, 1)
    await act(async () => {
      ;[...el.querySelectorAll<HTMLButtonElement>('.outside-changes-bar button')].find((b) => b.textContent === 'Keep')?.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual(['---\noutside-glow: until-checked\n---\n' + BODY])
    await settle()
    expect(outsideChannel().getGlow()).toBe('until-checked')
  })

  it('a real body change on disk while clean still reloads the document', async () => {
    const el = await mount(FM + BODY)
    const next = FM + '# Someone else\n'
    diskHas(next, 2)
    diskHas(next, 2) // reload() re-reads
    await emit({ type: 'change', path: PATH, mtime: 2 })
    // A reload is a DIFF apply, never a rebuild (YAZ-1347).
    expect(applyExternalMock).toHaveBeenCalledWith(expect.anything(), '# Someone else\n', false)
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(el.querySelector('.conflict-bar')).toBeNull()
    // The applied body IS the new baseline: no dirty state, no echo save back to disk (YAZ-1352).
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it("only the user's own edit says onUserEdit (YAZ-2648 D2, S23, S24): a body reloaded from disk, a property write and a comment the user posts do not, the first typed change does, once per save cycle", async () => {
    const onUserEdit = vi.fn()
    await mount(FM + BODY, 1, { onUserEdit })
    // A property write from outside: absorbed, the body untouched.
    diskHas(FM2 + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    // A body change from outside: reloaded as a diff, and the listener then reports the new text as any change.
    const next = FM2 + '# Someone else\n'
    diskHas(next, 3)
    diskHas(next, 3) // reload() re-reads
    await emit({ type: 'change', path: PATH, mtime: 3 })
    expect(applyExternalMock).toHaveBeenCalledWith(expect.anything(), '# Someone else\n', false)
    type('# Someone else\n')
    await pastDebounce()
    expect(onUserEdit).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()

    // A comment the user posts is a write of the properties block, not an edit of the page (S24).
    act(() => container!.querySelector<HTMLButtonElement>('.comments__header')?.click())
    const box = container!.querySelector<HTMLTextAreaElement>('.comments textarea.comments__textarea')!
    diskHas(next, 3)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, 'A remark')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.comments .btn--primary')?.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(writeFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: PATH, content: expect.stringContaining('A remark') }))
    expect(onUserEdit).not.toHaveBeenCalled()
    writeFile.mockClear()

    // The user types: the page turns unsaved, and that is the signal.
    type('# Someone else\n\nmine\n')
    expect(onUserEdit).toHaveBeenCalledExactlyOnceWith(PATH)
    type('# Someone else\n\nmine too\n')
    expect(onUserEdit).toHaveBeenCalledTimes(1)
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    type('# Someone else\n\nmine three\n')
    expect(onUserEdit).toHaveBeenCalledTimes(2)
  })

  it('absorbs frontmatter added to a page that had none', async () => {
    const el = await mount(BODY)
    type('# Hello\n\nunsaved edit\n')
    diskHas(FM + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(setMarkdownMock).not.toHaveBeenCalled()
    await pastDebounce()
    expect(writeFile.mock.calls[0]?.[0]).toEqual({ path: PATH, content: `${FM}# Hello\n\nunsaved edit\n`, expectedMtime: 2 })
  })

  it('absorbs a property write after an autosave: the saved body is the comparison key', async () => {
    await mount(FM + BODY)
    type('# Hello\n\nsaved edit\n')
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1) // mtime 99 now on disk
    const el = container as HTMLElement
    diskHas(`${FM2}# Hello\n\nsaved edit\n`, 100)
    await emit({ type: 'change', path: PATH, mtime: 100 })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(setMarkdownMock).not.toHaveBeenCalled()
    type('# Hello\n\nsaved edit two\n')
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(2)
    expect(writeFile.mock.calls[1]?.[0]).toEqual({ path: PATH, content: `${FM2}# Hello\n\nsaved edit two\n`, expectedMtime: 100 })
  })

  it('a CRLF page: frontmatter-only change is matched byte-for-byte and absorbed', async () => {
    const fmCrlf = '---\r\nstatus: draft\r\n---\r\n'
    const fm2Crlf = '---\r\nstatus: done\r\n---\r\n'
    const bodyCrlf = '# Hello\r\n\r\nsome text\r\n'
    const el = await mount(fmCrlf + bodyCrlf)
    diskHas(fm2Crlf + bodyCrlf, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(setMarkdownMock).not.toHaveBeenCalled()
    type('edited\r\n')
    await pastDebounce()
    expect(writeFile.mock.calls[0]?.[0]).toEqual({ path: PATH, content: `${fm2Crlf}edited\r\n`, expectedMtime: 2 })
  })
})

/**
 * A page starts from a page view (YAZ-2951 D1, D4): a duplicated tab, or the active tab of a new
 * window, opens with its source's drill-in, live folds, scroll spot and text size. And each editor
 * answers `readPageView` for its tab with its own page view now.
 */
describe('in the mini window the page zoom is the window\'s (YAZ-5607)', () => {
  it('a page starts at the window\'s zoom, over its own start, and its zoom pill writes the window\'s memory', async () => {
    const memory = { current: 75 as number | null }
    readFile.mockResolvedValueOnce({ path: PATH, content: FM + BODY, mtime: 1, size: 1 })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() =>
      root?.render(
        <PageZoomMemory.Provider value={memory}>
          <Editor root="/vault" path={PATH} watch={watch} onOpenFile={openFile} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} onRetitle={noop} startView={{ scrollTop: 0, zoomKey: null, folds: [], magnification: 125 }} />
        </PageZoomMemory.Provider>,
      ),
    )
    await settle()
    await settle()
    expect(container.querySelector('.document-zoom__value')!.textContent).toBe('75%')
    expect(container.querySelector<HTMLElement>('.editor-host')!.style.getPropertyValue('--document-zoom')).toBe('0.75')
    act(() => container!.querySelector<HTMLElement>('[aria-label="Zoom in"]')!.click())
    expect(container.querySelector('.document-zoom__value')!.textContent).toBe('90%')
    expect(memory.current).toBe(90)
  })
})

describe('a page starts from a page view, and tells its own (YAZ-2951)', () => {
  const VIEW: PageView = { scrollTop: 420, zoomKey: 'l2 a:1', folds: ['abc:0', 'h:def:0'], magnification: 125 }
  /** The caret grab moves the scroller to 5, as a real focus can. */
  const grabScrolls = () =>
    vi.mocked(focusEditor).mockImplementation(() => {
      const host = container?.querySelector<HTMLElement>('.editor-host')
      if (host) host.scrollTop = 5
    })
  const crepeOptions = (): CreateCrepeOptions => createCrepeMock.mock.calls.at(-1)![0] as unknown as CreateCrepeOptions
  beforeEach(() => {
    vi.spyOn(storage, 'getFolds').mockReturnValue(['stored:0'])
    vi.spyOn(storage, 'setFolds').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.mocked(focusEditor).mockReset()
    vi.mocked(getZoomKeyOf).mockReset()
    vi.mocked(moveCaretIntoZoom).mockReset()
    vi.mocked(storage.getFolds).mockRestore()
    vi.mocked(storage.setFolds).mockRestore()
  })

  it('starts with the view\'s folds (not the stored ones), drill-in and text size; the seed is not written until a fold changes (S2, S5, S10)', async () => {
    const el = await mount(FM + BODY, 1, { startView: VIEW })
    const opts = crepeOptions()
    expect([...(opts.folding?.seedCollapsedKeys?.() ?? [])]).toEqual(['abc:0'])
    expect([...(opts.headingFolding?.seedCollapsedKeys?.() ?? [])]).toEqual(['h:def:0'])
    expect(storage.getFolds).not.toHaveBeenCalled()
    expect(opts.zoom?.startKey).toBe('l2 a:1')
    expect(el.querySelector<HTMLElement>('.editor-host')!.style.getPropertyValue('--document-zoom')).toBe('1.25')
    expect(el.querySelector('.document-zoom__value')!.textContent).toBe('125%')
    // Each plugin reports its keys once as the editor opens: that is the seed, not a change.
    opts.folding?.onCollapsedKeysChange?.(['abc:0'])
    opts.headingFolding?.onCollapsedKeysChange?.(['h:def:0'])
    expect(storage.setFolds).not.toHaveBeenCalled()
    // A fold in the copy writes, as before: the last writer wins.
    opts.folding?.onCollapsedKeysChange?.(['abc:0', 'new:0'])
    expect(storage.setFolds).toHaveBeenLastCalledWith('/vault', PATH, ['abc:0', 'new:0', 'h:def:0'])
  })

  it('a mount with no view reads the stored folds, starts not drilled in at 100%, and writes the mount report as before', async () => {
    const el = await mount(FM + BODY)
    const opts = crepeOptions()
    expect([...(opts.folding?.seedCollapsedKeys?.() ?? [])]).toEqual(['stored:0'])
    expect(opts.zoom?.startKey ?? null).toBeNull()
    expect(el.querySelector('.document-zoom__value')!.textContent).toBe('100%')
    opts.folding?.onCollapsedKeysChange?.(['stored:0'])
    expect(storage.setFolds).toHaveBeenLastCalledWith('/vault', PATH, ['stored:0'])
  })

  it('sets the scroller\'s scrollTop once the content lands, after the caret grab that may scroll; a later prop is never applied (S6)', async () => {
    grabScrolls() // it runs before the start is applied
    const el = await mount(FM + BODY, 1, { startView: VIEW })
    const host = el.querySelector<HTMLElement>('.editor-host')!
    expect(focusEditor).toHaveBeenCalled()
    expect(host.scrollTop).toBe(420)
    // A new index source builds the editor again: the start is spent, and a new prop is not read.
    vi.mocked(focusEditor).mockReset()
    host.scrollTop = 0
    const built = createCrepeMock.mock.calls.length
    await act(async () => root?.render(<Editor root="/vault" path={PATH} watch={watch} onOpenFile={openFile} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} onRetitle={noop} startView={{ ...VIEW, scrollTop: 999, zoomKey: 'other:0' }} />))
    await settle()
    expect(createCrepeMock.mock.calls.length).toBe(built + 1)
    expect(host.scrollTop).toBe(0)
    expect(crepeOptions().zoom?.startKey ?? null).toBeNull()
  })

  it('YAZ-5164: a view with a place in the text (Explore\'s reading layer) is put back by that place, after the caret grab; its px are the fallback when the block is not drawn', async () => {
    const order: string[] = []
    vi.mocked(focusEditor).mockImplementation(() => void order.push('focus'))
    vi.mocked(showPagePlace).mockImplementation(() => {
      order.push('place')
      return true
    })
    const top = { pos: 40, offset: -12 }
    const el = await mount(FM + BODY, 1, { startView: { ...VIEW, top } })
    const host = el.querySelector<HTMLElement>('.editor-host')!
    expect(showPagePlace).toHaveBeenCalledWith(expect.anything(), host, top)
    expect(order.slice(0, 2)).toEqual(['focus', 'place'])
    // The place was shown: the px of the other view are not used.
    expect(host.scrollTop).toBe(0)
    act(() => root?.unmount())
    root = null
    vi.mocked(showPagePlace).mockReset().mockReturnValue(false)
    const again = await mount(FM + BODY, 1, { startView: { ...VIEW, top } })
    expect(again.querySelector<HTMLElement>('.editor-host')!.scrollTop).toBe(420)
  })

  it('puts the caret in the start drill-in once the editor is made, before the caret grab', async () => {
    const order: string[] = []
    vi.mocked(moveCaretIntoZoom).mockImplementation(() => {
      order.push('caret')
      return true
    })
    vi.mocked(focusEditor).mockImplementation(() => {
      order.push('focus')
    })
    await mount(FM + BODY, 1, { startView: VIEW })
    expect(order).toEqual(['caret', 'focus'])
  })

  it('YAZ-3737 D3: a woken tab (or a copy) gets its caret back after the drill-in and before the caret grab; a view with none sets no caret', async () => {
    const order: string[] = []
    vi.mocked(moveCaretIntoZoom).mockImplementation(() => {
      order.push('zoom')
      return true
    })
    vi.mocked(placeCaret).mockImplementation((_crepe, at) => {
      order.push(`caret ${at.anchor}-${at.head}`)
    })
    vi.mocked(focusEditor).mockImplementation(() => {
      order.push('focus')
    })
    await mount(FM + BODY, 1, { startView: { ...VIEW, selection: { anchor: 30, head: 9 } } })
    expect(order).toEqual(['zoom', 'caret 30-9', 'focus'])
    vi.mocked(placeCaret).mockClear()
    act(() => root?.unmount())
    root = null
    await mount(FM + BODY, 1, { startView: VIEW })
    expect(placeCaret).not.toHaveBeenCalled()
    vi.mocked(placeCaret).mockReset()
  })

  it('YAZ-3737 S7: a tab that mounts behind the page on show (a hover wake) takes no caret grab; its caret and scroll still come back', async () => {
    const el = await mount(FM + BODY, 1, { startView: { ...VIEW, selection: { anchor: 3, head: 3 } }, behind: true })
    expect(focusEditor).not.toHaveBeenCalled()
    expect(placeCaret).toHaveBeenCalledWith(expect.anything(), { anchor: 3, head: 3 })
    expect(el.querySelector<HTMLElement>('.editor-host')!.scrollTop).toBe(420)
    vi.mocked(placeCaret).mockReset()
  })

  it('YAZ-3737 S24: a file that changed on disk while its tab slept wakes with the new text and no conflict bar; the kept view still applies', async () => {
    const el = await mount(FM + BODY, 1)
    expect(createCrepeMock.mock.calls.at(-1)![0].defaultValue).toBe(BODY)
    // Asleep: the clean editor unmounts. An agent rewrites the file meanwhile.
    act(() => root?.unmount())
    root = null
    el.remove()
    const woken = await mount(`${FM}# Hello\n\nnew text from disk\n`, 9, { startView: VIEW })
    expect(createCrepeMock.mock.calls.at(-1)![0].defaultValue).toBe('# Hello\n\nnew text from disk\n')
    expect(woken.querySelector('.conflict-bar')).toBeNull()
    expect(woken.querySelector<HTMLElement>('.editor-host')!.scrollTop).toBe(420)
  })

  it('a page view that is not drilled in does not ask to move the caret', async () => {
    await mount(FM + BODY, 1, { startView: { ...VIEW, zoomKey: null } })
    expect(focusEditor).toHaveBeenCalled()
    expect(moveCaretIntoZoom).not.toHaveBeenCalled()
  })

  it('a mount with no start leaves the scroller where the caret grab put it', async () => {
    grabScrolls()
    const el = await mount(FM + BODY)
    expect(el.querySelector<HTMLElement>('.editor-host')!.scrollTop).toBe(5)
  })

  it('answers readPageView for its tab with the LIVE view: folds, drill-in, scroll and text size now (D4)', async () => {
    const el = await mount(FM + BODY)
    el.dataset.tab = 't1'
    const opts = crepeOptions()
    opts.folding?.onCollapsedKeysChange?.(['b:0'])
    opts.headingFolding?.onCollapsedKeysChange?.(['h:c:0'])
    vi.mocked(getZoomKeyOf).mockReturnValue('l1 a:0')
    el.querySelector<HTMLElement>('.editor-host')!.scrollTop = 77
    act(() => { el.querySelector('.editor-mount')!.dispatchEvent(new CustomEvent(ZOOM_EVENT, { detail: 1, bubbles: true, cancelable: true })) })
    vi.mocked(getCaretOf).mockReturnValueOnce({ anchor: 40, head: 12 })
    expect(readPageView('t1')).toEqual({ scrollTop: 77, zoomKey: 'l1 a:0', folds: ['b:0', 'h:c:0'], magnification: 125, selection: { anchor: 40, head: 12 } })
    // Unmounted: the tab has no editor to ask.
    act(() => root?.unmount())
    root = null
    expect(readPageView('t1')).toBeUndefined()
  })
})

/**
 * Copies of one file (YAZ-2940 D4, S23): a save tells the file's other editors in this window at
 * once, through `twinEditors.ts`, without waiting for the watcher. They answer with the same
 * code the watcher drives: a clean copy reloads as a diff, a dirty copy shows the conflict bar,
 * and the editor that saved skips its own announce by the echo check.
 */
describe('copies of one file hear a save at once (YAZ-2940 D4, S23)', () => {
  const NEXT = '# Hello\n\nfrom the other copy\n'

  it('a dirty copy merges the other copy\'s save quietly: it is the user\'s own typing (YAZ-3704)', async () => {
    await mount(FM + BODY)
    type('# Hello\n\nmy unsaved edit\n')
    diskHas(FM + NEXT, 7)
    mergeExternalMock.mockReturnValueOnce('merged')
    await act(async () => {
      announceTwinSave(PATH, 7)
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(mergeExternalMock).toHaveBeenCalledWith(expect.anything(), BODY, NEXT, true)
  })

  it('a dirty copy shows the conflict bar and keeps its text', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nmy unsaved edit\n')
    diskHas(FM + NEXT, 7)
    await act(async () => {
      announceTwinSave(PATH, 7)
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(el.querySelector('.conflict-bar')?.textContent).toContain('File changed on disk.')
    expect(applyExternalMock).not.toHaveBeenCalled()
    expect(crepe().md).toBe('# Hello\n\nmy unsaved edit\n')
  })

  it('two editors on one path: the one that saves skips its own announce, the twin reloads before any watcher event', async () => {
    const file: FileResponse = { path: PATH, content: FM + BODY, mtime: 1, size: (FM + BODY).length }
    readFile.mockResolvedValueOnce(file)
    readFile.mockResolvedValueOnce(file)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const props = { root: '/vault', path: PATH, watch, onOpenFile: openFile, commentsOrder: 'oldest' as const, onChangeCommentsOrder: noop, wikilinks: createWikilinkResolveSource(), onRetitle: noop }
    act(() =>
      root?.render(
        <>
          <Editor {...props} />
          <Editor {...props} />
        </>,
      ),
    )
    await settle()
    await settle()
    const [a, b] = createCrepeMock.mock.results.map((r) => r.value as FakeCrepe)
    expect(createCrepeMock).toHaveBeenCalledTimes(2)
    const reads = readFile.mock.calls.length
    // Type in copy A; its save lands with mtime 99 (beforeEach's writeFile).
    act(() => {
      a.md = NEXT
      a.onMarkdownUpdated?.(NEXT)
    })
    diskHas(FM + NEXT, 99) // B's read of the change
    diskHas(FM + NEXT, 99) // B's reload() re-reads
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    // Only B read the disk (twice: the change check and the reload); A took its announce as an echo.
    expect(readFile.mock.calls.length).toBe(reads + 2)
    expect(applyExternalMock).toHaveBeenCalledExactlyOnceWith(b, NEXT, true) // quiet: the user's own typing (YAZ-3704)
    expect(b.md).toBe(NEXT)
    expect(container.querySelector('.conflict-bar')).toBeNull()
    // The watcher's event for that write is an echo for both copies now.
    await emit({ type: 'change', path: PATH, mtime: 99 })
    expect(readFile.mock.calls.length).toBe(reads + 2)
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1) // B's reloaded text is its baseline: no save back
  })
})

/**
 * Open a row in a window (YAZ-4547 D14): the card holds a real `Editor` on the page, the tab itself in a pop-up, so the
 * twin rule covers a page that is also open in a tab, and the card shows the page's Properties panel.
 */
describe('the page window holds a real editor (YAZ-4547)', () => {
  const NEXT = '# Hello\n\nfrom the card\n'

  async function mountWithCard() {
    const file: FileResponse = { path: PATH, content: FM + BODY, mtime: 1, size: (FM + BODY).length }
    readFile.mockResolvedValueOnce(file)
    readFile.mockResolvedValueOnce(file)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const props = { root: '/vault', path: PATH, watch, onOpenFile: openFile, commentsOrder: 'oldest' as const, onChangeCommentsOrder: noop, wikilinks: createWikilinkResolveSource(), onRetitle: noop }
    act(() =>
      root?.render(
        <>
          <div className="tab-copy">
            <Editor {...props} />
          </div>
          <section className="editor">
            <PageWindow renderEditor={(path) => <Editor {...props} path={path} />} link={pageWindowLink()} titleOf={() => 'page'} memory={pageWindowMemory(PATH)} onOpenInTab={noop} onClose={noop} />
          </section>
        </>,
      ),
    )
    await settle()
    await settle()
    return container
  }

  /** The card alone on PATH, with ‹ › over PATH then OTHER. */
  const OTHER = '/vault/other.md'
  async function mountCardAlone(onClose = noop) {
    readFile.mockResolvedValueOnce({ path: PATH, content: FM + BODY, mtime: 1, size: (FM + BODY).length })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const props = { root: '/vault', path: PATH, watch, onOpenFile: openFile, commentsOrder: 'oldest' as const, onChangeCommentsOrder: noop, wikilinks: createWikilinkResolveSource(), onRetitle: noop }
    const link = pageWindowLink()
    link.rows = [PATH, OTHER].map((path) => ({ record: { path } }) as Row)
    act(() =>
      root?.render(
        <section className="editor">
          <PageWindow renderEditor={(path) => <Editor {...props} path={path} />} link={link} titleOf={() => 'page'} memory={pageWindowMemory(PATH)} onOpenInTab={noop} onClose={onClose} />
        </section>,
      ),
    )
    await settle()
    await settle()
  }

  it('a step with unsaved typing saves the page before the next page mounts (5E Speed)', async () => {
    await mountCardAlone()
    type('# Hello\n\ntyped in the card\n')
    expect(writeFile).not.toHaveBeenCalled()
    readFile.mockResolvedValueOnce({ path: OTHER, content: BODY, mtime: 1, size: BODY.length })
    act(() => container!.querySelector<HTMLButtonElement>('[aria-label="Next row"]')!.click())
    await settle()
    expect(writeFile.mock.calls.map(([body]) => [body.path, body.content])).toEqual([[PATH, `${FM}# Hello\n\ntyped in the card\n`]])
    expect(readFile.mock.calls.at(-1)?.[0]).toBe(OTHER)
  })

  it('a rename of its page moves the card\'s editor to the new path: unsaved typing and new typing save there (YAZ-4544)', async () => {
    const NEW = '/vault/renamed.md'
    await mountCardAlone()
    type('# Hello\n\nbefore the rename\n')
    readFile.mockResolvedValueOnce({ path: NEW, content: FM + BODY, mtime: 2, size: (FM + BODY).length })
    // App's `file:renamed`, in its order: retire the editors at the old path, then the card follows.
    act(() => {
      carryEditorAcrossRename(PATH, NEW)
      renamePageWindows(PATH, NEW)
    })
    await settle()
    await settle()
    type('# Hello\n\nafter the rename\n')
    await pastDebounce()
    expect(writeFile.mock.calls.map(([body]) => body.path)).toEqual([NEW])
    expect(writeFile.mock.calls[0]?.[0].content).toBe(`${FM}# Hello\n\nafter the rename\n`)
  })

  it('unsaved editor text survives an external rename retargeting without further typing and never writes to the old path (YAZ-6438)', async () => {
    const NEW = '/vault/external-renamed.md'
    await mountCardAlone()
    const unsaved = '# Hello\n\nunsaved text typed before external rename\n'
    type(unsaved)
    expect(writeFile).not.toHaveBeenCalled()
    readFile.mockResolvedValueOnce({ path: NEW, content: FM + BODY, mtime: 2, size: (FM + BODY).length })
    act(() => {
      carryEditorAcrossRename(PATH, NEW)
      renamePageWindows(PATH, NEW)
    })
    await settle()
    await settle()
    await pastDebounce()
    expect(writeFile.mock.calls.map(([body]) => body.path)).toEqual([NEW])
    expect(writeFile.mock.calls[0]?.[0].content).toBe(`${FM}${unsaved}`)
  })

  it('a delete of its page closes the card, and writes nothing (YAZ-4544)', async () => {
    const onClose = vi.fn()
    await mountCardAlone(onClose)
    type('# Hello\n\nunsaved\n')
    act(() => {
      retireDeletedPath(PATH)
      dropPageWindowsAt(PATH)
    })
    expect(onClose).toHaveBeenCalledOnce()
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('the card shows the page\'s Properties panel', async () => {
    const el = await mountWithCard()
    expect(el.querySelector('.page-window .frontmatter-panel')).not.toBeNull()
    expect(el.querySelector('.tab-copy .frontmatter-panel')).not.toBeNull()
  })

  it('a save in the card reaches the tab\'s copy of the page at once (twin rule)', async () => {
    await mountWithCard()
    const [tab, card] = createCrepeMock.mock.results.map((r) => r.value as FakeCrepe)
    expect(createCrepeMock).toHaveBeenCalledTimes(2)
    act(() => {
      card.md = NEXT
      card.onMarkdownUpdated?.(NEXT)
    })
    diskHas(FM + NEXT, 99) // the tab copy's read of the change
    diskHas(FM + NEXT, 99) // its reload() re-reads
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(applyExternalMock).toHaveBeenCalledExactlyOnceWith(tab, NEXT, true)
    expect(tab.md).toBe(NEXT)
    expect(container?.querySelector('.conflict-bar')).toBeNull()
  })
})

/**
 * The other half of the decision table above (YAZ-1356): absorbing a frontmatter-only write keeps
 * the EDITOR still, but the properties panel must still SHOW the new keys. `useFile` never
 * refetches and a fresh `file` would remount Crepe, so the host keeps its own disk bytes and hands
 * the panel those. The raw fallback is read here because it shows those bytes literally.
 */
describe('the frontmatter panel follows the disk (YAZ-1356)', () => {
  const FM3 = '---\nstatus: shipped\n---\n'

  /** Opens the panel's raw fallback: its textarea IS the panel's belief about what is on disk. */
  function openRawPanel(el: HTMLElement): void {
    act(() => el.querySelector<HTMLButtonElement>('.frontmatter-panel__header')?.click())
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.frontmatter-panel__btn')].find((b) => b.textContent === 'Edit as YAML')?.click())
  }

  function panelYaml(el: HTMLElement): string {
    const area = el.querySelector<HTMLTextAreaElement>('.frontmatter-panel__text')
    if (area === null) throw new Error('the properties textarea is not open')
    return area.value
  }

  it('an absorbed property write reaches the panel without disturbing the editor', async () => {
    const el = await mount(FM + BODY)
    openRawPanel(el)
    const instance = el.querySelector('.editor-instance')
    diskHas(FM2 + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(panelYaml(el)).toBe('status: done')
    // Still absorbed, not reloaded: the same one Crepe instance, on the same DOM node.
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(el.querySelector('.editor-instance')).toBe(instance)
    expect(applyExternalMock).not.toHaveBeenCalled()
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(el.querySelector('.conflict-bar')).toBeNull()
  })

  it('a body change while clean reloads the document AND moves the panel to the new bytes', async () => {
    const el = await mount(FM + BODY)
    openRawPanel(el)
    const next = FM2 + '# Someone else\n'
    diskHas(next, 2)
    diskHas(next, 2) // reload() re-reads
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(applyExternalMock).toHaveBeenCalledWith(expect.anything(), '# Someone else\n', false)
    expect(panelYaml(el)).toBe('status: done')
  })

  it("the panel's own write echoing back through the watcher does not bounce it to the old value", async () => {
    const el = await mount(FM + BODY)
    openRawPanel(el)
    const area = el.querySelector<HTMLTextAreaElement>('.frontmatter-panel__text')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    act(() => {
      setter?.call(area, 'status: done')
      area?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    diskHas(FM + BODY, 1) // the panel's save reads fresh, then writes (mock mtime 99)
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.frontmatter-panel__btn')].find((b) => b.textContent === 'Save')?.click())
    await settle()
    await settle()
    expect(writeFile).toHaveBeenCalledWith({ path: PATH, content: FM2 + BODY, expectedMtime: 1 })
    // Its own bytes come back round the watcher: the panel's `content` already ran ahead of `seen`,
    // so following the disk here must be a no-op rather than a revert.
    diskHas(FM2 + BODY, 99)
    await emit({ type: 'change', path: PATH, mtime: 99 })
    expect(panelYaml(el)).toBe('status: done')
  })

  it('two successive property writes both land: the second is not swallowed', async () => {
    const el = await mount(FM + BODY)
    openRawPanel(el)
    diskHas(FM2 + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    diskHas(FM3 + BODY, 3)
    await emit({ type: 'change', path: PATH, mtime: 3 })
    expect(panelYaml(el)).toBe('status: shipped')
  })
})

describe('CrepeHost empty frontmatter block (GRO-2216)', () => {
  const EMPTY_FM = '---\n---\n'

  it('loading a file with an empty block: the fences never reach the editor body', async () => {
    await mount(EMPTY_FM + BODY)
    expect(crepe().md).toBe(BODY)
  })

  it('absorbs a delete-last-key property write while dirty: body edits kept, no conflict bar', async () => {
    const el = await mount(FM + BODY)
    type('# Hello\n\nunsaved edit\n')
    diskHas(EMPTY_FM + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(crepe().md).toBe('# Hello\n\nunsaved edit\n')
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls[0]?.[0]).toEqual({ path: PATH, content: `${EMPTY_FM}# Hello\n\nunsaved edit\n`, expectedMtime: 2 })
  })
})

/**
 * Links D (GRO-2193): the "Linked mentions" section is part of the MARKDOWN editor's scrollable
 * content — appended after the Crepe mount inside `.editor-host`, so it scrolls with the page —
 * and a page with no wikilink feed gets none.
 *
 * The scroller's own block ORDER is pinned here too, and YAZ-918 changed it: the title and the
 * properties panel now share ONE `.page-header` row, so the host's children read
 * `page-header, editor-mount, …` where they used to read `page-title, frontmatter-panel, …`.
 * The header's two halves are pinned inside it, so nothing the old order said is given up.
 * YAZ-1472 slid the comment stream in before the backlinks (🔒 D4): always present, since its
 * composer is the door to the first comment. (Page upkeep's "Reviews" block went with D6, YAZ-4962.)
 */
describe('Editor backlinks section (Links D, GRO-2193)', () => {
  const record = (path: string, links: string[] = [], properties: Record<string, unknown> = {}): IndexRecord => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    return {
      path,
      name,
      basename: name.replace(/\.(md|base)$/, ''),
      title: name.replace(/\.(md|base)$/, ''),
      folder: '',
      ext: 'md',
      size: 1,
      ctime: 1,
      mtime: 1,
      properties,
      aliases: [],
      tags: [],
      links,
      embeds: [],
    }
  }

  /** One ready snapshot into the App-owned source, wrapped exactly like WikilinkIndexBridge does. */
  function feed(source: ReturnType<typeof createWikilinkResolveSource>, records: IndexRecord[]): void {
    const resolve = resolverFor(records, '/vault')
    act(() => source.update((target) => resolve(target)?.record.path ?? null, records))
  }

  it('a markdown page renders the section after the Crepe mount, inside the scroller', async () => {
    const source = createWikilinkResolveSource()
    const el = await mount(BODY, 1, { wikilinks: source })
    expect(el.querySelector('.backlinks')).toBeNull() // no snapshot yet → nothing at all
    feed(source, [record('/vault/other.md', ['page']), record(PATH)])
    const host = el.querySelector('.editor-host')
    expect([...(host?.children ?? [])].map((c) => c.className)).toEqual(['page-header', 'editor-mount', 'comments', 'backlinks'])
    // …and block zero is ONE row of two (YAZ-918): the title with the properties panel beside it.
    expect([...(host?.querySelector('.page-header')?.children ?? [])].map((c) => c.className)).toEqual(['page-title', 'frontmatter-panel'])
    expect(host?.querySelector('.editor-mount .editor-instance')).not.toBeNull()
    expect(host?.querySelector('.backlinks__header')?.textContent).toBe('Linked mentions (1)')
  })

  it('E: the page title shows the page\'s title once the index has it (YAZ-2420 D14)', async () => {
    const source = createWikilinkResolveSource()
    const el = await mount(BODY, 1, { wikilinks: source })
    expect(el.querySelector('.page-title__text')?.textContent).toBe('page')
    feed(source, [{ ...record(PATH), title: 'UP-001 - Abdul' }])
    expect(el.querySelector('.page-title__text')?.textContent).toBe('UP-001 - Abdul')
    // The outline-zoom breadcrumb's first crumb reads the same title.
    const zoom = (createCrepeMock.mock.calls.at(-1)?.[0] as CreateCrepeOptions | undefined)?.zoom
    expect(zoom?.title()).toBe('UP-001 - Abdul')
  })


})

/**
 * The folder itself is a tab (YAZ-2290 D3). Which path is a folder is the Files tree's answer,
 * never the extension's — so each case here stands in its own root, with its own tree.
 */
describe('Editor folder dispatch (YAZ-2290 D3)', () => {
  const dir = (path: string, children: TreeNode[] = []): TreeNode => ({ type: 'dir', name: path.slice(path.lastIndexOf('/') + 1), path, children })
  const file = (path: string): TreeNode => ({ type: 'file', name: path.slice(path.lastIndexOf('/') + 1), path, size: 1, mtime: 1, kind: 'markdown' })

  async function open(vault: string, path: string): Promise<HTMLElement> {
    const source = createWikilinkResolveSource()
    act(() => source.update(() => null, [], [])) // the first index snapshot: an empty vault, no folder settings
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<Editor root={vault} path={path} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={source} />))
    await settle()
    await settle()
    return container
  }

  it('E: a folder\'s page is titled with the folder\'s title (YAZ-2420 D14)', async () => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [dir(`${r}/upwork-2026`)], generatedAt: 1 }))
    readFile.mockResolvedValue({ path: '/titled/upwork-2026/.folder.md', content: '---\ntitle: Upwork 2026\n---\n', mtime: 1, size: 27 })
    const source = createWikilinkResolveSource()
    act(() => source.update(() => null, [], [{ path: '/titled/upwork-2026/.folder.md', folder: 'upwork-2026', title: 'Upwork 2026', mtime: 1, properties: {}, links: [], embeds: [] } as unknown as IndexRecord]))
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<Editor root="/titled" path="/titled/upwork-2026" watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={source} />))
    await settle()
    await settle()
    expect(container.querySelector('.page-title__text')?.textContent).toBe('Upwork 2026')
  })

  it.each(['Projects', 'Pages.md', 'v1.2'])('a folder named %s renders the folder view — nothing is read as a file, no editor mounts', async (name) => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [dir(`${r}/${name}`, [file(`${r}/${name}/a.md`)])], generatedAt: 1 }))
    const el = await open(`/folders-${name}`, `/folders-${name}/${name}`)
    expect(el.querySelector('.folder-view')).not.toBeNull()
    expect(el.querySelector('.page-title__text')?.textContent).toBe(name)
    expect(readFile).not.toHaveBeenCalled()
    expect(createCrepeMock).not.toHaveBeenCalled()
  })

  it('YAZ-4921: the vault ROOT itself renders the folder view, titled as the vault\'s folder, with no tree waited for and nothing read as a file', async () => {
    tree.mockImplementation(() => new Promise(() => undefined)) // a tree that never answers: the root is no row of it
    const el = await open('/wiki', '/wiki')
    expect(el.querySelector('.folder-view')).not.toBeNull()
    expect(el.querySelector('.page-title__text')?.textContent).toBe('wiki')
    expect(readFile).not.toHaveBeenCalled()
    expect(createCrepeMock).not.toHaveBeenCalled()
  })

  it('a markdown FILE beside it still gets the markdown editor', async () => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [dir(`${r}/Pages.md`), file(`${r}/a.md`)], generatedAt: 1 }))
    readFile.mockResolvedValueOnce({ path: '/files/a.md', content: BODY, mtime: 1, size: BODY.length })
    const el = await open('/files', '/files/a.md')
    expect(el.querySelector('.folder-view')).toBeNull()
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(el.querySelector('.editor-mount')).not.toBeNull()
  })

  it('a folder the tree does not show YET (an in-app rename) says nothing until a fresh tree answers, then renders the folder view', async () => {
    let answer: (nodes: TreeNode[]) => void = () => undefined
    tree
      .mockImplementationOnce(async (r) => ({ root: r, tree: [dir(`${r}/Old`)], generatedAt: 1 })) // the tree before the rename
      .mockImplementationOnce((r) => new Promise((resolve) => (answer = (nodes) => resolve({ root: r, tree: nodes, generatedAt: 2 }))))
    await fetchTree('/renamed') // the window already holds that older tree
    const el = await open('/renamed', '/renamed/New')
    expect(el.innerHTML).toBe('<section class="editor"></section>')
    expect(tree).toHaveBeenCalledTimes(2)
    answer([dir('/renamed/New')])
    await settle()
    expect(el.querySelector('.folder-view')).not.toBeNull()
    expect(el.textContent).not.toContain('Unsupported file type.')
  })

  it('a folder named `Pages.md` that the tree does not show yet is never read as a file', async () => {
    let answer: (nodes: TreeNode[]) => void = () => undefined
    tree
      .mockImplementationOnce(async (r) => ({ root: r, tree: [], generatedAt: 1 })) // the tree before the folder was made
      .mockImplementationOnce((r) => new Promise((resolve) => (answer = (nodes) => resolve({ root: r, tree: nodes, generatedAt: 2 }))))
    await fetchTree('/behind')
    const el = await open('/behind', '/behind/Pages.md')
    expect(el.innerHTML).toBe('<section class="editor"></section>')
    answer([dir('/behind/Pages.md')])
    await settle()
    expect(el.querySelector('.folder-view')).not.toBeNull()
    expect(readFile).not.toHaveBeenCalled()
    expect(createCrepeMock).not.toHaveBeenCalled()
  })

  it('a folder deleted outside the app keeps its tab on the message a missing file gets', async () => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [], generatedAt: 1 }))
    const el = await open('/deleted', '/deleted/Projects')
    expect(el.querySelector('.editor-msg--error')?.textContent).toBe('NOT_FOUND: path does not exist')
    expect(readFile).not.toHaveBeenCalled()
  })

  it('YAZ-4921 (replacing "the vault’s top level has no page"): the root path, as a tab, is the vault\'s own folder page — whatever its folders — and nothing is read as a file', async () => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [dir(`${r}/Projects`, [file(`${r}/Projects/a.md`)]), file(`${r}/b.md`)], generatedAt: 1 }))
    const el = await open('/toplevel', '/toplevel')
    expect(el.querySelector('.folder-view')).not.toBeNull()
    expect(el.querySelector('.page-title__text')?.textContent).toBe('toplevel')
    expect(el.querySelector('.editor-msg--error')).toBeNull()
    expect(readFile).not.toHaveBeenCalled()
    expect(createCrepeMock).not.toHaveBeenCalled()
  })

  it('a FILE of the tree with no viewer still says so', async () => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [{ type: 'file', name: 'a.zip', path: `${r}/a.zip`, size: 1, mtime: 1, kind: null }], generatedAt: 1 }))
    const el = await open('/zips', '/zips/a.zip')
    expect(el.querySelector('.editor-msg--error')?.textContent).toBe('Unsupported file type.')
  })

  it('until the tree is known an in-root path renders the empty editor section: nothing is guessed, nothing is read', async () => {
    tree.mockReturnValue(new Promise(() => undefined))
    const el = await open('/pending', '/pending/Pages.md')
    expect(el.innerHTML).toBe('<section class="editor"></section>')
    expect(readFile).not.toHaveBeenCalled()
  })
})

/**
 * One stored fold bucket, two plugins (YAZ-1140, 3A). `storage` is spied here (not mocked at the
 * module level) so only these tests see it; the seam is the options object the faked `createCrepe`
 * was called with, since neither fold plugin actually runs behind that fake.
 */
describe('CrepeHost fold persistence: bullets and headings share one bucket (YAZ-1140)', () => {
  /** A mixed bucket as it comes off disk: a bullet key and a heading key ('h:'-prefixed by the plugin). */
  const STORED = ['abc:0', 'h:def:0']

  beforeEach(() => {
    vi.spyOn(storage, 'getFolds').mockReturnValue([...STORED])
    vi.spyOn(storage, 'setFolds').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.mocked(storage.getFolds).mockRestore()
    vi.mocked(storage.setFolds).mockRestore()
  })

  /** The options the host handed the (faked) editor factory. */
  function crepeOptions(): CreateCrepeOptions {
    const call = createCrepeMock.mock.calls.at(-1)
    if (call === undefined) throw new Error('createCrepe was not called')
    return call[0] as unknown as CreateCrepeOptions
  }

  it('seeds each plugin with its own kind of key', async () => {
    await mount(BODY)
    const opts = crepeOptions()
    expect([...(opts.folding?.seedCollapsedKeys?.() ?? [])]).toEqual(['abc:0'])
    expect([...(opts.headingFolding?.seedCollapsedKeys?.() ?? [])]).toEqual(['h:def:0'])
  })

  it('writes the union on every report, so neither plugin pruning its keys can drop the other kind', async () => {
    await mount(BODY)
    const opts = crepeOptions()
    opts.folding?.onCollapsedKeysChange?.(['zzz:1'])
    expect(vi.mocked(storage.setFolds)).toHaveBeenLastCalledWith('/vault', PATH, ['zzz:1', 'h:def:0'])
    // …and the other way round: the heading plugin dropping to none keeps the bullet key.
    opts.headingFolding?.onCollapsedKeysChange?.([])
    expect(vi.mocked(storage.setFolds)).toHaveBeenLastCalledWith('/vault', PATH, ['zzz:1'])
  })
})

describe('CrepeHost standard Markdown link routing (YAZ-1309)', () => {
  it('binds every href to the mounted page path before crossing the bridge', async () => {
    await mount(BODY)
    const call = createCrepeMock.mock.calls.at(-1)
    if (call === undefined) throw new Error('createCrepe was not called')
    const opts = call[0] as unknown as CreateCrepeOptions

    await opts.markdownLinkNav?.open('../assets/report.pdf')

    expect(openLink).toHaveBeenCalledWith({ href: '../assets/report.pdf', sourcePath: PATH })
  })
})

function enterZoom(host: ParentNode, text: string): void {
  act(() => host.querySelector<HTMLButtonElement>('.document-zoom__trigger')!.click())
  const input = host.querySelector<HTMLInputElement>('.document-zoom__custom input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
}

describe('document magnification (YAZ-1410)', () => {
  it('scales only the document without recreating Crepe, changing Markdown or saving', async () => {
    const el = await mount(BODY)
    const count = createCrepeMock.mock.calls.length
    enterZoom(el, '115%')
    // The scroller carries the number only (D14); CSS zooms the content blocks, never the scroller.
    const host = el.querySelector<HTMLElement>('.editor-host')!
    expect(host.style.getPropertyValue('--document-zoom')).toBe('1.15')
    expect(host.style.zoom).toBe('')
    expect(el.querySelector('.editor-host')!.contains(el.querySelector('.document-zoom'))).toBe(false)
    expect(createCrepeMock).toHaveBeenCalledTimes(count)
    expect(crepe().md).toBe(BODY)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('⌘+ / ⌘− / ⌘0 step this page while focus is inside its section, along the pill ladder (YAZ-1710)', async () => {
    const el = await mount(BODY)
    const value = () => el.querySelector('.document-zoom__value')!.textContent
    const send = (from: Element, step: -1 | 0 | 1) => {
      const event = new CustomEvent(ZOOM_EVENT, { detail: step, bubbles: true, cancelable: true })
      act(() => { from.dispatchEvent(event) })
      return event.defaultPrevented
    }
    expect(send(el.querySelector('.editor-mount')!, 1)).toBe(true)
    expect(value()).toBe('125%')
    expect(send(el.querySelector('.document-zoom__trigger')!, 1)).toBe(true)
    expect(value()).toBe('150%')
    enterZoom(el, '117')
    expect(send(el.querySelector('.editor-mount')!, -1)).toBe(true)
    expect(value()).toBe('100%')
    expect(send(el.querySelector('.editor-mount')!, 0)).toBe(true)
    expect(value()).toBe('100%')
    enterZoom(el, '200')
    // Above 200 the keys step 25 at a time (D16) while the pill keeps the ladder (D12).
    expect(send(el.querySelector('.editor-mount')!, 1)).toBe(true)
    expect(value()).toBe('225%')
    act(() => el.querySelector<HTMLButtonElement>('.document-zoom__step[aria-label="Zoom in"]')!.click())
    expect(value()).toBe('300%')
    enterZoom(el, '400')
    expect(send(el.querySelector('.editor-mount')!, 1)).toBe(true)
    expect(value()).toBe('400%')
    // Outside the section nobody claims it — that is the app's cue.
    expect(send(document.body, 1)).toBe(false)
    expect(value()).toBe('400%')
  })

  it('anchors the caret line on screen through a zoom change; an off-screen caret is centered; a caret elsewhere is ignored (D11)', async () => {
    const el = await mount(BODY)
    const scroller = el.querySelector<HTMLElement>('.editor-host')!
    scroller.getBoundingClientRect = () => ({ top: 0, height: 500 } as DOMRect)
    const zoomOf = () => Number(scroller.style.getPropertyValue('--document-zoom') || 1)
    // The caret line sits at 100px unzoomed and moves with the zoom, like a real layout would.
    let offScreen = false
    const originalRange = Range.prototype.getBoundingClientRect
    Range.prototype.getBoundingClientRect = () => ({ top: offScreen ? 900 : 100 * zoomOf(), height: 20 } as DOMRect)
    const step = (from: Element) => act(() => { from.dispatchEvent(new CustomEvent(ZOOM_EVENT, { detail: 1, bubbles: true, cancelable: true })) })
    const caretIn = (p: HTMLParagraphElement) => {
      const range = document.createRange()
      range.setStart(p.firstChild!, 1)
      const selection = document.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
    }
    try {
      const line = document.createElement('p')
      line.textContent = 'a line'
      el.querySelector('.editor-mount')!.append(line)
      caretIn(line)
      scroller.scrollTop = 40

      step(line) // 100 → 125: the line would move from 100 to 125 on screen; the scroller absorbs the 25
      expect(scroller.style.getPropertyValue('--document-zoom')).toBe('1.25')
      expect(scroller.scrollTop).toBe(65)

      offScreen = true
      // 125 → 150 with the caret below the fold, at 900: the CARET comes to the middle of the 500px
      // window, at (500 − 20) / 2 = 240 — not its block, which can be many windows tall (YAZ-2691).
      step(line)
      expect(scroller.scrollTop).toBe(65 + 900 - 240)

      const outside = document.createElement('p')
      outside.textContent = 'elsewhere'
      document.body.append(outside)
      caretIn(outside)
      step(el.querySelector('.editor-mount')!) // this page zooms, but the caret is not its business
      expect(scroller.scrollTop).toBe(65 + 900 - 240)
      outside.remove()
    } finally {
      Range.prototype.getBoundingClientRect = originalRange
    }
  })

  it('measures the sideways slack from the deepest bullet: exactly what the zoom added, none at 100% (D15)', async () => {
    const el = await mount(BODY)
    const scroller = el.querySelector<HTMLElement>('.editor-host')!
    const zoomOf = () => Number(scroller.style.getPropertyValue('--document-zoom') || 1)
    const body = document.createElement('div')
    body.className = 'ProseMirror'
    body.getBoundingClientRect = () => ({ left: 0 } as DOMRect)
    for (const indent of [34, 102]) {
      const item = document.createElement('li')
      item.className = 'list-item'
      const children = document.createElement('div')
      children.className = 'children'
      children.getBoundingClientRect = () => ({ left: indent * zoomOf() } as DOMRect)
      item.append(children)
      body.append(item)
    }
    el.querySelector('.editor-mount')!.append(body)

    enterZoom(el, '200')
    expect(scroller.style.getPropertyValue('--zoom-slack')).toBe('102px') // 204 at 200% − 102 at 100%
    enterZoom(el, '400')
    expect(scroller.style.getPropertyValue('--zoom-slack')).toBe('306px')
    enterZoom(el, '100')
    expect(scroller.style.getPropertyValue('--zoom-slack')).toBe('0px')
  })

  it('skips the per-bullet walk at 100%, where the slack is 0 by definition (YAZ-2196 P9)', async () => {
    const el = await mount(BODY)
    const scroller = el.querySelector<HTMLElement>('.editor-host')!
    const body = document.createElement('div')
    body.className = 'ProseMirror'
    body.getBoundingClientRect = () => ({ left: 0 } as DOMRect)
    const item = document.createElement('li')
    item.className = 'list-item'
    const children = document.createElement('div')
    children.className = 'children'
    const rect = vi.fn(() => ({ left: 34 * Number(scroller.style.getPropertyValue('--document-zoom') || 1) } as DOMRect))
    children.getBoundingClientRect = rect
    item.append(children)
    body.append(item)
    el.querySelector('.editor-mount')!.append(body)

    enterZoom(el, '200')
    expect(rect).toHaveBeenCalled()
    rect.mockClear()
    enterZoom(el, '100')
    expect(scroller.style.getPropertyValue('--zoom-slack')).toBe('0px')
    expect(rect).not.toHaveBeenCalled()
  })

  it('keeps retained editors independent and resets a closed/reopened instance', async () => {
    await mount(BODY)
    readFile.mockImplementation(async (path) => ({ path, content: BODY, mtime: 1, size: BODY.length }))
    const other = '/vault/other.md'
    const links = createWikilinkResolveSource()
    const render = (active: string, firstOpen = true) => {
      act(() => root!.render(<>
        {firstOpen && <div key={PATH} data-pane="first" hidden={active !== PATH}><Editor root="/vault" path={PATH} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={links} /></div>}
        <div key={other} data-pane="second" hidden={active !== other}><Editor root="/vault" path={other} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={links} /></div>
      </>))
    }
    render(PATH); await settle(); await settle()
    enterZoom(container!.querySelector('[data-pane="first"]')!, '125')
    render(other)
    expect(container!.querySelector('[data-pane="second"] .document-zoom__value')!.textContent).toBe('100%')
    enterZoom(container!.querySelector('[data-pane="second"]')!, '75')
    render(PATH)
    expect(container!.querySelector('[data-pane="first"] .document-zoom__value')!.textContent).toBe('125%')
    render(other, false)
    render(PATH); await settle(); await settle()
    expect(container!.querySelector('[data-pane="first"] .document-zoom__value')!.textContent).toBe('100%')
    expect(container!.querySelector('[data-pane="second"] .document-zoom__value')!.textContent).toBe('75%')
  })
})

describe('a save repaints only the chips (YAZ-2196 P6)', () => {
  it('the properties panel, comments and backlinks do not re-render through a whole unsaved → saving → saved cycle', async () => {
    const source = createWikilinkResolveSource()
    const el = await mount(FM + BODY, 1, { wikilinks: source })
    expect(renders.frontmatter).toBeGreaterThan(0)
    expect(renders.comments).toBeGreaterThan(0)
    expect(renders.backlinks).toBeGreaterThan(0)
    renders.frontmatter = renders.comments = renders.backlinks = 0

    type('# Hello\n\nedited\n')
    expect(el.querySelector('.save-indicator--unsaved')).not.toBeNull()
    await pastDebounce()
    await settle()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(el.querySelector('.save-indicator--saved')).not.toBeNull()
    expect(renders).toEqual({ frontmatter: 0, comments: 0, backlinks: 0 })
  })
})

/** One click on the page settings cog: opens the menu, or closes it. */
const clickCog = (host: ParentNode): void => act(() => host.querySelector<HTMLButtonElement>('.page-settings__trigger')!.click())

/** A switch of the cog's menu by its name ("Read only" stands first, YAZ-3076). */
const menuSwitch = (host: ParentNode, name: string): HTMLButtonElement => [...(menuIn(host)?.querySelectorAll<HTMLButtonElement>(':scope > button[aria-pressed]') ?? [])].find((button) => button.textContent?.startsWith(name))!

/** "Line numbers", through the real cog: opens the menu, clicks the switch, closes the menu. */
function switchLineNumbers(host: ParentNode): void {
  clickCog(host)
  act(() => menuSwitch(host, 'Line numbers').click())
  clickCog(host)
}

describe('the page settings cog (YAZ-2643)', () => {
  /** Mounts <Editor> on `path` with whatever the case adds; the shared `mount` has no door for these props. */
  async function open(path: string, props: Partial<Parameters<typeof Editor>[0]> = {}): Promise<HTMLElement> {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<Editor root="/vault" path={path} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} {...props} />))
    await settle()
    await settle()
    return container
  }

  it('YAZ-3938 D1: the fold-all button stands first, left of the cog; a click runs the fold-all command on the page, then gives the page the focus', async () => {
    readFile.mockResolvedValueOnce({ path: PATH, content: BODY, mtime: 1, size: BODY.length })
    const view = { state: { doc: 'the state' }, dispatch: vi.fn(), dom: document.createElement('div') }
    vi.mocked(editorViewOf).mockReturnValue(view as never)
    try {
      await open(PATH)
      const button = container!.querySelector<HTMLButtonElement>('.status-chips > .fold-all__trigger:first-child')!
      vi.mocked(focusEditor).mockClear()
      foldAll.next = 'collapse'
      await act(async () => button.click())
      expect(setAllDocumentFolds).toHaveBeenLastCalledWith(true)
      expect(foldAll.command).toHaveBeenLastCalledWith(view.state, view.dispatch)
      expect(focusEditor).toHaveBeenCalledTimes(1)
      expect(button.getAttribute('aria-label')).toBe('Collapse all (Cmd+Shift+U)')
      foldAll.next = 'expand'
      await act(async () => button.click())
      expect(setAllDocumentFolds).toHaveBeenLastCalledWith(false)
      foldAll.next = 'none'
      foldAll.command.mockClear()
      await act(async () => button.click())
      expect(foldAll.command).not.toHaveBeenCalled()
      expect(button.getAttribute('aria-label')).toBe('Nothing to fold')
    } finally {
      vi.mocked(editorViewOf).mockImplementation(emptyView as never)
    }
  })

  it('the cog comes right after the fold-all button on a Markdown page: then zoom pill, sync chip, save chip (S1)', async () => {
    readFile.mockResolvedValueOnce({ path: PATH, content: BODY, mtime: 1, size: BODY.length })
    await open(PATH, { sync: { root: '/vault', state: 'synced' }, onSyncNow: noop })
    const chips = [...container!.querySelector('.status-chips')!.children].map((chip) => chip.className.split(' ')[0])
    expect(chips).toEqual(['fold-all__trigger', 'page-settings', 'document-zoom', 'sync-indicator', 'save-indicator'])
    expect(container!.querySelector('.editor-host')!.contains(container!.querySelector('.page-settings'))).toBe(false)
  })

  it('a text file has no cog (S11; a code tab since YAZ-3448, whose cog rows come with 2C)', async () => {
    const el = await mount('{"a": 1}', 1, { path: '/vault/data.json' })
    expect(el.querySelector('.code-editor')).not.toBeNull()
    expect(el.querySelector('.page-settings')).toBeNull()
  })

  it('a PDF has no cog (S11)', async () => {
    readPdf.mockResolvedValueOnce({ path: '/vault/report.pdf', data: new Uint8Array([0x25, 0x50, 0x44, 0x46]), mtime: 1, size: 4 })
    const el = await open('/vault/report.pdf')
    expect(el.querySelector('.pdf-viewer__frame')).not.toBeNull()
    expect(el.querySelector('.page-settings')).toBeNull()
  })

  it('an image has no cog (S11)', async () => {
    readImage.mockResolvedValueOnce({ path: '/vault/photo.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mime: 'image/png', mtime: 1, size: 4 })
    const el = await open('/vault/photo.png')
    expect(el.querySelector('.image-viewer__canvas')).not.toBeNull()
    expect(el.querySelector('.page-settings')).toBeNull()
  })

  // Changed by YAZ-3746 D35 (it was S11's "a folder page has no cog"): a folder page has the page page's toolbar, its own cog first.
  it('a folder page has the toolbar: cog, zoom pill, sync chip, save chip, before its scroller (YAZ-3746 D35)', async () => {
    tree.mockImplementation(async (r) => ({ root: r, tree: [{ type: 'dir', name: 'Projects', path: `${r}/Projects`, children: [] }], generatedAt: 1 }))
    const source = createWikilinkResolveSource()
    act(() => source.update(() => null, [], [])) // the first index snapshot: an empty vault, no folder settings
    const el = await open('/cog-folders/Projects', { root: '/cog-folders', wikilinks: source, sync: { root: '/cog-folders', state: 'synced' }, onSyncNow: noop })
    expect(el.querySelector('.folder-view')).not.toBeNull()
    expect([...el.querySelector('section.editor')!.children].map((c) => c.className)).toEqual(['status-chips', 'editor-host'])
    expect([...el.querySelector('.status-chips')!.children].map((chip) => chip.className.split(' ')[0])).toEqual(['page-settings', 'document-zoom', 'sync-indicator', 'save-indicator'])
  })

  it('the switch sets `data-line-numbers` on the scroller and clears it again; the Crepe is never recreated (S6)', async () => {
    const el = await mount(BODY)
    const host = el.querySelector<HTMLElement>('.editor-host')!
    const count = createCrepeMock.mock.calls.length
    expect(host.hasAttribute('data-line-numbers')).toBe(false)
    switchLineNumbers(el)
    expect(host.hasAttribute('data-line-numbers')).toBe(true)
    switchLineNumbers(el)
    expect(host.hasAttribute('data-line-numbers')).toBe(false)
    expect(createCrepeMock).toHaveBeenCalledTimes(count)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('stores nothing: the switch calls no writer of the app state, and a renamed page (a new path, so a new editor) starts off (S9, S10)', async () => {
    const el = await mount(BODY)
    // Every `set…` door of the app state (main's `yaseendocs.json` and this window's identity), and the browser's own store.
    const writers = (Object.keys(storage) as Array<keyof typeof storage>).filter((key) => key.startsWith('set')).map((key) => vi.spyOn(storage, key))
    const stored = vi.spyOn(Storage.prototype, 'setItem')
    expect(writers.length).toBeGreaterThan(5)
    switchLineNumbers(el)
    expect(el.querySelector('.editor-host')!.hasAttribute('data-line-numbers')).toBe(true)
    for (const writer of writers) expect(writer, writer.getMockName()).not.toHaveBeenCalled()
    expect(stored).not.toHaveBeenCalled()
    for (const spy of [...writers, stored]) spy.mockRestore()
    const renamed = '/vault/renamed.md'
    readFile.mockResolvedValueOnce({ path: renamed, content: BODY, mtime: 1, size: BODY.length })
    act(() => root!.render(<Editor root="/vault" path={renamed} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} />))
    await settle()
    await settle()
    expect(el.querySelector('.page-title__text')?.textContent).toBe('renamed')
    expect(el.querySelector('.editor-host')!.hasAttribute('data-line-numbers')).toBe(false)
  })

  it('counts THIS editor’s body when the menu opens: the title, the properties and the comments are not in it (S16)', async () => {
    const el = await mount(`${FM}one two\n`)
    clickCog(el)
    const menu = menuIn(el)!
    expect(menu.textContent).toContain('2 words')
    expect(menu.textContent).toContain('8 characters')
  })

  it('each mounted editor has its own switch, a hidden tab keeps it, and a reopened one starts off (S7–S9)', async () => {
    await mount(BODY)
    readFile.mockImplementation(async (path) => ({ path, content: BODY, mtime: 1, size: BODY.length }))
    const other = '/vault/other.md'
    const links = createWikilinkResolveSource()
    const render = (active: string, firstOpen = true) => {
      act(() => root!.render(<>
        {firstOpen && <div key={PATH} data-pane="first" hidden={active !== PATH}><Editor root="/vault" path={PATH} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={links} /></div>}
        <div key={other} data-pane="second" hidden={active !== other}><Editor root="/vault" path={other} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={links} /></div>
      </>))
    }
    const on = (pane: string) => container!.querySelector(`[data-pane="${pane}"] .editor-host`)!.hasAttribute('data-line-numbers')
    render(PATH); await settle(); await settle()
    switchLineNumbers(container!.querySelector('[data-pane="first"]')!)
    expect([on('first'), on('second')]).toEqual([true, false])
    render(other)
    render(PATH)
    expect([on('first'), on('second')]).toEqual([true, false])
    render(other, false)
    render(PATH); await settle(); await settle()
    expect([on('first'), on('second')]).toEqual([false, false])
  })
})

describe('line numbers follow the file on disk (YAZ-2643)', () => {
  /** What the host last sent to the editor: the blocks, or null for "off". */
  const sent = (): ShownLines | null | undefined => showLineNumbersMock.mock.calls.at(-1)?.[1]

  it('nothing is asked and nothing is sent while the numbers are off, through a whole save (S58, S59)', async () => {
    await mount(FM + BODY)
    type('# Hello\n\nedited\n')
    await pastDebounce()
    await settle()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(requestBlockLinesMock).not.toHaveBeenCalled()
    expect(showLineNumbersMock).not.toHaveBeenCalled()
  })

  it('turn-on builds them from the disk file, the frontmatter lines counted (S22, S24)', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    expect(requestBlockLinesMock).toHaveBeenCalledExactlyOnceWith(BODY)
    expect(showLineNumbersMock).toHaveBeenCalledExactlyOnceWith(crepe(), { lines: [4, 6], ends: [4, 6], kinds: 'hp' })
  })

  it('sends where each block ENDS too, as a line of the file: the frontmatter lines counted, and a blank line the load added taken out (S66)', async () => {
    // Under 3 lines of frontmatter: a wrapped paragraph (4–6), a bullet (8), a bare nested marker (9), a wrapped bullet (10–11), a code block (13–16).
    const body = 'one\ntwo\nthree\n\n* a\n  *\n  * b\n    wrapped\n\n```\nx\ny\n```\n'
    const el = await mount(FM + body)
    switchLineNumbers(el)
    await settle()
    expect(sent()).toEqual({ lines: [4, 8, 9, 10, 13], ends: [6, 8, 9, 11, 16], kinds: 'ppppc' })
  })

  it('never builds them on a keystroke or while a save is in flight; the settled save builds them from the saved file (S25–S27)', async () => {
    let written!: () => void
    writeFile.mockImplementationOnce((body) => new Promise((resolve) => (written = () => resolve({ path: body.path, mtime: 99, size: body.content.length }))))
    const el = await mount(FM + BODY)
    type('# Hello\n\nsome text\n\nnew block\n')
    expect(el.querySelector('.save-indicator--unsaved')).not.toBeNull()
    switchLineNumbers(el)
    await settle()
    expect(requestBlockLinesMock).not.toHaveBeenCalled()
    await pastDebounce()
    expect(el.querySelector('.save-indicator--saving')).not.toBeNull()
    expect(requestBlockLinesMock).not.toHaveBeenCalled()
    await act(async () => written())
    await settle()
    expect(el.querySelector('.save-indicator--saved')).not.toBeNull()
    expect(requestBlockLinesMock).toHaveBeenCalledExactlyOnceWith('# Hello\n\nsome text\n\nnew block\n')
    expect(sent()).toEqual({ lines: [4, 6, 8], ends: [4, 6, 8], kinds: 'hpp' })
  })

  it('with the numbers on, typing asks for nothing; each settled save builds them again (S25, S26)', async () => {
    const el = await mount(BODY)
    switchLineNumbers(el)
    await settle()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(1)
    type('intro\n\n# Hello\n\nsome text\n')
    await settle()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(1)
    expect(showLineNumbersMock).toHaveBeenCalledTimes(1)
    await pastDebounce()
    await settle()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(2)
    expect(sent()).toEqual({ lines: [1, 3, 5], ends: [1, 3, 5], kinds: 'php' })
  })

  it('an outside change with nothing unsaved reloads the page and builds them from the new file (S28)', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    const next = `${FM}\n\n# Someone else\n\n- a\n- b\n`
    diskHas(next, 2)
    diskHas(next, 2) // reload() re-reads
    await emit({ type: 'change', path: PATH, mtime: 2 })
    await settle()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(2)
    expect(sent()).toEqual({ lines: [6, 8, 9], ends: [6, 8, 9], kinds: 'hpp' })
  })

  it('an outside change over unsaved edits keeps them until "Reload" settles (S29)', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    type('# Hello\n\nunsaved edit\n')
    const next = `${FM}# Someone else\n`
    diskHas(next, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(el.querySelector('.conflict-bar')).not.toBeNull()
    // The pending save meets the newer file: main refuses it, and the bar stays.
    writeFile.mockRejectedValueOnce(new BridgeRequestError('CONFLICT', 'newer on disk', 2))
    diskHas(next, 2)
    await pastDebounce()
    expect(el.querySelector('.conflict-bar')).not.toBeNull()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(1)
    expect(showLineNumbersMock).toHaveBeenCalledTimes(1)
    diskHas(next, 2)
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.conflict-bar button')].find((b) => b.textContent === 'Reload')!.click())
    await settle()
    await settle()
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(2)
    expect(sent()).toEqual({ lines: [4], ends: [4], kinds: 'h' })
  })

  it('an outside change over unsaved edits keeps them until "Keep mine" has saved (S29)', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    type('# Hello\n\nmine\n\nand more\n')
    diskHas(`${FM}# Someone else\n`, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    writeFile.mockRejectedValueOnce(new BridgeRequestError('CONFLICT', 'newer on disk', 2))
    diskHas(`${FM}# Someone else\n`, 2)
    await pastDebounce()
    expect(el.querySelector('.conflict-bar')).not.toBeNull()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(1)
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.conflict-bar button')].find((b) => b.textContent === 'Keep mine')!.click())
    await settle()
    await settle()
    expect(writeFile).toHaveBeenLastCalledWith({ path: PATH, content: `${FM}# Hello\n\nmine\n\nand more\n`, expectedMtime: 2 })
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(2)
    expect(sent()).toEqual({ lines: [4, 6, 8], ends: [4, 6, 8], kinds: 'hpp' })
  })

  it('an outside change that puts back the bytes the page was opened with still builds them again (S28)', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    type('intro\n\n# Hello\n\nsome text\n')
    await pastDebounce()
    await settle()
    expect(sent()).toEqual({ lines: [4, 6, 8], ends: [4, 6, 8], kinds: 'php' })
    // A revert from outside (git, an AI): the file is byte-for-byte what this editor mounted on.
    diskHas(FM + BODY, 100)
    diskHas(FM + BODY, 100) // reload() re-reads
    await emit({ type: 'change', path: PATH, mtime: 100 })
    await settle()
    expect(applyExternalMock).toHaveBeenCalledWith(expect.anything(), BODY, false)
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(3)
    expect(sent()).toEqual({ lines: [4, 6], ends: [4, 6], kinds: 'hp' })
  })

  it('a property write changes the frontmatter’s line count: every number moves with it (S30)', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    expect(sent()).toEqual({ lines: [4, 6], ends: [4, 6], kinds: 'hp' })
    diskHas(`---\nstatus: done\nowner: yasin\ntags:\n  - a\n---\n${BODY}`, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    await settle()
    expect(applyExternalMock).not.toHaveBeenCalled()
    expect(sent()).toEqual({ lines: [7, 9], ends: [7, 9], kinds: 'hp' })
  })

  it('turn-off drops every number (S32)', async () => {
    const el = await mount(BODY)
    switchLineNumbers(el)
    await settle()
    switchLineNumbers(el)
    expect(showLineNumbersMock).toHaveBeenCalledTimes(2)
    expect(showLineNumbersMock).toHaveBeenLastCalledWith(crepe(), null)
  })

  it('drops an answer that comes back after the numbers went off (S31)', async () => {
    let answer!: (blocks: BlockLines) => void
    requestBlockLinesMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const el = await mount(BODY)
    switchLineNumbers(el)
    switchLineNumbers(el)
    await act(async () => answer({ lines: [1, 3], ends: [1, 3], kinds: 'hp' }))
    await settle()
    expect(showLineNumbersMock.mock.calls.map((call) => call[1])).toEqual([null])
  })

  it('drops an answer that comes back after a newer request (S31)', async () => {
    let answer!: (blocks: BlockLines) => void
    requestBlockLinesMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const el = await mount(BODY)
    switchLineNumbers(el)
    const next = '# Someone else\n\nnew\n\ntext\n'
    diskHas(next, 2)
    diskHas(next, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    await settle()
    expect(sent()).toEqual({ lines: [1, 3, 5], ends: [1, 3, 5], kinds: 'hpp' })
    await act(async () => answer({ lines: [1, 3], ends: [1, 3], kinds: 'hp' }))
    await settle()
    expect(showLineNumbersMock).toHaveBeenCalledTimes(1)
  })

  it('a worker that fails: one passive notice, nothing sent to the editor, no retry; the next settled save asks again (S65)', async () => {
    const onNotice = vi.fn()
    requestBlockLinesMock.mockRejectedValueOnce(new Error('the line-number worker failed'))
    const el = await mount(FM + BODY, 1, { onNotice })
    switchLineNumbers(el)
    await settle()
    await pastDebounce()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('Line numbers could not load.')
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(1)
    expect(showLineNumbersMock).not.toHaveBeenCalled()
    expect(el.querySelector('.editor-host')!.hasAttribute('data-line-numbers')).toBe(true)
    type('# Hello\n\nsome text\n\nnew block\n')
    await pastDebounce()
    await settle()
    expect(requestBlockLinesMock).toHaveBeenCalledTimes(2)
    expect(sent()).toEqual({ lines: [4, 6, 8], ends: [4, 6, 8], kinds: 'hpp' })
    expect(onNotice).toHaveBeenCalledTimes(1)
  })

  it('a failure that comes back after the numbers went off says nothing (S31, S65)', async () => {
    const onNotice = vi.fn()
    let fail!: (reason: Error) => void
    requestBlockLinesMock.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
    const el = await mount(BODY, 1, { onNotice })
    switchLineNumbers(el)
    switchLineNumbers(el)
    await act(async () => fail(new Error('the line-number worker failed')))
    await settle()
    expect(onNotice).not.toHaveBeenCalled()
  })

  it('turned on before the editor is created: nothing is sent to it until it is, then the numbers are built', async () => {
    let created!: () => void
    createCrepeMock.mockImplementationOnce((opts) => ({ md: opts.defaultValue ?? '', onMarkdownUpdated: opts.onMarkdownUpdated, create: () => new Promise<void>((resolve) => (created = resolve)), destroy: () => Promise.resolve() }) as never)
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    // The menu opened on an editor that cannot take an action yet: it counts nothing, and does not ask.
    expect(vi.mocked(getPlainText)).not.toHaveBeenCalled()
    expect(requestBlockLinesMock).not.toHaveBeenCalled()
    expect(showLineNumbersMock).not.toHaveBeenCalled()
    await act(async () => created())
    await settle()
    expect(showLineNumbersMock).toHaveBeenCalledExactlyOnceWith(crepe(), { lines: [4, 6], ends: [4, 6], kinds: 'hp' })
    clickCog(el)
    expect(vi.mocked(getPlainText)).toHaveBeenCalledExactlyOnceWith(crepe())
  })

  it('a Crepe recreated under the switch gets its numbers too, and the one it replaced gets nothing more', async () => {
    const el = await mount(FM + BODY)
    switchLineNumbers(el)
    await settle()
    const first = crepe()
    expect(showLineNumbersMock).toHaveBeenCalledExactlyOnceWith(first, { lines: [4, 6], ends: [4, 6], kinds: 'hp' })
    // A new `onOpenFile` identity is one of the mount effect's dependencies: the editor is rebuilt in place.
    act(() => root!.render(<Editor root="/vault" path={PATH} watch={watch} onOpenFile={() => undefined} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={createWikilinkResolveSource()} />))
    await settle()
    await settle()
    const second = crepe()
    expect(second).not.toBe(first)
    expect(el.querySelector('.editor-host')!.hasAttribute('data-line-numbers')).toBe(true)
    expect(showLineNumbersMock).toHaveBeenCalledTimes(2)
    expect(showLineNumbersMock).toHaveBeenLastCalledWith(second, { lines: [4, 6], ends: [4, 6], kinds: 'hp' })
  })
})

/**
 * "Section indent" (YAZ-2709 D2): the page's own switch, IN the page's frontmatter since YAZ-4094 G4
 * (`section-indent: true | false`). A page with no key is off.
 */
describe('section indent is the page’s own switch (YAZ-2709)', () => {
  const showSectionIndentMock = vi.mocked(showSectionIndent)
  const INDENT_ON = '---\nsection-indent: true\n---\n'
  const INDENT_OFF = '---\nsection-indent: false\n---\n'
  /** The switch, by its name, through the real menu: one read and one write of the page. */
  async function switchSectionIndent(host: HTMLElement, onDisk: string, mtime: number): Promise<void> {
    clickCog(host)
    diskHas(onDisk, mtime)
    await act(async () => {
      menuSwitch(host, 'Section indent').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    clickCog(host)
  }
  const indented = (host: ParentNode): boolean => host.querySelector('.editor-host')!.hasAttribute('data-section-indent')

  beforeEach(() => {
    let mtime = 10
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: ++mtime, size: body.content.length }))
  })

  it('is off on a page with no key: the editor is told nothing, and a mount writes nothing', async () => {
    const el = await mount(BODY)
    expect(indented(el)).toBe(false)
    expect(showSectionIndentMock).not.toHaveBeenCalled()
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('on tells the editor once and writes `section-indent: true`; off tells it off and writes `false`, a choice of its own; the app state and the browser store are never written', async () => {
    const browserStore = vi.spyOn(Storage.prototype, 'setItem')
    const el = await mount(BODY)
    await switchSectionIndent(el, BODY, 1)
    expect(indented(el)).toBe(true)
    expect(showSectionIndentMock).toHaveBeenCalledExactlyOnceWith(crepe(), true)
    await switchSectionIndent(el, INDENT_ON + BODY, 11)
    expect(indented(el)).toBe(false)
    expect(showSectionIndentMock).toHaveBeenCalledTimes(2)
    expect(showSectionIndentMock).toHaveBeenLastCalledWith(crepe(), false)
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual([INDENT_ON + BODY, INDENT_OFF + BODY])
    expect(browserStore).not.toHaveBeenCalled()
    browserStore.mockRestore()
  })

  it('reads the page: a page with `section-indent: true` starts on and tells its editor; `false` and no key start off; reading writes nothing', async () => {
    const on = await mount(INDENT_ON + BODY)
    expect(indented(on)).toBe(true)
    expect(showSectionIndentMock).toHaveBeenCalledExactlyOnceWith(crepe(), true)
    act(() => root?.unmount())
    on.remove()
    const off = await mount(INDENT_OFF + BODY, 1, { path: '/vault/off.md' })
    expect(indented(off)).toBe(false)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('an outside change that lands tells the editor again: a rebuilt editor state starts off', async () => {
    const el = await mount(INDENT_ON + BODY)
    expect(showSectionIndentMock).toHaveBeenCalledTimes(1)
    diskHas(INDENT_ON + '# Hello\n\nchanged outside\n', 2)
    diskHas(INDENT_ON + '# Hello\n\nchanged outside\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    await settle()
    expect(applyExternalMock).toHaveBeenCalledTimes(1)
    expect(showSectionIndentMock).toHaveBeenCalledTimes(2)
    expect(showSectionIndentMock).toHaveBeenLastCalledWith(crepe(), true)
  })
})

describe('the mount caret grab yields to a tab\'s name field (YAZ-3059 S7, YAZ-3084)', () => {
  it('an editor that mounts while the tab strip\'s name field has the focus leaves the focus in the field', async () => {
    // The double-click's first click activates a tab whose editor is not mounted yet. The second click opens the name field.
    const strip = document.createElement('div')
    strip.className = 'tabbar'
    const input = document.createElement('input')
    input.className = 'tabbar__rename'
    strip.appendChild(input)
    document.body.appendChild(strip)
    try {
      input.focus()
      expect(document.activeElement).toBe(input)
      await mount(FM + BODY)
      // The editor's load settles after the field opened: it must not take the caret from the field.
      expect(focusEditor).not.toHaveBeenCalled()
    } finally {
      strip.remove()
    }
  })

  it('YAZ-6180: an editor that mounts while the sidebar search input has focus yields so Esc leaves search and closes the sidebar', async () => {
    const sidebar = document.createElement('aside')
    sidebar.className = 'sidebar'
    const input = document.createElement('input')
    input.className = 'sidebar__search-input'
    sidebar.appendChild(input)
    document.body.appendChild(sidebar)
    try {
      input.focus()
      expect(document.activeElement).toBe(input)
      await mount(FM + BODY)
      expect(focusEditor).not.toHaveBeenCalled()
    } finally {
      sidebar.remove()
    }
  })
})

describe('a read-only page (YAZ-3076 D2)', () => {
  const LOCKED = '---\nstatus: draft\nreadonly: true\n---\n'
  const fakeOf = (): FakeCrepe & { readonly: boolean } => crepe() as FakeCrepe & { readonly: boolean }

  it('S20, S22, S23: the switch in the file locks the body, the title and the properties panel', async () => {
    const el = await mount(LOCKED + BODY)
    expect(fakeOf().readonly).toBe(true)
    expect(el.querySelector('.editor-host')?.hasAttribute('data-read-only')).toBe(true)
    act(() => el.querySelector<HTMLElement>('.page-title__text')?.click())
    expect(el.querySelector('.page-title__input')).toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('.frontmatter-panel__header')?.click())
    expect([...el.querySelectorAll('.frontmatter-panel__btn')].some((b) => b.textContent === 'Add property')).toBe(false)
  })

  it('S1: a page with no switch is editable and the editor is never told anything', async () => {
    const el = await mount(FM + BODY)
    expect(fakeOf().readonly).toBe(false)
    expect(el.querySelector('.editor-host')?.hasAttribute('data-read-only')).toBe(false)
  })

  it('S15: an agent sets the switch on disk, then removes it — the open tab follows each time, with no reload and no bar', async () => {
    const el = await mount(FM + BODY)
    diskHas(LOCKED + BODY, 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(fakeOf().readonly).toBe(true)
    diskHas(FM + BODY, 3)
    await emit({ type: 'change', path: PATH, mtime: 3 })
    expect(fakeOf().readonly).toBe(false)
    expect(applyExternalMock).not.toHaveBeenCalled()
    expect(el.querySelector('.conflict-bar')).toBeNull()
  })

  it('S32: an agent edits the body of a read-only page — the editor is never dirty, so it reloads with no bar and writes nothing', async () => {
    const el = await mount(LOCKED + BODY)
    const next = `${LOCKED}# Agent wrote this\n`
    diskHas(next, 2)
    diskHas(next, 2) // reload() re-reads
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(applyExternalMock).toHaveBeenCalledWith(expect.anything(), '# Agent wrote this\n', false)
    expect(el.querySelector('.conflict-bar')).toBeNull()
    expect(fakeOf().readonly).toBe(true)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('S14: a second copy of the page in this window follows a switch another copy wrote', async () => {
    await mount(FM + BODY)
    diskHas(LOCKED + BODY, 5)
    act(() => announceTwinSave(PATH, 5))
    await settle()
    expect(fakeOf().readonly).toBe(true)
  })
})

describe('the cog’s "Read only" row, the chip and the "Allow edits?" box on a page (YAZ-3076 D3, D4)', () => {
  const LOCKED_FM = '---\nstatus: draft\nreadonly: true\n---\n'
  const chipButton = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.read-only-chip__button')
  const askBox = (el: HTMLElement) => el.querySelector<HTMLElement>('.read-only-chip__ask')
  const boxButton = (el: HTMLElement, name: string) => [...(askBox(el)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === name)!
  const readonlyOf = () => (crepe() as FakeCrepe & { readonly: boolean }).readonly

  it('S12, S43, S44: on saves the typing first, then writes the key; the chip shows between the zoom and the save chip, and nothing asked', async () => {
    let mtime = 10
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: ++mtime, size: body.content.length }))
    const el = await mount(FM + BODY)
    type('# Hello\n\ntyped first\n')
    // transformFile reads the file the flush has just written.
    diskHas(`${FM}# Hello\n\ntyped first\n`, 11)
    clickCog(el)
    await act(async () => {
      menuSwitch(el, 'Read only').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual([`${FM}# Hello\n\ntyped first\n`, `---\nstatus: draft\nreadonly: true\n---\n# Hello\n\ntyped first\n`])
    expect(writeFile.mock.calls[1]?.[0].expectedMtime).toBe(11)
    // The menu stays open with the check mark (S43); nothing asked.
    expect(menuSwitch(el, 'Read only').getAttribute('aria-pressed')).toBe('true')
    expect(askBox(el)).toBeNull()
    expect(readonlyOf()).toBe(true)
    expect([...el.querySelector('.status-chips')!.children].map((c) => c.className)).toEqual(['fold-all__trigger', 'page-settings', 'document-zoom', 'read-only-chip', expect.stringContaining('save-indicator')])
    // The watcher's echo of the switch carries this editor's mtime: no read, no reload, no bar (S12, S17).
    const reads = readFile.mock.calls.length
    await emit({ type: 'change', path: PATH, mtime: 12 })
    expect(readFile.mock.calls.length).toBe(reads)
    expect(el.querySelector('.conflict-bar')).toBeNull()
  })

  it('S45, S47, S48: the chip asks; the cog’s row while on opens the same box; "Turn Read only off" removes the key and the chip', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(LOCKED_FM + BODY)
    expect(chipButton(el)?.textContent).toBe('Read only')
    act(() => chipButton(el)!.click())
    expect(askBox(el)?.textContent).toContain('Allow edits?')
    act(() => chipButton(el)!.click())
    expect(askBox(el)).toBeNull()
    // The cog's row while on: the menu closes, the box opens under the chip.
    clickCog(el)
    act(() => menuSwitch(el, 'Read only').click())
    expect(menuIn(el)).toBeNull()
    expect(askBox(el)).not.toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
    diskHas(LOCKED_FM + BODY, 1)
    await act(async () => {
      boxButton(el, 'Turn Read only off').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(writeFile).toHaveBeenCalledExactlyOnceWith({ path: PATH, content: FM + BODY, expectedMtime: 1 })
    expect(chipButton(el)).toBeNull()
    expect(readonlyOf()).toBe(false)
  })

  it('S51: nothing but the cog and the chip turns it on or off — Cancel writes nothing', async () => {
    const el = await mount(LOCKED_FM + BODY)
    act(() => chipButton(el)!.click())
    act(() => boxButton(el, 'Cancel').click())
    expect(askBox(el)).toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
    expect(readonlyOf()).toBe(true)
  })

  it('a refused write is one passive notice, and the switch stays as it was', async () => {
    const onNotice = vi.fn()
    const el = await mount('---\na: [\n---\n' + BODY, 1, { onNotice })
    diskHas('---\na: [\n---\n' + BODY, 1)
    clickCog(el)
    await act(async () => {
      menuSwitch(el, 'Read only').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/^Read only could not change: frontmatter is not valid YAML/), 'error')
    expect(writeFile).not.toHaveBeenCalled()
    expect(chipButton(el)).toBeNull()
  })
})

/**
 * The tab's zoom key must match what the page shows (YAZ-3676 F3): the tab stores it (YAZ-3646 D14), and its tooltip and
 * the menu of ‹ › name it. The fake page knows one bullet, `day1:0`; a rebuilt state starts zoomed out, as the real one does.
 */
describe('the tab learns the level the page really shows (YAZ-3676 F3)', () => {
  const BULLETS = new Set(['day1:0'])
  let shown: string | null = null
  const onZoom = vi.fn()
  const wikis = createWikilinkResolveSource()
  const at = (zoomKey: string | null) => <Editor root="/vault" path={PATH} watch={watch} onOpenFile={openFile} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={wikis} onRetitle={noop} tabId="t1" zoomKey={zoomKey} onZoom={onZoom} />
  /** A quiet report, with the page and key it replaces (YAZ-3662 F6b). */
  const quietly = (key: string | null, from: string | null) => ['t1', key, true, null, { path: PATH, key: from }]
  async function open(zoomKey: string | null): Promise<void> {
    readFile.mockResolvedValueOnce({ path: PATH, content: FM + BODY, mtime: 1, size: 1 })
    shown = zoomKey // the page starts at the tab's level (`startKey`)
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    act(() => root?.render(at(zoomKey)))
    await settle()
    await settle()
  }
  beforeEach(() => {
    onZoom.mockReset()
    vi.mocked(getZoomKeyOf).mockImplementation(() => shown)
    vi.mocked(zoomPageTo).mockImplementation((_crepe, key) => {
      const next = key !== null && BULLETS.has(key) ? key : null
      const moved = next !== shown
      shown = next
      return moved
    })
    setMarkdownMock.mockImplementation((fake, md) => {
      ;(fake as unknown as FakeCrepe).md = md
      shown = null
    })
  })
  afterEach(() => {
    vi.mocked(getZoomKeyOf).mockImplementation(() => null)
    vi.mocked(zoomPageTo).mockImplementation(() => false)
    setMarkdownMock.mockImplementation((fake, md) => {
      ;(fake as unknown as FakeCrepe).md = md
    })
    _resetRenameContinuity()
  })

  it('YAZ-3676 F3: Back to a bullet that is no longer found shows the whole page, and the tab learns null quietly; a found bullet tells nothing', async () => {
    await open('day1:0')
    onZoom.mockReset() // the mount report (the copy's start level)
    await act(async () => root?.render(at('gone:0')))
    expect(onZoom.mock.calls).toEqual([quietly(null, 'gone:0')])
    onZoom.mockReset()
    await act(async () => root?.render(at('day1:0')))
    expect([shown, onZoom.mock.calls]).toEqual(['day1:0', []])
  })

  it('YAZ-3676 F3: a rebuild that removed the bullet tells the tab null quietly; a rebuild that kept it (E1) tells nothing', async () => {
    await open('day1:0')
    onZoom.mockReset()
    applyExternalMock.mockImplementationOnce((fake, md) => {
      ;(fake as unknown as FakeCrepe).md = md // E1 zooms back in; this bullet is gone, so the page stays whole
      shown = null
      return 'rebuilt'
    })
    diskHas(FM + '# Rewritten\n', 2)
    diskHas(FM + '# Rewritten\n', 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(onZoom.mock.calls).toEqual([quietly(null, 'day1:0')])
    onZoom.mockReset()
    shown = 'day1:0'
    applyExternalMock.mockImplementationOnce((fake, md) => {
      ;(fake as unknown as FakeCrepe).md = md
      return 'rebuilt'
    })
    diskHas(FM + '# Again\n', 3)
    diskHas(FM + '# Again\n', 3)
    await emit({ type: 'change', path: PATH, mtime: 3 })
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('YAZ-3676 F3: a rename that carries unsaved text keeps a zoom that is still valid: the page zooms back, and the tab hears its real key', async () => {
    registerRenameContinuity('/vault/old.md', { flush: async () => undefined, capture: () => ({ frontmatter: FM, body: '# Hello\n\nunsaved text\n' }), retire: noop })
    carryEditorAcrossRename('/vault/old.md', PATH)
    vi.mocked(moveCaretIntoZoom).mockImplementation(() => true)
    try {
      await open('day1:0')
      expect(setMarkdownMock).toHaveBeenCalledWith(expect.anything(), '# Hello\n\nunsaved text\n')
      expect(vi.mocked(zoomPageTo)).toHaveBeenCalledWith(expect.anything(), 'day1:0')
      expect([shown, onZoom.mock.calls]).toEqual(['day1:0', [quietly('day1:0', 'day1:0')]])
    } finally {
      vi.mocked(moveCaretIntoZoom).mockReset()
    }
  })
})

/**
 * The folder's Page tab (YAZ-4584 D38): the Outline view renamed, now the page editor on the folder's `.folder.md` —
 * the body alone, the frontmatter split off. The folder page writes its settings into the SAME file, so the two
 * writers must never lose each other's bytes. A tiny disk with mtime guards stands under the real `writeProperty`.
 */
describe('the folder Page tab (YAZ-4584 D38)', () => {
  const VAULT = '/pg'
  const DIR = `${VAULT}/Projects`
  const PAGE = `${DIR}/.folder.md`
  const SETTINGS = '---\nfolder_settings:\n  views:\n    - type: outline\n      name: Page\n    - type: table\n      name: Table\n---\n'
  let disk: { content: string; mtime: number }
  let source: ReturnType<typeof createWikilinkResolveSource>

  /** The index's word on the settings file, as the bridge feeds it. */
  const feedIndex = (): void => {
    const properties = frontmatter.parseFrontmatter(frontmatter.splitFrontmatter(disk.content).frontmatter).properties
    act(() => source.update(() => null, [], [{ path: PAGE, name: '.folder.md', basename: '.folder', title: 'Projects', folder: 'Projects', ext: 'md', size: disk.content.length, ctime: 1, mtime: disk.mtime, properties, aliases: [], tags: [], links: [], embeds: [] } as IndexRecord]))
  }

  async function openFolder(content: string): Promise<HTMLElement> {
    disk = { content, mtime: 10 }
    tree.mockImplementation(async (r) => ({ root: r, tree: [{ type: 'dir', name: 'Projects', path: DIR, children: [] }], generatedAt: 1 }))
    readFile.mockImplementation(async (path) => {
      if (path !== PAGE) throw new BridgeRequestError('NOT_FOUND', 'path does not exist')
      return { path, content: disk.content, mtime: disk.mtime, size: disk.content.length }
    })
    // The main process's guard: a write against an older mtime is a CONFLICT that names the disk's.
    writeFile.mockImplementation(async ({ path, content: next, expectedMtime }) => {
      if (expectedMtime !== disk.mtime) throw new BridgeRequestError('CONFLICT', 'file changed on disk since last read', disk.mtime)
      disk = { content: next, mtime: disk.mtime + 1 }
      return { path, mtime: disk.mtime, size: next.length }
    })
    source = createWikilinkResolveSource()
    feedIndex()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<Editor root={VAULT} path={DIR} watch={watch} onOpenFile={openFile} onRetitle={noop} commentsOrder="oldest" onChangeCommentsOrder={noop} wikilinks={source} />))
    for (let i = 0; i < 4; i++) await settle()
    return container
  }

  /** The folder page writes a key of its own `.folder.md` (its cog, a view edit): the real door, `transformFile`. */
  async function settingsWrite(): Promise<void> {
    await act(async () => void (await writeProperty(PAGE, 'show_page_file', true)))
  }

  it('a stored Outline opens as the Page tab: the page editor holds the BODY of `.folder.md`; the folder page keeps the one title and properties panel', async () => {
    const el = await openFolder(`${SETTINGS}# Intro\n`)
    expect([...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['Page', 'Table'])
    expect(createCrepeMock).toHaveBeenCalledTimes(1)
    expect(crepe().md).toBe('# Intro\n')
    expect(el.querySelector('.view-page .folder-page-doc .editor-mount')).not.toBeNull()
    expect(el.querySelectorAll('.page-title')).toHaveLength(1)
    expect(el.querySelectorAll('.editor-host')).toHaveLength(1) // the folder page's scroller; the Page has none of its own
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('edits and saves the body: the save keeps the settings frontmatter byte for byte', async () => {
    await openFolder(`${SETTINGS}# Intro\n`)
    type('# Intro\n\ntyped\n')
    await pastDebounce()
    expect(disk.content).toBe(`${SETTINGS}# Intro\n\ntyped\n`)
  })

  it('a settings write while typing keeps BOTH: the watcher brings the new frontmatter, the save brings the typing', async () => {
    await openFolder(`${SETTINGS}# Intro\n`)
    type('# Intro\n\ntyped before the setting\n')
    await settingsWrite()
    expect(disk.content).toContain('show_page_file: true')
    expect(disk.content).toContain('# Intro\n') // the settings write kept the body that was on disk
    await emit({ type: 'change', path: PAGE, mtime: disk.mtime })
    await pastDebounce()
    expect(el().querySelector('.conflict-bar')).toBeNull()
    expect(disk.content).toContain('show_page_file: true')
    expect(disk.content).toContain('folder_settings:')
    expect(frontmatter.splitFrontmatter(disk.content).body).toBe('# Intro\n\ntyped before the setting\n')
  })

  it('a settings write that lands before the watcher speaks: the refused save adopts the new frontmatter and keeps the typing', async () => {
    await openFolder(`${SETTINGS}# Intro\n`)
    type('# Intro\n\nraced\n')
    await settingsWrite()
    await pastDebounce()
    await settle()
    expect(el().querySelector('.conflict-bar')).toBeNull()
    expect(disk.content).toContain('show_page_file: true')
    expect(frontmatter.splitFrontmatter(disk.content).body).toBe('# Intro\n\nraced\n')
  })

  // YAZ-3746 13BM PS1, PS2: the folder ⚙ holds the folder page's own settings only; the Page tab's text switches moved to
  // the Page's own settings button on its view toolbar (the other views' sliders), and still write into `.folder.md`.
  it("the page's page switches show in the Page tab's own settings button, not in the folder page's cog, and write into `.folder.md` with the body kept (D35, 13BM)", async () => {
    const el = await openFolder(`${SETTINGS}# Intro\n`)
    expect(el.querySelectorAll('.page-settings')).toHaveLength(2) // the folder page's cog, and the Page's own button
    click(el.querySelector<HTMLElement>('.status-chips .page-settings__trigger')!)
    const folderMenu = menuIn(el.querySelector('.status-chips')!)!
    expect(folderMenu.textContent).toContain('Projects (folder page)')
    expect(folderMenu.textContent).toContain('Page file in the sidebar')
    expect(folderMenu.textContent).not.toContain('Section indent')
    expect(folderMenu.textContent).not.toContain('Line numbers')
    expect(folderMenu.textContent).not.toContain('words')
    click(el.querySelector<HTMLElement>('.status-chips .page-settings__trigger')!)
    const pageButton = el.querySelector<HTMLElement>('.view-toolbar__actions .page-settings > button[aria-label="Page settings"]')!
    click(pageButton)
    const menu = menuIn(el.querySelector('.view-toolbar__actions')!)!
    expect(menu.textContent).toContain('Section indent')
    expect(menu.textContent).not.toContain('Page file in the sidebar')
    expect(menu.textContent).toContain('2 words') // the Page body's count (the fake editor's text is its markdown)
    click([...menu.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.replace('✓', '').trim() === 'Section indent')!)
    await settle()
    expect(disk.content).toContain('section-indent: true')
    expect(frontmatter.splitFrontmatter(disk.content).body).toBe('# Intro\n')
  })

  it("the Page's fold-all button stands in the folder page's toolbar, left of the cog, and runs on the Page; it goes as another view shows (10D)", async () => {
    const view = { state: { doc: 'the state' }, dispatch: vi.fn(), dom: document.createElement('div') }
    vi.mocked(editorViewOf).mockReturnValue(view as never)
    try {
      const el = await openFolder(`${SETTINGS}# Intro\n`)
      expect([...el.querySelector('.status-chips')!.children].map((c) => c.className.split(' ')[0])).toEqual(['fold-all__trigger', 'page-settings', 'document-zoom', 'save-indicator'])
      expect(el.querySelectorAll('.fold-all__trigger')).toHaveLength(1)
      foldAll.next = 'collapse'
      await act(async () => el.querySelector<HTMLElement>('.status-chips > .fold-all__trigger')!.click())
      expect(setAllDocumentFolds).toHaveBeenLastCalledWith(true)
      expect(foldAll.command).toHaveBeenLastCalledWith(view.state, view.dispatch)
      click([...el.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Table')!)
      await settle()
      expect(el.querySelector('.fold-all__trigger')).toBeNull()
    } finally {
      vi.mocked(editorViewOf).mockImplementation(emptyView as never)
    }
  })

  it('a read-only folder page makes the Page read only (D36), and the toolbar takes the Page back off as another view shows', async () => {
    const el = await openFolder(`---\nreadonly: true\n${SETTINGS.slice(4)}# Intro\n`)
    expect((crepe() as FakeCrepe & { readonly: boolean }).readonly).toBe(true)
    click([...el.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Table')!)
    await settle()
    click(el.querySelector<HTMLElement>('.status-chips .page-settings__trigger')!)
    expect(menuIn(el)!.textContent).not.toContain('Section indent')
  })

  const el = (): HTMLElement => container!
  const click = (target: HTMLElement): void => act(() => target.click())
})

/**
 * Read only for the whole vault, with a timed "Allow edits" (YAZ-4939): `vaultReadOnly` reaches the page through the
 * `Editor` wrapper's context. The page's own switch is never written for it.
 */
describe('Read only for the whole vault, with a timed "Allow edits" (YAZ-4939)', () => {
  const LOCKED_FM = '---\nstatus: draft\nreadonly: true\n---\n'
  const chipButton = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.read-only-chip__button')
  const lockNow = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.read-only-chip__lock')
  const askBox = (el: HTMLElement) => el.querySelector<HTMLElement>('.read-only-chip__ask')
  const boxLabels = (el: HTMLElement) => [...(askBox(el)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].map((b) => b.textContent)
  const boxButton = (el: HTMLElement, name: string) => [...(askBox(el)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === name)!
  const readonlyOf = () => (crepe() as FakeCrepe & { readonly: boolean }).readonly
  const allow = async (el: HTMLElement, name: string) => {
    act(() => chipButton(el)!.click())
    await act(async () => {
      boxButton(el, name).click()
      await vi.advanceTimersByTimeAsync(0)
    })
  }

  it('the vault On: a page with no switch of its own opens read only, with the chip and the cog’s row On; the box offers the three times and Cancel, no "Turn Read only off"; nothing is written', async () => {
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    expect(readonlyOf()).toBe(true)
    expect(chipButton(el)?.textContent).toBe('Read only')
    expect(lockNow(el)).toBeNull()
    act(() => chipButton(el)!.click())
    expect(boxLabels(el)).toEqual(['Allow edits for 1 minute', '10 minutes', 'Until I close this tab', 'Cancel'])
    act(() => boxButton(el, 'Cancel').click())
    clickCog(el)
    expect(menuSwitch(el, 'Read only').getAttribute('aria-pressed')).toBe('true')
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('the vault Off: the page is editable, no chip', async () => {
    const el = await mount(FM + BODY, 1, { vaultReadOnly: false })
    expect(readonlyOf()).toBe(false)
    expect(chipButton(el)).toBeNull()
  })

  it('"Allow edits for 1 minute": the page edits and the chip reads "Editing · 1:00" with "Lock now"; at zero the page saves what was typed, then locks again, and the page is never written for the switch', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    await allow(el, 'Allow edits for 1 minute')
    expect(readonlyOf()).toBe(false)
    expect(chipButton(el)?.textContent).toBe('Editing · 1:00')
    expect(chipButton(el)?.classList.contains('read-only-chip__button--editing')).toBe(true)
    expect(lockNow(el)?.textContent).toBe('Lock now')
    // The last keys land 100 ms before zero: the autosave's 500 ms is not up, so the write at zero is the unlock's own save.
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000 - 100)))
    expect(readonlyOf()).toBe(false)
    type('# Hello\n\ntyped while allowed\n')
    expect(writeFile).not.toHaveBeenCalled()
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)))
    await settle()
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual([`${FM}# Hello\n\ntyped while allowed\n`])
    expect(readonlyOf()).toBe(true)
    expect(chipButton(el)?.textContent).toBe('Read only')
    expect(lockNow(el)).toBeNull()
  })

  it('"Lock now" saves what was typed and locks at once', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    await allow(el, '10 minutes')
    expect(chipButton(el)?.textContent).toBe('Editing · 10:00')
    type('# Hello\n\nquick\n')
    await act(async () => {
      lockNow(el)!.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual([`${FM}# Hello\n\nquick\n`])
    expect(readonlyOf()).toBe(true)
    expect(chipButton(el)?.textContent).toBe('Read only')
  })

  it('YAZ-6460 item 13: publishes timed unlock to pageUnlockStore and awaits dependent flushes before relocking', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    expect(getPageUnlockUntil(PATH)).toBeNull()

    await allow(el, '10 minutes')
    const published = getPageUnlockUntil(PATH)
    expect(published).not.toBeNull()
    expect(published!).toBeGreaterThan(Date.now())

    let releaseDependent!: () => void
    const dependentFlush = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseDependent = resolve
        }),
    )
    const off = registerPageUnlockFlush(PATH, dependentFlush)

    await act(async () => {
      lockNow(el)!.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    // Dependent flush started and the page stays unlocked until it settles.
    expect(dependentFlush).toHaveBeenCalledTimes(1)
    expect(getPageUnlockUntil(PATH)).toBe(published)

    await act(async () => {
      releaseDependent()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(getPageUnlockUntil(PATH)).toBeNull()
    expect(readonlyOf()).toBe(true)
    off()
  })

  it('YAZ-5164: the unlock and the lock keep the place (Yaseen: "if I lock now again, it then jumps me somewhere else"): each switch runs inside holdPagePlace', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    const held: boolean[] = []
    vi.mocked(holdPagePlace).mockClear().mockImplementation((_view, change) => {
      const out = change()
      held.push(readonlyOf())
      return out
    })
    await allow(el, '10 minutes')
    expect(held).toContain(false)
    held.length = 0
    await act(async () => {
      lockNow(el)!.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(readonlyOf()).toBe(true)
    // The lock happened inside the hold: the place was read before it and put back after it.
    expect(held).toContain(true)
    vi.mocked(holdPagePlace).mockImplementation((_view, change) => change())
  })

  it('YAZ-4997: Esc and ⌘↵ in the text (`lockAgain`) save and lock an unlocked page at once, as Lock now; with nothing to lock they decline, so the keys keep their meaning', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    const lockAgain = () => (createCrepeMock.mock.calls.at(-1)![0] as unknown as CreateCrepeOptions).lockAgain!()
    expect(lockAgain()).toBe(false) // locked: nothing to lock
    await allow(el, '10 minutes')
    expect(chipButton(el)?.title).toBe('Edits are allowed for now. Click for another time. Lock again (Esc / Cmd+Enter).')
    expect(lockNow(el)?.title).toBe('Lock this page again now (Esc / Cmd+Enter)')
    type('# Hello\n\nquick\n')
    let locked = false
    await act(async () => {
      locked = lockAgain()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(locked).toBe(true)
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual([`${FM}# Hello\n\nquick\n`])
    expect(readonlyOf()).toBe(true)
    expect(chipButton(el)?.textContent).toBe('Read only')
    expect(lockAgain()).toBe(false)
  })

  it('YAZ-4997 round 2: the box keeps the caret as it opens; a choice and Esc give it back to the page, Lock now the focus alone', async () => {
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    const back = vi.mocked(giveCaretBack)
    back.mockClear()
    act(() => chipButton(el)!.click())
    act(() => void askBox(el)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(askBox(el)).toBeNull()
    expect(back.mock.calls).toEqual([[crepe(), { kept: 'the caret' }]])
    expect(readonlyOf()).toBe(true)
    await allow(el, 'Allow edits for 1 minute')
    expect(back.mock.calls.at(-1)).toEqual([crepe(), { kept: 'the caret' }])
    expect(readonlyOf()).toBe(false)
    await act(async () => {
      lockNow(el)!.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(back.mock.calls.at(-1)).toEqual([crepe(), null])
    expect(back).toHaveBeenCalledTimes(3)
  })

  it('YAZ-4997: in a vault that is not read only, a page without its own Read only has nothing to lock: Esc and ⌘↵ keep their meaning', async () => {
    await mount(FM + BODY, 1, { vaultReadOnly: false })
    expect((createCrepeMock.mock.calls.at(-1)![0] as unknown as CreateCrepeOptions).lockAgain!()).toBe(false)
  })

  it('"Until I close this tab" unlocks with no clock; the cog’s row still reads On, and a click on it then is "Lock now"', async () => {
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    await allow(el, 'Until I close this tab')
    expect(readonlyOf()).toBe(false)
    expect(chipButton(el)?.textContent).toBe('Editing · until close')
    clickCog(el)
    expect(menuSwitch(el, 'Read only').getAttribute('aria-pressed')).toBe('true')
    await act(async () => {
      menuSwitch(el, 'Read only').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(readonlyOf()).toBe(true)
    expect(chipButton(el)?.textContent).toBe('Read only')
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('precedence: the vault On wins — a page with its own switch on has no "Turn Read only off"; with the vault Off it has, and the times too', async () => {
    const el = await mount(LOCKED_FM + BODY, 1, { vaultReadOnly: true })
    expect(readonlyOf()).toBe(true)
    act(() => chipButton(el)!.click())
    expect(boxLabels(el)).toEqual(['Allow edits for 1 minute', '10 minutes', 'Until I close this tab', 'Cancel'])
    act(() => boxButton(el, 'Cancel').click())
    act(() => root?.unmount())
    const open = await mount(LOCKED_FM + BODY, 1, { vaultReadOnly: false })
    act(() => chipButton(open)!.click())
    expect(boxLabels(open)).toEqual(['Allow edits for 1 minute', '10 minutes', 'Until I close this tab', 'Turn Read only off', 'Cancel'])
    // A time choice here too: the page's own switch stays in the file.
    await act(async () => {
      boxButton(open, 'Allow edits for 1 minute').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(readonlyOf()).toBe(false)
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('no work per keystroke: while an unlock runs, typing changes the lock not at all (no setReadonly call), and the host arms one timeout for the unlock', async () => {
    const el = await mount(FM + BODY, 1, { vaultReadOnly: true })
    await allow(el, '10 minutes')
    const fake = crepe() as FakeCrepe & { setReadonly: (on: boolean) => void }
    const spy = vi.spyOn(fake, 'setReadonly')
    for (let i = 0; i < 20; i++) type(`# Hello\n\nkey ${i}\n`)
    expect(spy).not.toHaveBeenCalled()
  })
})

/**
 * A table section collapsed in a read-only page (YAZ-4939): a view change. The editor tells the host (`VIEW_ONLY_CHANGE`
 * on its DOM, `tableSubhead.ts`), and the host takes the live text as saved: nothing is written while the page is locked
 * — not by the autosave, the unmount, the window's close nor a cog key — and an unlocked page's next save writes it.
 */
describe('a table collapse in a read-only page is a view change (YAZ-4939)', () => {
  const LOCKED_FM = '---\nstatus: draft\nreadonly: true\n---\n'
  const TABLE = '| A |\n| - |\n| s |\n| r |\n\n<!-- table: subhead 3 -->\n'
  const FOLDED = '| A |\n| - |\n| s |\n| r |\n\n<!-- table: fold 4, subhead 3 -->\n'
  let view: { state: null; dispatch: () => void; dom: HTMLElement }
  beforeEach(() => {
    view = { state: null, dispatch: () => undefined, dom: document.createElement('div') }
    vi.mocked(editorViewOf).mockReturnValue(view as never)
  })
  afterEach(() => vi.mocked(editorViewOf).mockImplementation(emptyView as never))
  /** The editor collapsed a section in a view that is not editable: the doc holds the fold, and the host is told. */
  const collapse = () =>
    act(() => {
      crepe().md = FOLDED
      view.dom.dispatchEvent(new Event(VIEW_ONLY_CHANGE))
    })

  it('a page’s own Read only: the collapse is never written — not by the autosave, the window’s close or the unmount', async () => {
    const el = await mount(LOCKED_FM + TABLE)
    collapse()
    await pastDebounce()
    expect(el.querySelector('.save-indicator--saved')).not.toBeNull()
    await act(async () => void (await Promise.all(flushListeners.map((l) => l()))))
    act(() => root?.unmount())
    root = null
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('the vault’s Read only: a cog key after a collapse writes the key over the disk’s body; after "Allow edits" the next save writes the collapse with the text', async () => {
    writeFile.mockImplementation(async (body) => ({ path: body.path, mtime: 20, size: body.content.length }))
    const el = await mount(FM + TABLE, 1, { vaultReadOnly: true })
    collapse()
    clickCog(el)
    diskHas(FM + TABLE, 1)
    await act(async () => {
      menuSwitch(el, 'Guide lines').click()
      await vi.advanceTimersByTimeAsync(0)
    })
    await settle()
    expect(writeFile.mock.calls.map(([body]) => body.content)).toEqual(['---\nstatus: draft\nguide-lines: false\n---\n' + TABLE])
    clickCog(el)
    act(() => el.querySelector<HTMLButtonElement>('.read-only-chip__button')!.click())
    await act(async () => {
      [...el.querySelectorAll<HTMLButtonElement>('.read-only-chip__ask button')].find((b) => b.textContent === '10 minutes')!.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    type(FOLDED.replace('| r |', '| x |'))
    await pastDebounce()
    expect(writeFile.mock.calls.at(-1)![0].content).toBe('---\nstatus: draft\nguide-lines: false\n---\n' + FOLDED.replace('| r |', '| x |'))
  })
})

describe('a page keeps its own line end on save (YAZ-5150)', () => {
  const CRLF = (text: string): string => text.replace(/\n/g, '\r\n')
  const FM_LF = '---\nstatus: draft\n---\n'
  const BODY_LF = '# Title\n\nText\n\n```js\nconst a = 1\n```\n\n```card\nFront\n---\nBack\n```\n'
  const EDIT_LF = BODY_LF.replace('Text', 'Text, edited')

  it('a Windows page: the editor gets the text with `\\n` alone, and one edit saves the whole file with `\\r\\n` again', async () => {
    await mount(CRLF(FM_LF + BODY_LF))
    expect(createCrepeMock.mock.calls.at(-1)![0].defaultValue).toBe(BODY_LF)
    type(EDIT_LF)
    await pastDebounce()
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls[0]![0].content).toBe(CRLF(FM_LF + EDIT_LF))
  })

  it('a Mac page saves byte for byte as before', async () => {
    await mount(FM_LF + BODY_LF)
    expect(createCrepeMock.mock.calls.at(-1)![0].defaultValue).toBe(BODY_LF)
    type(EDIT_LF)
    await pastDebounce()
    expect(writeFile.mock.calls[0]![0].content).toBe(FM_LF + EDIT_LF)
  })

  it('a Windows page: a property write from outside is still absorbed, and the next save keeps `\\r\\n`', async () => {
    const el = await mount(CRLF(FM_LF + BODY_LF))
    diskHas(CRLF('---\nstatus: done\n---\n' + BODY_LF), 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(setMarkdownMock).not.toHaveBeenCalled()
    expect(el.querySelector('.conflict-bar')).toBeNull()
    type(EDIT_LF)
    await pastDebounce()
    expect(writeFile.mock.calls[0]![0]).toEqual({ path: PATH, content: CRLF('---\nstatus: done\n---\n' + EDIT_LF), expectedMtime: 2 })
  })

  it('a Windows page changed outside: the editor gets the new text with `\\n` alone', async () => {
    await mount(CRLF(FM_LF + BODY_LF))
    // Read twice: the change handler's look, then the reload's.
    diskHas(CRLF(FM_LF + EDIT_LF), 2)
    diskHas(CRLF(FM_LF + EDIT_LF), 2)
    await emit({ type: 'change', path: PATH, mtime: 2 })
    expect(crepe().md).toBe(EDIT_LF)
    await pastDebounce()
    expect(writeFile).not.toHaveBeenCalled()
  })
})

describe('sync conflict copy banner (YAZ-6828 W4)', () => {
  function idxRec(filePath: string): IndexRecord {
    const name = filePath.slice(filePath.lastIndexOf('/') + 1)
    const base = name.replace(/\.(md|markdown)$/i, '')
    return { path: filePath, name, basename: base, title: base, folder: '', ext: 'md', size: 10, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [] }
  }

  it('shows the conflict notice and opens the original file when it exists (including after index loads)', async () => {
    const wikilinks = createWikilinkResolveSource()
    const conflictPath = '/vault/Notes (conflict MacBook Pro (2), 2026-12-07).md'
    const originalPath = '/vault/Notes.md'

    const el = await mount('---\nid: YAZ-1\n---\n# Draft\n', 1, { path: conflictPath, wikilinks })
    const notice = el.querySelector('.card-file-notice')
    expect(notice?.textContent).toContain('Sync conflict copy — IDs, links, and cards stay on the original file.')
    // Original is not in the index yet → no "Open original" button.
    expect(notice?.querySelector('button')).toBeNull()

    // Once the index lands with the original sibling, "Open original" appears and calls onOpenFile.
    act(() => {
      wikilinks.update(() => null, [idxRec(originalPath)], [])
    })
    const btn = el.querySelector<HTMLButtonElement>('.card-file-notice button')
    expect(btn?.textContent).toBe('Open original')
    act(() => btn!.click())
    expect(openFile).toHaveBeenCalledWith(originalPath)
  })

  it('resolves a hidden .folder.md original sibling to its directory path so Open original opens FolderView (YAZ-6839)', async () => {
    const wikilinks = createWikilinkResolveSource()
    const folderOrig = '/vault/Projects/.folder.md'
    wikilinks.update(() => null, [], [idxRec(folderOrig)])

    const el = await mount('---\ntitle: Projects\n---\n', 1, {
      path: '/vault/Projects/folder (conflict, 2026-12-07).md',
      wikilinks,
    })
    const btn = el.querySelector<HTMLButtonElement>('.card-file-notice button')
    expect(btn?.textContent).toBe('Open original')
    act(() => btn!.click())
    expect(openFile).toHaveBeenCalledWith('/vault/Projects')
  })

  it('opens a card-file sync conflict copy in the plain Markdown editor instead of CardFileView', async () => {
    const conflictCard = '/vault/my-card-yaz-10 (conflict Mac-A, 2026-12-07).md'
    const el = await mount('---\nkind: card\n---\n```card\nFront\n---\nBack\n```\n<!-- card: YAZ-10 -->\n', 1, {
      path: conflictCard,
    })
    expect(el.querySelector('.card-file-notice')?.textContent).toContain('Sync conflict copy')
    expect(el.querySelector('[data-card-file-stub]')).toBeNull()
    expect(createCrepeMock).toHaveBeenCalled()
  })

  it('shows no conflict notice on a normal page', async () => {
    const el = await mount('---\nid: YAZ-1\n---\n# Normal\n')
    expect(el.querySelector('.card-file-notice')).toBeNull()
  })
})
