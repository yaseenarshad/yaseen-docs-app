/**
 * The one link menu (YAZ-3740) on a real editor, for each kind of link: the exact rows, their order, their groups
 * and their hints, and that each new row calls App's door with the link's target. Its flyout ("Open in ▸",
 * YAZ-3901) on `openMenuAt`: pointer and keys. A missing page and an ID of another vault of the window (YAZ-3905):
 * their menus (their pills are `wikilinkPlugin.test.ts`'s).
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx } from '@milkdown/kit/core'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { IndexRecord } from '@shared/types'
import { SWITCH_MS } from '../sidebar/ContextMenu'
import { applyMenuIcons, resetMenuIconsForTest } from '../views/view/menuIconsStore'
import { createCrepe, getMarkdownForSave } from './createCrepe'
import { openMenuAt, type LinkActions } from './linkMenu'
import type { MarkdownLinkNav } from './markdownLink'
import { WIKILINK_CLASS, createWikilinkResolveSource, type VaultsOfLetters } from './wikilink/wikilinkPlugin'

const record = (path: string, title: string, id?: string): IndexRecord => ({
  path, name: path.slice(path.lastIndexOf('/') + 1), basename: 'x', title, folder: '', ext: 'md', size: 1, ctime: 1, mtime: 1,
  ...(id === undefined ? {} : { id }), properties: {}, aliases: [], tags: [], links: [], embeds: [],
})

const PAGE = '/vault/AR v2 plan.md'
const ROAD = '/vault/Plans/Road Map.md'
const DIR = '/vault/Projects'
const records = [record(PAGE, 'AR v2 plan', 'YAS-466'), record(ROAD, 'Road Map')]
const folders = [record(`${DIR}/.folder.md`, 'Projects')]
const paths: Record<string, string> = { 'yas-466': PAGE, 'plans/road map': ROAD, projects: DIR }
const resolve = (target: string) => paths[target.toLowerCase()] ?? null
/** The window's other vaults: one uses `INL`, two use `TWO`. */
const vaultsOf: VaultsOfLetters = (letters) => (letters === 'INL' ? ['In-harness-lab'] : letters === 'TWO' ? ['Alpha', 'Beta'] : [])

type Doors = { [K in keyof Required<LinkActions>]: Mock }
/** App's doors (`linkActions`): the page is a favorite and not in focus. */
const doors = (): Doors => ({
  showInSidebar: vi.fn(),
  listState: vi.fn(() => ({ favorite: true, focus: false })),
  toggleFavorite: vi.fn(),
  toggleFocus: vi.fn(),
  openNewWindow: vi.fn(),
  openVsCode: vi.fn(),
  openDefault: vi.fn(),
  reveal: vi.fn(),
})

const mounted: Array<{ crepe: Crepe; root: HTMLElement }> = []

async function mountWith(markdown: string, options: (acts: Doors) => Partial<Parameters<typeof createCrepe>[0]>) {
  const acts = doors()
  const root = document.createElement('div')
  document.body.appendChild(root)
  const crepe = createCrepe({ root, defaultValue: markdown, ...options(acts) })
  await crepe.create()
  mounted.push({ crepe, root })
  return { crepe, root, acts, view: crepe.editor.action((ctx) => ctx.get(editorViewCtx)) }
}

/** A page of a vault that uses IDs (`YAS`), with App's doors unless `withDoors` is false. */
async function mount(markdown: string, withDoors = true, letters: VaultsOfLetters = vaultsOf) {
  const source = createWikilinkResolveSource()
  source.update(resolve, records, folders, true, ['YAS'])
  const onNotice = vi.fn()
  const m = await mountWith(markdown, (acts) => ({
    wikilinks: source,
    wikilinkNav: { ...(withDoors ? acts : {}), root: '/vault', createFolder: () => '', openCurrent: vi.fn(), openBackground: vi.fn(), onNotice },
    vaultsOfLetters: letters,
  }))
  return { ...m, onNotice }
}

/** A page with one Markdown link; `inApp` finds `/Other/Plan.md` for a relative href. */
async function mountMarkdown(markdown: string, extra: Partial<MarkdownLinkNav> = {}) {
  const nav: Partial<MarkdownLinkNav> = { open: vi.fn(), copy: vi.fn().mockResolvedValue(undefined), onNotice: vi.fn(), ...extra }
  const m = await mountWith(markdown, (acts) => {
    Object.assign(nav, acts, {
      inApp: (href: string) => (href.startsWith('../') ? '/Other/Plan.md' : null),
      vaultPath: (href: string) => (href.startsWith('../') ? '/Other/Plan.md' : null),
      vaultTag: () => 'Other Vault',
      icon: () => ({ class: 'file-icon' }),
      openPath: vi.fn(),
    })
    return { markdownLinkNav: nav as MarkdownLinkNav }
  })
  return { ...m, nav: nav as MarkdownLinkNav & { copy: Mock; onNotice: Mock } }
}

afterEach(async () => {
  resetMenuIconsForTest()
  for (const m of mounted.splice(0)) {
    await m.crepe.destroy()
    m.root.remove()
  }
  document.querySelectorAll('.ctx-menu--editor').forEach((el) => el.remove())
})

let writeText: Mock
beforeEach(() => {
  writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true })
})

const popupOf = (view: EditorView) => view.dom.parentElement!.querySelector<HTMLElement>('.ctx-menu--editor')!

/**
 * A menu as it reads: a label row in brackets, a line as ──, a parent with ▸, a hint after a ·. The flyout is
 * not part of its parent's menu.
 */
function shape(menu: HTMLElement): string[] {
  return Array.from(menu.children).map((el) => {
    if (el.classList.contains('document-zoom__divider')) return '──'
    const button = (el.matches('button') ? el : el.querySelector(':scope > button')) as HTMLButtonElement
    const text = button.disabled ? `(${button.textContent})` : `${button.textContent}${button.getAttribute('aria-haspopup') === 'menu' ? ' ▸' : ''}`
    return button.dataset.hint === undefined ? text : `${text} · ${button.dataset.hint}`
  })
}

const span = (root: HTMLElement, text: string) => {
  const found = Array.from(root.querySelectorAll(`.${WIKILINK_CLASS}`)).find((el) => el.textContent === text)
  if (found === undefined) throw new Error(`no .wikilink showing "${text}"`)
  return found
}
const rightClick = (target: Element) => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }))
/** The right-click menu of the link showing `text`. */
function menuOf(root: HTMLElement, view: EditorView, text: string): HTMLElement {
  rightClick(span(root, text))
  return popupOf(view)
}
const rowOf = (menu: HTMLElement, label: string) => Array.from(menu.querySelectorAll<HTMLButtonElement>('.ctx-menu__item')).find((row) => row.textContent === label)!
/** The flyout of the menu's "Open in", opened by a click. */
function flyoutOf(menu: HTMLElement): HTMLElement {
  rowOf(menu, 'Open in').click()
  return menu.querySelector<HTMLElement>('.ctx-menu__sub')!
}

const OPEN_IN = ['VS Code', 'Default app', '──', 'Reveal in Finder']

describe('the one link menu, for each kind of link (YAZ-3740)', () => {
  it('an ID link: its title and ID, the Open rows, the copy rows with what each copies, the lists and Open in ▸, then Edit and Remove', async () => {
    const { root, view } = await mount('pad [[YAS-466]] tail\n')
    const menu = menuOf(root, view, 'AR v2 plan')
    expect(shape(menu)).toEqual([
      '(ID: YAS-466)', '──', // only what the pill hides (YAZ-3747 demo)
      'Open', 'Open in new tab', 'Open in new window', 'Show in sidebar', '──',
      'Copy name and ID', 'Copy ID', 'Copy path', 'Copy link', '──',
      'Add to focus', 'Remove from favorites', 'Open in ▸', '──',
      'Pill style ▸', 'Add alias', 'Edit link', 'Remove link',
    ])
    expect(shape(flyoutOf(menu))).toEqual(OPEN_IN)
  })

  it('a name link: no top line (it would repeat the pill, YAZ-3747 demo), "Copy name" with the name the pill shows (YAZ-3778 D3), no Copy ID', async () => {
    const { root, view } = await mount('pad [[Plans/Road Map]] tail\n')
    const menu = menuOf(root, view, 'Road Map')
    expect(shape(menu)).toEqual([
      'Open', 'Open in new tab', 'Open in new window', 'Show in sidebar', '──',
      'Copy name', 'Copy path', 'Copy link', '──',
      'Add to focus', 'Remove from favorites', 'Open in ▸', '──',
      'Pill style ▸', 'Add alias', 'Edit link', 'Remove link',
    ])
    expect(shape(flyoutOf(menu))).toEqual(OPEN_IN)
  })

  it('YAZ-4936: "Open in Explore" after "Open in new tab" when the host has the door, for a page only; it opens the page\'s path there', async () => {
    const source = createWikilinkResolveSource()
    source.update(resolve, records, folders, true, ['YAS'])
    const openExplore = vi.fn()
    const page = await mountWith('pad [[YAS-466]] tail\n', () => ({ wikilinks: source, wikilinkNav: { root: '/vault', createFolder: () => '', openCurrent: vi.fn(), openBackground: vi.fn(), onNotice: vi.fn(), openExplore }, vaultsOfLetters: vaultsOf }))
    const menu = menuOf(page.root, page.view, 'AR v2 plan')
    expect(shape(menu).slice(2, 6)).toEqual(['Open', 'Open in new tab', 'Open in Explore', '──'])
    rowOf(menu, 'Open in Explore').click()
    expect(openExplore).toHaveBeenCalledOnce()
    expect(openExplore.mock.calls[0][0]).toMatch(/\.md$/)
    const folder = await mountWith('pad [[Projects]] tail\n', () => ({ wikilinks: source, wikilinkNav: { root: '/vault', createFolder: () => '', openCurrent: vi.fn(), openBackground: vi.fn(), onNotice: vi.fn(), openExplore }, vaultsOfLetters: vaultsOf }))
    expect(shape(menuOf(folder.root, folder.view, 'Projects'))).not.toContain('Open in Explore')
  })

  it('YAZ-6548: "Open in Explore" appears on drawing (.excalidraw) and diagram (.drawio) wikilinks and opens them in Explore; PDFs stay omitted', async () => {
    const source = createWikilinkResolveSource()
    source.update(resolve, records, folders, true, ['YAS'])
    const viewOnly = {
      ready: true,
      catalog: null,
      targets: [],
      resolve: (t: string) => (t === 'Sketch.excalidraw' || t === 'Flow.drawio' || t === 'Doc.pdf' ? `/vault/${t}` : null),
      subscribe: () => () => {},
    }
    const openExplore = vi.fn()
    const m = await mountWith('a [[Sketch.excalidraw]] b [[Flow.drawio]] c [[Doc.pdf]]\n', () => ({
      wikilinks: source,
      viewOnlyLinks: viewOnly,
      wikilinkNav: { root: '/vault', createFolder: () => '', openCurrent: vi.fn(), openBackground: vi.fn(), onNotice: vi.fn(), openExplore },
      vaultsOfLetters: vaultsOf,
    }))
    const drawMenu = menuOf(m.root, m.view, 'Sketch')
    expect(shape(drawMenu)).toContain('Open in Explore')
    rowOf(drawMenu, 'Open in Explore').click()
    expect(openExplore).toHaveBeenLastCalledWith('/vault/Sketch.excalidraw')

    const diagMenu = menuOf(m.root, m.view, 'Flow')
    expect(shape(diagMenu)).toContain('Open in Explore')
    rowOf(diagMenu, 'Open in Explore').click()
    expect(openExplore).toHaveBeenLastCalledWith('/vault/Flow.drawio')

    expect(shape(menuOf(m.root, m.view, 'Doc.pdf'))).not.toContain('Open in Explore')
  })

  it('YAZ-6548: Markdown pills to .excalidraw and .drawio have "Open in Explore" and open through `openPath` with "explore"', async () => {
    for (const [label, target] of [
      ['sketch', '/Other/Sketch.excalidraw'],
      ['flow', '/Other/Flow.drawio'],
    ] as const) {
      const openPath = vi.fn()
      const m = await mountWith(`[${label}](../Other/${target.split('/').pop()})\n`, (acts) => ({
        markdownLinkNav: {
          ...acts,
          open: vi.fn(),
          copy: vi.fn().mockResolvedValue(undefined),
          onNotice: vi.fn(),
          inApp: () => target,
          vaultPath: () => target,
          vaultTag: () => 'Other Vault',
          icon: () => ({ class: 'file-icon' }),
          openPath,
          exploreClick: () => false,
        },
      }))
      const menu = menuOf(m.root, m.view, label)
      expect(shape(menu).slice(0, 4)).toEqual(['Open', 'Open in new tab', 'Open in new window', 'Open in Explore'])
      rowOf(menu, 'Open in Explore').click()
      expect(openPath).toHaveBeenCalledWith(target, 'explore')
    }
  })

  it('a folder link: no top line, top-level "Open in new window" (YAZ-6513, matching sidebar YAZ-4778), and Open in ▸ holds OS targets', async () => {
    const { root, view, acts } = await mount('pad [[Projects]] tail\n')
    const menu = menuOf(root, view, 'Projects')
    expect(shape(menu)).toEqual([
      'Open', 'Open in new tab', 'Open in new window', 'Show in sidebar', '──',
      'Copy name', 'Copy path', 'Copy link', '──',
      'Add to focus', 'Remove from favorites', 'Open in ▸', '──',
      'Pill style ▸', 'Add alias', 'Edit link', 'Remove link',
    ])
    expect(shape(flyoutOf(menu))).toEqual(OPEN_IN)
    rowOf(menu, 'Open in new window').click()
    expect(acts.openNewWindow).toHaveBeenCalledExactlyOnceWith(DIR)
  })

  it('YAZ-4936: a Markdown pill to a page has "Open in Explore" too, and it opens the page through `openPath` with "explore"', async () => {
    const { root, view, nav } = await mountMarkdown('[the plan](../Other/Plan.md)\n', { exploreClick: () => false })
    const menu = menuOf(root, view, 'the plan')
    expect(shape(menu).slice(0, 4)).toEqual(['Open', 'Open in new tab', 'Open in new window', 'Open in Explore'])
    rowOf(menu, 'Open in Explore').click()
    expect(nav.openPath).toHaveBeenCalledWith('/Other/Plan.md', 'explore')
  })

  it('a Markdown link into another vault of the window: no top line (the pill shows its vault), Copy name, and the place rows of its page', async () => {
    const { root, view } = await mountMarkdown('[the plan](../Other/Plan.md)\n')
    rightClick(root.querySelector('a')!)
    const menu = popupOf(view)
    expect(shape(menu)).toEqual([
      'Open', 'Open in new tab', 'Open in new window', 'Show in sidebar', '──',
      'Copy name', 'Copy path', 'Copy link', '──',
      'Add to focus', 'Remove from favorites', 'Open in ▸', '──',
      'Pill style ▸', 'Edit alias', 'Edit link', 'Remove link',
    ])
    expect(shape(flyoutOf(menu))).toEqual(OPEN_IN)
  })

  it('a web link: Open, Copy address, Edit link, Remove link', async () => {
    const { root, view } = await mountMarkdown('[Example](https://example.com)\n')
    rightClick(root.querySelector('a')!)
    expect(shape(popupOf(view))).toEqual(['Open', '──', 'Copy address', '──', 'Edit link', 'Remove link'])
  })

  it('with no doors from App the place rows that need one are left out; Copy path and Copy link stay', async () => {
    const { root, view } = await mount('pad [[YAS-466]] tail\n', false)
    expect(shape(menuOf(root, view, 'AR v2 plan'))).toEqual([
      '(ID: YAS-466)', '──', // only what the pill hides (YAZ-3747 demo)
      'Open', 'Open in new tab', '──',
      'Copy name and ID', 'Copy ID', 'Copy path', 'Copy link', '──',
      'Pill style ▸', 'Add alias', 'Edit link', 'Remove link',
    ])
  })
})

describe('each new row calls its door with the link\'s target (YAZ-3740)', () => {
  it('a [[link]]: Show in sidebar, the lists and every Open in ▸ row get the page\'s path', async () => {
    const { root, view, acts } = await mount('pad [[YAS-466]] tail\n')
    rowOf(menuOf(root, view, 'AR v2 plan'), 'Open in new window').click()
    rowOf(menuOf(root, view, 'AR v2 plan'), 'Show in sidebar').click()
    rowOf(menuOf(root, view, 'AR v2 plan'), 'Remove from favorites').click()
    rowOf(menuOf(root, view, 'AR v2 plan'), 'Add to focus').click()
    for (const child of ['VS Code', 'Default app', 'Reveal in Finder']) rowOf(flyoutOf(menuOf(root, view, 'AR v2 plan')), child).click()
    expect(acts.showInSidebar).toHaveBeenCalledExactlyOnceWith(PAGE)
    // The state the menu read goes with the toggle, as the tab menu's.
    expect(acts.toggleFavorite).toHaveBeenCalledExactlyOnceWith([PAGE], true)
    expect(acts.toggleFocus).toHaveBeenCalledExactlyOnceWith([PAGE], false)
    for (const door of [acts.openNewWindow, acts.openVsCode, acts.openDefault, acts.reveal]) expect(door).toHaveBeenCalledExactlyOnceWith(PAGE)
    expect(acts.listState).toHaveBeenCalledWith(PAGE)
  })

  it('demo M2 / YAZ-6567: Open in new tab, Open in new window, Show in sidebar, Copy path, Add to focus and Add to favorites carry an icon; no row has a hint', async () => {
    const { root, view } = await mount('pad [[YAS-466]] tail\n')
    const menu = menuOf(root, view, 'AR v2 plan')
    const rows = Array.from(menu.querySelectorAll<HTMLElement>(':scope > .ctx-menu__item, :scope > .ctx-menu__parent > .ctx-menu__item'))
    expect(rows.filter((row) => row.querySelector('svg') !== null).map((row) => row.textContent)).toEqual(['Open in new tab', 'Open in new window', 'Show in sidebar', 'Copy path', 'Copy link', 'Add to focus', 'Remove from favorites'])
    expect(rows.filter((row) => row.dataset.hint !== undefined && row.dataset.hint !== '')).toEqual([])
  })

  it('YAZ-6567: customizable icons follow menuIconsStore variants, per-action none, and global off', async () => {
    const { root, view } = await mount('pad [[YAS-466]] tail\n')
    const defaultMenu = menuOf(root, view, 'AR v2 plan')
    const defaultNewTabHtml = rowOf(defaultMenu, 'Open in new tab').querySelector('svg')?.innerHTML
    const defaultNewWinHtml = rowOf(defaultMenu, 'Open in new window').querySelector('svg')?.innerHTML
    const defaultSidebarHtml = rowOf(defaultMenu, 'Show in sidebar').querySelector('svg')?.innerHTML
    expect(defaultNewTabHtml).toBeTruthy()
    expect(defaultNewWinHtml).toBeTruthy()
    expect(defaultSidebarHtml).toBeTruthy()

    applyMenuIcons({ openNewTab: 'raised-tab', newWindow: 'win-plus', showInSidebar: 'crosshair' })
    const customMenu = menuOf(root, view, 'AR v2 plan')
    expect(rowOf(customMenu, 'Open in new tab').querySelector('svg')?.innerHTML).not.toBe(defaultNewTabHtml)
    expect(rowOf(customMenu, 'Open in new window').querySelector('svg')?.innerHTML).not.toBe(defaultNewWinHtml)
    expect(rowOf(customMenu, 'Show in sidebar').querySelector('svg')?.innerHTML).not.toBe(defaultSidebarHtml)

    applyMenuIcons({ openNewTab: 'none', newWindow: 'none', showInSidebar: 'none' })
    const noneMenu = menuOf(root, view, 'AR v2 plan')
    for (const label of ['Open in new tab', 'Open in new window', 'Show in sidebar']) {
      expect(rowOf(noneMenu, label).querySelector('svg')).toBeNull()
      expect(rowOf(noneMenu, label).querySelector('.ctx-menu__label')).toBeNull()
    }
    expect(rowOf(noneMenu, 'Copy path').querySelector('svg')).not.toBeNull()

    applyMenuIcons('off')
    expect(document.documentElement.dataset.menuIcons).toBe('off')
    const offMenu = menuOf(root, view, 'AR v2 plan')
    for (const label of ['Open in new tab', 'Open in new window', 'Show in sidebar']) {
      expect(rowOf(offMenu, label).querySelector('svg')).toBeNull()
    }
  })

  it('Copy name and ID, Copy name and Copy path copy their text; the notice shows what a name or ID row copied (demo M1)', async () => {
    const { crepe, root, view, onNotice } = await mount('a [[YAS-466]] b [[Plans/Road Map]] c\n')
    rowOf(menuOf(root, view, 'AR v2 plan'), 'Copy name and ID').click()
    await vi.waitFor(() => expect(onNotice).toHaveBeenLastCalledWith('Copied: AR v2 plan (YAS-466)'))
    rowOf(menuOf(root, view, 'Road Map'), 'Copy name').click()
    await vi.waitFor(() => expect(onNotice).toHaveBeenLastCalledWith('Copied: Road Map'))
    rowOf(menuOf(root, view, 'Road Map'), 'Copy path').click()
    await vi.waitFor(() => expect(onNotice).toHaveBeenLastCalledWith('Copied path'))
    expect(writeText.mock.calls).toEqual([['AR v2 plan (YAS-466)'], ['Road Map'], [ROAD]])
    expect(getMarkdownForSave(crepe)).toBe('a [[YAS-466]] b [[Plans/Road Map]] c\n')
  })

  it('a Markdown link: Show in sidebar and Copy path take the page it opens; a web link\'s Copy address its href', async () => {
    const pill = await mountMarkdown('[the plan](../Other/Plan.md)\n')
    rightClick(pill.root.querySelector('a')!)
    rowOf(popupOf(pill.view), 'Show in sidebar').click()
    rightClick(pill.root.querySelector('a')!)
    rowOf(popupOf(pill.view), 'Copy path').click()
    expect(pill.acts.showInSidebar).toHaveBeenCalledExactlyOnceWith('/Other/Plan.md')
    expect(pill.nav.copy).toHaveBeenCalledExactlyOnceWith('/Other/Plan.md')
    await vi.waitFor(() => expect(pill.nav.onNotice).toHaveBeenCalledWith('Copied path'))
    const web = await mountMarkdown('[Example](https://example.com)\n')
    rightClick(web.root.querySelector('a')!)
    rowOf(popupOf(web.view), 'Copy address').click()
    expect(web.nav.copy).toHaveBeenCalledExactlyOnceWith('https://example.com')
    await vi.waitFor(() => expect(web.nav.onNotice).toHaveBeenCalledWith('Copied address'))
  })

  it('Remove link leaves the text the pill shows: a pathed name link its name (YAZ-3778 D3), an ID link its title', async () => {
    const { crepe, root, view } = await mount('a [[Plans/Road Map]] b [[YAS-466]] c\n')
    rowOf(menuOf(root, view, 'Road Map'), 'Remove link').click()
    rowOf(menuOf(root, view, 'AR v2 plan'), 'Remove link').click()
    expect(getMarkdownForSave(crepe)).toBe('a Road Map b AR v2 plan c\n')
  })
})

describe('the flyout of a parent row (YAZ-3901)', () => {
  const ran = { child: vi.fn(), reveal: vi.fn(), other: vi.fn() }
  let close: () => void
  let menu: HTMLElement
  beforeEach(() => {
    for (const run of Object.values(ran)) run.mockClear()
    close = openMenuAt(document.body, 10, 10, [
      { label: 'Other row', run: ran.other },
      { label: 'Open in', run: () => {}, children: [[{ label: 'VS Code', run: ran.child }], [{ label: 'Reveal in Finder', run: ran.reveal }]] },
    ])
    menu = document.querySelector<HTMLElement>('.ctx-menu--editor')!
  })
  afterEach(() => {
    close()
    vi.useRealTimers()
  })
  const parentRow = () => menu.querySelector<HTMLButtonElement>('.ctx-menu__item--parent')!
  const flyout = () => menu.querySelector<HTMLElement>('.ctx-menu__sub')
  const key = (target: EventTarget, name: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

  it('looks like the sidebar\'s "Open in ▸": a parent row with a closed flyout, its groups parted by a line', () => {
    expect(shape(menu)).toEqual(['Other row', 'Open in ▸'])
    expect(parentRow().parentElement!.classList.contains('ctx-menu__parent')).toBe(true)
    expect(parentRow().getAttribute('aria-expanded')).toBe('false')
    expect(flyout()).toBeNull()
    parentRow().click()
    expect(flyout()!.className).toBe('ctx-menu ctx-menu--editor ctx-menu__sub')
    expect(shape(flyout()!)).toEqual(['VS Code', '──', 'Reveal in Finder'])
    expect(parentRow().getAttribute('aria-expanded')).toBe('true')
  })

  it('the pointer: hover opens it at once; on another row it closes after the sidebar\'s wait, unless the pointer comes back', () => {
    vi.useFakeTimers()
    parentRow().parentElement!.dispatchEvent(new MouseEvent('mouseenter'))
    expect(flyout()).not.toBeNull()
    rowOf(menu, 'Other row').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    parentRow().parentElement!.dispatchEvent(new MouseEvent('mouseenter'))
    vi.advanceTimersByTime(SWITCH_MS)
    expect(flyout()).not.toBeNull()
    rowOf(menu, 'Other row').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    vi.advanceTimersByTime(SWITCH_MS - 1)
    expect(flyout()).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(flyout()).toBeNull()
    expect(ran.other).not.toHaveBeenCalled()
  })

  it('closing the menu while the flyout waits to go clears the wait (YAZ-3910 A6)', () => {
    vi.useFakeTimers()
    parentRow().parentElement!.dispatchEvent(new MouseEvent('mouseenter'))
    rowOf(menu, 'Other row').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    expect(vi.getTimerCount()).toBe(1)
    close()
    expect(menu.isConnected).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an empty group of the flyout draws no line', () => {
    close()
    close = openMenuAt(document.body, 10, 10, [{ label: 'Open in', run: () => {}, children: [[], [{ label: 'Reveal in Finder', run: ran.reveal }]] }])
    menu = document.querySelector<HTMLElement>('.ctx-menu--editor')!
    parentRow().click()
    expect(shape(flyout()!)).toEqual(['Reveal in Finder'])
  })

  it('the keys: ArrowRight opens it with the focus on its first row; ArrowLeft closes it and gives the focus back', () => {
    parentRow().focus()
    key(parentRow(), 'ArrowRight')
    expect(document.activeElement?.textContent).toBe('VS Code')
    key(document.activeElement!, 'ArrowLeft')
    expect(flyout()).toBeNull()
    expect(document.activeElement).toBe(parentRow())
    expect(menu.isConnected).toBe(true)
  })

  it('Escape closes the flyout alone; the next Escape closes the menu', () => {
    parentRow().click()
    key(window, 'Escape')
    expect(flyout()).toBeNull()
    expect(menu.isConnected).toBe(true)
    key(window, 'Escape')
    expect(menu.isConnected).toBe(false)
  })

  it('a press inside the flyout keeps the menu; a child row runs and closes the whole menu', () => {
    parentRow().click()
    rowOf(flyout()!, 'Reveal in Finder').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(menu.isConnected).toBe(true)
    rowOf(flyout()!, 'Reveal in Finder').click()
    expect(ran.reveal).toHaveBeenCalledOnce()
    expect(ran.child).not.toHaveBeenCalled()
    expect(menu.isConnected).toBe(false)
  })
})

describe('the menus of a missing page and an ID of another vault (YAZ-3905; their pills: wikilinkPlugin.test.ts)', () => {
  it('S10: its menu says what it can, and copies the ID', async () => {
    const { root, view, onNotice } = await mount('pad [[YAS-999]] tail\n')
    const menu = menuOf(root, view, 'Missing page · YAS-999')
    expect(shape(menu)).toEqual(['(Missing page · YAS-999)', '──', 'Copy ID', '──', 'Pill style ▸', 'Add alias', 'Edit link', 'Remove link'])
    rowOf(menu, 'Copy ID').click()
    expect(writeText).toHaveBeenCalledExactlyOnceWith('YAS-999')
    await vi.waitFor(() => expect(onNotice).toHaveBeenCalledWith('Copied: YAS-999'))
  })

  it('S23: an ID with another open vault\'s letters: its menu says whose ID it is', async () => {
    const { root, view } = await mount('pad [[INL-4]] tail\n')
    expect(shape(menuOf(root, view, 'INL-4'))).toEqual(['(INL-4 · ID from the In-harness-lab vault)', '──', 'Copy ID', '──', 'Pill style ▸', 'Add alias', 'Edit link', 'Remove link'])
  })

  it('S23: letters that two open vaults share name no vault: "another vault"', async () => {
    const { root, view } = await mount('pad [[TWO-3]] tail\n')
    expect(shape(menuOf(root, view, 'TWO-3'))).toEqual(['(TWO-3 · ID from another vault)', '──', 'Copy ID', '──', 'Pill style ▸', 'Add alias', 'Edit link', 'Remove link'])
  })

  it('S23: letters no open vault has stay a name link, with a name link\'s menu', async () => {
    const plain = await mount('pad [[GPT-4]] tail\n')
    expect(shape(menuOf(plain.root, plain.view, 'GPT-4'))).toEqual(['Open', 'Open in new tab', '──', 'Copy name', '──', 'Pill style ▸', 'Add alias', 'Edit link', 'Remove link'])
  })
})

describe('a menu inside a zoomed layer (YAZ-5962)', () => {
  // An Explore layer at 150% puts CSS `zoom` on its content (YAZ-5881): a fixed menu inside it has its `left` and `top`
  // scaled by that zoom, so `openMenuAt` writes the screen place divided by it (`lib/fitMenu.ts`).
  afterEach(() => {
    delete (HTMLElement.prototype as { currentCSSZoom?: number }).currentCSSZoom
    document.body.replaceChildren()
  })

  it('lands at the click: left = x / zoom, top = y / zoom', () => {
    const layer = document.body.appendChild(document.createElement('div'))
    layer.className = 'zoomed'
    Object.defineProperty(HTMLElement.prototype, 'currentCSSZoom', {
      configurable: true,
      get(this: HTMLElement) {
        return this.closest('.zoomed') === null ? 1 : 1.5
      },
    })
    const close = openMenuAt(layer, 300, 120, [{ label: 'Open', run: () => {} }])
    const menu = layer.querySelector<HTMLElement>('.ctx-menu--editor')!
    expect(menu.style.left).toBe('200px')
    expect(menu.style.top).toBe('80px')
    close()
  })

  it('without a zoom it lands at the click as before', () => {
    const close = openMenuAt(document.body, 300, 120, [{ label: 'Open', run: () => {} }])
    const menu = document.querySelector<HTMLElement>('.ctx-menu--editor')!
    expect(menu.style.left).toBe('300px')
    expect(menu.style.top).toBe('120px')
    close()
  })
})
