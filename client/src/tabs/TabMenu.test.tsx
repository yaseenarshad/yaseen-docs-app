/** The tab menu's groups (YAZ-2949 D3, D6): four groups in the sidebar menu's order, the display-name items, and what hides; its "Move to ▸" flyout (YAZ-3091 D3). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import * as inlineDrawingLand from '../editor/drawing/inlineDrawingLand'
import * as inlinePath from '../lib/inlinePath'
import { applyMenuIcons, resetMenuIconsForTest } from '../views/view/menuIconsStore'
import { TabMenu, type TabMenuAt, type TabMenuProps } from './TabMenu'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  resetMenuIconsForTest()
})

const at = (over: Partial<TabMenuAt> = {}): TabMenuAt => ({ x: 0, y: 0, id: 't1', path: '/v/a.md', named: false, ...over })
const all = (over: Partial<TabMenuProps> = {}): TabMenuProps => ({
  menu: at(),
  label: 'A',
  onClose: vi.fn(),
  onMoveToRight: vi.fn(),
  onMoveToNewWindow: vi.fn(),
  onDuplicate: vi.fn(),
  onRename: vi.fn(),
  onResetName: vi.fn(),
  onShowInSidebar: vi.fn(),
  ...over,
})
function mount(props: TabMenuProps): HTMLElement {
  const el = document.createElement('div')
  root = createRoot(el)
  act(() => root?.render(<TabMenu {...props} />))
  return el
}
const groups = (el: HTMLElement) => [...el.querySelectorAll('.ctx-menu [role="group"]')].map((g) => [...g.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent))
const item = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === label)

describe('TabMenu (YAZ-2949 D6)', () => {
  it('S26: four groups in the sidebar menu\'s order; "Reset to page name" only on a named tab', () => {
    expect(groups(mount(all()))).toEqual([
      ['Move to new window', 'Duplicate tab', 'Move to'],
      ['Show in sidebar', 'Copy path', 'Copy link'],
      ['Set display name'],
      ['Reveal in Finder', 'Open in VS Code'],
    ])
    act(() => root?.unmount())
    expect(groups(mount(all({ menu: at({ named: true }) })))[2]).toEqual(['Set display name', 'Reset to page name'])
  })

  it('S27-S29: a group with nothing in it draws no group — a tab with no rename and no move doors keeps two', () => {
    const el = mount({ menu: at(), label: 'A', onClose: vi.fn() })
    expect(groups(el)).toEqual([['Show in sidebar', 'Copy path', 'Copy link'], ['Reveal in Finder', 'Open in VS Code']])
  })

  it('D3: "Set display name" and "Reset to page name" call their doors with the tab\'s id, and the menu closes', () => {
    const props = all({ menu: at({ named: true }) })
    let el = mount(props)
    act(() => item(el, 'Set display name')?.click())
    expect(props.onRename).toHaveBeenCalledWith('t1')
    expect(props.onClose).toHaveBeenCalledTimes(1)
    act(() => root?.unmount())
    el = mount(props)
    act(() => item(el, 'Reset to page name')?.click())
    expect(props.onResetName).toHaveBeenCalledWith('t1')
  })
})

describe('TabMenu "Rename file" (YAZ-4248)', () => {
  it('its own group right after the display name; a click asks for the path; grey on a tab that shows no file', () => {
    const props = all({ onRenameFile: vi.fn() })
    let el = mount(props)
    expect(groups(el)).toEqual([
      ['Move to new window', 'Duplicate tab', 'Move to'],
      ['Show in sidebar', 'Copy path', 'Copy link'],
      ['Set display name'],
      ['Rename file'],
      ['Reveal in Finder', 'Open in VS Code'],
    ])
    act(() => item(el, 'Rename file')?.click())
    expect(props.onRenameFile).toHaveBeenCalledWith('/v/a.md')
    expect(props.onClose).toHaveBeenCalledTimes(1)
    act(() => root?.unmount())
    el = mount(all({ onRenameFile: vi.fn(), menu: at({ path: '/v/Folder' }) }))
    expect(item(el, 'Rename file')?.disabled).toBe(true)
  })
})

describe('TabMenu "Move to ▸" (YAZ-3091 D3)', () => {
  const TARGETS = [{ id: 'w2', label: 'Work — Meeting pages · 2 tabs' }, { id: 'w3', label: 'Work · 0 tabs' }]
  /** The flyout's groups, after a click on "Move to" opens it. */
  const flyout = (el: HTMLElement) => {
    act(() => item(el, 'Move to')?.click())
    return [...el.querySelectorAll('.ctx-menu__sub [role="group"]')].map((g) => [...g.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent))
  }

  it('S2, D3: the flyout lists each other window, a line, then "Right panel"; a window row moves this tab (path and id) and closes the menu', () => {
    const props = all({ moveTargets: TARGETS, onMoveToWindow: vi.fn() })
    const el = mount(props)
    const parent = item(el, 'Move to')
    expect(parent?.getAttribute('aria-haspopup')).toBe('menu')
    expect(flyout(el)).toEqual([['Work — Meeting pages · 2 tabs', 'Work · 0 tabs'], ['Right panel']])
    act(() => item(el, 'Work · 0 tabs')?.click())
    expect(props.onMoveToWindow).toHaveBeenCalledWith('w3', '/v/a.md', 't1')
    expect(props.onMoveToRight).not.toHaveBeenCalled()
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('S1: with no other window the flyout has only "Right panel"; S18: it does what "Move to right panel" did', () => {
    const props = all({ moveTargets: [], onMoveToWindow: vi.fn() })
    const el = mount(props)
    expect(flyout(el)).toEqual([['Right panel']])
    act(() => item(el, 'Right panel')?.click())
    expect(props.onMoveToRight).toHaveBeenCalledWith('/v/a.md')
    expect(props.onClose).toHaveBeenCalledTimes(1)
    // The top-level item is gone (D3).
    expect(item(el, 'Move to right panel')).toBeUndefined()
  })

  it('an empty group is left out, and with no group there is no "Move to" item', () => {
    let el = mount(all({ onMoveToRight: undefined, moveTargets: TARGETS, onMoveToWindow: vi.fn() }))
    expect(flyout(el)).toEqual([['Work — Meeting pages · 2 tabs', 'Work · 0 tabs']])
    act(() => root?.unmount())
    el = mount(all({ onMoveToRight: undefined, moveTargets: [], onMoveToWindow: vi.fn() }))
    expect(groups(el)[0]).toEqual(['Move to new window', 'Duplicate tab'])
    act(() => root?.unmount())
    // Windows with no door to move to them are no rows either.
    el = mount(all({ onMoveToRight: undefined, moveTargets: TARGETS }))
    expect(item(el, 'Move to')).toBeUndefined()
  })
})

describe('TabMenu Focus and Favorites (YAZ-3264 D2)', () => {
  const lists = (over: Partial<TabMenuProps> = {}, state: TabMenuAt['lists'] = { focus: false, favorite: false }) => all({ menu: at({ lists: state }), onToggleFocus: vi.fn(), onToggleFavorite: vi.fn(), ...over })

  it('S1, YAZ-6550: "Add to focus" sits directly above "Add to favorites" at the top of the last group', () => {
    const rendered = groups(mount(lists()))
    expect(rendered).toEqual([
      ['Move to new window', 'Duplicate tab', 'Move to'],
      ['Show in sidebar', 'Copy path', 'Copy link'],
      ['Set display name'],
      ['Add to focus', 'Add to favorites', 'Reveal in Finder', 'Open in VS Code'],
    ])
    const flat = rendered.flat()
    expect(flat.indexOf('Add to focus')).toBe(flat.indexOf('Add to favorites') - 1)
  })

  it('D6 / YAZ-6567: customizable and fixed glyphs appear on their rows; "Set display name" and other rows have none', () => {
    const el = mount(lists())
    const withGlyph = [...el.querySelectorAll('.ctx-menu__item')].filter((b) => b.querySelector('svg') !== null).map((b) => b.textContent)
    expect(withGlyph).toEqual(['Move to new window', 'Duplicate tab', 'Show in sidebar', 'Copy path', 'Copy link', 'Add to focus', 'Add to favorites'])
    expect(el.querySelector('.ctx-menu')?.classList.contains('ctx-menu--glyphs')).toBe(true)
  })

  it('YAZ-6567: TabMenu updates live on variant switch, per-action none, and global off without leaving empty .ctx-menu__label wrappers', () => {
    const el = mount(lists())
    const defaultWinSvg = item(el, 'Move to new window')?.querySelector('svg')?.innerHTML
    const defaultDupSvg = item(el, 'Duplicate tab')?.querySelector('svg')?.innerHTML
    const defaultSidebarSvg = item(el, 'Show in sidebar')?.querySelector('svg')?.innerHTML
    expect(defaultWinSvg).toBeTruthy()
    expect(defaultDupSvg).toBeTruthy()
    expect(defaultSidebarSvg).toBeTruthy()

    act(() => applyMenuIcons({ newWindow: 'win-plus', duplicateTab: 'two-tabs', showInSidebar: 'crosshair' }))
    expect(item(el, 'Move to new window')?.querySelector('svg')?.innerHTML).not.toBe(defaultWinSvg)
    expect(item(el, 'Duplicate tab')?.querySelector('svg')?.innerHTML).not.toBe(defaultDupSvg)
    expect(item(el, 'Show in sidebar')?.querySelector('svg')?.innerHTML).not.toBe(defaultSidebarSvg)

    act(() => applyMenuIcons({ newWindow: 'none', duplicateTab: 'none', showInSidebar: 'none' }))
    for (const label of ['Move to new window', 'Duplicate tab', 'Show in sidebar']) {
      expect(item(el, label)?.querySelector('svg')).toBeNull()
      expect(item(el, label)?.querySelector('.ctx-menu__label')).toBeNull()
    }

    act(() => applyMenuIcons('off'))
    expect(document.documentElement.dataset.menuIcons).toBe('off')
    for (const label of ['Move to new window', 'Duplicate tab', 'Show in sidebar']) {
      expect(item(el, label)?.querySelector('svg')).toBeNull()
      expect(item(el, label)?.querySelector('.ctx-menu__label')).toBeNull()
    }
  })

  it('S2, S14: a page in a list reads "Remove from …", and each item toggles the path with the state the menu read', () => {
    const props = lists({}, { focus: true, favorite: true })
    let el = mount(props)
    expect([groups(el)[3][0], groups(el)[3][1]]).toEqual(['Remove from focus', 'Remove from favorites'])
    const flat = groups(el).flat()
    expect(flat.indexOf('Remove from focus')).toBe(flat.indexOf('Remove from favorites') - 1)
    act(() => item(el, 'Remove from focus')?.click())
    expect(props.onToggleFocus).toHaveBeenCalledExactlyOnceWith(['/v/a.md'], true)
    expect(props.onClose).toHaveBeenCalledTimes(1)
    act(() => root?.unmount())
    el = mount(props)
    act(() => item(el, 'Remove from favorites')?.click())
    expect(props.onToggleFavorite).toHaveBeenCalledExactlyOnceWith(['/v/a.md'], true)
    act(() => root?.unmount())
    const off = lists()
    el = mount(off)
    act(() => item(el, 'Add to favorites')?.click())
    expect(off.onToggleFavorite).toHaveBeenCalledExactlyOnceWith(['/v/a.md'], false)
  })

  it('S7, S8: absent or null state hides both items, as does a menu with no toggle door', () => {
    const labels = (props: TabMenuProps) => {
      const flat = groups(mount(props)).flat()
      act(() => root?.unmount())
      return flat.filter((label) => label?.includes('focus') === true || label?.includes('favorites') === true)
    }
    expect(labels(lists({}, null))).toEqual([])
    expect(labels(lists({ menu: at() }))).toEqual([])
    expect(labels(lists({ onToggleFocus: undefined, onToggleFavorite: undefined }))).toEqual([])
  })
})

describe('TabMenu for inline drawing tabs (YAZ-6468)', () => {
  it('shows "Show in page", omits "Rename file", and resolves <page>:<line> on Copy path with notice', async () => {
    const onShowInPage = vi.fn()
    const onRenameFile = vi.fn()
    const onNotice = vi.fn()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const resolveSpy = vi.spyOn(inlinePath, 'resolveInlineCopyPath').mockResolvedValue('/v/a.md:42')
    const landSpy = vi.spyOn(inlineDrawingLand, 'landOnInlineDrawing').mockImplementation(() => undefined)

    const props = all({ menu: at({ inlineDrawing: 1 }), onShowInPage, onRenameFile, onNotice })
    let el = mount(props)
    expect(item(el, 'Show in page')).toBeDefined()
    expect(item(el, 'Rename file')).toBeUndefined()

    act(() => item(el, 'Show in page')?.click())
    expect(landSpy).toHaveBeenCalledWith('/v/a.md', 1)
    expect(onShowInPage).toHaveBeenCalledWith('/v/a.md', 1)

    act(() => root?.unmount())
    el = mount(props)
    await act(async () => {
      item(el, 'Copy path')?.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(resolveSpy).toHaveBeenCalledWith({ kind: 'drawing', page: '/v/a.md', index: 1 })
    expect(writeText).toHaveBeenCalledWith('/v/a.md:42')
    expect(onNotice).toHaveBeenCalledWith('Copied path')

    resolveSpy.mockRestore()
    landSpy.mockRestore()
  })

  it('YAZ-6786 W4: Copy path reports clipboard failures via onNotice, and Copy link copies a Docs link', async () => {
    const onNotice = vi.fn()
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

    let el = mount(all({ onNotice }))
    await act(async () => {
      item(el, 'Copy path')?.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onNotice).toHaveBeenCalledWith("Can't copy path: denied")

    act(() => root?.unmount())
    el = mount(all({ onNotice }))
    await act(async () => {
      item(el, 'Copy link')?.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenLastCalledWith('https://docs.yaseenarshad.com/open#v=v&p=a.md')
    expect(onNotice).toHaveBeenCalledWith('Copied link')
  })
})
