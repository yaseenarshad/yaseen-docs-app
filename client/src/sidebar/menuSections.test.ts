/**
 * The sidebar menu's GATING rules (🔒 D8, YAZ-1674), tested pure: `buildMenuSections` takes the
 * pinned targets and the handlers and answers with six groups of items (YAZ-3085 D3). Every rule that used to
 * be pinned against `ContextMenu`'s DOM lives here now — which item appears for which target,
 * what it is called, where it sits, what it hands its handler — while `ContextMenu.test.tsx`
 * keeps only the component's mechanics.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cardSkillPrompt } from '../vault/cardSkill'
import { applyMenuIcons, resetMenuIconsForTest } from '../views/view/menuIconsStore'
import { AGENT_PROMPT } from '../course/script'
import { buildMenuSections, CARD_SKILL_MENU, type MenuAction, type MenuHandlers, type MenuParent, type MenuSection, type MenuSectionTargets, scopeGroup, SCOPE_TIPS } from './menuSections'

const targets = (over: Partial<MenuSectionTargets> = {}): MenuSectionTargets => ({
  x: 0,
  y: 0,
  targetDir: '/v',
  rowKind: null,
  top: null,
  copyPath: null,
  openPath: null,
  // The multi-select pair (🔒 D5, YAZ-1337): null is the ordinary menu — no selection to act on.
  copyPaths: null,
  openTabPaths: null,
  clipPaths: null,
  newWindowPath: null,
  renamePath: null,
  deletePaths: null,
  revealPath: null,
  openVsCodePath: null,
  openDefaultPath: null,
  focusPaths: null,
  focusIsOn: false,
  favoritePaths: null,
  // "Change icon…" (YAZ-3440 D8): null is blank space; the rows' fixtures below leave it out.
  iconPaths: null,
  iconRule: null,
  iconHasPick: false,
  iconRuleSet: false,
  favoriteIsOn: false,
  reviewDir: null,
  reviewPage: null,
  shortcutDir: null,
  removeShortcut: null,
  // The window's vaults (YAZ-2602): no flyout to add one and no vault row, as on every row of a window with one vault.
  addVaults: null,
  removeVault: null,
  openAlone: null,
  forgetClosed: null,
  lens: 'files',
  leaveSearchTo: null,
  // "Show in sidebar" (YAZ-2638): null is a row of the Files tab, and blank space.
  showPath: null,
  // "Info" (YAZ-3028 D11): null is every row that is not one drawing or diagram.
  infoPath: null,
  // The folders among the targets (YAZ-3293 D23): none is a selection of files.
  folderPaths: [],
  clip: null,
  // The user's key changes (YAZ-3397 D2): none, so every hint is the default key.
  hotkeys: {},
  ...over,
})

const handlers = (over: Partial<MenuHandlers> = {}): MenuHandlers => ({
  onOpen: vi.fn(),
  onChangeIcon: vi.fn(),
  onChangeIconRule: vi.fn(),
  onResetIcon: vi.fn(),
  onResetIconRule: vi.fn(),
  onOpenInNewTabs: vi.fn(),
  onShowInSidebar: vi.fn(),
  onOpenNewWindow: vi.fn(),
  onOpenVsCode: vi.fn(),
  onOpenDefault: vi.fn(),
  onReveal: vi.fn(),
  onToggleFocus: vi.fn(),
  onCut: vi.fn(),
  onCopy: vi.fn(),
  onPaste: vi.fn(),
  onNotice: vi.fn(),
  onNewPage: vi.fn(),
  onNewDatedPage: vi.fn(),
  onNewFolder: vi.fn(),
  onNewDatedFolder: vi.fn(),
  onNewDrawing: vi.fn(),
  onNewDatedDrawing: vi.fn(),
  onNewDiagram: vi.fn(),
  onNewCard: vi.fn(),
  onToggleFavorite: vi.fn(),
  onReviewFolder: vi.fn(),
  onReviewPage: vi.fn(),
  onAddShortcut: vi.fn(),
  onRemoveShortcut: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onAddVault: vi.fn(),
  onPickVault: vi.fn(),
  onRemoveVault: vi.fn(),
  onOpenAlone: vi.fn(),
  onForgetClosed: vi.fn(),
  onClearClosed: vi.fn(),
  onInfo: vi.fn(),
  onHistory: vi.fn(),
  onShare: vi.fn(),
  ...over,
})

const build = (t: Partial<MenuSectionTargets> = {}, h: Partial<MenuHandlers> = {}) => buildMenuSections(targets(t), handlers(h))
const labelsOf = (sections: MenuSection[]) => sections.flat().map((i) => i.label)
const itemOf = (sections: MenuSection[], label: string) => sections.flat().find((i) => i.label === label)
/** A top-level LEAF by label (`disabled` lives on leaves only); undefined when absent or a parent — even a parent WITH a default (YAZ-3085 D1). */
const leafOf = (sections: MenuSection[], label: string): MenuAction | undefined => {
  const found = itemOf(sections, label)
  return found !== undefined && found.children === undefined ? found : undefined
}
/** Every leaf of every parent's list, flattened — "New dated page" lives in "New page ▸" now (YAZ-3085 D3). */
const listLeavesOf = (sections: MenuSection[]): MenuAction[] => sections.flat().flatMap((i) => (i.children === undefined ? [] : i.children.flat()))
/**
 * Select a LEAF by label: a top-level one first, else one in a parent's list. A parent's own label
 * names its list's first leaf (edge case 9: "New page" is both), so reaching for a parent is never
 * the leaf's select by accident — a label with no leaf anywhere is a test bug, so it throws.
 */
const select = (sections: MenuSection[], label: string) => {
  const found = leafOf(sections, label) ?? listLeavesOf(sections).find((i) => i.label === label)
  if (found === undefined) throw new Error(`no leaf "${label}"`)
  found.onSelect()
}
/** Every label the menu can show: the top level AND every list — what a "never offered" claim must search. */
const allLabelsOf = (sections: MenuSection[]) => [...labelsOf(sections), ...listLeavesOf(sections).map((i) => i.label)]
/** A parent by label, or undefined when absent or a leaf. */
const parentOf = (sections: MenuSection[], label: string): MenuParent | undefined => {
  const found = itemOf(sections, label)
  return found !== undefined && found.children !== undefined ? found : undefined
}
/** A parent's list as labels, one array per section — a separator is a second section. */
const listOf = (sections: MenuSection[], label: string) => parentOf(sections, label)?.children.map((section) => section.map((i) => i.label))
/** A leaf inside the "Open in ▸" flyout (D7 amended), by label. */
const subItemOf = (sections: MenuSection[], label: string) => parentOf(sections, 'Open in')?.children.flat().find((i) => i.label === label)
/** The non-empty groups' labels — what the component draws, separators between. */
const groupsOf = (sections: MenuSection[]) => sections.filter((s) => s.length > 0).map((s) => s.map((i) => i.label))

function installClipboard(fail?: Error) {
  const writeText = vi.fn(async () => {
    if (fail !== undefined) throw fail
  })
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}

afterEach(() => {
  vi.restoreAllMocks()
})

/** A Markdown FILE row inside no selection — the fullest singular menu there is. */
const FILE_ROW: Partial<MenuSectionTargets> = {
  rowKind: 'file',
  copyPath: '/v/Page.md',
  clipPaths: ['/v/Page.md'],
  newWindowPath: '/v/Page.md',
  renamePath: '/v/Page.md',
  deletePaths: ['/v/Page.md'],
  revealPath: '/v/Page.md',
  openVsCodePath: '/v/Page.md',
  openDefaultPath: '/v/Page.md',
  focusPaths: ['/v/Page.md'],
}

/** Blank space: every row-only target null, the root fallbacks in place (GRO-2273, GRO-2274). */
const BLANK: Partial<MenuSectionTargets> = { copyPath: '/v', revealPath: '/v', openVsCodePath: '/v', openDefaultPath: '/v' }

describe('the six groups (🔒 D7, amended; YAZ-3085 D3)', () => {
  it('always answers six sections in order — Open, clipboard, create, this row, Open in, Delete — empties included; the more-create group is gone', () => {
    expect(build()).toHaveLength(6)
    expect(build(FILE_ROW)).toHaveLength(6)
    expect(build({ targetDir: null })).toHaveLength(6)
  })

  it('a Markdown FILE row fills all six, in the pinned order — the focus toggle sits at the top of the Open in group (YAZ-6550)', () => {
    // No plural open and no folder to open: "Open in new window" (out of the flyout since YAZ-4470) is in the Open
    // group above the clipboard group; the focus toggle leads the "Open in ▸" group directly above favorites and the OS verbs.
    expect(groupsOf(build(FILE_ROW))).toEqual([
      ['Open in new window'],
      ['Cut', 'Copy', 'Paste', 'Copy path', 'Copy link'],
      ['New page', 'New drawing', 'New folder'],
      ['Rename'],
      ['Add to focus', 'Open in'],
      ['Delete'],
    ])
  })

  it('BLANK SPACE has no row to rename or delete: the this-row and Delete groups are empty, so the menu ends on "Open in"', () => {
    expect(groupsOf(build(BLANK))).toEqual([
      ['Paste', 'Copy path', 'Copy link'],
      ['New page', 'New drawing', 'New folder'],
      ['Open in'], // the root's own OS verbs — the one this-row item blank space has
    ])
  })

  it('a 2+ selection: "Open N in new tabs" LEADS the menu and "Copy N paths" leads the text clipboard, below the Open group', () => {
    const labels = labelsOf(build({ ...FILE_ROW, copyPaths: ['/v/a.md', '/v/b.md'], openTabPaths: ['/v/a.md', '/v/b.md'], clipPaths: ['/v/a.md', '/v/b.md'] }))
    expect(labels[0]).toBe('Open 2 in new tabs')
    // 🔒 D7 loosens YAZ-1337's "the plural pair leads": the plural copy now sits in its group.
    expect(labels.indexOf('Copy 2 paths')).toBeGreaterThan(labels.indexOf('Open 2 in new tabs'))
    expect(labels.indexOf('Copy 2 paths')).toBe(labels.indexOf('Copy path') - 1)
  })

  it('"Open N in new tabs" LEADS the group and hands the exact list (🔒 D5, YAZ-1337); no target, no item', () => {
    const onOpenInNewTabs = vi.fn()
    expect(labelsOf(build({ copyPaths: ['/v/one', '/v/two'], openTabPaths: null })).some((l) => /in new tabs$/.test(l))).toBe(false)
    select(build({ openTabPaths: ['/v/a.md', '/v/b.md'] }, { onOpenInNewTabs }), 'Open 2 in new tabs')
    expect(onOpenInNewTabs).toHaveBeenCalledExactlyOnceWith(['/v/a.md', '/v/b.md'])
  })

  it('Delete is LAST wherever it appears, alone in its group, and flagged danger (GRO-2272 C1a)', () => {
    const sections = build(FILE_ROW)
    const labels = labelsOf(sections)
    expect(labels[labels.length - 1]).toBe('Delete')
    expect(sections[5]).toHaveLength(1)
    expect(itemOf(sections, 'Delete')?.danger).toBe(true)
    expect(sections.flat().filter((i) => i.danger === true).map((i) => i.label)).toEqual(['Delete'])
  })
})

/**
 * The create parents (YAZ-3085 D1, D3 — they replace YAZ-2249 🔒 E1's own dated group): three rows,
 * New page ▸ · New drawing ▸ · New folder ▸, in that order (Yasin moved the drawing above the
 * folder). A row's click IS the first leaf of its list (edge case 1); the list holds that everyday
 * kind again with its dated twin — one hover away now, not one click — and the drawing list keeps
 * the two apps apart with a separator. No folder to create in → no leaf → no parent (edge case 2).
 * The group stays above the act-on-this-row group. Pinned here because the position IS the ruling.
 */
describe('create parents (YAZ-3085 D1, D3)', () => {
  const ROWS = ['New page', 'New drawing', 'New folder']

  it('the Create group is the three parents in order — each a parent WITH a default — directly above the this-row group', () => {
    const sections = build(FILE_ROW)
    expect(sections[2].map((i) => [i.id, i.label])).toEqual([['new-page-menu', 'New page'], ['new-drawing-menu', 'New drawing'], ['new-folder-menu', 'New folder']])
    for (const label of ROWS) {
      expect(parentOf(sections, label), label).toBeDefined()
      expect(parentOf(sections, label)?.onSelect, label).toBeTypeOf('function')
    }
    expect(sections[3].map((i) => i.label)).toEqual(['Rename'])
  })

  it('each list: page · dated page; Excalidraw · dated Excalidraw, a separator, draw.io; folder · dated folder — and no dated draw.io anywhere (YAZ-3028 D9)', () => {
    const sections = build()
    expect(listOf(sections, 'New page')).toEqual([['New page', 'New dated page']])
    expect(listOf(sections, 'New drawing')).toEqual([['New Excalidraw drawing', 'New dated Excalidraw drawing'], ['New draw.io diagram']])
    expect(listOf(sections, 'New folder')).toEqual([['New folder', 'New dated folder']])
    expect(parentOf(sections, 'New drawing')?.children.flat().map((i) => i.id)).toEqual(['new-drawing', 'new-dated-drawing', 'new-diagram'])
    // No dated draw.io item (YAZ-1999 D2, kept by D9).
    expect(allLabelsOf(sections)).not.toContain('New dated draw.io diagram')
  })

  it('edge case 1: a row\'s click is the SAME function as its list\'s first leaf — the handler itself — so the two can never disagree', () => {
    const h = handlers()
    const sections = buildMenuSections(targets(), h)
    const firsts = [h.onNewPage, h.onNewDrawing, h.onNewFolder]
    ROWS.forEach((label, n) => {
      const parent = parentOf(sections, label)
      expect(parent?.onSelect, label).toBe(parent?.children[0][0].onSelect)
      expect(parent?.onSelect, label).toBe(firsts[n])
    })
    for (const label of ROWS) parentOf(sections, label)?.onSelect?.()
    expect(firsts.map((fn) => vi.mocked(fn).mock.calls.length)).toEqual([1, 1, 1])
    // The row is the everyday kind only: no dated twin, no draw.io diagram ran.
    for (const fn of [h.onNewDatedPage, h.onNewDatedDrawing, h.onNewDiagram, h.onNewDatedFolder]) expect(fn).not.toHaveBeenCalled()
  })

  it('every list item hands the click to its own handler, and to no other (YAZ-2242, YAZ-1604, YAZ-3028 D9)', () => {
    const h = handlers()
    const sections = buildMenuSections(targets(), h)
    const calls = () => Object.fromEntries(Object.entries(h).map(([name, fn]) => [name, vi.mocked(fn).mock.calls.length]))
    const pairs: [string, keyof MenuHandlers][] = [
      ['New page', 'onNewPage'],
      ['New dated page', 'onNewDatedPage'],
      ['New Excalidraw drawing', 'onNewDrawing'],
      ['New dated Excalidraw drawing', 'onNewDatedDrawing'],
      ['New draw.io diagram', 'onNewDiagram'],
      ['New folder', 'onNewFolder'],
      ['New dated folder', 'onNewDatedFolder'],
    ]
    for (const [label, name] of pairs) {
      const before = calls()
      select(sections, label)
      // Exactly one handler moved, and it is this item's own.
      expect(calls(), label).toEqual({ ...before, [name]: before[name] + 1 })
    }
  })

  it('edge case 2: no folder to create in (blank space under two or more vaults, YAZ-2602 S10) — no leaf, so no parent: the Create group is empty and nothing anywhere is a create item', () => {
    const sections = build({ targetDir: null })
    expect(sections[2]).toEqual([])
    expect(allLabelsOf(sections).filter((l) => l.startsWith('New'))).toEqual([])
  })

  it('"New card" (YAZ-5037) sits after "New page" and before "New drawing", a plain item, only where the vault makes cards (`cardDir`), and hands its folder over', () => {
    const onNewCard = vi.fn()
    expect(labelsOf(build(FILE_ROW))).not.toContain('New card')
    expect(labelsOf(build({ ...FILE_ROW, cardDir: null }))).not.toContain('New card')
    const sections = build({ ...FILE_ROW, cardDir: '/v' }, { onNewCard })
    expect(sections[2].map((i) => [i.id, i.label])).toEqual([['new-page-menu', 'New page'], ['new-card', 'New card'], ['new-drawing-menu', 'New drawing'], ['new-folder-menu', 'New folder']])
    expect(leafOf(sections, 'New card')).toBeDefined()
    select(sections, 'New card')
    expect(onNewCard).toHaveBeenCalledExactlyOnceWith('/v')
    // The page's word does not reach it: a vault that says "page" still says "New card".
    expect(labelsOf(build({ ...FILE_ROW, cardDir: '/v', unit: (text) => text.replace(/page/g, 'page') }))).toContain('New card')
    // No folder to create in: no card either.
    expect(labelsOf(build({ targetDir: null, cardDir: '/v' }))).not.toContain('New card')
  })

  it('YAZ-5100: each New row has the icon of what it makes, the tree`s own (`FileIcon`): a page, a card file, a drawing, a folder; the flyouts` rows too', () => {
    const sections = build({ ...FILE_ROW, cardDir: '/v' })
    /** The `data-kind` of a row's icon, as the tree draws it; undefined: no icon. */
    const kindOf = (icon: unknown) => (icon === undefined ? undefined : /data-kind="([^"]+)"/.exec(renderToStaticMarkup(icon as ReactElement))?.[1])
    const top = Object.fromEntries(sections[2].map((i) => [i.label, kindOf(i.icon)]))
    expect(top).toEqual({ 'New page': 'markdown', 'New card': 'card', 'New drawing': 'drawing', 'New folder': 'folder' })
    const flyouts = Object.fromEntries(['New page', 'New drawing', 'New folder'].flatMap((label) => parentOf(sections, label)!.children.flat().map((c) => [c.label, kindOf(c.icon)])))
    expect(flyouts).toEqual({ 'New page': 'markdown', 'New dated page': 'markdown', 'New Excalidraw drawing': 'drawing', 'New dated Excalidraw drawing': 'drawing', 'New draw.io diagram': 'diagram', 'New folder': 'folder', 'New dated folder': 'folder' })
    // The label stays the bare words: the icon holds no text.
    expect(labelsOf(sections)).toContain('New card')
  })

  it('edge cases 3, 4, 6: offered on every row type — a file row, a folder row, a vault row, blank space — the group targets a DIRECTORY, never the clicked row', () => {
    const DIR_ROW: Partial<MenuSectionTargets> = { rowKind: 'dir', targetDir: '/v/sub', renamePath: '/v/sub' }
    const VAULT: Partial<MenuSectionTargets> = { targetDir: '/w', rowKind: 'dir', removeVault: '/w' }
    for (const row of [FILE_ROW, DIR_ROW, VAULT, BLANK]) {
      expect(build(row)[2].map((i) => i.label)).toEqual(ROWS)
      expect(listOf(build(row), 'New folder')).toEqual([['New folder', 'New dated folder']])
    }
  })
})

/**
 * "Open in ▸" (D7 amended, YAZ-1674): the OS verbs (GRO-2168, GRO-2274,
 * YAZ-963, YAZ-1577) collapse into one parent. Every child keeps its own gate — a path or nothing,
 * the root on blank space, New window FILE rows only — and Reveal sits alone below a separator
 * (a second section). No child → no parent. The parent has no select of its own.
 */
describe('"Open in ▸" (D7 amended)', () => {
  it('a Markdown FILE row: the two open verbs, then Reveal in its own section; New window left for the open group (YAZ-4470)', () => {
    expect(listOf(build(FILE_ROW), 'Open in')).toEqual([['VS Code', 'Default app'], ['Reveal in Finder']])
  })

  it('the parent is a parent: no onSelect, and it sits in its group between the this-row items and Delete', () => {
    const sections = build({ ...FILE_ROW, openTabPaths: ['/v/a.md', '/v/b.md'] })
    // Unlike the create parents (YAZ-3085 D1), "Open in ▸" has no default: a click only opens it.
    expect(parentOf(sections, 'Open in')).toBeDefined()
    expect(itemOf(sections, 'Open in')?.onSelect).toBeUndefined()
    expect(sections[0].map((i) => i.label)).toEqual(['Open 2 in new tabs', 'Open in new window'])
    expect(sections[3].map((i) => i.label)).toEqual(['Rename'])
    expect(sections[4].map((i) => i.label)).toEqual(['Add to focus', 'Open in'])
  })

  it('no child at all → no parent', () => {
    expect(itemOf(build(), 'Open in')).toBeUndefined()
  })

  it('"Open in new window" is FILE rows only (D2, GRO-2168), at the top since YAZ-4470: blank space gets VS Code / Default app / Reveal on the root', () => {
    const onOpenNewWindow = vi.fn()
    expect(listOf(build(BLANK), 'Open in')).toEqual([['VS Code', 'Default app'], ['Reveal in Finder']])
    expect(itemOf(build(BLANK), 'Open in new window')).toBeUndefined()
    expect(subItemOf(build({ newWindowPath: '/v/a.md' }), 'New window')).toBeUndefined()
    select(build({ newWindowPath: '/v/a.md' }, { onOpenNewWindow }), 'Open in new window')
    expect(onOpenNewWindow).toHaveBeenCalledExactlyOnceWith('/v/a.md')
  })

  it('one row says "Open in new tab" (YAZ-4470); two or more say "Open N in new tabs"', () => {
    const onOpenInNewTabs = vi.fn()
    select(build({ openTabPaths: ['/v/a.md'] }, { onOpenInNewTabs }), 'Open in new tab')
    expect(onOpenInNewTabs).toHaveBeenCalledExactlyOnceWith(['/v/a.md'])
    expect(itemOf(build({ openTabPaths: ['/v/a.md', '/v/b'] }), 'Open 2 in new tabs')).toBeDefined()
  })

  it('each of VS Code / Default app / Reveal is a path or nothing, Default app directly after VS Code, and hands the caller its OWN path', () => {
    const onOpenVsCode = vi.fn()
    const onOpenDefault = vi.fn()
    const onReveal = vi.fn()
    expect(listOf(build({ openVsCodePath: '/v/Zeta' }), 'Open in')).toEqual([['VS Code'], []])
    expect(listOf(build({ revealPath: '/v' }), 'Open in')).toEqual([[], ['Reveal in Finder']])
    const sections = build({ openVsCodePath: '/v/Zeta', openDefaultPath: '/v/book.epub', revealPath: '/v/sub' }, { onOpenVsCode, onOpenDefault, onReveal })
    const labels = parentOf(sections, 'Open in')?.children.flat().map((i) => i.label) ?? []
    expect(labels.indexOf('Default app')).toBe(labels.indexOf('VS Code') + 1)
    subItemOf(sections, 'VS Code')?.onSelect()
    subItemOf(sections, 'Default app')?.onSelect()
    subItemOf(sections, 'Reveal in Finder')?.onSelect()
    expect(onOpenVsCode).toHaveBeenCalledExactlyOnceWith('/v/Zeta')
    expect(onOpenDefault).toHaveBeenCalledExactlyOnceWith('/v/book.epub')
    expect(onReveal).toHaveBeenCalledExactlyOnceWith('/v/sub')
  })
})

describe('"Open folder page" item (YAZ-2290 D3, YAZ-3377 D2)', () => {
  it('is absent without a target — a file row, blank space, a 2+ selection', () => {
    expect(itemOf(build(FILE_ROW), 'Open folder page')).toBeUndefined()
    expect(itemOf(build(BLANK), 'Open folder page')).toBeUndefined()
  })

  it('a folder row: it LEADS the menu, and hands the caller the folder', () => {
    const onOpen = vi.fn()
    const sections = build({ openPath: '/v/Projects', focusPaths: ['/v/Projects'] }, { onOpen })
    expect(sections[0].map((i) => i.label)).toEqual(['Open folder page'])
    expect(sections[4].map((i) => i.label)).toEqual(['Add to focus'])
    select(sections, 'Open folder page')
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('/v/Projects')
  })
})

/**
 * "Show in sidebar" (YAZ-2638 D1, D3): on a row of Search, Focus or Favorites — the caller hands
 * the row as `showPath` — and never on a row of the Files tab, on blank space or inside a selection
 * of two or more, where the caller hands null (S35 is the caller's rule: `Sidebar.test.tsx`). It is
 * the FIRST item of the menu. The S-numbers are the case record on YAZ-2638.
 */
describe('"Show in sidebar" item (YAZ-2638 D1, D3)', () => {
  it('S28, S38: is absent without a target — a row of the Files tab, blank space', () => {
    expect(itemOf(build(FILE_ROW), 'Show in sidebar')).toBeUndefined()
    expect(itemOf(build({ openPath: '/v/Projects', focusPaths: ['/v/Projects'] }), 'Show in sidebar')).toBeUndefined()
    expect(itemOf(build(BLANK), 'Show in sidebar')).toBeUndefined()
  })

  it('S26, S27, S34: with a target it is the FIRST item of the menu — before "Open in new window" on a file row, before "Open folder page" on a folder row — and the rest of the menu is as it was', () => {
    const file = build({ ...FILE_ROW, showPath: '/v/Page.md' })
    expect(file[0].map((i) => i.label)).toEqual(['Show in sidebar', 'Open in new window'])
    expect(labelsOf(file)).toEqual(['Show in sidebar', ...labelsOf(build(FILE_ROW))])
    const folder = build({ openPath: '/v/Projects', focusPaths: ['/v/Projects'], showPath: '/v/Projects' })
    expect(folder[0].map((i) => i.label)).toEqual(['Show in sidebar', 'Open folder page'])
    // A vault row of a search (S26) has no Open and no focus item: the item is the Open group's one item.
    const vault = build({ removeVault: '/v', showPath: '/v' })
    expect(vault[0].map((i) => i.label)).toEqual(['Show in sidebar'])
    const show = itemOf(file, 'Show in sidebar')
    expect(show).toMatchObject({ id: 'show-in-sidebar' })
    expect(renderToStaticMarkup(show?.icon as ReactElement)).toContain('<svg')
  })

  it('S29, S30, S36: a select hands the caller the row, and no other handler runs', () => {
    const h = handlers()
    select(buildMenuSections(targets({ ...FILE_ROW, showPath: '/v/Page.md' }), h), 'Show in sidebar')
    expect(h.onShowInSidebar).toHaveBeenCalledExactlyOnceWith('/v/Page.md')
    const others = Object.entries(h).filter(([name]) => name !== 'onShowInSidebar')
    for (const [name, fn] of others) expect(fn, name).not.toHaveBeenCalled()
  })
})

/**
 * The focus toggle (YAZ-2619 D3): ONE state-aware item on every ROW — file or dir — never on blank
 * space (R7). It CLOSES the Open group (R6): after the plural open, ahead of the clipboard group.
 * The label counts a 2+ selection (R9), and the handler gets the paths and the direction it read.
 */
describe('Focus item (YAZ-2619 D3)', () => {
  it('R7: is absent on blank space — no target, no item', () => {
    expect(labelsOf(build(BLANK)).some((l) => l.endsWith('focus'))).toBe(false)
  })

  it('S5, S6, R9: reads Add or Remove by `focusIsOn`, counts a 2+ selection, and hands over the exact paths and the direction', () => {
    expect(labelsOf(build({ focusPaths: ['/v/a.md'] }))).toContain('Add to focus')
    expect(labelsOf(build({ focusPaths: ['/v/dir'], focusIsOn: true }))).toContain('Remove from focus')
    expect(labelsOf(build({ focusPaths: ['/v/a.md', '/v/b', '/v/c.md'], focusIsOn: true }))).toContain('Remove 3 from focus')
    const onToggleFocus = vi.fn()
    select(build({ focusPaths: ['/v/a.md', '/v/b'] }, { onToggleFocus }), 'Add 2 to focus')
    expect(onToggleFocus).toHaveBeenCalledExactlyOnceWith(['/v/a.md', '/v/b'], false)
    const onRemove = vi.fn()
    select(build({ focusPaths: ['/v/a.md'], focusIsOn: true }, { onToggleFocus: onRemove }), 'Remove from focus')
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(['/v/a.md'], true)
  })

  it('YAZ-6550: leads the "Open in ▸" group directly above Favorites (focus index === favorites index - 1), and degrades cleanly when only one list item is present', () => {
    const both = build({ ...FILE_ROW, focusPaths: ['/v/a.md', '/v/b.md'], favoritePaths: ['/v/a.md', '/v/b.md'], openTabPaths: ['/v/a.md', '/v/b.md'] })
    expect(both[0].map((i) => i.label)).toEqual(['Open 2 in new tabs', 'Open in new window'])
    expect(both[4].map((i) => i.label)).toEqual(['Add 2 to focus', 'Add 2 to favorites', 'Open in'])
    const flat = labelsOf(both)
    expect(flat.indexOf('Add 2 to focus')).toBe(flat.indexOf('Add 2 to favorites') - 1)

    const removeBoth = build({ ...FILE_ROW, focusPaths: ['/v/Page.md'], focusIsOn: true, favoritePaths: ['/v/Page.md'], favoriteIsOn: true })
    const removeFlat = labelsOf(removeBoth)
    expect(removeFlat.indexOf('Remove from focus')).toBe(removeFlat.indexOf('Remove from favorites') - 1)

    // Only focus (no favorites) and only favorites (no focus) keep clean groups with no empty artifacts.
    expect(build({ ...FILE_ROW, focusPaths: ['/v/Page.md'], favoritePaths: null })[4].map((i) => i.label)).toEqual(['Add to focus', 'Open in'])
    expect(build({ ...FILE_ROW, focusPaths: null, favoritePaths: ['/v/Page.md'] })[4].map((i) => i.label)).toEqual(['Add to favorites', 'Open in'])
  })
})

/**
 * The file clipboard (🔒 D5, YAZ-1674): Cut / Copy on any ROW — file or dir, both lenses — never on
 * blank space; the label counts a 2+ selection. Paste is offered exactly where "New folder" is
 * and is DISABLED, not hidden, while the clipboard is empty.
 */
describe('Cut / Copy / Paste (YAZ-1674)', () => {
  it('Cut and Copy are absent on blank space (nothing to clip) and present, bare, on a single row', () => {
    expect(labelsOf(build(BLANK))).not.toContain('Cut')
    expect(labelsOf(build(BLANK))).not.toContain('Copy')
    const sections = build({ clipPaths: ['/v/sub'] })
    expect(sections[1].map((i) => i.label)).toEqual(['Cut', 'Copy', 'Paste'])
  })

  it('a 2+ selection counts by kind (YAZ-3293 D23): "Cut 1 folder and 2 files" / "Copy 1 folder and 2 files", handing the ORDERED list as given', () => {
    const onCut = vi.fn()
    const onCopy = vi.fn()
    const sections = build({ clipPaths: ['/v/sub', '/v/a.md', '/v/b.md'], folderPaths: ['/v/sub'] }, { onCut, onCopy })
    select(sections, 'Cut 1 folder and 2 files')
    select(sections, 'Copy 1 folder and 2 files')
    expect(labelsOf(build({ clipPaths: ['/v/a.md', '/v/b.md'] }))).toEqual(expect.arrayContaining(['Cut 2 files', 'Copy 2 files']))
    expect(onCut).toHaveBeenCalledExactlyOnceWith(['/v/sub', '/v/a.md', '/v/b.md'])
    expect(onCopy).toHaveBeenCalledExactlyOnceWith(['/v/sub', '/v/a.md', '/v/b.md'])
  })

  it('carries the shortcut hints: ⌘X, ⌘C, ⌘V — ⌘⇧C on Copy path and ⌥⌘⇧C on Copy link', () => {
    const sections = build({ clipPaths: ['/v/a.md'], copyPath: '/v/a.md' })
    expect(sections[1].map((i) => [i.label, i.hint])).toEqual([['Cut', '⌘X'], ['Copy', '⌘C'], ['Paste', '⌘V'], ['Copy path', '⌘⇧C'], ['Copy link', '⌥⌘⇧C']])
  })

  it('the Copy path and Copy link hints follow their keys NOW (YAZ-3410, YAZ-6786): a changed key shows, "No key" shows no hint', () => {
    const copyPathHint = (hotkeys: MenuSectionTargets['hotkeys']) => build({ copyPath: '/v/a.md', hotkeys }).flat().find((i) => i.id === 'copy-path')?.hint
    const copyLinkHint = (hotkeys: MenuSectionTargets['hotkeys']) => build({ copyPath: '/v/a.md', hotkeys }).flat().find((i) => i.id === 'copy-link')?.hint
    expect(copyPathHint({ copyPath: 'CmdOrCtrl+Alt+P' })).toBe('⌥⌘P')
    expect(copyPathHint({ copyPath: null })).toBeUndefined()
    expect(copyLinkHint({ copyLink: 'CmdOrCtrl+Alt+L' })).toBe('⌥⌘L')
    expect(copyLinkHint({ copyLink: null })).toBeUndefined()
  })

  it('Paste is DISABLED with an empty clipboard — rendered for discoverability, inert on select', () => {
    const onPaste = vi.fn()
    const paste = leafOf(build({ clip: null }, { onPaste }), 'Paste')
    expect(paste?.disabled).toBe(true)
    paste?.onSelect()
    expect(onPaste).not.toHaveBeenCalled()
  })

  it.each<[number, string]>([
    [1, 'Paste 1 item'],
    [2, 'Paste 2 items'],
    [7, 'Paste 7 items'],
  ])('with %i clipped it reads "%s", enabled, and selects the paste', (count, label) => {
    const onPaste = vi.fn()
    const sections = build({ clip: { count, op: 'copy', paths: Array.from({ length: count }, (_, i) => `/v/${i}.md`) } }, { onPaste })
    expect(itemOf(sections, 'Paste')).toBeUndefined()
    const paste = leafOf(sections, label)
    expect(paste?.disabled).toBeUndefined()
    paste?.onSelect()
    expect(onPaste).toHaveBeenCalledTimes(1)
  })
})

/**
 * The text clipboard: "Copy path" (GRO-2273, the root on blank space), "Copy N paths" (🔒 D5,
 * YAZ-1337 — the whole ordered selection, newline-joined), each confirming through the one notice
 * (YAZ-1341) and REPORTING a refused clipboard. They are the only copy items (YAZ-2420 🔒 D22, D31).
 */
describe('Copy path / Copy N paths', () => {
  it('Copy path writes the exact path and confirms; absent without one', async () => {
    const writeText = installClipboard()
    const onNotice = vi.fn()
    expect(itemOf(build({ copyPath: null }), 'Copy path')).toBeUndefined()
    select(build({ copyPath: '/v' }, { onNotice }), 'Copy path')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/v')
    await Promise.resolve()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('Copied path', 'info', 'clipboard')
  })

  it('Copy path reports a clipboard the OS refused', async () => {
    installClipboard(new Error('denied'))
    const onNotice = vi.fn()
    select(build({ copyPath: '/v/a.md' }, { onNotice }), 'Copy path')
    await Promise.resolve()
    await Promise.resolve()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith("Can't copy path: denied")
  })

  it('Copy N paths joins the ordered selection with newlines and confirms with the count; absent outside a 2+ selection', async () => {
    const writeText = installClipboard()
    const onNotice = vi.fn()
    expect(labelsOf(build()).some((l) => /^Copy \d+ paths$/.test(l))).toBe(false)
    select(build({ copyPaths: ['/v/sub', '/v/a.md'] }, { onNotice }), 'Copy 2 paths')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/v/sub\n/v/a.md')
    await Promise.resolve()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('Copied 2 paths', 'info', 'clipboard')
  })

  it('Copy N paths reports a refused clipboard too', async () => {
    installClipboard(new Error('denied'))
    const onNotice = vi.fn()
    select(build({ copyPaths: ['/v/a.md', '/v/b.md'] }, { onNotice }), 'Copy 2 paths')
    await Promise.resolve()
    await Promise.resolve()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith("Can't copy paths: denied")
  })

  it('Copy path and Copy link are the text-copy items of a row — no "Copy ID" (YAZ-2420 D22, D31; YAZ-6786 D5A)', () => {
    expect(labelsOf(build(FILE_ROW)).filter((label) => label.startsWith('Copy'))).toEqual(['Copy', 'Copy path', 'Copy link'])
  })
})

/** Rename and Delete: a concrete row only, NEVER blank space (GRO-2241, GRO-2272); each hands its own path. */
describe('Rename / Delete', () => {
  it('both absent on blank space', () => {
    const labels = labelsOf(build(BLANK))
    expect(labels).not.toContain('Rename')
    expect(labels).not.toContain('Delete')
  })

  it('each hands the caller its own target', () => {
    const onRename = vi.fn()
    const onDelete = vi.fn()
    const sections = build({ renamePath: '/v/sub', deletePaths: ['/v/sub'] }, { onRename, onDelete })
    select(sections, 'Rename')
    select(sections, 'Delete')
    expect(onRename).toHaveBeenCalledExactlyOnceWith('/v/sub')
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(['/v/sub'])
  })

  /** The whole selection (YAZ-3272 D21, S70): "Delete N …" for 2 or more, by kind as Cut says it (YAZ-3293 D23), and every path goes to the one door. */
  it('a 2+ selection counts the items by kind — "Delete 1 folder and 2 files", "Delete 2 files" — and hands the whole ordered list', () => {
    const onDelete = vi.fn()
    const paths = ['/v/a.md', '/v/sub', '/v/c.md']
    const sections = build({ ...FILE_ROW, deletePaths: paths, folderPaths: ['/v/sub'] }, { onDelete })
    expect(labelsOf(sections)).toContain('Delete 1 folder and 2 files')
    expect(labelsOf(sections)).not.toContain('Delete')
    expect(labelsOf(build({ ...FILE_ROW, deletePaths: ['/v/a.md', '/v/c.md'] }))).toContain('Delete 2 files')
    select(sections, 'Delete 1 folder and 2 files')
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(paths)
  })
})

/**
 * The review items (YAZ-2322, YAZ-4967) act ON the right-clicked row, so they lead the this-row group, above
 * Rename: a FOLDER row starts a review of the cards due inside it, a PAGE row with a card one of that page's cards.
 */
describe('review items (YAZ-2322, YAZ-4967)', () => {
  it('"Review this folder" is offered on a folder row only, and hands the folder to its handler', () => {
    const onReviewFolder = vi.fn()
    expect(labelsOf(build(FILE_ROW))).not.toContain('Review this folder')
    expect(labelsOf(build(BLANK))).not.toContain('Review this folder')
    const sections = build({ rowKind: 'dir', renamePath: '/v/sub', reviewDir: '/v/sub' }, { onReviewFolder })
    expect(sections[3].map((i) => i.label)).toEqual(['Review this folder', 'Rename'])
    select(sections, 'Review this folder')
    expect(onReviewFolder).toHaveBeenCalledExactlyOnceWith('/v/sub')
  })

  it('"Review this page" is offered on a page row with a target only, beside where "Review this folder" sits, and hands the page to its handler', () => {
    const onReviewPage = vi.fn()
    expect(labelsOf(build(FILE_ROW))).not.toContain('Review this page')
    expect(labelsOf(build(BLANK))).not.toContain('Review this page')
    const sections = build({ ...FILE_ROW, reviewPage: '/v/Page.md' }, { onReviewPage })
    expect(sections[3].map((i) => i.label)).toEqual(['Review this page', 'Rename'])
    select(sections, 'Review this page')
    expect(onReviewPage).toHaveBeenCalledExactlyOnceWith('/v/Page.md')
    expect(labelsOf(sections).some((l) => l.startsWith('Turn review'))).toBe(false)
  })

  it('on a card file it is "Review this card" (YAZ-5037), in the same place, with the same handler', () => {
    const onReviewPage = vi.fn()
    const sections = build({ ...FILE_ROW, reviewPage: '/v/geo-140.md', reviewCard: true }, { onReviewPage })
    expect(sections[3].map((i) => i.label)).toEqual(['Review this card', 'Rename'])
    select(sections, 'Review this card')
    expect(onReviewPage).toHaveBeenCalledExactlyOnceWith('/v/geo-140.md')
  })
})

/**
 * The favorite toggle (YAZ-1766 D3): ONE state-aware item on every ROW — file or dir, whichever
 * lens — never on blank space; it counts a 2+ selection and reads Add unless EVERY path is already
 * pinned. It leads the "Open in ▸" group (Yasin, demo 2026-09-21), one hairline above Delete.
 */
describe('favorite toggle item (YAZ-1766 D3)', () => {
  it('reads "Add to favorites" on a row that is not pinned, "Remove from favorites" on one that is', () => {
    expect(labelsOf(build({ favoritePaths: ['/v/a.md'], favoriteIsOn: false }))).toContain('Add to favorites')
    expect(labelsOf(build({ favoritePaths: ['/v/a.md'], favoriteIsOn: false }))).not.toContain('Remove from favorites')
    expect(labelsOf(build({ favoritePaths: ['/v/dir'], favoriteIsOn: true }))).toContain('Remove from favorites')
    expect(labelsOf(build({ favoritePaths: ['/v/dir'], favoriteIsOn: true }))).not.toContain('Add to favorites')
  })

  it('is absent on blank space (a null target)', () => {
    expect(labelsOf(build(BLANK)).some((l) => l.includes('favorites'))).toBe(false)
  })

  it('counts a 2+ selection: "Add 2 to favorites" / "Remove 3 from favorites"', () => {
    expect(labelsOf(build({ favoritePaths: ['/v/a.md', '/v/b'], favoriteIsOn: false }))).toContain('Add 2 to favorites')
    expect(labelsOf(build({ favoritePaths: ['/v/a.md', '/v/b', '/v/c.md'], favoriteIsOn: true }))).toContain('Remove 3 from favorites')
  })

  it('a MIXED selection reads Add (isOn is false unless every path is pinned) and hands every path with the direction', () => {
    const onToggleFavorite = vi.fn()
    select(build({ favoritePaths: ['/v/a.md', '/v/b'], favoriteIsOn: false }, { onToggleFavorite }), 'Add 2 to favorites')
    expect(onToggleFavorite).toHaveBeenCalledExactlyOnceWith(['/v/a.md', '/v/b'], false)
    const onRemove = vi.fn()
    select(build({ favoritePaths: ['/v/a.md'], favoriteIsOn: true }, { onToggleFavorite: onRemove }), 'Remove from favorites')
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(['/v/a.md'], true)
  })

  it('sits directly below Focus in the "Open in ▸" group — the this-row group ends on Rename, and Focus + Favorites sit directly above the flyout (YAZ-6550)', () => {
    const sections = build({ ...FILE_ROW, favoritePaths: ['/v/Page.md'], favoriteIsOn: false })
    expect(sections[3].map((i) => i.label)).toEqual(['Rename'])
    expect(sections[4].map((i) => i.label)).toEqual(['Add to focus', 'Add to favorites', 'Open in'])
    expect(labelsOf(sections).indexOf('Add to focus')).toBe(labelsOf(sections).indexOf('Add to favorites') - 1)
  })
})

/**
 * "Add page shortcut" (YAZ-2290 D2): a FOLDER row's item and nobody else's — the Sidebar hands
 * a target only for one folder row outside a plural selection. It sits under the favorite toggle.
 */
describe('Add page shortcut item (YAZ-2290 D2)', () => {
  it('is absent without a target — a file row, blank space, a 2+ selection', () => {
    expect(itemOf(build(FILE_ROW), 'Add page shortcut')).toBeUndefined()
    expect(itemOf(build(BLANK), 'Add page shortcut')).toBeUndefined()
    expect(itemOf(build({ copyPaths: ['/v/a', '/v/b'], openTabPaths: ['/v/a', '/v/b'], favoritePaths: ['/v/a', '/v/b'] }), 'Add page shortcut')).toBeUndefined()
  })

  it('a folder row: directly under the favorite toggle, above the flyout, and it hands the caller the folder', () => {
    const onAddShortcut = vi.fn()
    const sections = build({ shortcutDir: '/v/Projects', favoritePaths: ['/v/Projects'], revealPath: '/v/Projects' }, { onAddShortcut })
    expect(sections[4].map((i) => i.label)).toEqual(['Add to favorites', 'Add page shortcut', 'Open in'])
    select(sections, 'Add page shortcut')
    expect(onAddShortcut).toHaveBeenCalledExactlyOnceWith('/v/Projects')
  })
})

/** "Hide all others" in Files (YAZ-5790): a Files folder row's view item, in Yaseen's place. */
describe('"Hide all others" on a Files folder row (YAZ-5790)', () => {
  const FOLDER: Partial<MenuSectionTargets> = { rowKind: 'dir', shortcutDir: '/v/Projects', favoritePaths: ['/v/Projects'], revealPath: '/v/Projects' }

  it('stands right after "Add to favorites", before "Add page shortcut"; it hands the folder, and on the folder shown alone it reads "Show all", which hands null', () => {
    const onHideOthers = vi.fn()
    const hide = build({ ...FOLDER, hideOthers: { dir: '/v/Projects', on: false } }, { onHideOthers })
    expect(hide[4].map((i) => i.label)).toEqual(['Add to favorites', 'Hide all others', 'Add page shortcut', 'Open in'])
    select(hide, 'Hide all others')
    expect(onHideOthers).toHaveBeenLastCalledWith('/v/Projects')
    const shown = build({ ...FOLDER, hideOthers: { dir: '/v/Projects', on: true } }, { onHideOthers })
    expect(shown[4].map((i) => i.label)).toEqual(['Add to favorites', 'Show all', 'Add page shortcut', 'Open in'])
    expect(allLabelsOf(shown)).not.toContain('Hide all others')
    select(shown, 'Show all')
    expect(onHideOthers).toHaveBeenLastCalledWith(null)
  })

  it('no target or no handler: no item (a file row, blank space, the other tabs)', () => {
    expect(allLabelsOf(build(FOLDER, { onHideOthers: vi.fn() }))).not.toContain('Hide all others')
    expect(allLabelsOf(build({ ...FOLDER, hideOthers: { dir: '/v/Projects', on: false } }))).not.toContain('Hide all others')
  })
})

/**
 * A SHORTCUT row (YAZ-2290 E5): the page shown in a folder it does not live in. "Remove
 * shortcut" stands where Delete would, and the file clipboard is withheld — the row is not a file
 * in this folder. Everything that acts on the page in its real place stays.
 */
describe('a shortcut row (YAZ-2290 E5)', () => {
  /** What the Sidebar pins for one: the file row's targets, minus Delete, Rename and the clip. */
  const SHORTCUT_ROW: Partial<MenuSectionTargets> = { ...FILE_ROW, clipPaths: null, renamePath: null, deletePaths: null, removeShortcut: { path: '/v/Page.md', dir: '/v/Projects' } }

  it('"Remove shortcut" stands LAST and alone where Delete would — no Delete, and nothing flagged danger', () => {
    const sections = build(SHORTCUT_ROW)
    expect(sections[5].map((i) => i.label)).toEqual(['Remove shortcut'])
    expect(labelsOf(sections)).not.toContain('Delete')
    expect(sections.flat().some((i) => i.danger === true)).toBe(false)
  })

  it('hands the caller the page and the folder it leaves', () => {
    const onRemoveShortcut = vi.fn()
    select(build(SHORTCUT_ROW, { onRemoveShortcut }), 'Remove shortcut')
    expect(onRemoveShortcut).toHaveBeenCalledExactlyOnceWith('/v/Page.md', '/v/Projects')
  })

  it('withholds Cut, Copy and Paste — even with something clipped — and keeps the real-place items, the focus toggle among them (YAZ-2619 R8, YAZ-6550)', () => {
    expect(groupsOf(build({ ...SHORTCUT_ROW, clip: { count: 2, op: 'copy', paths: ['/v/a.md', '/v/b.md'] } }))).toEqual([
      ['Open in new window'],
      ['Copy path', 'Copy link'],
      ['New page', 'New drawing', 'New folder'],
      ['Add to focus', 'Open in'],
      ['Remove shortcut'],
    ])
  })

  it('is absent on every other row', () => {
    expect(itemOf(build(FILE_ROW), 'Remove shortcut')).toBeUndefined()
    expect(itemOf(build(BLANK), 'Remove shortcut')).toBeUndefined()
  })
})

/**
 * The window's vaults in the menu (YAZ-2602 D2, D3, D7). Blank space offers "Add vault to this
 * window ▸" — the last item of its menu, under the root's "Open in ▸" — and with two or more vaults
 * nothing else: the root items are the vault row's then. A vault row is a folder that is a vault:
 * it creates, pastes and focuses like a folder, and leaves the window instead of being deleted.
 */
describe('the vault items (YAZ-2602)', () => {
  const KNOWN = [{ path: '/w/Work', name: 'Work' }, { path: '/x/Archive', name: 'Old pages' }]
  const flyoutOf = (sections: MenuSection[], label: string) => (itemOf(sections, label) as MenuParent | undefined)?.children
  /** A vault row: no target for Open, Cut, Copy, Rename, Delete, the favorite, the shortcut or a review — and none for "Default app". */
  // A vault row names no focus paths (A2): the Sidebar hands null, and the toggle is not built.
  const VAULT_ROW: Partial<MenuSectionTargets> = { targetDir: '/w', rowKind: 'dir', copyPath: '/w', revealPath: '/w', openVsCodePath: '/w', focusPaths: null, removeVault: '/w' }

  it('blank space with one vault: today\'s menu, and "Add vault to this window" closes it, in the root\'s last group (S1)', () => {
    const sections = build({ ...BLANK, addVaults: KNOWN })
    expect(sections).toHaveLength(6)
    expect(groupsOf(sections)).toEqual([
      ['Paste', 'Copy path', 'Copy link'],
      ['New page', 'New drawing', 'New folder'],
      ['Open in', 'Add vault to this window'],
    ])
  })

  it('its flyout lists the known vaults in the order given, then "Open folder…" under a separator; each adds its vault, the last one runs the picker (S1 to S3)', () => {
    const h = handlers()
    const flyout = flyoutOf(buildMenuSections(targets({ ...BLANK, addVaults: KNOWN }), h), 'Add vault to this window')
    expect(flyout?.map((section) => section.map((i) => i.label))).toEqual([['Work', 'Old pages'], ['Open folder…']])
    flyout?.[0][1].onSelect()
    expect(h.onAddVault).toHaveBeenCalledExactlyOnceWith('/x/Archive')
    flyout?.[1][0].onSelect()
    expect(h.onPickVault).toHaveBeenCalledTimes(1)
  })

  it('with no known vault to add the flyout still offers "Open folder…"', () => {
    expect(flyoutOf(build({ ...BLANK, addVaults: [] }), 'Add vault to this window')?.map((section) => section.map((i) => i.label))).toEqual([[], ['Open folder…']])
  })

  it('blank space with two or more vaults has nowhere to create or paste: the add item is the whole menu (S10)', () => {
    expect(groupsOf(build({ targetDir: null, addVaults: KNOWN }))).toEqual([['Add vault to this window']])
  })

  it('a row never offers it, and a row that is no vault row never offers "Remove from this window" (S51)', () => {
    for (const row of [FILE_ROW, BLANK]) {
      expect(itemOf(build(row), 'Add vault to this window')).toBeUndefined()
      expect(itemOf(build(row), 'Remove from this window')).toBeUndefined()
    }
  })

  it('a vault row: Paste, Copy path, Copy link · the three create parents (YAZ-3085) · Open in · Remove from this window — and no focus item (S13, A2)', () => {
    const sections = build(VAULT_ROW)
    expect(groupsOf(sections)).toEqual([
      ['Paste', 'Copy path', 'Copy link'],
      ['New page', 'New drawing', 'New folder'],
      ['Open in'],
      ['Remove from this window'],
    ])
    expect(listOf(sections, 'Open in')).toEqual([['VS Code'], ['Reveal in Finder']])
  })

  it('"Remove from this window" hands the vault to its handler and is not a danger item: nothing is deleted (D7)', () => {
    const h = handlers()
    const sections = buildMenuSections(targets(VAULT_ROW), h)
    expect(leafOf(sections, 'Remove from this window')?.danger).toBeUndefined()
    select(sections, 'Remove from this window')
    expect(h.onRemoveVault).toHaveBeenCalledExactlyOnceWith('/w')
  })
})

/**
 * "Open by itself" (YAZ-2858 D4): the ⌘O list's item, on the sidebar's VAULT row — a window with two
 * or more vaults — directly above "Open in ▸". It hands the vault's root to main's `window.openAlone`.
 */
describe('Open by itself (YAZ-2858 D4, S15, S16)', () => {
  const VAULT_ROW: Partial<MenuSectionTargets> = { targetDir: '/w', rowKind: 'dir', copyPath: '/w', revealPath: '/w', openVsCodePath: '/w', removeVault: '/w', openAlone: '/w' }

  it('S15: a vault row shows it directly above "Open in", in the same group; it hands the root to its handler and is no danger item', () => {
    const h = handlers()
    const sections = buildMenuSections(targets(VAULT_ROW), h)
    expect(groupsOf(sections)).toEqual([
      ['Paste', 'Copy path', 'Copy link'],
      ['New page', 'New drawing', 'New folder'],
      ['Open by itself', 'Open in'],
      ['Remove from this window'],
    ])
    expect(leafOf(sections, 'Open by itself')?.danger).toBeUndefined()
    select(sections, 'Open by itself')
    expect(h.onOpenAlone).toHaveBeenCalledExactlyOnceWith('/w')
    expect(h.onOpenNewWindow).not.toHaveBeenCalled()
  })

  it('S16: a file row, a folder row and blank space never show it', () => {
    const DIR_ROW: Partial<MenuSectionTargets> = { rowKind: 'dir', targetDir: '/v/sub', copyPath: '/v/sub', openPath: '/v/sub', revealPath: '/v/sub', openVsCodePath: '/v/sub', openDefaultPath: '/v/sub' }
    for (const row of [FILE_ROW, DIR_ROW, BLANK, { targetDir: null }]) expect(itemOf(build(row), 'Open by itself')).toBeUndefined()
  })
})

/** "Info" (YAZ-3028 D11, Draw's 🔒 YAZ-1835 D6): one drawing or diagram row, directly above Delete. */
describe('Info item (YAZ-3028 D11)', () => {
  const BOARD_ROW: Partial<MenuSectionTargets> = { ...FILE_ROW, copyPath: '/v/Flow.drawio', deletePaths: ['/v/Flow.drawio'], renamePath: '/v/Flow.drawio', infoPath: '/v/Flow.drawio' }

  it('is absent on a page, a folder, blank space and a selection — every menu without a target', () => {
    expect(labelsOf(build(FILE_ROW))).not.toContain('Info')
    expect(labelsOf(build(BLANK))).not.toContain('Info')
  })

  it('a board row: Info stands directly above Delete, in its group, and hands the caller the board', () => {
    const onInfo = vi.fn()
    const sections = build(BOARD_ROW, { onInfo })
    expect(sections[5].map((i) => i.label)).toEqual(['Share', 'Version history', 'Info', 'Delete'])
    expect(itemOf(sections, 'Info')?.danger).toBeUndefined()
    select(sections, 'Info')
    expect(onInfo).toHaveBeenCalledExactlyOnceWith('/v/Flow.drawio')
  })
})

/** "Version history" (YAZ-1897 D4, YAZ-3039): Info's gate, just above Info. */
describe('Version history item (YAZ-3039)', () => {
  const BOARD_ROW: Partial<MenuSectionTargets> = { ...FILE_ROW, copyPath: '/v/B.excalidraw', deletePaths: ['/v/B.excalidraw'], renamePath: '/v/B.excalidraw', infoPath: '/v/B.excalidraw' }

  it('is absent on a page and on blank space, and on a board row hands the caller the board', () => {
    expect(labelsOf(build(FILE_ROW))).not.toContain('Version history')
    expect(labelsOf(build(BLANK))).not.toContain('Version history')
    const onHistory = vi.fn()
    select(build(BOARD_ROW, { onHistory }), 'Version history')
    expect(onHistory).toHaveBeenCalledExactlyOnceWith('/v/B.excalidraw')
  })
})

/** "Share" (YAZ-3040, Draw's YAZ-1799 D6): Info's gate, at the top of the Delete group. */
describe('Share item (YAZ-3040)', () => {
  const BOARD_ROW: Partial<MenuSectionTargets> = { ...FILE_ROW, copyPath: '/v/Flow.drawio', deletePaths: ['/v/Flow.drawio'], renamePath: '/v/Flow.drawio', infoPath: '/v/Flow.drawio' }

  it('is absent on a page and on blank space, and on a board row hands the caller the board', () => {
    expect(labelsOf(build(FILE_ROW))).not.toContain('Share')
    expect(labelsOf(build(BLANK))).not.toContain('Share')
    const onShare = vi.fn()
    select(build(BOARD_ROW, { onShare }), 'Share')
    expect(onShare).toHaveBeenCalledExactlyOnceWith('/v/Flow.drawio')
  })
})

describe('buildMenuSections: a row of "Recently closed" (YAZ-3487 D14)', () => {
  it('a right-click from that column leads with "Remove from Recently closed" and "Clear Recently closed", each running its handler; any other row has neither', () => {
    const h = handlers()
    const sections = buildMenuSections(targets({ forgetClosed: '/v/a.md' }), h)
    expect(sections[0].map((i) => i.label)).toEqual(['Remove from Recently closed', 'Clear Recently closed'])
    ;(sections[0][0] as { onSelect: () => void }).onSelect()
    ;(sections[0][1] as { onSelect: () => void }).onSelect()
    expect(h.onForgetClosed).toHaveBeenCalledExactlyOnceWith('/v/a.md')
    expect(h.onClearClosed).toHaveBeenCalledTimes(1)
    expect(labelsOf(buildMenuSections(targets(), handlers()))).not.toContain('Remove from Recently closed')
  })
})

describe('Copy path has its glyph (YAZ-3487)', () => {
  it('"Copy path" and "Copy N paths" carry the copy icon, as "Add to focus" carries the eye', () => {
    const one = buildMenuSections(targets({ copyPath: '/v/a.md' }), handlers()).flat().find((i) => i.id === 'copy-path')
    const many = buildMenuSections(targets({ copyPaths: ['/v/a.md', '/v/b.md'] }), handlers()).flat().find((i) => i.id === 'copy-paths')
    expect([one, many].every((item) => item !== undefined && "icon" in item && item.icon !== undefined)).toBe(true)
  })
})

describe('"Change icon ▸" (YAZ-3440 D8)', () => {
  const flyout = (over: Partial<MenuSectionTargets>, h = handlers()) => {
    const item = buildMenuSections(targets(over), h).flat().find((i) => i.id === 'change-icon')
    return { item, h, labels: item?.children?.map((section) => section.map((leaf) => leaf.label)) }
  }
  const GIF = { match: '*.gif', kind: 'file' as const, label: 'all .gif files' }

  it('one item with a flyout: this row\'s pick, then the rule for every row like it; no reset while there is nothing to reset', () => {
    expect(flyout({ iconPaths: ['/v/mixed 24.gif'], rowKind: 'file', iconRule: GIF }).labels).toEqual([['This file…', 'All .gif files…'], []])
    expect(flyout({ iconPaths: ['/v/src'], rowKind: 'dir', iconRule: { match: 'src', kind: 'folder', label: 'all folders named src' } }).labels).toEqual([['This folder…', 'All folders named src…'], []])
    // A mixed selection has no rule.
    expect(flyout({ iconPaths: ['/v/a.gif', '/v/b.png'], rowKind: 'file', iconRule: null }).labels).toEqual([['These 2 items…'], []])
    expect(flyout({ iconPaths: null }).item).toBeUndefined()
  })

  it('a pick or a set rule adds its reset below a separator; each item calls its own handler', () => {
    const { item, h, labels } = flyout({ iconPaths: ['/v/mixed 24.gif'], rowKind: 'file', iconRule: GIF, iconHasPick: true, iconRuleSet: true })
    expect(labels).toEqual([['This file…', 'All .gif files…'], ['Reset this file', 'Reset all .gif files']])
    const [choose, reset] = item?.children ?? []
    choose[0].onSelect?.()
    choose[1].onSelect?.()
    reset[0].onSelect?.()
    reset[1].onSelect?.()
    expect(h.onChangeIcon).toHaveBeenCalledWith(['/v/mixed 24.gif'])
    expect(h.onChangeIconRule).toHaveBeenCalledWith(GIF)
    expect(h.onResetIcon).toHaveBeenCalledWith(['/v/mixed 24.gif'])
    expect(h.onResetIconRule).toHaveBeenCalledWith(GIF)
    expect(flyout({ iconPaths: ['/v/a.gif'], rowKind: 'file', iconRule: GIF, iconRuleSet: true }).labels).toEqual([['This file…', 'All .gif files…'], ['Reset all .gif files']])
  })
})

/**
 * "Show it in · Workspace · Vault" (YAZ-4471 M7, M8, M16; YAZ-4470 16): a heading and two check rows that ask with two
 * clicks — except the check of the list on screen, which takes the rows off it, so it asks with a box.
 */
describe('scopeGroup', () => {
  it('a heading, then Workspace and Vault as two-click checks, each with its tooltip', () => {
    const set = vi.fn()
    const [heading, workspace, vault] = scopeGroup('focus', { workspace: true, vault: false }, set)
    expect([heading.label, heading.heading, heading.tip]).toEqual(['Show it in', true, SCOPE_TIPS.heading])
    expect([workspace.label, workspace.checked, workspace.twoClick, workspace.tip]).toEqual(['Workspace', true, true, SCOPE_TIPS.workspace])
    expect([vault.label, vault.checked, vault.twoClick, vault.tip]).toEqual(['Vault', false, true, SCOPE_TIPS.vault])
    vault.onToggle?.(true)
    expect(set).toHaveBeenCalledExactlyOnceWith('vault', true)
  })

  it('the check of the list on screen, while on, asks with a box: no two clicks, no toggle, its select opens the box', () => {
    const ask = vi.fn()
    const set = vi.fn()
    const [, workspace, vault] = scopeGroup('favorites', { workspace: true, vault: true }, set, { scope: 'workspace', ask })
    expect([workspace.twoClick, workspace.onToggle, workspace.hint]).toEqual([undefined, undefined, '✓'])
    workspace.onSelect()
    expect(ask).toHaveBeenCalledOnce()
    // The other list's check stays a two-click toggle: its rows stay on screen.
    expect(vault.twoClick).toBe(true)
    // Off already, the list on screen's check turns it on with two clicks.
    expect(scopeGroup('favorites', { workspace: false, vault: true }, set, { scope: 'workspace', ask })[1].twoClick).toBe(true)
    expect(set).not.toHaveBeenCalled()
  })
})

describe('the card skill\'s row (YAZ-5108)', () => {
  const SKILL = '/Users/demo/Library/Application Support/Yaseen Docs/card-skill'
  /** The skill's row as the sidebar pins it: a vault row, with every vault item a user vault would have. */
  const SKILL_ROW: Partial<MenuSectionTargets> = { rowKind: 'dir', copyPath: SKILL, openPath: SKILL, revealPath: SKILL, openVsCodePath: SKILL, removeVault: SKILL, openAlone: SKILL, targetDir: SKILL, cardSkill: SKILL }

  it('has its own menu: Copy path, then Hide card skill — none of a vault\'s rows', () => {
    const sections = build(SKILL_ROW, { onHideCardSkill: vi.fn() })
    expect(groupsOf(sections)).toEqual([[CARD_SKILL_MENU.copyPath], [CARD_SKILL_MENU.hide]])
    expect([CARD_SKILL_MENU.copyPath, CARD_SKILL_MENU.prompt, CARD_SKILL_MENU.duplicate('My vault'), CARD_SKILL_MENU.hide]).toEqual(['Copy path', 'Copy prompt for your agent', 'Duplicate into My vault…', 'Hide card skill'])
    for (const label of ['Rename', 'Remove from this window', 'Open by itself', 'Set shortcut', 'New page', 'Paste', 'Open folder page']) expect(allLabelsOf(sections)).not.toContain(label)
  })

  it('Copy path puts the copy\'s path on the clipboard; Hide card skill runs its door', async () => {
    const writeText = installClipboard()
    const onHideCardSkill = vi.fn()
    const onNotice = vi.fn()
    const sections = build(SKILL_ROW, { onHideCardSkill, onNotice })
    select(sections, 'Copy path')
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledExactlyOnceWith(SKILL)
    expect(onNotice).toHaveBeenCalledWith('Copied path', 'info', 'clipboard')
    select(sections, 'Hide card skill')
    expect(onHideCardSkill).toHaveBeenCalledOnce()
  })

  it('YAZ-5109: with a vault to copy into and the prompt, the rows are Copy path, Copy prompt for your agent · Duplicate into <vault>… · Hide card skill', async () => {
    const prompt = cardSkillPrompt('/Users/demo/Demo vault/Card skill')
    expect(prompt).toBe('Read the card skill at "/Users/demo/Demo vault/Card skill" before you make or change cards in this vault.')
    expect(prompt).toBe(AGENT_PROMPT.replace('{path}', '/Users/demo/Demo vault/Card skill'))
    const onDuplicateCardSkill = vi.fn()
    const onNotice = vi.fn()
    const sections = build({ ...SKILL_ROW, cardSkillInto: { root: '/Users/demo/Demo vault', name: 'Demo vault' }, cardSkillPrompt: prompt }, { onHideCardSkill: vi.fn(), onDuplicateCardSkill, onNotice })
    expect(groupsOf(sections)).toEqual([['Copy path', 'Copy prompt for your agent'], ['Duplicate into Demo vault…'], ['Hide card skill']])
    const writeText = installClipboard()
    select(sections, 'Copy prompt for your agent')
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledExactlyOnceWith(prompt)
    expect(onNotice).toHaveBeenCalledWith('Copied the prompt for your agent', 'info', 'clipboard')
    select(sections, 'Duplicate into Demo vault…')
    expect(onDuplicateCardSkill).toHaveBeenCalledExactlyOnceWith('/Users/demo/Demo vault')
  })

  it('a row that is not the skill\'s keeps the menu it had', () => {
    expect(labelsOf(build({ ...FILE_ROW, cardSkill: null }))).toEqual(labelsOf(build(FILE_ROW)))
  })
})

describe('customizable menu icons in menuSections (YAZ-6567)', () => {
  afterEach(() => {
    resetMenuIconsForTest()
  })

  const svgOf = (sections: MenuSection[], label: string): string | null => {
    const icon = itemOf(sections, label)?.icon
    return icon === undefined ? null : renderToStaticMarkup(icon as ReactElement)
  }

  it('attaches default icons to Open in new tab, Open N in new tabs, Open in new window, Show in sidebar, Hide all others, and Show all', () => {
    const h = { onHideOthers: vi.fn() }
    const single = build({ ...FILE_ROW, openTabPaths: ['/v/a.md'], newWindowPath: '/v/a.md', showPath: '/v/a.md', hideOthers: { dir: '/v/d', on: false } }, h)
    const plural = build({ ...FILE_ROW, openTabPaths: ['/v/a.md', '/v/b.md'], hideOthers: { dir: '/v/d', on: true } }, h)
    for (const label of ['Open in new tab', 'Open in new window', 'Show in sidebar', 'Hide all others']) {
      expect(svgOf(single, label)).toContain('<svg')
    }
    expect(svgOf(plural, 'Open 2 in new tabs')).toContain('<svg')
    expect(svgOf(plural, 'Show all')).toContain('<svg')
  })

  it('swaps SVG markup on variant switch and omits icon cleanly on per-action none and global off', () => {
    const h = { onHideOthers: vi.fn() }
    const row = { ...FILE_ROW, openTabPaths: ['/v/a.md'], newWindowPath: '/v/a.md', showPath: '/v/a.md', hideOthers: { dir: '/v/d', on: false } }
    const defSections = build(row, h)
    const defTab = svgOf(defSections, 'Open in new tab')
    const defWin = svgOf(defSections, 'Open in new window')
    const defShow = svgOf(defSections, 'Show in sidebar')
    const defHide = svgOf(defSections, 'Hide all others')

    applyMenuIcons({ openNewTab: 'raised-tab', newWindow: 'win-plus', showInSidebar: 'crosshair', hideOthers: 'funnel' })
    const customSections = build(row, h)
    expect(svgOf(customSections, 'Open in new tab')).not.toBe(defTab)
    expect(svgOf(customSections, 'Open in new window')).not.toBe(defWin)
    expect(svgOf(customSections, 'Show in sidebar')).not.toBe(defShow)
    expect(svgOf(customSections, 'Hide all others')).not.toBe(defHide)

    applyMenuIcons({ openNewTab: 'none', newWindow: 'none', showInSidebar: 'none', hideOthers: 'none' })
    const noneSections = build(row, h)
    for (const label of ['Open in new tab', 'Open in new window', 'Show in sidebar', 'Hide all others']) {
      expect(itemOf(noneSections, label)?.icon).toBeUndefined()
    }
    expect(itemOf(build({ ...row, hideOthers: { dir: '/v/d', on: true } }, h), 'Show all')?.icon).toBeUndefined()

    applyMenuIcons('off')
    expect(document.documentElement.dataset.menuIcons).toBe('off')
    const offSections = build(row, h)
    for (const label of ['Open in new tab', 'Open in new window', 'Show in sidebar', 'Hide all others']) {
      expect(itemOf(offSections, label)?.icon).toBeUndefined()
    }
  })
})
