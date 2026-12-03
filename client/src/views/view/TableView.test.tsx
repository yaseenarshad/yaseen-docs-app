/**
 * Table view (GRO-2136): ViewsPane mounted with react-dom in jsdom over `TEST_RECORDS`; a
 * `type: table` view renders the real `<table>` (typed cells, column resize, summary row,
 * keyboard navigation, windowing) while other view types keep the placeholder list.
 * `onChange` swaps in the new `ParsedViews` and re-renders, so assertions read the YAML the
 * file would get (`serializeViews`) next to the DOM.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { IndexRecord } from '@shared/types'
import { api, BridgeRequestError } from '../../api'
import { type ViewSet, type ParsedViews, parseViews, serializeViews } from '../viewSchema'
import { ViewsPane, type ViewsPaneProps } from '../ViewsPane'
import { testFolderHost } from '../testFolderHost'
import { createWikilinkResolveSource } from '../../editor/wikilink/wikilinkPlugin'
import { TEST_RECORDS } from '../testRecords'
import { HOVER_PREVIEW_DWELL_MS } from '../../sidebar/HoverPreviewHost'
import { spacePanel } from '../../tabs/cardPreview'
import { TitleIsName } from '../../lib/titleRule'

/** No store behind this mount: collapse state stays in the pane. */
vi.mock('../../lib/storage', () => ({ storage: { getViewGroups: () => [], setViewGroups: () => undefined, getSettings: () => undefined, getRoots: () => ['/vault'] } }))
vi.mock('../../api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../api')>()
  return {
    ...original,
    api: {
      ...original.api,
      shell: { reveal: vi.fn().mockResolvedValue({ path: '/vault/mock.md' }) },
      window: { open: vi.fn(async () => undefined) },
      // The hover panel's fetch: a body for every path, so the panel always has content.
      readFile: vi.fn(async (path: string) => ({ path, content: `body of ${path}\n`, mtime: 1, size: 1 })),
    },
  }
})
const reveal = vi.mocked(api.shell.reveal)

/** The hover panel's Crepe is a stand-in here — the real read-only render is proven in `search/QuickLook.crepe.test.tsx`. */
vi.mock('../../editor/createCrepe', () => ({
  createCrepe: vi.fn((opts: { root: HTMLElement; defaultValue?: string }) => {
    opts.root.textContent = opts.defaultValue ?? ''
    return { create: vi.fn(async () => {}), setReadonly: vi.fn(), destroy: vi.fn() }
  }),
}))

// The sidebar's page panel (YAZ-3403, the folder views' shared hover): a stand-in that says which page it shows.
vi.mock('../../sidebar/PagePreview', () => ({ default: ({ name }: { name: string }) => <div className="page-preview" aria-label={`Preview of ${name}`} /> }))

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

/** YAZ-846: `folder` is required — the folder view is the only mount there is. */
const HOST = testFolderHost()

/** file.name plus one column per value type, and a formula the evaluator cannot resolve. */
const TYPED_BASE = `views:
  - type: table
    name: T
    order:
      - file.name
      - note.priority
      - note.published
      - note.tags
      - note.related
      - formula.nope
`

let root: Root | null = null
let container: HTMLElement | null = null
let draw: () => void = () => {}

function mount(text: string, props: Partial<ViewsPaneProps> = {}, options: { editorHost?: boolean; titleIsName?: boolean } = {}) {
  let parsed = parseViews(text)
  const onOpenFile = vi.fn()
  const onChange = vi.fn((next: ParsedViews) => {
    parsed = next
  })
  container = document.createElement('div')
  if (options.editorHost === true) {
    container.className = 'editor-host'
    container.style.overflowY = 'auto'
  }
  document.body.appendChild(container)
  root = createRoot(container)
  draw = () =>
    act(() => {
      const pane = (
        <ViewsPane
          parsed={parsed}
          onChange={onChange}
          root="/vault"
          folderPath="/vault/pillars.md"
          records={TEST_RECORDS}
          folder={HOST}
          onOpenFile={onOpenFile}
          {...props}
        />
      )
      const drawn = options.editorHost === true ? <div className="folder-view">{pane}</div> : pane
      // App's title rule (YAZ-5580): whether the vault's titles are its files' names (no IDs).
      root?.render(options.titleIsName === undefined ? drawn : <TitleIsName.Provider value={() => options.titleIsName === true}>{drawn}</TitleIsName.Provider>)
    })
  draw()
  const el = container
  return { el, onChange, onOpenFile, yaml: () => serializeViews(parsed), def: (): ViewSet => parsed.def }
}

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// ---------- DOM helpers ----------

function q<T extends Element>(el: ParentNode, sel: string): T {
  const n = el.querySelector<T>(sel)
  if (n === null) throw new Error(`missing ${sel}`)
  return n
}

const byLabel = <T extends HTMLElement>(el: ParentNode, label: string): T => q<T>(el, `[aria-label="${label}"]`)

function byText<T extends HTMLElement>(el: ParentNode, sel: string, text: string): T {
  const n = [...el.querySelectorAll<T>(sel)].find((x) => x.textContent === text)
  if (n === undefined) throw new Error(`missing ${sel} "${text}"`)
  return n
}

function click(el: Element): void {
  act(() => (el as HTMLElement).click())
  draw()
}

function doubleClick(el: Element): void {
  act(() => {
    const target = el as HTMLElement
    target.click()
    target.click()
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
  draw()
}

function press(el: Element, key: string, init: KeyboardEventInit = {}): void {
  act(() => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init })))
  draw()
}

/** A primary click carrying modifier keys — `el.click()` cannot hold ⌘ or ⌥. */
function modClick(el: Element, init: MouseEventInit): void {
  act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })))
  draw()
}

function mouse(el: EventTarget, type: string, clientX: number): void {
  act(() => el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX })))
  draw()
}

function rightClick(el: EventTarget, clientX = 0, clientY = 0): MouseEvent {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX, clientY })
  act(() => void el.dispatchEvent(event))
  draw()
  return event
}

const headers = (el: ParentNode): string[] => [...el.querySelectorAll('.view-table th:not(.view-table__gutter)')].map((t) => t.textContent ?? '')
const links = (el: ParentNode): string[] => [...el.querySelectorAll('.view-table__name')].map((b) => b.textContent ?? '')
/** Data rows only (spacers and the "+ New" row excluded). */
const bodyRows = (el: ParentNode): HTMLTableRowElement[] => [...el.querySelectorAll<HTMLTableRowElement>('.view-table tbody tr:not(.view-table__spacer):not(.view-table__new)')]
const cells = (row: HTMLTableRowElement): HTMLTableCellElement[] => [...row.querySelectorAll<HTMLTableCellElement>('td:not(.view-table__gutter)')]

const box = (top: number, height: number, width = 600): DOMRect => new DOMRect(0, top, width, height)

function pinningHarness({ tableTop = -80, tableHeight = 600, frameId = 1, zoom = 1 } = {}) {
  const frames: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback)
    return frameId
  })
  let top = tableTop
  const { el } = mount(TYPED_BASE, {}, { editorHost: true })
  const table = q<HTMLElement>(el, '.view-table')
  const header = q<HTMLElement>(table, 'thead')
  const wrap = q<HTMLElement>(el, '.view-table-wrap')
  Object.defineProperty(wrap, 'currentCSSZoom', { value: zoom, configurable: true })
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(box(0, 400))
  vi.spyOn(table, 'getBoundingClientRect').mockImplementation(() => box(top * zoom, tableHeight * zoom))
  vi.spyOn(header, 'getBoundingClientRect').mockImplementation(() => box(top * zoom, 28 * zoom))

  return {
    el,
    frames,
    wrap,
    setTableTop: (next: number) => {
      top = next
    },
    scroll: (times = 1) => act(() => Array.from({ length: times }, () => el.dispatchEvent(new Event('scroll')))),
    flush: () => act(() => frames.shift()?.(0)),
  }
}

/** 600 empty pages for the windowing tests. */
function manyRecords(n = 600): IndexRecord[] {
  return Array.from({ length: n }, (_, i) => {
    const basename = `n${String(i).padStart(3, '0')}`
    return {
      path: `/vault/${basename}.md`,
      name: `${basename}.md`,
      basename,
      title: basename,
      folder: '',
      ext: 'md',
      size: 0,
      ctime: 0,
      mtime: 0,
      properties: {},
      aliases: [],
      tags: [],
      links: [],
      embeds: [],
    }
  })
}

// ---------- tests ----------

describe('table structure', () => {
  it('a table view renders columns from order; unknown view types keep the placeholder list', () => {
    const { el } = mount(`${TYPED_BASE}  - type: bogus\n    name: L\n`)
    expect(headers(el)).toEqual(['Name', 'Priority', 'Published', 'Tags', 'Related', 'Nope'])
    expect(bodyRows(el)).toHaveLength(8)
    expect(links(el)[0]).toBe('Agentic Agency')
    expect(el.querySelector('.view-rows')).toBeNull()

    click(byText(el, '[role="tab"]', 'L'))
    expect(el.querySelector('.view-table')).toBeNull()
    expect(el.querySelectorAll('.view-row')).toHaveLength(8)
  })

  it('header labels use displayName when set', () => {
    const { el } = mount(`${TYPED_BASE}properties:\n  priority:\n    displayName: Rank\n`)
    expect(headers(el)[1]).toBe('Rank')
  })
})

describe('the title (YAZ-2420 D14)', () => {
  it('E: a table\'s Name cell shows the page\'s title, not its file name; a page with none shows its file name', () => {
    const { el } = mount(TYPED_BASE, { records: TEST_RECORDS.map((r, i) => (i === 0 ? { ...r, title: 'UP-001 - Abdul' } : r)) })
    const titles = [...el.querySelectorAll('.view-table__name')].map((b) => b.textContent)
    expect(titles).toContain('UP-001 - Abdul')
    expect(titles).not.toContain('Agentic Agency')
    expect(titles).toContain('Attribution')
  })

  it('E: a link chip and a file chip show the title of the page they name', () => {
    const ID = 'k3m9x2pq7abc'
    const records = TEST_RECORDS.map((r, i) => ({ ...r, ...(i === 0 ? { id: ID, title: 'UP-001 - Abdul' } : {}), properties: { ...r.properties, related: `[[${ID}]]` } }))
    const { el } = mount(`formulas:\n  me: file\nviews:\n  - type: table\n    name: T\n    order: [note.related, formula.me]\n`, { records, folder: testFolderHost({ vaultRecords: records }) })
    const chips = [...el.querySelectorAll('.view-link-pill')].map((chip) => chip.textContent)
    expect(chips.slice(0, 2)).toEqual(['UP-001 - Abdul', 'UP-001 - Abdul'])
    expect(chips).toContain('Attribution')
  })

  it('E: the placeholder list of an unknown view type names each page by its title', () => {
    const { el } = mount('views:\n  - type: bogus\n    name: L\n', { records: TEST_RECORDS.map((r, i) => (i === 0 ? { ...r, title: 'UP-001 - Abdul' } : r)) })
    expect([...el.querySelectorAll('.view-row__link')].map((row) => row.textContent).slice(0, 2)).toEqual(['UP-001 - Abdul', 'The Levels of an Agency'])
  })
})

describe('cells by type', () => {
  it('numbers right-align, booleans are read-only checkboxes, lists and links are chips, errors are #ERROR chips', () => {
    const { el } = mount(TYPED_BASE)
    const [agentic, levels, creator] = bodyRows(el)

    // number (priority 2), right-aligned
    const num = cells(agentic)[1]
    expect(num.textContent).toBe('2')
    expect(num.className).toContain('view-table__cell--num')

    // checkbox (published: false / true), live editor (5B, GRO-2142)
    const off = q<HTMLInputElement>(cells(agentic)[2], 'input[type="checkbox"]')
    expect(off.checked).toBe(false)
    expect(off.disabled).toBe(false)
    expect(q<HTMLInputElement>(cells(creator)[2], 'input[type="checkbox"]').checked).toBe(true)

    // list (tags) as chips
    const chips = [...cells(agentic)[3].querySelectorAll('.view-table__chip')].map((c) => c.textContent)
    expect(chips).toEqual(['agentic', 'pillar'])

    // link ([[Agentic Agency]]) as a link pill (YAZ-4601 D47: the folder page's cells show the wikilink pill)
    const link = q(cells(levels)[4], '.view-link-pill')
    expect(link.textContent).toBe('Agentic Agency')

    // error (unknown formula) as a red #ERROR chip with the message in title
    const err = q<HTMLElement>(cells(agentic)[5], '.view-table__chip--error')
    expect(err.textContent).toBe('#ERROR')
    expect(err.title).toBe('unknown formula nope')

    // missing value renders empty (related is unset on the first page)
    expect(cells(agentic)[4].textContent).toBe('Empty')
  })

  it('an id link reads as the title of the page it names; a label, an unknown id and a name link read as written (YAZ-2293 D8)', () => {
    const ID = 'k3m9x2pq7abc'
    const related = (i: number, value: unknown): IndexRecord => ({ ...TEST_RECORDS[i], properties: { ...TEST_RECORDS[i].properties, related: value } })
    const records = [
      related(0, `[[${ID}]]`),
      related(1, `[[${ID}|My label]]`),
      { ...related(2, '[[7tq2m8vd4xhn]]'), id: ID },
      related(3, [`[[${ID}]]`, '[[Attribution]]']),
      ...TEST_RECORDS.slice(4),
    ]
    const { el } = mount(TYPED_BASE, { records, folder: testFolderHost({ vaultRecords: records }) })
    const shown = bodyRows(el).slice(0, 4).map((row) => [...cells(row)[4].querySelectorAll('.view-link-pill')].map((c) => c.textContent))
    expect(shown).toEqual([['Creator Economy'], ['My label'], ['7tq2m8vd4xhn'], ['Creator Economy', 'Attribution']])
  })
})

describe('editable cell activation', () => {
  it('selects a declared empty property cell on click and opens its editor on double-click', () => {
    const folder = testFolderHost({
      settings: { columns: { empty_text: { kind: 'text' } }, views: [], problems: [] },
    })
    const { el } = mount('views:\n  - type: table\n    name: T\n    order:\n      - file.name\n      - note.empty_text\n', {
      folder,
    })
    const emptyCell = q<HTMLElement>(el, '[data-cell="0:1"]')
    expect(emptyCell.textContent).toBe('Empty')

    click(emptyCell)
    expect(document.activeElement).toBe(emptyCell)
    expect(emptyCell.querySelector('[aria-label="Edit empty_text"]')).toBeNull()

    doubleClick(emptyCell)
    expect(byLabel<HTMLInputElement>(emptyCell, 'Edit empty_text').value).toBe('')
  })

  it('programmatic nested activation remains exactly once', () => {
    const { el } = mount(TYPED_BASE)
    const populatedCell = q<HTMLElement>(el, '[data-cell="0:1"]')
    const control = q<HTMLElement>(populatedCell, '[data-edit]')
    let clicks = 0
    control.addEventListener('click', () => clicks++)

    click(control)

    expect(clicks).toBe(1)
    expect(byLabel<HTMLInputElement>(populatedCell, 'Edit priority')).not.toBeNull()
  })
})

describe('the Name cell (YAZ-2420 D26, table F)', () => {
  const agentic = '/vault/Content Pillars/1. Agentic Agency/Agentic Agency.md'
  const nameCell = (el: ParentNode) => q<HTMLTableCellElement>(el, '.view-table__name')
  const typeTitle = (cell: HTMLElement, title: string, key = 'Enter') => {
    const input = byLabel<HTMLInputElement>(cell, 'Edit title')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, title)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    press(input, key)
  }

  it('F: a click on a Name cell selects the cell, as with any other cell: it is plain text and no longer opens the page', () => {
    const { el, onOpenFile, onChange } = mount(TYPED_BASE)
    expect(nameCell(el).textContent).toBe('Agentic Agency')
    expect(nameCell(el).querySelector('button')).toBeNull()
    click(nameCell(el))
    expect(document.activeElement).toBe(nameCell(el))
    expect(onOpenFile).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('F: ⌘-click on a Name cell opens the page in a background tab, ⌥-click to the right; ⇧-click opens nothing; ⇧⌘-click a new window (YAZ-4444 D32)', () => {
    const openRight = vi.fn()
    const openBackground = vi.fn()
    vi.mocked(api.window.open).mockClear()
    const { el, onOpenFile } = mount(TYPED_BASE, { folder: testFolderHost({ openRight, openBackground }) })
    modClick(nameCell(el), { metaKey: true })
    expect(openBackground).toHaveBeenCalledExactlyOnceWith(agentic)
    modClick(nameCell(el), { altKey: true })
    expect(openRight).toHaveBeenCalledExactlyOnceWith(agentic)
    modClick(nameCell(el), { shiftKey: true })
    expect(api.window.open).not.toHaveBeenCalled()
    modClick(nameCell(el), { shiftKey: true, metaKey: true })
    expect(api.window.open).toHaveBeenCalledExactlyOnceWith({ root: '/vault', file: agentic })
    expect(onOpenFile).not.toHaveBeenCalled()
    expect(openBackground).toHaveBeenCalledOnce()
    expect(openRight).toHaveBeenCalledOnce()
  })

  it('F: a double-click on a Name cell edits the title in place; committing runs the one title edit, and Enter moves the focus down a row (YAZ-4612 S43)', () => {
    const retitle = vi.fn()
    const { el, onOpenFile } = mount(TYPED_BASE, { folder: testFolderHost({ retitle }) })
    doubleClick(nameCell(el))
    expect(byLabel<HTMLInputElement>(nameCell(el), 'Edit title').value).toBe('Agentic Agency')
    typeTitle(nameCell(el), '  Agentic: the "agency"/2026  ')
    expect(retitle).toHaveBeenCalledExactlyOnceWith(agentic, 'Agentic: the "agency"/2026')
    expect(nameCell(el).querySelector('input')).toBeNull()
    // It was the Name cell itself; Enter now moves on, as after any cell's edit (S43).
    expect(document.activeElement).toBe(el.querySelector('td[data-cell="1:0"]'))
    expect(onOpenFile).not.toHaveBeenCalled()
  })

  it('a vault without IDs: a "/" is said under the cell as typed; Enter and leaving keep the text and rename nothing; fixed, it renames (YAZ-5580)', () => {
    const retitle = vi.fn()
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ retitle }) }, { titleIsName: true })
    doubleClick(nameCell(el))
    typeTitle(nameCell(el), 'Agentic/2026')
    const input = byLabel<HTMLInputElement>(nameCell(el), 'Edit title')
    expect(nameCell(el).querySelector('.title-problem')?.textContent).toBe("A title can't contain / — remove it to save")
    act(() => {
      input.focus()
      input.blur()
    })
    expect(input.isConnected).toBe(true)
    expect(input.value).toBe('Agentic/2026')
    expect(retitle).not.toHaveBeenCalled()
    typeTitle(nameCell(el), 'Agentic 2026')
    expect(retitle).toHaveBeenCalledExactlyOnceWith(agentic, 'Agentic 2026')
  })

  it('a vault with IDs: the Name cell takes "/" with no message (YAZ-5580)', () => {
    const retitle = vi.fn()
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ retitle }) }, { titleIsName: false })
    doubleClick(nameCell(el))
    typeTitle(nameCell(el), 'Agentic/2026', 'Tab')
    expect(nameCell(el).querySelector('.title-problem')).toBeNull()
    typeTitle(nameCell(el), 'Agentic/2026')
    expect(retitle).toHaveBeenCalledExactlyOnceWith(agentic, 'Agentic/2026')
  })

  it('Escape discards the edit, and an empty title or the title it has commits nothing', () => {
    const retitle = vi.fn()
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ retitle }) })
    for (const [title, key] of [['Discarded', 'Escape'], ['   ', 'Enter'], ['Agentic Agency', 'Enter']]) {
      doubleClick(nameCell(el))
      typeTitle(nameCell(el), title, key)
      expect(nameCell(el).textContent).toBe('Agentic Agency')
    }
    expect(retitle).not.toHaveBeenCalled()
  })
})

describe('table-row context menu (YAZ-1053)', () => {
  const expectedPath = '/vault/Content Pillars/1. Agentic Agency/Agentic Agency.md'
  const menuItems = (el: ParentNode) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
  const itemNamed = (el: ParentNode, label: string) => menuItems(el).find((item) => item.textContent === label)
  /** A row of the "Open in ›" flyout (YAZ-3746 13AW): Right panel, New window, the other apps, Reveal in Finder. */
  const openIn = (el: ParentNode, label: string) => {
    click(itemNamed(el, 'Open in')!)
    return itemNamed(el, label)
  }
  let writeText: ReturnType<typeof vi.fn>
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

  beforeEach(() => {
    reveal.mockReset().mockResolvedValue({ path: expectedPath })
    writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true })
  })

  afterEach(() => {
    if (clipboardDescriptor === undefined) delete (navigator as unknown as Record<string, unknown>).clipboard
    else Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
  })

  it('selects the exact right-clicked cell first, then opens the table-owned actions at the pointer', () => {
    const openRight = vi.fn()
    const openBackground = vi.fn()
    const { el, onOpenFile, onChange } = mount(TYPED_BASE, { folder: testFolderHost({ openRight, openBackground }) })
    const cell = q<HTMLTableCellElement>(el, '[data-cell="0:0"]')
    const event = rightClick(cell, 120, 42)

    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(cell)
    expect(q<HTMLElement>(el, '.ctx-menu').style.left).toBe('120px')
    expect(q<HTMLElement>(el, '.ctx-menu').style.top).toBe('42px')
    // One order (YAZ-3746 13AW): the ways to open, "Open in ›" holding the rarer ones; the clipboard (13AI); Fill ›; the
    // row edits; the view (Filter ›, the freeze; Unfreeze rows only while rows are frozen); the page's Copy path last.
    expect(menuItems(el).map((item) => item.textContent)).toEqual(['Open', 'Open in new tab', 'Open in', 'Copy', 'Paste', 'Clear cells', 'Fill', 'Clear formatting', 'New row below', 'Filter', 'Freeze up to this row', 'Copy path', 'Copy link'])
    expect(openIn(el, 'Right panel')).toBeDefined()
    expect(itemNamed(el, 'Reveal in Finder')).toBeDefined()
    expect(onOpenFile).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('F: "Open", the first item, opens the exact row in the current tab (YAZ-2420 D26)', () => {
    const { el, onOpenFile } = mount(TYPED_BASE)
    rightClick(q(el, '[data-cell="0:1"]'))
    click(itemNamed(el, 'Open')!)

    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith(expectedPath)
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('opens the exact row in the right panel without replacing the current page', () => {
    const openRight = vi.fn()
    const { el, onOpenFile } = mount(TYPED_BASE, { folder: testFolderHost({ openRight }) })
    rightClick(q(el, '[data-cell="0:1"]'))
    click(openIn(el, 'Right panel')!)

    expect(openRight).toHaveBeenCalledExactlyOnceWith(expectedPath)
    expect(onOpenFile).not.toHaveBeenCalled()
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('does not turn an ordinary cell click into a right-panel open', () => {
    const openRight = vi.fn()
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ openRight }) })
    click(q(el, '[data-cell="0:1"]'))
    expect(openRight).not.toHaveBeenCalled()
  })

  it('opens the exact row in a background tab without replacing the current page', () => {
    const openBackground = vi.fn()
    const { el, onOpenFile } = mount(TYPED_BASE, { folder: testFolderHost({ openBackground }) })
    rightClick(q(el, '[data-cell="0:1"]'))
    click(itemNamed(el, 'Open in new tab')!)

    expect(openBackground).toHaveBeenCalledExactlyOnceWith(expectedPath)
    expect(onOpenFile).not.toHaveBeenCalled()
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('a row whose page has an id offers "Copy path" and no "Copy ID" (YAZ-2420 D31, table F)', () => {
    const records = TEST_RECORDS.map((r) => (r.path === expectedPath ? { ...r, id: 'k3m9x2pq7abc' } : r))
    const { el } = mount(TYPED_BASE, { records, folder: testFolderHost({ vaultRecords: records }) })
    rightClick(q(el, '[data-cell="0:1"]'))
    const labels = menuItems(el).map((item) => item.textContent)
    expect(labels).toContain('Copy path')
    expect(labels).not.toContain('Copy ID')
  })

  it('copies and reveals the row absolute path, closing after either command', () => {
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ openBackground: vi.fn() }) })
    rightClick(q(el, '[data-cell="0:1"]'))
    click(itemNamed(el, 'Copy path')!)
    expect(writeText).toHaveBeenCalledExactlyOnceWith(expectedPath)
    expect(el.querySelector('.ctx-menu')).toBeNull()

    rightClick(q(el, '[data-cell="0:1"]'))
    click(openIn(el, 'Reveal in Finder')!)
    expect(reveal).toHaveBeenCalledExactlyOnceWith({ path: expectedPath })
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('reports a stale Reveal through the folder notice instead of failing silently', async () => {
    const onNotice = vi.fn()
    reveal.mockRejectedValueOnce(new BridgeRequestError('NOT_FOUND', 'gone'))
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ openBackground: vi.fn(), onNotice }) })
    rightClick(q(el, '[data-cell="0:0"]'))
    click(openIn(el, 'Reveal in Finder')!)
    await act(async () => Promise.resolve())

    expect(onNotice).toHaveBeenCalledExactlyOnceWith(`Can't reveal "Agentic Agency" — it is no longer there`)
  })

  it('retargets to the latest row and dismisses on Escape or an outside press', () => {
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ openBackground: vi.fn() }) })
    rightClick(q(el, '[data-cell="0:0"]'))
    rightClick(q(el, '[data-cell="1:0"]'))
    click(itemNamed(el, 'Copy path')!)
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/vault/Content Pillars/1. Agentic Agency/The Levels of an Agency.md')

    rightClick(q(el, '[data-cell="0:0"]'))
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(el.querySelector('.ctx-menu')).toBeNull()

    rightClick(q(el, '[data-cell="0:0"]'))
    act(() => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('leaves the native menu alone inside an active typed editor', () => {
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ openBackground: vi.fn() }) })
    const cell = q<HTMLTableCellElement>(el, '[data-cell="0:1"]')
    doubleClick(cell)
    const event = rightClick(q(cell, '.view-cell-edit__input'))

    expect(event.defaultPrevented).toBe(false)
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('still opens on a checkbox because selecting a boolean is not typed edit mode', () => {
    const { el } = mount(TYPED_BASE, { folder: testFolderHost({ openBackground: vi.fn() }) })
    const checkbox = q<HTMLInputElement>(el, '[data-cell="0:2"] input[type="checkbox"]')
    const event = rightClick(checkbox)

    expect(event.defaultPrevented).toBe(true)
    expect(menuItems(el).map((item) => item.textContent)).toEqual(['Open', 'Open in new tab', 'Open in', 'Copy', 'Paste', 'Clear cells', 'Fill', 'Clear formatting', 'New row below', 'Filter', 'Freeze up to this row', 'Copy path', 'Copy link'])
  })

  it('targets the rendered record when file.name is hidden, grouped, or windowed', () => {
    const openRight = vi.fn()
    const hidden = mount('views:\n  - type: table\n    name: T\n    order:\n      - note.priority\n', { folder: testFolderHost({ openRight }) })
    rightClick(q(hidden.el, '[data-cell="0:0"]'))
    click(openIn(hidden.el, 'Right panel')!)
    expect(openRight).toHaveBeenLastCalledWith(expectedPath)

    act(() => root?.unmount())
    container?.remove()
    const grouped = mount('views:\n  - type: table\n    name: T\n    groupBy:\n      property: note.status\n', { folder: testFolderHost({ openRight }) })
    rightClick(q(grouped.el, '[data-cell="0:0"]'))
    click(openIn(grouped.el, 'Right panel')!)
    expect(openRight).toHaveBeenLastCalledWith('/vault/Content Pillars/1. Agentic Agency/The Levels of an Agency.md')

    act(() => root?.unmount())
    container?.remove()
    const windowedRecords = manyRecords()
    const windowed = mount('views:\n  - type: table\n    name: T\n', { records: windowedRecords, folder: testFolderHost({ vaultRecords: windowedRecords, openRight }) })
    rightClick(q(windowed.el, '[data-cell="0:0"]'))
    click(openIn(windowed.el, 'Right panel')!)
    expect(openRight).toHaveBeenLastCalledWith('/vault/n000.md')
  })

  it('keeps the exact record target when one page is fanned out into repeated grouped rows', () => {
    const openRight = vi.fn()
    const { el } = mount('views:\n  - type: table\n    name: T\n    groupBy:\n      property: note.tags\n', { folder: testFolderHost({ openRight }) })
    const repeated = [...el.querySelectorAll<HTMLButtonElement>('.view-table__name')].filter((link) => link.textContent === 'Agentic Agency')
    expect(repeated).toHaveLength(2)

    rightClick(repeated[1])
    click(openIn(el, 'Right panel')!)
    expect(openRight).toHaveBeenCalledExactlyOnceWith(expectedPath)
  })

  it('does not attach the row menu to headers, summaries, or spacer rows', () => {
    const { el } = mount('views:\n  - type: table\n    name: T\n    summaries:\n      note.priority: Sum\n', { records: manyRecords(), folder: testFolderHost({ vaultRecords: manyRecords(), openBackground: vi.fn() }) })
    for (const target of [q(el, 'tfoot td'), q(el, '.view-table__spacer td')]) {
      const event = rightClick(target)
      // No page text menu anywhere in the table (YAZ-3746 13AH): the right-click is taken, and no menu opens.
      expect(event.defaultPrevented).toBe(true)
      expect(el.querySelector('.ctx-menu')).toBeNull()
    }
    // A header opens its OWN menu (YAZ-1513, TableHeaderMenu.test.tsx) — never the row's page actions.
    rightClick(q(el, 'thead th'))
    expect(el.querySelector('.ctx-menu')).not.toBeNull()
    expect([...el.querySelectorAll('.ctx-menu [role="menuitem"]')].map((b) => b.textContent)).not.toContain('Open in')
  })
})

describe('column resize', () => {
  it('dragging a header handle previews the width and writes columnSize once on mouseup', () => {
    const { el, onChange, def, yaml } = mount(TYPED_BASE)
    const handle = el.querySelectorAll('.view-table__resize')[1] // note.priority
    mouse(handle, 'mousedown', 100)
    mouse(window, 'mousemove', 130)
    expect(onChange).not.toHaveBeenCalled()
    expect(q<HTMLElement>(el, '.view-table th:nth-child(3)').style.width).toBe('180px') // 150 default + 30
    // YAZ-3719 1B: no frame takes the mouse while the edge is held, so a release over a diagram still ends it.
    expect(document.body.classList.contains('drag-held')).toBe(true)
    mouse(window, 'mouseup', 130)
    expect(document.body.classList.contains('drag-held')).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(def().views[0].columnSize).toEqual({ 'note.priority': 180 })
    expect(yaml()).toContain('columnSize:')
    expect(yaml()).toContain('note.priority: 180')
  })

  it('YAZ-3719 1B: a right press on a header handle starts no drag', () => {
    const { el, onChange } = mount(TYPED_BASE)
    const handle = el.querySelectorAll('.view-table__resize')[1]
    act(() => void handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2, clientX: 100 })))
    expect(document.body.classList.contains('drag-held')).toBe(false)
    mouse(window, 'mousemove', 130)
    mouse(window, 'mouseup', 130)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('a drag starts from the stored width and clamps at the minimum', () => {
    const { el, def } = mount(`${TYPED_BASE.replace('name: T\n', 'name: T\n    columnSize:\n      note.priority: 90\n')}`)
    expect(q<HTMLElement>(el, '.view-table th:nth-child(3)').style.width).toBe('90px')
    const handle = el.querySelectorAll('.view-table__resize')[1]
    mouse(handle, 'mousedown', 200)
    mouse(window, 'mousemove', 0)
    mouse(window, 'mouseup', 0)
    expect(def().views[0].columnSize).toEqual({ 'note.priority': 40 }) // YAZ-4819: 40px, was 60px
  })

  it.each([0.5, 1, 1.25, 2])('turns a pointer drag into the same logical width at %× document zoom', (zoom) => {
    const { el, def } = mount(TYPED_BASE)
    const handle = el.querySelectorAll('.view-table__resize')[1]
    Object.defineProperty(handle, 'currentCSSZoom', { value: zoom, configurable: true })
    mouse(handle, 'mousedown', 100)
    mouse(window, 'mousemove', 100 + 40 * zoom)
    mouse(window, 'mouseup', 100 + 40 * zoom)
    expect(def().views[0].columnSize).toEqual({ 'note.priority': 190 })
  })

  it('only the dragged handle carries the active class, and none do once the drag ends', () => {
    const { el } = mount(TYPED_BASE)
    const active = () => [...el.querySelectorAll('.view-table__resize')].map((h) => h.className.includes('view-table__resize--active'))
    expect(active()).toEqual([false, false, false, false, false, false])
    mouse(el.querySelectorAll('.view-table__resize')[1], 'mousedown', 100)
    mouse(window, 'mousemove', 130)
    expect(active()).toEqual([false, true, false, false, false, false])
    mouse(window, 'mouseup', 130)
    expect(active()).toEqual([false, false, false, false, false, false])
  })

  it('YAZ-3746 13W: while an edge is held the wrap keeps its scroll width as a runner, and lets it go on release', () => {
    const { el } = mount(TYPED_BASE)
    const wrap = q<HTMLElement>(el, '.view-table-wrap')
    // jsdom lays nothing out: the scroll width is what the table measured at the press.
    Object.defineProperty(wrap, 'scrollWidth', { value: 1390, configurable: true })
    expect(wrap.hasAttribute('data-resizing')).toBe(false)
    expect(wrap.style.getPropertyValue('--view-table-slack')).toBe('')
    mouse(el.querySelectorAll('.view-table__resize')[1], 'mousedown', 100)
    mouse(window, 'mousemove', 40)
    expect(wrap.hasAttribute('data-resizing')).toBe(true)
    expect(wrap.style.getPropertyValue('--view-table-slack')).toBe('1390px')
    mouse(window, 'mouseup', 40)
    expect(wrap.hasAttribute('data-resizing')).toBe(false)
    expect(wrap.style.getPropertyValue('--view-table-slack')).toBe('')
  })
})

describe('vertical header pinning', () => {
  it('counter-scrolls the existing header against the outer page scroller', () => {
    const pinning = pinningHarness()

    pinning.scroll()
    expect(pinning.frames).toHaveLength(1)
    pinning.flush()
    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('80px')
  })

  it.each([0.5, 1, 1.25, 2])('counter-scrolls by the same logical offset at %× document zoom', (zoom) => {
    const pinning = pinningHarness({ zoom })

    pinning.scroll()
    pinning.flush()

    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('80px')
  })

  it('moves by whole device pixels, as the table block does: a part of a pixel showed a seam under the frozen rows (YAZ-4582)', () => {
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2)
    const pinning = pinningHarness({ tableTop: -80.3 })
    pinning.scroll()
    pinning.flush()
    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('80px')
    pinning.setTableTop(-80.6)
    pinning.scroll()
    pinning.flush()
    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('80.5px')
  })

  it('stays at the table start and releases at the table bottom', () => {
    const pinning = pinningHarness({ tableTop: 40, tableHeight: 200 })

    pinning.scroll()
    pinning.flush()
    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('0px')

    pinning.setTableTop(-400)
    pinning.scroll()
    pinning.flush()
    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('172px')
  })

  it('coalesces scroll events into one layout update per animation frame', () => {
    const pinning = pinningHarness()

    pinning.scroll(3)
    expect(pinning.frames).toHaveLength(1)
  })

  it('removes its scroll work and pending frame on unmount', () => {
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const pinning = pinningHarness({ frameId: 41 })

    pinning.scroll()
    expect(pinning.frames).toHaveLength(1)

    act(() => root?.unmount())
    root = null
    expect(cancelFrame).toHaveBeenCalledWith(41)
    expect(pinning.wrap.style.getPropertyValue('--view-table-header-y')).toBe('')

    pinning.scroll()
    expect(pinning.frames).toHaveLength(1)
  })

  it('observes the outer scroller blocks that can move the table', () => {
    const observed: Element[] = []
    class RecordingResizeObserver {
      observe(target: Element) {
        observed.push(target)
      }
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', RecordingResizeObserver)

    const pinning = pinningHarness()
    expect(observed).toContain(pinning.el.firstElementChild)
  })
})

describe('frozen columns', () => {
  const FROZEN_BASE = `views:
  - type: table
    name: T
    frozenColumns: 2
    order:
      - file.name
      - note.status
      - note.priority
    columnSize:
      file.name: 120
      note.status: 90
`

  it('sticks the first N real header, body and footer cells at cumulative live widths', () => {
    const { el } = mount(FROZEN_BASE)
    const header = [...el.querySelectorAll<HTMLElement>('.view-table thead th:not(.view-table__gutter)')]
    const body = cells(bodyRows(el)[0])
    const footer = [...el.querySelectorAll<HTMLElement>('.view-table tfoot td:not(.view-table__gutter)')]

    for (const row of [header, body, footer]) {
      expect(row.map((cell) => cell.classList.contains('view-table__frozen'))).toEqual([true, true, false])
      expect(row.map((cell) => cell.style.left)).toEqual(['44px', '164px', ''])
    }
  })

  it('moves later frozen columns during a resize preview and keeps the offset after the write', () => {
    const { el, def } = mount(FROZEN_BASE)
    const second = () => [
      q<HTMLElement>(el, '.view-table thead th:nth-child(3)'),
      q<HTMLElement>(el, '.view-table tbody tr:not(.view-table__spacer) td:nth-child(3)'),
      q<HTMLElement>(el, '.view-table tfoot td:nth-child(3)'),
    ]
    expect(second().map((cell) => cell.style.left)).toEqual(['164px', '164px', '164px'])

    mouse(el.querySelectorAll('.view-table__resize')[0], 'mousedown', 100)
    mouse(window, 'mousemove', 160)
    expect(second().map((cell) => cell.style.left)).toEqual(['224px', '224px', '224px'])
    mouse(window, 'mouseup', 160)

    expect(def().views[0].columnSize?.['file.name']).toBe(180)
    expect(second().map((cell) => cell.style.left)).toEqual(['224px', '224px', '224px'])
  })

  it('renders malformed counts safely as zero and clamps oversized counts to every visible column', () => {
    const malformed = mount(FROZEN_BASE.replace('frozenColumns: 2', 'frozenColumns: nope'))
    expect(malformed.el.querySelector('.view-table__frozen')).toBeNull()

    act(() => root?.unmount())
    container?.remove()
    const all = mount(FROZEN_BASE.replace('frozenColumns: 2', 'frozenColumns: 99'))
    expect([...all.el.querySelectorAll('.view-table thead th:not(.view-table__gutter)')].every((cell) => cell.classList.contains('view-table__frozen'))).toBe(true)
  })
})

describe('summary row', () => {
  const SUM_BASE = `summaries:
  Total: '"n=" + values.length'
views:
  - type: table
    name: T
    order:
      - file.name
      - note.priority
`

  it('the chooser lists built-ins plus custom names, writes view.summaries and shows the value', () => {
    const { el, onChange, def, yaml } = mount(SUM_BASE)
    click(byLabel(el, 'Summarize Priority'))
    const pop = q(el, '.view-popover')
    const items = [...pop.querySelectorAll('.view-popover__item')].map((b) => b.textContent)
    expect(items[0]).toBe('None')
    expect(items).toContain('Sum')
    expect(items).toContain('Total')
    click(byText(pop, '.view-popover__item', 'Sum'))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(def().views[0].summaries).toEqual({ 'note.priority': 'Sum' })
    expect(yaml()).toContain('note.priority: Sum')
    expect(el.querySelector('.view-popover')).toBeNull()
    expect(byLabel(el, 'Summarize Priority').textContent).toBe('Sum6') // priorities 2 + 1 + 3
  })

  it('a custom summary evaluates with values bound to the column; None deletes the key', () => {
    const { el, def, yaml } = mount(SUM_BASE.replace('name: T\n', 'name: T\n    summaries:\n      note.priority: Total\n'))
    expect(byLabel(el, 'Summarize Priority').textContent).toBe('Totaln=8')
    click(byLabel(el, 'Summarize Priority'))
    click(byText(el, '.view-popover__item', 'None'))
    expect(def().views[0].summaries).toBeUndefined()
    expect(yaml()).not.toContain('note.priority: Total')
  })
})

describe('keyboard navigation', () => {
  it('arrow keys move the focused cell; Enter on a file.name cell opens the page', () => {
    const { el, onOpenFile } = mount(TYPED_BASE)
    const cell = (r: number, c: number) => q<HTMLElement>(el, `[data-cell="${r}:${c}"]`)
    act(() => cell(0, 0).focus())
    press(cell(0, 0), 'ArrowRight')
    expect(document.activeElement).toBe(cell(0, 1))
    press(cell(0, 1), 'ArrowDown')
    expect(document.activeElement).toBe(cell(1, 1))
    press(cell(1, 1), 'ArrowLeft')
    expect(document.activeElement).toBe(cell(1, 0))
    press(cell(1, 0), 'ArrowUp')
    expect(document.activeElement).toBe(cell(0, 0))
    press(cell(0, 0), 'ArrowUp') // clamped at the edges
    expect(document.activeElement).toBe(cell(0, 0))
    press(cell(0, 0), 'ArrowDown')
    press(cell(1, 0), 'Enter')
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith('/vault/Content Pillars/1. Agentic Agency/The Levels of an Agency.md')
  })

  it('⌘⏎ and ⌥⏎ on a file.name cell follow the click rule: background tab, right panel (YAZ-1557)', () => {
    const openRight = vi.fn()
    const openBackground = vi.fn()
    const { el, onOpenFile } = mount(TYPED_BASE, { folder: testFolderHost({ openRight, openBackground }) })
    const cell = q<HTMLElement>(el, '[data-cell="0:0"]')
    act(() => cell.focus())
    press(cell, 'Enter', { metaKey: true })
    expect(openBackground).toHaveBeenCalledExactlyOnceWith('/vault/Content Pillars/1. Agentic Agency/Agentic Agency.md')
    press(cell, 'Enter', { altKey: true })
    expect(openRight).toHaveBeenCalledExactlyOnceWith('/vault/Content Pillars/1. Agentic Agency/Agentic Agency.md')
    press(cell, 'Enter', { shiftKey: true })
    expect(onOpenFile).not.toHaveBeenCalled()
  })

  it('Enter on a non-name cell starts editing instead of opening (5B, GRO-2142)', () => {
    const { el, onOpenFile } = mount(TYPED_BASE)
    const cell = q<HTMLElement>(el, '[data-cell="0:1"]')
    act(() => cell.focus())
    press(cell, 'Enter')
    expect(onOpenFile).not.toHaveBeenCalled()
    expect(cell.querySelector('input')).not.toBeNull()
  })
})

describe('row height', () => {
  it('rowHeight presets set the CSS variable on the table', () => {
    const tall = mount(TYPED_BASE.replace('name: T\n', 'name: T\n    rowHeight: tall\n'))
    expect(q<HTMLElement>(tall.el, '.view-table').style.getPropertyValue('--view-table-row-h')).toBe('68px')
    act(() => root?.unmount())
    container?.remove()
    const short = mount(TYPED_BASE)
    expect(q<HTMLElement>(short.el, '.view-table').style.getPropertyValue('--view-table-row-h')).toBe('28px')
  })
})

describe('windowing', () => {
  it('with more than 500 rows only a slice of <tr>s is in the DOM, padded by spacer rows', () => {
    const { el } = mount('views:\n  - type: table\n    name: T\n    frozenColumns: 1\n', { records: manyRecords() })
    expect(q(el, '.view-toolbar__count').textContent).toBe('600 items')
    expect(bodyRows(el).length).toBeLessThan(100)
    expect(links(el)[0]).toBe('n000')
    expect(links(el)).not.toContain('n599')
    const spacer = q<HTMLTableRowElement>(el, '.view-table__spacer')
    expect(spacer).not.toBeNull()
    expect(q<HTMLTableCellElement>(spacer, 'td').colSpan).toBe(3)
    expect(spacer.querySelector('.view-table__frozen')).toBeNull()
  })

  it('scrolling moves the rendered slice', () => {
    const { el } = mount('views:\n  - type: table\n    name: T\n', { records: manyRecords() })
    const wrap = q<HTMLElement>(el, '.view-table-wrap')
    act(() => {
      Object.defineProperty(wrap, 'scrollTop', { value: 5000, configurable: true })
      wrap.dispatchEvent(new Event('scroll', { bubbles: true }))
    })
    draw()
    expect(links(el)).not.toContain('n000')
    expect(bodyRows(el).length).toBeLessThan(100)
    expect(links(el).length).toBeGreaterThan(0)
  })

  // 499 pages and the "+ New" row (YAZ-4539) are 500 lines: windowing counts the row.
  it('500 lines or fewer render in full, no spacers', () => {
    const { el } = mount('views:\n  - type: table\n    name: T\n', { records: manyRecords(499) })
    expect(bodyRows(el)).toHaveLength(499)
    expect(el.querySelector('.view-table__spacer')).toBeNull()
  })
})

/**
 * The hover preview of the folder views (YAZ-3403 D9, YAZ-3743 D1, D2): Settings › Preview on hover › Folder views is
 * the ONE switch. Every layout shows the sidebar's panel beside the item; there is no per-view eye and no own card, and
 * an old `preview` key in a file changes nothing. These mount the whole `ViewsPane`, as the folder page does.
 */
describe('hover preview in folder views (YAZ-3403, YAZ-3743)', () => {
  const settle = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)).then(() => undefined))
  const hover = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
  const firstRow = (el: ParentNode): HTMLElement => {
    const row = q<HTMLElement>(el, 'td[data-cell]').closest('tr')
    if (row === null) throw new Error('no data row')
    return row
  }
  const pagePanel = () => document.body.querySelector('.page-preview')
  const on = { hoverPreview: true, previewScope: () => ({ root: '/vault', wikilinks: createWikilinkResolveSource(), textVars: {} }) }
  const TABLE = 'views:\n  - type: table\n    name: T\n    order:\n      - file.name\n'
  const unmount = () => {
    act(() => root?.unmount())
    container?.remove()
  }

  it('YAZ-3743 D1: with the setting on, every layout shows the shared panel beside the item', async () => {
    const layouts: [string, (el: ParentNode) => Element][] = [
      [TABLE, firstRow],
      ['views:\n  - type: board\n    name: B\n    groupBy:\n      property: note.status\n', (el) => q(el, '.view-board__card')],
      ['views:\n  - type: cards\n    name: C\n', (el) => q(el, '.view-card')],
      ['views:\n  - type: list\n    name: L\n', (el) => q(el, '.view-list__item')],
    ]
    for (const [text, item] of layouts) {
      const { el } = mount(text, on)
      hover(item(el))
      await settle(HOVER_PREVIEW_DWELL_MS + 50)
      expect(pagePanel(), text).not.toBeNull()
      unmount()
    }
  })

  it('YAZ-3743 D1: with the setting off, nothing opens', async () => {
    const { el } = mount(TABLE, { ...on, hoverPreview: false })
    hover(firstRow(el))
    await settle(HOVER_PREVIEW_DWELL_MS + 50)
    expect(pagePanel()).toBeNull()
  })

  it('YAZ-3743 D1, D2: no folder view has an eye, and an old `preview: true` key opens the shared panel, never a second card', async () => {
    for (const type of ['table', 'board', 'cards', 'list']) {
      const { el } = mount(`views:\n  - type: ${type}\n    name: V\n    preview: true\n`, on)
      expect(el.querySelector('[aria-label="Preview on hover"]'), type).toBeNull()
      unmount()
    }
    const { el } = mount(TABLE.replace('    order:', '    preview: true\n    order:'), on)
    hover(firstRow(el))
    await settle(HOVER_PREVIEW_DWELL_MS + 50)
    expect(pagePanel()).not.toBeNull()
    expect(document.body.querySelectorAll('.page-preview')).toHaveLength(1)
  })

  it('YAZ-3403 S32, S33: no panel opens while the Space panel shows', async () => {
    const { el } = mount(TABLE, on)
    spacePanel.shown = true
    try {
      hover(firstRow(el))
      await settle(HOVER_PREVIEW_DWELL_MS + 50)
      expect(pagePanel()).toBeNull()
    } finally {
      spacePanel.shown = false
    }
  })

  it('a right-click closes the panel and opens the page actions for that exact row', async () => {
    const openBackground = vi.fn()
    const { el } = mount(TABLE, { ...on, folder: testFolderHost({ openBackground }) })
    const target = firstRow(el)
    hover(target)
    await settle(HOVER_PREVIEW_DWELL_MS + 50)
    expect(pagePanel()).not.toBeNull()

    const cell = q(target, 'td[data-cell]')
    act(() => void cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 })))
    rightClick(cell)
    expect(pagePanel()).toBeNull()
    expect([...el.querySelectorAll('.ctx-menu [role="menuitem"]')].map((item) => item.textContent)).toEqual(['Open', 'Open in new tab', 'Open in', 'Copy', 'Paste', 'Clear cells', 'Fill', 'Clear formatting', 'New row below', 'Filter', 'Freeze up to this row', 'Copy path', 'Copy link'])
    click([...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === 'Open in new tab')!)
    expect(openBackground).toHaveBeenCalledExactlyOnceWith('/vault/Content Pillars/1. Agentic Agency/Agentic Agency.md')
  })
})
