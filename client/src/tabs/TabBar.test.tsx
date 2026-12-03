/**
 * The window tab strip (Tabs I2/I3, GRO-2234/2235): tablist semantics per the ViewTabs
 * pattern, extension-stripped labels with full-path tooltips, the close
 * affordances (✕, middle-click) vs activation, drag-to-reorder with the gap at the drop place,
 * and the active tab scrolled into view on activation. Plus the right-click Copy path menu
 * (YAZ-922) and the ◀ ▶ history buttons (YAZ-721).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { NAV_HOLD_MS, TabBar as IdTabBar, WAKE_HOVER_MS, type TabBarProps as IdTabBarProps } from './TabBar'
import { tabWidthBounds, tabWidthStyle, type TabIdSpec } from './tabWidth'
import tabsCss from './tabs.css?inline'
import { WORKSPACE_PAGE_MIME } from '../workspace/pageDrag'
import { setBoardHighlight } from './boardHighlight'
import { holdOverStrip, releaseOverStrip } from './stripDrop'
import { IconsContext } from '../sidebar/FileIcon'
import { buildRowIcons, rowIcon } from '../sidebar/rowIcons'
import { INBOX_TRAY_PATH } from '../views/view/icons'
import { applyMenuIcons, resetMenuIconsForTest } from '../views/view/menuIconsStore'

// The OS-action items call the bridge (YAZ-963): stub the verbs, keep BridgeRequestError real.
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  api: { tree: vi.fn(), shell: { reveal: vi.fn().mockResolvedValue({}), openVsCode: vi.fn().mockResolvedValue({}) } },
}))
vi.mock('../sidebar/InlineHoverPreview', () => ({
  default: ({ inlineRef, name, place }: { inlineRef: { kind: string; page: string; index?: number }; name?: string; place?: string }) => (
    <div
      className="inline-drawing-preview"
      data-kind={inlineRef.kind}
      data-page={inlineRef.page}
      data-index={inlineRef.index === undefined ? '' : String(inlineRef.index)}
      data-place={place ?? ''}
      aria-label={`Preview of ${name || 'Untitled drawing'}`}
    />
  ),
}))
import { api, BridgeRequestError } from '../api'
import { fetchTree } from '../lib/treeFeed'
const reveal = vi.mocked(api.shell.reveal)
const openVsCode = vi.mocked(api.shell.openVsCode)

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

/** These tests name each tab by its path: with no copies, a tab's id here is its path (YAZ-2940 D1). The window is w1 unless a test says otherwise (YAZ-3637). */
type TabBarProps = Omit<IdTabBarProps, 'tabs' | 'windowId'> & { tabs: readonly string[]; windowId?: string }
function TabBar({ tabs, windowId = 'w1', ...props }: TabBarProps) {
  return <IdTabBar windowId={windowId} tabs={tabs.map((path) => ({ id: path, path }))} {...props} />
}

let root: Root | null = null
let container: HTMLElement | null = null

function mount(props: Omit<TabBarProps, 'roots' | 'titles'> & Partial<Pick<TabBarProps, 'roots' | 'titles'>>) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} {...props} />))
  return container
}

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
})

/** The history props (YAZ-721) the tab tests don't exercise: nowhere to go, nothing wired. */
const noNav = { canBack: false, canForward: false, onBack: vi.fn(), onForward: vi.fn() }

/**
 * jsdom has no layout, and a drag reads its slot from where the layout puts each tab (YAZ-3808 6A). `layTabsOut` puts
 * tab i of a strip at 100·i, 100 px wide; `xOn` gives a client x `dx` from the middle of a tab — negative is its left
 * half, the rest its right — and leaves any other target's x as it is.
 */
const OFFSET_LEFT = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')!
const OFFSET_WIDTH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!
const tabIndex = (el: Element): number => (el instanceof HTMLElement && el.dataset.tab !== undefined ? [...el.parentElement!.querySelectorAll('[data-tab]')].indexOf(el) : -1)
const layTabsOut = () => {
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get: function (this: HTMLElement) { return Math.max(0, tabIndex(this)) * 100 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: function (this: HTMLElement) { return tabIndex(this) === -1 ? 0 : 100 } })
}
const putLayoutBack = () => {
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', OFFSET_LEFT)
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', OFFSET_WIDTH)
}
const xOn = (target: Element, dx: number): number => (tabIndex(target) === -1 ? dx : tabIndex(target) * 100 + 50 + dx)

describe('TabBar', () => {
  const noop = { onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn() }

  it('"Kill all tabs" (YAZ-2739 S4 to S9): a right-click on the grid button opens a menu of ONE danger item, which asks App; a plain click opens no menu; Esc closes it and asks nothing; with no tab the item is disabled; with no door there is no menu', () => {
    const onKillAll = vi.fn()
    const onToggleOverview = vi.fn()
    const base = { active: '/v/a.md', onToggleOverview, ...noop, ...noNav }
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], onKillAll, ...base })
    const grid = () => el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    const rightClick = (): boolean => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      act(() => void grid().dispatchEvent(event))
      return event.defaultPrevented
    }

    act(() => grid().click())
    expect(onToggleOverview).toHaveBeenCalledTimes(1)
    expect(items()).toEqual([])

    expect(rightClick()).toBe(true)
    expect(items().map((item) => [item.textContent, item.className, item.disabled])).toEqual([['Kill all tabs', 'ctx-menu__item ctx-menu__item--danger', false]])
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(items()).toEqual([])
    expect(onKillAll).not.toHaveBeenCalled()

    // Neither the right press on the button nor the press on the item takes the keyboard focus: under
    // the board it stays in the filter box, so a sheet that is cancelled gives the keys back to the board.
    const press = (target: Element, button: number): boolean => {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button })
      act(() => void target.dispatchEvent(event))
      return event.defaultPrevented
    }
    expect([press(grid(), 0), press(grid(), 2)]).toEqual([false, true])
    rightClick()
    expect(press(items()[0], 0)).toBe(true)
    act(() => items()[0].click())
    expect(onKillAll).toHaveBeenCalledTimes(1)
    expect(items()).toEqual([])
    expect(onToggleOverview).toHaveBeenCalledTimes(1) // the menu is no click on the button

    // No tab: the item says so, and asks nothing.
    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={[]} onKillAll={onKillAll} {...base} active={null} />))
    rightClick()
    expect(items().map((item) => [item.className, item.disabled])).toEqual([['ctx-menu__item', true]])
    act(() => items()[0].click())
    expect(onKillAll).toHaveBeenCalledTimes(1)
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))

    // No door: the button has no menu of its own.
    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={['/v/a.md']} {...base} />))
    expect(rightClick()).toBe(false)
    expect(items()).toEqual([])
  })

  it('"Close duplicate tabs" (YAZ-3943 5A): in the grid menu\'s last group, above "Kill all tabs"; it asks App; grey with no copy of a page', () => {
    const onCloseDuplicates = vi.fn()
    const base = { onToggleOverview: vi.fn(), onKillAll: vi.fn(), onCloseDuplicates, ...noop, ...noNav }
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', ...base })
    const grid = () => el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    const rightClick = () => act(() => void grid().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))

    rightClick()
    expect(items().map((item) => [item.textContent, item.disabled])).toEqual([['Close duplicate tabs', true], ['Kill all tabs', false]])
    act(() => items()[0].click())
    expect(onCloseDuplicates).not.toHaveBeenCalled()
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))

    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={[{ id: 't1', path: '/v/a.md' }, { id: 't2', path: '/v/a.md' }]} active="t1" {...base} />))
    rightClick()
    expect(items().map((item) => [item.textContent, item.disabled])).toEqual([['Close duplicate tabs', false], ['Kill all tabs', false]])
    act(() => items()[0].click())
    expect(onCloseDuplicates).toHaveBeenCalledTimes(1)
    expect(items()).toEqual([])
  })

  it('the grid menu\'s saves (YAZ-3147 D5, S2–S4): "Save tabs as session" and "Save and close all tabs", a line, then "Kill all tabs"; each asks App; with no tab all three are grey and ask nothing', () => {
    const onKillAll = vi.fn()
    const onSaveSession = vi.fn()
    const base = { active: '/v/a.md', onToggleOverview: vi.fn(), onKillAll, onSaveSession, ...noop, ...noNav }
    const el = mount({ tabs: ['/v/a.md'], ...base })
    const grid = () => el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')!
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    const groups = () => [...el.querySelectorAll('.ctx-menu [role="group"]')].map((g) => [...g.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent))
    const rightClick = () => act(() => void grid().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))

    rightClick()
    expect(groups()).toEqual([['Save tabs as session', 'Save and close all tabs'], ['Kill all tabs']])
    expect(items().map((item) => [item.className, item.disabled])).toEqual([['ctx-menu__item', false], ['ctx-menu__item', false], ['ctx-menu__item ctx-menu__item--danger', false]])
    act(() => items()[0].click())
    expect(onSaveSession).toHaveBeenLastCalledWith(false)
    expect(items()).toEqual([])
    rightClick()
    act(() => items()[1].click())
    expect(onSaveSession).toHaveBeenLastCalledWith(true)
    expect(onSaveSession).toHaveBeenCalledTimes(2)
    expect(onKillAll).not.toHaveBeenCalled()

    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={[]} {...base} active={null} />))
    rightClick()
    expect(items().map((item) => item.disabled)).toEqual([true, true, true])
    for (const item of items()) act(() => item.click())
    expect(onSaveSession).toHaveBeenCalledTimes(2)
    expect(onKillAll).not.toHaveBeenCalled()
  })

  it('renders a labelled tablist: one role=tab per path, extension-stripped label, full path as tooltip', () => {
    const el = mount({ tabs: ['/v/Page.md', '/v/sub/Plan.markdown'], active: '/v/Page.md', ...noop, ...noNav })
    expect(el.querySelector('.tabbar')?.getAttribute('role')).toBe('tablist')
    expect(el.querySelector('.tabbar')?.getAttribute('aria-label')).toBe('Open files')
    const tabsEls = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabsEls.map((t) => t.textContent)).toEqual(['Page', 'Plan'])
    expect(tabsEls.map((t) => t.title)).toEqual(['/v/Page.md', '/v/sub/Plan.markdown'])
  })

  it('the preview tab wears the preview class and a double click on a tab asks to keep it (YAZ-2648 D1, D2); the grid button after ▶ toggles the overview and is pressed while it shows (D8)', () => {
    const onKeep = vi.fn()
    const onToggleOverview = vi.fn()
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', preview: '/v/b.md', onKeep, onToggleOverview, overviewOpen: true, ...noop, ...noNav })
    expect([...el.querySelectorAll('.tabbar__tab--preview [role="tab"]')].map((t) => t.textContent)).toEqual(['b'])
    // Its tooltip says why it is italic and how to keep it (YAZ-4156 11); a kept tab's does not.
    expect([...el.querySelectorAll<HTMLElement>('[role="tab"]')].map((t) => t.title)).toEqual(['/v/a.md', '/v/b.md\nPreview: double-click to keep'])
    act(() => void el.querySelectorAll('[role="tab"]')[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('/v/b.md')

    const nav = [...el.querySelectorAll<HTMLButtonElement>('.tabbar-nav__btn')]
    expect(nav.map((b) => b.getAttribute('aria-label'))).toEqual(['Back', 'Forward', 'Show all open tabs'])
    expect([nav[2].title, nav[2].getAttribute('aria-pressed')]).toEqual(['Show all open tabs (Cmd+Shift+M)', 'true'])
    act(() => nav[2].click())
    expect(onToggleOverview).toHaveBeenCalledTimes(1)
  })

  it('YAZ-5011: the Inbox tab stands after the page tabs; while it is on show no page tab is active; a click brings it to the front; its ✕ and a middle click close it', () => {
    const onActivate = vi.fn()
    const onClose = vi.fn()
    const inbox = { label: 'Inbox', active: true, onActivate: vi.fn(), onClose: vi.fn() }
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', inbox, ...noop, onActivate, onClose, ...noNav })
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
    expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['a', 'false'], ['b', 'false'], ['Inbox', 'true']])
    const tab = tabs[2].closest<HTMLElement>('.tabbar__tab')!
    expect(tab.className).toContain('tabbar__tab--active')
    act(() => tabs[2].click())
    expect(inbox.onActivate).toHaveBeenCalledOnce()
    act(() => tab.querySelector<HTMLButtonElement>('[aria-label="Close Inbox"]')?.click())
    act(() => void tabs[2].dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })))
    expect(inbox.onClose).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
    // Behind a page tab: the page tab is the active one again.
    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={['/v/a.md', '/v/b.md']} active="/v/a.md" inbox={{ ...inbox, active: false }} {...noop} onActivate={onActivate} onClose={onClose} {...noNav} />))
    expect([...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
  })

  it('YAZ-5374: the Inbox tab wears the sidebar Inbox row\'s tray icon before its name, at the 14px of a page tab\'s icon', () => {
    const el = mount({ tabs: ['/v/a.md'], active: '/v/a.md', inbox: { label: 'Inbox', active: false, onActivate: vi.fn(), onClose: vi.fn() }, ...noop, ...noNav })
    const label = el.querySelector('.tabbar__tab--inbox .tabbar__label')!
    const icon = label.firstElementChild!
    expect(icon.matches('svg.tabbar__inbox-icon')).toBe(true)
    expect([icon.getAttribute('width'), icon.getAttribute('height')]).toEqual(['14', '14'])
    expect(icon.querySelector('path')?.getAttribute('d')).toBe(INBOX_TRAY_PATH)
    expect(label.textContent).toBe('Inbox')
  })

  it('YAZ-5016: the Inbox tab\'s right-click menu has only the tab\'s own items, no file item; each asks App', () => {
    const inbox = { label: 'Inbox', active: true, at: 1, onActivate: vi.fn(), onClose: vi.fn(), onCloseOthers: vi.fn(), onCloseToRight: vi.fn() }
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', inbox, ...noop, ...noNav })
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    const open = () => act(() => void el.querySelector('.tabbar__tab--inbox')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    open()
    expect(items().map((item) => [item.textContent, item.disabled])).toEqual([['Close tab', false], ['Close other tabs', false], ['Close tabs to the right', false]])
    for (const file of ['Copy path', 'Reveal in Finder', 'Open in VS Code', 'Rename file', 'Show in sidebar', 'Set display name', 'Duplicate tab', 'Move to new window']) expect(el.querySelector('.ctx-menu')?.textContent).not.toContain(file)
    act(() => items()[1].click())
    expect(inbox.onCloseOthers).toHaveBeenCalledOnce()
    open()
    act(() => items()[2].click())
    expect(inbox.onCloseToRight).toHaveBeenCalledOnce()
    open()
    act(() => items()[0].click())
    expect(inbox.onClose).toHaveBeenCalledOnce()
    expect(noop.onClose).not.toHaveBeenCalled()
  })

  it('YAZ-5054: the Inbox tab\'s menu moves it as a page tab moves — "Move to new window" and "Move to ▸" the other windows (no Right panel); still no file item', () => {
    const moveTargets = vi.fn(() => [{ id: 'w2', label: 'Work · 2 tabs' }])
    const inbox = { label: 'Inbox', active: true, at: 1, onActivate: vi.fn(), onClose: vi.fn(), onCloseOthers: vi.fn(), onCloseToRight: vi.fn(), onMoveToNewWindow: vi.fn(), moveTargets, onMoveToWindow: vi.fn() }
    const onHighlightWindow = vi.fn()
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', inbox, ...noop, onMoveToRight: vi.fn(), onHighlightWindow, ...noNav })
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    const open = () => act(() => void el.querySelector('.tabbar__tab--inbox')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    expect(moveTargets).not.toHaveBeenCalled() // read when the menu opens
    open()
    expect(items().map((item) => item.textContent)).toEqual(['Move to new window', 'Move to', 'Close tab', 'Close other tabs', 'Close tabs to the right'])
    for (const file of ['Copy path', 'Reveal in Finder', 'Open in VS Code', 'Rename file', 'Show in sidebar', 'Set display name', 'Duplicate tab']) expect(el.querySelector('.ctx-menu')?.textContent).not.toContain(file)
    act(() => items()[0].click())
    expect(inbox.onMoveToNewWindow).toHaveBeenCalledOnce()
    expect(el.querySelector('.ctx-menu')).toBeNull()
    open()
    act(() => items().find((item) => item.textContent === 'Move to')?.click())
    expect([...el.querySelectorAll('.ctx-menu__sub [role="group"]')].map((g) => g.textContent)).toEqual(['Work · 2 tabs'])
    act(() => items().find((item) => item.textContent === 'Work · 2 tabs')?.click())
    expect(inbox.onMoveToWindow).toHaveBeenCalledExactlyOnceWith('w2')
    // With no other window, no "Move to".
    moveTargets.mockReturnValue([])
    open()
    expect(items().map((item) => item.textContent)).toEqual(['Move to new window', 'Close tab', 'Close other tabs', 'Close tabs to the right'])
    // YAZ-6567: Inbox "Move to new window" carries NewWindowIcon and omits it when set to none/off.
    try {
      expect(items()[0].querySelector('svg')).not.toBeNull()
      act(() => applyMenuIcons({ newWindow: 'none' }))
      expect(items()[0].querySelector('svg')).toBeNull()
      expect(items()[0].querySelector('.ctx-menu__label')).toBeNull()
    } finally {
      resetMenuIconsForTest()
    }
  })

  it('the blank tab (YAZ-2655 D10) is the last tab, named "New tab", and the active one while it shows: its ✕ and a middle click close it, it does not drag and has no menu; the "+" stands after the tabs, outside the scroller (S87)', () => {
    const onNewTab = vi.fn()
    const onCloseBlank = vi.fn()
    const onClose = vi.fn()
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', blank: true, onNewTab, onCloseBlank, ...noop, onClose, ...noNav })
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('.tabbar [role="tab"]')]
    expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['a', 'false'], ['b', 'false'], ['New tab', 'true']])
    const blank = tabs[2].closest<HTMLElement>('.tabbar__tab')!
    expect(blank.className).toContain('tabbar__tab--active')
    expect(blank.draggable).toBe(false)
    act(() => blank.querySelector<HTMLButtonElement>('[aria-label="Close New tab"]')?.click())
    act(() => void tabs[2].dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })))
    expect(onCloseBlank).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
    act(() => void blank.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
    expect(el.querySelector('.ctx-menu')).toBeNull()

    const plus = el.querySelector<HTMLButtonElement>('button[aria-label="New tab"]')!
    expect(plus.title).toBe('New tab (Cmd+T)')
    // After the tabs, and no child of the scroller: it stays on show when the strip scrolls.
    expect(plus.closest('.tabbar')).toBeNull()
    expect(el.querySelector('.tabbar')?.compareDocumentPosition(plus)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    act(() => plus.click())
    expect(onNewTab).toHaveBeenCalledTimes(1)
  })

  it('the tooltips name the keys as they are NOW (YAZ-3410 item 3): a changed key, and no key at all', () => {
    const base = { tabs: ['/v/a.md'], active: '/v/a.md', onNewTab: vi.fn(), onToggleOverview: vi.fn(), ...noop, ...noNav }
    const titles = (el: HTMLElement) => [el.querySelector<HTMLButtonElement>('button[aria-label="New tab"]')?.title, el.querySelector<HTMLButtonElement>('[aria-label="Show all open tabs"]')?.title]
    expect(titles(mount({ ...base, hotkeys: { newTab: 'CmdOrCtrl+Alt+T', tabOverview: null } }))).toEqual(['New tab (Option+Cmd+T)', 'Show all open tabs'])
  })

  it('E: a tab is labelled with its title, a folder tab with its folder\'s; one the index does not hold keeps its file name (YAZ-2420 D14)', () => {
    const titles = new Map([['/v/up-001-abdul-k3m9x2pq7abc.md', 'UP-001 - Abdul'], ['/v/upwork', 'Upwork 2026']])
    const el = mount({ tabs: ['/v/up-001-abdul-k3m9x2pq7abc.md', '/v/upwork', '/v/scan.pdf'], active: '/v/scan.pdf', titles, ...noop, ...noNav })
    expect([...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['UP-001 - Abdul', 'Upwork 2026', 'scan.pdf'])
    expect(el.querySelector('[aria-label="Close UP-001 - Abdul"]')).not.toBeNull()
  })

  it('a FOLDER tab is labelled with the folder name, dots and all (YAZ-2290 D3)', () => {
    const el = mount({ tabs: ['/v/v1.2', '/v/Projects'], active: '/v/v1.2', ...noop, ...noNav })
    expect([...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['v1.2', 'Projects'])
  })

  it('a folder named like a file keeps its whole name once the Files tree says it is a folder (YAZ-2290)', async () => {
    const el = mount({ roots: ['/named'], tabs: ['/named/Pages.md', '/named/Plan.md'], active: '/named/Pages.md', ...noop, ...noNav })
    const labels = () => [...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent)
    expect(labels()).toEqual(['Pages', 'Plan']) // no tree yet: nothing says it is a folder
    vi.mocked(api.tree).mockResolvedValueOnce({ root: '/named', tree: [{ type: 'dir', name: 'Pages.md', path: '/named/Pages.md', children: [] }], generatedAt: 1 })
    await act(async () => void (await fetchTree('/named')))
    expect(labels()).toEqual(['Pages.md', 'Plan'])
    expect(el.querySelector('[aria-label="Close Pages.md"]')).not.toBeNull()
  })

  it("each tab shows its file's tree icon before its name: a folder page the folder's, a display name its file's, a file outside the vaults Material's (YAZ-3440 D11)", async () => {
    const icons = buildRowIcons({ '/v': { paths: { '/v/mine.md': 'lua', '/out/b.md': 'lua' } } }, ['/v'], [], true)
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    vi.mocked(api.tree).mockResolvedValueOnce({ root: '/v', tree: [{ type: 'dir', name: 'src', path: '/v/src', children: [] }], generatedAt: 1 })
    const tabs = [{ id: 'a', path: '/v/a.ts' }, { id: 'm', path: '/v/mine.md', name: 'My page' }, { id: 's', path: '/v/src' }, { id: 'o', path: '/out/b.md' }]
    act(() => root?.render(<IconsContext.Provider value={{ rowIcons: icons, roots: ['/v'] }}><IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={tabs} active="a" {...noop} {...noNav} /></IconsContext.Provider>))
    await act(async () => void (await fetchTree('/v')))
    const icon = (id: string) => container!.querySelector<HTMLElement>(`[data-tab="${id}"] .tabbar__label > .file-icon:first-child`)!
    // The same id the tree row of that path shows.
    expect(icon('a').dataset.icon).toBe(rowIcon(icons, '/v/a.ts', 'a.ts', 'file').id)
    expect(icon('m').dataset.icon).toBe('lua')
    expect(icon('m').hasAttribute('data-icon-custom')).toBe(true)
    expect(container!.querySelector('[data-tab="m"] .tabbar__label')?.textContent).toBe('My page')
    expect(icon('s').className).toBe('file-icon file-icon--dir')
    expect(icon('s').dataset.icon).toBe('folder-src')
    expect(icon('o').dataset.icon).toBe('markdown')
    expect(icon('o').hasAttribute('data-icon-custom')).toBe(false)
  })

  it("a board tab holds its extension after its name, for File icons Off to show (YAZ-3536 D4); a display name, a folder page and a page hold none", async () => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    vi.mocked(api.tree).mockResolvedValueOnce({ root: '/v', tree: [{ type: 'dir', name: 'Plan.drawio', path: '/v/Plan.drawio', children: [] }], generatedAt: 1 })
    const tabs = [{ id: 'f', path: '/v/Flow.drawio' }, { id: 'n', path: '/v/Map.excalidraw', name: 'Roadmap' }, { id: 'd', path: '/v/Plan.drawio' }, { id: 'a', path: '/v/a.md' }]
    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={tabs} active="f" {...noop} {...noNav} />))
    await act(async () => void (await fetchTree('/v')))
    const ending = (id: string) => container!.querySelector(`[data-tab="${id}"] .tabbar__label .name-ending`)
    expect(ending('f')?.textContent).toBe('.drawio')
    expect(container!.querySelector('[data-tab="f"] .tabbar__label')?.textContent).toBe('Flow.drawio') // hidden by app.css unless File icons Off
    expect([ending('n'), ending('d'), ending('a')]).toEqual([null, null, null])
  })

  it('marks only the active tab: aria-selected + the active modifier', () => {
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/b.md', ...noop, ...noNav })
    expect([...el.querySelectorAll('[role="tab"]')].map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    expect([...el.querySelectorAll('.tabbar__tab')].map((t) => t.classList.contains('tabbar__tab--active'))).toEqual([false, true])
  })

  it('clicking a tab activates it; the ✕ (labelled per file) closes it without activating', () => {
    const onActivate = vi.fn()
    const onClose = vi.fn()
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', onActivate, onClose, onMove: vi.fn(), ...noNav })
    act(() => el.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]?.click())
    expect(onActivate).toHaveBeenCalledWith('/v/b.md')
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Close b"]')?.click())
    expect(onClose).toHaveBeenCalledWith('/v/b.md')
    expect(onActivate).toHaveBeenCalledTimes(1)
  })

  it('middle-click closes a tab (the browser-tab convention); other aux buttons do nothing', () => {
    const onClose = vi.fn()
    const el = mount({ tabs: ['/v/a.md'], active: '/v/a.md', onActivate: vi.fn(), onClose, onMove: vi.fn(), ...noNav })
    const tab = el.querySelector<HTMLButtonElement>('[role="tab"]')
    act(() => void tab?.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true })))
    expect(onClose).toHaveBeenCalledWith('/v/a.md')
    act(() => void tab?.dispatchEvent(new MouseEvent('auxclick', { button: 2, bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('renders an empty strip with no tabs (rule 2: the strip shows whenever a folder is open)', () => {
    const el = mount({ tabs: [], active: null, ...noop, ...noNav })
    expect(el.querySelector('.tabbar')).not.toBeNull()
    expect(el.querySelectorAll('[role="tab"]')).toHaveLength(0)
  })
})

describe('TabBar drag-to-reorder (I3, GRO-2235)', () => {
  const TABS = ['/v/a.md', '/v/b.md', '/v/c.md']
  const tabAt = (el: HTMLElement, i: number) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')][i]
  beforeEach(layTabsOut)
  afterEach(putLayoutBack)
  /**
   * Drag events bubble like the real thing; jsdom has no DragEvent, the handlers guard
   * `dataTransfer` (the groupDrag idiom). On a tab, the sign of clientX is the half:
   * negative = before the tab, else after (`xOn`).
   */
  const fire = (target: Element, type: string, clientX = 0) =>
    act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: xOn(target, clientX) })))
  /** The frame after a drag starts, when the grabbed tab leaves the strip (YAZ-3808 6A). */
  const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))

  it('YAZ-5016: the Inbox tab drags like a page tab: let go before a, it stands first; a page tab dragged past it moves among the page tabs, and the Inbox tab by the tab it now stands after', async () => {
    const onMove = vi.fn()
    const inbox = { label: 'Inbox', active: false, at: 3, onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn() }
    const el = mount({ tabs: TABS, active: '/v/a.md', inbox, onActivate: vi.fn(), onClose: vi.fn(), onMove, ...noNav })
    const names = () => [...el.querySelectorAll('.tabbar [role="tab"]')].map((t) => t.textContent)
    expect(names()).toEqual(['a', 'b', 'c', 'Inbox'])
    // The Inbox tab is a tab of the strip's slots: it parts the tabs and leaves its own room, as a page tab does.
    fire(tabAt(el, 3), 'dragstart')
    await nextFrame()
    expect(tabAt(el, 3).classList.contains('tabbar__tab--dragging')).toBe(true)
    fire(tabAt(el, 0), 'dragover', -5)
    expect(tabAt(el, 0).classList.contains('tabbar__tab--gap-before')).toBe(true)
    fire(tabAt(el, 0), 'drop', -5)
    expect(inbox.onMove).toHaveBeenCalledExactlyOnceWith(null) // first: after no page tab
    expect(onMove).not.toHaveBeenCalled() // no page tab moved
    // App puts it there: the strip draws it first.
    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={TABS} active="/v/a.md" inbox={{ ...inbox, at: 0 }} onActivate={vi.fn()} onClose={vi.fn()} onMove={onMove} {...noNav} />))
    expect(names()).toEqual(['Inbox', 'a', 'b', 'c'])
    // c, let go before the Inbox tab: c is the first page tab now, and the Inbox tab stands after it.
    fire(tabAt(el, 3), 'dragstart')
    fire(tabAt(el, 0), 'drop', -5)
    expect(onMove).toHaveBeenCalledExactlyOnceWith(2, 0)
    expect(inbox.onMove).toHaveBeenLastCalledWith('/v/c.md')
    // The drag carries no page: no other window, panel or page takes the Inbox tab.
    const data = { types: [] as string[], setData(type: string) { this.types.push(type) }, effectAllowed: '' }
    const start = new MouseEvent('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(start, 'dataTransfer', { value: data })
    act(() => void tabAt(el, 0).dispatchEvent(start))
    expect(data.types).toEqual(['application/x-yaseen-inbox-tab'])
  })

  it('dropping past a tab\'s midpoint calls onMove with the final index; the grab class and the gap classes mark the drag', async () => {
    const onMove = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove, ...noNav })
    fire(tabAt(el, 0), 'dragstart')
    // The Mac takes the tab's picture first: the tab leaves the strip one frame later (YAZ-3808 6A).
    expect(tabAt(el, 0).classList.contains('tabbar__tab--dragging')).toBe(false)
    await nextFrame()
    expect(tabAt(el, 0).classList.contains('tabbar__tab--dragging')).toBe(true)
    fire(tabAt(el, 2), 'dragover', 5) // right half of c → the end slot: the tabs part after the last one (--gap-after)
    expect(tabAt(el, 2).classList.contains('tabbar__tab--gap-after')).toBe(true)
    fire(tabAt(el, 2), 'drop', 5)
    expect(onMove).toHaveBeenCalledWith(0, 2) // a lands last
    expect(el.querySelector('.tabbar__tab--dragging')).toBeNull() // drag state cleared
  })

  it('dropping on a tab\'s left half inserts BEFORE it: the tabs part there (--gap-before on that tab)', () => {
    const onMove = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove, ...noNav })
    fire(tabAt(el, 0), 'dragstart')
    fire(tabAt(el, 2), 'dragover', -5)
    expect(tabAt(el, 2).classList.contains('tabbar__tab--gap-before')).toBe(true)
    fire(tabAt(el, 2), 'drop', -5)
    expect(onMove).toHaveBeenCalledWith(0, 1) // before c, after the grab point shifted one left
  })

  it('S89: the gap opens only where a drop would move the tab — not on either side of the grabbed tab — and the strip\'s tail after the "+" is the end slot too', () => {
    const onMove = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove, onNewTab: vi.fn(), ...noNav })
    const gaps = () => [...el.querySelectorAll('.tabbar__tab--gap-before, .tabbar__tab--gap-after')].map((tab) => tab.textContent?.replace('✕', ''))
    fire(tabAt(el, 1), 'dragstart')
    fire(tabAt(el, 1), 'dragover', -5) // before itself
    expect(gaps()).toEqual([])
    fire(tabAt(el, 1), 'dragover', 5) // after itself
    expect(gaps()).toEqual([])
    fire(tabAt(el, 0), 'dragover', -5)
    expect(gaps()).toEqual(['a'])
    // The tail: the row's room after the "+", which a drag can drop on as on the strip's own end.
    const tail = el.querySelector<HTMLElement>('.tabbar-tail')!
    expect(tail.previousElementSibling?.getAttribute('aria-label')).toBe('New tab')
    fire(tail, 'dragover')
    expect(gaps()).toEqual(['c'])
    fire(tail, 'drop')
    expect(onMove).toHaveBeenCalledExactlyOnceWith(1, 2) // b lands last: the same order the rule always gave
    expect(gaps()).toEqual([])
  })

  it('dropping back on the grabbed slot is a no-op; dragend clears an abandoned drag', () => {
    const onMove = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove, ...noNav })
    fire(tabAt(el, 1), 'dragstart')
    fire(tabAt(el, 1), 'drop', -5) // before itself = its own slot
    expect(onMove).not.toHaveBeenCalled()
    fire(tabAt(el, 1), 'dragstart')
    fire(tabAt(el, 1), 'dragend')
    expect(el.querySelector('.tabbar__tab--dragging')).toBeNull()
  })

  it('writes the private main-owner payload instead of exposing a text/plain path — with this window, the copy and the vault\'s index, so another window can take it (YAZ-3637 D1)', () => {
    const data = {
      types: [] as string[],
      effectAllowed: 'none',
      setData: vi.fn(),
      getData: vi.fn(() => ''),
    } as unknown as DataTransfer
    const el = mount({ roots: ['/u', '/v'], tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav })
    const event = new MouseEvent('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: data })
    act(() => void tabAt(el, 0).dispatchEvent(event))
    // Two types: jsdom draws no tab, so the drag carries no width (YAZ-3808 6A4), and a strip opens its own room.
    expect(data.setData).toHaveBeenCalledTimes(2)
    expect(data.setData).toHaveBeenCalledWith(
      WORKSPACE_PAGE_MIME,
      JSON.stringify({ path: '/v/a.md', owner: 'main', from: 'w1', copy: 0 }),
    )
    expect(data.setData).toHaveBeenCalledWith('application/x-yaseen-from-w1.1', '1')
    expect(data.effectAllowed).toBe('move')
  })

  it('a second tab of one page drags as copy 1 (YAZ-3637 D1: the ref another window sends back)', () => {
    const data = { types: [] as string[], effectAllowed: 'none', setData: vi.fn(), getData: vi.fn(() => '') } as unknown as DataTransfer
    const el = mount({ tabs: ['/v/a.md', '/v/b.md', '/v/a.md'], active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav })
    const event = new MouseEvent('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: data })
    act(() => void tabAt(el, 2).dispatchEvent(event))
    expect(data.setData).toHaveBeenCalledWith(WORKSPACE_PAGE_MIME, JSON.stringify({ path: '/v/a.md', owner: 'main', from: 'w1', copy: 1 }))
  })

  it('accepts one validated right-owner drop at a before/end insertion slot and ignores foreign data', () => {
    const onDropPage = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), onDropPage, ...noNav })
    const fireData = (target: Element, type: string, data: DataTransfer, clientX = 0): MouseEvent => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: xOn(target, clientX) })
      Object.defineProperty(event, 'dataTransfer', { value: data })
      act(() => void target.dispatchEvent(event))
      return event
    }
    const data = {
      types: [WORKSPACE_PAGE_MIME],
      effectAllowed: 'move',
      dropEffect: 'none',
      getData: vi.fn(() => JSON.stringify({ path: '/v/right.md', owner: 'right', from: 'w1', copy: 0 })),
      setData: vi.fn(),
    } as unknown as DataTransfer
    expect(fireData(tabAt(el, 1), 'dragover', data, -5).defaultPrevented).toBe(true)
    expect(tabAt(el, 1).classList.contains('tabbar__tab--gap-before')).toBe(true)
    fireData(tabAt(el, 1), 'drop', data, -5)
    expect(onDropPage).toHaveBeenCalledExactlyOnceWith({ path: '/v/right.md', owner: 'right', from: 'w1', copy: 0 }, 1)

    fireData(tabAt(el, 2), 'dragover', data, 5)
    expect(tabAt(el, 2).classList.contains('tabbar__tab--gap-after')).toBe(true)
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(el.querySelector('.tabbar__tab--gap-after')).toBeNull()
    expect(onDropPage).toHaveBeenCalledTimes(1)

    const foreign = { ...data, types: ['text/plain'] } as unknown as DataTransfer
    expect(fireData(el.querySelector('.tabbar')!, 'dragover', foreign).defaultPrevented).toBe(false)
    fireData(el.querySelector('.tabbar')!, 'drop', foreign)
    expect(onDropPage).toHaveBeenCalledTimes(1)
  })
})

describe('TabBar: a tab of ANOTHER window (YAZ-3637 D1, D4, D6)', () => {
  const TABS = ['/v/a.md', '/v/b.md', '/v/c.md']
  const tabAt = (el: HTMLElement, i: number) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')][i]
  beforeEach(layTabsOut)
  afterEach(putLayoutBack)
  const fireData = (target: Element, type: string, data: DataTransfer, clientX = 0): MouseEvent => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: xOn(target, clientX) })
    Object.defineProperty(event, 'dataTransfer', { value: data })
    act(() => void target.dispatchEvent(event))
    return event
  }
  /** Another window's drag as Chromium shows it: the type names while it passes over (the data unreadable), the data on the drop. */
  const foreign = (readable: boolean) => ({
    types: [WORKSPACE_PAGE_MIME, 'application/x-yaseen-from-w2.0'],
    effectAllowed: 'move',
    dropEffect: 'none',
    getData: vi.fn(() => (readable ? JSON.stringify({ path: '/w/x.md', owner: 'main', from: 'w2', copy: 1 }) : '')),
    setData: vi.fn(),
  } as unknown as DataTransfer)
  const base = { tabs: TABS, active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), onDropPage: vi.fn(), ...noNav }

  it('D4, D6: the line shows only when takesDrag says this window takes the drag; the drop hands the window, the ref and the slot to onDropFromWindow, never to onDropPage', () => {
    const onDropFromWindow = vi.fn()
    const takesDrag = vi.fn((data: DataTransfer) => data.types.includes('application/x-yaseen-from-w2.0'))
    const el = mount({ ...base, takesDrag, onDropFromWindow })
    expect(fireData(tabAt(el, 1), 'dragover', foreign(false), -5).defaultPrevented).toBe(true)
    expect(takesDrag).toHaveBeenCalled()
    expect(tabAt(el, 1).classList.contains('tabbar__tab--gap-before')).toBe(true)
    fireData(tabAt(el, 1), 'drop', foreign(true), -5)
    expect(onDropFromWindow).toHaveBeenCalledExactlyOnceWith('w2', { path: '/w/x.md', copy: 1 }, 1)
    expect(base.onDropPage).not.toHaveBeenCalled()
    // The tab comes through main: its gap waits for it (YAZ-3808 6A1).
    expect(tabAt(el, 1).classList.contains('tabbar__tab--gap-before')).toBe(true)
    // A drag this window does not take: no line, the drop is not taken, nothing happens.
    const other = { ...foreign(false), types: [WORKSPACE_PAGE_MIME, 'application/x-yaseen-from-w2.1'] } as unknown as DataTransfer
    expect(fireData(tabAt(el, 2), 'dragover', other, 5).defaultPrevented).toBe(false)
    expect(el.querySelector('.tabbar__tab--gap-after')).toBeNull()
    fireData(tabAt(el, 2), 'drop', { ...other, getData: foreign(true).getData } as unknown as DataTransfer, 5)
    expect(onDropFromWindow).toHaveBeenCalledTimes(1)
    // The end slot, by the tail after the "+".
    const tail = el.querySelector<HTMLElement>('.tabbar-tail')!
    expect(fireData(tail, 'dragover', foreign(false)).defaultPrevented).toBe(true)
    fireData(tail, 'drop', foreign(true))
    expect(onDropFromWindow).toHaveBeenLastCalledWith('w2', { path: '/w/x.md', copy: 1 }, 3)
  })

  it('YAZ-3808 D5: another window\'s drag held at the strip\'s end scrolls it; Esc stops the scroll and puts the line out', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0))
    const el = mount({ ...base, takesDrag: () => true, onDropFromWindow: vi.fn() })
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    strip.getBoundingClientRect = () => ({ left: 100, right: 400, top: 0, bottom: 40, width: 300, height: 40 }) as DOMRect
    fireData(tabAt(el, 2), 'dragover', foreign(false), 395)
    expect(frames).toHaveLength(1)
    expect(el.querySelector('.tabbar__tab--gap-after, .tabbar__tab--gap-before')).not.toBeNull()
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(frames).toHaveLength(0)
    expect(el.querySelector('.tabbar__tab--gap-after, .tabbar__tab--gap-before')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('D4: the line goes out when another window\'s drag leaves the row, and on a drop elsewhere that never bubbles', () => {
    const el = mount({ ...base, takesDrag: () => true, onDropFromWindow: vi.fn() })
    const row = el.querySelector<HTMLElement>('.tabbar-row')!
    fireData(tabAt(el, 1), 'dragover', foreign(false), -5)
    expect(el.querySelector('.tabbar__tab--gap-before')).not.toBeNull()
    act(() => void row.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    expect(el.querySelector('.tabbar__tab--gap-before')).toBeNull()
    // A drop on the page below, stopped on its way down (App's catch): the window hears it in the capture phase.
    fireData(tabAt(el, 1), 'dragover', foreign(false), -5)
    expect(el.querySelector('.tabbar__tab--gap-before')).not.toBeNull()
    const below = document.createElement('div')
    document.body.appendChild(below)
    below.addEventListener('drop', (e) => e.stopPropagation(), { capture: true })
    act(() => void below.dispatchEvent(new Event('drop', { bubbles: true })))
    expect(el.querySelector('.tabbar__tab--gap-before')).toBeNull()
    below.remove()
  })

  it('with no door (no onDropFromWindow) another window\'s drag is ignored, as foreign data is', () => {
    const el = mount({ ...base, takesDrag: () => true })
    expect(fireData(tabAt(el, 1), 'dragover', foreign(false), -5).defaultPrevented).toBe(false)
    fireData(tabAt(el, 1), 'drop', foreign(true), -5)
    expect(base.onDropPage).not.toHaveBeenCalled()
  })

  it('D1, D3: a drag that ends with no surface taking it (dropEffect none) tears the tab off at the screen point; a reorder, and a drop something took, never do', () => {
    const onTearOff = vi.fn()
    const onMove = vi.fn()
    const el = mount({ ...base, onMove, onTearOff })
    const end = (dropEffect: string, screenX: number, screenY: number) => {
      const event = new MouseEvent('dragend', { bubbles: true, cancelable: true, screenX, screenY })
      Object.defineProperty(event, 'dataTransfer', { value: { dropEffect, types: [] } })
      act(() => void tabAt(el, 0).dispatchEvent(event))
    }
    fireData(tabAt(el, 0), 'dragstart', foreign(true))
    end('none', 640, 480)
    expect(onTearOff).toHaveBeenCalledExactlyOnceWith('/v/a.md', '/v/a.md', { x: 640, y: 480 })
    expect(el.querySelector('.tabbar__tab--dragging')).toBeNull()
    // A reorder in the strip: the drop took it.
    fireData(tabAt(el, 0), 'dragstart', foreign(true))
    fireData(tabAt(el, 2), 'drop', foreign(true), 5)
    expect(onMove).toHaveBeenCalledWith(0, 2)
    end('move', 10, 10)
    expect(onTearOff).toHaveBeenCalledTimes(1)
  })
})

describe('TabBar slide and room (YAZ-2656 D12)', () => {
  const props = { onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav }
  const render = (next: Partial<TabBarProps> & Pick<TabBarProps, 'tabs' | 'active'>) => act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} {...props} {...next} />))
  const sliding = (el: HTMLElement, cls: string) => [...el.querySelectorAll(`.tabbar__tab--${cls}`)].map((tab) => tab.textContent?.replace('✕', ''))
  /** Motion is allowed (jsdom has no matchMedia, and there nothing slides shut). */
  const allowMotion = () => Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) })
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).matchMedia
    vi.useRealTimers()
  })

  it('S88: a tab that joins the strip slides open — not the tabs the strip starts with, and not a page that takes a tab\'s place; the blank tab slides open, and the page that fills it does not', () => {
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', ...props })
    expect(sliding(el, 'in')).toEqual([])
    // The preview tab shows another page: same count, a new element, no slide.
    render({ tabs: ['/v/a.md', '/v/c.md'], active: '/v/c.md' })
    expect(sliding(el, 'in')).toEqual([])
    render({ tabs: ['/v/a.md', '/v/c.md', '/v/d.md'], active: '/v/d.md' })
    expect(sliding(el, 'in')).toEqual(['d'])
    // It keeps the class while it stands, so a render in the middle of the slide does not cut it.
    render({ tabs: ['/v/a.md', '/v/c.md', '/v/d.md'], active: '/v/a.md' })
    expect(sliding(el, 'in')).toEqual(['d'])
    render({ tabs: ['/v/a.md', '/v/c.md', '/v/d.md'], active: '/v/a.md', blank: true })
    expect(sliding(el, 'in')).toEqual(['d', 'New tab'])
    render({ tabs: ['/v/a.md', '/v/c.md', '/v/d.md', '/v/e.md'], active: '/v/e.md', blank: false })
    expect(sliding(el, 'in')).toEqual(['d'])
    // A tab that closes, or one that moves, builds no other tab again (YAZ-2657 A3): a later tab
    // stays the SAME element, so its slide does not play a second time and it keeps hover and focus.
    const tabOf = (name: string) => [...el.querySelectorAll('.tabbar__tab')].find((tab) => tab.textContent?.replace('✕', '') === name)
    const [d, e] = [tabOf('d'), tabOf('e')]
    render({ tabs: ['/v/a.md', '/v/d.md', '/v/e.md'], active: '/v/e.md', blank: false })
    expect([tabOf('d') === d, tabOf('e') === e]).toEqual([true, true])
    render({ tabs: ['/v/e.md', '/v/a.md', '/v/d.md'], active: '/v/e.md', blank: false })
    expect([tabOf('d') === d, tabOf('e') === e]).toEqual([true, true])
  })

  it('YAZ-3808 6C: the slide-open class goes when the slide ends, so a tab that moves later does not play it again (a flash)', () => {
    const el = mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', ...props })
    render({ tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], active: '/v/c.md' })
    expect(sliding(el, 'in')).toEqual(['c'])
    const c = [...el.querySelectorAll('[data-tab]')].find((tab) => tab.textContent?.startsWith('c'))!
    // jsdom has no AnimationEvent, so React listens for the prefixed name there. An animation inside the tab is not its slide.
    act(() => void c.querySelector('.tabbar__close')!.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true })))
    expect(sliding(el, 'in')).toEqual(['c'])
    act(() => void c.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true })))
    expect(sliding(el, 'in')).toEqual([])
    // It moves to the front: put back in the strip, it has no slide to play.
    render({ tabs: ['/v/c.md', '/v/a.md', '/v/b.md'], active: '/v/c.md' })
    expect(sliding(el, 'in')).toEqual([])
  })

  it('S88: a closed tab slides shut where it stood — a ghost that is no tab, gone after the slide; with no motion asked for there is none', () => {
    vi.useFakeTimers()
    const el = mount({ tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], active: '/v/a.md', ...props })
    render({ tabs: ['/v/a.md', '/v/c.md'], active: '/v/a.md' })
    expect(sliding(el, 'out')).toEqual([]) // no matchMedia: nothing slides

    allowMotion()
    render({ tabs: ['/v/c.md'], active: '/v/c.md' })
    expect([...el.querySelectorAll('.tabbar__tab')].map((tab) => tab.textContent?.replace('✕', ''))).toEqual(['a', 'c'])
    expect(sliding(el, 'out')).toEqual(['a'])
    // The ghost is nothing to act on: no tab role, no ✕, hidden from a reader.
    expect([...el.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['c'])
    expect(el.querySelector('.tabbar__tab--out')?.getAttribute('aria-hidden')).toBe('true')
    expect(el.querySelector('.tabbar__tab--out button')).toBeNull()
    // The ghost goes when the slide ends: the time the row hands the stylesheet is the timer's own (YAZ-2657 A19).
    const ms = parseInt(el.querySelector<HTMLElement>('.tabbar-row')!.style.getPropertyValue('--tab-slide-ms'), 10)
    act(() => void vi.advanceTimersByTime(ms - 1))
    expect(sliding(el, 'out')).toEqual(['a'])
    act(() => void vi.advanceTimersByTime(1))
    expect(sliding(el, 'out')).toEqual([])
    // A page that takes a tab's place closes nothing.
    render({ tabs: ['/v/d.md'], active: '/v/d.md' })
    expect(sliding(el, 'out')).toEqual([])
  })

  it('S93: with the right panel closed the row keeps room at its end for the "Show right panel" button', () => {
    const el = mount({ tabs: ['/v/a.md'], active: '/v/a.md', reserveEnd: true, ...props })
    expect(el.querySelector('.tabbar-row')?.className).toContain('tabbar-row--end')
    render({ tabs: ['/v/a.md'], active: '/v/a.md', reserveEnd: false })
    expect(el.querySelector('.tabbar-row')?.className).not.toContain('tabbar-row--end')
  })
})

describe('TabBar keeps the active tab in view (I3 overflow polish)', () => {
  it('activation scrolls the ACTIVE tab into view when scrollIntoView exists (jsdom lacks it: the ?. guard is every other test here)', () => {
    const spy = vi.fn()
    ;(HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView = spy
    try {
      mount({ tabs: ['/v/a.md', '/v/b.md'], active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav })
      act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={['/v/a.md', '/v/b.md']} active="/v/b.md" onActivate={vi.fn()} onClose={vi.fn()} onMove={vi.fn()} {...noNav} />))
      const activeTab = spy.mock.contexts.at(-1) as HTMLElement
      expect(activeTab.classList.contains('tabbar__tab--active')).toBe(true)
      expect(activeTab.querySelector('[role="tab"]')?.textContent).toBe('b')
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView
    }
  })
})

describe('TabBar right-click menu (YAZ-922)', () => {
  const TABS = ['/vault/Page.md', '/vault/sub/Deep Page.md']
  const props = { tabs: TABS, active: '/vault/Page.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav }

  /** jsdom has no clipboard; the menu's only job is to hand the path to it, so spy on writeText. */
  let writeText: ReturnType<typeof vi.fn>
  const hadClipboard = 'clipboard' in navigator

  beforeEach(() => {
    writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true })
  })

  afterEach(() => {
    if (!hadClipboard) delete (navigator as unknown as Record<string, unknown>).clipboard
  })

  const tabAt = (el: HTMLElement, i: number) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')][i]

  /** Right-click a tab; returns the event so the caller can check it was swallowed. */
  const rightClick = (target: Element, clientX = 0, clientY = 0): MouseEvent => {
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX, clientY })
    act(() => void target.dispatchEvent(e))
    return e
  }

  const menuOf = (el: HTMLElement) => el.querySelector<HTMLElement>('.ctx-menu')
  const items = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]

  it('right-clicking a tab opens a role=menu at the pointer with Show in sidebar, Copy path, and the OS actions', () => {
    const el = mount(props)
    expect(menuOf(el)).toBeNull() // nothing until asked for
    const e = rightClick(tabAt(el, 0), 120, 42)
    expect(e.defaultPrevented).toBe(true) // the OS menu never shows
    const menu = menuOf(el)
    expect(menu?.getAttribute('role')).toBe('menu')
    expect(menu?.style.left).toBe('120px')
    expect(menu?.style.top).toBe('42px')
    expect(items(el).map((b) => b.textContent)).toEqual(['Show in sidebar', 'Copy path', 'Copy link', 'Reveal in Finder', 'Open in VS Code'])
  })

  it('Show in sidebar targets the right-clicked inactive tab, closes the menu, and never activates it', () => {
    const onActivate = vi.fn()
    const onShowInSidebar = vi.fn()
    const el = mount({ ...props, onActivate, onShowInSidebar })
    rightClick(tabAt(el, 1))
    act(() => items(el)[0]?.click())
    expect(onShowInSidebar).toHaveBeenCalledExactlyOnceWith('/vault/sub/Deep Page.md')
    expect(onActivate).not.toHaveBeenCalled()
    expect(menuOf(el)).toBeNull()
  })

  it('"Move to ▸ Right panel" transfers the exact tab and closes the menu (YAZ-3091 D3, S18)', () => {
    const onMoveToRight = vi.fn()
    const el = mount({ ...props, onMoveToRight })
    rightClick(tabAt(el, 1))
    act(() => items(el).find((item) => item.textContent === 'Move to')?.click())
    const move = items(el).find((item) => item.textContent === 'Right panel')
    act(() => move?.click())
    expect(onMoveToRight).toHaveBeenCalledExactlyOnceWith('/vault/sub/Deep Page.md')
    expect(menuOf(el)).toBeNull()
  })

  it('clamps the menu inside the viewport when the pointer is near its right and bottom edges', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const width = this.classList.contains('ctx-menu') ? 160 : 0
      const height = this.classList.contains('ctx-menu') ? 180 : 0
      return { width, height, left: 0, top: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    })
    try {
      const el = mount(props)
      rightClick(tabAt(el, 0), 1000, 700)
      expect(menuOf(el)?.style.left).toBe('864px')
      expect(menuOf(el)?.style.top).toBe('580px') // 768 - 8 - 180: the window's edge keeps 8 px (YAZ-4970)
    } finally {
      rect.mockRestore()
    }
  })

  it('Copy path writes the tab\'s ABSOLUTE path — not the label — and closes the menu', () => {
    const el = mount(props)
    rightClick(tabAt(el, 1))
    act(() => items(el)[1]?.click())
    expect(writeText).toHaveBeenCalledWith('/vault/sub/Deep Page.md')
    expect(menuOf(el)).toBeNull()
  })

  it('Copy path and Copy link are a tab\'s copy items, a page\'s and a folder\'s: no "Copy ID" (YAZ-2420 D22, D31; YAZ-6786 D5A)', async () => {
    vi.mocked(api.tree).mockResolvedValueOnce({ root: '/one', tree: [{ type: 'dir', name: 'Projects', path: '/one/Projects', children: [] }], generatedAt: 1 })
    await fetchTree('/one')
    const el = mount({ ...props, roots: ['/one'], tabs: ['/one/Page.md', '/one/Projects'] })
    for (const i of [0, 1]) {
      rightClick(tabAt(el, i))
      expect(items(el).map((b) => b.textContent).filter((label) => label?.startsWith('Copy'))).toEqual(['Copy path', 'Copy link'])
    }
  })

  it('YAZ-3264 D2, S14, YAZ-6550: the tab\'s list state is read when the menu opens; "Add to focus" sits directly above "Remove from favorites" and toggles THAT path with it', () => {
    const listState = vi.fn(() => ({ focus: false, favorite: true }))
    const [onToggleFocus, onToggleFavorite] = [vi.fn(), vi.fn()]
    const el = mount({ ...props, listState, onToggleFocus, onToggleFavorite })
    rightClick(tabAt(el, 1))
    expect(listState).toHaveBeenCalledExactlyOnceWith('/vault/sub/Deep Page.md')
    const labels = items(el).map((b) => b.textContent)
    expect(labels).toEqual(['Show in sidebar', 'Copy path', 'Copy link', 'Add to focus', 'Remove from favorites', 'Reveal in Finder', 'Open in VS Code'])
    expect(labels.indexOf('Add to focus')).toBe(labels.indexOf('Remove from favorites') - 1)
    act(() => items(el)[3]?.click())
    expect(onToggleFocus).toHaveBeenCalledExactlyOnceWith(['/vault/sub/Deep Page.md'], false)
    expect(menuOf(el)).toBeNull()
    rightClick(tabAt(el, 1))
    act(() => items(el)[4]?.click())
    expect(onToggleFavorite).toHaveBeenCalledExactlyOnceWith(['/vault/sub/Deep Page.md'], true)
  })

  it('a tab menu has no review item: a card is turned off on the card (YAZ-4967, D6)', () => {
    const el = mount(props)
    rightClick(tabAt(el, 1))
    expect(items(el).map((b) => b.textContent)).toEqual(['Show in sidebar', 'Copy path', 'Copy link', 'Reveal in Finder', 'Open in VS Code'])
  })

  it('the menu retargets: right-clicking another tab copies THAT tab\'s path', () => {
    const el = mount(props)
    rightClick(tabAt(el, 0))
    rightClick(tabAt(el, 1))
    act(() => items(el)[1]?.click())
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith('/vault/sub/Deep Page.md')
  })

  it('Escape anywhere in the window dismisses the menu', () => {
    const el = mount(props)
    rightClick(tabAt(el, 0))
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })))
    expect(menuOf(el)).not.toBeNull() // other keys are none of its business
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(menuOf(el)).toBeNull()
  })

  it('a press OUTSIDE dismisses the menu: it lands on the overlay that covers the window (the sidebar\'s `ContextMenu`, YAZ-2949 D6)', () => {
    const el = mount(props)
    rightClick(tabAt(el, 0))
    act(() => void el.querySelector('.ctx-overlay')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(menuOf(el)).toBeNull()
  })

  it('a press INSIDE the menu keeps it open (the item stops propagation, so the click can land)', () => {
    const el = mount(props)
    rightClick(tabAt(el, 0))
    act(() => void items(el)[1]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(menuOf(el)).not.toBeNull()
    // …and the press that survived is followed by the click that actually copies.
    act(() => items(el)[1]?.click())
    expect(writeText).toHaveBeenCalledWith('/vault/Page.md')
  })

  it('closing the menu unhooks its window listeners (no stray dismissals after the fact)', () => {
    const el = mount(props)
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    try {
      rightClick(tabAt(el, 0))
      expect(add.mock.calls.map((c) => c[0])).toEqual(['keydown'])
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
      expect(menuOf(el)).toBeNull()
      expect(remove.mock.calls.map((c) => c[0])).toEqual(['keydown'])
    } finally {
      add.mockRestore()
      remove.mockRestore()
    }
  })
})

describe('TabBar history buttons (YAZ-721; the keys since YAZ-3647 D7)', () => {
  const btn = (el: HTMLElement, label: string) => el.querySelector<HTMLButtonElement>(`.tabbar-nav__btn[aria-label="${label}"]`)
  const tabs = { tabs: ['/v/a.md'], active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn() }

  it('renders ◀ ▶ left of the tablist, each labelled and tooltipped with its key (YAZ-3647 D7)', () => {
    const el = mount({ ...tabs, ...noNav })
    const labels = [...el.querySelectorAll<HTMLButtonElement>('.tabbar-nav__btn')]
    expect(labels.map((b) => b.getAttribute('aria-label'))).toEqual(['Back', 'Forward'])
    expect(labels.map((b) => b.title)).toEqual(['Back (Option+Cmd+Left)', 'Forward (Option+Cmd+Right)'])
    // Outside .tabbar, so the strip's own drop guards (e.target !== e.currentTarget) are untouched.
    expect(el.querySelector('.tabbar .tabbar-nav__btn')).toBeNull()
  })

  it('with a new tab to open a step in, the tooltip names the clicks that are not a step too (YAZ-4156 1)', () => {
    const el = mount({ ...tabs, ...noNav, onOpenStep: vi.fn() })
    expect([...el.querySelectorAll<HTMLButtonElement>('.tabbar-nav__btn')].map((b) => b.title)).toEqual([
      'Back (Option+Cmd+Left)\n⌘-click: open in a new tab\nRight-click or hold: history',
      'Forward (Option+Cmd+Right)\n⌘-click: open in a new tab\nRight-click or hold: history',
    ])
  })

  it('with the sidebar collapsed (YAZ-1759), Show sidebar leads the row as a peer of ◀ ▶ and reopens on click', () => {
    const onShowSidebar = vi.fn()
    const el = mount({ ...tabs, ...noNav, onShowSidebar })
    const labels = [...el.querySelectorAll<HTMLButtonElement>('.tabbar-nav__btn')]
    expect(labels.map((b) => b.getAttribute('aria-label'))).toEqual(['Show sidebar', 'Back', 'Forward'])
    expect(labels[0]?.title).toBe('Show sidebar')
    expect(el.querySelector('.tabbar-nav')?.firstElementChild).toBe(labels[0])
    act(() => btn(el, 'Show sidebar')?.click())
    expect(onShowSidebar).toHaveBeenCalledTimes(1)
    // A flex child of the nav row, not a floater over it — and still outside .tabbar (same guard as above).
    expect(el.querySelector('.tabbar .tabbar-nav__btn')).toBeNull()
  })

  it('each button is disabled exactly when its side of the stack has nowhere to go', () => {
    const el = mount({ ...tabs, canBack: true, canForward: false, onBack: vi.fn(), onForward: vi.fn() })
    expect(btn(el, 'Back')?.disabled).toBe(false)
    expect(btn(el, 'Forward')?.disabled).toBe(true)
  })

  it('clicking an enabled button steps that way', () => {
    const onBack = vi.fn()
    const onForward = vi.fn()
    const el = mount({ ...tabs, canBack: true, canForward: true, onBack, onForward })
    act(() => btn(el, 'Back')?.click())
    act(() => btn(el, 'Forward')?.click())
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(onForward).toHaveBeenCalledTimes(1)
  })

  describe('the menus of ‹ and › (YAZ-3647 E3)', () => {
    const titles = new Map([['/v/trip.md', 'Trip plan'], ['/v/groceries.md', 'Groceries']])
    // Each row carries its step's id, not its place in the list (YAZ-3678 F4): a close can move the places while the menu is open.
    const backSteps = [{ id: 41, path: '/v/trip.md', zoom: 'k1:0' }, { id: 17, path: '/v/groceries.md', zoom: null }, { id: 9, path: '/v/trip.md', zoom: 'k9:0' }]
    const zoomLabels = new Map([['k1:0', 'Day 1: Lisbon']])
    const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu .ctx-menu__item')]
    const press = (el: HTMLElement, type: string, init: MouseEventInit = {}) => act(() => void el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init })))

    it('a right-click on ‹ lists the steps behind, the nearest first: the page, and " › bullet" when its text is known; a row goes straight to its step, by id (YAZ-3678 F4)', () => {
      const onBack = vi.fn()
      const onGoToStep = vi.fn()
      const el = mount({ ...tabs, titles, canBack: true, canForward: false, onBack, onForward: vi.fn(), backSteps, onGoToStep, zoomLabels })
      press(btn(el, 'Back')!, 'contextmenu', { clientX: 10, clientY: 20 })
      expect(rows().map((r) => r.textContent)).toEqual(['Trip plan › Day 1: Lisbon', 'Groceries', 'Trip plan'])
      act(() => rows()[1].click())
      expect(onGoToStep).toHaveBeenCalledExactlyOnceWith(17)
      expect([rows().length, onBack.mock.calls.length]).toEqual([0, 0])
    })

    it('a press held NAV_HOLD_MS opens the menu, and the click that ends it takes no step; a short press is a plain Back', () => {
      vi.useFakeTimers()
      try {
        const onBack = vi.fn()
        const el = mount({ ...tabs, titles, canBack: true, canForward: false, onBack, onForward: vi.fn(), backSteps, onGoToStep: vi.fn(), zoomLabels })
        const back = btn(el, 'Back')!
        press(back, 'mousedown')
        act(() => void vi.advanceTimersByTime(NAV_HOLD_MS - 1))
        press(back, 'mouseup')
        act(() => back.click())
        expect([rows().length, onBack.mock.calls.length]).toEqual([0, 1])
        press(back, 'mousedown')
        act(() => void vi.advanceTimersByTime(NAV_HOLD_MS))
        expect(rows()).toHaveLength(3)
        press(back, 'mouseup')
        act(() => back.click())
        expect(onBack).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it('› lists the steps ahead; with no steps that way, a right-click opens nothing', () => {
      const el = mount({ ...tabs, titles, canBack: true, canForward: true, onBack: vi.fn(), onForward: vi.fn(), backSteps: [], forwardSteps: [{ id: 4, path: '/v/groceries.md', zoom: null }], onGoToStep: vi.fn(), zoomLabels })
      press(btn(el, 'Back')!, 'contextmenu')
      expect(rows()).toHaveLength(0)
      press(btn(el, 'Forward')!, 'contextmenu')
      expect(rows().map((r) => r.textContent)).toEqual(['Groceries'])
    })

    it('⌘- or middle click on ‹ › opens its nearest step in a new tab behind; ⇧- and ⌘⇧-click open it in front; none of them steps (YAZ-4156 D2)', () => {
      const onBack = vi.fn()
      const onForward = vi.fn()
      const onOpenStep = vi.fn()
      const forwardSteps = [{ id: 4, path: '/v/groceries.md', zoom: null }]
      const el = mount({ ...tabs, titles, canBack: true, canForward: true, onBack, onForward, backSteps, forwardSteps, onGoToStep: vi.fn(), onOpenStep, zoomLabels })
      const back = btn(el, 'Back')!
      press(back, 'click', { metaKey: true })
      press(back, 'auxclick', { button: 1 })
      press(back, 'click', { shiftKey: true })
      press(back, 'click', { metaKey: true, shiftKey: true })
      const forward = btn(el, 'Forward')!
      press(forward, 'click', { metaKey: true })
      press(forward, 'auxclick', { button: 1 })
      press(forward, 'click', { shiftKey: true })
      expect(onOpenStep.mock.calls).toEqual([[41, false], [41, false], [41, true], [41, true], [4, false], [4, false], [4, true]])
      expect([onBack.mock.calls.length, onForward.mock.calls.length, rows().length]).toEqual([0, 0, 0])
      // A plain click is a plain Back, and a ⌘ right press (an `auxclick` of button 2) opens no tab.
      act(() => back.click())
      press(back, 'auxclick', { button: 2, metaKey: true })
      expect([onBack.mock.calls.length, onOpenStep.mock.calls.length]).toEqual([1, 7])
    })

    it('a row of the menu takes the same clicks: ⌘ or middle behind, ⇧ in front; the row does not go there (YAZ-4156 D3); a tab behind keeps the menu open, one in front closes it (YAZ-4156 3)', () => {
      const onGoToStep = vi.fn()
      const onOpenStep = vi.fn()
      const el = mount({ ...tabs, titles, canBack: true, canForward: false, onBack: vi.fn(), onForward: vi.fn(), backSteps, onGoToStep, onOpenStep, zoomLabels })
      press(btn(el, 'Back')!, 'contextmenu')
      press(rows()[1], 'click', { metaKey: true })
      press(rows()[2], 'auxclick', { button: 1 })
      press(rows()[2], 'auxclick', { button: 2, metaKey: true })
      expect(rows()).toHaveLength(3)
      press(rows()[0], 'click', { shiftKey: true })
      expect([onOpenStep.mock.calls, rows().length, onGoToStep.mock.calls.length]).toEqual([[[17, false], [9, false], [41, true]], 0, 0])
    })

    it('each row has its page\'s icon (YAZ-4156 2); a row whose step left the list while the menu was open is grey and does nothing (YAZ-4156 4, 14)', () => {
      const onGoToStep = vi.fn()
      const onOpenStep = vi.fn()
      const props = { ...tabs, titles, canBack: true, canForward: false, onBack: vi.fn(), onForward: vi.fn(), backSteps, onGoToStep, onOpenStep, zoomLabels }
      const el = mount(props)
      press(btn(el, 'Back')!, 'contextmenu')
      expect(rows().map((r) => r.querySelector('.ctx-menu__label > .file-icon') !== null)).toEqual([true, true, true])
      // A tab closes (or its page is deleted) and its step leaves the list: the open menu keeps the row, grey.
      act(() => root?.render(<TabBar roots={['/v']} {...props} backSteps={backSteps.filter((s) => s.id !== 17)} />))
      expect(rows().map((r) => r.disabled)).toEqual([false, true, false])
      press(rows()[1], 'click', { metaKey: true })
      press(rows()[1], 'click')
      expect([onOpenStep.mock.calls.length, onGoToStep.mock.calls.length, rows().length]).toEqual([0, 0, 3])
    })
  })
})

describe('a zoomed tab\'s tooltip (YAZ-3647 E4)', () => {
  it('names the bullet after the page; the label stays the page name (YAZ-3646 D12); a bullet whose text is not known shows the path alone', () => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    const tabs = [{ id: 'z', path: '/v/trip.md', zoom: 'k1:0' }, { id: 'u', path: '/v/trip.md', zoom: 'k2:0' }, { id: 'p', path: '/v/trip.md' }, { id: 'n', path: '/v/trip.md', name: 'Lisbon', zoom: 'k1:0' }]
    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map([['/v/trip.md', 'Trip plan']])} windowId="w1" tabs={tabs} active="z" zoomLabels={new Map([['k1:0', 'Day 1: Lisbon']])} onActivate={vi.fn()} onClose={vi.fn()} onMove={vi.fn()} {...noNav} />))
    const tab = (id: string) => container!.querySelector<HTMLButtonElement>(`[data-tab="${id}"] [role="tab"]`)!
    expect(['z', 'u', 'p', 'n'].map((id) => tab(id).title)).toEqual(['Trip plan › Day 1: Lisbon\n/v/trip.md\n1 of 4', 'Trip plan\n/v/trip.md\n2 of 4', 'Trip plan\n/v/trip.md\n3 of 4', 'Trip plan › Day 1: Lisbon\n/v/trip.md\n4 of 4'])
    expect(['z', 'n'].map((id) => tab(id).textContent)).toEqual(['Trip plan', 'Lisbon'])
  })
})

/**
 * The OS actions on the tab (YAZ-963): the tab IS the file, so it offers Reveal in Finder and
 * Open in VS Code beside Copy path — same absolute-path target, same close-on-click, and a
 * NOT_FOUND surfacing through `onNotice` exactly as the sidebar's reveal does.
 */
describe('tab menu OS actions (YAZ-963)', () => {
  let root2: Root | null = null
  let host: HTMLElement | null = null
  afterEach(() => {
    act(() => root2?.unmount())
    host?.remove()
    root2 = null
    host = null
    reveal.mockClear()
    openVsCode.mockClear()
  })
  const mountWith = (extra: Partial<TabBarProps> = {}): HTMLElement => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root2 = createRoot(host)
    const base: TabBarProps = {
      roots: ['/vault'],
      titles: new Map(),
      tabs: ['/vault/A.md', '/vault/sub/Deep Page.md'],
      active: '/vault/A.md',
      onActivate: vi.fn(),
      onClose: vi.fn(),
      onMove: vi.fn(),
      canBack: false,
      canForward: false,
      onBack: vi.fn(),
      onForward: vi.fn(),
      ...extra,
    }
    act(() => root2?.render(<TabBar {...base} />))
    return host
  }
  const tabAt = (el: HTMLElement, i: number) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')][i]
  const rightClick = (target: Element): void => {
    act(() => void target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
  }
  const itemNamed = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((b) => b.textContent === label)
  const menuOf = (el: HTMLElement) => el.querySelector<HTMLElement>('.ctx-menu')

  it('Reveal in Finder calls the bridge with the tab\'s absolute path and closes the menu', () => {
    const el = mountWith()
    rightClick(tabAt(el, 1))
    act(() => itemNamed(el, 'Reveal in Finder')?.click())
    expect(reveal).toHaveBeenCalledExactlyOnceWith({ path: '/vault/sub/Deep Page.md' })
    expect(menuOf(el)).toBeNull()
  })

  it('Open in VS Code calls the bridge with the tab\'s absolute path and closes the menu', () => {
    const el = mountWith()
    rightClick(tabAt(el, 0))
    act(() => itemNamed(el, 'Open in VS Code')?.click())
    expect(openVsCode).toHaveBeenCalledExactlyOnceWith({ path: '/vault/A.md' })
    expect(menuOf(el)).toBeNull()
  })

  it('a stale tab surfaces through onNotice instead of a silently dead item', async () => {
    reveal.mockRejectedValueOnce(new BridgeRequestError('NOT_FOUND', 'gone'))
    const onNotice = vi.fn()
    const el = mountWith({ onNotice })
    rightClick(tabAt(el, 0))
    act(() => itemNamed(el, 'Reveal in Finder')?.click())
    await act(async () => {
      await Promise.resolve()
    })
    expect(onNotice).toHaveBeenCalledTimes(1)
    expect(String(onNotice.mock.calls[0][0])).toMatch(/no longer there|Can't reveal/i)
  })

  it('E: the stale-tab notice names the page by its title (YAZ-2420 D14)', async () => {
    reveal.mockRejectedValueOnce(new BridgeRequestError('NOT_FOUND', 'gone'))
    const onNotice = vi.fn()
    const el = mountWith({ onNotice, titles: new Map([['/vault/A.md', 'UP-001 - Abdul']]) })
    rightClick(tabAt(el, 0))
    act(() => itemNamed(el, 'Reveal in Finder')?.click())
    await act(async () => {
      await Promise.resolve()
    })
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('Can\'t reveal "UP-001 - Abdul" — it is no longer there')
  })
})

describe('the tab of the page the board highlights (YAZ-2648)', () => {
  afterEach(() => setBoardHighlight(null))

  it('wears the lit look while the board points at its page, the active tab too, and loses it when the board lets go', () => {
    const el = mount({ tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], active: '/v/a.md', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), canBack: false, canForward: false, onBack: vi.fn(), onForward: vi.fn() })
    const lit = () => [...el.querySelectorAll('.tabbar__tab--lit [role="tab"]')].map((tab) => tab.getAttribute('title'))
    expect(lit()).toEqual([])
    act(() => setBoardHighlight('/v/b.md'))
    expect(lit()).toEqual(['/v/b.md'])
    act(() => setBoardHighlight('/v/a.md'))
    expect(lit()).toEqual(['/v/a.md'])
    act(() => setBoardHighlight(null))
    expect(lit()).toEqual([])
  })
})

/**
 * The widths of the tabs (YAZ-2689) are CSS alone, and jsdom lays nothing out: the rules are read
 * as written. What they do on a screen — S1 to S9 of the issue — is the hand scenario W14.
 */
describe('the widths of the tabs (YAZ-2689)', () => {
  /** The declarations of the ONE rule whose selector is exactly `selector`. */
  const rule = (selector: string) => new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(tabsCss.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1] ?? ''

  it('YAZ-5375: focus mode — the workspace marked `data-inbox-focus` (App: the Inbox tab on show, focus mode on) hides the tab row', () => {
    expect(rule('.workspace[data-inbox-focus] > .tabbar-row')).toMatch(/display:\s*none;/)
  })

  it('YAZ-6591: focus mode hides sidebar — `.app[data-inbox-focus-sidebar]` hides `.sidebar-shell` and `.sidebar-resize`', () => {
    expect(rule('.app[data-inbox-focus-sidebar] > .sidebar-shell,\n.app[data-inbox-focus-sidebar] > .sidebar-resize')).toMatch(/display:\s*none;/)
  })

  it('YAZ-3808 6F: with no hover to trust (a drag, and after it until the mouse moves), a tab under the pointer does not light up', () => {
    expect(rule('.tabbar--hoverless .tabbar__tab:not(.tabbar__tab--active):not(.tabbar__tab--lit):hover::before')).toMatch(/background:\s*var\(--tab-fill\);/)
    expect(rule('.tabbar--hoverless .tabbar__tab:not(.tabbar__tab--active):hover .tabbar__close,\n.tabbar--hoverless .tabbar__close:hover')).toMatch(/visibility:\s*hidden;/)
  })

  it('D1, D2: a tab is as wide as its name, defaulting to 72px–200px via CSS custom properties, and it can shrink — with no flex basis and no container query, which make the strip cut a tab while the row has room', () => {
    const tab = rule('.tabbar__tab')
    expect(tab).toMatch(/flex:\s*0 1 auto;/)
    expect(tab).toMatch(/min-width:\s*var\(--tab-min-w,\s*72px\);/)
    expect(tab).toMatch(/max-width:\s*var\(--tab-max-w,\s*200px\);/)
    expect(tab).not.toMatch(/(?:^|[;\s])width:|container-type/)
  })

  it('D3: the active tab never shrinks', () => {
    expect(rule('.tabbar__tab--active')).toMatch(/flex-shrink:\s*0;/)
  })

  it('D4: the ✕ stands over the end of the tab and takes no width; the name keeps room for it and for its fade', () => {
    expect(rule('.tabbar__close')).toMatch(/position:\s*absolute;/)
    expect(rule('.tabbar__close')).not.toMatch(/margin-right|flex:/)
    expect(rule('.tabbar__label')).toMatch(/padding-right:\s*18px;/)
  })

  it('S9: a tab slides open and shut on the most that it can be wide, since its width is its name\'s', () => {
    expect(tabsCss).toMatch(/@keyframes tab-in\s*\{\s*from\s*\{[^}]*max-width:\s*0;/)
    expect(tabsCss.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/flex-basis/)
  })
})

describe('TabBar copies (YAZ-2940 D1): two tabs of one file', () => {
  it('shows each copy as its own tab, marks only the active copy, and names the tab by id for ✕, a click and the menu — the file by path', () => {
    const onActivate = vi.fn()
    const onClose = vi.fn()
    const onMoveToNewWindow = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const tabs = [{ id: 't1', path: '/v/a.md' }, { id: 't2', path: '/v/b.md' }, { id: 't3', path: '/v/a.md' }]
    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={tabs} active="t3" onActivate={onActivate} onClose={onClose} onMove={vi.fn()} onMoveToNewWindow={onMoveToNewWindow} {...noNav} />))
    const el = container
    expect([...el.querySelectorAll<HTMLElement>('.tabbar__tab')].map((tab) => tab.dataset.tab)).toEqual(['t1', 't2', 't3'])
    expect([...el.querySelectorAll('[role="tab"]')].map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([['a', 'false'], ['b', 'false'], ['a', 'true']])
    // Each copy wears its number at the end of its name, and its tooltip says "1 of 2", as the tab board's card (YAZ-4156 10); a page with one tab has none.
    // The number is drawn from `data-copy` (YAZ-4156 3F1): it is no text of the tab, so the tab's name stays the page's.
    expect([...el.querySelectorAll('[role="tab"]')].map((tab) => [tab.querySelector('.tabbar__label')?.getAttribute('data-copy') ?? null, (tab as HTMLElement).title])).toEqual([['1', '/v/a.md\n1 of 2'], [null, '/v/b.md'], ['2', '/v/a.md\n2 of 2']])
    act(() => el.querySelector<HTMLButtonElement>('[data-tab="t1"] [role="tab"]')?.click())
    expect(onActivate).toHaveBeenCalledWith('t1')
    act(() => el.querySelector<HTMLButtonElement>('[data-tab="t3"] .tabbar__close')?.click())
    expect(onClose).toHaveBeenCalledWith('t3')
    act(() => void el.querySelector('[data-tab="t3"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((item) => item.textContent === 'Move to new window')?.click())
    expect(onMoveToNewWindow).toHaveBeenCalledWith('/v/a.md', 't3')
  })

  it('D5: the menu has "Duplicate tab" right after "Move to new window"; a click copies THAT tab, by id, and closes the menu', () => {
    const onDuplicate = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const tabs = [{ id: 't1', path: '/v/a.md' }, { id: 't2', path: '/v/a.md' }]
    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={tabs} active="t1" onActivate={vi.fn()} onClose={vi.fn()} onMove={vi.fn()} onMoveToNewWindow={vi.fn()} onMoveToRight={vi.fn()} onDuplicate={onDuplicate} {...noNav} />))
    const el = container
    act(() => void el.querySelector('[data-tab="t2"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    expect(items().map((item) => item.textContent).slice(0, 3)).toEqual(['Move to new window', 'Duplicate tab', 'Move to'])
    act(() => items()[1].click())
    expect(onDuplicate).toHaveBeenCalledExactlyOnceWith('t2')
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })

  it('YAZ-3091 D2, D3, S7: the menu asks for the windows of the right-clicked tab\'s page when it opens; a window row moves THAT tab, by id', () => {
    const onMoveTargets = vi.fn((path: string) => [{ id: 'w2', label: `Work — ${path} · 1 tab` }])
    const onMoveToWindow = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const tabs = [{ id: 't1', path: '/v/a.md' }, { id: 't2', path: '/v/b.md' }]
    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={tabs} active="t1" onActivate={vi.fn()} onClose={vi.fn()} onMove={vi.fn()} onMoveToRight={vi.fn()} onMoveTargets={onMoveTargets} onMoveToWindow={onMoveToWindow} {...noNav} />))
    const el = container
    expect(onMoveTargets).not.toHaveBeenCalled() // read when a menu opens, never before
    act(() => void el.querySelector('[data-tab="t2"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    expect(onMoveTargets).toHaveBeenLastCalledWith('/v/b.md')
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    act(() => items().find((item) => item.textContent === 'Move to')?.click())
    expect([...el.querySelectorAll('.ctx-menu__sub [role="group"]')].map((g) => g.textContent)).toEqual(['Work — /v/b.md · 1 tab', 'Right panel'])
    act(() => items().find((item) => item.textContent === 'Work — /v/b.md · 1 tab')?.click())
    expect(onMoveToWindow).toHaveBeenCalledExactlyOnceWith('w2', '/v/b.md', 't2')
    expect(el.querySelector('.ctx-menu')).toBeNull()
  })
})

describe('TabBar display name (YAZ-2949 D4, D5)', () => {
  const A = '/v/a.md'
  const base: IdTabBarProps = { roots: ['/v'], titles: new Map([[A, 'Plan']]), windowId: 'w1', tabs: [{ id: 't1', path: A }, { id: 't2', path: A, name: 'Outline' }], active: 't1', onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav }
  function mountIds(props: Partial<IdTabBarProps> = {}) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<IdTabBar {...base} {...props} />))
    return container
  }
  const tabs = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')]
  const field = (el: HTMLElement) => el.querySelector<HTMLInputElement>('.tabbar__rename')
  const openField = (el: HTMLElement, i: number) => {
    act(() => void tabs(el)[i].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((b) => b.textContent === 'Set display name')?.click())
  }
  const type = (input: HTMLInputElement, text: string) => {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const key = (input: HTMLInputElement, k: string) => act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))

  it('S11, S14: a named tab shows its name; the tooltip gives the page name, then the path; the ✕ names the tab by its display name', () => {
    const el = mountIds()
    expect(tabs(el).map((t) => t.querySelector('.tabbar__label')?.textContent)).toEqual(['Plan', 'Outline'])
    expect(tabs(el).map((t) => t.querySelector<HTMLElement>('.tabbar__btn')?.title)).toEqual([`Plan\n${A}\n1 of 2`, `Plan\n${A}\n2 of 2`])
    expect(tabs(el)[1].querySelector('.tabbar__close')?.getAttribute('aria-label')).toBe('Close Outline')
  })

  it('S1, S3, S9: "Set display name" turns the name into a field there, selected, the page name as placeholder; the tab does not drag; ⏎ saves', () => {
    const onSetName = vi.fn()
    const el = mountIds({ onSetName })
    openField(el, 0)
    const input = field(el)!
    expect(document.activeElement).toBe(input)
    expect([input.value, input.placeholder, input.selectionStart, input.selectionEnd]).toEqual(['Plan', 'Plan', 0, 4])
    expect(tabs(el)[0].classList.contains('tabbar__tab--renaming')).toBe(true)
    expect(tabs(el)[0].getAttribute('draggable')).toBe('false')
    type(input, '  Plan · outline ')
    key(input, 'Enter')
    expect(onSetName).toHaveBeenCalledExactlyOnceWith('t1', 'Plan · outline')
    expect(field(el)).toBeNull()
  })

  const dblclick = (el: HTMLElement, i: number) => act(() => void el.querySelectorAll('[role="tab"]')[i].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))

  it('YAZ-3059 S6, S8: a double click keeps the preview tab and opens its name field, the display name selected', () => {
    const onKeep = vi.fn()
    const onSetName = vi.fn()
    const el = mountIds({ onKeep, onSetName, preview: 't2' })
    dblclick(el, 1)
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('t2')
    const input = field(el)!
    expect(document.activeElement).toBe(input)
    expect([input.value, input.placeholder, input.selectionStart, input.selectionEnd]).toEqual(['Outline', 'Plan', 0, 7])
    key(input, 'Enter')
    expect(onSetName).not.toHaveBeenCalled()
  })

  it('YAZ-3059 S15: with no onSetName, a double click only keeps the tab', () => {
    const onKeep = vi.fn()
    const el = mountIds({ onKeep })
    dblclick(el, 0)
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('t1')
    expect(field(el)).toBeNull()
  })

  it('S3, S4, S10: Esc changes nothing; an empty field or the page name is no display name; a click away saves; "Reset to page name" clears it', () => {
    const onSetName = vi.fn()
    const el = mountIds({ onSetName })
    openField(el, 1)
    type(field(el)!, 'Other')
    key(field(el)!, 'Escape')
    expect(onSetName).not.toHaveBeenCalled()
    openField(el, 1)
    type(field(el)!, '   ')
    key(field(el)!, 'Enter')
    expect(onSetName).toHaveBeenLastCalledWith('t2', null)
    openField(el, 1)
    type(field(el)!, 'Plan')
    key(field(el)!, 'Enter')
    expect(onSetName).toHaveBeenLastCalledWith('t2', null)
    openField(el, 1)
    type(field(el)!, 'Draft')
    act(() => field(el)!.blur())
    expect(onSetName).toHaveBeenLastCalledWith('t2', 'Draft')
    act(() => void tabs(el)[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')].find((b) => b.textContent === 'Reset to page name')?.click())
    expect(onSetName).toHaveBeenLastCalledWith('t2', null)
  })
})

describe('TabBar: the four tab changes (YAZ-3808)', () => {
  const TABS = ['/v/a.md', '/v/b.md', '/v/c.md']
  const props = { onActivate: vi.fn(), onClose: vi.fn(), ...noNav }
  const tabAt = (el: HTMLElement, i: number) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab')][i]
  const gaps = (el: HTMLElement) => [...el.querySelectorAll('.tabbar__tab--gap-before, .tabbar__tab--gap-after')].map((tab) => `${tab.textContent?.replace('✕', '')}:${tab.classList.contains('tabbar__tab--gap-before') ? 'before' : 'after'}`)
  const fire = (target: Element, type: string, clientX = 0, clientY = 0) =>
    act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })))
  /** A strip from x 100 to 400, scrolled so the first tab is half hidden: tab i stands at 50 + 100·i, 100 px wide. */
  const layOut = (el: HTMLElement) => {
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    strip.getBoundingClientRect = () => ({ left: 100, right: 400, top: 0, bottom: 40, width: 300, height: 40 }) as DOMRect
    Object.defineProperties(strip, { scrollWidth: { configurable: true, value: 1000 }, clientWidth: { configurable: true, value: 300 } })
    // The row ends at x 600, where the right panel would start.
    strip.parentElement!.getBoundingClientRect = () => ({ left: 0, right: 600, top: 0, bottom: 40, width: 600, height: 40 }) as DOMRect
    el.querySelectorAll<HTMLElement>('[data-tab]').forEach((tab, i) => {
      Object.defineProperties(tab, { offsetLeft: { configurable: true, value: i * 100 - 50 }, offsetWidth: { configurable: true, value: 100 } })
      tab.getBoundingClientRect = () => ({ left: 50 + i * 100, width: 100, top: 0, bottom: 40 }) as DOMRect
    })
  }
  afterEach(() => {
    act(() => void releaseOverStrip())
    vi.unstubAllGlobals()
    delete (window as unknown as Record<string, unknown>).matchMedia
    putLayoutBack()
    vi.restoreAllMocks()
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).animate
  })

  it('D1: a tab board card held over the strip draws the same line as a drag; the release answers its slot and puts the line out; unmounted, the strip takes no card', () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    layOut(el)
    act(() => holdOverStrip(140, 20)) // right half of b (b stands at 150 to 250; the strip starts at 100)
    expect(gaps(el)).toEqual(['b:before'])
    act(() => holdOverStrip(420, 20)) // past the strip's end, over the "+"
    expect(gaps(el)).toEqual(['c:after'])
    act(() => holdOverStrip(250, 99)) // below the strip
    expect(gaps(el)).toEqual([])
    // This window's own card: either side of its own tab moves nothing, so no line shows there (as for a tab drag).
    act(() => holdOverStrip(140, 20, '/v/b.md'))
    expect(gaps(el)).toEqual([])
    act(() => holdOverStrip(210, 20, '/v/b.md'))
    expect(gaps(el)).toEqual([])
    act(() => holdOverStrip(210, 20, '/v/a.md'))
    expect(gaps(el)).toEqual(['c:before'])
    act(() => holdOverStrip(210, 20))
    let slot: number | null = null
    act(() => void (slot = releaseOverStrip(210, 20)))
    expect(slot).toBe(2)
    // Another window's card: its tab comes through main, and its gap waits for it (6A1).
    expect(gaps(el)).toEqual(['c:before'])
    act(() => root?.unmount())
    root = null
    expect(releaseOverStrip(210, 20)).toBeNull()
  })

  it('D5: a drag held at the strip\'s right end scrolls it frame by frame; the drop stops it', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0))
    const onMove = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove, ...props })
    layOut(el)
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    fire(tabAt(el, 0), 'dragstart')
    act(() => frames.splice(0).forEach((f) => f(0))) // the tab leaves the strip (6A)
    fire(tabAt(el, 2), 'dragover', 395)
    expect(frames).toHaveLength(1)
    act(() => frames.splice(0).forEach((f) => f(0)))
    expect(strip.scrollLeft).toBeGreaterThan(0)
    fire(tabAt(el, 2), 'drop', 395)
    expect(frames).toHaveLength(0)
    expect(onMove).toHaveBeenCalledWith(0, 2)
  })

  it('D5: a drag held over the "+" scrolls the strip, and a drop there lands at the end, never a tear-off (YAZ-3984)', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0))
    const onMove = vi.fn()
    const onTearOff = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove, onTearOff, onNewTab: vi.fn(), ...props })
    layOut(el)
    const plus = el.querySelector<HTMLElement>('.tabbar__new')!
    fire(tabAt(el, 0), 'dragstart')
    act(() => frames.splice(0).forEach((f) => f(0))) // the tab leaves the strip (6A)
    const over = new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX: 415, clientY: 20 })
    act(() => void plus.dispatchEvent(over))
    expect(over.defaultPrevented).toBe(true) // the "+" takes the drop
    expect(frames).toHaveLength(1) // and the strip scrolls
    expect(gaps(el)).toEqual(['c:after'])
    // On its icon too: the drag's target is the svg inside the button.
    act(() => void plus.querySelector('svg')?.dispatchEvent(new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX: 415, clientY: 20 })))
    fire(plus, 'drop', 415, 20)
    expect(onMove).toHaveBeenCalledExactlyOnceWith(0, 2)
    expect(frames).toHaveLength(0)
    vi.unstubAllGlobals()
  })

  it('D5: a drop on ‹ › lands at the first tab on show — never off every surface (a tear-off)', () => {
    const onMove = vi.fn()
    const onTearOff = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove, onTearOff, ...props })
    layOut(el)
    const nav = el.querySelector<HTMLElement>('.tabbar-nav')!
    fire(tabAt(el, 2), 'dragstart')
    fire(nav, 'dragover', 60, 20)
    expect(gaps(el)).toEqual(['b:before']) // a is half hidden: b is the first tab on show
    fire(nav, 'drop', 60, 20)
    expect(onMove).toHaveBeenCalledExactlyOnceWith(2, 1)
    expect(onTearOff).not.toHaveBeenCalled()
  })

  it('D6: a reorder glides each tab that changed place from where it stood; a tab that opens, and "Reduce motion", glide nothing', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) })
    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
      configurable: true,
      get(this: HTMLElement) {
        return this.dataset.tab === undefined ? 0 : [...this.parentElement!.querySelectorAll('[data-tab]')].indexOf(this) * 100
      },
    })
    // Where each tab is drawn: where the layout puts it, with no gap open.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { left: this instanceof HTMLElement && this.dataset.tab !== undefined ? this.offsetLeft : 0 } as DOMRect
    })
    const glides: Array<[string, string]> = []
    // jsdom has no Web Animations API.
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value(this: HTMLElement, keyframes: Keyframe[]) {
        glides.push([this.dataset.tab ?? '', String(keyframes[0].transform)])
        return {} as Animation
      },
    })
    const render = (tabs: string[]) => act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={tabs} active="/v/a.md" onMove={vi.fn()} {...props} />))
    mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    render(['/v/c.md', '/v/a.md', '/v/b.md'])
    expect(glides).toEqual([
      ['/v/c.md', 'translateX(200px)'],
      ['/v/a.md', 'translateX(-100px)'],
      ['/v/b.md', 'translateX(-100px)'],
    ])
    // A new name moves tabs, but the order is the same: no glide.
    glides.length = 0
    act(() => root?.render(<IdTabBar roots={['/v']} titles={new Map()} windowId="w1" tabs={[{ id: '/v/c.md', path: '/v/c.md', name: 'A much longer name' }, { id: '/v/a.md', path: '/v/a.md' }, { id: '/v/b.md', path: '/v/b.md' }]} active="/v/a.md" onMove={vi.fn()} {...props} />))
    expect(glides).toEqual([])
    render(['/v/c.md', '/v/a.md', '/v/d.md', '/v/b.md'])
    expect(glides).toEqual([])
    render(['/v/c.md', '/v/d.md', '/v/b.md']) // a close slides the ghost shut; nothing glides
    expect(glides).toEqual([])
    render(['/v/c.md', '/v/a.md', '/v/d.md', '/v/b.md'])
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: true }) })
    render(['/v/a.md', '/v/c.md', '/v/d.md', '/v/b.md'])
    expect(glides).toEqual([])
  })
})

describe('TabBar: the live gap (YAZ-3808 6A)', () => {
  const TABS = ['/v/a.md', '/v/b.md', '/v/c.md', '/v/d.md']
  const props = { onActivate: vi.fn(), onClose: vi.fn(), ...noNav }
  const tabAt = (el: HTMLElement, i: number) => [...el.querySelectorAll<HTMLElement>('[data-tab]')][i]
  /** Each tab's `transform`, by name: where the gap draws it, in px off its place. */
  const shifts = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-tab]')].map((tab) => `${tab.textContent?.replace('✕', '').replace('.md', '')}${tab.style.transform === '' ? '' : ` ${tab.style.transform}`}`)
  const fire = (target: Element, type: string, dx = 0, data?: unknown) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: xOn(target, dx), clientY: 20 })
    if (data !== undefined) Object.defineProperty(event, 'dataTransfer', { value: data })
    act(() => void target.dispatchEvent(event))
  }
  const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
  beforeEach(layTabsOut)
  afterEach(() => {
    act(() => void releaseOverStrip())
    putLayoutBack()
    vi.restoreAllMocks()
    delete (window as unknown as Record<string, unknown>).matchMedia
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).animate
  })

  it('a tab dragged right leaves its place, and only the tabs it passes slide back one room; the drop clears every shift', async () => {
    const onMove = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove, ...props })
    fire(tabAt(el, 0), 'dragstart')
    await nextFrame()
    expect(tabAt(el, 0).classList.contains('tabbar__tab--dragging')).toBe(true)
    expect(el.querySelector('.tabbar')!.classList.contains('tabbar--parting')).toBe(true)
    fire(tabAt(el, 1), 'dragover', 5) // right half of b: the gap is after b
    expect(shifts(el)).toEqual(['a', 'b translateX(-100px)', 'c', 'd'])
    fire(tabAt(el, 2), 'dragover', 5) // one tab on: one more tab slides
    expect(shifts(el)).toEqual(['a', 'b translateX(-100px)', 'c translateX(-100px)', 'd'])
    // Off the row the gap goes back to the tab's own place: a drop there lands in no slot. Back on, it follows again.
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    expect(shifts(el)).toEqual(['a', 'b', 'c', 'd'])
    expect(tabAt(el, 0).classList.contains('tabbar__tab--dragging')).toBe(true)
    fire(tabAt(el, 2), 'dragover', 5)
    expect(shifts(el)).toEqual(['a', 'b translateX(-100px)', 'c translateX(-100px)', 'd'])
    fire(tabAt(el, 2), 'drop', 5)
    expect(onMove).toHaveBeenCalledExactlyOnceWith(0, 2)
    expect(shifts(el)).toEqual(['a', 'b', 'c', 'd'])
    expect(el.querySelector('.tabbar--parting, .tabbar__tab--dragging')).toBeNull()
  })

  it('a tab dragged left: the tabs it passes slide right; on either side of its own place the gap stays where it was', async () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    fire(tabAt(el, 3), 'dragstart')
    await nextFrame()
    fire(tabAt(el, 1), 'dragover', -5)
    expect(shifts(el)).toEqual(['a', 'b translateX(100px)', 'c translateX(100px)', 'd'])
    fire(tabAt(el, 3), 'dragover', -5) // its own place: nothing moves
    expect(shifts(el)).toEqual(['a', 'b', 'c', 'd'])
    fire(tabAt(el, 3), 'dragend')
    expect(el.querySelector('.tabbar--parting, .tabbar__tab--dragging')).toBeNull()
  })

  it('6G: when the drag ends, a slide still running on a tab is cancelled — it would draw the tab one room off its new place', async () => {
    const cancel = vi.fn()
    const glide = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'getAnimations', { configurable: true, value: () => [{ transitionProperty: 'transform', cancel }, { cancel: glide }] })
    try {
      const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
      fire(tabAt(el, 0), 'dragstart')
      fire(tabAt(el, 2), 'dragover', 5)
      expect(cancel).not.toHaveBeenCalled() // mid-drag the slides run
      fire(tabAt(el, 2), 'drop', 5)
      expect(cancel).toHaveBeenCalledTimes(TABS.length)
      expect(glide).not.toHaveBeenCalled() // only a slide: the glide is an animation of its own
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).getAnimations
    }
  })

  it('6F: from the drag\'s start the strip shows no hover look, and after the drop not until the mouse moves', async () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    expect(strip.classList.contains('tabbar--hoverless')).toBe(false)
    fire(tabAt(el, 0), 'dragstart')
    expect(strip.classList.contains('tabbar--hoverless')).toBe(true)
    fire(tabAt(el, 2), 'dragover', 5)
    fire(tabAt(el, 2), 'drop', 5)
    fire(tabAt(el, 0), 'dragend')
    expect(strip.classList.contains('tabbar--hoverless')).toBe(true) // the page's hover is where the drag began
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })))
    expect(strip.classList.contains('tabbar--hoverless')).toBe(false)
  })

  it('the drop place is read from the layout, not from where the gap draws a tab: the gap does not flicker under a still pointer', async () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    fire(tabAt(el, 0), 'dragstart')
    await nextFrame()
    // At x 170: b's right half in the layout (b stands at 100 to 200). b slides to 0 to 100; the pointer is over
    // the gap now, and the slot stays.
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    for (let i = 0; i < 3; i++) {
      act(() => void strip.dispatchEvent(new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX: 170 })))
      expect(shifts(el)).toEqual(['a', 'b translateX(-100px)', 'c', 'd'])
    }
  })

  it('a tab from another window: the tabs after the slot slide into room opened at the strip\'s end; leaving the row closes it', () => {
    const data = { types: [WORKSPACE_PAGE_MIME, 'application/x-yaseen-from-w2.0'], effectAllowed: 'move', dropEffect: 'none', getData: () => '', setData: vi.fn() }
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow: vi.fn(), ...props })
    fire(tabAt(el, 1), 'dragover', -5, data)
    expect(shifts(el)).toEqual(['a', 'b translateX(124px)', 'c translateX(124px)', 'd translateX(124px)'])
    expect(el.querySelector<HTMLElement>('.tabbar__room')?.style.width).toBe('124px')
    expect(el.querySelector('.tabbar__tab--dragging')).toBeNull() // no tab of this strip left it
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    expect(shifts(el)).toEqual(['a', 'b', 'c', 'd'])
    expect(el.querySelector('.tabbar__room')).toBeNull()
  })

  it('a tab board card: this window\'s own tab leaves the strip and the gap moves as for a drag; another window\'s card opens room', () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    strip.getBoundingClientRect = () => ({ left: 0, right: 400, top: 0, bottom: 40, width: 400, height: 40 }) as DOMRect
    act(() => holdOverStrip(250, 20, '/v/a.md')) // c's right half: the gap after c
    expect(tabAt(el, 0).classList.contains('tabbar__tab--dragging')).toBe(true)
    expect(shifts(el)).toEqual(['a', 'b translateX(-100px)', 'c translateX(-100px)', 'd'])
    act(() => holdOverStrip(250, 20))
    expect(tabAt(el, 0).classList.contains('tabbar__tab--dragging')).toBe(false)
    expect(shifts(el)).toEqual(['a', 'b', 'c', 'd translateX(124px)'])
    // Let go: another window's tab comes through main, and its room waits for it (6A1).
    act(() => void releaseOverStrip(250, 20))
    expect(shifts(el)).toEqual(['a', 'b', 'c', 'd translateX(124px)'])
    expect(el.querySelector('.tabbar__room')).not.toBeNull()
  })

  it('6D: a card held over the strip shows its tab, with its name, where it will land; off the strip and after the release there is none', () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    strip.getBoundingClientRect = () => ({ left: 0, right: 400, top: 0, bottom: 40, width: 400, height: 40 }) as DOMRect
    const landing = () => {
      const tab = el.querySelector<HTMLElement>('.tabbar__tab--landing')
      return tab === null ? null : `${tab.textContent} ${tab.style.left} ${tab.style.width}`
    }
    // This window's a, after c: where a stands once the drop is done.
    let on = false
    act(() => void (on = holdOverStrip(250, 20, '/v/a.md', 'Alpha')))
    expect(on).toBe(true)
    expect(landing()).toBe('Alpha 200px 100px')
    expect(el.querySelector('.tabbar__tab--landing')?.hasAttribute('data-tab')).toBe(false) // never a slot of its own
    act(() => void holdOverStrip(60, 20, '/v/a.md', 'Alpha')) // either side of its own place: it stands there
    expect(landing()).toBe('Alpha 0px 100px')
    // Another window's card, before d: the room opened for it.
    act(() => void holdOverStrip(250, 20, undefined, 'Elsewhere'))
    expect(landing()).toBe('Elsewhere 300px 124px')
    act(() => void (on = holdOverStrip(250, 99, undefined, 'Elsewhere')))
    expect(on).toBe(false)
    expect(landing()).toBeNull()
    act(() => void holdOverStrip(250, 20, undefined, 'Elsewhere'))
    act(() => void releaseOverStrip(250, 20))
    expect(landing()).toBeNull()
  })

  it('6A1 (YAZ-4026): a tab of another window keeps its gap open until it lands, and lands in it with no slide-open; one that never comes gives the gap back', () => {
    vi.useFakeTimers()
    try {
      const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
      const strip = el.querySelector<HTMLElement>('.tabbar')!
      strip.getBoundingClientRect = () => ({ left: 0, right: 400, top: 0, bottom: 40, width: 400, height: 40 }) as DOMRect
      const room = ['a', 'b', 'c translateX(124px)', 'd translateX(124px)']
      act(() => void holdOverStrip(150, 20, undefined, 'Elsewhere')) // after b
      expect(shifts(el)).toEqual(room)
      let slot: number | null = null
      act(() => void (slot = releaseOverStrip(150, 20)))
      expect(slot).toBe(2)
      // The take goes through main: the gap waits for the tab.
      expect(shifts(el)).toEqual(room)
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
      act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={['/v/a.md', '/v/b.md', '/v/e.md', '/v/c.md', '/v/d.md']} active="/v/a.md" onMove={vi.fn()} {...props} />))
      expect(shifts(el)).toEqual(['a', 'b', 'e', 'c', 'd'])
      expect(el.querySelector('.tabbar__room')).toBeNull()
      expect(tabAt(el, 2).classList.contains('tabbar__tab--in')).toBe(false) // it fills the gap; it does not slide open
      // A tab that never comes (refused, or a question asked first): the gap goes after a while.
      act(() => void holdOverStrip(150, 20, undefined, 'Elsewhere'))
      act(() => void releaseOverStrip(150, 20))
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
      act(() => void vi.advanceTimersByTime(2000))
      expect(el.querySelector('.tabbar__room')).toBeNull()
      expect(shifts(el)).toEqual(['a', 'b', 'e', 'c', 'd'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('6A3 (YAZ-4036): a strip tab of another window lands in the slot its gap showed — the window\'s own drop listener does not close the gap before the strip reads the drop', () => {
    // The layout as a full strip has it: with the room for the tab, tabs stand 100 px apart; without it they widen to
    // 120 px. A browser runs its pending work between two listeners of one event; `flushSync` does it here.
    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get: function (this: HTMLElement) { const i = tabIndex(this); return i === -1 ? 0 : i * (this.parentElement?.querySelector('.tabbar__room') ? 100 : 120) } })
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: function (this: HTMLElement) { return tabIndex(this) === -1 ? 0 : this.parentElement?.querySelector('.tabbar__room') ? 100 : 120 } })
    const data = { types: [WORKSPACE_PAGE_MIME, 'application/x-yaseen-from-w2.0'], effectAllowed: 'move', dropEffect: 'none', getData: () => JSON.stringify({ path: '/v/e.md', owner: 'main', from: 'w2', copy: 0 }), setData: vi.fn() }
    const onDropFromWindow = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow, ...props })
    const at = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 160, clientY: 20 })
      Object.defineProperty(event, 'dataTransfer', { value: data })
      return event
    }
    act(() => void tabAt(el, 1).dispatchEvent(at('dragover')))
    act(() => void tabAt(el, 1).dispatchEvent(at('dragover'))) // x 160 in the room's layout: after b
    expect(shifts(el)).toEqual(['a', 'b', 'c translateX(124px)', 'd translateX(124px)'])
    const between = () => flushSync(() => undefined)
    window.addEventListener('drop', between, true)
    try {
      act(() => void tabAt(el, 1).dispatchEvent(at('drop')))
    } finally {
      window.removeEventListener('drop', between, true)
    }
    expect(onDropFromWindow).toHaveBeenCalledExactlyOnceWith('w2', { path: '/v/e.md', copy: 0 }, 2)
  })

  it('6A1 (YAZ-4026): a strip tab of another window dropped here keeps its gap open until it lands', () => {
    const data = { types: [WORKSPACE_PAGE_MIME, 'application/x-yaseen-from-w2.0'], effectAllowed: 'move', dropEffect: 'none', getData: () => JSON.stringify({ path: '/v/e.md', owner: 'main', from: 'w2', copy: 0 }), setData: vi.fn() }
    const onDropFromWindow = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow, ...props })
    fire(tabAt(el, 1), 'dragover', 5, data)
    fire(tabAt(el, 1), 'drop', 5, data)
    expect(onDropFromWindow).toHaveBeenCalledWith('w2', { path: '/v/e.md', copy: 0 }, 2)
    expect(shifts(el)).toEqual(['a', 'b', 'c translateX(124px)', 'd translateX(124px)'])
  })

  it('a drop into the gap glides nothing: the strip already shows the new order, and the tab let go stood nowhere', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) })
    // Where each tab is drawn: its place in the layout, moved by the gap.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (!(this instanceof HTMLElement) || this.dataset.tab === undefined) return { left: 0 } as DOMRect
      return { left: this.offsetLeft + (parseFloat(/-?[\d.]+/.exec(this.style.transform)?.[0] ?? '0') || 0) } as DOMRect
    })
    const glides: string[] = []
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value(this: HTMLElement) {
        glides.push(this.dataset.tab ?? '')
        return {} as Animation
      },
    })
    let tabs = TABS
    const onMove = vi.fn((from: number, to: number) => {
      const next = [...tabs]
      next.splice(to, 0, ...next.splice(from, 1))
      tabs = next
      act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={tabs} active="/v/a.md" onMove={onMove} {...props} />))
    })
    const el = mount({ tabs, active: '/v/a.md', onMove, ...props })
    fire(tabAt(el, 0), 'dragstart')
    await nextFrame()
    fire(tabAt(el, 2), 'dragover', 5)
    fire(tabAt(el, 2), 'drop', 5)
    expect(tabs).toEqual(['/v/b.md', '/v/c.md', '/v/a.md', '/v/d.md'])
    expect(glides).toEqual([])
  })

  /** Another window's strip tab as Chromium shows it while it passes over: the type names, its width among them (6A4). */
  const stripTab = (width?: number) => ({
    types: [WORKSPACE_PAGE_MIME, 'application/x-yaseen-from-w2.0', ...(width === undefined ? [] : [`application/x-yaseen-width-${width}`])],
    effectAllowed: 'move',
    dropEffect: 'none',
    getData: () => JSON.stringify({ path: '/v/e.md', owner: 'main', from: 'w2', copy: 0 }),
    setData: vi.fn(),
  })
  const yielding = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.tabbar__tab--yield')].map((tab) => tab.dataset.tab)

  it('6A4 (YAZ-4040): a tab of another window opens a gap as wide as it comes, and the tab on show shrinks while the tabs part — until the tab lands, so the drop moves nothing', () => {
    const onDropFromWindow = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow, ...props })
    expect(yielding(el)).toEqual([])
    fire(tabAt(el, 1), 'dragover', 5, stripTab(130))
    expect(shifts(el)).toEqual(['a', 'b', 'c translateX(130px)', 'd translateX(130px)'])
    expect(el.querySelector<HTMLElement>('.tabbar__room')?.style.width).toBe('130px')
    expect(yielding(el)).toEqual(['/v/a.md'])
    // A drag that goes away: the tab on show gets its width back with the gap.
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    expect(yielding(el)).toEqual([])
    // The drop: the gap and the shrink wait for the tab, which comes through main.
    fire(tabAt(el, 1), 'dragover', 5, stripTab(130))
    fire(tabAt(el, 1), 'drop', 5, stripTab(130))
    expect(onDropFromWindow).toHaveBeenCalledWith('w2', { path: '/v/e.md', copy: 0 }, 2)
    expect(yielding(el)).toEqual(['/v/a.md'])
    expect(el.querySelector<HTMLElement>('.tabbar__room')?.style.width).toBe('130px')
    // It lands as the tab on show: no tab yields, and no room is left.
    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={['/v/a.md', '/v/b.md', '/v/e.md', '/v/c.md', '/v/d.md']} active="/v/e.md" onMove={vi.fn()} takesDrag={() => true} onDropFromWindow={onDropFromWindow} {...props} />))
    expect(yielding(el)).toEqual([])
    expect(el.querySelector('.tabbar__room')).toBeNull()
  })

  it('6A4 (YAZ-4040): a drag with no width keeps the old room; a tab board card of another window lands quietly, so the tab on show does not shrink', () => {
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow: vi.fn(), ...props })
    fire(tabAt(el, 1), 'dragover', 5, stripTab())
    expect(el.querySelector<HTMLElement>('.tabbar__room')?.style.width).toBe('124px')
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    strip.getBoundingClientRect = () => ({ left: 0, right: 400, top: 0, bottom: 40, width: 400, height: 40 }) as DOMRect
    act(() => void holdOverStrip(150, 20, undefined, 'Elsewhere'))
    expect(el.querySelector('.tabbar__room')).not.toBeNull()
    expect(yielding(el)).toEqual([])
    act(() => void releaseOverStrip(150, 20))
    expect(yielding(el)).toEqual([])
  })

  /**
   * Where jsdom has no layout: a tab is 72 px, squeezed, unless it is drawn as the tab on show — its class, which lets it
   * grow to its whole name (112 px), and its button's `aria-selected`, which sets the name heavier (+5 px). Its label's
   * `scrollWidth` is cut short, as in a full strip, where the name's own box shrinks with the label (6A12).
   */
  const layShownWidths = () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (!(this instanceof HTMLElement) || this.dataset.tab === undefined) return { left: 0, width: 50 } as DOMRect
      const shown = this.classList.contains('tabbar__tab--active')
      const heavy = this.querySelector('.tabbar__btn')?.getAttribute('aria-selected') === 'true'
      return { left: 0, width: shown ? 112 + (heavy ? 5 : 0) : 72 } as DOMRect
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 60 })
  }
  const dragTypes = (el: HTMLElement, i: number) => {
    const types: string[] = []
    fire(tabAt(el, i), 'dragstart', 0, { types, effectAllowed: 'move', setData: vi.fn((type: string) => void types.push(type)) })
    return types
  }

  it('6A4 (YAZ-4040): a strip tab\'s drag carries its width as the tab on show — its whole name, not the width a full strip squeezes it to', () => {
    layShownWidths()
    try {
      const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
      expect(dragTypes(el, 2)).toContain('application/x-yaseen-width-117')
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth
    }
  })

  it('6A5 (YAZ-4079): a close with ✕ or a middle click keeps each width, and the next tab takes the closed one\'s, so its ✕ comes under the mouse — until the mouse leaves the strip, or the strip changes', () => {
    const widths: Record<string, number> = { '/v/a.md': 100, '/v/b.md': 110, '/v/c.md': 120, '/v/d.md': 130 }
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { left: 0, width: this instanceof HTMLElement ? (widths[this.dataset.tab ?? ''] ?? 0) : 0 } as DOMRect
    })
    let tabs = TABS
    const onClose = vi.fn((id: string) => {
      tabs = tabs.filter((t) => t !== id)
      act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={tabs} active="/v/a.md" onMove={vi.fn()} {...props} onClose={onClose} />))
    })
    const el = mount({ tabs, active: '/v/a.md', onMove: vi.fn(), ...props, onClose })
    const held = () => [...el.querySelectorAll<HTMLElement>('[data-tab]')].map((tab) => `${tab.dataset.tab} ${tab.style.minWidth}/${tab.style.maxWidth}`)
    act(() => el.querySelector<HTMLButtonElement>('[data-tab="/v/b.md"] .tabbar__close')!.click())
    expect(onClose).toHaveBeenCalledWith('/v/b.md')
    expect(held()).toEqual(['/v/a.md 100px/100px', '/v/c.md 110px/110px', '/v/d.md 130px/130px'])
    // The mouse on the strip: the widths stay. Off it: they go.
    act(() => void el.querySelector('[data-tab]')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })))
    expect(held()[1]).toBe('/v/c.md 110px/110px')
    act(() => void document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })))
    expect(held()).toEqual(['/v/a.md /', '/v/c.md /', '/v/d.md /'])
    // A middle click holds the same way; a tab that opens ends it.
    act(() => void el.querySelector('[data-tab="/v/c.md"] .tabbar__btn')!.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })))
    expect(held()).toEqual(['/v/a.md 100px/100px', '/v/d.md 120px/120px'])
    act(() => root?.render(<TabBar roots={['/v']} titles={new Map()} tabs={[...tabs, '/v/e.md']} active="/v/a.md" onMove={vi.fn()} {...props} onClose={onClose} />))
    expect(held()).toEqual(['/v/a.md /', '/v/d.md /', '/v/e.md /'])
  })

  it('6A6 (YAZ-4080): a tab of another window over the strip raises this window, once for each drag; this strip\'s own drag raises nothing', async () => {
    const onRaise = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: (data: DataTransfer) => data.types.includes('application/x-yaseen-from-w2.0'), onDropFromWindow: vi.fn(), onRaise, ...props })
    fire(tabAt(el, 1), 'dragover', 5, stripTab(130))
    fire(tabAt(el, 2), 'dragover', 5, stripTab(130))
    expect(onRaise).toHaveBeenCalledTimes(1)
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    fire(tabAt(el, 1), 'dragover', 5, stripTab(130))
    expect(onRaise).toHaveBeenCalledTimes(2)
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    fire(tabAt(el, 0), 'dragstart')
    await nextFrame()
    fire(tabAt(el, 2), 'dragover', 5)
    expect(onRaise).toHaveBeenCalledTimes(2)
  })

  it('6A7 (YAZ-4083): at the end of a short strip the gap stays open while the pointer goes from the tail onto the strip that the gap widened, and the window comes to the front once', () => {
    const onRaise = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow: vi.fn(), onRaise, ...props })
    const tail = el.querySelector<HTMLElement>('.tabbar-tail')!
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    const at = (type: string, relatedTarget?: Element) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 430, clientY: 20, relatedTarget })
      Object.defineProperty(event, 'dataTransfer', { value: stripTab(130) })
      return event
    }
    act(() => void tail.dispatchEvent(at('dragover')))
    expect(el.querySelector('.tabbar__room')).not.toBeNull()
    for (let i = 0; i < 3; i++) {
      // Chromium leaves one and goes over the other in one go, with no render between the two.
      act(() => {
        tail.dispatchEvent(at('dragleave', strip))
        strip.dispatchEvent(at('dragover'))
      })
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
      act(() => {
        strip.dispatchEvent(at('dragleave', tail))
        tail.dispatchEvent(at('dragover'))
      })
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
    }
    expect(onRaise).toHaveBeenCalledTimes(1)
  })

  it('6A8 (YAZ-4084): a drag that reaches the row where no slot opens (the blank tab) raises once, and the NEXT drag raises again', () => {
    const onRaise = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', blank: true, onMove: vi.fn(), takesDrag: () => true, onDropFromWindow: vi.fn(), onRaise, ...props })
    const blankTab = el.querySelector<HTMLElement>('.tabbar__tab--in')!
    fire(blankTab, 'dragover', 5, stripTab(130))
    expect(onRaise).toHaveBeenCalledTimes(1)
    act(() => void el.querySelector('.tabbar-row')!.dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })))
    // A new drag, over a tab this time.
    fire(tabAt(el, 1), 'dragover', 5, stripTab(130))
    expect(onRaise).toHaveBeenCalledTimes(2)
  })

  it('6A9 (YAZ-4085): a tab that is not on show carries the width of its name in the look of the tab on show, which it lands as; its own look is back at once', () => {
    layShownWidths()
    try {
      const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
      expect(dragTypes(el, 2)).toContain('application/x-yaseen-width-117') // 112 + the heavier name
      expect(tabAt(el, 2).querySelector('.tabbar__btn')?.getAttribute('aria-selected')).toBe('false')
      expect(tabAt(el, 2).classList.contains('tabbar__tab--active')).toBe(false)
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth
    }
  })

  it('6A12 (YAZ-4088): a tab from a full strip carries its whole width as the tab on show, not its cut name; a width a close holds (6A5) does not count', () => {
    layShownWidths()
    try {
      const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), ...props })
      tabAt(el, 1).style.minWidth = '72px'
      tabAt(el, 1).style.maxWidth = '72px'
      expect(dragTypes(el, 1)).toContain('application/x-yaseen-width-117')
      expect([tabAt(el, 1).style.minWidth, tabAt(el, 1).style.maxWidth]).toEqual(['72px', '72px'])
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth
    }
  })

  it('6A10 (YAZ-4086): at the end of a short strip the gap holds through Chromium\'s own order — on a change of element a dragenter on the new one and a dragleave on the old one, with no dragover — and each element takes the drop', () => {
    const onRaise = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', onMove: vi.fn(), takesDrag: () => true, onDropFromWindow: vi.fn(), onRaise, ...props })
    const tail = el.querySelector<HTMLElement>('.tabbar-tail')!
    const strip = el.querySelector<HTMLElement>('.tabbar')!
    const at = (type: string, relatedTarget?: Element) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 430, clientY: 20, relatedTarget })
      Object.defineProperty(event, 'dataTransfer', { value: stripTab(130) })
      return event
    }
    act(() => void tail.dispatchEvent(at('dragover')))
    expect(el.querySelector('.tabbar__room')).not.toBeNull()
    for (let i = 0; i < 3; i++) {
      // The gap widened the strip under the pointer: the strip is entered, the tail left, in one update.
      let enter = at('dragenter', tail)
      act(() => {
        strip.dispatchEvent(enter)
        tail.dispatchEvent(at('dragleave', strip))
      })
      expect(enter.defaultPrevented).toBe(true) // the strip takes the drop
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
      act(() => void strip.dispatchEvent(at('dragover')))
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
      enter = at('dragenter', strip)
      act(() => {
        tail.dispatchEvent(enter)
        strip.dispatchEvent(at('dragleave', tail))
      })
      expect(enter.defaultPrevented).toBe(true)
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
      act(() => void tail.dispatchEvent(at('dragover')))
      expect(el.querySelector('.tabbar__room')).not.toBeNull()
    }
    expect(onRaise).toHaveBeenCalledTimes(1)
  })

  it('6A11 (YAZ-4087): at the end of a short strip with the blank tab, the blank tab that slides into the gap under the pointer keeps the gap open and takes the drop', () => {
    const onDropFromWindow = vi.fn()
    const el = mount({ tabs: TABS, active: '/v/a.md', blank: true, onMove: vi.fn(), takesDrag: () => true, onDropFromWindow, ...props })
    const tail = el.querySelector<HTMLElement>('.tabbar-tail')!
    const blankLabel = [...el.querySelectorAll<HTMLElement>('.tabbar__label')].find((l) => l.textContent === 'New tab')!
    const at = (type: string, relatedTarget?: Element) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 430, clientY: 20, relatedTarget })
      Object.defineProperty(event, 'dataTransfer', { value: stripTab(130) })
      return event
    }
    act(() => void tail.dispatchEvent(at('dragover')))
    expect(el.querySelector('.tabbar__room')).not.toBeNull()
    // The gap pushed the blank tab right, under the pointer: the blank tab is entered, the tail left, in one update.
    const enter = at('dragenter', tail)
    act(() => {
      blankLabel.dispatchEvent(enter)
      tail.dispatchEvent(at('dragleave', blankLabel))
    })
    expect(enter.defaultPrevented).toBe(true) // the blank tab takes the drop
    act(() => void blankLabel.dispatchEvent(at('dragover')))
    expect(el.querySelector('.tabbar__room')).not.toBeNull() // the gap stays open
    act(() => void blankLabel.dispatchEvent(at('drop')))
    expect(onDropFromWindow).toHaveBeenCalledWith('w2', { path: '/v/e.md', copy: 0 }, TABS.length) // it lands at the end
  })
})

describe('tab sleep on the strip (YAZ-3737 D11, S7)', () => {
  const noop = { onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn() }
  const tabOf = (el: HTMLElement, path: string) => el.querySelector<HTMLElement>(`.tabbar__tab[data-tab="${path}"]`)!
  const enter = (node: Element) => act(() => void node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
  const leave = (node: Element) => act(() => void node.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('the zzz mark stands before the name of a sleeping tab only, and says what it is on hover and to a screen reader', () => {
    const el = mount({ tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], active: '/v/a.md', asleep: new Set(['/v/b.md']), ...noop, ...noNav })
    expect([...el.querySelectorAll('.tabbar__asleep')].map((m) => m.closest<HTMLElement>('.tabbar__tab')!.dataset.tab)).toEqual(['/v/b.md'])
    const mark = tabOf(el, '/v/b.md').querySelector('.tabbar__label .tabbar__asleep')!
    expect(mark.getAttribute('role')).toBe('img')
    expect(mark.getAttribute('aria-label')).toBe('asleep')
    expect(mark.getAttribute('title')).toBe('Asleep to save memory. Click to wake it.')
    // The name reads as before.
    expect(tabOf(el, '/v/b.md').querySelector('[role="tab"]')!.textContent).toBe('b')
  })

  it('YAZ-4003, D18: no name hides the zzz: it stands after the file icon, before the name, and does not shrink; the name fades as an awake one does', () => {
    const el = mount({ tabs: ['/v/a.md', '/v/Living room moodboard.excalidraw'], active: '/v/a.md', asleep: new Set(['/v/Living room moodboard.excalidraw']), ...noop, ...noNav })
    const label = tabOf(el, '/v/Living room moodboard.excalidraw').querySelector('.tabbar__label')!
    expect([...label.children].map((c) => c.getAttribute('class'))).toEqual(['file-icon file-icon--file', 'tabbar__asleep', 'tabbar__name'])
    expect(label.textContent).toBe('Living room moodboard.excalidraw')
    // An awake tab has no mark, and the same name box.
    expect([...tabOf(el, '/v/a.md').querySelector('.tabbar__label')!.children].map((c) => c.getAttribute('class'))).toEqual(['file-icon file-icon--file', 'tabbar__name'])
    // jsdom lays nothing out: the rules are read as written.
    const rule = (selector: string) => new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(tabsCss.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1] ?? ''
    expect(rule('.tabbar__label')).toMatch(/display:\s*flex;/)
    expect(rule('.tabbar__asleep')).toMatch(/flex:\s*none;/)
    expect(rule('.tabbar__name')).toMatch(/min-width:\s*0;/)
    expect(rule('.tabbar__name')).not.toMatch(/overflow/)
  })

  it(`a hover of ${WAKE_HOVER_MS} ms on a sleeping tab wakes it, once; a hover that leaves sooner, or on an awake tab, wakes nothing`, () => {
    const onWake = vi.fn()
    const el = mount({ tabs: ['/v/a.md', '/v/b.md', '/v/c.md'], active: '/v/a.md', asleep: new Set(['/v/b.md']), onWake, ...noop, ...noNav })
    enter(tabOf(el, '/v/b.md'))
    act(() => void vi.advanceTimersByTime(WAKE_HOVER_MS - 10))
    leave(tabOf(el, '/v/b.md'))
    act(() => void vi.advanceTimersByTime(1000))
    expect(onWake).not.toHaveBeenCalled()
    enter(tabOf(el, '/v/c.md'))
    act(() => void vi.advanceTimersByTime(1000))
    expect(onWake).not.toHaveBeenCalled()
    enter(tabOf(el, '/v/b.md'))
    act(() => void vi.advanceTimersByTime(WAKE_HOVER_MS - 1))
    expect(onWake).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(1))
    expect(onWake.mock.calls).toEqual([['/v/b.md']])
    act(() => void vi.advanceTimersByTime(1000))
    expect(onWake).toHaveBeenCalledTimes(1)
  })
})

describe('Tab strip IDs, custom tab widths, and full-name tooltip (YAZ-6474)', () => {
  const noop = { onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn(), ...noNav }
  const rule = (selector: string) =>
    new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(tabsCss.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1] ?? ''

  function mountIds(props: Partial<IdTabBarProps> & Pick<IdTabBarProps, 'tabs' | 'active'>) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root?.render(<IdTabBar roots={['/v1', '/v2']} titles={new Map()} windowId="w1" {...noop} {...props} />))
    return container
  }

  it('tabWidthBounds and tabWidthStyle resolve shared presets, custom px, and clamping', () => {
    expect(tabWidthBounds(undefined)).toEqual({ min: 72, max: 200, isAuto: true })
    expect(tabWidthBounds('auto')).toEqual({ min: 72, max: 200, isAuto: true })
    expect(tabWidthBounds('compact')).toEqual({ min: 64, max: 150, isAuto: false })
    expect(tabWidthBounds('medium')).toEqual({ min: 72, max: 200, isAuto: false })
    expect(tabWidthBounds('wide')).toEqual({ min: 100, max: 270, isAuto: false })
    expect(tabWidthBounds(280)).toEqual({ min: 101, max: 280, isAuto: false })
    expect(tabWidthBounds(50)).toEqual({ min: 64, max: 80, isAuto: false })
    expect(tabWidthBounds(600)).toEqual({ min: 144, max: 400, isAuto: false })
    expect(tabWidthBounds(Number.NaN)).toEqual({ min: 72, max: 200, isAuto: true })
    expect(tabWidthStyle('compact')).toEqual({ '--tab-active-min-w': '64px', '--tab-active-max-w': '150px' })
    expect(tabWidthStyle(280, 'medium')).toEqual({ '--tab-active-min-w': '101px', '--tab-active-max-w': '280px', '--tab-inactive-max-w': '200px' })
  })

  it('renders inline IDs (#2916 and WIKI-2916) with width classes and leaves New tab, Inbox, inline drawings, and non-ID tabs untouched', () => {
    const pathIds = new Map([
      ['/v1/WIKI-2916.md', '#2916'],
      ['/v2/ENG-42.md', 'ENG-42'],
      ['/v1/draw.md', '#99'],
    ])
    const tabIdSpec = (path: string): TabIdSpec | undefined => {
      if (path.startsWith('/v1/')) return { form: 'number', layout: 'inline' }
      if (path.startsWith('/v2/')) return { form: 'full', layout: 'inline' }
      return undefined
    }
    const el = mountIds({
      tabs: [
        { id: 't1', path: '/v1/WIKI-2916.md' },
        { id: 't2', path: '/v2/ENG-42.md' },
        { id: 't3', path: '/v1/draw.md', inlineDrawing: 0 },
        { id: 't4', path: '/v3/plain.md' },
      ],
      active: 't1',
      blank: true,
      inbox: { label: 'Inbox', active: false, onActivate: vi.fn(), onClose: vi.fn() },
      titles: new Map([
        ['/v1/WIKI-2916.md', 'Electron'],
        ['/v2/ENG-42.md', 'Architecture'],
      ]),
      pathIds,
      tabIdSpec,
    })

    const row = el.querySelector<HTMLElement>('.tabbar-row')!
    expect(row.classList.contains('tabbar-row--active-auto')).toBe(true)
    expect(row.classList.contains('tabbar-row--stacked')).toBe(false)

    const t1 = el.querySelector<HTMLElement>('[data-tab="t1"]')!
    expect(t1.classList.contains('tabbar__tab--has-id')).toBe(true)
    expect(t1.classList.contains('tabbar__tab--id-number')).toBe(true)
    expect(t1.classList.contains('tabbar__tab--stacked')).toBe(false)
    expect(t1.querySelector('.tabbar__text .tabbar__id')?.textContent).toBe('#2916')
    expect(t1.querySelector('.tabbar__text .tabbar__name')?.textContent).toBe('Electron')

    const t2 = el.querySelector<HTMLElement>('[data-tab="t2"]')!
    expect(t2.classList.contains('tabbar__tab--has-id')).toBe(true)
    expect(t2.classList.contains('tabbar__tab--id-full')).toBe(true)
    expect(t2.classList.contains('tabbar__tab--stacked')).toBe(false)
    expect(t2.querySelector('.tabbar__text .tabbar__id')?.textContent).toBe('ENG-42')
    expect(t2.querySelector('.tabbar__text .tabbar__name')?.textContent).toBe('Architecture')

    // Inline drawing, non-ID vault tab, Inbox, and New tab do not get ID markup or ID classes.
    for (const selector of ['[data-tab="t3"]', '[data-tab="t4"]', '.tabbar__tab--inbox']) {
      const tab = el.querySelector<HTMLElement>(selector)!
      expect(tab.classList.contains('tabbar__tab--has-id')).toBe(false)
      expect(tab.querySelector('.tabbar__id')).toBeNull()
    }
    const newTab = [...el.querySelectorAll<HTMLElement>('.tabbar__tab')].find((t) => t.textContent?.includes('New tab'))!
    expect(newTab.classList.contains('tabbar__tab--has-id')).toBe(false)
    expect(newTab.querySelector('.tabbar__id')).toBeNull()
  })

  it('renders two-line stacked mode with tabbar-row--stacked and uniform 40px pill height across mixed vaults', () => {
    const pathIds = new Map([
      ['/v1/WIKI-2916.md', 'WIKI-2916'],
      ['/v2/ENG-42.md', '#42'],
    ])
    const tabIdSpec = (path: string): TabIdSpec | undefined => {
      if (path.startsWith('/v1/')) return { form: 'full', layout: 'stacked' }
      if (path.startsWith('/v2/')) return { form: 'number', layout: 'inline' }
      return undefined
    }
    const el = mountIds({
      tabs: [
        { id: 't1', path: '/v1/WIKI-2916.md' },
        { id: 't2', path: '/v2/ENG-42.md' },
        { id: 't3', path: '/v3/plain.md' },
      ],
      active: 't1',
      pathIds,
      tabIdSpec,
    })

    const row = el.querySelector<HTMLElement>('.tabbar-row')!
    expect(row.classList.contains('tabbar-row--stacked')).toBe(true)

    const t1 = el.querySelector<HTMLElement>('[data-tab="t1"]')!
    expect(t1.classList.contains('tabbar__tab--has-id')).toBe(true)
    expect(t1.classList.contains('tabbar__tab--id-full')).toBe(true)
    expect(t1.classList.contains('tabbar__tab--stacked')).toBe(true)

    const t2 = el.querySelector<HTMLElement>('[data-tab="t2"]')!
    expect(t2.classList.contains('tabbar__tab--has-id')).toBe(true)
    expect(t2.classList.contains('tabbar__tab--stacked')).toBe(false)

    const t3 = el.querySelector<HTMLElement>('[data-tab="t3"]')!
    expect(t3.classList.contains('tabbar__tab--has-id')).toBe(false)
    expect(t3.classList.contains('tabbar__tab--stacked')).toBe(false)

    expect(rule('.tabbar-row--stacked')).toMatch(/height:\s*52px;/)
    expect(rule('.tabbar-row--stacked .tabbar__tab')).toMatch(/height:\s*40px;/)
    expect(rule('.tabbar__tab--stacked .tabbar__text')).toMatch(/flex-direction:\s*column;/)
  })

  it('applies active tabWidth CSS custom properties and scopes ID auto-boost strictly to Auto', () => {
    const check = (tabWidth: IdTabBarProps['tabWidth'], min: string, max: string, isAuto: boolean) => {
      const el = mountIds({ tabs: [{ id: 't1', path: '/v1/a.md' }], active: 't1', tabWidth })
      const row = el.querySelector<HTMLElement>('.tabbar-row')!
      expect(row.style.getPropertyValue('--tab-active-min-w')).toBe(min)
      expect(row.style.getPropertyValue('--tab-active-max-w')).toBe(max)
      expect(row.classList.contains('tabbar-row--active-auto')).toBe(isAuto)
      act(() => root?.unmount())
      root = null
      container?.remove()
      container = null
    }

    check('auto', '72px', '200px', true)
    check('compact', '64px', '150px', false)
    check('medium', '72px', '200px', false)
    check('wide', '100px', '270px', false)
    check(280, '101px', '280px', false)
    check(50, '64px', '80px', false)
    check(999, '144px', '400px', false)

    expect(rule('.tabbar-row--active-auto .tabbar__tab--active.tabbar__tab--id-number:not(.tabbar__tab--stacked),\n.tabbar-row--inactive-auto .tabbar__tab:not(.tabbar__tab--active).tabbar__tab--id-number:not(.tabbar__tab--stacked)')).toMatch(/min-width:\s*105px;[\s\S]*max-width:\s*240px;/)
    expect(rule('.tabbar-row--active-auto .tabbar__tab--active.tabbar__tab--id-full:not(.tabbar__tab--stacked),\n.tabbar-row--inactive-auto .tabbar__tab:not(.tabbar__tab--active).tabbar__tab--id-full:not(.tabbar__tab--stacked)')).toMatch(/min-width:\s*130px;[\s\S]*max-width:\s*270px;/)
    expect(rule('.tabbar-row--active-auto .tabbar__tab--active.tabbar__tab--id-full.tabbar__tab--stacked,\n.tabbar-row--inactive-auto .tabbar__tab:not(.tabbar__tab--active).tabbar__tab--id-full.tabbar__tab--stacked')).toMatch(/min-width:\s*96px;/)
  })

  it('YAZ-6485: applies inactiveTabWidth fixed class and --tab-inactive-max-w independently of active tabWidth', () => {
    const elAuto = mountIds({ tabs: [{ id: 't1', path: '/v1/a.md' }], active: 't1', tabWidth: 'compact', inactiveTabWidth: 'auto' })
    const rowAuto = elAuto.querySelector<HTMLElement>('.tabbar-row')!
    expect(rowAuto.classList.contains('tabbar-row--inactive-fixed')).toBe(false)
    expect(rowAuto.classList.contains('tabbar-row--inactive-auto')).toBe(true)
    expect(rowAuto.classList.contains('tabbar-row--active-auto')).toBe(false)
    expect(rowAuto.style.getPropertyValue('--tab-inactive-max-w')).toBe('')
    act(() => root?.unmount())
    root = null
    container?.remove()
    container = null

    const elMed = mountIds({ tabs: [{ id: 't1', path: '/v1/a.md' }], active: 't1', tabWidth: 'auto', inactiveTabWidth: 'medium' })
    const rowMed = elMed.querySelector<HTMLElement>('.tabbar-row')!
    expect(rowMed.classList.contains('tabbar-row--inactive-fixed')).toBe(true)
    expect(rowMed.classList.contains('tabbar-row--inactive-auto')).toBe(false)
    expect(rowMed.classList.contains('tabbar-row--active-auto')).toBe(true)
    expect(rowMed.style.getPropertyValue('--tab-inactive-max-w')).toBe('200px')
    expect(rule('.tabbar-row--inactive-fixed .tabbar__tab:not(.tabbar__tab--active)')).toMatch(/flex-shrink:\s*0;[\s\S]*max-width:\s*var\(--tab-inactive-max-w/)
  })

  it('targets both .tabbar__name and .tabbar__text in the [data-copy] fade CSS rule', () => {
    const copyRule = rule('.tabbar__label[data-copy] > .tabbar__name,\n.tabbar__label[data-copy] > .tabbar__text')
    expect(copyRule).toMatch(/overflow:\s*hidden;/)
    expect(copyRule).toMatch(/padding-right:\s*6px;/)
    expect(copyRule).toMatch(/mask-image:/)
  })

  it('shows full page title above path in hover tooltip when titles has an entry, and stays plain path otherwise', () => {
    const el = mountIds({
      tabs: [
        { id: 't1', path: '/v1/WIKI-2916.md' },
        { id: 't2', path: '/v1/Page.md' },
      ],
      active: 't1',
      titles: new Map([['/v1/WIKI-2916.md', 'Electron']]),
    })
    const btn1 = el.querySelector<HTMLElement>('[data-tab="t1"] [role="tab"]')!
    const btn2 = el.querySelector<HTMLElement>('[data-tab="t2"] [role="tab"]')!
    expect(btn1.title).toBe('Electron\n/v1/WIKI-2916.md')
    expect(btn2.title).toBe('/v1/Page.md')
  })

  it('plain click on .tabbar__id activates the tab and double-click opens TabNameField to rename the name only', () => {
    const onActivate = vi.fn()
    const onKeep = vi.fn()
    const onSetName = vi.fn()
    const el = mountIds({
      tabs: [
        { id: 't1', path: '/v1/WIKI-2916.md' },
        { id: 't2', path: '/v1/WIKI-2917.md' },
      ],
      active: 't1',
      titles: new Map([['/v1/WIKI-2917.md', 'Electron']]),
      pathIds: new Map([['/v1/WIKI-2917.md', 'WIKI-2917']]),
      tabIdSpec: () => ({ form: 'full', layout: 'inline' }),
      onActivate,
      onKeep,
      onSetName,
    })

    const idSpan = el.querySelector<HTMLElement>('[data-tab="t2"] .tabbar__id')!
    act(() => idSpan.click())
    expect(onActivate).toHaveBeenCalledExactlyOnceWith('t2')

    act(() => void idSpan.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('t2')
    const input = el.querySelector<HTMLInputElement>('[data-tab="t2"] .tabbar__rename')
    expect(input).not.toBeNull()
    expect(input?.value).toBe('Electron')
  })

  it('shownWidth() drag measurement works on tabs with IDs in both Inline and Two-line modes', () => {
    const origRect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('tabbar__tab')) {
        const active = this.classList.contains('tabbar__tab--active')
        const stacked = this.classList.contains('tabbar__tab--stacked')
        const width = active ? (stacked ? 164 : 212) : 90
        return { left: 0, right: width, width, top: 0, bottom: stacked ? 40 : 32, height: stacked ? 40 : 32, x: 0, y: 0, toJSON: () => ({}) }
      }
      return origRect.call(this)
    }
    try {
      for (const [layout, expected] of [['inline', 'application/x-yaseen-width-212'], ['stacked', 'application/x-yaseen-width-164']] as const) {
        const el = mountIds({
          tabs: [
            { id: 't1', path: '/v1/a.md' },
            { id: 't2', path: '/v1/WIKI-2916.md' },
          ],
          active: 't1',
          titles: new Map([['/v1/WIKI-2916.md', 'Electron']]),
          pathIds: new Map([['/v1/WIKI-2916.md', 'WIKI-2916']]),
          tabIdSpec: () => ({ form: 'full', layout }),
        })
        const tab = el.querySelector<HTMLElement>('[data-tab="t2"]')!
        const types: string[] = []
        const dt = { effectAllowed: '', setData: (t: string) => types.push(t), getData: () => '', types }
        const ev = new Event('dragstart', { bubbles: true, cancelable: true })
        Object.defineProperty(ev, 'dataTransfer', { value: dt })
        act(() => void tab.dispatchEvent(ev))
        expect(types).toContain(expected)
        expect(tab.classList.contains('tabbar__tab--active')).toBe(false)
        expect(tab.querySelector('.tabbar__btn')?.getAttribute('aria-selected')).toBe('false')
        act(() => root?.unmount())
        root = null
        container?.remove()
        container = null
      }
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect
    }
  })
})

describe('YAZ-6468: inline drawing tab polish in TabBar', () => {
  const noop = { onActivate: vi.fn(), onClose: vi.fn(), onMove: vi.fn() }
  const makeScope = (records: unknown[] = []) => () => ({
    root: '/v',
    wikilinks: { resolve: null, records, folders: [], ids: false, letters: [], pills: { prefix: '', suffix: '', icon: true, color: null, border: false }, vault: null, subscribe: () => () => undefined } as never,
    textVars: {},
  })

  it('uses indexed inlineDrawing title for background/restored tabs, falls back to "<Page> · Drawing", and live event overrides', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const records = [{ path: '/v/Notes.md', title: 'Notes', inlineDrawings: [{ index: 0, title: 'Indexed Flow' }, { index: 1, title: '' }] }]
    act(() => {
      root?.render(
        <IdTabBar
          roots={['/v']}
          windowId="w1"
          titles={new Map([['/v/Notes.md', 'Notes']])}
          tabs={[
            { id: 't-page', path: '/v/Notes.md' },
            { id: 't-d0', path: '/v/Notes.md', inlineDrawing: 0 },
            { id: 't-d1', path: '/v/Notes.md', inlineDrawing: 1 },
          ]}
          active="t-page"
          previewScope={makeScope(records)}
          {...noop}
          {...noNav}
        />,
      )
    })
    const labelText = (id: string) => container!.querySelector(`[data-tab="${id}"] .tabbar__name`)?.textContent
    expect(labelText('t-d0')).toBe('Indexed Flow')
    expect(labelText('t-d1')).toBe('Notes · Drawing')

    // Live title event overrides indexed title.
    act(() => {
      window.dispatchEvent(new CustomEvent('mdapp:inline-drawing-title', { detail: { path: '/v/Notes.md', index: 0, title: 'Live Architecture' } }))
    })
    expect(labelText('t-d0')).toBe('Live Architecture')
  })

  it('copy badge treats Page.md and Page.md#drawing-0 as distinct, while two tabs of Page.md#drawing-0 badge 1 and 2', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root?.render(
        <IdTabBar
          roots={['/v']}
          windowId="w1"
          titles={new Map([['/v/Notes.md', 'Notes']])}
          tabs={[
            { id: 't-page', path: '/v/Notes.md' },
            { id: 't-d0a', path: '/v/Notes.md', inlineDrawing: 0 },
            { id: 't-d0b', path: '/v/Notes.md', inlineDrawing: 0 },
            { id: 't-d1', path: '/v/Notes.md', inlineDrawing: 1 },
          ]}
          active="t-page"
          {...noop}
          {...noNav}
        />,
      )
    })
    const copyAttr = (id: string) => container!.querySelector(`[data-tab="${id}"] .tabbar__label`)?.getAttribute('data-copy')
    expect(copyAttr('t-page')).toBeNull()
    expect(copyAttr('t-d0a')).toBe('1')
    expect(copyAttr('t-d0b')).toBe('2')
    expect(copyAttr('t-d1')).toBeNull()
  })

  it('right-clicking an inline drawing tab opens TabMenu with Show in page and without Rename file', () => {
    const onOpenPage = vi.fn()
    const onRenameFile = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root?.render(
        <IdTabBar
          roots={['/v']}
          windowId="w1"
          titles={new Map([['/v/Notes.md', 'Notes']])}
          tabs={[{ id: 't-d0', path: '/v/Notes.md', inlineDrawing: 0 }]}
          active="t-d0"
          onOpenPage={onOpenPage}
          onRenameFile={onRenameFile}
          {...noop}
          {...noNav}
        />,
      )
    })
    const tab = container.querySelector<HTMLElement>('[data-tab="t-d0"]')!
    act(() => void tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    const items = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
    const labels = items.map((b) => b.textContent)
    expect(labels).toContain('Show in page')
    expect(labels).not.toContain('Rename file')
    act(() => items.find((b) => b.textContent === 'Show in page')?.click())
    expect(onOpenPage).toHaveBeenCalledExactlyOnceWith('/v/Notes.md')
  })

  it('hovering an inactive inline drawing tab opens the inline drawing hover preview (not the parent .md page)', async () => {
    vi.useFakeTimers()
    try {
      container = document.createElement('div')
      document.body.appendChild(container)
      root = createRoot(container)
      const records = [{ path: '/v/Notes.md', title: 'Notes', inlineDrawings: [{ index: 0, title: 'System Diagram' }] }]
      act(() => {
        root?.render(
          <IdTabBar
            roots={['/v']}
            windowId="w1"
            titles={new Map([['/v/Notes.md', 'Notes']])}
            tabs={[
              { id: 't-page', path: '/v/Notes.md' },
              { id: 't-d0', path: '/v/Notes.md', inlineDrawing: 0 },
            ]}
            active="t-page"
            hoverPreview
            previewScope={makeScope(records)}
            {...noop}
            {...noNav}
          />,
        )
      })
      const drawingTab = container.querySelector<HTMLElement>('[data-tab="t-d0"]')!
      act(() => void drawingTab.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
      // Let preloadPreview's dynamic import resolve during the dwell (as in a real browser).
      await act(async () => {})
      await act(async () => void vi.advanceTimersByTime(500))
      await act(async () => {})
      // InlineRefPreview renders for the inline drawing (never `.page-preview`).
      const preview = document.body.querySelector<HTMLElement>('.inline-drawing-preview')
      expect(preview).not.toBeNull()
      expect(preview?.dataset).toMatchObject({ kind: 'drawing', page: '/v/Notes.md', index: '0', place: 'Notes' })
      expect(preview?.getAttribute('aria-label')).toBe('Preview of System Diagram')
      expect(document.body.querySelector('.page-preview')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
