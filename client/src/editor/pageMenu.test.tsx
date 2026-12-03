/**
 * A page's own right-click menu (YAZ-3653): the rows, when they are inert, what each one asks main
 * to run, the spelling rows, and the right-click that opens it (an image keeps the native menu).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@milkdown/kit/prose/view'
import { undo } from '@milkdown/kit/prose/history'
import type { MenuAction, MenuItem, MenuSection } from '../sidebar/menuSections'
import type { CopyAsMode } from '@shared/types'
import { caretIn, endOf, md, mount, posOf, runCommand, select, unmountAll } from './marks/markTestKit'
import { isOutlineItemCollapsed, toggleOutlineFold } from './outline/outlineFolding'
import { imageMenuSections, lineSections, misspellingOf, PageMenu, pageMenuSections, resetSpellWait, TABLE_HANDLE_MENU, wordAt } from './pageMenu'
import { SPELL_WAIT_FIRST_MS, SPELL_WAIT_MS } from '@shared/spelling'
import { editorViewCtx } from '@milkdown/kit/core'
import { CellSelection } from '@milkdown/kit/prose/tables'
import { createCrepe } from './createCrepe'
import { cardBlockViewOfDom } from './card/cardBlockView'
import { createWikilinkResolveSource } from './wikilink/wikilinkPlugin'
import { cellDOM, cellPos, mountPage as mountTable, mouseAt, unmountAll as unmountTables } from './table/tableTestKit'

let root: Root | null = null
afterEach(async () => {
  act(() => root?.unmount())
  root = null
  document.body.querySelectorAll('.ctx-overlay').forEach((el) => el.remove())
  // A page selection left by one test is read by the next page while its menu waits for guesses (YAZ-4464 D2).
  document.getSelection()?.removeAllRanges()
  // Each test is a new session: its first right-click waits the first ask's time (S8).
  resetSpellWait()
  await unmountAll()
  await unmountTables()
})

/** Each row as `label` (`*` when inert), a parent's flyout after it in brackets. */
const shape = (sections: MenuSection[]): string[][] =>
  sections.filter((s) => s.length > 0).map((s) => s.map((item: MenuItem) => item.children === undefined ? `${item.label}${item.disabled === true ? '*' : ''}` : `${item.label} [${item.children.map((g) => g.map((c) => `${c.label}${c.disabled === true ? '*' : ''}`).join(', ')).join(' | ')}]`))
const leaf = (sections: MenuSection[], id: string): MenuAction =>
  sections.flat().flatMap((item) => (item.children === undefined ? [item] : [item, ...item.children.flat()])).find((item) => item.id === id) as MenuAction

/** `posAtCoords` needs layout jsdom does not have: the pointer stands at `pos`. */
/** The page menu opens once a right-click's guesses come (YAZ-4464 D2): a few promise turns with a fake speller, no timer. */
const guessesAnswered = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve()
}
const pointAt = (view: EditorView, pos: number) => vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos, inside: -1 })
/** The misspelled word under the pointer, found as a right-click finds it: `wordAt`, then its guesses. */
const misspellingAt = async (view: EditorView, suggest: (word: string) => Promise<string[] | null>) => {
  const word = wordAt(view, 0, 0)
  return word === null ? null : misspellingOf(word, suggest)
}

describe('the page menu rows (YAZ-3653)', () => {
  it('a selection in an editable page: every row on, in the copy and paste groups', async () => {
    const { crepe, view } = await mount('* one\n* two\n')
    select(crepe, posOf(crepe, 'one'), endOf(crepe, 'two'))
    const run = vi.fn()
    const sections = pageMenuSections(view, null, run)
    expect(shape(sections)).toEqual([
      ['Cut', 'Copy', 'Copy as [Plain text, Markdown | Without folded lines]'],
      ['Paste', 'Paste as [Plain text, Markdown | Cells only*]'],
      ['Add link…'],
    ])
    expect(sections.flat().map((item) => item.hint)).toEqual(['⌘X', '⌘C', undefined, '⌘V', undefined, undefined])
    for (const id of ['cut', 'copy', 'copy-plain', 'copy-markdown', 'copy-visible', 'paste', 'paste-plain', 'paste-markdown']) leaf(sections, id).onSelect()
    expect(run.mock.calls.map(([action]) => action)).toEqual(['cut', 'copy', 'copy-plain', 'copy-markdown', 'copy-visible', 'paste', 'paste-plain', 'paste-markdown'])
  })

  it('no selection: Cut and the copies are inert; a read-only page: Cut and the pastes are', async () => {
    const { crepe, view } = await mount('* one\n')
    caretIn(crepe, 'one')
    expect(shape(pageMenuSections(view, null, vi.fn()))).toEqual([
      ['Cut*', 'Copy*', 'Copy as [Plain text*, Markdown* | Without folded lines*]'],
      ['Paste', 'Paste as [Plain text, Markdown | Cells only*]'],
    ])
    select(crepe, posOf(crepe, 'one'), endOf(crepe, 'one'))
    crepe.setReadonly(true)
    expect(shape(pageMenuSections(view, null, vi.fn()))).toEqual([
      ['Cut*', 'Copy', 'Copy as [Plain text, Markdown | Without folded lines]'],
      ['Paste*', 'Paste as [Plain text*, Markdown* | Cells only*]'],
    ])
  })

  it('a misspelled word: its guesses replace it (⌘Z undoes it) and Add to dictionary sends the word', async () => {
    const { crepe, view } = await mount('Fix teh typo\n')
    pointAt(view, posOf(crepe, 'teh') + 1)
    const suggest = vi.fn((word: string) => (word === 'teh' ? ['the', 'tea'] : null))
    const misspelling = await misspellingAt(view, async (word) => suggest(word))
    expect(misspelling).toEqual({ word: 'teh', from: posOf(crepe, 'teh'), to: endOf(crepe, 'teh'), suggestions: ['the', 'tea'] })
    const run = vi.fn()
    const sections = pageMenuSections(view, misspelling, run)
    expect(shape(sections)[0]).toEqual(['the', 'tea', 'Add to dictionary'])
    leaf(sections, 'add-word').onSelect()
    expect(run).toHaveBeenCalledExactlyOnceWith('add-word', 'teh')
    leaf(sections, 'guess-0').onSelect()
    expect(md(crepe)).toBe('Fix the typo\n')
    undo(view.state, view.dispatch)
    expect(md(crepe)).toBe('Fix teh typo\n')
  })

  it('a guess after the page changed under the open menu: the word is not there, nothing is replaced', async () => {
    const { crepe, view } = await mount('Fix teh typo\n')
    pointAt(view, posOf(crepe, 'teh') + 1)
    const misspelling = (await misspellingAt(view, async () => ['the']))!
    const sections = pageMenuSections(view, misspelling, vi.fn())
    view.dispatch(view.state.tr.insertText('Now ', 1))
    leaf(sections, 'guess-0').onSelect()
    expect(md(crepe)).toBe('Now Fix teh typo\n')
  })

  it('nothing selected, right-clicked in a bullet: Without folded lines stays on (it copies the bullet); outside one it is inert', async () => {
    const { crepe, view } = await mount('* one\n  * kid\n\nplain\n')
    caretIn(crepe, 'plain')
    const row = (pointer: number) => leaf(pageMenuSections(view, null, vi.fn(), pointer), 'copy-visible').disabled
    expect(row(posOf(crepe, 'kid'))).toBe(false)
    expect(row(posOf(crepe, 'plain'))).toBe(true)
    expect(leaf(pageMenuSections(view, null, vi.fn(), posOf(crepe, 'kid')), 'copy').disabled).toBe(true)
  })

  it('a word spelled right, a word in code, or no word: no spelling rows', async () => {
    const { crepe, view } = await mount('fine words\n\n```\nteh\n```\n')
    const suggest = vi.fn((word: string) => (word === 'teh' ? [] : null))
    pointAt(view, posOf(crepe, 'words') + 2)
    expect(await misspellingAt(view, async (word) => suggest(word))).toBeNull()
    pointAt(view, posOf(crepe, 'teh') + 1)
    expect(await misspellingAt(view, async (word) => suggest(word))).toBeNull()
    expect(suggest).toHaveBeenCalledOnce()
  })
})

describe('the right-click (YAZ-3653)', () => {
  async function open(markdown: string) {
    const mounted = await mount(markdown)
    window.yaseenDocs = { ...window.yaseenDocs, spell: { suggestions: async () => null } } as typeof window.yaseenDocs
    const host = document.createElement('div')
    document.body.append(host)
    act(() => {
      root = createRoot(host)
      root.render(<PageMenu view={mounted.view} />)
    })
    return mounted
  }
  /** A right-click, then the wait for its guesses (YAZ-4464 D2): the menu opens once they come. */
  const rightClick = async (target: Element) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })
    await act(async () => {
      target.dispatchEvent(event)
      await guessesAnswered()
    })
    return event
  }

  it('in the page: the app menu opens instead of the native one', async () => {
    const { crepe, view } = await open('* one\n')
    pointAt(view, posOf(crepe, 'one'))
    const event = await rightClick(view.dom.querySelector('p')!)
    expect(event.defaultPrevented).toBe(true)
    // The bullet's Turn into strip first (YAZ-3727 D15), then the clipboard rows.
    expect([...document.querySelectorAll('.ctx-menu [role=menuitem]')].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Bullet list', 'Numbered list', 'Checklist', 'Text', 'Cut', 'Copy', 'Copy as', 'Paste', 'Paste as'])
  })

  it('Without folded lines on a right-clicked bullet: main is asked, and the copy is that bullet without its folded lines', async () => {
    // Main's half, faked: `menu.edit('copy-visible')` asks the page's copy listener, as `menu:copy-as` does.
    const listeners: Array<(mode: CopyAsMode) => unknown> = []
    let answer: unknown
    const edit = vi.fn(async (_action: string, _word?: string) => {
      answer = listeners.map((listener) => listener('visible')).find((a) => a !== undefined)
    })
    window.yaseenDocs = { ...window.yaseenDocs, menu: { ...window.yaseenDocs?.menu, onCopyAs: (listener) => (listeners.push(listener), () => undefined), edit } } as typeof window.yaseenDocs
    const { crepe, view } = await open('* Tasks\n  * [ ] one\n    * hidden\n* Rules\n')
    expect(runCommand(crepe, toggleOutlineFold(posOf(crepe, 'one') - 2))).toBe(true)
    caretIn(crepe, 'Rules')
    view.focus()
    pointAt(view, posOf(crepe, 'Tasks'))
    await rightClick(view.dom.querySelector('p')!)
    const row = (label: string) => [...document.querySelectorAll<HTMLElement>('.ctx-menu [role=menuitem]')].find((b) => b.textContent === label)!
    act(() => row('Copy as').click())
    expect(row('Without folded lines').getAttribute('aria-disabled')).not.toBe('true')
    await act(async () => row('Without folded lines').click())
    expect(edit.mock.calls.map(([action]) => action)).toEqual(['copy-visible'])
    expect(answer).toMatchObject({ text: '• Tasks\n  ☐ one' })
  })

  it('on a link: only the link’s own menu opens (its right-click comes first)', async () => {
    const mounted = await mount('see [the site](https://example.com) here\n', { markdownLinkNav: { open: vi.fn(async () => undefined), onNotice: vi.fn() } })
    const host = document.createElement('div')
    document.body.append(host)
    act(() => {
      root = createRoot(host)
      root.render(<PageMenu view={mounted.view} />)
    })
    expect((await rightClick(mounted.view.dom.querySelector('a')!)).defaultPrevented).toBe(true)
    expect(document.querySelectorAll('.ctx-menu')).toHaveLength(1)
    expect(document.querySelector('.ctx-menu--editor')).not.toBeNull()
    document.querySelectorAll('.ctx-menu--editor').forEach((el) => el.remove())
  })

  it('M8: Escape closes the menu and gives the focus back to the page', async () => {
    const { crepe, view } = await open('* one\n')
    caretIn(crepe, 'one')
    view.focus()
    pointAt(view, posOf(crepe, 'one'))
    await rightClick(view.dom.querySelector('p')!)
    ;(document.activeElement as HTMLElement | null)?.blur()
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('.ctx-menu')).toBeNull()
    expect(view.hasFocus()).toBe(true)
  })

  it('D9: a word selected on the page that the page has not read yet turns Cut and Copy on', async () => {
    const { crepe, view } = await mount('* one two\n')
    caretIn(crepe, 'one')
    const text = view.dom.querySelector('p')!.firstChild!
    document.getSelection()!.setBaseAndExtent(text, 0, text, 3)
    expect(view.state.selection.empty).toBe(true)
    expect(shape(pageMenuSections(view, null, vi.fn()))[0]).toEqual(['Cut', 'Copy', 'Copy as [Plain text, Markdown | Without folded lines]'])
  })

  it('a table handle opens the same menu as a right-click in its cell, at the handle, on the cells it selected (YAZ-3820)', async () => {
    const { view } = await open('| h1 | h2 |\n| -- | -- |\n| a | b |\n')
    const labels = () => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].map((b) => b.textContent)
    // The handle selected column B, then asks for the menu at a cell of it in row 1.
    view.dispatch(view.state.tr.setSelection(CellSelection.colSelection(view.state.doc.resolve(cellPos(view, 0, 1)))))
    pointAt(view, cellPos(view, 0, 1) + 2)
    await rightClick(view.dom.querySelectorAll('th')[1]!)
    const fromCell = labels()
    expect(fromCell).toEqual(expect.arrayContaining(['Insert', 'Duplicate', 'Delete', 'Format', 'Sort']))
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('.ctx-menu')).toBeNull()
    act(() => void view.dom.dispatchEvent(new CustomEvent(TABLE_HANDLE_MENU, { bubbles: true, detail: { x: 70, y: 80, pos: cellPos(view, 0, 1) } })))
    // YAZ-4970: the handle's menu is the column's: its column actions at the top level, no row actions.
    expect(labels()).toEqual(['Cut', 'Copy', 'Paste', 'Copy as', 'Paste as', 'Insert column left', 'Insert column right', 'Duplicate column', 'Delete column', 'Clear cells', 'Merge cells', 'Format', 'Sort', 'Header row style', 'Freeze'])
    const menu = document.querySelector<HTMLElement>('.ctx-menu')!
    expect([menu.style.left, menu.style.top]).toEqual(['70px', '80px'])
    // An item acts on the cells the handle selected: the whole column goes.
    const remove = [...document.querySelectorAll<HTMLElement>('.ctx-menu [role=menuitem]')].find((b) => b.textContent === 'Delete column')!
    act(() => remove.click())
    expect(view.state.doc.firstChild!.firstChild!.childCount).toBe(1)
    expect(view.state.doc.firstChild!.textContent).toBe('h1a')
  })

  it('a click on the real column handle of the table block opens the menu with the Table part (YAZ-3820)', async () => {
    const { view } = await mountTable()
    window.yaseenDocs = { ...window.yaseenDocs, spell: { suggestions: async () => null } } as typeof window.yaseenDocs
    const host = document.createElement('div')
    document.body.append(host)
    act(() => {
      root = createRoot(host)
      root.render(<PageMenu view={view} />)
    })
    // Hover a cell of column B, so the handle belongs to it, then click the handle: the vendored DOM sends its event.
    mouseAt('pointermove', cellDOM(view, 1, 1).firstChild!, 150, 45)
    const handle = view.dom.querySelector<HTMLElement>('.milkdown-table-block [data-role="col-drag-handle"]')!
    act(() => void handle.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 7, clientY: 9 })))
    const labels = [...document.querySelectorAll('.ctx-menu [role=menuitem]')].map((b) => b.textContent)
    expect(labels).toContain('Sort')
    expect(labels).toContain('Delete column')
    expect((view.state.selection as CellSelection).isColSelection()).toBe(true)
  })

  it('on an image: the image\'s rows in the app menu (YAZ-3727 D22); Reveal only for a vault image', async () => {
    const edit = vi.fn(async (_action: string, _arg?: unknown) => undefined)
    window.yaseenDocs = { ...window.yaseenDocs, menu: { ...window.yaseenDocs?.menu, edit } } as typeof window.yaseenDocs
    const { view } = await open('* one\n')
    // A bare <img> put in the page's DOM: ProseMirror may redraw the line over it, so each right-click gets a new one.
    const imageAt = (src: string) => {
      const image = document.createElement('img')
      image.src = src
      view.dom.querySelector('p')!.append(image)
      return image
    }
    const row = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu [role=menuitem]')].find((b) => b.textContent === label)!
    expect((await rightClick(imageAt('https://example.com/a.png'))).defaultPrevented).toBe(true)
    expect([...document.querySelectorAll('.ctx-menu [role=menuitem]')].map((b) => `${b.textContent}${(b as HTMLButtonElement).disabled ? '*' : ''}`)).toEqual(['Copy image', 'Reveal in Finder*'])
    await act(async () => row('Copy image').click())
    expect(edit).toHaveBeenLastCalledWith('copy-image', { x: 40, y: 50 })
    await rightClick(imageAt('app://vault/root/a.png?from='))
    await act(async () => row('Reveal in Finder').click())
    expect(edit).toHaveBeenLastCalledWith('reveal-image', 'app://vault/root/a.png?from=')
  })
})

describe('a right-click on a line\'s text shows the bullet menu\'s rows too (YAZ-3727 D15)', () => {
  async function open(markdown: string, options: { onOpen?: () => void; suggest?: (word: string) => string[] | null } = {}) {
    const mounted = await mount(markdown, options.onOpen === undefined ? {} : { zoom: { title: () => 'Page', onOpen: options.onOpen } })
    window.yaseenDocs = { ...window.yaseenDocs, spell: { suggestions: async (word: string) => (options.suggest ?? (() => null))(word) } } as typeof window.yaseenDocs
    // A page's first change adds its empty last paragraph. An open page has it already; a fresh one would
    // add it while the menu waits for its guesses (YAZ-4464 D2), and the line rows refuse a changed page.
    act(() => mounted.view.dispatch(mounted.view.state.tr))
    const host = document.createElement('div')
    document.body.append(host)
    act(() => {
      root = createRoot(host)
      root.render(<PageMenu view={mounted.view} />)
    })
    return mounted
  }
  /** A right press on the text of `text`'s line, then its contextmenu. `between` runs in between: what the press selects. */
  async function rightClickOn(view: EditorView, at: number, between?: () => void) {
    pointAt(view, at)
    const target = view.domAtPos(at).node.parentElement!
    act(() => void target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 })))
    between?.()
    await act(async () => {
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }))
      await guessesAnswered()
    })
  }
  /** The menu's groups: each row's label, a strip's buttons as `<Checklist, Bullet list*, …>` (`*` lit). */
  const groups = () =>
    [...document.querySelectorAll('.ctx-menu > .ctx-menu__group')].map((group) =>
      [...group.children].map((el) =>
        el.classList.contains('ctx-menu__strip') ? `<${[...el.querySelectorAll('button')].map((b) => `${b.getAttribute('aria-label')}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join(', ')}>` : el.textContent,
      ),
    )
  // A list's lines are paragraphs, so Text lights with the list's button (YAZ-4369).
  const STRIP = (...lit: string[]) => `<${['Bullet list', 'Numbered list', 'Checklist', 'Text'].map((label) => (lit.includes(label) ? `${label}*` : label)).join(', ')}>`
  const CLIPBOARD = [['Cut', 'Copy', 'Copy as'], ['Paste', 'Paste as']]
  const press = (label: string) => act(() => document.querySelector<HTMLButtonElement>(`.ctx-menu__strip button[aria-label="${label}"]`)!.click())

  it('on a bullet with children: Open in new tab, the strip, the children rows, then the clipboard rows, in groups', async () => {
    const { crepe, view } = await open('* a\n  * kid\n* b\n', { onOpen: vi.fn() })
    await rightClickOn(view, posOf(crepe, 'a'))
    expect(groups()).toEqual([['Open in new tab'], [STRIP('Bullet list', 'Text')], ['Number children', 'Collapse all⌘⇧U', 'Expand all⌘⇧I', 'Collapse this level', 'Expand this level', 'Lock open'].map((label) => label.replace(/⌘.*/, '')), ...CLIPBOARD])
    // D19: no glyph, so no row is pushed right to line up after one.
    expect(document.querySelector('.ctx-menu')!.classList.contains('ctx-menu--glyphs')).toBe(false)
    // D17: no "⇧-click" hint here (on the text it only extends the selection), so the menu is no wider than the strip.
    expect([...document.querySelectorAll<HTMLElement>('.ctx-menu [role=menuitem]')].find((b) => b.textContent === 'Open in new tab')!.dataset.hint).toBeUndefined()
    // The strip's glyphs are the bullet menu's own SVGs.
    expect(document.querySelectorAll('.ctx-menu__strip button > svg')).toHaveLength(4)
  })

  it('a misspelled word: the spelling rows first, then the line\'s rows', async () => {
    const { crepe, view } = await open('* teh list\n', { suggest: (word) => (word === 'teh' ? ['the'] : null) })
    await rightClickOn(view, posOf(crepe, 'teh') + 1)
    expect(groups()).toEqual([['the', 'Add to dictionary'], [STRIP('Bullet list', 'Text')], ...CLIPBOARD])
  })

  it('a strip button changes the whole list, as on the dot, and closes the menu', async () => {
    const { crepe, view } = await open('* a\n* b\n* c\n')
    await rightClickOn(view, posOf(crepe, 'b'))
    press('Numbered list')
    expect(md(crepe)).toBe('1. a\n2. b\n3. c\n')
    expect(document.querySelector('.ctx-menu')).toBeNull()
  })

  it('the word the right press selected is no highlight: still the whole list', async () => {
    const { crepe, view } = await open('* a\n* bee\n* c\n')
    caretIn(crepe, 'a')
    await rightClickOn(view, posOf(crepe, 'bee') + 1, () => select(crepe, posOf(crepe, 'bee'), endOf(crepe, 'bee')))
    expect(groups()[0]).toEqual([STRIP('Bullet list', 'Text')])
    press('Numbered list')
    expect(md(crepe)).toBe('1. a\n2. bee\n3. c\n')
  })

  it('text highlighted before the right-click: only the highlighted lines change', async () => {
    const { crepe, view } = await open('* a\n* b\n* c\n')
    select(crepe, posOf(crepe, 'b'), endOf(crepe, 'c'))
    await rightClickOn(view, posOf(crepe, 'b'))
    press('Numbered list')
    expect(md(crepe)).toBe('* a\n\n1. b\n2. c\n')
  })

  it('the page selection moved after the menu read it: the strip changes the lines it showed lit (YAZ-4464, turnIntoRows)', async () => {
    const { crepe, view } = await open('* a\n* b\n* c\n')
    select(crepe, posOf(crepe, 'b'), endOf(crepe, 'c'))
    await rightClickOn(view, posOf(crepe, 'b'))
    // The menu waits for its guesses, and the page can read a new page selection in that time.
    caretIn(crepe, 'a')
    press('Numbered list')
    expect(md(crepe)).toBe('* a\n\n1. b\n2. c\n')
  })

  it('a plain line: the strip with Text lit, no Open in new tab; ⌘Z gives it back', async () => {
    const { crepe, view } = await open('p1\n\np2\n', { onOpen: vi.fn() })
    await rightClickOn(view, posOf(crepe, 'p2'))
    expect(groups()).toEqual([[STRIP('Text')], ...CLIPBOARD])
    press('Bullet list')
    expect(md(crepe)).toBe('p1\n\n* p2\n')
    undo(view.state, view.dispatch)
    expect(md(crepe)).toBe('p1\n\np2\n')
  })

  it('a right-click beside the text, in the gap after a checkbox: the bullet\'s rows (D22)', async () => {
    const { crepe, view } = await open('* [ ] a\n* [ ] b\n')
    // Inside the list item, before its line: where the gap between the box and the text resolves.
    expect(lineSections(view, posOf(crepe, 'a') - 1, view.state.selection).flat().filter((item) => item.kind === 'strip')).toHaveLength(1)
    await rightClickOn(view, posOf(crepe, 'a') - 1)
    expect(groups()[0]).toEqual([STRIP('Checklist', 'Text')])
  })

  it('on a fold chevron: the line\'s menu, as on its text, Collapse all and Expand all with the children rows; one ⌘Z (D23)', async () => {
    const { crepe, view } = await open('* a\n  * kid\n* b\n  * kid2\n')
    const chevron = document.createElement('span')
    chevron.className = 'outline-toggle'
    view.dom.querySelector('p')!.prepend(chevron)
    pointAt(view, posOf(crepe, 'a'))
    await act(async () => {
      chevron.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }))
      await guessesAnswered()
    })
    expect(groups().slice(0, 2)).toEqual([[STRIP('Bullet list', 'Text')], ['Number children', 'Collapse all', 'Expand all', 'Collapse this level', 'Expand this level', 'Lock open']])
    const items = () => {
      const found: number[] = []
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'list_item' && node.childCount > 1) found.push(pos)
      })
      return found.map((pos) => isOutlineItemCollapsed(view.state, pos))
    }
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu [role=menuitem]')].find((b) => b.textContent === 'Collapse all')!.click())
    expect(items()).toEqual([true, true])
    expect(document.querySelector('.ctx-menu')).toBeNull()
    // ⌘Z through the editor's keymaps: the fold-all's own undo (`foldAllHotkeys.ts`), not the text history.
    const cmdZ = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', keyCode: 90, metaKey: true, bubbles: true, cancelable: true })
    view.someProp('handleKeyDown', (handler) => handler(view, cmdZ))
    expect(items()).toEqual([false, false])
  })

  it('a right-click in the indent left of a child line: the child\'s rows, not its parent\'s (6B nit)', async () => {
    const { crepe, view } = await open('* a\n  1. kid\n  2. kid2\n')
    // Right before the child list, inside "a"; and between the two children.
    await rightClickOn(view, posOf(crepe, 'kid') - 3)
    expect(groups()[0]).toEqual([STRIP('Numbered list', 'Text')])
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await rightClickOn(view, posOf(crepe, 'kid2') - 2)
    press('Bullet list')
    expect(md(crepe)).toBe('* a\n  * kid\n  * kid2\n')
  })

  // 6B1 (YAZ-4019): the real arrow is a widget left of the text box, where `posAtCoords` finds no line.
  it.each([
    ['a bullet', '* a\n  * kid\n* b\n', '.outline-toggle', ['Bullet list', 'Text']],
    ['a heading', '# H\n\ntext\n', '.heading-toggle', []],
  ])('on the real fold arrow of %s: the line\'s menu with Collapse all (D23)', async (_, markdown, arrow, lit) => {
    const { view } = await open(markdown)
    vi.spyOn(view, 'posAtCoords').mockReturnValue(null)
    const toggle = view.dom.querySelector(arrow)!
    await act(async () => {
      toggle.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 2, clientY: 50 }))
      await guessesAnswered()
    })
    expect(groups()[0]).toEqual([STRIP(...lit)])
    expect(groups()[1]).toEqual(expect.arrayContaining(['Collapse all', 'Expand all']))
  })

  it('in a code block or a table cell: no line rows', async () => {
    const { crepe, view } = await open('```\ncode\n```\n')
    await rightClickOn(view, posOf(crepe, 'code') + 1)
    expect(document.querySelector('.ctx-menu__strip')).toBeNull()
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    const table = await mountTable('| h1 | h2 |\n| -- | -- |\n| a | b |\n')
    expect(lineSections(table.view, cellPos(table.view, 1, 0) + 2, table.view.state.selection)).toEqual([])
  })

  it('a page that cannot change: no strip and no children rows; Open in new tab stays', async () => {
    const { crepe, view } = await open('* a\n  * kid\n', { onOpen: vi.fn() })
    crepe.setReadonly(true)
    await rightClickOn(view, posOf(crepe, 'a'))
    expect(groups()[0]).toEqual(['Open in new tab'])
    expect(document.querySelector('.ctx-menu__strip')).toBeNull()
  })

  it('the page changed under the open menu: a strip button changes nothing', async () => {
    const { crepe, view } = await open('* a\n* b\n')
    await rightClickOn(view, posOf(crepe, 'a'))
    const button = document.querySelector<HTMLButtonElement>('.ctx-menu__strip button[aria-label="Numbered list"]')!
    view.dispatch(view.state.tr.insertText('x', endOf(crepe, 'b')))
    act(() => button.click())
    expect(md(crepe)).toBe('* a\n* bx\n')
  })
})

describe('the right-click waits for its guesses (YAZ-4464 D2)', () => {
  /** A speller whose answers the test gives, one ask at a time. */
  function deferredSpeller() {
    const asks: Array<{ word: string; answer: (guesses: string[] | null) => void }> = []
    const suggestions = (word: string) => new Promise<string[] | null>((answer) => void asks.push({ word, answer }))
    return { asks, suggestions }
  }
  async function open(markdown: string, suggestions: (word: string) => Promise<string[] | null>) {
    const mounted = await mount(markdown)
    window.yaseenDocs = { ...window.yaseenDocs, spell: { suggestions } } as typeof window.yaseenDocs
    act(() => mounted.view.dispatch(mounted.view.state.tr))
    const host = document.createElement('div')
    document.body.append(host)
    act(() => {
      root = createRoot(host)
      root.render(<PageMenu view={mounted.view} />)
    })
    return mounted
  }
  const rightClick = (view: EditorView, at: number) => {
    pointAt(view, at)
    act(() => void view.dom.querySelector('p')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
  }
  const answered = (answer: () => void) => act(async () => {
    answer()
    await guessesAnswered()
  })
  const rows = () => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].map((b) => b.getAttribute('aria-label') ?? b.textContent)

  it('opens when the guesses come, with them at the top', async () => {
    const speller = deferredSpeller()
    const { crepe, view } = await open('Why relavent\n', speller.suggestions)
    rightClick(view, posOf(crepe, 'relavent') + 1)
    expect(document.querySelector('.ctx-menu')).toBeNull()
    expect(speller.asks.map((a) => a.word)).toEqual(['relavent'])
    await answered(() => speller.asks[0].answer(['relevant']))
    expect(rows().slice(0, 2)).toEqual(['relevant', 'Add to dictionary'])
  })

  it('past the wait it opens with no spelling rows', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const { crepe, view } = await open('Why relavent\n', () => new Promise(() => undefined))
      rightClick(view, posOf(crepe, 'relavent') + 1)
      await act(async () => {
        vi.advanceTimersByTime(SPELL_WAIT_FIRST_MS)
        await guessesAnswered()
      })
      expect(rows()).toContain('Cut')
      expect(rows()).not.toContain('Add to dictionary')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a page that changed while it waited opens no menu', async () => {
    const speller = deferredSpeller()
    const { crepe, view } = await open('Why relavent\n', speller.suggestions)
    rightClick(view, posOf(crepe, 'relavent') + 1)
    act(() => view.dispatch(view.state.tr.insertText('Now ', 1)))
    await answered(() => speller.asks[0].answer(['relevant']))
    expect(document.querySelector('.ctx-menu')).toBeNull()
  })

  it.each([
    ['the latest answer comes first', [1, 0]],
    ['the first answer comes first', [0, 1]],
  ])('only the latest right-click opens a menu: %s', async (_, order) => {
    const speller = deferredSpeller()
    const { crepe, view } = await open('Why relavent and teh\n', speller.suggestions)
    rightClick(view, posOf(crepe, 'relavent') + 1)
    rightClick(view, posOf(crepe, 'teh') + 1)
    const answers = [['relevant'], ['the']]
    await answered(() => speller.asks[order[0]].answer(answers[order[0]]))
    // The first right-click's answer alone opens nothing: a newer one waits.
    if (order[0] === 0) expect(document.querySelector('.ctx-menu')).toBeNull()
    await answered(() => speller.asks[order[1]].answer(answers[order[1]]))
    expect(rows()[0]).toBe('the')
    expect(document.querySelectorAll('.ctx-menu')).toHaveLength(1)
  })

  it(`waits ${SPELL_WAIT_FIRST_MS} ms until the first answer comes, then ${SPELL_WAIT_MS} ms (S8)`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const speller = deferredSpeller()
      const { crepe, view } = await open('Why relavent\n', speller.suggestions)
      const waited = (ms: number) => act(async () => {
        vi.advanceTimersByTime(ms)
        await guessesAnswered()
      })
      const shut = () => act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
      const menuOpen = () => document.querySelector('.ctx-menu') !== null
      // No answer to the first ask: the menu opens at 1 s, and the next ask still waits 1 s.
      for (let ask = 0; ask < 2; ask++) {
        rightClick(view, posOf(crepe, 'relavent') + 1)
        await waited(SPELL_WAIT_FIRST_MS - 1)
        expect(menuOpen()).toBe(false)
        await waited(1)
        expect(rows()).not.toContain('Add to dictionary')
        shut()
      }
      // The first answer comes, in time: from now on a right-click waits 400 ms.
      rightClick(view, posOf(crepe, 'relavent') + 1)
      await waited(SPELL_WAIT_MS)
      expect(menuOpen()).toBe(false)
      await answered(() => speller.asks[2].answer(['relevant']))
      expect(rows()[0]).toBe('relevant')
      shut()
      rightClick(view, posOf(crepe, 'relavent') + 1)
      await waited(SPELL_WAIT_MS - 1)
      expect(menuOpen()).toBe(false)
      await waited(1)
      expect(rows()).toContain('Cut')
      expect(rows()).not.toContain('Add to dictionary')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a menu still waiting when the page goes (another tab) opens nothing (S9)', async () => {
    const speller = deferredSpeller()
    const { crepe, view } = await open('Why relavent\n', speller.suggestions)
    rightClick(view, posOf(crepe, 'relavent') + 1)
    const other = await mount('Other page\n')
    act(() => root!.render(<PageMenu view={other.view} />))
    await answered(() => speller.asks[0].answer(['relevant']))
    expect(document.querySelector('.ctx-menu')).toBeNull()
  })

  it.each([
    ['a click', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['a key', () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))],
  ])('%s anywhere while the menu waits: it opens nothing (S9)', async (_, moveOn) => {
    const speller = deferredSpeller()
    const { crepe, view } = await open('Why relavent\n', speller.suggestions)
    rightClick(view, posOf(crepe, 'relavent') + 1)
    act(moveOn)
    await answered(() => speller.asks[0].answer(['relevant']))
    expect(document.querySelector('.ctx-menu')).toBeNull()
    // The next right-click opens as usual.
    rightClick(view, posOf(crepe, 'relavent') + 1)
    await answered(() => speller.asks[1].answer(['relevant']))
    expect(rows()[0]).toBe('relevant')
  })

  it('on no word or on an image it opens at once and asks nothing (S11)', async () => {
    const suggestions = vi.fn(() => new Promise<string[] | null>(() => undefined))
    const { crepe, view } = await open('Why 2026\n', suggestions)
    rightClick(view, posOf(crepe, '2026') + 1)
    expect(rows()).toContain('Cut')
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    const image = document.createElement('img')
    image.src = 'https://example.com/a.png'
    view.dom.querySelector('p')!.append(image)
    act(() => void image.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    expect(rows()).toEqual(['Copy image', 'Reveal in Finder'])
    expect(suggestions).not.toHaveBeenCalled()
  })

  it('a guess keeps the case macOS gives and the marks of the word (idea 14)', async () => {
    const { crepe, view } = await mount('Why **Relavent** now\n')
    pointAt(view, posOf(crepe, 'Relavent') + 1)
    const misspelling = (await misspellingAt(view, async () => ['Relevant']))!
    leaf(pageMenuSections(view, misspelling, vi.fn()), 'guess-0').onSelect()
    expect(md(crepe)).toBe('Why **Relevant** now\n')
  })

  it('YAZ-6000 (S1 + S2): on an inline card, View-mode pill right-click opens the link menu and Edit-mode text/table right-click routes PageMenu to the inner card view', async () => {
    const source = createWikilinkResolveSource()
    source.update((t) => (t === 'Known' ? '/vault/Known.md' : null), undefined, undefined, true)
    const nav = { root: '/vault', createFolder: () => '', openCurrent: vi.fn(), openBackground: vi.fn(), onNotice: vi.fn() }
    const el = document.createElement('div')
    document.body.append(el)
    const crepe = createCrepe({
      root: el,
      defaultValue: '```card\nSee [[Known]]\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n---\nBack\n```\n<!-- card: WIKI-1 -->\n',
      wikilinks: source,
      wikilinkNav: nav,
    })
    await crepe.create()
    try {
      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      window.yaseenDocs = { ...window.yaseenDocs, spell: { suggestions: async () => null } } as typeof window.yaseenDocs
      const host = document.createElement('div')
      document.body.append(host)
      act(() => {
        root = createRoot(host)
        root.render(<PageMenu view={view} />)
      })

      // S2: right-click a View-mode pill inside the inline card opens the link menu (not outer PageMenu).
      const pill = el.querySelector<HTMLElement>('.card [data-card-link="Known"]')!
      expect(pill).not.toBeNull()
      act(() => void pill.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })))
      const linkItems = [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu--editor .ctx-menu__item')].map((b) => b.textContent)
      expect(linkItems).toEqual(['Open', 'Open in new tab', 'Copy name', 'Copy path', 'Copy link'])
      expect(document.querySelector('.ctx-menu:not(.ctx-menu--editor)')).toBeNull()
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

      // S1: open Edit card and dispatch TABLE_HANDLE_MENU from the inner card editor's table -> PageMenu uses the inner view!
      const cardView = cardBlockViewOfDom(el.querySelector('.card'))!
      cardView.edit()
      await cardView.cardEditor!.ready
      const innerView = cardView.cardEditor!.view()!
      const innerTableCell = cellPos(innerView, 0, 1)
      innerView.dispatch(innerView.state.tr.setSelection(CellSelection.colSelection(innerView.state.doc.resolve(innerTableCell))))
      act(() => void innerView.dom.dispatchEvent(new CustomEvent(TABLE_HANDLE_MENU, { bubbles: true, detail: { x: 70, y: 80, pos: innerTableCell } })))
      const tableLabels = [...document.querySelectorAll<HTMLElement>('.ctx-menu [role=menuitem]')].map((b) => b.textContent)
      expect(tableLabels).toContain('Delete column')
      expect(tableLabels).toContain('Sort')
      host.remove()
    } finally {
      await crepe.destroy()
      el.remove()
    }
  })
})

describe('picture Position menu on right-click (YAZ-6424)', () => {
  it('imageMenuSections stays backward-compatible without onAlign and adds Position flyout with icons and active checkmark when provided', () => {
    const run = vi.fn()
    const plain = imageMenuSections({ src: 'app://vault/v/a.png', x: 10, y: 20 }, run)
    expect(plain).toHaveLength(1)
    expect(shape(plain)).toEqual([['Copy image', 'Reveal in Finder']])

    const onAlign = vi.fn()
    const withPos = imageMenuSections({ src: 'app://vault/v/a.png', x: 10, y: 20, align: 'center', onAlign }, run)
    expect(withPos).toHaveLength(2)
    expect(shape(withPos)).toEqual([['Copy image', 'Reveal in Finder'], ['Position [App default, Left, Center, Right]']])

    const posParent = withPos[1]![0]!
    expect(posParent.id).toBe('image-position')
    expect(posParent.icon).toBeDefined()
    const choices = posParent.children![0]!
    expect(choices.map((c) => [c.label, c.hint, c.icon !== undefined])).toEqual([
      ['App default', undefined, false],
      ['Left', undefined, true],
      ['Center', '✓', true],
      ['Right', undefined, true],
    ])

    choices.find((c) => c.label === 'Right')!.onSelect()
    choices.find((c) => c.label === 'App default')!.onSelect()
    expect(onAlign.mock.calls).toEqual([['right'], [null]])
  })

  async function openImagePage(markdown: string, reading = false) {
    const mounted = await mount(markdown, { image: { root: '/v', pagePath: '/v/Page.md' } })
    window.yaseenDocs = { ...window.yaseenDocs, spell: { suggestions: async () => null } } as typeof window.yaseenDocs
    // Match `open()` above: flush the trailing-paragraph transaction before opening a menu on a list.
    act(() => mounted.view.dispatch(mounted.view.state.tr))
    const host = document.createElement('div')
    document.body.append(host)
    act(() => {
      root = createRoot(host)
      root.render(<PageMenu view={mounted.view} reading={reading} />)
    })
    return { ...mounted, host }
  }

  const rightClickImg = async (img: Element) => {
    await act(async () => {
      img.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }))
      await guessesAnswered()
    })
  }

  const menuItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu [role=menuitem]')].find((b) => b.textContent === label)

  it('shows Position flyout on a standalone lone picture, updates alt while preserving width, and reflects active checkmark', async () => {
    const { crepe, view } = await openImagePage('![Shot|320](images/shot.png)\n')
    const img = view.dom.querySelector('.image-view img')!
    expect(img).not.toBeNull()

    await rightClickImg(img)
    expect(document.querySelectorAll('.ctx-menu > .ctx-menu__group')).toHaveLength(2)
    const posBtn = menuItem('Position')!
    expect(posBtn).toBeDefined()
    expect(posBtn.querySelector('svg')?.getAttribute('width')).toBe('14')

    act(() => posBtn.click())
    expect(menuItem('App default')?.dataset.hint).toBe('✓')
    expect(menuItem('Center')?.querySelector('svg')?.getAttribute('width')).toBe('14')
    act(() => menuItem('Center')!.click())
    expect(md(crepe)).toBe('![Shot|320 align=center](images/shot.png)\n')

    await rightClickImg(view.dom.querySelector('.image-view img')!)
    act(() => menuItem('Position')!.click())
    expect(menuItem('Center')?.dataset.hint).toBe('✓')
    act(() => menuItem('Right')!.click())
    expect(md(crepe)).toBe('![Shot|320 align=right](images/shot.png)\n')

    await rightClickImg(view.dom.querySelector('.image-view img')!)
    act(() => menuItem('Position')!.click())
    act(() => menuItem('App default')!.click())
    expect(md(crepe)).toBe('![Shot|320](images/shot.png)\n')
  })

  it('shows Position flyout on a bullet-nested lone picture', async () => {
    const { crepe, view } = await openImagePage('* ![Shot](images/shot.png)\n')
    await rightClickImg(view.dom.querySelector('.image-view img')!)
    act(() => menuItem('Position')!.click())
    act(() => menuItem('Center')!.click())
    expect(md(crepe)).toBe('* ![Shot|align=center](images/shot.png)\n')
  })

  it('omits Position on inline-with-text pictures, folded image bullets, read-only pages, and reading mode', async () => {
    const inlinePage = await openImagePage('Before ![Shot](images/shot.png) after\n')
    await rightClickImg(inlinePage.view.dom.querySelector('.image-view img')!)
    expect(menuItem('Position')).toBeUndefined()
    expect(menuItem('Copy image')).toBeDefined()
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    act(() => root?.unmount())
    root = null

    const foldedPage = await openImagePage('* ![Shot](images/shot.png)\n')
    let itemPos = -1
    foldedPage.view.state.doc.descendants((node, pos) => {
      if (itemPos === -1 && node.type.name === 'list_item') itemPos = pos
    })
    expect(runCommand(foldedPage.crepe, toggleOutlineFold(itemPos))).toBe(true)
    await rightClickImg(foldedPage.view.dom.querySelector('.image-view img')!)
    expect(menuItem('Position')).toBeUndefined()
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

    // Unfold, then switch to read-only: still no Position.
    expect(runCommand(foldedPage.crepe, toggleOutlineFold(itemPos))).toBe(true)
    foldedPage.crepe.setReadonly(true)
    await rightClickImg(foldedPage.view.dom.querySelector('.image-view img')!)
    expect(menuItem('Position')).toBeUndefined()
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    act(() => root?.unmount())
    root = null

    // Reading mode (`reading={true}`): no Position even on an editable view.
    const readingPage = await openImagePage('![Shot](images/shot.png)\n', true)
    await rightClickImg(readingPage.view.dom.querySelector('.image-view img')!)
    expect(menuItem('Position')).toBeUndefined()
  })
})
