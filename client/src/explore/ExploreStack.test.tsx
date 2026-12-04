/**
 * The explore stack (YAZ-2571) in jsdom: ⌘⇧F opens a search with the caret in it; Enter opens the page ON TOP for
 * reading; E turns that layer into the editor; a link in a page adds a layer; Esc removes one layer at a time, and
 * a covered layer keeps its scroll place because it never unmounts; ⌘↵ opens the top page in a tab; 12 layers at most.
 * `createCrepe` and the bridge are stand-ins (the preview panel's test does the same): a read-only Crepe is built
 * per page layer with the stack's link doors, and nothing writes.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { act, useContext, useEffect, useState, type ReactNode } from 'react'
import { TitleRowControls } from '../editor/PageFrame'
import { StatusChips } from '../editor/StatusChips'
import { createRoot, type Root } from 'react-dom/client'
import type { IndexRecord, PageView } from '@shared/types'
import { CrepeFeature } from '../editor/crepe'
import { createWikilinkResolveSource } from '../editor/wikilink/wikilinkPlugin'
import type { WatchSource } from '../hooks/useWatch'
import type { SearchVault } from '../search/useSearchResults'
import { FindBar } from '../editor/find/FindBar'
import { createFindChannel } from '../editor/find/findChannel'
import { NO_FOLDER_PAGE_NOTICE } from './exploreMenu'
import { exploreRecents as exploreRecentsNow, moveExploreRecent, rememberExploreRecent, reloadExploreRecents, resetExploreRecents } from './exploreRecents'
import { onPageWindowRequest } from '../views/pageWindowRequest'
import { registerRenameContinuity } from '../lib/renameContinuity'
import { requestZoom } from '../editor/zoomRequest'
import { ExploreStack, FULL_NOTICE, type ExploreStackProps } from './ExploreStack'
import { DEFAULT_REVIEW_SETTINGS } from '@shared/reviews'
import { layerPlace, MAX_LAYERS, type ExploreRequest } from './layers'
import { watchCardLanding } from '../editor/card/cardOpen'
import { tileCells } from './tile'
import { TITLE_ROOM } from './ExploreHeadMore'
import { ago } from './recentSections'
import { readPagePlace, showPagePlace } from '../editor/pagePlace'
import { registerPageView } from '../lib/pageView'
import { tellReadOnlyEdit } from '../editor/readOnlyEdit'
import { confirmResetHistory } from '../editor/card/testResetHistory'
import { placeOf } from '../test-placeName'
import { openMenuAt } from '../editor/linkMenu'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

type Crepe = { opts: Record<string, unknown> & { root: HTMLElement; defaultValue?: string; wikilinkNav?: { openCurrent: (path: string) => void }; markdownLinkNav?: { openPath: (path: string, where: string) => void } }; create: Mock; setReadonly: Mock; destroy: Mock }

const { readFile, writeFile, index, openLink, crepes } = vi.hoisted(() => ({
  readFile: vi.fn<(path: string) => Promise<{ path: string; content: string; mtime: number; size: number }>>(),
  writeFile: vi.fn<(req: { path: string; content: string }) => Promise<{ path: string; mtime: number; size: number }>>(),
  index: vi.fn(),
  openLink: vi.fn(),
  crepes: [] as Crepe[],
}))

vi.mock('../api', () => ({ api: { readFile, writeFile, index, shell: { openLink } } }))
/** Card views the tests stand in for (YAZ-5145: the Inbox's E opens the landed card's Edit card). */
/** A page's own cards as the card view draws them (`cardBlockView.ts`: `data-page-card`, the card's ID on it), added to `page`. */
function drawPageCards(page: HTMLElement, ids: readonly string[]): HTMLElement[] {
  return ids.map((id) => {
    const el = page.appendChild(Object.assign(document.createElement('div'), { className: 'card' }))
    el.dataset.pageCard = ''
    el.dataset.cardId = id
    return el
  })
}
/** A card embed as `cardEmbed.ts` draws it: a `.card` too, not one of the page's own cards. */
const embedCard = (page: HTMLElement): HTMLElement => page.appendChild(Object.assign(document.createElement('div'), { className: 'card card-embed' }))
const fakeCards = vi.hoisted(() => new WeakMap<Element, { view: { editable: boolean }; edit: () => void }>())
vi.mock('../editor/card/cardBlockView', async (importOriginal) => {
  const real = await importOriginal<typeof import('../editor/card/cardBlockView')>()
  return { ...real, cardBlockViewOfDom: (dom: Element | null) => (dom !== null && fakeCards.get(dom)) || real.cardBlockViewOfDom(dom) }
})
vi.mock('../editor/createCrepe', () => ({
  createCrepe: vi.fn((opts: Crepe['opts']) => {
    const inst: Crepe = { opts, create: vi.fn(async () => {}), setReadonly: vi.fn(), destroy: vi.fn() }
    const pm = document.createElement('div')
    pm.className = 'ProseMirror'
    pm.textContent = opts.defaultValue ?? ''
    opts.root.appendChild(pm)
    crepes.push(inst)
    return inst
  }),
  // The card window's look (YAZ-4962): no pill labels or image URLs here, the card's text as written.
  cardLook: () => ({}),
  // The fold-all button reads the view: the stand-in's document, a state the fold stand-ins below ignore.
  editorViewOf: (crepe: Crepe) => ({ dom: crepe.opts.root.firstChild, state: {}, dispatch: folds.dispatch }),
  // The reading cog's counts (YAZ-5974): the stand-in's text.
  getPlainText: (crepe: Crepe) => crepe.opts.defaultValue ?? '',
}))
/** Where the reading layer stands (YAZ-5164): jsdom draws no boxes; the real reading is in pagePlace.test.ts. */
vi.mock('../editor/pagePlace', () => ({
  readPagePlace: vi.fn(() => null),
  showPagePlace: vi.fn(() => false),
  keepPlace: vi.fn((_scroller: Element, put: () => void) => {
    put()
    return () => undefined
  }),
}))
const folds = vi.hoisted(() => ({ dispatch: vi.fn(), next: 'collapse' as 'collapse' | 'expand' | 'none', runs: [] as boolean[] }))
/** The table of contents' landing (YAZ-5164: a page opened at a card lands as a jump from the outline does), recorded. */
const landed = vi.hoisted(() => vi.fn())
vi.mock('../editor/toc/tocMotion', async (importOriginal) => ({ ...(await importOriginal<typeof import('../editor/toc/tocMotion')>()), landOn: landed }))
vi.mock('../editor/outline/foldAllHotkeys', () => ({
  FOLDS_CHANGED_EVENT: 'yaseendocs:folds-changed',
  nextDocumentFold: () => folds.next,
  setAllDocumentFolds: (collapse: boolean) => () => {
    folds.runs.push(collapse)
    return true
  },
}))
/** The board embed's window (YAZ-4943), stood in: each mount records its host; the handle records what the layer asks. */
type FakeBoard = { host: import('../editor/embed/types').BoardWindowHost; dom: HTMLElement; destroy: Mock; showPage: Mock; handleKey: Mock; setSelected: Mock }
const boards = vi.hoisted(() => ({ made: [] as FakeBoard[] }))
vi.mock('../editor/embed/types', () => ({
  loadBoardWindow: () =>
    Promise.resolve({
      mountBoardWindow: (host: FakeBoard['host']) => {
        const dom = document.createElement('div')
        dom.className = 'board-window board-window--fill'
        dom.tabIndex = -1
        const made: FakeBoard = { host, dom, destroy: vi.fn(), showPage: vi.fn(), handleKey: vi.fn(() => true), setSelected: vi.fn() }
        boards.made.push(made)
        return { dom, update: vi.fn(), setSelected: made.setSelected, handleKey: made.handleKey, setFolded: vi.fn(), setFoldable: vi.fn(), menuRows: () => [], fit: vi.fn(), showPage: made.showPage, flush: vi.fn(), destroy: made.destroy }
      },
    }),
}))
/** The hover panel (YAZ-5920), stood in: it says which page it shows, its hint and its anchor. The dwell and the store are real. */
vi.mock('../sidebar/HoverPreviewHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sidebar/HoverPreviewHost')>()),
  PreviewPanel: (p: { path: string; name: string; hint?: string }) => <div className="test-hover-preview" data-path={p.path} data-name={p.name} data-hint={p.hint} />,
}))
/** The comment stream and Linked mentions (round 1, item 3), stood in: each says what it was handed, and a mention click opens its page. */
const under = vi.hoisted(() => ({ comments: [] as Array<{ path: string; content: string; order: string }>, backlinks: [] as string[] }))
vi.mock('../comments/CommentsSection', () => ({
  CommentsSection: (p: { file: { path: string; content: string }; order: string }) => {
    under.comments.push({ path: p.file.path, content: p.file.content, order: p.order })
    return <section className="comments" data-path={p.file.path} />
  },
}))
vi.mock('../links/BacklinksSection', () => ({
  BacklinksSection: (p: { path: string; openCurrent: (path: string) => void }) => {
    under.backlinks.push(p.path)
    return (
      <section className="backlinks">
        <button type="button" className="mention" onClick={() => p.openCurrent('/v/beta.md')}>
          beta mentions it
        </button>
      </section>
    )
  },
}))

const rec = (path: string, title: string, extra: Partial<IndexRecord> = {}): IndexRecord => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return { path, name, basename: name.replace(/\.md$/, ''), title, folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1, properties: {}, aliases: [], tags: [], links: [], embeds: [], ...extra }
}
const RECORDS = [rec('/v/alpha.md', 'Alpha', { id: 'EMB-1' }), rec('/v/beta.md', 'Beta', { tags: ['greek'] }), rec('/v/conjecture.md', 'conjecture (vocab)')]
const watch: WatchSource = { subscribe: () => () => undefined }
const wikilinks = createWikilinkResolveSource()
const vaults: SearchVault[] = [{ root: '/v', watch, dirs: ['/v/sub'], files: [] }]
const candidates = { candidates: [], subscribe: () => () => undefined }
const viewOnly = { resolve: null, subscribe: () => () => undefined } as unknown as import('../editor/wikilink/viewOnlyLinkSource').ViewOnlyLinkSource

/** The page editor's stand-in: its header's title row holds the layer's page controls, as the editor's does (YAZ-5974). */
function StubEditor({ path }: { path: string }) {
  const controls = useContext(TitleRowControls)
  return (
    <div className="editor" data-editor={path}>
      <div className="page-header">{controls}</div>
    </div>
  )
}

let root: Root | null = null
let el: HTMLElement
let props: ExploreStackProps
const editors: string[] = []

const flush = () => act(async () => await Promise.resolve())

function render(request: number) {
  act(() => root?.render(<ExploreStack {...props} request={request} />))
}
async function mount(request = 1) {
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  render(request)
  await flush()
  await flush()
}

const layers = () => [...el.querySelectorAll<HTMLElement>('.explore__layer')]
const live = () => layers().filter((l) => !l.classList.contains('explore__layer--out'))
const top = () => live()[live().length - 1]
const input = () => top().querySelector<HTMLInputElement>('.explore__input') as HTMLInputElement
const key = (target: Element, init: KeyboardEventInit) => act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })))
const escape = () => key(document.activeElement ?? top(), { key: 'Escape' })

async function typeQuery(text: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
  await flush()
}
/** Each row's title, without its id (round 1, item 1: the id is its own span after the title). */
const rows = () => [...top().querySelectorAll<HTMLElement>('.search-results__row')].map((r) => [...(r.querySelector('.search-results__label')?.childNodes ?? [])].filter((n) => !(n instanceof HTMLElement && (n.classList.contains('explore__id') || n.classList.contains('explore__inline-pill')))).map((n) => n.textContent).join(''))
async function openResult() {
  key(input(), { key: 'Enter' })
  await flush()
  await flush()
}

beforeEach(() => {
  resetExploreRecents()
  crepes.length = 0
  boards.made.length = 0
  editors.length = 0
  readFile.mockReset().mockImplementation(async (path) => ({ path, content: `# ${path}\n\nthe body of ${path}\n`, mtime: 1, size: 1 }))
  index.mockReset().mockResolvedValue({ root: '/v', records: RECORDS, folders: [], generatedAt: 1, ids: false, size: 3 })
  openLink.mockReset()
  // No motion in jsdom: a layer leaves at once. One test below puts the motion back.
  Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: true }), configurable: true, writable: true })
  props = {
    request: 1,
    vaults,
    vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly }),
    nameOf: (path) => path.slice(3, -3),
    textVarsFor: () => ({}),
    renderEditor: (path): ReactNode => {
      editors.push(path)
      return <StubEditor path={path} />
    },
    createFolder: () => '',
    openInTab: vi.fn(),
    onNotice: vi.fn(),
    onRenameFile: vi.fn(),
    linkActions: { showInSidebar: vi.fn(), openNewWindow: vi.fn(), reveal: vi.fn(), openVsCode: vi.fn(), listState: () => ({ focus: false, favorite: true }), toggleFocus: vi.fn(), toggleFavorite: vi.fn() },
    commentsOrder: 'oldest',
    onChangeCommentsOrder: vi.fn(),
    onClose: vi.fn(),
    exploreSize: 100,
    onExploreSize: vi.fn(),
  }
  under.comments.length = 0
  under.backlinks.length = 0
  folds.runs.length = 0
  folds.next = 'collapse'
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  el.remove()
})

describe('the explore stack', () => {
  it('⌘⇧F: one search layer in the middle, the caret in its input; the stack is modal and reads the keys', async () => {
    await mount()
    expect(el.querySelector('.explore')?.getAttribute('aria-modal')).toBe('true')
    expect(layers()).toHaveLength(1)
    expect(top().dataset.kind).toBe('search')
    expect(document.activeElement).toBe(input())
    // The app's hotkey label (YAZ-5332): the action first, its keys in brackets.
    expect(top().querySelector('.explore__foot')?.textContent).toContain('Open in a tab (Cmd+Enter)')
  })

  it('a query ranks the index rows: a typo finds conjecture, a tag finds its page with the tag as the snippet; Enter opens the page ON TOP for reading, the search stays under it', async () => {
    await mount()
    expect(index).toHaveBeenCalledExactlyOnceWith('/v')
    await typeQuery('conjeture')
    expect(rows()).toEqual(['conjecture (vocab)'])
    await typeQuery('greek')
    expect(rows()).toEqual(['Beta'])
    expect(top().querySelector('.explore__snippet')?.textContent).toBe('#greek')
    await typeQuery('alp')
    expect(rows()).toEqual(['Alpha'])
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
    expect(top().querySelector('.explore__title')?.textContent).toBe('alpha')
    expect(top().querySelector('.explore__mode')).toBeNull()
    // The page's saved text, read once, in the read-only render: no editor, no caret.
    expect(readFile).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
    expect(crepes).toHaveLength(1)
    expect(crepes[0].setReadonly).toHaveBeenCalledWith(true)
    expect(crepes[0].opts.features).toMatchObject({ [CrepeFeature.BlockEdit]: false, [CrepeFeature.Toolbar]: false })
    expect(editors).toEqual([])
    // The search under it stays mounted with its text, covered: dimmed, out of assistive tech; a click brings it to the front (round 6).
    const search = layers()[0]
    expect(search.querySelector<HTMLInputElement>('.explore__input')?.value).toBe('alp')
    expect(search.hasAttribute('inert')).toBe(false)
    expect(search.getAttribute('aria-hidden')).toBe('true')
    expect(search.classList.contains('explore__layer--covered')).toBe(true)
    expect(top().hasAttribute('inert')).toBe(false)
    // The reading body has the focus, so E and Esc are heard.
    expect(document.activeElement).toBe(top().querySelector('.explore__body'))
  })

  it('E turns the SAME layer into the editor (the mini window editor with the stack\'s link door); in a field E types', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const layer = top()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(top()).toBe(layer)
    // `renderEditor` is a render prop: once per render here, once per mount in App (`RetainedEditor` is memo).
    expect([...new Set(editors)]).toEqual(['/v/alpha.md'])
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    expect(top().querySelector('.explore__body--edit [data-editor="/v/alpha.md"]')).not.toBeNull()
    // The Edit button does the same from a click.
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    act(() => top().querySelector<HTMLButtonElement>('.explore__button')?.click())
    await flush()
    expect([...new Set(editors)]).toEqual(['/v/alpha.md', '/v/beta.md'])
    // E inside the editor's field is a letter, not the stack's key.
    render(3)
    await flush()
    expect(top().dataset.kind).toBe('search')
    const before = editors.length
    key(input(), { key: 'e' })
    expect(editors).toHaveLength(before)
    expect(top().dataset.kind).toBe('search')
  })

  it('a link in a reading page opens that page on top; a link to a file that is no page opens in a tab and closes the stack', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    act(() => crepes[0].opts.wikilinkNav?.openCurrent('/v/beta.md'))
    await flush()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'page'])
    expect(top().querySelector('.explore__title')?.textContent).toBe('beta')
    expect(crepes).toHaveLength(2)
    act(() => crepes[1].opts.markdownLinkNav?.openPath('/v/paper.pdf', 'thisTab'))
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/paper.pdf')
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('Esc removes ONE layer, the top one, in reverse order; the last Esc closes the stack; a pop-up that took Esc keeps it', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'search', 'page'])
    // A picker inside the top layer took this Esc (defaultPrevented, focus still inside): nothing closes.
    const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    taken.preventDefault()
    act(() => void (document.activeElement as Element).dispatchEvent(taken))
    expect(layers()).toHaveLength(4)
    escape()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'search'])
    expect(document.activeElement).toBe(input())
    expect(input().value).toBe('beta')
    escape()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
    expect(document.activeElement).toBe(top().querySelector('.explore__body'))
    escape()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search'])
    expect(props.onClose).not.toHaveBeenCalled()
    escape()
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('the defining requirement: a covered page keeps its scroll place exactly, the same element, through a search and a page over it', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const bodyA = top().querySelector<HTMLElement>('.explore__body') as HTMLElement
    bodyA.scrollTop = 333
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    const bodyB = top().querySelector<HTMLElement>('.explore__body') as HTMLElement
    bodyB.scrollTop = 50
    expect(bodyA.isConnected).toBe(true)
    expect(bodyA.scrollTop).toBe(333)
    // The page under was read one time: no re-read, no re-render of its text while covered.
    expect(readFile).toHaveBeenCalledTimes(2)
    escape()
    escape()
    expect(top().querySelector('.explore__body')).toBe(bodyA)
    expect(bodyA.scrollTop).toBe(333)
    expect(crepes[0].destroy).not.toHaveBeenCalled()
  })

  it('⌘↵ opens the top page in a tab and closes the stack: from a page, and from a search over a page', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    render(2)
    await flush()
    key(input(), { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
    expect(props.onClose).toHaveBeenCalledOnce()
    // The head's ↗ does the same.
    vi.mocked(props.openInTab).mockClear()
    escape()
    act(() => top().querySelector<HTMLButtonElement>('button[aria-label="Open in a tab"]')?.click())
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
  })

  it('YAZ-4984: ⌘↵ in the search opens the HIGHLIGHTED row in a tab (the footer says so), not the page under the search', async () => {
    await mount()
    // Alone in the stack: the highlighted row opens in a tab, and the stack closes.
    await typeQuery('alp')
    key(input(), { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
    expect(props.onClose).toHaveBeenCalledOnce()
    // A search over a page: the row ↓ highlights opens, not the page under the search.
    vi.mocked(props.openInTab).mockClear()
    await openResult()
    render(2)
    await flush()
    await typeQuery('e')
    const second = rows()[1]
    expect(second).not.toBe(rows()[0])
    key(input(), { key: 'ArrowDown' })
    key(input(), { key: 'Enter', ctrlKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith(RECORDS.find((r) => r.title === second)?.path)
    // No layer opens on the way (the old workaround was ↵, then ⌘↵): the search, the page, the search.
    expect(live()).toHaveLength(3)
  })

  it('YAZ-4984: ⌘↵ on a folder row opens the folder\'s page in a tab, as Enter does', async () => {
    await mount()
    await typeQuery('sub')
    expect(rows()).toContain('sub')
    while (top().querySelector('.search-results__row--active')?.classList.contains('search-results__row--dir') === false) key(input(), { key: 'ArrowDown' })
    key(input(), { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/sub')
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('12 layers at most: a 13th says so and opens nothing; the recent pages show with no query', async () => {
    await mount()
    for (let n = 2; n <= MAX_LAYERS; n++) {
      render(n)
      await flush()
    }
    expect(layers()).toHaveLength(MAX_LAYERS)
    render(MAX_LAYERS + 1)
    await flush()
    expect(layers()).toHaveLength(MAX_LAYERS)
    expect(props.onNotice).toHaveBeenCalledExactlyOnceWith(FULL_NOTICE)
    await typeQuery('alp')
    await openResult()
    expect(layers()).toHaveLength(MAX_LAYERS)
    expect(props.onNotice).toHaveBeenCalledTimes(2)
  })

  it('with no query the search lists the pages opened most recently, newest first', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    escape()
    await typeQuery('beta')
    await openResult()
    render(2)
    await flush()
    expect(rows()).toEqual(['Beta', 'Alpha'])
    expect(top().querySelector('.explore__group')?.textContent).toBe('Opened')
    await openResult()
    expect(top().querySelector('.explore__title')?.textContent).toBe('beta')
  })

  it('a folder of a vault (YAZ-4922 D3): the search finds only the pages under the folder, and its recents list only them', async () => {
    index.mockResolvedValue({ root: '/v', records: [...RECORDS, rec('/v/wiki/hooks.md', 'Hooks'), rec('/v/wiki/react.md', 'React hooks')], folders: [], generatedAt: 1, ids: false, size: 5 })
    rememberExploreRecent('/v/beta.md')
    rememberExploreRecent('/v/wiki/react.md')
    props = { ...props, vaults: [{ root: '/v', watch, dirs: ['/v/wiki'], files: [], folder: '/v/wiki' }] }
    await mount()
    // With no query: the recents under the folder only.
    expect(rows()).toEqual(['React hooks'])
    await typeQuery('hooks')
    expect(rows()).toEqual(['Hooks', 'React hooks'])
    // Alpha and Beta are pages of the vault, outside the folder: not found.
    await typeQuery('alp')
    expect(rows()).toEqual([])
    await typeQuery('beta')
    expect(rows()).toEqual([])
  })

  it('round 1: the id of a page in an ID vault shows after its title, small and muted; a page without one shows none', async () => {
    await mount()
    await typeQuery('alp')
    expect(top().querySelector('.search-results__row .explore__id')?.textContent).toBe('#1')
    await typeQuery('bet')
    expect(top().querySelector('.search-results__row .explore__id')).toBeNull()
  })

  it('round 1: a reading page draws board embeds as windows and pills with icons, and under it the comment stream and Linked mentions; a mention opens on top; the head has the fold-all button', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const opts = crepes[0].opts
    expect(opts.boardEmbeds).toEqual({ root: '/v' })
    // The vault's view-only catalog: a board embed resolves its drawing through it (else "Missing drawing").
    expect(opts.viewOnlyLinks).toBe(viewOnly)
    expect(typeof (opts.linkLook as { icon: unknown }).icon).toBe('function')
    expect(opts.image).toEqual({ root: '/v', pagePath: '/v/alpha.md', onOpenImage: expect.any(Function) })
    // YAZ-6780 W7: double-clicking an image inside Explore opens the shared ImageModal lightbox.
    act(() => (opts.image as { onOpenImage: (g: { images: Array<{ src: string; alt: string }>; index: number }) => void }).onOpenImage({ images: [{ src: 'app://vault/?root=%2Fv&ref=a.png', alt: 'Pic' }], index: 0 }))
    expect(document.querySelector('.image-modal')).not.toBeNull()
    expect(document.activeElement?.classList.contains('image-modal-overlay')).toBe(true)
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(document.querySelector('.image-modal')).toBeNull()
    expect(under.comments.at(-1)).toMatchObject({ path: '/v/alpha.md', order: 'oldest' })
    expect(under.comments.at(-1)?.content).toContain('# /v/alpha.md')
    expect(under.backlinks).toContain('/v/alpha.md')
    expect(top().querySelector('.explore__body--read .comments')).not.toBeNull()
    // The fold-all button, the page tab's own, on the title row (YAZ-5974): its command runs on this layer's view; the cog after it.
    expect(top().querySelector('.explore__head .fold-all__trigger')).toBeNull()
    const fold = top().querySelector<HTMLButtonElement>('.explore__body--read .page-header > .page-header__controls .fold-all__trigger')
    expect(fold).not.toBeNull()
    expect(fold?.closest('.page-header__chips')?.querySelector('.page-settings__trigger')).not.toBeNull()
    act(() => fold?.click())
    await flush()
    expect(folds.runs).toEqual([true])
    // A mention click: that page on top, the first layer still there.
    act(() => top().querySelector<HTMLButtonElement>('.mention')?.click())
    await flush()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'page'])
    expect(top().querySelector('.explore__title')?.textContent).toBe('beta')
  })

  it('round 1, item 5: Esc in edit goes back to reading (the same layer, the page read again); Done does the same; ⌘E is no key of the stack; a second Esc closes the layer', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const layer = top()
    expect(readFile).toHaveBeenCalledTimes(1)
    // ⌘E does nothing here (Yaseen's ⌘E is his emoji app's; in the editor it is Inline code): E alone edits.
    key(document.activeElement as Element, { key: 'e', metaKey: true })
    await flush()
    expect(top().querySelector('.explore__mode')).toBeNull()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    expect(top().querySelector('.explore__head .fold-all__trigger')).toBeNull()
    escape()
    await flush()
    await flush()
    expect(top()).toBe(layer)
    expect(layers()).toHaveLength(2)
    expect(top().querySelector('.explore__mode')).toBeNull()
    expect(readFile).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(top().querySelector('.explore__body'))
    // Done, from a click.
    act(() => top().querySelector<HTMLButtonElement>('.explore__button')?.click())
    await flush()
    const done = [...top().querySelectorAll<HTMLButtonElement>('.explore__button')].find((b) => b.textContent?.startsWith('Done'))
    expect(done).toBeDefined()
    act(() => done?.click())
    await flush()
    expect(top().querySelector('.explore__mode')).toBeNull()
    escape()
    expect(layers()).toHaveLength(1)
  })

  it('round 1, items 6 and 7: a right-click on a result and on a page head opens the page menu, Yaseen\'s rows in his order; an open, Show in sidebar and Rename file close the stack, Copy path keeps it; the mini window asks the folder page on screen', async () => {
    await mount()
    await typeQuery('alp')
    const row = top().querySelector<HTMLElement>('.search-results__row') as HTMLElement
    act(() => void row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    expect(items().map((b) => b.textContent)).toEqual(['Open in new tab', 'Open in new window', 'Open in mini window', 'Show in sidebar', 'Copy path', 'Rename file', 'Add to focus', 'Remove from favorites', 'Reveal in Finder', 'Open in VS Code'])
    expect(items().map((b) => b.textContent).indexOf('Add to focus')).toBe(items().map((b) => b.textContent).indexOf('Remove from favorites') - 1)
    expect(items().find((b) => b.textContent === 'Show in sidebar')?.querySelector('svg')).not.toBeNull()
    // Not there: Set display name, Change icon, Delete, Cut, Paste.
    act(() => items().find((b) => b.textContent === 'Copy path')?.click())
    expect(props.onClose).not.toHaveBeenCalled()
    expect(el.querySelector('.ctx-menu')).toBeNull()
    act(() => void row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    act(() => items().find((b) => b.textContent === 'Open in new window')?.click())
    expect(props.linkActions?.openNewWindow).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
    expect(props.onClose).toHaveBeenCalledTimes(1)
    // The head of a page layer: the same menu; Rename file takes the tab menu's path and closes the stack.
    await openResult()
    act(() => void top().querySelector('.explore__head')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    expect(items()).toHaveLength(10)
    act(() => items().find((b) => b.textContent === 'Rename file')?.click())
    expect(props.onRenameFile).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
    expect(props.onClose).toHaveBeenCalledTimes(2)
    // Open in mini window: no folder page on screen says so; one that takes it opens its card.
    act(() => void top().querySelector('.explore__head')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    act(() => items().find((b) => b.textContent === 'Open in mini window')?.click())
    expect(props.onNotice).toHaveBeenLastCalledWith(NO_FOLDER_PAGE_NOTICE)
    const took: string[] = []
    const off = onPageWindowRequest((path) => {
      took.push(path)
      return true
    })
    act(() => void top().querySelector('.explore__head')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    act(() => items().find((b) => b.textContent === 'Open in mini window')?.click())
    off()
    expect(took).toEqual(['/v/alpha.md'])
    expect(props.onClose).toHaveBeenCalledTimes(4)
    // Esc inside the open menu closes the menu alone.
    act(() => void top().querySelector('.explore__head')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    const before = layers().length
    key(el.querySelector('.ctx-menu [role="menuitem"]') as Element, { key: 'Escape' })
    expect(layers()).toHaveLength(before)
  })

  it('YAZ-5933: Esc with a search row\'s menu open (the caret still in the search box) closes the menu alone; the next Esc closes the layer', async () => {
    await mount()
    await typeQuery('alp')
    const before = layers().length
    const row = top().querySelector<HTMLElement>('.search-results__row') as HTMLElement
    act(() => void row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    expect(el.querySelector('.ctx-menu')).not.toBeNull()
    // The row takes no focus (its mousedown is prevented), so the Esc starts in the search box, as in the app.
    expect(document.activeElement?.closest('.ctx-menu')).toBeFalsy()
    escape()
    expect(el.querySelector('.ctx-menu')).toBeNull()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(layers()).toHaveLength(before)
    escape()
    expect(before > 1 ? layers().length === before - 1 : vi.mocked(props.onClose).mock.calls.length === 1).toBe(true)
  })

  // YAZ-5980: the editor's menus (a card's ⋯, a link's right-click, an image's, a board's: all `openMenuAt`) closed on a
  // window listener that ran after the stack's, and did not take the key, so one Esc closed the menu AND the layer.
  it('YAZ-5980: Esc with an editor menu (openMenuAt) open in a page layer closes the menu alone; the editor`s Esc does not run; the next Esc closes the layer', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const before = layers().length
    const body = top().querySelector<HTMLElement>('.explore__body') as HTMLElement
    // The editor's own Esc (createCrepe: the keyboard to the sidebar): it must not run while a menu is open.
    const field = document.createElement('div')
    field.tabIndex = -1
    body.appendChild(field)
    act(() => field.focus())
    const editorEsc = vi.fn()
    field.addEventListener('keydown', (e) => e.key === 'Escape' && editorEsc())
    act(() => void openMenuAt(body, 40, 50, [{ label: 'Open card', run: () => {} }]))
    expect(document.querySelector('.ctx-menu')).not.toBeNull()
    escape()
    expect(document.querySelector('.ctx-menu')).toBeNull()
    expect(editorEsc).not.toHaveBeenCalled()
    expect(layers()).toHaveLength(before)
    expect(props.onClose).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field)
    escape()
    expect(editorEsc).toHaveBeenCalledOnce()
    expect(before > 1 ? layers().length === before - 1 : vi.mocked(props.onClose).mock.calls.length === 1).toBe(true)
  })

  it('leaving edit flushes the editor\'s pending save FIRST and reads after it: Esc at once shows the typed text; a close in edit flushes too', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    // The editor's autosave handle, as `useAutosave` registers it: the typed text reaches the disk only when flushed, a tick later.
    const disk = { content: '# /v/alpha.md\n\nthe body of /v/alpha.md\n' }
    readFile.mockImplementation(async (path) => ({ path, content: path === '/v/alpha.md' ? disk.content : `# ${path}\n`, mtime: 1, size: 1 }))
    const order: string[] = []
    const off = registerRenameContinuity('/v/alpha.md', {
      flush: async () => {
        await new Promise((r) => setTimeout(r, 0))
        disk.content = '# /v/alpha.md\n\ntyped at once\n'
        order.push('flushed')
      },
      capture: () => null,
      retire: () => undefined,
    })
    readFile.mockClear()
    escape()
    // Still editing while the save is on its way: no read yet.
    expect(readFile).not.toHaveBeenCalled()
    for (let i = 0; i < 4; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)))
    readFile.mock.calls.forEach(() => order.push('read'))
    expect(order).toEqual(['flushed', 'read'])
    expect(top().querySelector('.explore__mode')).toBeNull()
    expect(crepes.at(-1)?.opts.defaultValue).toContain('typed at once')
    expect(disk.content).toContain('typed at once')
    // A close while editing goes through the same flush door.
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    const flushes = order.length
    escape()
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)))
    expect(order.filter((o) => o === 'flushed')).toHaveLength(2)
    expect(order.length).toBeGreaterThan(flushes)
    off()
  })

  it('YAZ-4925 + round 6: a trail of chips from two layers on, the front one bold; a click brings that layer to the front, every layer stays, each keeps its scroll', async () => {
    await mount()
    expect(el.querySelector('.explore__trail')).toBeNull()
    await typeQuery('alp')
    await openResult()
    const bodyA = top().querySelector<HTMLElement>('.explore__body') as HTMLElement
    bodyA.scrollTop = 210
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    const chips = () => [...el.querySelectorAll<HTMLButtonElement>('.explore__chip')]
    const bold = () => chips().map((c) => [c.textContent, c.classList.contains('explore__chip--top'), c.getAttribute('aria-current')])
    expect(bold()).toEqual([['Search', false, null], ['alpha', false, null], ['Search', false, null], ['beta', true, 'true']])
    act(() => chips()[1].click())
    await flush()
    // Nothing closes: alpha comes to the front, in its own place, at its scroll, with the keyboard.
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'search', 'page'])
    const front = live().filter((l) => !l.classList.contains('explore__layer--covered'))
    expect(front).toEqual([layers()[1]])
    expect(bodyA.scrollTop).toBe(210)
    expect(document.activeElement).toBe(bodyA)
    expect(bold()).toEqual([['Search', false, null], ['alpha', true, 'true'], ['Search', false, null], ['beta', false, null]])
    // The front chip does nothing.
    act(() => chips()[1].click())
    expect(layers()).toHaveLength(4)
    expect(bodyA.scrollTop).toBe(210)
  })

  it('YAZ-4926: ⇧Esc closes every layer from any depth, a page in edit flushed first; plain Esc still goes back one', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(layers()).toHaveLength(4)
    const flushed: string[] = []
    const off = registerRenameContinuity('/v/beta.md', { flush: async () => void flushed.push('beta'), capture: () => null, retire: () => undefined })
    key(document.activeElement as Element, { key: 'Escape', shiftKey: true })
    off()
    expect(props.onClose).toHaveBeenCalledOnce()
    expect(flushed).toEqual(['beta'])
    // The stack itself is App's to unmount: its layers are still here until then, none popped by the ⇧Esc.
    expect(layers()).toHaveLength(4)
  })

  it('check 22: Esc during an IME composition (Japanese input) cancels the composition only, never a layer', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    expect(layers()).toHaveLength(2)
    // A composing Esc: `isComposing` true (keyCode 229 on some keyboards): the IME takes it.
    const composing = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true })
    act(() => void (document.activeElement as Element).dispatchEvent(composing))
    expect(layers()).toHaveLength(2)
    expect(composing.defaultPrevented).toBe(false)
    const code229 = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, keyCode: 229 } as KeyboardEventInit)
    act(() => void (document.activeElement as Element).dispatchEvent(code229))
    expect(layers()).toHaveLength(2)
    escape()
    expect(layers()).toHaveLength(1)
  })

  it('check 21: a page open in a layer renamed elsewhere follows (its title, chip and read at the new path); deleted, the layer says it is gone', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    render(2)
    await flush()
    expect(top().dataset.kind).toBe('search')
    readFile.mockClear()
    // App's `file:renamed` door (the one the recents follow too).
    act(() => moveExploreRecent('/v/alpha.md', '/v/renamed.md'))
    await flush()
    await flush()
    const page = layers()[1]
    expect(page.querySelector('.explore__title')?.textContent).toBe('renamed')
    expect([...el.querySelectorAll('.explore__chip')].map((c) => c.textContent)).toEqual(['Search', 'renamed', 'Search'])
    expect(readFile).toHaveBeenCalledWith('/v/renamed.md')
    // Deleted: the read fails, and the layer says so.
    readFile.mockImplementation(async () => {
      throw new Error('ENOENT')
    })
    act(() => moveExploreRecent('/v/renamed.md', null))
    await flush()
    await flush()
    expect(page.querySelector('.editor-msg')?.textContent).toContain('no longer there')
  })

  it('check 11: ⌘F inside a reading layer finds in THAT page, and the tab\'s find bar behind the stack stays shut', async () => {
    // The tab behind: a page editor's find bar on its own mount, as `Editor.tsx` mounts it.
    const tabRoot = document.createElement('div')
    tabRoot.innerHTML = '<div class="editor-mount"><div class="ProseMirror"></div></div>'
    document.body.appendChild(tabRoot)
    const tabChannel = createFindChannel()
    const tabHost = { current: tabRoot.querySelector<HTMLElement>('.editor-mount') }
    const tab = createRoot(tabRoot)
    act(() => tab.render(<FindBar channel={tabChannel} scope="page" hostRef={tabHost} />))
    await mount()
    await typeQuery('alp')
    await openResult()
    expect(document.activeElement).toBe(top().querySelector('.explore__body'))
    act(() => void (document.activeElement as Element).dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', metaKey: true, bubbles: true, cancelable: true })))
    await flush()
    expect(tabChannel.getState().open).toBe(false)
    expect(top().querySelector('.find-bar')).not.toBeNull()
    expect(crepes[0].opts.find).toBeDefined()
    // Esc in the bar closes the bar alone (it takes the key with the focus still in the layer).
    const bar = top().querySelector<HTMLInputElement>('.find-bar__input') as HTMLInputElement
    expect(document.activeElement).toBe(bar)
    act(() => tab.unmount())
    tabRoot.remove()
  })

  it('YAZ-4936: an ask with a page opens it as a reading layer with no search under it; Esc closes the stack', async () => {
    props.requestLayer = { kind: 'page', path: '/v/beta.md' }
    await mount()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['page'])
    expect(top().querySelector('.explore__title')?.textContent).toBe('beta')
    expect(top().querySelector('.explore__mode')).toBeNull()
    escape()
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('YAZ-4940, YAZ-6502: Show IDs in search respects match, off, number, and full, and strips the "ID — " prefix from the title', async () => {
    const rule = { value: 'match' as 'off' | 'number' | 'full' | 'match' }
    props.vaults = [{ ...vaults[0], idsInSearch: () => rule.value }]
    await mount()
    await typeQuery('alp')
    expect(top().querySelector('.search-results__row .explore__id')).toBeNull()
    await typeQuery('emb-1')
    expect(top().querySelector('.search-results__row .explore__id')?.textContent).toBe('#1')
    expect(rows()).toEqual(['Alpha'])
    rule.value = 'number'
    await typeQuery('alp')
    expect(top().querySelector('.search-results__row .explore__id')?.textContent).toBe('#1')
    expect(rows()).toEqual(['Alpha'])
    rule.value = 'full'
    await typeQuery('alph')
    expect(top().querySelector('.search-results__row .explore__id')?.textContent).toBe('EMB-1')
    expect(rows()).toEqual(['Alpha'])
    rule.value = 'off'
    await typeQuery('alpha')
    expect(top().querySelector('.search-results__row .explore__id')).toBeNull()
  })

  it('YAZ-4940: "Show IDs in the title" On draws the page ID after the layer head title; Off draws none', async () => {
    const withIds = createWikilinkResolveSource()
    withIds.update(() => null, RECORDS, [], true)
    props.vaultOf = () => ({ root: '/v', wikilinks: withIds, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly })
    props.requestLayer = { kind: 'page', path: '/v/alpha.md' }
    props.vaults = [{ ...vaults[0], idsInTitle: () => true }]
    await mount()
    expect(top().querySelector('.explore__head .explore__title + .explore__id')?.textContent).toBe('EMB-1')
    props.vaults = [{ ...vaults[0], idsInTitle: () => false }]
    render(1)
    await flush()
    expect(top().querySelector('.explore__head .explore__id')).toBeNull()
  })

  it('with motion on, a leaving layer plays its exit (150 ms for a page) and is gone after it; the keys go on to the layer under it at once', async () => {
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false }), configurable: true, writable: true })
    vi.useFakeTimers()
    try {
      await mount()
      await typeQuery('alp')
      await openResult()
      expect(top().classList.contains('explore__layer--in')).toBe(true)
      expect(top().style.getPropertyValue('--explore-ms')).toBe('150ms')
      escape()
      expect(layers()).toHaveLength(2)
      expect(layers()[1].classList.contains('explore__layer--out')).toBe(true)
      expect(top().dataset.kind).toBe('search')
      act(() => void vi.advanceTimersByTime(160))
      expect(layers()).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('round 3: ‹ › through the search, and layers that move like a cell note', () => {
  const TITLE_PATH: Record<string, string> = { Alpha: '/v/alpha.md', Beta: '/v/beta.md', 'conjecture (vocab)': '/v/conjecture.md' }
  const stepButtons = () => [...top().querySelectorAll<HTMLButtonElement>('.explore__step')]
  const count = () => top().querySelector('.explore__count')?.textContent
  const title = () => top().querySelector('.explore__title')?.textContent
  const body = () => top().querySelector<HTMLElement>('.explore__body') as HTMLElement
  const activeRow = () => layers()[0].querySelector('.search-results__row--active')?.getAttribute('aria-label')
  const mouse = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })))
  /** A press on `handle`, `moves` pointer moves, then the drop. */
  const drag = (handle: Element, moves: ReadonlyArray<[number, number]>, drop = true) => {
    mouse(handle, 'mousedown', 100, 100)
    for (const [dx, dy] of moves) mouse(window, 'mousemove', 100 + dx, 100 + dy)
    if (drop) mouse(window, 'mouseup', 100 + (moves[moves.length - 1]?.[0] ?? 0), 100 + (moves[moves.length - 1]?.[1] ?? 0))
  }
  const px = (v: string) => parseInt(v, 10)
  beforeEach(() => {
    localStorage.removeItem('explore:box:search')
    localStorage.removeItem('explore:box:page')
  })

  it('a page opened from a search shows "n/m" and steps through the results in the search\'s order, in the SAME layer; Esc returns to the search with the row you stopped on selected', async () => {
    await mount()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    expect(paths).toHaveLength(3)
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
    const layer = top()
    expect(count()).toBe('1/3')
    expect(stepButtons().map((b) => b.disabled)).toEqual([true, false])
    // → on the reading body: the next result, the same layer, read at once; the search's row follows.
    key(body(), { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    await flush()
    expect(top()).toBe(layer)
    expect(layers()).toHaveLength(2)
    expect(readFile).toHaveBeenLastCalledWith(paths[1])
    expect(title()).toBe(props.nameOf(paths[1]))
    expect(count()).toBe('2/3')
    expect(activeRow()).toContain(rows.call(null) === undefined ? '' : '')
    expect(layers()[0].querySelector('.search-results__row--active')?.getAttribute('title')).toBe(paths[1])
    // › by the button: the last one; then nothing further.
    act(() => stepButtons()[1].click())
    await flush()
    await flush()
    expect(readFile).toHaveBeenLastCalledWith(paths[2])
    expect(count()).toBe('3/3')
    expect(stepButtons().map((b) => b.disabled)).toEqual([false, true])
    key(body(), { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    expect(count()).toBe('3/3')
    // ← goes back; the trail's chip says the page now.
    key(body(), { key: 'ArrowLeft', code: 'ArrowLeft' })
    await flush()
    await flush()
    expect(count()).toBe('2/3')
    expect([...el.querySelectorAll('.explore__chip')].map((c) => c.textContent)).toEqual(['Search', props.nameOf(paths[1])])
    // Esc: back to the search, the row you stopped on selected, the caret in the input.
    await escape()
    expect(top().dataset.kind).toBe('search')
    expect(top().querySelector('.search-results__row--active')?.getAttribute('title')).toBe(paths[1])
    expect(document.activeElement).toBe(input())
  })

  it('← → step only while reading (the caret\'s keys in the editor or a field); ⌘⌥↓ / ⌘⌥↑ step in edit too, the pending save flushed first, the editor mounted on the next page', async () => {
    await mount()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    await openResult()
    // In a field, → is the field's.
    const field = document.createElement('input')
    body().appendChild(field)
    key(field, { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    expect(count()).toBe('1/3')
    field.remove()
    key(body(), { key: 'e' })
    await flush()
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    expect(editors[editors.length - 1]).toBe(paths[0])
    const editor = () => top().querySelector('[data-editor]') as HTMLElement
    key(editor(), { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    expect(count()).toBe('1/3')
    const flushed: string[] = []
    const off = registerRenameContinuity(paths[0], { flush: async () => void flushed.push('flushed'), capture: () => null, retire: () => undefined })
    key(editor(), { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, altKey: true })
    await flush()
    await flush()
    expect(flushed).toEqual(['flushed'])
    expect(count()).toBe('2/3')
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    expect(editors[editors.length - 1]).toBe(paths[1])
    expect(top().querySelector(`[data-editor="${paths[1]}"]`)).not.toBeNull()
    key(editor(), { key: 'ArrowUp', code: 'ArrowUp', metaKey: true, altKey: true })
    await flush()
    await flush()
    expect(count()).toBe('1/3')
    off()
  })

  it('a page opened from a link has no ‹ ›; a new search on top: the next page\'s ‹ › follow that search', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    expect(top().querySelector('.explore__steps')).not.toBeNull()
    act(() => crepes[0].opts.wikilinkNav?.openCurrent('/v/beta.md'))
    await flush()
    await flush()
    expect(title()).toBe('beta')
    expect(top().querySelector('.explore__steps')).toBeNull()
    key(body(), { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    expect(layers()).toHaveLength(3)
    expect(title()).toBe('beta')
    render(2)
    await flush()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    await openResult()
    expect(count()).toBe('1/3')
    key(body(), { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    await flush()
    expect(title()).toBe(props.nameOf(paths[1]))
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'page', 'search', 'page'])
  })

  it('drag the head: the layer follows by its style only (no render, the keyboard stays); the grips resize; a double click on the head puts it back', async () => {
    const nameOf = vi.fn((path: string) => path.slice(3, -3))
    props = { ...props, nameOf }
    await mount()
    await typeQuery('alp')
    await openResult()
    const page = top()
    const home = layerPlace('page', 1, window.innerWidth)
    const margin = Math.round(window.innerHeight * 0.1)
    expect([page.style.left, page.style.top, page.style.width]).toEqual([`${home.left}px`, `${margin + home.top}px`, `${home.width}px`])
    const renders = nameOf.mock.calls.length
    const head = page.querySelector('.explore__head') as HTMLElement
    drag(head, [[10, 5], [25, 20], [40, 30]], false)
    expect([page.style.left, page.style.top]).toEqual([`${home.left + 40}px`, `${margin + home.top + 30}px`])
    expect(el.querySelector('.explore')?.classList.contains('explore--tracking')).toBe(true)
    mouse(window, 'mouseup', 140, 130)
    expect(el.querySelector('.explore')?.classList.contains('explore--tracking')).toBe(false)
    expect(nameOf.mock.calls.length).toBe(renders)
    expect(document.activeElement).toBe(body())
    expect(page.style.height).toBe('')
    // The south-east grip: wider and taller, the height read once at the press.
    Object.defineProperty(page, 'offsetHeight', { value: 400, configurable: true })
    drag(page.querySelector('[data-grip="se"]') as Element, [[50, 60]])
    expect([page.style.left, page.style.width, page.style.height]).toEqual([`${home.left + 40}px`, '770px', '460px'])
    expect(page.hasAttribute('data-sized')).toBe(true)
    // The west grip moves the left edge and keeps the right one.
    drag(page.querySelector('[data-grip="w"]') as Element, [[-20, 0]])
    expect([page.style.left, page.style.width]).toEqual([`${home.left + 20}px`, '790px'])
    expect(nameOf.mock.calls.length).toBe(renders)
    // Double-click the head: back to its stack place and size.
    act(() => void head.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect([page.style.left, page.style.top, page.style.width, page.style.height]).toEqual([`${home.left}px`, `${margin + home.top}px`, `${home.width}px`, ''])
    expect(page.hasAttribute('data-sized')).toBe(false)
    // A press on a head button is the button's, not a drag.
    drag(page.querySelector('.explore__button') as Element, [[30, 30]])
    expect(page.style.left).toBe(`${home.left}px`)
    // The page is the second layer: nothing kept for it.
    expect(localStorage.getItem('explore:box:page')).toBeNull()
  })

  it('the first layer\'s place and size are kept for this window: the next stack opens it there, with the layer over it next to it; a double click forgets it', async () => {
    await mount()
    const search = top()
    const start = { left: px(search.style.left), top: px(search.style.top) }
    expect(start).toEqual({ left: layerPlace('search', 0, window.innerWidth).left, top: Math.round(window.innerHeight * 0.1) })
    drag(search.querySelector('.explore__grab') as Element, [[30, 20]])
    expect(JSON.parse(localStorage.getItem('explore:box:search') ?? 'null')).toEqual({ x: start.left + 30, y: start.top + 20, width: 500, height: null })
    expect(document.activeElement).toBe(input())
    act(() => root?.unmount())
    el.remove()
    await mount()
    expect([top().style.left, top().style.top]).toEqual([`${start.left + 30}px`, `${start.top + 20}px`])
    await typeQuery('alp')
    await openResult()
    const home = layerPlace('page', 1, window.innerWidth)
    expect([top().style.left, top().style.top]).toEqual([`${home.left + 30}px`, `${Math.round(window.innerHeight * 0.1) + home.top + 20}px`])
    await escape()
    act(() => void (top().querySelector('.explore__grab') as Element).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect([top().style.left, top().style.top]).toEqual([`${start.left}px`, `${start.top}px`])
    expect(localStorage.getItem('explore:box:search')).toBeNull()
  })

  /** Six pages opened before, newest first: `/v/n1.md` … `/v/n6.md`, the empty search's list. */
  const SIX = ['/v/n1.md', '/v/n2.md', '/v/n3.md', '/v/n4.md', '/v/n5.md', '/v/n6.md']
  const rememberSix = () => [...SIX].reverse().forEach((p) => rememberExploreRecent(p))

  it('YAZ-2571 bug: from the Recent list (no query) the ‹ n/m › count follows each step: 2/6 → 3/6 → 4/6, ‹ back to 3/6; the list does not move under the page', async () => {
    rememberSix()
    await mount()
    expect(rows()).toEqual(['n1', 'n2', 'n3', 'n4', 'n5', 'n6'])
    key(input(), { key: 'ArrowDown' })
    await openResult()
    expect(title()).toBe('n2')
    expect(count()).toBe('2/6')
    key(body(), { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    await flush()
    expect(title()).toBe('n3')
    expect(count()).toBe('3/6')
    act(() => stepButtons()[1].click())
    await flush()
    await flush()
    expect(title()).toBe('n4')
    expect(count()).toBe('4/6')
    key(body(), { key: 'ArrowLeft', code: 'ArrowLeft' })
    await flush()
    await flush()
    expect(title()).toBe('n3')
    expect(count()).toBe('3/6')
    // The list under it kept its order; Esc returns to the row you stopped on.
    await escape()
    expect(rows()).toEqual(['n1', 'n2', 'n3', 'n4', 'n5', 'n6'])
    expect(top().querySelector('.search-results__row--active')?.getAttribute('title')).toBe('/v/n3.md')
    // A new search lists the pages opened most recently, the stepped ones first.
    render(2)
    await flush()
    expect(rows().slice(0, 3)).toEqual(['n3', 'n4', 'n2'])
  })

  const TITLE_PATH_QUERY: Record<string, string> = { '/v/alpha.md': 'alp', '/v/beta.md': 'beta', '/v/conjecture.md': 'conj' }
  it('YAZ-2571 bug: the count follows a change of the rows under the page (the search raised and typed in): it is never one render late', async () => {
    await mount()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    key(input(), { key: 'ArrowDown' })
    key(input(), { key: 'ArrowDown' })
    await openResult()
    const page = top()
    expect(count()).toBe('3/3')
    // The search to the front, a query that keeps only the page: its count reads 1/1 at once.
    const search = layers()[0]
    act(() => void search.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })))
    await flush()
    const field = search.querySelector('.explore__input') as HTMLInputElement
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, TITLE_PATH_QUERY[paths[2]])
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await flush()
    const shown = [...search.querySelectorAll('.search-results__row')].map((r) => r.getAttribute('title'))
    expect(shown.length).toBeLessThan(3)
    expect(page.querySelector('.explore__count')?.textContent).toBe(`${shown.indexOf(paths[2]) + 1}/${shown.length}`)
  })
})

describe('round 4: zoom in a page layer', () => {
  const pill = (layer: HTMLElement = top()) => layer.querySelector<HTMLElement>('.page-header__controls .document-zoom')
  const value = () => pill()?.querySelector('.document-zoom__value')?.textContent
  const bodyZoom = () => top().querySelector<HTMLElement>('.explore__body')?.style.getPropertyValue('--document-zoom')
  const setInput = (field: HTMLInputElement, text: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  beforeEach(() => localStorage.removeItem('explore:zoom'))

  it('the page zoom\'s pill sits in a page head (not a search head): − steps the ladder, a typed value applies, and the body carries --document-zoom', async () => {
    await mount()
    expect(pill()).toBeNull()
    await typeQuery('alp')
    await openResult()
    expect(pill()).not.toBeNull()
    // YAZ-5977 Q6: nothing saved is 125% (Yaseen: "125%, keep the old look").
    expect(value()).toBe('125%')
    expect(bodyZoom()).toBe('1.25')
    const buttons = () => [...(pill()?.querySelectorAll<HTMLButtonElement>('.document-zoom__step') ?? [])]
    act(() => buttons()[0].click())
    expect(value()).toBe('100%')
    expect(bodyZoom()).toBe('1')
    act(() => buttons()[1].click())
    act(() => buttons()[1].click())
    expect(value()).toBe('150%')
    // The menu: a typed value.
    act(() => pill()?.querySelector<HTMLButtonElement>('.document-zoom__trigger')?.click())
    const field = pill()?.querySelector('input') as HTMLInputElement
    act(() => setInput(field, '75%'))
    key(field, { key: 'Enter' })
    expect(value()).toBe('75%')
    expect(bodyZoom()).toBe('0.75')
    expect(localStorage.getItem('explore:zoom')).toBe('75')
    // Editing: the edit body carries the same value.
    key(top().querySelector('.explore__body') as HTMLElement, { key: 'e' })
    await flush()
    expect(top().querySelector<HTMLElement>('.explore__body--edit')?.style.getPropertyValue('--document-zoom')).toBe('0.75')
    expect(value()).toBe('75%')
  })

  it("YAZ-5640: reading draws the page's own width on its frame, as the editor does on its scroller; a page with no `page-width` sets none", async () => {
    readFile.mockImplementation(async (path) => ({ path, content: path === '/v/alpha.md' ? '---\npage-width: medium\n---\n# Alpha\n\ntext\n' : `# ${path}\n`, mtime: 1, size: 1 }))
    await mount()
    await typeQuery('alp')
    await openResult()
    const read = top().querySelector<HTMLElement>('.explore__body--read')!
    expect(read.classList.contains('editor-host')).toBe(true)
    expect(read.style.getPropertyValue('--content-text-width')).toBe('900px')
    expect(read.style.getPropertyValue('--document-zoom')).toBe('1.25')
    readFile.mockImplementation(async (path) => ({ path, content: `# ${path}\n\nno key\n`, mtime: 1, size: 1 }))
    key(read, { key: 'Escape' })
    await flush()
    await typeQuery('alp')
    await openResult()
    expect(top().querySelector<HTMLElement>('.explore__body--read')!.style.getPropertyValue('--content-text-width')).toBe('')
  })

  it('one zoom for every page layer, kept across stacks; ⌘+ / ⌘− / ⌘0 zoom the top page layer only and never reach the tab behind', async () => {
    const tab = vi.fn()
    document.body.addEventListener('yaseendocs:zoom', tab)
    const unclaimed = vi.fn()
    await mount()
    // A search on top: the keys do nothing, to the stack or to the tab behind.
    act(() => requestZoom(1, unclaimed))
    expect(unclaimed).not.toHaveBeenCalled()
    expect(localStorage.getItem('explore:zoom')).toBeNull()
    await typeQuery('alp')
    await openResult()
    expect(value()).toBe('125%')
    act(() => requestZoom(1, unclaimed))
    expect(value()).toBe('150%')
    act(() => requestZoom(1, unclaimed))
    expect(value()).toBe('200%')
    act(() => requestZoom(-1, unclaimed))
    expect(value()).toBe('150%')
    // A page over it, from a link, opens at the same zoom; a step there is the one value.
    act(() => crepes[0].opts.wikilinkNav?.openCurrent('/v/beta.md'))
    await flush()
    await flush()
    expect(value()).toBe('150%')
    // ⌘0: back to the default, 125% (YAZ-5977), which is no entry.
    act(() => requestZoom(0, unclaimed))
    expect(value()).toBe('125%')
    expect(localStorage.getItem('explore:zoom')).toBeNull()
    await escape()
    expect(value()).toBe('125%')
    act(() => requestZoom(-1, unclaimed))
    act(() => requestZoom(-1, unclaimed))
    expect(value()).toBe('90%')
    expect(unclaimed).not.toHaveBeenCalled()
    expect(tab).not.toHaveBeenCalled()
    expect(localStorage.getItem('explore:zoom')).toBe('90')
    // The next stack of this window opens its pages at 90%; with the stack gone the keys are the page's again.
    act(() => root?.unmount())
    el.remove()
    act(() => requestZoom(1, unclaimed))
    expect(unclaimed).toHaveBeenCalledOnce()
    expect(localStorage.getItem('explore:zoom')).toBe('90')
    await mount()
    await typeQuery('alp')
    await openResult()
    expect(value()).toBe('90%')
    expect(bodyZoom()).toBe('0.9')
    document.body.removeEventListener('yaseendocs:zoom', tab)
  })
})

describe('YAZ-5920: a link\'s hover preview in a READING page layer', () => {
  it('the reading Crepe hears a hover on a [[link]]: after the dwell the hover panel shows that page, with "Click to open"; leaving the link closes it', async () => {
    const scopeOf = vi.fn(() => ({ root: '/v', wikilinks, textVars: {}, watch }))
    props = { ...props, linkPreview: { on: () => true, scopeOf, diagramDarkColors: 'adapt' } }
    await mount()
    await typeQuery('alp')
    await openResult()
    expect(top().querySelector('.explore__body--read')).not.toBeNull()
    const reader = crepes[crepes.length - 1]
    const hover = reader.opts.wikilinkHover as { onHover: (path: string, rect: { left: number; top: number; right: number; bottom: number }, editable: boolean) => void; onLeave: () => void } | undefined
    expect(hover).toBeDefined()
    act(() => hover!.onHover('/v/beta.md', { left: 100, top: 100, right: 160, bottom: 118 }, false))
    expect(document.querySelector('.test-hover-preview')).toBeNull()
    await act(async () => await new Promise((r) => setTimeout(r, 450)))
    const panel = document.querySelector<HTMLElement>('.test-hover-preview')
    expect(panel?.dataset.path).toBe('/v/beta.md')
    expect(panel?.dataset.name).toBe('beta')
    expect(panel?.dataset.hint).toBe('Click to open')
    expect(scopeOf).toHaveBeenCalledWith('/v/beta.md')
    act(() => hover!.onLeave())
    await act(async () => await new Promise((r) => setTimeout(r, 450)))
    expect(document.querySelector('.test-hover-preview')).toBeNull()
  })

  it('"Preview on hover" off for links: no panel', async () => {
    props = { ...props, linkPreview: { on: () => false, scopeOf: () => ({ root: '/v', wikilinks, textVars: {}, watch }), diagramDarkColors: 'adapt' } }
    await mount()
    await typeQuery('alp')
    await openResult()
    const hover = crepes[crepes.length - 1].opts.wikilinkHover as { onHover: (path: string, rect: { left: number; top: number; right: number; bottom: number }, editable: boolean) => void }
    act(() => hover.onHover('/v/beta.md', { left: 100, top: 100, right: 160, bottom: 118 }, false))
    await act(async () => await new Promise((r) => setTimeout(r, 450)))
    expect(document.querySelector('.test-hover-preview')).toBeNull()
  })
})

describe('Explore size (YAZ-5881)', () => {
  beforeEach(() => localStorage.removeItem('explore:zoom'))

  it('D2: the root carries the factor and the stack places are the wider panels; D3: ⌘+ / ⌘− / ⌘0 on the search step it, on a page they zoom the page', async () => {
    // The App's door: the setting changes, and the stack draws again with it.
    const onExploreSize = vi.fn((percent: number) => {
      props = { ...props, exploreSize: percent }
      render(1)
    })
    props = { ...props, exploreSize: 125, onExploreSize }
    const unclaimed = vi.fn()
    await mount()
    const stack = el.querySelector<HTMLElement>('.explore')!
    expect(stack.style.getPropertyValue('--explore-size')).toBe('1.25')
    expect(top().style.width).toBe(`${layerPlace('search', 0, window.innerWidth, 1.25).width}px`)
    act(() => requestZoom(1, unclaimed))
    expect(onExploreSize).toHaveBeenLastCalledWith(150)
    expect(stack.style.getPropertyValue('--explore-size')).toBe('1.5')
    expect(top().style.width).toBe(`${layerPlace('search', 0, window.innerWidth, 1.5).width}px`)
    act(() => requestZoom(-1, unclaimed))
    act(() => requestZoom(-1, unclaimed))
    expect(onExploreSize).toHaveBeenLastCalledWith(110)
    act(() => requestZoom(0, unclaimed))
    expect(onExploreSize).toHaveBeenLastCalledWith(125)
    expect(localStorage.getItem('explore:zoom')).toBeNull()
    // A page in front: the keys zoom the page as before, and Explore size stays.
    await typeQuery('alp')
    await openResult()
    const calls = onExploreSize.mock.calls.length
    act(() => requestZoom(1, unclaimed))
    expect(top().querySelector('.page-header__controls .document-zoom .document-zoom__value')?.textContent).toBe('150%')
    expect(localStorage.getItem('explore:zoom')).toBe('150')
    act(() => requestZoom(0, unclaimed))
    expect(onExploreSize).toHaveBeenCalledTimes(calls)
    expect(unclaimed).not.toHaveBeenCalled()
  })
})

describe('round 5: find a page by a short ID number (YAZ-2571)', () => {
  const EMB = [
    rec('/v/emb-5.md', '04 Resize04 Resize04 Resize04 Resize04 Resize04 Resize04', { id: 'EMB-5' }),
    rec('/v/emb-6.md', '05 The view is remembered', { id: 'EMB-6' }),
    rec('/v/emb-16.md', '15 Read-only page', { id: 'EMB-16' }),
    rec('/v/emb-3.md', 'Three', { id: 'EMB-3' }),
    rec('/v/emb-37.md', '25 Table subheader rows', { id: 'EMB-37' }),
  ]
  const chips = () => [...top().querySelectorAll('.search-results__row')].map((r) => r.querySelector('.explore__id')?.innerHTML ?? null)
  beforeEach(() => {
    index.mockResolvedValue({ root: '/v', records: EMB, folders: [], generatedAt: 1, ids: true, size: EMB.length })
  })

  it('`#5` shows #5 alone, its chip with the 5 marked; `#3` shows #3, then #37', async () => {
    await mount()
    await typeQuery('#5')
    expect(rows()).toEqual(['04 Resize04 Resize04 Resize04 Resize04 Resize04 Resize04'])
    expect(chips()).toEqual(['#<mark class="tree__mark">5</mark>'])
    await typeQuery('#3')
    expect(chips()).toEqual(['#<mark class="tree__mark">3</mark>', '#<mark class="tree__mark">3</mark>7'])
  })

  it('a bare `5` shows #5 first, its 5 marked; a row found by its title keeps a plain chip', async () => {
    await mount()
    await typeQuery('5')
    expect(rows()[0]).toBe('04 Resize04 Resize04 Resize04 Resize04 Resize04 Resize04')
    expect(chips()).toEqual(['#<mark class="tree__mark">5</mark>', '#6', '#16', '#37'])
    for (const typed of ['emb-5', 'EMB5', 'emb 5']) {
      await typeQuery(typed)
      expect(chips()[0]).toBe('#<mark class="tree__mark">5</mark>')
    }
  })

  it('with "Only on ID match" the chip of `#5` shows too', async () => {
    props.vaults = [{ ...vaults[0], idsInSearch: () => 'match' }]
    await mount()
    await typeQuery('#5')
    expect(chips()).toEqual(['#<mark class="tree__mark">5</mark>'])
  })

  it('a long name is cut on its own: the chip stands outside the part that is cut', async () => {
    await mount()
    await typeQuery('#5')
    const label = top().querySelector('.search-results__row .search-results__label') as HTMLElement
    expect([...label.children].map((c) => c.className)).toEqual(['explore__name', 'explore__id'])
    expect(label.querySelector('.explore__name .explore__id')).toBeNull()
  })

  it('a vault without IDs is unchanged: `#5` reads as text', async () => {
    index.mockResolvedValue({ root: '/v', records: [rec('/v/release.md', 'Release #5'), rec('/v/plan.md', 'Plan 5')], folders: [], generatedAt: 1, ids: false, size: 2 })
    await mount()
    await typeQuery('#5')
    expect(rows()).toEqual(['Release #5', 'Plan 5'])
    expect(chips()).toEqual([null, null])
  })
})

describe('round 6: layers act like windows (YAZ-2571): a click on a layer behind brings it to the front', () => {
  const TITLE_PATH: Record<string, string> = { Alpha: '/v/alpha.md', Beta: '/v/beta.md', 'conjecture (vocab)': '/v/conjecture.md' }
  /** The front layer: the one live layer that is not covered. */
  const front = () => {
    const shown = live().filter((l) => !l.classList.contains('explore__layer--covered'))
    expect(shown).toHaveLength(1)
    return shown[0]
  }
  const press = (target: Element) => act(() => void target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })))
  const z = (layer: HTMLElement) => Number(layer.style.zIndex)
  const titleOf = (layer: HTMLElement) => layer.querySelector('.explore__title')?.textContent
  const countOf = (layer: HTMLElement) => layer.querySelector('.explore__count')?.textContent
  const activeRowOf = (layer: HTMLElement) => layer.querySelector('.search-results__row--active')?.getAttribute('title')
  const mouse = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })))
  /** Search › alpha › Search › beta: two searches, each with the page it opened. */
  async function fourLayers() {
    await mount()
    await typeQuery('alp')
    await openResult()
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page', 'search', 'page'])
  }
  beforeEach(() => {
    localStorage.removeItem('explore:box:search')
    localStorage.removeItem('explore:box:page')
    localStorage.removeItem('explore:zoom')
  })

  it('a press on the search behind brings it to the front with the keyboard; it keeps its query, selection and list scroll; the page keeps its box, scroll, zoom and mode; a press on the page brings it back', async () => {
    await mount()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    key(input(), { key: 'ArrowDown' })
    await openResult()
    const [search, page] = layers()
    expect(countOf(page)).toBe('2/3')
    const body = page.querySelector('.explore__body') as HTMLElement
    body.scrollTop = 120
    const list = search.querySelector('.explore__results') as HTMLElement
    list.scrollTop = 40
    const box = [page.style.left, page.style.top, page.style.width]
    const zoomed = body.style.getPropertyValue('--document-zoom')
    // No layer is inert: every layer you can see takes the pointer.
    expect(layers().some((l) => l.hasAttribute('inert'))).toBe(false)
    expect(z(page)).toBeGreaterThan(z(search))
    press(list)
    await flush()
    expect(front()).toBe(search)
    expect(z(search)).toBeGreaterThan(z(page))
    expect(page.classList.contains('explore__layer--covered')).toBe(true)
    expect(page.getAttribute('aria-hidden')).toBe('true')
    expect(search.getAttribute('aria-hidden')).not.toBe('true')
    expect(document.activeElement).toBe(search.querySelector('.explore__input'))
    expect((search.querySelector('.explore__input') as HTMLInputElement).value).toBe('a')
    expect(activeRowOf(search)).toBe(paths[1])
    expect(list.scrollTop).toBe(40)
    // The list keeps its meaning: the same elements in the same order; the page did not move.
    expect(layers()).toEqual([search, page])
    expect([page.style.left, page.style.top, page.style.width]).toEqual(box)
    expect(body.scrollTop).toBe(120)
    // The keys go to the front layer only: E types in the search, ← → are the field's.
    key(search.querySelector('.explore__input') as HTMLElement, { key: 'e' })
    expect(page.querySelector('.explore__mode')).toBeNull()
    press(body)
    await flush()
    expect(front()).toBe(page)
    expect(document.activeElement).toBe(body)
    expect(body.scrollTop).toBe(120)
    expect(body.style.getPropertyValue('--document-zoom')).toBe(zoomed)
    // In edit, raised away and back: still in edit, the same editor.
    key(body, { key: 'e' })
    await flush()
    const editor = page.querySelector('[data-editor]')
    expect(editor).not.toBeNull()
    press(list)
    await flush()
    expect(front()).toBe(search)
    press(page.querySelector('.explore__head') as HTMLElement)
    await flush()
    expect(front()).toBe(page)
    expect(page.querySelector('.explore__mode')?.textContent).toBe('Editing')
    expect(page.querySelector('[data-editor]')).toBe(editor)
  })

  it('× on a layer behind closes that layer only; the next layer in the front order comes to the front', async () => {
    await fourLayers()
    const [s, alpha, s2, beta] = layers()
    const close = alpha.querySelector('[aria-label="Close this layer"]') as HTMLButtonElement
    press(close)
    act(() => close.click())
    await flush()
    expect(layers()).toEqual([s, s2, beta])
    expect(front()).toBe(beta)
    expect(document.activeElement).toBe(beta.querySelector('.explore__body'))
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('Esc closes the front layer, then the next in the front order; ⇧Esc still closes all', async () => {
    await fourLayers()
    const [s, alpha, s2, beta] = layers()
    press(alpha.querySelector('.explore__body') as HTMLElement)
    await flush()
    expect(front()).toBe(alpha)
    escape()
    await flush()
    expect(layers()).toEqual([s, s2, beta])
    expect(front()).toBe(beta)
    expect(document.activeElement).toBe(beta.querySelector('.explore__body'))
    // The first search to the front, then Esc: it closes, and beta (used before it) is the front again.
    press(s.querySelector('.explore__results') as HTMLElement)
    await flush()
    expect(front()).toBe(s)
    escape()
    await flush()
    expect(layers()).toEqual([s2, beta])
    expect(front()).toBe(beta)
    expect(props.onClose).not.toHaveBeenCalled()
    key(document.activeElement as Element, { key: 'Escape', shiftKey: true })
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('‹ › still follow the search that opened the page, after a raise; a second page from the same search marks its row there', async () => {
    await mount()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    await openResult()
    render(2)
    await flush()
    await typeQuery('beta')
    await openResult()
    const [s, n1, , n2] = layers()
    expect(countOf(n1)).toBe('1/3')
    expect(countOf(n2)).toBe('1/1')
    // The first page to the front: → steps through ITS search, the first one.
    const body = n1.querySelector('.explore__body') as HTMLElement
    press(body)
    await flush()
    key(body, { key: 'ArrowRight', code: 'ArrowRight' })
    await flush()
    await flush()
    expect(titleOf(n1)).toBe(props.nameOf(paths[1]))
    expect(countOf(n1)).toBe('2/3')
    expect(countOf(n2)).toBe('1/1')
    expect(activeRowOf(s)).toBe(paths[1])
    // The first search to the front: ↓ ↵ opens the next row as a new page in front, from that search.
    press(s.querySelector('.explore__results') as HTMLElement)
    await flush()
    key(s.querySelector('.explore__input') as HTMLElement, { key: 'ArrowDown' })
    key(s.querySelector('.explore__input') as HTMLElement, { key: 'Enter' })
    await flush()
    await flush()
    const n3 = layers()[4]
    expect(front()).toBe(n3)
    expect(countOf(n3)).toBe('3/3')
    expect(activeRowOf(s)).toBe(paths[2])
    key(n3.querySelector('.explore__body') as HTMLElement, { key: 'ArrowLeft', code: 'ArrowLeft' })
    await flush()
    await flush()
    expect(countOf(n3)).toBe('2/3')
    expect(activeRowOf(s)).toBe(paths[1])
  })

  it('a drag on a layer behind: the press brings it to the front, then it moves by its style only; a double click puts it back', async () => {
    const nameOf = vi.fn((path: string) => path.slice(3, -3))
    props = { ...props, nameOf }
    await mount()
    await typeQuery('alp')
    await openResult()
    const [search, page] = layers()
    const pageBox = [page.style.left, page.style.top]
    const start = { left: parseInt(search.style.left, 10), top: parseInt(search.style.top, 10) }
    const grab = search.querySelector('.explore__grab') as HTMLElement
    press(grab)
    await flush()
    expect(front()).toBe(search)
    const renders = nameOf.mock.calls.length
    mouse(grab, 'mousedown', 100, 100)
    for (const [dx, dy] of [[10, 5], [-200, 30], [-300, 40]]) mouse(window, 'mousemove', 100 + dx, 100 + dy)
    mouse(window, 'mouseup', -200, 140)
    expect([search.style.left, search.style.top]).toEqual([`${Math.max(0, start.left - 300)}px`, `${start.top + 40}px`])
    expect(nameOf.mock.calls.length).toBe(renders)
    expect([page.style.left, page.style.top]).toEqual(pageBox)
    act(() => void grab.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect([search.style.left, search.style.top]).toEqual([`${start.left}px`, `${start.top}px`])
    // The page over it never followed: it was not moved, and it stays where it stood.
    expect([page.style.left, page.style.top]).toEqual(pageBox)
    expect(front()).toBe(search)
  })

  it('a press on a blank part of a layer (the search\'s footer) brings it to the front and keeps the keyboard in it: the mousedown takes no focus away', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const [search] = layers()
    const foot = search.querySelector('.explore__foot') as HTMLElement
    press(foot)
    await flush()
    expect(front()).toBe(search)
    expect(document.activeElement).toBe(search.querySelector('.explore__input'))
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    act(() => void foot.dispatchEvent(down))
    expect(down.defaultPrevented).toBe(true)
    // A press on something that takes the focus keeps its own way: the input, the reading body.
    const inField = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    act(() => void (search.querySelector('.explore__input') as HTMLElement).dispatchEvent(inField))
    expect(inField.defaultPrevented).toBe(false)
  })

  it('Tab stays in the front layer and the trail: it never lands in a layer behind', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const [search, page] = layers()
    ;(page.querySelector('[aria-label="Close this layer"]') as HTMLElement).focus()
    const seen = new Set<Element>()
    for (let i = 0; i < 40; i++) {
      key(document.activeElement as Element, { key: 'Tab' })
      const at = document.activeElement as Element
      seen.add(at)
      expect(search.contains(at)).toBe(false)
      expect(page.contains(at) || at.closest('.explore__trail') !== null).toBe(true)
    }
    // It went round: the trail and the page's own buttons both had it.
    expect([...seen].some((e) => e.closest('.explore__trail') !== null)).toBe(true)
    expect([...seen].some((e) => page.contains(e))).toBe(true)
    key(document.activeElement as Element, { key: 'Tab', shiftKey: true })
    expect(search.contains(document.activeElement)).toBe(false)
  })
})

describe('YAZ-4943: drawings and diagrams open as reading layers', () => {
  const SKETCH = '/v/alpha-sketch.excalidraw'
  const FLOW = '/v/beta-flow.drawio'
  /** The board pills resolve here: a page and a board by name. */
  const boardLinks = createWikilinkResolveSource()
  const BY_NAME: Record<string, string> = { beta: '/v/beta.md', flow: FLOW }
  boardLinks.update((name) => BY_NAME[name] ?? null)
  const head = () => top().querySelector('.explore__head') as HTMLElement
  const buttons = () => [...head().querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)
  const press = (target: Element) => act(() => void target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })))
  const board = (i = boards.made.length - 1) => boards.made[i]
  beforeEach(() => {
    localStorage.removeItem('explore:box:board')
    localStorage.removeItem('explore:box:search')
    props = { ...props, nameOf: (p) => p.slice(p.lastIndexOf('/') + 1).replace(/\.(md|excalidraw|drawio)$/, ''), vaults: [{ ...vaults[0], files: [SKETCH, FLOW, '/v/paper.pdf'] }], vaultOf: () => ({ root: '/v', wikilinks: boardLinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly }) }
  })

  it('a search result opens a drawing as a board layer (↵) and a diagram (a click): the view-only window fills it, read only, writing nothing', async () => {
    await mount()
    await typeQuery('sketch')
    expect(rows()).toContain('alpha-sketch.excalidraw')
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'board'])
    expect(props.openInTab).not.toHaveBeenCalled()
    const host = board().host
    expect(host).toMatchObject({ ref: { root: '/v', path: SKETCH, kind: 'drawing', name: 'alpha-sketch', vault: null }, options: null, editable: false, fill: true })
    expect(host.onOptions).toBeUndefined()
    expect(top().querySelector('[data-explore-board] .explore__board')?.firstChild).toBe(board().dom)
    // The board is never read as text: no file read for it.
    expect(readFile).not.toHaveBeenCalledWith(SKETCH)
    await escape()
    await typeQuery('flow')
    act(() => (top().querySelector('.search-results__row') as HTMLElement).click())
    await flush()
    await flush()
    expect(top().dataset.kind).toBe('board')
    expect(board().host.ref).toMatchObject({ path: FLOW, kind: 'diagram' })
    // A PDF still opens in a tab.
    await escape()
    await typeQuery('paper')
    await openResult()
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/paper.pdf')
  })

  it('the head: title, ‹ n/m ›, ↗, × — no Reading label (YAZ-4944), no Edit and no zoom pill; E does nothing; ⌘↵ and ↗ open the board in a tab', async () => {
    await mount()
    await typeQuery('sketch')
    await openResult()
    expect(head().querySelector('.explore__title')?.textContent).toBe('alpha-sketch')
    expect(head().querySelector('.explore__count')?.textContent).toBe('1/1')
    expect(head().querySelector('.explore__mode')).toBeNull()
    // ⋯ (YAZ-4956) is in the head too; CSS shows it only while a narrow layer folds the head.
    expect(buttons()).toEqual(['Previous search result', 'Next search result', 'Open in a tab', 'More actions', 'Close this layer'])
    expect(head().querySelector('.document-zoom')).toBeNull()
    expect(head().textContent).not.toContain('Edit')
    key(board().dom, { key: 'e' })
    await flush()
    expect(top().dataset.kind).toBe('board')
    expect(editors).toEqual([])
    expect(top().querySelector('.explore__mode')).toBeNull()
    key(board().dom, { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith(SKETCH)
    expect(props.onClose).toHaveBeenCalledOnce()
    act(() => (head().querySelector('[aria-label="Open in a tab"]') as HTMLElement).click())
    expect(props.openInTab).toHaveBeenLastCalledWith(SKETCH)
  })

  it('‹ › step through pages AND boards in the search`s order, in the SAME layer; the count follows (a board row in the list)', async () => {
    await mount()
    await typeQuery('a')
    const all = [...top().querySelectorAll('.search-results__row')].map((r) => r.getAttribute('title'))
    const shown = all.filter((p) => p !== '/v/paper.pdf' && p !== '/v/sub')
    expect(shown).toEqual(expect.arrayContaining(['/v/alpha.md', SKETCH, FLOW]))
    await openResult()
    const layer = top()
    for (let n = 1; n < shown.length; n++) {
      key(layer.querySelector('.explore__body, [data-explore-board]') as HTMLElement, { key: 'ArrowRight', code: 'ArrowRight' })
      await flush()
      await flush()
      expect(top()).toBe(layer)
      expect(layer.dataset.kind).toBe(shown[n]!.endsWith('.md') ? 'page' : 'board')
      expect(layer.querySelector('.explore__title')?.textContent).toBe(props.nameOf(shown[n]!))
      // The count is among the rows ‹ › step to (YAZ-2571 nit): the folder and the PDF are not counted.
      expect(layer.querySelector('.explore__count')?.textContent).toBe(`${n + 1}/${shown.length}`)
    }
    // And back, through the boards, to the first.
    for (let n = shown.length - 2; n >= 0; n--) {
      key(layer.querySelector('.explore__body, [data-explore-board]') as HTMLElement, { key: 'ArrowLeft', code: 'ArrowLeft' })
      await flush()
      await flush()
      expect(layer.querySelector('.explore__title')?.textContent).toBe(props.nameOf(shown[n]!))
    }
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
  })

  it('from Explore`s recents and from a link pill in a page layer; a board pill opens a page or a board on top, an address goes to the system', async () => {
    rememberExploreRecent(FLOW)
    await mount()
    expect(rows()).toEqual(['beta-flow.drawio'])
    await openResult()
    expect(top().dataset.kind).toBe('board')
    // A pill on the board, to a page: a page layer on top; to a board: a board layer.
    const spot = { x: 0, y: 0, width: 1, height: 1 }
    act(() => board().host.onLink?.({ ...spot, inner: 'beta', wiki: true }, { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }))
    await flush()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'board', 'page'])
    expect(top().querySelector('.explore__title')?.textContent).toBe('beta')
    // A link pill in that page to a board: a board layer.
    act(() => crepes[crepes.length - 1].opts.wikilinkNav?.openCurrent(SKETCH))
    await flush()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'board', 'page', 'board'])
    act(() => board().host.onLink?.({ ...spot, inner: 'flow', wiki: true }, { metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }))
    await flush()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'board', 'page', 'board', 'board'])
    act(() => board().host.onLink?.({ ...spot, inner: 'https://example.com', wiki: false }, { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }))
    expect(openLink).toHaveBeenCalledWith({ href: 'https://example.com', sourcePath: FLOW })
    act(() => board().host.onLink?.({ ...spot, inner: 'Nowhere', wiki: true }, { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }))
    expect(props.onNotice).toHaveBeenLastCalledWith('"Nowhere" is not in this vault')
    // Each board loaded its window once; covered boards keep theirs.
    expect(boards.made).toHaveLength(3)
    expect(boards.made.every((b) => b.destroy.mock.calls.length === 0)).toBe(true)
    // The recents now list the boards too.
    // A push from outside React's events is counted at once: no false "12 layers" notice (the gotcha of YAZ-4943).
    expect(props.onNotice).not.toHaveBeenCalledWith(FULL_NOTICE)
    expect(exploreRecentsNow().slice(0, 3).map((e) => e.path)).toEqual([FLOW, SKETCH, '/v/beta.md'])
  })

  it('a diagram`s page tabs: the pages the window tells, the page shown selected; a click shows that page', async () => {
    rememberExploreRecent(FLOW)
    await mount()
    await openResult()
    expect(top().querySelector('.explore__pages')).toBeNull()
    act(() => board().host.onPages?.([{ id: 'p0', name: 'Overview' }, { id: 'p1', name: 'Detail' }], 'p0'))
    const tabs = () => [...top().querySelectorAll<HTMLButtonElement>('.explore__page')]
    expect(tabs().map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([
      ['Overview', 'true'],
      ['Detail', 'false'],
    ])
    act(() => tabs()[1].click())
    expect(board().showPage).toHaveBeenCalledWith('p1')
  })

  it('board layers act like windows: × closes it only, Esc closes the front one, a press raises it, its trail chip; the menu`s ⌘+ zooms the board, not the page zoom', async () => {
    await mount()
    await typeQuery('sketch')
    await openResult()
    render(2)
    await flush()
    await typeQuery('flow')
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'board', 'search', 'board'])
    expect([...el.querySelectorAll('.explore__chip')].map((c) => c.textContent)).toEqual(['Search', 'alpha-sketch', 'Search', 'beta-flow'])
    const [, first, , second] = layers()
    // A press on the first board brings it to the front.
    press(first.querySelector('.explore__board') as Element)
    await flush()
    expect(Number(first.style.zIndex)).toBeGreaterThan(Number(second.style.zIndex))
    // ⌘+ from the menu: the front board's own zoom; the page zoom is untouched.
    act(() => requestZoom(1, vi.fn()))
    expect(boards.made[0].handleKey).toHaveBeenCalledTimes(1)
    expect(boards.made[0].handleKey.mock.calls[0][0]).toMatchObject({ key: '=', metaKey: true })
    expect(localStorage.getItem('explore:zoom')).toBeNull()
    // × on the second board closes it alone; its window goes.
    act(() => (second.querySelector('[aria-label="Close this layer"]') as HTMLElement).click())
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'board', 'search'])
    expect(boards.made[1].destroy).toHaveBeenCalledOnce()
    // Esc closes the front layer (the first board, raised), then the next.
    await escape()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'search'])
    expect(boards.made[0].destroy).toHaveBeenCalledOnce()
  })

  it('a board opened as the first layer keeps its own box: a drag of its head is saved under the board`s kind', async () => {
    props = { ...props, requestLayer: { kind: 'page', path: FLOW } }
    await mount()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['board'])
    const mouse = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })))
    mouse(head(), 'mousedown', 100, 100)
    mouse(window, 'mousemove', 130, 120)
    mouse(window, 'mouseup', 130, 120)
    expect(JSON.parse(localStorage.getItem('explore:box:board') ?? 'null')).toMatchObject({ width: expect.any(Number) })
    expect(localStorage.getItem('explore:box:page')).toBeNull()
  })
})

describe('YAZ-4944: Tile arranges the Explore windows', () => {
  const W = window.innerWidth
  const H = window.innerHeight
  const area = { x: 0, y: 0, width: W, height: H }
  const boxOf = (layer: HTMLElement) => ({ x: parseFloat(layer.style.left), y: parseFloat(layer.style.top), width: parseFloat(layer.style.width), height: parseFloat(layer.style.height) })
  const tileButton = () => el.querySelector<HTMLButtonElement>('.explore__tile') as HTMLButtonElement
  const pages = () => layers().filter((l) => l.dataset.kind === 'page')
  const titleOf = (layer: HTMLElement) => layer.querySelector('.explore__title')?.textContent
  const near = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number | null }) => {
    expect(a.x).toBeCloseTo(b.x, 3)
    expect(a.y).toBeCloseTo(b.y, 3)
    expect(a.width).toBeCloseTo(b.width, 3)
    expect(a.height).toBeCloseTo(b.height ?? NaN, 3)
  }
  const tileKey = (digit: number, target: Element = top()) => key(target, { key: String(digit), code: `Digit${digit}`, metaKey: true, altKey: true })
  /** A search, then `n` pages: alpha from the search, the rest by links (n2, n3, …), the newest in front. */
  async function withPages(n: number) {
    await mount()
    await typeQuery('alp')
    await openResult()
    for (let i = 2; i <= n; i++) {
      act(() => crepes[crepes.length - 1].opts.wikilinkNav?.openCurrent(`/v/n${i}.md`))
      await flush()
      await flush()
    }
    expect(pages()).toHaveLength(n)
  }
  beforeEach(() => {
    localStorage.removeItem('explore:box:search')
    localStorage.removeItem('explore:box:page')
  })

  it('the head has no "Reading" label (a page reading, a board); edit keeps Editing and Done', async () => {
    await withPages(1)
    expect(top().querySelector('.explore__head')?.textContent).not.toContain('Reading')
    key(top().querySelector('.explore__body') as HTMLElement, { key: 'e' })
    await flush()
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
  })

  it('▦ Tile picks the layout by count: 2 side by side, 3 across, 4 a grid, 5 a grid + centre (the newest in the middle, on top); the search stays where it is', async () => {
    await withPages(1)
    expect(tileButton().disabled).toBe(true)
    act(() => crepes[0].opts.wikilinkNav?.openCurrent('/v/n2.md'))
    await flush()
    await flush()
    const search = layers()[0]
    const searchBox = { left: search.style.left, top: search.style.top }
    expect(tileButton().disabled).toBe(false)
    act(() => tileButton().click())
    // Most recent first: n2 (front) takes the first cell.
    const two = tileCells('two', area)
    near(boxOf(pages()[1]), two[0])
    near(boxOf(pages()[0]), two[1])
    expect({ left: search.style.left, top: search.style.top }).toEqual(searchBox)
    for (const n of [3, 4, 5]) {
      act(() => crepes[crepes.length - 1].opts.wikilinkNav?.openCurrent(`/v/n${n}.md`))
      await flush()
      await flush()
      act(() => tileButton().click())
      const layout = n === 3 ? 'three' : n === 4 ? 'grid' : 'gridCentre'
      const cells = tileCells(layout, area)
      const byNewest = [...pages()].reverse()
      if (layout === 'gridCentre') {
        near(boxOf(byNewest[0]), cells[4])
        byNewest.slice(1).forEach((layer, i) => near(boxOf(layer), cells[i]))
        expect(Math.max(...layers().map((l) => Number(l.style.zIndex)))).toBe(Number(byNewest[0].style.zIndex))
      } else byNewest.forEach((layer, i) => near(boxOf(layer), cells[i]))
    }
    // Tiling keeps the first layer's kept box as it was.
    expect(localStorage.getItem('explore:box:search')).toBeNull()
  })

  it('more than 5: the 5 used last; the oldest stays where it was, behind', async () => {
    await withPages(6)
    const oldest = pages()[0]
    const before = { left: oldest.style.left, top: oldest.style.top, width: oldest.style.width }
    act(() => tileButton().click())
    expect({ left: oldest.style.left, top: oldest.style.top, width: oldest.style.width }).toEqual(before)
    const tiled = pages().slice(1).map(boxOf)
    const cells = tileCells('gridCentre', area)
    near(tiled[4], cells[4])
    expect(Number(oldest.style.zIndex)).toBeLessThan(Math.min(...pages().slice(1).map((l) => Number(l.style.zIndex))))
  })

  it('the keys: ⌥⌘2 tiles the two used last; ⌥⌘0 puts every window back in its stack place; a key the editor took is left to it', async () => {
    await withPages(3)
    const stack = layers().map((l) => ({ left: l.style.left, top: l.style.top, width: l.style.width, height: l.style.height }))
    tileKey(2, top().querySelector('.explore__body') as HTMLElement)
    const two = tileCells('two', area)
    near(boxOf(pages()[2]), two[0])
    near(boxOf(pages()[1]), two[1])
    tileKey(0, top().querySelector('.explore__body') as HTMLElement)
    expect(layers().map((l) => ({ left: l.style.left, top: l.style.top, width: l.style.width, height: l.style.height }))).toEqual(stack)
    // In edit the editor's ⌥⌘digit (a heading) wins: the stack leaves a key it took.
    const body = top().querySelector('.explore__body') as HTMLElement
    const taken = (e: Event) => e.preventDefault()
    body.addEventListener('keydown', taken)
    tileKey(3, body)
    body.removeEventListener('keydown', taken)
    expect(layers().map((l) => ({ left: l.style.left, top: l.style.top, width: l.style.width, height: l.style.height }))).toEqual(stack)
  })

  it('▾ Arrange: five layouts; the windows most recent first, the first places checked, the rest greyed when full; Include searches; ↵ applies; Esc closes it alone', async () => {
    await withPages(6)
    act(() => (el.querySelector('.explore__tile-more') as HTMLElement).click())
    const pop = () => el.querySelector('.explore__arrange') as HTMLElement
    expect([...pop().querySelectorAll('.explore__layout-name')].map((n) => n.textContent)).toEqual(['Side by side', 'Three', 'Grid', 'Grid + centre', 'Stack'])
    expect(pop().querySelector('[aria-pressed="true"] .explore__layout-name')?.textContent).toBe('Grid + centre')
    const rows = () => [...pop().querySelectorAll<HTMLElement>('.explore__arrange-row')]
    const boxes = () => rows().map((r) => r.querySelector('input') as HTMLInputElement)
    expect(rows().map((r) => r.querySelector('.explore__arrange-name')?.textContent)).toEqual(['n6', 'n5', 'n4', 'n3', 'n2', 'alpha'])
    expect(boxes().map((b) => [b.checked, b.disabled])).toEqual([[true, false], [true, false], [true, false], [true, false], [true, false], [false, true]])
    // Side by side: the two newest checked; pick n3 and alpha instead.
    act(() => (pop().querySelector('.explore__layout') as HTMLElement).click())
    expect(boxes().map((b) => b.checked)).toEqual([true, true, false, false, false, false])
    act(() => boxes()[0].click())
    act(() => boxes()[1].click())
    act(() => boxes()[3].click())
    act(() => boxes()[5].click())
    expect(pop().querySelector('.explore__arrange-count')?.textContent).toBe('2/2')
    // Include searches: the search joins the list.
    act(() => (pop().querySelector('.explore__arrange-searches input') as HTMLElement).click())
    expect(rows().some((r) => r.textContent?.includes('Search'))).toBe(true)
    act(() => (pop().querySelector('.explore__arrange-searches input') as HTMLElement).click())
    act(() => boxes()[0].click())
    act(() => boxes()[1].click())
    act(() => boxes()[0].click())
    act(() => boxes()[0].click())
    act(() => boxes()[3].click())
    act(() => boxes()[5].click())
    expect(boxes().map((b) => b.checked)).toEqual([false, false, false, true, false, true])
    // Esc in the popover closes it, never a layer.
    const count = layers().length
    key(pop(), { key: 'Escape' })
    expect(el.querySelector('.explore__arrange')).toBeNull()
    expect(layers()).toHaveLength(count)
    // Again, then ↵ applies the picked two: n3 first (the list order), then alpha.
    act(() => (el.querySelector('.explore__tile-more') as HTMLElement).click())
    act(() => (pop().querySelector('.explore__layout') as HTMLElement).click())
    act(() => boxes()[0].click())
    act(() => boxes()[1].click())
    act(() => boxes()[3].click())
    act(() => boxes()[5].click())
    key(pop(), { key: 'Enter' })
    expect(el.querySelector('.explore__arrange')).toBeNull()
    const two = tileCells('two', area)
    const byTitle = (t: string) => pages().find((l) => titleOf(l) === t) as HTMLElement
    near(boxOf(byTitle('n3')), two[0])
    near(boxOf(byTitle('alpha')), two[1])
  })

  it('tiled windows stay windows: a drag moves one by its style, × closes one; with motion they glide (200 ms), with reduced motion not', async () => {
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false }), configurable: true, writable: true })
    await withPages(2)
    act(() => tileButton().click())
    expect(el.querySelector('.explore')?.classList.contains('explore--gliding')).toBe(true)
    await act(async () => await new Promise((r) => setTimeout(r, 300)))
    expect(el.querySelector('.explore')?.classList.contains('explore--gliding')).toBe(false)
    const moved = pages()[0]
    const from = boxOf(moved)
    const mouse = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })))
    mouse(moved.querySelector('.explore__head') as Element, 'mousedown', 100, 100)
    mouse(window, 'mousemove', 130, 110)
    mouse(window, 'mouseup', 130, 110)
    expect(boxOf(moved).x).toBeCloseTo(Math.min(from.x + 30, W - from.width), 3)
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: true }), configurable: true, writable: true })
    tileKey(0, moved)
    expect(el.querySelector('.explore')?.classList.contains('explore--gliding')).toBe(false)
    act(() => (pages()[1].querySelector('[aria-label="Close this layer"]') as HTMLElement).click())
    await flush()
    expect(pages()).toHaveLength(1)
  })
})

describe('YAZ-4945: the empty box shows Opened and Edited', () => {
  const groups = () => [...top().querySelectorAll('.explore__group')].map((g) => g.textContent)
  const titles = () => [...top().querySelectorAll('.search-results__row')].map((r) => r.getAttribute('title'))
  const times = () => [...top().querySelectorAll('.search-results__row .explore__time')].map((t) => t.textContent)
  const NOW = Date.now()
  const edits: Record<string, number> = { '/v/e1.md': NOW - 3 * 3_600_000, '/v/alpha.md': NOW - 60_000, '/v/e2.excalidraw': NOW - 5 * 3_600_000, '/v/p.pdf': NOW - 1 }
  beforeEach(() => {
    props = { ...props, opensOf: () => ({ '/v/t1.md': { score: 1, last: NOW - 2 * 60_000 } }), editsOf: () => edits }
  })

  it('two sections, newest first, each row with its muted time; a file under Opened is not repeated under Edited; PDFs are left out', async () => {
    rememberExploreRecent('/v/alpha.md', NOW - 10 * 60_000)
    rememberExploreRecent('/v/beta.md', NOW - 30_000)
    await mount()
    expect(groups()).toEqual(['Opened', 'Edited'])
    expect(titles()).toEqual(['/v/beta.md', '/v/t1.md', '/v/alpha.md', '/v/e1.md', '/v/e2.excalidraw'])
    expect(times()).toEqual(['now', '2 min', '10 min', ago(edits['/v/e1.md'], Date.now()), ago(edits['/v/e2.excalidraw'], Date.now())])
    // The row reads as a result row: its title from the index.
    expect(rows().slice(0, 1)).toEqual(['Beta'])
  })

  it('8 at most in each section', async () => {
    for (let i = 0; i < 12; i++) rememberExploreRecent(`/v/o${i}.md`, NOW - i * 1000)
    props = { ...props, editsOf: () => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`/v/s${i}.md`, NOW - i * 1000])) }
    await mount()
    const all = titles()
    expect(all.filter((p) => p?.includes('/o'))).toHaveLength(8)
    expect(all.filter((p) => p?.includes('/s'))).toHaveLength(8)
  })

  it('↑ ↓ go through both sections as one list; ↵ opens an Edited row; typing shows results instead', async () => {
    rememberExploreRecent('/v/beta.md', NOW)
    await mount()
    // Opened: beta, t1; Edited: alpha, e1, e2. Two ↓ from beta: the first Edited row.
    for (let i = 0; i < 2; i++) key(input(), { key: 'ArrowDown' })
    expect(top().querySelector('.search-results__row--active')?.getAttribute('title')).toBe('/v/alpha.md')
    key(input(), { key: 'Enter' })
    await flush()
    await flush()
    expect(top().querySelector('.explore__title')?.textContent).toBe('alpha')
    await escape()
    await typeQuery('alp')
    expect(groups()).toEqual([])
    expect(rows()).toEqual(['Alpha'])
  })

  it('kept after a restart; a rename and a delete follow', async () => {
    rememberExploreRecent('/v/beta.md', NOW - 1000)
    rememberExploreRecent('/v/gamma.md', NOW)
    props = { ...props, opensOf: () => ({}), editsOf: () => ({}) }
    reloadExploreRecents()
    await mount()
    expect(titles()).toEqual(['/v/gamma.md', '/v/beta.md'])
    act(() => moveExploreRecent('/v/gamma.md', '/v/sub/gamma.md'))
    act(() => moveExploreRecent('/v/beta.md', null))
    expect(titles()).toEqual(['/v/sub/gamma.md'])
    act(() => root?.unmount())
    el.remove()
    reloadExploreRecents()
    await mount()
    expect(titles()).toEqual(['/v/sub/gamma.md'])
  })

  it('a folder-of-a-vault window lists only files under its folder, in both sections', async () => {
    rememberExploreRecent('/v/wiki/a.md', NOW)
    rememberExploreRecent('/v/b.md', NOW)
    props = { ...props, vaults: [{ root: '/v', watch, dirs: ['/v/wiki'], files: [], folder: '/v/wiki' }], opensOf: () => ({}), editsOf: () => ({ '/v/wiki/c.md': NOW, '/v/d.md': NOW }) }
    await mount()
    expect(titles()).toEqual(['/v/wiki/a.md', '/v/wiki/c.md'])
  })
})

describe('YAZ-4988: ⌘↵ in an edit layer goes back to reading', () => {
  /** What the editor itself heard (its own ⌘↵: a task box, a line below a table, Open card). */
  const heard: string[] = []
  beforeEach(() => {
    heard.length = 0
    props = {
      ...props,
      renderEditor: (path): ReactNode => {
        editors.push(path)
        return (
          <div className="editor" data-editor={path}>
            <div
              className="ProseMirror"
              contentEditable
              suppressContentEditableWarning
              ref={(pm) => {
                if (pm === null || pm.dataset.wired === 'yes') return
                pm.dataset.wired = 'yes'
                pm.addEventListener('keydown', (e) => heard.push((e.target as HTMLElement).className))
              }}
            >
              <p className="text">text</p>
              <div className="cm-editor">
                <div className="cm-content code">code</div>
              </div>
              <div className="card">
                <div className="cm-editor">
                  <div className="cm-content card">card</div>
                </div>
              </div>
            </div>
          </div>
        )
      },
    }
  })
  const editing = () => top().querySelector('.explore__body--edit') !== null
  async function edit() {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(editing()).toBe(true)
  }
  const cmdEnter = async (selector: string) => {
    key(top().querySelector(selector) as Element, { key: 'Enter', metaKey: true })
    await flush()
    await flush()
  }

  it('in the text: the layer reads again and the editor never hears the key; the tab opens on the next ⌘↵', async () => {
    await edit()
    await cmdEnter('.text')
    expect(editing()).toBe(false)
    expect(heard).toEqual([])
    expect(props.openInTab).not.toHaveBeenCalled()
    key(document.activeElement ?? top(), { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
  })

  it('in a code block the key stays the code\'s (a new line): the layer stays in edit, no tab', async () => {
    await edit()
    await cmdEnter('.code')
    expect(editing()).toBe(true)
    expect(heard).toEqual(['cm-content code'])
    expect(props.openInTab).not.toHaveBeenCalled()
  })

  it('on a card (its editor too) the layer reads again: Open card stays in ⋯ and in reading', async () => {
    await edit()
    await cmdEnter('.card')
    expect(editing()).toBe(false)
    expect(heard).toEqual([])
  })
})

describe('YAZ-5143: a card file in an edit layer (its editor is the card file view: no open document) hears Esc and ⌘↵', () => {
  beforeEach(() => {
    props = {
      ...props,
      // The card file view (`CardFileView`) as the edit layer's editor: its body takes the keyboard (tabIndex -1); no
      // ProseMirror until Edit card. It mounts a moment after the layer turns to edit (the editor reads the file first).
      renderEditor: (path): ReactNode => {
        editors.push(path)
        return <LateCardFile path={path} />
      },
    }
  })
  const editing = () => top().querySelector('.explore__body--edit') !== null
  async function edit() {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(editing()).toBe(true)
    // The card file view mounts, and the layer gives it the keyboard.
    for (let i = 0; i < 4; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
  }

  it('the keyboard goes to the card file view, so Esc goes back to reading, as on a page', async () => {
    await edit()
    // Chromium drops the focus of the reading body (it loses its tabindex in edit) to `document.body`, out of the
    // stack: the keys were never heard. jsdom keeps it; the layer must hand it on to the card file view itself.
    expect(document.activeElement).toBe(top().querySelector('[data-card-file-body]'))
    key(document.activeElement as Element, { key: 'Escape' })
    await flush()
    await flush()
    expect(editing()).toBe(false)
    expect(live()).toHaveLength(2)
  })

  it('⌘↵ goes back to reading too; the next ⌘↵ opens the tab', async () => {
    await edit()
    key(document.activeElement as Element, { key: 'Enter', metaKey: true })
    await flush()
    await flush()
    expect(editing()).toBe(false)
    expect(props.openInTab).not.toHaveBeenCalled()
  })
})

/** A card file view that mounts a moment late, as the editor's read of the file takes. */
function LateCardFile({ path }: { path: string }) {
  const [up, setUp] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setUp(true), 20)
    return () => clearTimeout(t)
  }, [])
  return <div className="editor" data-editor={path}>{up && <div className="card-file" tabIndex={-1} data-card-file-body />}</div>
}

describe('YAZ-4939: a page layer in a Read only vault', () => {
  const unlockedArgs: boolean[] = []
  beforeEach(() => {
    unlockedArgs.length = 0
    props = {
      ...props,
      vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly: true }),
      renderEditor: (path, _openLink, unlocked): ReactNode => {
        editors.push(path)
        unlockedArgs.push(unlocked)
        return <div className="editor" data-editor={path} />
      },
    }
  })
  const head = () => top().querySelector('.explore__head') as HTMLElement
  const chip = () => head().querySelector<HTMLButtonElement>('.read-only-chip__button')
  const ask = () => head().querySelector<HTMLElement>('.read-only-chip__ask')
  const choice = (label: string) => [...(ask()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label) as HTMLButtonElement

  it('E asks with the timed "Allow edits" box, like the page tab\'s chip; the head never says Editing while the page is locked', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    // Reading: the head says Read only (read only is never silent), with the Edit button.
    expect(chip()?.textContent).toBe('Read only')
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(editors).toEqual([])
    expect(top().querySelector('.explore__mode')).toBeNull()
    expect(ask()?.querySelector('p')?.textContent).toBe('Allow edits?')
    expect([...(ask()?.querySelectorAll('.read-only-chip__times button') ?? [])].map((b) => b.textContent)).toEqual(['Allow edits for 1 minute', '10 minutes', 'Until I close this tab'])
    // Esc cancels the box only: the layer stays, still reading.
    key(choice('10 minutes'), { key: 'Escape' })
    await flush()
    expect(ask()).toBeNull()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
    expect(editors).toEqual([])
    // The Edit button asks too.
    act(() => [...head().querySelectorAll<HTMLButtonElement>('.explore__button')].find((b) => b.textContent?.startsWith('Edit'))?.click())
    expect(ask()).not.toBeNull()
  })

  it('a choice unlocks THIS layer and edits: the editor is told it may edit; the chip counts down with Lock now; Lock now goes back to reading', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    act(() => choice('Allow edits for 1 minute').click())
    await flush()
    expect(top().querySelector('.explore__body--edit [data-editor="/v/alpha.md"]')).not.toBeNull()
    expect(new Set(unlockedArgs)).toEqual(new Set([true]))
    expect(chip()?.textContent).toMatch(/^Editing · [01]:\d\d$/)
    expect(head().querySelector('.read-only-chip__lock')?.textContent).toBe('Lock now')
    // The keys that lock again are in the hovers (YAZ-4997).
    expect(head().querySelector('.read-only-chip__lock')?.getAttribute('title')).toBe('Lock this page again now (Esc / Cmd+Enter)')
    // Lock now: back to reading, locked again.
    act(() => (head().querySelector('.read-only-chip__lock') as HTMLButtonElement).click())
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    expect(chip()?.textContent).toBe('Read only')
  })

  it.each(['Esc', 'Done'])('YAZ-4997 (Yaseen wants Esc to go back to read only): %s in edit saves, locks again at once and reads; the next E asks again', async (way) => {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    act(() => choice('10 minutes').click())
    await flush()
    expect(chip()?.textContent).toMatch(/^Editing · (9|10):\d\d$/)
    if (way === 'Esc') key(top().querySelector('[data-editor]') as Element, { key: 'Escape' })
    else act(() => [...head().querySelectorAll<HTMLButtonElement>('.explore__button')].find((b) => b.textContent?.startsWith('Done'))?.click())
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    expect(chip()?.textContent).toBe('Read only')
    expect(head().querySelector('.read-only-chip__lock')).toBeNull()
    expect(live()).toHaveLength(2) // one step: the layer stays, reading
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(ask()).not.toBeNull()
  })

  it('YAZ-4997: an Esc a menu of the editor took (the slash menu, the `[[` picker) closes that menu only: the page stays unlocked and in edit', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    act(() => choice('10 minutes').click())
    await flush()
    const editor = top().querySelector<HTMLElement>('.explore__body--edit') as HTMLElement
    const field = document.createElement('div')
    field.tabIndex = -1
    editor.appendChild(field)
    act(() => field.focus())
    // The menu's own Esc: it takes the key first.
    const taken = (e: Event) => e.preventDefault()
    field.addEventListener('keydown', taken)
    key(field, { key: 'Escape' })
    await flush()
    expect(top().querySelector('.explore__body--edit')).not.toBeNull()
    expect(chip()?.textContent).toMatch(/^Editing · /)
    field.removeEventListener('keydown', taken)
    key(field, { key: 'Escape' })
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    expect(chip()?.textContent).toBe('Read only')
  })

  it('YAZ-4989: in the E box ↓ and Tab move through the choices (the stack\'s Tab does not take them), Enter picks the focused one', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(document.activeElement?.textContent).toBe('Allow edits for 1 minute')
    key(document.activeElement as Element, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toBe('10 minutes')
    key(document.activeElement as Element, { key: 'Tab' })
    key(document.activeElement as Element, { key: 'Tab' })
    expect(document.activeElement?.textContent).toBe('Cancel')
    key(document.activeElement as Element, { key: 'ArrowUp' })
    key(document.activeElement as Element, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toBe('10 minutes')
    key(document.activeElement as Element, { key: 'Enter' })
    await flush()
    expect(top().querySelector('.explore__body--edit')).not.toBeNull()
    expect(chip()?.textContent).toMatch(/^Editing · (9|10):\d\d$/)
  })

  it('YAZ-4988: ⌘↵ in edit saves, locks again at once (as Lock now) and reads; a second ⌘↵ opens the tab', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    act(() => choice('10 minutes').click())
    await flush()
    expect(top().querySelector('.explore__body--edit')).not.toBeNull()
    // The edit head's Done says its keys, as the app's hotkey label (YAZ-5332).
    expect([...head().querySelectorAll('.explore__button')].map((b) => b.textContent)).toContain('Done (Esc / Cmd+Enter)')
    key(top().querySelector('[data-editor]') as Element, { key: 'Enter', metaKey: true })
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    expect(chip()?.textContent).toBe('Read only')
    expect(props.openInTab).not.toHaveBeenCalled()
    // Locked again: E asks once more.
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(ask()).not.toBeNull()
    key(choice('Allow edits for 1 minute'), { key: 'Escape' })
    await flush()
    key(document.activeElement ?? top(), { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith('/v/alpha.md')
  })

  it('at the end of the minute the layer saves and reads again, locked', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      await mount()
      await typeQuery('alp')
      await openResult()
      key(document.activeElement as Element, { key: 'e' })
      await flush()
      act(() => choice('Allow edits for 1 minute').click())
      await flush()
      expect(top().querySelector('.explore__body--edit')).not.toBeNull()
      act(() => void vi.advanceTimersByTime(60_000))
      await flush()
      await flush()
      expect(top().querySelector('.explore__body--edit')).toBeNull()
      expect(chip()?.textContent).toBe('Read only')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a vault that is not Read only has no chip in the head, and E edits at once (unlocked is false)', async () => {
    props = { ...props, vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly }) }
    await mount()
    await typeQuery('alp')
    await openResult()
    expect(chip()).toBeNull()
    key(document.activeElement as Element, { key: 'e' })
    await flush()
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    expect(new Set(unlockedArgs)).toEqual(new Set([false]))
  })
})

describe('YAZ-4956: a layer narrower than its head folds the head into ⋯', () => {
  /** The layers' observers, stood in (jsdom lays nothing out): each keeps what it watches; `layout` runs them. */
  type FakeObserver = { run: () => void; watched: Element[] }
  const observers: FakeObserver[] = []
  const real = { ro: globalThis.ResizeObserver, raf: globalThis.requestAnimationFrame }
  beforeEach(() => {
    observers.length = 0
    globalThis.ResizeObserver = class {
      watched: Element[] = []
      run: () => void
      constructor(callback: ResizeObserverCallback) {
        this.run = () => callback([], this as unknown as ResizeObserver)
        observers.push(this)
      }
      observe(target: Element) {
        this.watched.push(target)
      }
      unobserve() {}
      disconnect() {
        this.watched.length = 0
      }
    } as unknown as typeof ResizeObserver
    // The fold is written in the next frame: here at once (id 0: it has run, there is nothing left to cancel).
    globalThis.requestAnimationFrame = (run: FrameRequestCallback) => {
      run(0)
      return 0
    }
    localStorage.removeItem('explore:box:search')
    localStorage.removeItem('explore:box:page')
    localStorage.removeItem('explore:box:board')
    localStorage.removeItem('explore:zoom')
  })
  afterEach(() => {
    globalThis.ResizeObserver = real.ro
    globalThis.requestAnimationFrame = real.raf
  })
  const head = (layer: HTMLElement = top()) => layer.querySelector('.explore__head') as HTMLElement
  const titleEl = (layer: HTMLElement = top()) => head(layer).querySelector('.explore__title') as HTMLElement
  const compact = (layer: HTMLElement = top()) => head(layer).hasAttribute('data-compact')
  /** Each part's width in the stand-in layout, the chip's word apart (inside the chip); ⋯'s width once it shows. */
  const PART = 40
  const WORD = 30
  const MORE = 28
  /**
   * The head laid out `width` px wide; its parts other than the title take `rest` px when nothing is folded. Each fold
   * part takes `PART` px (the chip `PART` + `WORD`, its word `WORD`) while it shows, nothing once folded (CSS
   * `[data-folded]`); ⋯ takes `MORE` px while the head is folded; the rest (padding, the ID, ×) stays. The title gets
   * what is left (0 at least).
   */
  const layout = (width: number, rest: number, layer: HTMLElement = top()) => {
    const h = head(layer)
    const t = titleEl(layer)
    const parts = [...h.querySelectorAll<HTMLElement>('[data-fold-part]')]
    const word = h.querySelector<HTMLElement>('[data-fold-part="chip"] .read-only-chip__button > span')
    const own = (e: HTMLElement) => (e.dataset.foldPart === 'chip' && word !== null ? PART + WORD : PART)
    const fixed = rest - parts.reduce((sum, e) => sum + own(e), 0)
    const shown = (e: HTMLElement) => !e.hasAttribute('data-folded')
    const wordShown = () => word !== null && shown(word) && shown(word.closest<HTMLElement>('[data-fold-part]')!)
    for (const e of parts) Object.defineProperty(e, 'offsetWidth', { get: () => (shown(e) ? own(e) - (e.dataset.foldPart === 'chip' && word !== null && !shown(word) ? WORD : 0) : 0), configurable: true })
    if (word !== null) Object.defineProperty(word, 'offsetWidth', { get: () => (wordShown() ? WORD : 0), configurable: true })
    const m = h.querySelector<HTMLElement>('.explore__more')
    if (m !== null) Object.defineProperty(m, 'offsetWidth', { get: () => (h.hasAttribute('data-compact') ? MORE : 0), configurable: true })
    const others = () => fixed + parts.reduce((sum, e) => sum + e.offsetWidth, 0) + (m?.offsetWidth ?? 0)
    Object.defineProperty(h, 'clientWidth', { value: width, configurable: true })
    Object.defineProperty(h, 'scrollWidth', { get: () => Math.max(width, others()), configurable: true })
    Object.defineProperty(t, 'offsetWidth', { get: () => Math.max(0, width - others()), configurable: true })
    act(() => observers.filter((o) => o.watched.includes(t)).forEach((o) => o.run()))
  }
  /** The parts folded now, in the head's order. */
  const folded = (layer: HTMLElement = top()) => [...head(layer).querySelectorAll<HTMLElement>('[data-folded]')].map((e) => e.dataset.foldPart ?? 'chip-word')
  const more = () => head().querySelector<HTMLButtonElement>('.explore__more') as HTMLButtonElement
  const menu = () => el.querySelector<HTMLElement>('.explore > .ctx-overlay .ctx-menu, .explore .ctx-menu')
  const items = () => [...(menu()?.querySelectorAll<HTMLElement>('.ctx-menu__heading, .ctx-menu__item') ?? [])].map((e) => (e.classList.contains('ctx-menu__heading') ? `# ${e.textContent}` : `${e.textContent}${e.dataset.hint ? ` [${e.dataset.hint}]` : ''}${(e as HTMLButtonElement).disabled ? ' (off)' : ''}`))
  const pick = (label: string) => {
    act(() => more().click())
    const item = [...(menu()?.querySelectorAll<HTMLButtonElement>('.ctx-menu__item') ?? [])].find((b) => b.textContent === label)
    expect(item, label).toBeDefined()
    act(() => item?.click())
  }

  it('ONE observer per layer, on the title; a wide layer keeps the full head; a drag across the edge flips the fold twice, no more', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const page = top()
    expect(observers.filter((o) => o.watched.includes(titleEl(page)))).toHaveLength(1)
    expect(observers.filter((o) => o.watched.some((w) => page.contains(w)))).toHaveLength(1)
    // Wide: 700 px, 410 px of buttons: the title has 290 px. The head is as before.
    layout(700, 410)
    expect(compact()).toBe(false)
    // A drag from 800 px down to 260 px and back: the fold flips at the edge (410 + 96 px) and back, two writes in all.
    const flips: string[] = []
    const watch = new MutationObserver((records) => records.forEach((r) => flips.push(r.oldValue === null ? 'folded' : 'full')))
    watch.observe(head(), { attributes: true, attributeFilter: ['data-compact'], attributeOldValue: true })
    for (let w = 800; w >= 260; w -= 10) layout(w, 410)
    expect(compact()).toBe(true)
    for (let w = 260; w <= 800; w += 10) layout(w, 410)
    await Promise.resolve()
    watch.disconnect()
    expect(flips).toEqual(['folded', 'full'])
    expect(compact()).toBe(false)
  })

  it('Tile › Three at 1,091 px: each 348 px layer folds; the title and × stay out of the fold, the rest goes in; ⋯ shows only when folded (CSS)', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    // The head needed 499 px in the app (the Read only chip in it); the layer gives it 346.
    layout(346, 499)
    expect(compact()).toBe(true)
    const h = head()
    const fold = h.querySelector('.explore__fold') as HTMLElement
    expect(fold).not.toBeNull()
    // Always shown: the title and ×, outside the fold.
    expect(fold.contains(titleEl())).toBe(false)
    const close = h.querySelector('[aria-label="Close this layer"]') as HTMLElement
    expect(close).not.toBeNull()
    expect(fold.contains(close)).toBe(false)
    // In the fold: ‹ n/m ›, Edit and ↗ (the window's parts).
    for (const sel of ['.explore__steps', '[aria-label="Open in a tab"]']) expect(fold.querySelector(sel), sel).not.toBeNull()
    expect([...fold.querySelectorAll('.explore__button')].some((b) => b.textContent?.startsWith('Edit'))).toBe(true)
    // YAZ-5974: the page's controls are no part of the head: they stay on the title row, never in ⋯.
    for (const sel of ['.document-zoom', '.fold-all__trigger', '.page-settings__trigger']) {
      expect(h.querySelector(sel), sel).toBeNull()
      expect(top().querySelector(`.explore__body--read .page-header__controls ${sel}`), sel).not.toBeNull()
    }
    // ⋯ just before ×.
    expect(more().nextElementSibling).toBe(close)
  })

  it('⋯ in a folded page head: Previous / Next result, Edit / Done, Open in a tab (no zoom rows, no Collapse all: YAZ-5974); each one works', async () => {
    const TITLE_PATH: Record<string, string> = { Alpha: '/v/alpha.md', Beta: '/v/beta.md', 'conjecture (vocab)': '/v/conjecture.md' }
    await mount()
    await typeQuery('a')
    const paths = rows().map((t) => TITLE_PATH[t])
    await openResult()
    layout(346, 410)
    expect(compact()).toBe(true)
    act(() => more().click())
    expect(more().getAttribute('aria-expanded')).toBe('true')
    expect(items()).toEqual([
      '# Result 1/3',
      'Previous result [←] (off)',
      'Next result [→]',
      'Edit [E]',
      'Open in a tab [⌘↵]',
    ])
    // Esc closes the menu only: the layer stays.
    key(document.activeElement as Element, { key: 'Escape' })
    expect(menu()).toBeNull()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
    // Next result: the same layer steps.
    pick('Next result')
    await flush()
    await flush()
    expect(readFile).toHaveBeenLastCalledWith(paths[1])
    expect(top().querySelector('.explore__count')?.textContent).toBe('2/3')
    // Edit, then Done.
    pick('Edit')
    await flush()
    expect(top().querySelector('.explore__body--edit')).not.toBeNull()
    act(() => more().click())
    expect(items()).toContain('Done [esc]')
    expect(items().some((i) => i.startsWith('Zoom') || i.includes('Collapse'))).toBe(false)
    act(() => more().click())
    pick('Done')
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    // Open in a tab: as ↗.
    pick('Open in a tab')
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith(paths[1])
  })

  it('YAZ-4986: a page ID stays in the narrowest head (Yaseen: "esp i need to see the id please"); Copy ID is in ⋯ too', async () => {
    const withIds = createWikilinkResolveSource()
    withIds.update(() => null, RECORDS, [], true)
    props.vaultOf = () => ({ root: '/v', wikilinks: withIds, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly })
    props.requestLayer = { kind: 'page', path: '/v/alpha.md' }
    props.vaults = [{ ...vaults[0], idsInTitle: () => true }]
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await mount()
    layout(300, 420)
    expect(compact()).toBe(true)
    const id = head().querySelector<HTMLElement>('.explore__id')
    expect(id?.textContent).toBe('EMB-1')
    expect(id?.hasAttribute('data-folded')).toBe(false)
    expect(id?.hasAttribute('data-fold-part')).toBe(false)
    act(() => more().click())
    expect(items()).toContain('Copy ID [EMB-1]')
    act(() => [...(menu()?.querySelectorAll<HTMLButtonElement>('.ctx-menu__item') ?? [])].find((b) => b.textContent === 'Copy ID')?.click())
    await flush()
    expect(writeText).toHaveBeenCalledExactlyOnceWith('EMB-1')
    expect(props.onNotice).toHaveBeenCalledWith('Copied: EMB-1')
  })

  it('a Read only vault: "Allow edits…" in ⋯ opens the chip\'s own box; a choice edits; ⋯ then has Lock now', async () => {
    props = { ...props, vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly: true }) }
    await mount()
    await typeQuery('alp')
    await openResult()
    layout(346, 499)
    act(() => more().click())
    expect(items()).toContain('Allow edits…')
    expect(items()).toContain('Edit [E]')
    act(() => more().click())
    pick('Allow edits…')
    const ask = head().querySelector('.read-only-chip__ask')
    expect(ask).not.toBeNull()
    act(() => [...(ask?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === 'Allow edits for 1 minute')?.click())
    await flush()
    expect(top().querySelector('.explore__body--edit')).not.toBeNull()
    act(() => more().click())
    expect(items().find((i) => i.startsWith('Lock now'))).toMatch(/^Lock now \[Editing · [01]:\d\d\]$/)
    act(() => more().click())
    pick('Lock now')
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
  })

  it('Tab passes over a part that CSS hides (⋯ of a full head, the folded parts): it never sticks on it', async () => {
    const proto = HTMLElement.prototype as unknown as { checkVisibility?: () => boolean }
    const was = proto.checkVisibility
    // A full head: ⋯ is `display: none` in the app.
    proto.checkVisibility = function (this: HTMLElement) {
      return !this.classList.contains('explore__more')
    }
    try {
      await mount()
      await typeQuery('alp')
      await openResult()
      ;(head().querySelector('[aria-label="Open in a tab"]') as HTMLElement).focus()
      key(document.activeElement as Element, { key: 'Tab' })
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Close this layer')
    } finally {
      proto.checkVisibility = was
    }
  })

  it('YAZ-4986: the parts leave ONE BY ONE as the layer narrows, least important first: ‹ › , ↗, the chip\'s word, the chip, Edit last (the page controls are on the title row, YAZ-5974)', async () => {
    props = { ...props, vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly: true }) }
    await mount()
    await typeQuery('alp')
    await openResult()
    // Four parts (‹ ›, chip with its word, Edit, ↗): 40 px each, the word 30 more; 120 px the rest.
    const rest = 120 + 4 * PART + WORD
    const full = rest + TITLE_ROOM
    layout(full, rest)
    expect(folded()).toEqual([])
    expect(compact()).toBe(false)
    // Each step narrower by one part's width (and ⋯'s, once) folds exactly the next part in the order.
    const seen: string[][] = []
    for (const w of [full - 1, full - PART - 1 + MORE, full - 2 * PART - 1 + MORE, full - 2 * PART - WORD - 1 + MORE, full - 3 * PART - WORD - 1 + MORE]) {
      layout(w, rest)
      seen.push(folded())
    }
    expect(seen.map((f) => f.join(' '))).toEqual([
      'steps',
      'steps open',
      'steps chip-word open',
      'steps chip chip-word open',
      'steps chip chip-word edit open',
    ])
    // The chip's lock stays alone before the chip goes: its word folded, the chip still shown.
    layout(full - 2 * PART - 1 + MORE, rest)
    expect(head().querySelector('[data-fold-part="chip"]')?.hasAttribute('data-folded')).toBe(false)
    expect(head().querySelector('.read-only-chip__button > span')?.hasAttribute('data-folded')).toBe(true)
    // ⋯ shows from the first fold, and still holds every action.
    expect(compact()).toBe(true)
    act(() => more().click())
    expect(items()).toEqual(expect.arrayContaining(['Edit [E]', 'Open in a tab [⌘↵]', 'Allow edits…']))
    act(() => more().click())
    // Wide again: everything back, in one step.
    layout(full + 50, rest)
    expect(folded()).toEqual([])
    expect(compact()).toBe(false)
  })

  it('YAZ-4964 round 2, item 1: the card window\'s ⋯ is there at every width (its own rows: review, history, Copy card ID); a page\'s ⋯ only when folded', async () => {
    const PAGE = '/v/cards.md'
    readFile.mockImplementation(async (path) => ({ path, content: '# Cards\n\n```card\nQ\n```\n<!-- card: WIKI-9 -->\n', mtime: 1, size: 1 }))
    const source = createWikilinkResolveSource()
    source.update(() => null, [rec(PAGE, 'Cards', { mtime: 1 })], [], true)
    props.vaultOf = () => ({ root: '/v', wikilinks: source, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly })
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    layout(700, 200)
    expect(compact()).toBe(false)
    expect(more().classList.contains('explore__more--always')).toBe(true)
  })

  it('YAZ-4986: a card layer keeps its card ID; ↗ folds into ⋯', async () => {
    const PAGE = '/v/cards.md'
    readFile.mockImplementation(async (path) => ({ path, content: '# Cards\n\n```card\nCapital of {{France}}\n---\n{{Paris}}\n```\n<!-- card: WIKI-9 -->\n', mtime: 1, size: 1 }))
    const source = createWikilinkResolveSource()
    source.update(() => null, [rec(PAGE, 'Cards', { mtime: 1 })], [], true)
    props.vaultOf = () => ({ root: '/v', wikilinks: source, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly })
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    layout(200, 260)
    expect(folded()).toEqual(['open'])
    expect(compact()).toBe(true)
    const id = head().querySelector<HTMLElement>('.card__id')
    expect(id?.textContent).toContain('WIKI-9')
    expect(id?.closest('[data-folded]')).toBeNull()
  })

  it('a board layer folds too: ⋯ has Previous / Next result and Open in a tab', async () => {
    const SKETCH = '/v/alpha-sketch.excalidraw'
    props = { ...props, nameOf: (p) => p.slice(p.lastIndexOf('/') + 1).replace(/\.(md|excalidraw|drawio)$/, ''), vaults: [{ ...vaults[0], files: [SKETCH] }] }
    await mount()
    await typeQuery('sketch')
    await openResult()
    expect(top().dataset.kind).toBe('board')
    expect(observers.filter((o) => o.watched.includes(titleEl()))).toHaveLength(1)
    layout(220, 260)
    expect(compact()).toBe(true)
    act(() => more().click())
    expect(items()).toEqual(['# Result 1/1', 'Previous result [←] (off)', 'Next result [→] (off)', 'Open in a tab [⌘↵]'])
    act(() => more().click())
    pick('Open in a tab')
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith(SKETCH)
  })
})

/**
 * The card window (YAZ-4962, D13): a `card` layer reads ONE card of its page — by ID, or by its place before it has
 * one — and shows it read-only, its strip, and "Reviews (n)" with a delete on each row. It reads the page again when the
 * index has a new version of it, so an answer or a delete elsewhere shows at once.
 */
describe('the card window (YAZ-4962)', () => {
  const PAGE = '/v/cards.md'
  const page = (line: string) => `# Cards\n\n\`\`\`card\nCapital of {{France}}\n---\n{{Paris}}\n\`\`\`\n${line}\n`
  const files: Record<string, string> = {}
  const deleteReview = vi.fn(async () => {})
  const SETTINGS = { ...DEFAULT_REVIEW_SETTINGS }
  let source: ReturnType<typeof createWikilinkResolveSource>
  const feed = (mtime: number) => act(() => source.update(() => null, [rec(PAGE, 'Cards', { mtime })], [], true))

  beforeEach(() => {
    files[PAGE] = page('<!-- card: WIKI-9 -->')
    readFile.mockImplementation(async (path) => (files[path] === undefined ? Promise.reject(new Error('gone')) : { path, content: files[path], mtime: 1, size: 1 }))
    deleteReview.mockClear()
    source = createWikilinkResolveSource()
    source.update(() => null, [rec(PAGE, 'Cards', { mtime: 1 })], [], true)
    props.vaultOf = () => ({ root: '/v', wikilinks: source, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, review: { settings: SETTINGS, deleteReview } })
  })
  const strip = () => [...top().querySelectorAll('.card-strip > *')].map((e) => e.textContent)
  const menuRow = (words: string) => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((b) => b.textContent === words)
  /**
   * A click-twice row of the ⋯ (YAZ-5966): the first click turns `label` into `words` and writes nothing; the second
   * click on the same row runs it.
   */
  const twice = async (label: string, words: string) => {
    act(() => top().querySelector<HTMLButtonElement>('.explore__more')!.click())
    const row = menuRow(label)
    expect(row, label).toBeDefined()
    const before = files[PAGE]
    act(() => row!.click())
    await flush()
    const armed = menuRow(words)
    expect(armed, words).toBeDefined()
    expect(files[PAGE]).toBe(before)
    act(() => armed!.click())
    await flush()
    await flush()
  }
  /** The Reviews table, opened first (it starts closed: the strip says the state). */
  const tableRows = () => {
    const header = top().querySelector<HTMLButtonElement>('.card-reviews .backlinks__header')!
    if (header.getAttribute('aria-expanded') === 'false') act(() => header.click())
    return [...top().querySelectorAll('.card-reviews__table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent))
  }
  const factText = (i: number) => top().querySelectorAll('.card-strip > *')[i]

  it('opens from the ask with the card: the grey ID first in the head, the title in the card`s band (YAZ-5308 A3), everything shown; a new card says "New", and its table has only the review to come', async () => {
    files[PAGE] = page('<!-- card: WIKI-9, title "Capital of France" -->')
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['card'])
    expect(top().querySelector('.explore__body--card .card > .card-band')?.textContent).toBe('Capital of France')
    expect(top().querySelector('.explore__head')?.textContent).not.toContain('Capital of France')
    expect(top().querySelector('.explore__head .card__id')?.textContent).toBe('WIKI-9')
    expect(top().querySelector('.card-band__label')).toBeNull()
    expect(top().querySelectorAll('.card__side')).toHaveLength(2)
    expect([...top().querySelectorAll('.card__hidden')].map((s) => s.textContent)).toEqual(['France', 'Paris'])
    expect(top().querySelector('.card__blank')).toBeNull()
    expect(strip()).toEqual(['cards', 'New'])
    expect(top().querySelector('.card-reviews .backlinks__title')?.textContent).toBe('0 Reviews')
    expect(top().querySelector('.card-reviews__table')).toBeNull()
    expect(tableRows()).toEqual([['Due today']])
  })

  it('YAZ-5164 part 3, YAZ-5308 A3: the band`s title is the page title`s own component; the card`s text never shows it; a click renames the card on its card line (YAZ-5308)', async () => {
    files[PAGE] = `# Cards\n\n\`\`\`card\nWhich city?\n---\n{{Paris}}\n\`\`\`\n<!-- card: WIKI-9, title "Capital of France" -->\n`
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const heading = top().querySelector<HTMLElement>('.card-band .page-title__text')!
    expect(heading.textContent).toBe('Capital of France')
    expect(top().querySelector('.explore__body .card__body')?.textContent).not.toContain('Capital of France')
    expect(top().querySelector('.card__side')?.textContent?.trim()).toBe('Which city?')
    act(() => heading.click())
    const field = top().querySelector<HTMLTextAreaElement>('.card-band .page-title__input')!
    writeFile.mockClear()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'France')
      field.blur()
    })
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalled())
    expect(writeFile.mock.calls[0][0].content).toContain('```card\nWhich city?\n---\n{{Paris}}\n```\n<!-- card: WIKI-9, title "France" -->')
  })

  it('a card with reviews: the strip says the last answer, the next review and the recall chance in one line of words (YAZ-5032), with one (i); the table has Yaseen\'s columns; each row deletes its review', async () => {
    files[PAGE] = page('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good, 2026-01-10T09:00:00.000Z again, 2026-01-11T09:00:00.000Z good -->')
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const facts = strip()
    expect(facts[0]).toBe('cards')
    // Overdue (the reviews are from January; FSRS days only, YAZ-5702: the ✓ after a ✕ waits 3 days, to Jan 14): the date and how long ago, in red.
    expect(facts[1]).toMatch(/^Due \d+ days ago \(Jan 14, 2026\) · \d+% chance you remember it$/)
    expect(factText(1).querySelector('.card-strip__next')?.hasAttribute('data-overdue')).toBe(true)
    // The (i) is the app's own tip (YAZ-5032 round 2): its one svg; a click shows the words.
    expect(factText(1).querySelectorAll('svg')).toHaveLength(1)
    act(() => factText(1).querySelector<HTMLButtonElement>('.card-strip__info .info-tip__button')!.click())
    expect(document.querySelector('.info-tip__box')?.textContent).toMatch(/^How likely you are to remember this card today\./)
    expect(top().querySelector('.card-reviews .backlinks__title')?.textContent).toBe('3 Reviews')
    const rows = tableRows()
    expect([...top().querySelectorAll('.card-reviews__table th')].map((th) => th.textContent)).toEqual(['Reviewed on', 'Answer', 'Gap', 'Time', 'Next due', ''])
    expect(rows.slice(0, 3)).toEqual([
      ['Jan 2, 2026', 'Remembered', '', '—'],
      ['Jan 10, 2026', 'Forgot', '8 days', '—'],
      ['Jan 11, 2026', 'Remembered', '1 day', '—'],
    ])
    // YAZ-5381: the last line, due on the left, the chance on the right.
    expect(top().querySelector('.card-reviews__next .card-reviews__due')?.textContent).toMatch(/^Due \d+ days ago \(Jan 14, 2026\)$/)
    expect(top().querySelector('.card-reviews__next .card-reviews__chance')?.textContent).toMatch(/^\d+% chance you remember it$/)
    const deletes = top().querySelectorAll<HTMLButtonElement>('.card-reviews__table .card-reviews__delete')
    expect(deletes).toHaveLength(3)
    act(() => deletes[1].click())
    // Round 2: the bin asks first; Esc closes the ask, not the card window under it.
    expect(deleteReview).not.toHaveBeenCalled()
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('.confirm')).toBeNull()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['card'])
    act(() => deletes[1].click())
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.confirm button')].find((b) => b.textContent === 'Remove review')!.click())
    expect(deleteReview).toHaveBeenCalledExactlyOnceWith(PAGE, 'WIKI-9', { at: '2026-01-10T09:00:00.000Z', rating: 'again' })
  })

  it('D13: the ⋯ menu turns review off and on and resets the history, through the card line of the file', async () => {
    files[PAGE] = page('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->')
    writeFile.mockImplementation(async ({ path, content }) => {
      files[path] = content
      return { path, mtime: 2, size: content.length }
    })
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const pick = async (label: string) => {
      act(() => top().querySelector<HTMLButtonElement>('.explore__more')!.click())
      const item = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((b) => b.textContent === label)
      expect(item, label).toBeDefined()
      act(() => item!.click())
      await flush()
      await flush()
    }
    // YAZ-5966: Archive card runs on a second click; the first says "Click again to archive" and writes nothing.
    await twice('Archive card', 'Click again to archive')
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, off, 2026-01-02T09:00:00.000Z good -->')
    expect(strip()).toContain('Archived')
    // Round 2: Unarchive card too.
    await twice('Unarchive card', 'Click again to unarchive')
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->')
    expect(strip()).not.toContain('Archived')
    // YAZ-5376: the last row, alone, and it asks by typing first.
    act(() => top().querySelector<HTMLButtonElement>('.explore__more')!.click())
    expect([...document.querySelectorAll('.ctx-menu__item')].at(-1)?.textContent).toBe('Reset history')
    act(() => top().querySelector<HTMLButtonElement>('.explore__more')!.click())
    await pick('Reset history')
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->')
    await confirmResetHistory()
    await flush()
    expect(files[PAGE]).toContain('<!-- card: WIKI-9 -->\n')
  })

  it('YAZ-4999: ⋯ Move to Up next writes `next` and shows the chip "Up next"; its × removes the mark', async () => {
    files[PAGE] = page('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->')
    writeFile.mockImplementation(async ({ path, content }) => {
      files[path] = content
      return { path, mtime: 2, size: content.length }
    })
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const chip = () => top().querySelector<HTMLElement>('.explore__head .card__next')
    expect(chip()).toBeNull()
    // YAZ-5966: two clicks.
    await twice('Move to Up next', 'Click again to move to Up next')
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, next, 2026-01-02T09:00:00.000Z good -->')
    expect(chip()?.textContent).toBe('Up next×')
    act(() => chip()!.querySelector<HTMLButtonElement>('[aria-label="Remove from Up next"]')!.click())
    await flush()
    await flush()
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->')
    expect(chip()).toBeNull()
  })

  it('YAZ-5030, YAZ-5382: the strip`s "Linked mentions n" lists the pages that link to the card, live with the index; a click opens the page on top', async () => {
    const cardRec = rec(PAGE, 'Cards', { mtime: 1, cards: [{ id: 'WIKI-9', off: false, next: false, reviews: [], title: 'Capital of France' }] })
    const linker = rec('/v/geo.md', 'Geography', { links: ['wiki-9'] })
    const other = rec('/v/other.md', 'Other', { links: ['WIKI-10', 'Cards'] })
    source.update(() => null, [cardRec, linker, other], [], true, ['WIKI'])
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const part = () => top().querySelector<HTMLButtonElement>('.card-reviews__toggle[data-part="links"]')!
    expect(part().textContent).toBe('Linked mentions1')
    // A part opens on a click (one at a time): each linking page by its title.
    act(() => part().click())
    const section = () => top().querySelector<HTMLElement>('.card-backlinks__list')!
    expect([...section().querySelectorAll('.card-backlinks__name')].map((b) => b.textContent)).toEqual(['Geography'])
    // A new snapshot: another page links to the card too.
    act(() => source.update(() => null, [cardRec, linker, rec('/v/other.md', 'Other', { links: ['WIKI-9|the capital'] })], [], true, ['WIKI']))
    expect([...section().querySelectorAll('.card-backlinks__name')].map((b) => b.textContent)).toEqual(['Geography', 'Other'])
    expect(part().textContent).toBe('Linked mentions2')
    act(() => section().querySelector<HTMLButtonElement>('.card-backlinks__page')!.click())
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['card', 'page'])
  })

  it('YAZ-5030, YAZ-5696: ⋯ Title in review › Never (on a second click, YAZ-5966) writes `notitle`; the head then says "Hidden in review"', async () => {
    files[PAGE] = page('<!-- card: WIKI-9, title "Capital of France" -->')
    writeFile.mockImplementation(async ({ path, content }) => {
      files[path] = content
      return { path, mtime: 2, size: content.length }
    })
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const mark = () => top().querySelector('.explore__head .card__notitle')
    expect(mark()).toBeNull()
    act(() => top().querySelector<HTMLButtonElement>('.explore__more')!.click())
    const parent = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')].find((b) => b.textContent === 'Title in review')!
    expect(parent.dataset.hint).toBe('Default')
    act(() => parent.click())
    await vi.waitFor(() => expect(document.querySelector('.ctx-menu__sub')).not.toBeNull())
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu__sub .ctx-menu__item')].find((b) => b.textContent === 'Never')!.click())
    // YAZ-5966: the first click says "Click again to never show the title" and writes nothing; the second runs it.
    await flush()
    expect(files[PAGE]).not.toContain('notitle')
    const armed = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu__sub .ctx-menu__item')].find((b) => b.textContent === 'Click again to never show the title')
    expect(armed).toBeDefined()
    act(() => armed!.click())
    await flush()
    await flush()
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, title "Capital of France", notitle -->')
    expect(mark()?.textContent).toBe('Hidden in review')
    // The window shows the title either way.
    expect(top().querySelector('.explore__body--card .card > .card-band')?.textContent).toBe('Capital of France')
  })

  it('YAZ-5097: ⋯ Fix later writes `fix`; the head then says "To fix"; Remove Fix later takes it off', async () => {
    files[PAGE] = page('<!-- card: WIKI-9 -->')
    writeFile.mockImplementation(async ({ path, content }) => {
      files[path] = content
      return { path, mtime: 2, size: content.length }
    })
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    const mark = () => top().querySelector('.explore__head .card__fix')
    expect(mark()).toBeNull()
    // YAZ-5966 round 2: Fix later and Remove Fix later run on a second click.
    await twice('Fix later', 'Click again to mark Fix later')
    expect(files[PAGE]).toContain('<!-- card: WIKI-9, fix -->')
    expect(mark()?.textContent).toBe('To fix')
    await twice('Remove Fix later', 'Click again to remove Fix later')
    expect(files[PAGE]).toContain('<!-- card: WIKI-9 -->')
    expect(mark()).toBeNull()
  })

  it('stays live: a new version of the page in the index reads the card again (an answer in the Inbox shows here)', async () => {
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-9', index: 0 }
    await mount()
    await flush()
    expect(strip()).toEqual(['cards', 'New'])
    files[PAGE] = page('<!-- card: WIKI-9, 2026-01-02T09:00:00.000Z good -->')
    // The same version: no read.
    readFile.mockClear()
    feed(1)
    await flush()
    expect(readFile).not.toHaveBeenCalled()
    feed(2)
    await flush()
    await flush()
    expect(factText(1).textContent).toMatch(/^Due /)
    expect(tableRows()).toHaveLength(2)
  })

  it('a card with no ID yet opens by its place; the strip\'s page name opens the page on top, landed on the card; ⌘↵ opens the page in a tab', async () => {
    files[PAGE] = page('<!-- card: title "Capital of France" -->')
    props.requestLayer = { kind: 'card', path: PAGE, cardId: null, index: 0 }
    await mount()
    await flush()
    expect(top().querySelector('.explore__body--card .card > .card-band')?.textContent).toBe('Capital of France')
    expect(top().querySelector('.card__id')).toBeNull()
    act(() => top().querySelector<HTMLButtonElement>('.card-strip__page')?.click())
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['card', 'page'])
    expect(top().querySelector('.explore__title')?.textContent).toBe('cards')
    escape()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['card'])
    key(document.activeElement ?? top(), { key: 'Enter', metaKey: true })
    expect(props.openInTab).toHaveBeenCalledExactlyOnceWith(PAGE)
  })

  it('a card that is gone says so', async () => {
    props.requestLayer = { kind: 'card', path: PAGE, cardId: 'WIKI-404', index: 0 }
    await mount()
    await flush()
    expect(top().querySelector('.editor-msg')?.textContent).toBe('This card is no longer there')
  })
})

describe('YAZ-5145: the Inbox\'s O and E open Explore\'s own page layer', () => {
  const PAGE = '/v/cards.md'
  it('O: the page layer, reading (no card window); ⌘↵ while reading goes back to the Inbox (YAZ-5009), and Esc does too', async () => {
    props.requestLayer = { kind: 'page', path: PAGE, fromInbox: true }
    await mount()
    await flush()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['page'])
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    key(document.activeElement ?? top(), { key: 'Enter', metaKey: true })
    expect(props.onClose).toHaveBeenCalledOnce()
    expect(props.openInTab).not.toHaveBeenCalled()
    act(() => root?.unmount())
    root = null
    el.remove()
    vi.mocked(props.onClose).mockClear()
    await mount()
    await flush()
    escape()
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('E: the same layer in edit at once, as Explore\'s own E; Esc goes back to reading, then ⌘↵ back to the Inbox', async () => {
    props.requestLayer = { kind: 'page', path: PAGE, edit: true, fromInbox: true }
    await mount()
    await flush()
    expect(top().querySelector(`.explore__body--edit [data-editor="${PAGE}"]`)).not.toBeNull()
    key(top().querySelector('[data-editor]') as Element, { key: 'Escape' })
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    key(document.activeElement ?? top(), { key: 'Enter', metaKey: true })
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('E in a Read only vault: the layer reads and asks "Allow edits?", as Explore\'s own E there; a choice edits', async () => {
    props = { ...props, vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly: true }) }
    props.requestLayer = { kind: 'page', path: PAGE, edit: true, fromInbox: true }
    await mount()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    const ask = top().querySelector('.read-only-chip__ask')
    expect(ask?.querySelector('p')?.textContent).toBe('Allow edits?')
    act(() => [...ask!.querySelectorAll('button')].find((b) => b.textContent === 'Allow edits for 1 minute')!.click())
    await flush()
    expect(top().querySelector(`.explore__body--edit [data-editor="${PAGE}"]`)).not.toBeNull()
  })

  it.each([false, true])('round 2: E on a card FILE goes straight into its Edit card (read only %s: after "Allow edits?", with no second E; nothing before)', async (readOnly) => {
    const editCard = vi.fn()
    // The index says the file is a card file (round 3: the layer's own rule, not a flag of the Inbox's).
    const index = createWikilinkResolveSource()
    index.update(null, [rec(PAGE, 'Cards', { kind: 'card' })])
    props = {
      ...props,
      vaultOf: () => ({ root: '/v', wikilinks: index, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly }),
      // The card file view in the edit layer: its own Edit card button.
      renderEditor: (path): ReactNode => (
        <div className="editor" data-editor={path}>
          <button type="button" data-card-file-edit onClick={editCard} />
        </div>
      ),
    }
    props.requestLayer = { kind: 'page', path: PAGE, edit: true, fromInbox: true }
    await mount()
    const wait = async () => {
      for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
    }
    await wait()
    if (readOnly) {
      expect(editCard).not.toHaveBeenCalled()
      const ask = top().querySelector('.read-only-chip__ask')!
      act(() => [...ask.querySelectorAll('button')].find((b) => b.textContent === 'Allow edits for 1 minute')!.click())
      await wait()
    }
    expect(editCard).toHaveBeenCalledOnce()
  })

  it('round 2: E on a card file in a Read only vault, then Cancel: no edit, no Edit card', async () => {
    const editCard = vi.fn()
    props = {
      ...props,
      vaultOf: () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly: true }),
      renderEditor: (path): ReactNode => (
        <div className="editor" data-editor={path}>
          <button type="button" data-card-file-edit onClick={editCard} />
        </div>
      ),
    }
    props.requestLayer = { kind: 'page', path: PAGE, edit: true, editCard: true, fromInbox: true }
    await mount()
    await flush()
    const ask = top().querySelector('.read-only-chip__ask')!
    act(() => [...ask.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click())
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    expect(editCard).not.toHaveBeenCalled()
  })

  /**
   * YAZ-5307: Settings › Cards › Inbox: O opens the page at. The top asks for the page alone (YAZ-5022: no landing);
   * The card asks with the card's ID and index, and the layer lands on that card with the one landing (`landOn`, YAZ-5164), as
   * E and a card row of search do. In a page not open yet, and in one open already (its layer under this one, and a
   * tab's card that watches for landings, `watchCardLanding`: the tab's card does not take this landing).
   */
  describe('YAZ-5307: O, by Settings › Cards › Inbox: O opens the page at', () => {
    const O = (openAt: 'top' | 'card'): ExploreRequest => ({ kind: 'page', path: PAGE, fromInbox: true, ...(openAt === 'card' && { card: { id: 'WIKI-2', index: 1 } }) })
    /** The top read layer's page as the card view draws it: two cards. */
    const drawCards = () => drawPageCards(crepes[crepes.length - 1].opts.root, ['WIKI-1', 'WIKI-2'])
    const settle = async () => {
      for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
    }
    beforeEach(() => landed.mockClear())

    it.each(['top', 'card'] as const)('the page not open yet, "%s"', async (openAt) => {
      props.requestLayer = O(openAt)
      await mount()
      await flush()
      expect(layers().map((l) => l.dataset.kind)).toEqual(['page'])
      expect(top().querySelector('.explore__body--edit')).toBeNull()
      const cards = drawCards()
      await settle()
      expect(landed.mock.calls.map(([target]) => target)).toEqual(openAt === 'card' ? [cards[1]] : [])
    })

    it.each(['top', 'card'] as const)('the page open already (a layer of it under this one, and a tab whose card watches for landings), "%s"', async (openAt) => {
      const tabCard = vi.fn(() => false)
      const unwatch = watchCardLanding(tabCard)
      props.requestLayer = O('top')
      await mount()
      await flush()
      const under = drawCards()
      await settle()
      expect(landed).not.toHaveBeenCalled()
      props.requestLayer = O(openAt)
      render(2)
      await flush()
      await flush()
      expect(live().map((l) => l.dataset.kind)).toEqual(['page', 'page'])
      const cards = drawCards()
      await settle()
      expect(landed.mock.calls.map(([target]) => target)).toEqual(openAt === 'card' ? [cards[1]] : [])
      expect(landed.mock.calls.flat()).not.toContain(under[1])
      // The landing is the layer's own: no ask goes out to the cards of the open tab.
      expect(tabCard).not.toHaveBeenCalled()
      unwatch()
    })
  })

  it('E on a card in a page: the layer edits, landed on the card, and that card opens in Edit card (one time)', async () => {
    const edit = vi.fn()
    props = {
      ...props,
      renderEditor: (path): ReactNode => (
        <div className="editor" data-editor={path}>
          <div className="card" data-page-card="" data-card-id="WIKI-1" ref={(c) => void (c !== null && fakeCards.set(c, { view: { editable: true }, edit: () => {} }))} />
          <div className="card" data-page-card="" data-card-id="WIKI-2" ref={(c) => void (c !== null && fakeCards.set(c, { view: { editable: true }, edit }))} />
        </div>
      ),
    }
    props.requestLayer = { kind: 'page', path: PAGE, edit: true, card: { id: 'WIKI-2', index: 1 }, editCard: true, fromInbox: true }
    await mount()
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
    expect(edit).toHaveBeenCalledOnce()
  })

  /**
   * Round 3 (Q38, Yaseen: "if you're opening a card file. Then it makes sense that if you're editing, you're going to
   * edit the card"; the Decision: "E edits the thing you're looking at, in one press"). After "Allow edits?" the action
   * that asked goes on: no second E. A card file: its Edit card. A page, cards or not: the page, never a card.
   */
  describe('round 3: E edits the thing you look at, in one press', () => {
    const CARD_FILE = '/v/the-four-agreements.md'
    const CARD_TEXT = '---\nkind: card\n---\n\nBe impeccable with your word.\n'
    const lockedVault = () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly: true })
    const settle = async () => {
      for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
    }
    const allow = () => act(() => [...top().querySelectorAll<HTMLButtonElement>('.read-only-chip__ask button')].find((b) => b.textContent === 'Allow edits for 1 minute')!.click())
    const pressE = () => key(document.activeElement ?? top(), { key: 'e' })
    /** The card file view's own Edit card button, and the first card of a page. */
    let fileEditCard: Mock
    let pageCardEdit: Mock
    /** The page's "Move to its own file" (Yaseen's flow): the editor opens the new card file through the layer's link door. */
    const moveToOwnFile = () => act(() => top().querySelector<HTMLButtonElement>('[data-move-card]')!.click())
    beforeEach(() => {
      fileEditCard = vi.fn()
      pageCardEdit = vi.fn()
      const read = readFile.getMockImplementation()!
      readFile.mockImplementation(async (path) => (path === CARD_FILE ? { path, content: CARD_TEXT, mtime: 1, size: 1 } : read(path)))
      props.renderEditor = (path, openLink): ReactNode =>
        path === CARD_FILE ? (
          <div className="editor" data-editor={path}>
            <button type="button" data-card-file-edit onClick={fileEditCard} />
          </div>
        ) : (
          <div className="editor" data-editor={path}>
            <div className="card" data-page-card="" data-card-id="WIKI-1" ref={(c) => void (c !== null && fakeCards.set(c, { view: { editable: true }, edit: pageCardEdit }))} />
            <button type="button" data-move-card onClick={() => openLink(CARD_FILE)} />
          </div>
        )
    })

    /** The layer edits: its head says Done (YAZ-5164: a card file shows its own view in read and in edit, one card frame). */
    const layerEdits = () => [...top().querySelectorAll('.explore__head .explore__button')].some((b) => b.textContent?.startsWith('Done'))

    it.each([false, true])('Explore on a card file (read only %s): E is editing the card, in Edit card, with no second E', async (readOnly) => {
      if (readOnly) props.vaultOf = lockedVault
      props.requestLayer = { kind: 'page', path: CARD_FILE }
      await mount()
      await settle()
      // One card frame (YAZ-5164 Option A): reading, the layer shows the card file's own view, no reading render.
      expect(top().querySelector(`.explore__body--card-file [data-editor="${CARD_FILE}"]`)).not.toBeNull()
      expect(top().querySelector('.explore__body--read')).toBeNull()
      pressE()
      await flush()
      if (readOnly) {
        expect(layerEdits()).toBe(false)
        expect(fileEditCard).not.toHaveBeenCalled()
        allow()
      }
      await settle()
      expect(layerEdits()).toBe(true)
      expect(top().querySelector(`.explore__body--card-file [data-editor="${CARD_FILE}"]`)).not.toBeNull()
      expect(fileEditCard).toHaveBeenCalledOnce()
    })

    it('Explore on a card file, read only, then Cancel: no edit, no Edit card', async () => {
      props.vaultOf = lockedVault
      props.requestLayer = { kind: 'page', path: CARD_FILE }
      await mount()
      await settle()
      pressE()
      await flush()
      act(() => [...top().querySelectorAll<HTMLButtonElement>('.read-only-chip__ask button')].find((b) => b.textContent === 'Cancel')!.click())
      await settle()
      expect(layerEdits()).toBe(false)
      expect(fileEditCard).not.toHaveBeenCalled()
    })

    it('Explore on a page with cards, read only: E is editing the page, not a card', async () => {
      props.vaultOf = lockedVault
      props.requestLayer = { kind: 'page', path: PAGE }
      await mount()
      await settle()
      pressE()
      await flush()
      allow()
      await settle()
      expect(top().querySelector(`.explore__body--edit [data-editor="${PAGE}"]`)).not.toBeNull()
      expect(pageCardEdit).not.toHaveBeenCalled()
      expect(fileEditCard).not.toHaveBeenCalled()
    })

    it('the Inbox on a card in a page, read only: E is editing that card after "Allow edits?"', async () => {
      props.vaultOf = lockedVault
      props.requestLayer = { kind: 'page', path: PAGE, edit: true, card: { id: 'WIKI-1', index: 0 }, editCard: true, fromInbox: true }
      await mount()
      await settle()
      expect(pageCardEdit).not.toHaveBeenCalled()
      allow()
      await settle()
      expect(pageCardEdit).toHaveBeenCalledOnce()
    })

    it('Yaseen\'s flow, read only: a card in a page, Move to its own file, Explore opens the new card file, and ONE E (then Allow edits) is editing it', async () => {
      props.vaultOf = lockedVault
      props.requestLayer = { kind: 'page', path: PAGE }
      await mount()
      await settle()
      pressE()
      await flush()
      allow()
      await settle()
      // The index does not know the new file yet: the layer goes by the text it read.
      moveToOwnFile()
      await settle()
      expect(layerEdits()).toBe(false)
      // One card frame (YAZ-5164): the new card file reads in its own view.
      expect(top().querySelector(`.explore__body--card-file [data-editor="${CARD_FILE}"]`)).not.toBeNull()
      pressE()
      await flush()
      allow()
      await settle()
      expect(layerEdits()).toBe(true)
      expect(top().querySelector(`.explore__body--card-file [data-editor="${CARD_FILE}"]`)).not.toBeNull()
      expect(fileEditCard).toHaveBeenCalledOnce()
      expect(pageCardEdit).not.toHaveBeenCalled()
    })
  })
})

/**
 * YAZ-4990, the small version (Yaseen: "ok lets go with 1, the small version"): the search highlight stays on its page;
 * a page deleted outside the app says it is gone in its read layer; a read layer reads its page again when the index
 * says the page changed, with its scroll place and its folds.
 */
describe('YAZ-4990: Explore follows a page that changes', () => {
  const listeners: Array<(ev: import('@shared/types').WatchEvent) => void> = []
  const liveWatch: WatchSource = {
    subscribe: (l) => {
      listeners.push(l)
      return () => void listeners.splice(listeners.indexOf(l), 1)
    },
  }
  const emit = (ev: import('@shared/types').WatchEvent) => act(() => listeners.slice().forEach((l) => l(ev)))
  beforeEach(() => {
    listeners.length = 0
  })

  it('the highlight follows its PAGE: a row added above keeps it on that page; a page that leaves the rows leaves the highlight at its place', async () => {
    props = { ...props, vaults: [{ ...vaults[0], watch: liveWatch }] }
    await mount()
    await typeQuery('e')
    key(input(), { key: 'ArrowDown' })
    const active = () => top().querySelector('.search-results__row--active .explore__name')?.textContent
    const picked = active()
    expect(picked).toBeDefined()
    const at = rows().indexOf(picked!)
    // A new page ranks first: the rows move down by one, the highlight stays on its page.
    index.mockResolvedValue({ root: '/v', records: [rec('/v/e.md', 'e'), ...RECORDS], folders: [], generatedAt: 2, ids: false, size: 4 })
    emit({ type: 'add', path: '/v/e.md', mtime: 2 })
    await flush()
    await flush()
    expect(rows()[0]).toBe('e')
    expect(rows().indexOf(picked!)).toBe(at + 1)
    expect(active()).toBe(picked)
    // That page is deleted: the highlight stays at its place in the list.
    const place = rows().indexOf(picked!)
    index.mockResolvedValue({ root: '/v', records: [rec('/v/e.md', 'e'), ...RECORDS.filter((r) => r.title !== picked)], folders: [], generatedAt: 3, ids: false, size: 3 })
    // (`ready` reads at once: a second event this soon would wait for the burst's end.)
    emit({ type: 'ready', root: '/v' })
    await flush()
    await flush()
    expect(rows()).not.toContain(picked)
    expect(top().querySelectorAll('.search-results__row')[Math.min(place, rows().length - 1)]?.classList.contains('search-results__row--active')).toBe(true)
  })

  describe('a read layer', () => {
    let source: ReturnType<typeof createWikilinkResolveSource>
    const files: Record<string, string> = {}
    const feed = (records: IndexRecord[]) => act(() => source.update(() => null, records, [], true))
    beforeEach(() => {
      files['/v/alpha.md'] = '# Alpha\n\nfirst text\n'
      readFile.mockImplementation(async (path) => (files[path] === undefined ? Promise.reject(new Error('gone')) : { path, content: files[path], mtime: 1, size: 1 }))
      source = createWikilinkResolveSource()
      source.update(() => null, [rec('/v/alpha.md', 'Alpha', { mtime: 1, size: 10 }), rec('/v/beta.md', 'Beta', { mtime: 1 })], [], true)
      props = { ...props, vaultOf: () => ({ root: '/v', wikilinks: source, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly }), requestLayer: { kind: 'page', path: '/v/alpha.md' } }
    })
    const body = () => top().querySelector<HTMLElement>('.explore__body') as HTMLElement
    const shown = () => [...top().querySelectorAll('.explore__body--read .editor-mount .ProseMirror')].map((e) => e.textContent)

    it('reads its page again when the index says it changed: the new text, the scroll place and the folds stay; another page\'s change reads nothing', async () => {
      await mount()
      expect(shown()).toEqual(['# Alpha\n\nfirst text\n'])
      const first = crepes.at(-1)!
      // The reader folded a heading and a bullet, and scrolled down.
      act(() => {
        ;(first.opts.folding as { onCollapsedKeysChange: (k: string[]) => void }).onCollapsedKeysChange(['b:one'])
        ;(first.opts.headingFolding as { onCollapsedKeysChange: (k: string[]) => void }).onCollapsedKeysChange(['h:two'])
      })
      body().scrollTop = 420
      const reads = readFile.mock.calls.length
      // Another page changes: nothing is read.
      feed([rec('/v/alpha.md', 'Alpha', { mtime: 1, size: 10 }), rec('/v/beta.md', 'Beta', { mtime: 2 })])
      await flush()
      expect(readFile.mock.calls.length).toBe(reads)
      // This page changes (an agent, a sync, another tab): read again, shown in place.
      files['/v/alpha.md'] = '# Alpha\n\nsecond text\n'
      feed([rec('/v/alpha.md', 'Alpha', { mtime: 2, size: 11 }), rec('/v/beta.md', 'Beta', { mtime: 2 })])
      // The read waits a task (the index's burst), so wait for it, not for a count of microtasks.
      await vi.waitFor(() => expect(shown()).toEqual(['# Alpha\n\nsecond text\n']))
      expect(readFile.mock.calls.length).toBe(reads + 1)
      expect(first.destroy).toHaveBeenCalled()
      expect(body().scrollTop).toBe(420)
      const next = crepes.at(-1)!
      expect([...(next.opts.folding as { seedCollapsedKeys: () => Set<string> }).seedCollapsedKeys()]).toEqual(['b:one'])
      expect([...(next.opts.headingFolding as { seedCollapsedKeys: () => Set<string> }).seedCollapsedKeys()]).toEqual(['h:two'])
      // Never "loading" on the way: the title row's fold-all button stayed.
      expect(top().querySelector('.page-header__controls .fold-all__trigger')).not.toBeNull()
    })

    it('deleted outside the app: after a short wait it reads again, then says it is gone; a save through a temporary file does not', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await mount()
        // A tool saves through a temporary file: the page leaves the index, and is back before the wait ends.
        feed([rec('/v/beta.md', 'Beta')])
        files['/v/alpha.md'] = '# Alpha\n\nsaved by a tool\n'
        feed([rec('/v/alpha.md', 'Alpha', { mtime: 3, size: 12 }), rec('/v/beta.md', 'Beta')])
        act(() => void vi.advanceTimersByTime(400))
        await flush()
        await flush()
        expect(top().querySelector('.editor-msg')).toBeNull()
        expect(shown()).toEqual(['# Alpha\n\nsaved by a tool\n'])
        // Deleted for real: nothing yet, then after the wait the layer says so.
        delete files['/v/alpha.md']
        feed([rec('/v/beta.md', 'Beta')])
        await flush()
        expect(top().querySelector('.editor-msg')).toBeNull()
        act(() => void vi.advanceTimersByTime(300))
        await flush()
        await flush()
        expect(top().querySelector('.editor-msg')?.textContent).toMatch(/no longer there/)
      } finally {
        vi.useRealTimers()
      }
    })
  })
})

/**
 * YAZ-5164 part 1 (YAZ-5037 pick 3): while the vault's Cards are on (`cards` on its search vault, App's `useReviewOnRoots`,
 * the sidebar search's own source), a card INSIDE a page is its own Explore row: the card icon, its title, its page
 * quietly after it. Enter opens the page landed on that card (part 2: the table of contents' landing, `landOn`).
 */
describe('YAZ-5164: cards inside pages in Explore', () => {
  const GEO = '/v/geo.md'
  const GEO_CARDS = [
    { id: 'GEO-140', off: false, next: false, reviews: [], title: 'Capital of France' },
    { id: 'GEO-141', off: false, next: false, reviews: [], title: 'River of Paris' },
  ]
  beforeEach(() => {
    landed.mockClear()
    index.mockResolvedValue({ root: '/v', records: [...RECORDS, rec(GEO, 'Geography', { cards: GEO_CARDS })], folders: [], generatedAt: 1, ids: true, size: 4 })
  })
  const rowEls = () => [...top().querySelectorAll<HTMLElement>('.search-results__row')]

  it('Cards on: "river" lists the card as its own row, with the card icon and its page quietly; Enter opens the page landed on that card', async () => {
    props = { ...props, vaults: [{ ...vaults[0], cards: true }] }
    await mount()
    await typeQuery('river')
    expect(rows()).toEqual(['River of Paris'])
    expect(rowEls()[0].querySelector('.file-icon')?.getAttribute('data-kind')).toBe('card')
    expect(rowEls()[0].querySelector('.search-results__folder')?.textContent).toBe('Geography')
    // YAZ-5402: the slot holds the card's PAGE here: the page icon, and the tooltip says so.
    expect(placeOf(rowEls()[0].querySelector('.search-results__folder'))).toEqual({ kind: 'page', icon: 'markdown', title: 'Page: Geography' })
    // Its page is a row of its own too, by its title.
    await typeQuery('geogr')
    expect(rows()).toEqual(['Geography'])
    // ...at the vault's top: the slot says "Vault root", a folder.
    expect(placeOf(rowEls()[0].querySelector('.search-results__folder'))).toEqual({ kind: 'folder', icon: 'folder', title: 'Folder: Vault root' })
    await typeQuery('river')
    await openResult()
    expect(layers().map((l) => l.dataset.kind)).toEqual(['search', 'page'])
    expect(readFile).toHaveBeenLastCalledWith(GEO)
    // The read-only page's cards, as the card view draws them: the second one is landed on.
    const cards = drawPageCards(crepes[crepes.length - 1].opts.root, ['GEO-140', 'GEO-141'])
    await vi.waitFor(() => expect(landed).toHaveBeenCalled())
    expect(landed.mock.calls.map(([target]) => target)).toEqual([cards[1]])
  })

  /**
   * Yaseen, 2026-11-14 (screenshots: DEMO-185 picked in Explore, DEMO-183 flashed): the layer landed on the n-th `.card`
   * of the page, and a card EMBED is a `.card` too, so an embed above the card moved the landing up one card. The
   * sidebar search lands by ID (`landOnCard`) and was right. Now the layer finds the card by its ID too, among the
   * page's own cards: an embed above it, or an index gone stale (a card added above since the index read), never moves it.
   */
  it.each([
    ['a card embed above the card', (page: HTMLElement) => [embedCard(page), ...drawPageCards(page, ['GEO-140', 'GEO-141'])]],
    ['a card embed inside each card', (page: HTMLElement) => drawPageCards(page, ['GEO-140', 'GEO-141']).flatMap((c) => [c, embedCard(c)])],
    ['an index gone stale: a card added above it since', (page: HTMLElement) => drawPageCards(page, ['GEO-139', 'GEO-140', 'GEO-141'])],
  ])('Enter on a card row lands on THAT card: %s', async (_, draw) => {
    props = { ...props, vaults: [{ ...vaults[0], cards: true }] }
    await mount()
    await typeQuery('river')
    await openResult()
    const drawn = draw(crepes[crepes.length - 1].opts.root)
    await vi.waitFor(() => expect(landed).toHaveBeenCalled())
    expect(landed.mock.calls).toEqual([[drawn.find((c) => c.dataset.cardId === 'GEO-141')]])
  })

  it('two cards with one title: each row lands on its own card', async () => {
    const twins = [GEO_CARDS[0], { ...GEO_CARDS[1], title: 'Capital of France' }]
    index.mockResolvedValue({ root: '/v', records: [...RECORDS, rec(GEO, 'Geography', { cards: twins })], folders: [], generatedAt: 1, ids: true, size: 4 })
    props = { ...props, vaults: [{ ...vaults[0], cards: true }] }
    await mount()
    await typeQuery('capital')
    expect(rows()).toEqual(['Capital of France', 'Capital of France'])
    key(input(), { key: 'ArrowDown' })
    await openResult()
    drawPageCards(crepes[crepes.length - 1].opts.root, ['GEO-140', 'GEO-141'])
    await vi.waitFor(() => expect(landed).toHaveBeenCalled())
    expect(landed.mock.calls.map(([target]) => (target as HTMLElement).dataset.cardId)).toEqual(['GEO-141'])
  })

  it('Cards off (or IDs off: the vault then says Cards are off): no card row', async () => {
    await mount()
    await typeQuery('river')
    expect(rows()).toEqual([])
    await typeQuery('geogr')
    expect(rows()).toEqual(['Geography'])
  })
})

/**
 * YAZ-5164 (Yaseen, 2026-11-14: "edit mode brings me back to the top of the page … it should keep me and maintain the
 * scroll of where I am, so that way I can just start editing wherever I am"; a page in its own tab does not jump). The
 * reading layer and its editor are two views, so the layer reads its place in the TEXT off the reading Crepe
 * (`readPagePlace`) as it goes into edit, and the editor starts there: a page view, as a duplicated tab starts where its
 * source stood, with the block at the top, the caret in view and the folds it showed. A card's Edit card while reading
 * edits the layer (after "Allow edits?" in a Read only vault) and opens THAT card, kept where it was on screen.
 */
describe('YAZ-5164: the reading layer goes into edit where you are', () => {
  const PAGE = '/v/cards.md'
  const starts: Array<PageView | undefined> = []
  const place = { pos: 120, offset: -30, caret: 141 }
  const wait = async () => {
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 20)))
  }
  const readBody = () => top().querySelector<HTMLElement>('[data-explore-read]') as HTMLElement
  const allow = () => act(() => [...top().querySelectorAll<HTMLButtonElement>('.read-only-chip__ask button')].find((b) => b.textContent === 'Allow edits for 1 minute')!.click())
  const vaultOf = (readOnly: boolean): ExploreStackProps['vaultOf'] => () => ({ root: '/v', wikilinks, wikilinkCandidates: candidates, viewOnlyLinks: viewOnly, readOnly })
  /** The edit layer's page: two cards, as the card view draws them; `edits[i]` is card i's Edit card. */
  const edits = [vi.fn(), vi.fn()]
  beforeEach(() => {
    starts.length = 0
    edits.forEach((e) => e.mockReset())
    vi.mocked(readPagePlace).mockReset().mockReturnValue(place)
    props = {
      ...props,
      renderEditor: (path, _openLink, _unlocked, start): ReactNode => {
        editors.push(path)
        starts.push(start)
        return (
          <div className="editor" data-editor={path}>
            {['WIKI-1', 'WIKI-2'].map((id, i) => (
              <div key={id} className="card" data-page-card="" data-card-id={id} ref={(c) => void (c !== null && fakeCards.set(c, { view: { editable: true }, edit: edits[i] }))} />
            ))}
          </div>
        )
      },
    }
    props.requestLayer = { kind: 'page', path: PAGE }
  })

  it.each([false, true])('E halfway down (read only %s: after "Allow edits?"): the editor starts at the block that was at the top, the caret there, with the folds the layer showed', async (readOnly) => {
    props = { ...props, vaultOf: vaultOf(readOnly) }
    await mount()
    await flush()
    const reading = crepes[crepes.length - 1]
    const seen = reading.opts as unknown as { folding: { onCollapsedKeysChange: (k: string[]) => void }; headingFolding: { onCollapsedKeysChange: (k: string[]) => void } }
    seen.folding.onCollapsedKeysChange(['abc:0'])
    seen.headingFolding.onCollapsedKeysChange(['h:def:0'])
    const body = readBody()
    body.scrollTop = 600
    key(body, { key: 'e' })
    await flush()
    if (readOnly) {
      expect(top().querySelector('.explore__body--edit')).toBeNull()
      allow()
      await flush()
    }
    expect(top().querySelector(`.explore__body--edit [data-editor="${PAGE}"]`)).not.toBeNull()
    const [view, scroller, pinned] = vi.mocked(readPagePlace).mock.calls[0]
    expect(view.dom).toBe(reading.opts.root.firstChild)
    expect(scroller).toBe(body)
    expect(pinned).toBeUndefined()
    // Each render hands the editor the same start (it reads it once, as it mounts).
    expect(new Set(starts).size).toBe(1)
    expect(starts[0]).toEqual({ top: { pos: 120, offset: -30 }, selection: { anchor: 141, head: 141 }, scrollTop: 600, zoomKey: null, folds: ['abc:0', 'h:def:0'], magnification: 100 })
    // No card asked: none opens in Edit card.
    await wait()
    edits.forEach((e) => expect(e).not.toHaveBeenCalled())
  })

  it('back to reading and E again: a new place, read then', async () => {
    await mount()
    await flush()
    key(readBody(), { key: 'e' })
    await flush()
    key(top().querySelector('[data-editor]') as Element, { key: 'Escape' })
    await flush()
    await flush()
    vi.mocked(readPagePlace).mockReturnValue({ pos: 7, offset: 0, caret: 8 })
    key(readBody(), { key: 'e' })
    await flush()
    expect([...new Set(starts)].map((s) => s?.top)).toEqual([{ pos: 120, offset: -30 }, { pos: 7, offset: 0 }])
  })

  it('no place drawn (the page still loading): the editor starts as before, with no start view', async () => {
    vi.mocked(readPagePlace).mockReturnValue(null)
    await mount()
    await flush()
    key(readBody(), { key: 'e' })
    await flush()
    expect(starts.length).toBeGreaterThan(0)
    expect(starts.every((s) => s === undefined)).toBe(true)
  })

  it.each([false, true])('Edit card on a card halfway down (read only %s: after "Allow edits?", no second press): the layer edits with THAT card kept where it is on screen, and it opens in Edit card', async (readOnly) => {
    props = { ...props, vaultOf: vaultOf(readOnly) }
    await mount()
    await flush()
    const [, second] = drawPageCards(crepes[crepes.length - 1].opts.root, ['WIKI-1', 'WIKI-2'])
    act(() => tellReadOnlyEdit(second, 'card', () => {}))
    await flush()
    if (readOnly) {
      expect(top().querySelector('.explore__body--edit')).toBeNull()
      allow()
    }
    await wait()
    expect(vi.mocked(readPagePlace).mock.calls[0][2]).toBe(second)
    expect(starts[0]?.top).toEqual({ pos: 120, offset: -30 })
    expect(edits[1]).toHaveBeenCalledOnce()
    expect(edits[0]).not.toHaveBeenCalled()
  })

  it('Edit card in a Read only vault, then Cancel: the layer reads on; a later E edits the page and opens no card', async () => {
    props = { ...props, vaultOf: vaultOf(true) }
    await mount()
    await flush()
    const [first] = drawPageCards(crepes[crepes.length - 1].opts.root, ['WIKI-1', 'WIKI-2'])
    act(() => tellReadOnlyEdit(first, 'card', () => {}))
    await flush()
    act(() => [...top().querySelectorAll<HTMLButtonElement>('.read-only-chip__ask button')].find((b) => b.textContent === 'Cancel')!.click())
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    key(readBody(), { key: 'e' })
    await flush()
    allow()
    await wait()
    expect(top().querySelector('.explore__body--edit')).not.toBeNull()
    edits.forEach((e) => expect(e).not.toHaveBeenCalled())
  })

  it('an attempt that is not Edit card (typing, a title click inside a card) does not edit the layer', async () => {
    await mount()
    await flush()
    const [card] = drawPageCards(crepes[crepes.length - 1].opts.root, ['WIKI-1'])
    const title = card.appendChild(document.createElement('span'))
    act(() => tellReadOnlyEdit(title, 'card', () => {}))
    act(() => tellReadOnlyEdit(crepes[crepes.length - 1].opts.root, 'page'))
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
  })

  it('Esc (or Done) back to reading: the reading layer opens at the block the editor had at its top, with the editor\'s folds', async () => {
    props = {
      ...props,
      renderEditor: (path): ReactNode => (
        <div className="editor" data-editor={path}>
          <div
            className="editor-host"
            ref={(host) =>
              void (host !== null && registerPageView(host, () => ({ scrollTop: 900, zoomKey: null, folds: ['lock:k:0', 'abc:0', 'h:def:0'], magnification: 100, top: { pos: 50, offset: -8 } })))
            }
          />
        </div>
      ),
    }
    vi.mocked(showPagePlace).mockClear()
    await mount()
    await flush()
    key(readBody(), { key: 'e' })
    // The editor shows once it answers its page view (a frame); the reading body goes then.
    await wait()
    expect(top().querySelector('[data-explore-read]')).toBeNull()
    key(top().querySelector('[data-editor]') as Element, { key: 'Escape' })
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    const reading = crepes[crepes.length - 1]
    const seeds = reading.opts as unknown as { folding: { seedCollapsedKeys: () => ReadonlySet<string> }; headingFolding: { seedCollapsedKeys: () => ReadonlySet<string> } }
    expect([...seeds.folding.seedCollapsedKeys()]).toEqual(['abc:0'])
    expect([...seeds.headingFolding.seedCollapsedKeys()]).toEqual(['h:def:0'])
    const [view, scroller, place] = vi.mocked(showPagePlace).mock.calls[0]
    expect(view.dom).toBe(reading.opts.root.firstChild)
    expect(scroller).toBe(readBody())
    expect(place).toEqual({ pos: 50, offset: -8 })
  })

  /**
   * No flash (Yaseen, 21:15: "I don't like that there's a flash when you switch between edit and read … it should just be
   * so smooth"): the body on show stays until the other one is up at the same place, then both swap in one frame.
   */
  describe('the switch is smooth: the old body stays until the new one is up', () => {
    /** An editor that answers its page view only when `up()` is called, as the real one does once its start view is applied. */
    let up: () => void = () => {}
    beforeEach(() => {
      props = {
        ...props,
        renderEditor: (path): ReactNode => (
          <div className="editor" data-editor={path}>
            <div className="editor-host" ref={(host) => void (host !== null && (up = () => registerPageView(host, () => ({ scrollTop: 0, zoomKey: null, folds: [], magnification: 100, top: { pos: 9, offset: 0 } }))))} />
          </div>
        ),
      }
    })
    const bodies = () => [...top().querySelectorAll<HTMLElement>('.explore__bodies > .explore__body')].map((b) => `${b.hasAttribute('data-explore-read') ? 'read' : 'edit'}${b.classList.contains('explore__body--incoming') ? ' (incoming)' : ''}`)

    it('E: the reading body stays on show with the editor under it, see-through, until the editor is up; then the reading body goes', async () => {
      await mount()
      await flush()
      key(readBody(), { key: 'e' })
      await flush()
      expect(bodies()).toEqual(['edit (incoming)', 'read'])
      expect(crepes[crepes.length - 1].destroy).not.toHaveBeenCalled()
      up()
      await wait()
      expect(bodies()).toEqual(['edit'])
    })

    it('Esc: the editor stays on show until the reading Crepe is up; that Crepe is built ONCE, from the text the editor saved', async () => {
      await mount()
      await flush()
      key(readBody(), { key: 'e' })
      up()
      await wait()
      const built = crepes.length
      readFile.mockImplementation(async (p) => ({ path: p, content: 'saved by the editor\n', mtime: 2, size: 1 }))
      let answer: () => void = () => {}
      const held = new Promise<void>((r) => (answer = r))
      const real = readFile.getMockImplementation()!
      readFile.mockImplementation(async (p) => {
        await held
        return real(p)
      })
      key(top().querySelector('[data-editor]') as Element, { key: 'Escape' })
      await flush()
      // The text is still being read: the editor stays on show, and no Crepe of the old text is built.
      expect(bodies()).toEqual(['edit', 'read (incoming)'])
      expect(crepes.length).toBe(built)
      answer()
      await wait()
      expect(crepes.length).toBe(built + 1)
      expect(crepes[crepes.length - 1].opts.defaultValue).toBe('saved by the editor\n')
      expect(bodies()).toEqual(['read'])
    })

    it('a quick E then Esc, before the editor is up: the reading Crepe never went, so it stays as it was (no new Crepe, the same scroll)', async () => {
      await mount()
      await flush()
      const body = readBody()
      body.scrollTop = 700
      const built = crepes.length
      key(body, { key: 'e' })
      await flush()
      key(top().querySelector('[data-editor]') as Element, { key: 'Escape' })
      await wait()
      expect(bodies()).toEqual(['read'])
      expect(readBody()).toBe(body)
      expect(body.scrollTop).toBe(700)
      expect(crepes.length).toBe(built)
      expect(crepes[built - 1].destroy).not.toHaveBeenCalled()
    })
  })
})

describe('YAZ-5881 and YAZ-5920 (checker, PR #278)', () => {
  const mouse = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })))
  beforeEach(() => {
    localStorage.removeItem('explore:zoom')
    localStorage.removeItem('explore:box:search')
    localStorage.removeItem('explore:box:page')
  })

  it('YAZ-5881: ⌘+ at 200% and ⌘− at 90% on the search write nothing; a size change moves the stack places, and a layer dragged by hand keeps its box', async () => {
    const onExploreSize = vi.fn()
    const unclaimed = vi.fn()
    props = { ...props, exploreSize: 200, onExploreSize }
    await mount()
    act(() => requestZoom(1, unclaimed))
    props = { ...props, exploreSize: 90 }
    render(1)
    act(() => requestZoom(-1, unclaimed))
    expect(onExploreSize).not.toHaveBeenCalled()
    expect(unclaimed).not.toHaveBeenCalled()

    props = { ...props, exploreSize: 100 }
    render(1)
    await typeQuery('alp')
    await openResult()
    const [search, page] = live()
    const head = page.querySelector('.explore__head') as HTMLElement
    mouse(head, 'mousedown', 100, 100)
    mouse(window, 'mousemove', 130, 120)
    mouse(window, 'mouseup', 130, 120)
    const dragged = [page.style.left, page.style.top, page.style.width]
    // The setting changes while the stack is open (the footer's Explore row).
    props = { ...props, exploreSize: 110 }
    render(1)
    expect(el.querySelector<HTMLElement>('.explore')!.style.getPropertyValue('--explore-size')).toBe('1.1')
    expect(search.style.width).toBe(`${layerPlace('search', 0, window.innerWidth, 1.1).width}px`)
    expect([page.style.left, page.style.top, page.style.width]).toEqual(dragged)
  })

  it('YAZ-5920: the hover panel of a reading layer goes when the layer switches to Edit, and when Esc closes the layer', async () => {
    props = { ...props, linkPreview: { on: () => true, scopeOf: () => ({ root: '/v', wikilinks, textVars: {}, watch }), diagramDarkColors: 'adapt' } }
    await mount()
    await typeQuery('alp')
    await openResult()
    const show = async () => {
      const hover = crepes[crepes.length - 1].opts.wikilinkHover as { onHover: (path: string, rect: { left: number; top: number; right: number; bottom: number }, editable: boolean) => void }
      act(() => hover.onHover('/v/beta.md', { left: 100, top: 100, right: 160, bottom: 118 }, false))
      await act(async () => await new Promise((r) => setTimeout(r, 450)))
      expect(document.querySelector('.test-hover-preview')).not.toBeNull()
    }
    await show()
    key(top().querySelector('.explore__body') as HTMLElement, { key: 'e' })
    await flush()
    expect(top().querySelector('.explore__mode')?.textContent).toBe('Editing')
    await act(async () => await new Promise((r) => setTimeout(r, 450)))
    expect(document.querySelector('.test-hover-preview')).toBeNull()

    // Back to reading, a new panel, then Esc closes the page layer: the panel goes with it.
    key(document.activeElement ?? top(), { key: 'Enter', metaKey: true })
    await flush()
    await flush()
    expect(top().querySelector('.explore__body--read')).not.toBeNull()
    await show()
    escape()
    await flush()
    await act(async () => await new Promise((r) => setTimeout(r, 450)))
    expect(document.querySelector('.test-hover-preview')).toBeNull()
  })
})

describe('YAZ-5974: the page controls on the title row, the window in the head', () => {
  /** The title row's children, by their first class: the title, the controls, Properties. */
  const rowOf = (body: Element | null) => [...(body?.querySelector('.page-header')?.children ?? [])].map((c) => c.classList[0])

  it('reading: fold-all, the cog and the zoom pill stand on the title row, after the title and before Properties; the head has none of them', async () => {
    await mount()
    await typeQuery('alp')
    await openResult()
    const read = top().querySelector('.explore__body--read')
    expect(rowOf(read).slice(0, 2)).toEqual(['page-title', 'page-header__controls'])
    // Properties after the controls (its panel dissolves into the row: `display: contents`).
    const row = read?.querySelector('.page-header')
    const controls = row?.querySelector('.page-header__controls')
    const properties = row?.querySelector('.frontmatter-panel')
    if (properties != null) expect(controls?.compareDocumentPosition(properties)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    const order = [...(controls?.querySelectorAll('.fold-all__trigger, .page-settings__trigger, .document-zoom') ?? [])].map((e) => e.classList[0])
    expect(order).toEqual(['fold-all__trigger', 'page-settings__trigger', 'document-zoom'])
    for (const sel of ['.fold-all__trigger', '.page-settings__trigger', '.document-zoom']) expect(top().querySelector(`.explore__head ${sel}`), sel).toBeNull()
  })

  it("reading: the cog is the page tab's own; Position › Left writes the page's key and the layer reads it again with the column at the left", async () => {
    let text = '# Alpha\n\ntext\n'
    readFile.mockImplementation(async (path) => ({ path, content: path === '/v/alpha.md' ? text : `# ${path}\n`, mtime: 1, size: 1 }))
    writeFile.mockReset().mockImplementation(async (req) => {
      text = req.content
      return { path: req.path, mtime: 2, size: 1 }
    })
    await mount()
    await typeQuery('alp')
    await openResult()
    const read = () => top().querySelector<HTMLElement>('.explore__body--read')!
    expect(read().style.getPropertyValue('--column-start')).toBe('')
    act(() => top().querySelector<HTMLButtonElement>('.page-header__controls .page-settings__trigger')!.click())
    const position = document.querySelector('[role="group"][aria-label="Position"]')
    expect(position).not.toBeNull()
    // No editor-only rows while reading: Line numbers and Heading levels live in an editor.
    expect(document.body.textContent).not.toContain('Line numbers')
    act(() => [...position!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Left')!.click())
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalled())
    expect(writeFile.mock.calls[0][0].content).toContain('page-position: left')
    await flush()
    await flush()
    await flush()
    expect(read().style.getPropertyValue('--column-start')).toBe('0')
  })

  it('Q6: reading, the cog\'s Read only row turns a page\'s own switch OFF only through the chip\'s "Allow edits?" box, as a tab; ON needs no ask', async () => {
    let text = '---\nreadonly: true\n---\n# Alpha\n\ntext\n'
    readFile.mockImplementation(async (path) => ({ path, content: path === '/v/alpha.md' ? text : `# ${path}\n`, mtime: 1, size: 1 }))
    writeFile.mockReset().mockImplementation(async (req) => {
      text = req.content
      return { path: req.path, mtime: 2, size: 1 }
    })
    await mount()
    await typeQuery('alp')
    await openResult()
    const cog = () => act(() => top().querySelector<HTMLButtonElement>('.page-header__controls .page-settings__trigger')!.click())
    /** The cog's "Read only" check row (a tab's): a click turns it off (asking) or on. */
    const readOnlyRow = () => [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((b) => b.firstElementChild?.textContent?.startsWith('Read only') === true)!
    // The page's own switch locks the layer: the tab's chip in the head.
    expect(top().querySelector('.explore__head .read-only-chip')).not.toBeNull()
    cog()
    expect(readOnlyRow().getAttribute('aria-pressed')).toBe('true')
    act(() => readOnlyRow().click())
    await flush()
    // No write: the chip's box asks, with the page's "Turn Read only off".
    expect(writeFile).not.toHaveBeenCalled()
    const ask = top().querySelector('.explore__head .read-only-chip__ask')
    expect(ask).not.toBeNull()
    const turnOff = [...ask!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Turn Read only off')
    expect(turnOff).toBeDefined()
    act(() => turnOff!.click())
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1))
    expect(writeFile.mock.calls[0][0].content).not.toContain('readonly')
    await flush()
    await flush()
    // Still reading; the chip goes with the switch.
    expect(top().querySelector('.explore__body--edit')).toBeNull()
    expect(top().querySelector('.explore__head .read-only-chip')).toBeNull()
    // On: written at once, no box.
    cog()
    expect(readOnlyRow().getAttribute('aria-pressed')).toBe('false')
    act(() => readOnlyRow().click())
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalledTimes(2))
    expect(writeFile.mock.calls[1][0].content).toContain('readonly: true')
    expect(top().querySelector('.read-only-chip__ask')).toBeNull()
  })

  it("editing: the editor's fold-all and cog go into the same box on its title row, with the same zoom pill; its Saved goes to the head", async () => {
    props.renderEditor = (path): ReactNode => (
      <StatusChips zoom={100} onZoom={() => {}} readOnly={null} save="saved">
        <button type="button" className="fold-all__trigger" data-editor-fold={path} />
        <button type="button" className="page-settings__trigger" data-editor-cog={path} />
      </StatusChips>
    )
    const base = props.renderEditor
    props.renderEditor = (path, openLink, unlocked, start) => (
      <>
        {base(path, openLink, unlocked, start)}
        <StubEditor path={path} />
      </>
    )
    await mount()
    await typeQuery('alp')
    await openResult()
    const readBox = top().querySelector('.explore__body--read .page-header__controls')!
    const shape = (box: Element) => [...box.children].map((c) => c.className)
    key(top().querySelector('.explore__body') as HTMLElement, { key: 'e' })
    await flush()
    const edit = top().querySelector('.explore__body--edit')!
    const editBox = edit.querySelector('.page-header__controls')!
    // The same box: the chips, then the pill; the editor's own buttons in the chips.
    expect(shape(editBox)).toEqual(shape(readBox))
    expect(editBox.querySelector('.page-header__chips [data-editor-fold]')).not.toBeNull()
    expect(editBox.querySelector('.page-header__chips [data-editor-cog]')).not.toBeNull()
    expect(editBox.querySelector('.document-zoom')).not.toBeNull()
    // Saved is the window's: in the head's status, never on the title row.
    expect(editBox.querySelector('.save-indicator')).toBeNull()
    await act(async () => await new Promise((r) => setTimeout(r, 50)))
    expect(top().querySelector('.explore__head .explore__status .save-indicator')).not.toBeNull()
  })
})
