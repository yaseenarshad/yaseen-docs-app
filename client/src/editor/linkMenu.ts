/**
 * One right-click menu for every link (YAZ-3609 D23): a `[[link]]` of any kind and a Markdown link
 * show the same rows in the same order (YAZ-3740). A row a link cannot do is left out.
 *
 *   ID: YAS-466                one grey top line, only what the pill hides: an ID link's ID, a missing page, an ID
 *                              of another vault; none on a name, folder or Markdown link (demo M3, YAZ-4001)
 *   ───────────
 *   Open                       as a click does
 *   Open in new tab            as a ⌘-click does: a background tab
 *   Open in new window         a fresh window on the target (file or folder), matching Sidebar and Folder views (YAZ-6513)
 *   Open in Explore            a reading layer of the explore stack (pages and boards)
 *   Show in sidebar            its row in Files (D5): a page, file or folder that is there
 *   ───────────
 *   Copy name and ID           an ID link: "AR v2 plan (YAS-466)"; other links "Copy name". No hint: the
 *   Copy ID                    ID links only                               notice says what it copied (M1)
 *   Copy path                  the target's path on disk, with the copy icon (M2)
 *   Copy address               a web link: its href
 *   ───────────
 *   Add to focus               "Remove from focus" when it is one; as the tab menu (S5), with its eye (M2)
 *   Add to favorites           "Remove from favorites" likewise, with its heart (M2)
 *   Open in ▸                  VS Code · Default app ─ Reveal in Finder (S3, S4)
 *   ───────────
 *   Show as embed              a link to a drawing or a diagram: a window into it (YAZ-4829 D8); not read-only
 *   Edit link                  not in a read-only page
 *   Remove link                keeps the text the link shows
 *
 * The place rows (Show in sidebar to Open in) are only for a target that is there. A missing page shows
 * (Missing page) (YAS-466) and Copy ID; an ID of another vault (INL-4) (ID from the … vault) and Copy ID
 * (YAZ-3905). No "Copy link": a selected pill and ⌘C copy a working link. The popup is
 * `blockHandleMenu.ts`'s (`renderMenu`), with its flyout for "Open in ▸" (YAZ-3901).
 */
import type { MenuIconAction } from '@shared/menuIcons'
import { closeSubmenu, renderMenu, type MenuRow } from './blockHandleMenu'
import type { ListState } from '../lists/useVaultListsHere'
import { copyDocsLink } from '../lib/copyDocsLink'
import { copyText } from '../lib/copyText'
import { fitMenu } from '../lib/fitMenu'
import { createMenuIconSvgElement } from '../views/view/menuIconShapes'
import { getResolvedMenuIcons } from '../views/view/menuIconsStore'

// `copyText` moved to its own file (YAZ-5153), so the card screens load without the editor; it is given out here as before.
export { copyText }

const SVG = 'http://www.w3.org/2000/svg'

/** A menu glyph drawn as the tab and sidebar menus draw theirs (`views/view/icons.tsx`), for `renderMenu`'s icon column (demo M2). */
function glyph(size: string, viewBox: string, width: string, shapes: Array<[string, Record<string, string>]>): SVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox, fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v)
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(attrs)) shape.setAttribute(k, v)
    svg.appendChild(shape)
  }
  return svg
}
/** `CopyIcon`: "Copy path" in the row, tab and vault menus. */
const copyGlyph = () => glyph('15', '0 0 24 24', '2', [['rect', { x: '8', y: '8', width: '13', height: '13', rx: '2' }], ['path', { d: 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3' }]])
/** `LinkIcon`: "Copy link" in menus (YAZ-6786). */
const linkGlyph = () => glyph('15', '0 0 24 24', '2', [['path', { d: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7' }], ['path', { d: 'M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7' }]])
/** `EyeIcon`: "Add to focus". */
const eyeGlyph = () => glyph('14', '0 0 16 16', '1.2', [['path', { d: 'M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4z' }], ['circle', { cx: '8', cy: '8', r: '1.8' }]])
/** `HeartIcon`: "Add to favorites". */
const heartGlyph = () => glyph('15', '0 0 24 24', '2', [['path', { d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' }]])
/** Customizable menu glyph from `menuIconShapes.ts` / `menuIconsStore.ts` (YAZ-6567); undefined when hidden or `'none'`. */
function customizableGlyph<K extends MenuIconAction>(action: K): (() => SVGElement) | undefined {
  const { enabled, picks } = getResolvedMenuIcons()
  if (!enabled) return undefined
  const variant = picks[action]
  if (variant === 'none') return undefined
  return () => createMenuIconSvgElement(action, variant) as SVGElement
}

/**
 * What App lets a link menu do with the link's target (YAZ-3740): the tab menu's and the sidebar's doors. Each one
 * absent leaves its row out. The editor reads them when a menu opens.
 */
export interface LinkActions {
  /** "Show in sidebar" (D5): App's `showInSidebar`. */
  showInSidebar?: (path: string) => void
  /** Where the path stands in Focus and Favorites, as the tab menu reads it; null hides both rows. */
  listState?: (path: string) => ListState | null
  toggleFavorite?: (paths: string[], isOn: boolean) => void
  toggleFocus?: (paths: string[], isOn: boolean) => void
  /** "Open in ▸": the sidebar's verbs (`menuSections.ts` `openIn`). */
  openNewWindow?: (path: string) => void
  openVsCode?: (path: string) => void
  openDefault?: (path: string) => void
  reveal?: (path: string) => void
}


/** A list toggle: its state when the menu opened, and the toggle. */
export interface ListRow {
  on: boolean
  run: () => void
}

export interface LinkMenu {
  /** What the one grey top line says (demo M3), joined by " · ": only what the pill hides, an ID link's "ID: <id>", a missing page, an ID of another vault (YAZ-3747 demo). */
  labels: string[]
  open?: () => void
  openNew?: () => void
  /** "Open in new window" (YAZ-6513): promoted out of "Open in ▸" to the top open group, for files and folders. */
  openNewWindow?: () => void
  /** "Open in Explore" (YAZ-4936, YAZ-6548): a page or board, as a reading layer of the explore stack. */
  openExplore?: () => void
  showInSidebar?: () => void
  /** "Copy name and ID" of an ID link that is found (S8's text); else "Copy name". Never both. */
  copyNameAndId?: () => void
  copyName?: () => void
  copyId?: () => void
  copyPath?: () => void
  /** Portable shareable Docs link (YAZ-6786). */
  copyLink?: () => void
  /** A web link's href. */
  copyAddress?: () => void
  favorite?: ListRow
  focus?: ListRow
  /** "Open in ▸": no child, no row. */
  openIn?: { vsCode?: () => void; defaultApp?: () => void; reveal?: () => void }
  /** A drawing's or a diagram's link becomes its embed (YAZ-4829 D8). Left out in a read-only page. */
  showAsEmbed?: () => void
  /** "Pill style ›" (YAZ-4924 round 5, `pillStyle.ts`): a pill in a page; disabled in a read-only page. */
  pillStyle?: MenuRow
  /** "Add alias" / "Edit alias" (YAZ-6353): right above "Edit link"; left out in a read-only page. */
  alias?: { has: boolean; run: () => void }
  /** Left out in a read-only page, with `remove`. */
  edit?: () => void
  remove?: () => void
}

export function linkMenuRows(menu: LinkMenu): MenuRow[] {
  const rows: MenuRow[] = menu.labels.length === 0 ? [] : [{ label: menu.labels.join(' · '), disabled: true, run: () => {} }]
  const group = (list: Array<MenuRow | null>) => {
    const kept = list.filter((row): row is MenuRow => row !== null)
    if (kept.length > 0) rows.push({ ...kept[0]!, divider: true }, ...kept.slice(1))
  }
  const row = (label: string, run: (() => void) | undefined, danger?: true, icon?: () => SVGElement): MenuRow | null => (run === undefined ? null : { label, run, danger, icon })
  // The flyout's groups, an empty one kept: `renderMenu` leaves it out.
  const children = [
    [row('VS Code', menu.openIn?.vsCode), row('Default app', menu.openIn?.defaultApp)],
    [row('Reveal in Finder', menu.openIn?.reveal)],
  ].map((list) => list.filter((child): child is MenuRow => child !== null))
  group([
    row('Open', menu.open),
    row('Open in new tab', menu.openNew, undefined, customizableGlyph('openNewTab')),
    row('Open in new window', menu.openNewWindow, undefined, customizableGlyph('newWindow')),
    row('Open in Explore', menu.openExplore),
    row('Show in sidebar', menu.showInSidebar, undefined, customizableGlyph('showInSidebar')),
  ])
  group([row('Copy name and ID', menu.copyNameAndId), row('Copy name', menu.copyName), row('Copy ID', menu.copyId), row('Copy path', menu.copyPath, undefined, copyGlyph), row('Copy link', menu.copyLink, undefined, linkGlyph), row('Copy address', menu.copyAddress)])
  group([
    menu.focus === undefined ? null : { label: menu.focus.on ? 'Remove from focus' : 'Add to focus', run: menu.focus.run, icon: eyeGlyph },
    menu.favorite === undefined ? null : { label: menu.favorite.on ? 'Remove from favorites' : 'Add to favorites', run: menu.favorite.run, icon: heartGlyph },
    children.every((list) => list.length === 0) ? null : { label: 'Open in', run: () => {}, children },
  ])
  group([
    menu.pillStyle ?? null,
    row('Show as embed', menu.showAsEmbed),
    menu.alias === undefined ? null : { label: menu.alias.has ? 'Edit alias' : 'Add alias', run: menu.alias.run },
    row('Edit link', menu.edit),
    row('Remove link', menu.remove, true),
  ])
  return rows
}

/**
 * The place rows of a link whose target is there (YAZ-3740): `path` and the App doors it has. Both files and folders
 * get "Open in new window" (YAZ-6513, matching Sidebar YAZ-4778). Every one absent leaves its row out.
 */
export function placeRows(path: string, actions: LinkActions | undefined, onNotice: (message: string) => void, copy?: (text: string) => Promise<void> | void): Pick<LinkMenu, 'openNewWindow' | 'showInSidebar' | 'copyPath' | 'copyLink' | 'favorite' | 'focus' | 'openIn'> {
  const a = actions ?? {}
  const lists = a.listState?.(path) ?? null
  const bind = (run: ((path: string) => void) | undefined) => (run === undefined ? undefined : () => run(path))
  return {
    openNewWindow: bind(a.openNewWindow),
    showInSidebar: bind(a.showInSidebar),
    copyPath: () => copyText(path, 'path', onNotice, copy),
    copyLink: () => void copyDocsLink({ path }, onNotice),
    favorite: lists === null || a.toggleFavorite === undefined ? undefined : { on: lists.favorite, run: () => a.toggleFavorite?.([path], lists.favorite) },
    focus: lists === null || a.toggleFocus === undefined ? undefined : { on: lists.focus, run: () => a.toggleFocus?.([path], lists.focus) },
    openIn: { vsCode: bind(a.openVsCode), defaultApp: bind(a.openDefault), reveal: bind(a.reveal) },
  }
}

/**
 * Opens `rows` in `parent` at the pointer (screen px), made to fit the window by `fitMenu` (YAZ-5962: in its zoom). Closes on a row click, an
 * outside mousedown, a scroll, Escape and window blur; returns the close for the caller's own reasons.
 * One at a time is the caller's to keep. `rebuild` (YAZ-4924 round 5, "Pill style ›"): a `stay` flyout's pick runs,
 * then the menu is drawn again in its place from `rebuild()`, the flyout that was open opened again, as the block
 * menu's `refresh` does; without it a pick closes the menu.
 */
export function openMenuAt(parent: HTMLElement, x: number, y: number, rows: MenuRow[], rebuild?: () => MenuRow[]): () => void {
  const close = () => {
    closeSubmenu(popup) // its wait for the pointer goes with it
    document.removeEventListener('mousedown', onMouseDown, true)
    document.removeEventListener('scroll', close, true)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('blur', close)
    popup.remove()
  }
  const onMouseDown = (event: MouseEvent) => {
    if (!(event.target instanceof Node && popup.contains(event.target))) close()
  }
  // Escape's first press closes an open flyout alone, as in the sidebar's menu (YAZ-3901); the next closes the menu.
  // The menu is the top thing, so it TAKES the Esc (the Esc order, `escapeOrder.ts` step 1): read in the window's capture
  // phase, before the editor's own Esc (the keyboard to the sidebar) and an Explore layer's (YAZ-5980: one Esc closed
  // the menu and the layer; as a bubble listener on window it ran after React's, with the key not taken).
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    if (!closeSubmenu(popup)) close()
  }
  const refresh =
    rebuild === undefined
      ? undefined
      : (run: () => void) => {
          run()
          const flyout = popup.querySelector('.ctx-menu__item--parent[aria-expanded="true"]')?.textContent ?? null
          const { left, top } = popup.style
          closeSubmenu(popup)
          popup.remove()
          popup = renderMenu(parent, rebuild(), close, refresh)
          Object.assign(popup.style, { left, top })
          if (flyout !== null) [...popup.querySelectorAll<HTMLButtonElement>('.ctx-menu__item--parent')].find((b) => b.textContent === flyout)?.click()
        }
  let popup = renderMenu(parent, rows, close, refresh)
  // `x`, `y` are screen px; inside a zoomed layer (an Explore layer's `zoom`, YAZ-5881) the fixed menu's own `left` and
  // `top` are scaled by that zoom again, so `fitMenu` divides by it and keeps the menu in the window (YAZ-5962).
  const { left, top } = fitMenu(popup, x, y)
  popup.style.left = `${left}px`
  popup.style.top = `${top}px`
  document.addEventListener('mousedown', onMouseDown, true)
  document.addEventListener('scroll', close, true)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('blur', close)
  return close
}

