import { createElement, type ReactNode } from 'react'
import { SAME_WORD, type UnitText } from '../vault/unitWord'
import { keyHint, type HotkeyOverrides } from '@shared/hotkeyBindings'
import type { FileClipState } from '@shared/types'
import { copyDocsLink } from '../lib/copyDocsLink'
import { countItems, countKinds, type NoticeKind, type NoticeType } from '../lib/notice'
import { CopyIcon, EyeIcon, FolderIcon, HeartIcon, IsolateIcon, LinkIcon, NewTabIcon, NewWindowIcon, PencilIcon, ShowInSidebarIcon } from '../views/view/icons'
import { isMenuIconVisible } from '../views/view/menuIconsStore'
import type { CreateKind } from './createEntry'
import { NewKindIcon } from './FileIcon'
import type { MenuTargets } from './Sidebar'

/**
 * The sidebar context menu's items AS DATA (🔒 D8, YAZ-1674). Every gating rule that used to be a
 * conditional in `ContextMenu`'s JSX is one small function here returning an item or null, so the
 * component keeps only mechanics (overlay, clamp, Escape) and the rules test PURE — no DOM.
 *
 * SIX groups, in this order (🔒 D7, amended four times): Open/View · Clipboard · Create ·
 * This row · "Open in ▸" · Delete. The component draws a separator between
 * NON-EMPTY groups only, so a blank-space menu (no row to rename or delete) never ends in a
 * stray rule. The last group is where a row LEAVES — a file is deleted, a shortcut removed, a vault
 * removed from the window (YAZ-2602 D7) — one item of it at most, with a board's read-only "Info"
 * above it (YAZ-3028 D11).
 * Labels are the bare
 * text — a shortcut hint rides on `hint` and is drawn by CSS from `data-hint`, so `textContent`
 * and the accessible name stay what every test pins.
 *
 * PAGE (🔒 D7): grouping moves "Copy N paths" below the Open group, which loosens 🔒 D5 of
 * YAZ-1337 ("the plural pair leads") — "Open N in new tabs" still leads the whole menu, and the
 * plural copy still leads its own group.
 *
 * D7 amended (YAZ-1674): the OS verbs collapse into ONE "Open in ▸" parent whose flyout is itself
 * groups of leaves — the same renderer, the same separator rule, one level deep — and that parent
 * is its OWN group between the this-row group and Delete. The Open group keeps a folder's Open,
 * the plural open and "Open in new window"; the focus toggle sits directly above favorites at the
 * top of the "Open in ▸" group (YAZ-6550). On a row of Search, Focus or Favorites "Show in sidebar" leads it (YAZ-2638 D1, D3).
 */
interface MenuItemBase {
  /** Only a strip has one. */
  kind?: undefined
  id: string
  label: string
  /** Right-aligned shortcut hint (⌘X …), drawn from `data-hint` by CSS — never part of the label. */
  hint?: string
  danger?: boolean
  /** The row's `data-tour` name: a target of the course's guided tour (YAZ-5123). */
  tour?: string
}

/** A leaf: selecting it runs `onSelect`, then the whole menu closes. */
export interface MenuAction extends MenuItemBase {
  onSelect: () => void
  children?: undefined
  /** A small grey heading over its group, not a button (YAZ-4460 demo: "Show it in"); its `onSelect` never runs. */
  heading?: true
  /** The row's tooltip (YAZ-4460 demo: what "No folder" means). */
  tip?: string
  /**
   * A two-click row (YAZ-4460 demo, the tab board's Close, YAZ-3343): the first click turns it red with these words
   * and keeps the menu open; the second runs it. The pointer leaving the row puts it back. With `radio`, the second
   * click picks it and closes the menu (YAZ-5966: a card's Title in review choice).
   */
  confirm?: string
  /** An armed `confirm` row in the accent colour, not red: it adds or sets, it takes nothing away (YAZ-5966). */
  confirmAdd?: boolean
  /**
   * A row that asks in place (YAZ-5697: the card ⋯'s Archive card, Title on the front, Turn into a page): the first
   * click turns the row into `question` with Cancel (first, focused) and `yes`; only `yes` runs it. Cancel, the focus
   * leaving the ask (a click elsewhere in the menu) or Escape run nothing.
   */
  ask?: { question: string; yes: string; danger?: boolean }
  /**
   * A check row that keeps the menu open (YAZ-4460 demo: "Show it in"): its ✓ flips at the click, and `onToggle` gets
   * the new state; `onSelect` does not run.
   */
  checked?: boolean
  onToggle?: (on: boolean) => void
  /**
   * One of a set where one is picked (YAZ-4460 demo: the folder an item is in): the menu stays open after the click and
   * the ✓ moves to it. `group` names the set; `on` is the pick when the menu opened.
   */
  radio?: { group: string; on: boolean }
  /** A check row that asks with a second click first (YAZ-4460 demo): "Click again to add" / "Click again to remove". */
  twoClick?: true
  /** A glyph before the label (YAZ-3279: the tab row's menu): an SVG, or a `FileIcon` (the Search menu's Type list, YAZ-3511 D13). It holds no text, so `textContent` stays the bare label. Only a leaf draws one. */
  icon?: ReactNode
  /** Rendered but inert — Paste with an empty clipboard, for discoverability (🔒 D5, YAZ-1674). Only a leaf can be. */
  disabled?: boolean
  /**
   * The pointer or the keyboard is on the item (`true`) or has left it (`false`), and `false` again when the item goes
   * away while it is on it: a preview of what it acts on (YAZ-3091 D8, a "Move to ▸" row lights up its window).
   */
  onPreview?: (on: boolean) => void
}

/**
 * A parent ("Open in ▸", D7 amended): with no `onSelect`, selecting it only opens its flyout.
 * The children are ONE level of leaves in their own groups, so a separator inside the flyout is
 * simply a second non-empty section; the component skips empty ones exactly as it does at the root.
 * A parent MAY have a default (YAZ-3085 D1): "New page ▸" makes a page on a click or Enter, as a
 * leaf does, and its flyout opens on hover or ArrowRight only.
 */
export interface MenuParent extends MenuItemBase {
  onSelect?: () => void
  children: readonly MenuAction[][]
  /** A glyph before the label, as a leaf has: "Add to focus ▸" keeps its eye (YAZ-4460 F4). */
  icon?: ReactNode
  /**
   * The flyout drawn by DOM code instead of `children` (then `[]`): the page's table menu shows the six-dot menu's own
   * tabbed "Subheader row ›" panel (YAZ-4899, `editor/blockHandleMenu.ts` `fillFlyout`), one panel in one place. It
   * fills `host` (the flyout's box, with the editor menu's classes); `close` closes the whole menu.
   */
  panel?: (host: HTMLElement, close: () => void) => void | (() => void)
}

/** One button of a strip: its icon, its name as the tooltip and the accessible name, lit when `active`. */
export interface MenuStripButton {
  label: string
  icon: ReactNode
  active: boolean
  onSelect: () => void
}

/**
 * A row of icon buttons (YAZ-3727 D15): the block menu's Turn into strip in a page's right-click menu. A
 * click runs one and closes the whole menu, as a leaf does. It has no hint, glyph slot or flyout.
 */
export interface MenuStrip {
  kind: 'strip'
  id: string
  /** The group's accessible name. */
  label: string
  buttons: readonly MenuStripButton[]
}

export type MenuItem = MenuAction | MenuParent

/** What `ContextMenu` draws: an item, or a strip (only a page's menu has one). */
export type MenuEntry = MenuItem | MenuStrip

export type MenuSection = MenuItem[]

/**
 * Sidebar's pinned `MenuTargets` plus the app-wide clipboard's LIVE state — the one field read at
 * render time rather than at open time, so "Paste N items" follows a copy made in another window
 * while this menu stands (🔒 D1, YAZ-1674). `hotkeys` is `settings.hotkeys` (YAZ-3397 D2), read at
 * render time too: Copy path's hint is its key as it is now (YAZ-3410).
 */
export type MenuSectionTargets = MenuTargets & { clip: FileClipState; hotkeys: HotkeyOverrides; /** The target vault's word for a page (YAZ-4938); absent reads as "page". */ unit?: UnitText }

/** The vault's word in a label (YAZ-4938): `unit(t, 'New page')`. */
const unit = (t: MenuSectionTargets, text: string): string => (t.unit ?? SAME_WORD)(text)

export interface MenuHandlers {
  /** "Open folder page" on a folder row (YAZ-2290 D3, YAZ-3377 D2): the folder opens as a kept tab (YAZ-2648 D2). */
  onOpen: (path: string) => void
  /** One background tab per path (I3's opener, GRO-2235) — the caller owns the loop's semantics. */
  onOpenInNewTabs: (paths: string[]) => void
  /** "Show in sidebar" on a row of Search, Focus or Favorites (YAZ-2638 D1, D3): the caller shows the row in Files. */
  onShowInSidebar: (path: string) => void
  onOpenNewWindow: (path: string) => void
  onOpenVsCode: (path: string) => void
  onOpenDefault: (path: string) => void
  onReveal: (path: string) => void
  /** "Add to focus" / "Remove N from focus" (YAZ-2619 D3): the paths and the direction the menu read. */
  onToggleFocus: (paths: string[], isOn: boolean) => void
  /** "Add to focus ▸ <folder>" (YAZ-4460 F4): into that focus folder, with null into a new one, with 'top' to the top level. */
  onFocusInFolder?: (paths: string[], id: FocusPlace) => void
  /** "Add to favorites ▸ <folder>" (YAZ-4460 demo), as `onFocusInFolder`. */
  onFavoriteInFolder?: (paths: string[], id: FocusPlace) => void
  /** A flyout's "Workspace" / "Vault" check (YAZ-4460 demo): the rows into or out of that scope's list. */
  onSetScope?: (kind: 'focus' | 'favorites', paths: string[], scope: 'vault' | 'workspace', on: boolean) => void
  /**
   * The scope whose list is on screen under the menu (YAZ-4460 demo): the Focus or Favorites tab, in that tab's scope. Its
   * check, off, takes the rows out of that list, so it asks with a box (`onAskScope`), not with a second click.
   */
  shownScope?: (kind: 'focus' | 'favorites') => 'vault' | 'workspace' | null
  onAskScope?: (kind: 'focus' | 'favorites', paths: string[], scope: 'vault' | 'workspace') => void
  /** Cut / Copy (YAZ-1674): the paths go to main's ONE app-wide clipboard (🔒 D1); the caller reports. */
  onCut: (paths: string[]) => void
  onCopy: (paths: string[]) => void
  /** Paste into the menu's target dir (🔒 D5, YAZ-1674): offered exactly where "New folder" is. */
  onPaste: () => void
  /**
   * The panel's passive notice (YAZ-1337): a clipboard write that never lands says so, the way
   * `PageContextMenu` reports it — a copy that quietly did nothing is the worst kind of no-op.
   */
  onNotice: (message: string, kind?: NoticeKind, type?: NoticeType) => void
  onNewPage: () => void
  /** "New dated page" (YAZ-2242): a page born with today's `MM_DD- ` seed. Never hidden, same as `onNewPage`. */
  onNewDatedPage: () => void
  onNewFolder: () => void
  /** "New dated folder" (YAZ-1604): a disk folder born with today's `MM_DD- ` seed. Never hidden, same as `onNewFolder`. */
  onNewDatedFolder: () => void
  /** "New Excalidraw drawing" (YAZ-3028 D9): the name box, then an empty drawing, then its tab. Never hidden, same as `onNewPage`. */
  onNewDrawing: () => void
  /** "New dated Excalidraw drawing" (YAZ-3028 D9): the same, the box seeded with today's `MM_DD- `. */
  onNewDatedDrawing: () => void
  /** "New draw.io diagram" (YAZ-3028 D9): the name box, then an empty diagram, then its tab. There is no dated twin. */
  onNewDiagram: () => void
  /** "New card" (YAZ-5037): a card file in that folder, at once (no name box), then its tab in Edit card. */
  onNewCard: (dir: string) => void
  /** "Add to favorites" / "Remove N from favorites" (YAZ-1766 D3): the paths and the direction the menu read. */
  onToggleFavorite: (paths: string[], isOn: boolean) => void
  /** "Review this folder" (YAZ-2322): the folder's absolute path; the caller starts the session. */
  onReviewFolder: (dir: string) => void
  /** "Review this page" (YAZ-4967, idea 4): the page's absolute path; the caller starts the session over its cards. */
  onReviewPage: (path: string) => void
  /** "Add page shortcut" on a folder row (YAZ-2290 D2): the caller opens the picker for that folder. */
  onAddShortcut: (dir: string) => void
  /** "Hide all others" / "Show all" on a Files folder row (YAZ-5790): the folder to show alone, or null to show all. */
  onHideOthers?: (dir: string | null) => void
  /** "Remove shortcut" on a shortcut row (YAZ-2290 E5): the page, and the folder it stops appearing in. */
  onRemoveShortcut: (path: string, dir: string) => void
  onRename: (path: string) => void
  /** "Change icon ▸ This file…" (YAZ-3440 D8): the row, or every row of the 2+ selection; the caller opens the icon picker for their picks. */
  onChangeIcon: (paths: string[]) => void
  /** "Change icon ▸ All .gif files…" (D9): the caller opens the icon picker for that name rule of the settings. */
  onChangeIconRule: (rule: { match: string; kind: 'file' | 'folder'; label: string }) => void
  /** "Reset this file" (D8): the rows' picks leave their vaults' `icons.json`. */
  onResetIcon: (paths: string[]) => void
  /** "Reset all .gif files" (D8): that name rule leaves the settings. */
  onResetIconRule: (rule: { match: string; kind: 'file' | 'folder'; label: string }) => void
  /** Delete (GRO-2272): the row, or the ordered 2+ selection that holds it (YAZ-3272 D21); the caller asks first. */
  onDelete: (paths: string[]) => void
  /** "Add vault to this window ▸" (YAZ-2602 D2): a known vault's path; the caller checks it and says why it cannot be added. */
  onAddVault: (path: string) => void
  /** Its "Open folder…" (S3): the system picker, and the picked folder is added. */
  onPickVault: () => void
  /** "Remove from this window" on a vault row (YAZ-2602 D7): the vault's root. */
  onRemoveVault: (root: string) => void
  /** "Open by itself" on a vault row (YAZ-2858 D4): the vault's root, for main's `window.openAlone`. */
  onOpenAlone: (root: string) => void
  /** "Remove from Recently closed" (YAZ-3487 D14): this page leaves the list. */
  onForgetClosed: (path: string) => void
  /** "Clear Recently closed" (YAZ-3487 D14): the list of each vault of this window is emptied. */
  onClearClosed: () => void
  /** "Info" on one drawing or diagram row (YAZ-3028 D11): the caller opens the board's popover where the menu was. */
  onInfo: (path: string) => void
  /** "Version history" (YAZ-1897 D4, YAZ-3039): open the board's versions — Info's gate. */
  onHistory: (path: string) => void
  /** "Share" (YAZ-3040, Draw's YAZ-1799 D6): open the Share dialog on the board — Info's gate. */
  onShare: (path: string) => void
  /** "Hide card skill" on the card skill's row (YAZ-5108): the switch goes to Hide, its tabs close, and a notice says where the switch is. */
  onHideCardSkill?: () => void
  /** "Duplicate into <vault>…" on the card skill's row (YAZ-5109): that vault's root; App copies, and asks first when `Card skill` is there. */
  onDuplicateCardSkill?: (vault: string) => void
}

type Item = (t: MenuSectionTargets, h: MenuHandlers) => MenuItem | null
/** A leaf-only rule — what a flyout may hold. Every leaf is also an `Item`. */
type Leaf = (t: MenuSectionTargets, h: MenuHandlers) => MenuAction | null

/** Why a clipboard write failed, as the notices spell it — shared with the vault menu (YAZ-1798). */
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

// ---- (1) Open / View: "Show in sidebar", a folder's Open, the plural open and "Open in new window" — nothing here writes to disk ----

/**
 * "Open folder page" — a FOLDER row (YAZ-2290 D3, YAZ-3377 D2): a click on its row only folds and a
 * double click opens nothing, so this is the mouse's door to it. A file row has no such item.
 */
const open: Leaf = (t, h) => {
  const path = t.openPath
  if (path === null) return null
  return { id: 'open', label: 'Open folder page', icon: createElement(FolderIcon, { size: 15 }), onSelect: () => h.onOpen(path) }
}

/**
 * "Open N in new tabs" — every row of a 2+ selection (🔒 D5, YAZ-1337), files and folders alike:
 * the folder itself is a tab (YAZ-2290 D3). It LEADS the menu: when a right-click lands inside a
 * selection, what the user is pointing at is the SELECTION. It leaves the selection standing —
 * acting on it is not the same as ending it. One row says "Open in new tab" (YAZ-4470), the
 * menu's way to ⌘-click, above "Open in new window".
 */
const openInNewTabs: Leaf = (t, h) => {
  const paths = t.openTabPaths
  if (paths === null) return null
  return {
    id: 'open-tabs',
    label: paths.length === 1 ? 'Open in new tab' : `Open ${paths.length} in new tabs`,
    ...(isMenuIconVisible('openNewTab') ? { icon: createElement(NewTabIcon) } : {}),
    onSelect: () => h.onOpenInNewTabs(paths),
  }
}

/**
 * "Show in sidebar" (YAZ-2638 D1, D3): a row of Search, Focus or Favorites — file, folder or vault
 * row — outside a plural selection. It shows the row in Files, as the tab's item does, and it LEADS
 * the menu: the row is the reason for the right-click. A VIEW verb: it opens no tab and writes nothing.
 */
const showInSidebar: Leaf = (t, h) => {
  const path = t.showPath
  if (path === null) return null
  return {
    id: 'show-in-sidebar',
    label: 'Show in sidebar',
    ...(isMenuIconVisible('showInSidebar') ? { icon: createElement(ShowInSidebarIcon) } : {}),
    onSelect: () => h.onShowInSidebar(path),
  }
}

/**
 * The focus toggle (YAZ-2619 D3): the favorite toggle's rule on the focus list of the row's vault (YAZ-2702) — ONE
 * state-aware item on every ROW, file or dir, any lens, never on blank space (R7); a 2+ selection
 * is counted, and a mixed one reads as Add (R9). Leads the "Open in ▸" group directly above the
 * favorite toggle (YAZ-6550): it changes what the Focus tab shows, never what is on disk.
 */
const focus: Item = (t, h) => {
  const paths = t.focusPaths
  if (paths === null) return null
  const isOn = t.focusIsOn
  const n = paths.length > 1 ? `${paths.length} ` : ''
  // The Focus tab's own glyph (YAZ-3264 D6), so the row reads at a glance.
  const item = { id: 'focus', label: isOn ? `Remove ${n}from focus` : `Add ${n}to focus`, icon: createElement(EyeIcon), onSelect: () => h.onToggleFocus(paths, isOn) }
  const into = h.onFocusInFolder
  if (into === undefined) return item
  // YAZ-4460 F4, the New page pattern (YAZ-3085 D1): a click adds (or removes) as before; the flyout moves the rows
  // into a focus folder — also when they are in focus already (YAZ-4460 demo).
  return { ...item, children: [...focusPlaces(t.focusFolders ?? [], isOn ? (t.focusFolderOf ?? null) : undefined, (to) => into(paths, to)), ...scopeRows('focus', t.focusScopes, paths, h)] }
}

/**
 * The flyouts' last group (YAZ-4460 demo): "Workspace" and "Vault", each ✓ while the rows are in that list — the
 * workspace list, or each vault's own — and each a toggle, so a row can be in both. At the bottom: it is the rare choice.
 */
function scopeRows(kind: 'focus' | 'favorites', scopes: { vault: boolean; workspace: boolean } | null | undefined, paths: string[], h: MenuHandlers): MenuAction[][] {
  const set = h.onSetScope
  if (scopes === null || scopes === undefined || set === undefined) return []
  const shown = h.shownScope?.(kind) ?? null
  const ask = h.onAskScope
  return [scopeGroup(kind, scopes, (scope, on) => set(kind, paths, scope, on), shown === null || ask === undefined ? undefined : { scope: shown, ask: () => ask(kind, paths, shown) })]
}

/**
 * The group (YAZ-4460 demo), one place for the row menu and the tab menu: a heading, then the two lists by the window
 * that shows them — each a check row that keeps the menu open, so both can be set in one go.
 */
/** The words on hover of "Show it in" and its rows (YAZ-4470, 16): what each list is, for someone who never set one. */
export const SCOPE_TIPS = {
  heading: 'Which windows show it. Workspace: a window with two or more vaults. Vault: a window with one vault.',
  workspace: 'Show it in windows with two or more vaults',
  vault: 'Show it in a window with this vault alone',
  /** The tab bar's words for the list it shows. */
  barWorkspace: 'The workspace list: windows with two or more vaults show it. A window with one vault shows that vault\'s own list.',
  barVault: 'The vault list: a window with this vault alone shows it. Windows with two or more vaults show the workspace list.',
} as const

export function scopeGroup(kind: 'focus' | 'favorites', scopes: { vault: boolean; workspace: boolean }, set: (scope: 'workspace' | 'vault', on: boolean) => void, leaves?: { scope: 'workspace' | 'vault'; ask: () => void }): MenuAction[] {
  const row = (scope: 'workspace' | 'vault', label: string): MenuAction =>
    // Off here takes the rows out of the list on screen (`leaves`): a box asks, so the menu closes. Else two clicks.
    scopes[scope] && leaves?.scope === scope
      ? { id: `${kind}-scope-${scope}`, label, tip: SCOPE_TIPS[scope], hint: '✓', onSelect: leaves.ask }
      : { id: `${kind}-scope-${scope}`, label, tip: SCOPE_TIPS[scope], checked: scopes[scope], twoClick: true, onToggle: (on) => set(scope, on), onSelect: () => undefined }
  return [{ id: `${kind}-scope-heading`, label: 'Show it in', tip: SCOPE_TIPS.heading, heading: true, onSelect: () => undefined }, row('workspace', 'Workspace'), row('vault', 'Vault')]
}

/** Where "Add to focus ▸" / "Remove from focus ▸" puts rows (YAZ-4460): a focus folder, a new one, or back to the top level. */
export type FocusPlace = string | null | 'top'

/**
 * The flyout of the focus item (YAZ-4460 F4, demo), for the row menu and the tab menu: each focus folder — ✓ on the
 * one that holds the row — then, for rows in focus, "Top level" (✓ when they are there), then "New focus folder…".
 * `current` undefined: the rows are not in focus yet.
 */
export function focusPlaces(folders: readonly { id: string; name: string }[], current: string | null | undefined, to: (place: FocusPlace) => void, kind: 'focus' | 'favorites' = 'focus'): MenuAction[][] {
  // The places are one set: the menu stays open on a pick and the ✓ moves (YAZ-4460 demo). "New … folder…" closes it: its name field opens.
  const group = `${kind}-place`
  const rows = folders.map((f) => ({ id: `${kind}-in-${f.id}`, label: f.name, radio: { group, on: current === f.id }, onSelect: () => to(f.id) }))
  const tab = kind === 'focus' ? 'Focus' : 'Favorites'
  const top = current === undefined ? [] : [{ id: `${kind}-top`, label: 'No folder', tip: `Show it on its own on the ${tab} tab, outside every folder`, radio: { group, on: current === null }, onSelect: () => to('top') }]
  return [...(rows.length > 0 ? [rows] : []), ...(top.length > 0 ? [top] : []), [{ id: `${kind}-new-folder`, label: kind === 'focus' ? 'New focus folder…' : 'New favorite folder…', onSelect: () => to(null) }]]
}

// ---- (2) Clipboard: the file clipboard (YAZ-1674), then the text clipboard ----

/** A counted label's items by kind (YAZ-3293 D23): "1 folder and 2 files", off the targets' `folderPaths`. */
const kindsOf = (t: MenuSectionTargets, paths: readonly string[]) => countKinds(paths.map((path) => ({ kind: t.folderPaths.includes(path) ? 'dir' : 'file' })))

/**
 * Cut / Copy (🔒 D5, YAZ-1674): ONE rule, two verbs — any ROW, file or dir, both lenses; hidden on
 * blank space (there is nothing to clip). Inside a 2+ selection the target is the ORDERED
 * selection and the label counts it by kind ("Cut 1 folder and 2 files", YAZ-3293 D23); else the one row and the bare verb.
 */
const clipVerb = (id: string, verb: string, hint: string, pick: (h: MenuHandlers) => (paths: string[]) => void): Leaf => (t, h) => {
  const paths = t.clipPaths
  if (paths === null) return null
  return { id, label: paths.length >= 2 ? `${verb} ${kindsOf(t, paths)}` : verb, hint, onSelect: () => pick(h)(paths) }
}
const cut = clipVerb('cut', 'Cut', '⌘X', (h) => h.onCut)
const copy = clipVerb('copy', 'Copy', '⌘C', (h) => h.onCopy)

/**
 * Paste (🔒 D5, YAZ-1674): offered wherever "New folder" is, and
 * DISABLED — not hidden — while the clipboard is empty, so the verb is discoverable before the
 * first Cut or Copy. With something clipped the label counts it: "Paste 1 item", "Paste 3 items" — not by kind:
 * main's clip state has no kinds, and a clip of another window holds paths this tree may not (YAZ-3293).
 * Withheld on a SHORTCUT row with Cut and Copy (YAZ-2290 E5): the row is not a file in this folder.
 * And where there is no folder to paste into: blank space under two or more vaults (YAZ-2602 S10).
 */
const paste: Leaf = (t, h) => {
  if (t.removeShortcut !== null || t.targetDir === null) return null
  const clip = t.clip
  if (clip === null) return { id: 'paste', label: 'Paste', hint: '⌘V', disabled: true, onSelect: () => undefined }
  return { id: 'paste', label: `Paste ${countItems(clip.count)}`, hint: '⌘V', onSelect: h.onPaste }
}

/**
 * "Copy N paths" — the whole selection, files and folders (YAZ-1578), in the panel's own order
 * (🔒 D5, YAZ-1337; ⚡ YAZ-1338 appends the paths whose rows are hidden), newline-joined. Null
 * hides it, which is every menu opened outside a 2+ selection. Its own target, never `copyPath`
 * in a list: that one falls back to the vault root on blank space. The failure is REPORTED
 * (`PageContextMenu`'s idiom): a clipboard the OS refused is silent otherwise.
 */
const copyPaths: Leaf = (t, h) => {
  const paths = t.copyPaths
  if (paths === null) return null
  return {
    id: 'copy-paths',
    label: `Copy ${paths.length} paths`,
    icon: createElement(CopyIcon),
    onSelect: () => {
      void navigator.clipboard.writeText(paths.join('\n')).then(
        () => h.onNotice(`Copied ${paths.length} paths`, 'info', 'clipboard'),
        (error: unknown) => h.onNotice(`Can't copy paths: ${errorText(error)}`),
      )
    },
  }
}

/**
 * "Copy path" — the row, or the vault ROOT for blank space (GRO-2273). Every copy confirms
 * through the one notice (YAZ-1341) — this item long predates it, so it also gained the failure
 * report it never had. The hint is App's chord (🔒 D4, YAZ-1338): selection first, open file after. It is the
 * key as it is now — ⌘⇧C unless the user changed it, no hint with "No key" (YAZ-3397 D2, YAZ-3410).
 */
const copyPath: Leaf = (t, h) => {
  const path = t.copyPath
  if (path === null) return null
  return {
    id: 'copy-path',
    label: 'Copy path',
    icon: createElement(CopyIcon),
    hint: keyHint('copyPath', t.hotkeys),
    onSelect: () => {
      void navigator.clipboard.writeText(path).then(
        () => h.onNotice('Copied path', 'info', 'clipboard'),
        (error: unknown) => h.onNotice(`Can't copy path: ${errorText(error)}`),
      )
    },
  }
}

/**
 * "Copy link" (YAZ-6786 D5A) — portable shareable Docs link for the row or vault root, beside "Copy path".
 * The hint is App's `copyLink` chord (`⌥⇧⌘C` unless customized, omitted with "No key").
 */
const copyLink: Leaf = (t, h) => {
  const path = t.copyPath
  if (path === null) return null
  return {
    id: 'copy-link',
    label: 'Copy link',
    icon: createElement(LinkIcon),
    hint: keyHint('copyLink', t.hotkeys),
    onSelect: () => {
      void copyDocsLink({ path }, h.onNotice)
    },
  }
}

// ---- (3) Create: births BESIDE the right-clicked row — they target a DIRECTORY, never the row.
// Three parents, each with a default (YAZ-3085 D1, D3): a click makes the everyday kind, and the
// flyout holds it again with its dated twin — one hover away now, which replaces YAZ-2249
// 🔒 E1's own group. With no directory to target —
// blank space under two or more vaults (YAZ-2602 S10) — there is nothing to create in. ----

/** The icon of what a New row makes (YAZ-5100): the tree's own icon for that kind. */
const kindIcon = (kind: CreateKind): ReactNode => createElement(NewKindIcon, { kind })

const create = (id: string, label: string, kind: CreateKind, pick: (h: MenuHandlers) => () => void): Leaf => (t, h) => (t.targetDir === null ? null : { id, label: unit(t, label), icon: kindIcon(kind), onSelect: pick(h) })

const newPage = create('new-page', 'New page', 'file', (h) => h.onNewPage)

const newFolder = create('new-folder', 'New folder', 'dir', (h) => h.onNewFolder)

const newDatedPage = create('new-dated-page', 'New dated page', 'file', (h) => h.onNewDatedPage)

const newDatedFolder = create('new-dated-folder', 'New dated folder', 'dir', (h) => h.onNewDatedFolder)

// The boards (YAZ-3028 D9): Draw's names (YAZ-1802 D13), in "New drawing ▸"; one dated twin, the drawing's.
const newDrawing = create('new-drawing', 'New Excalidraw drawing', 'drawing', (h) => h.onNewDrawing)

const newDatedDrawing = create('new-dated-drawing', 'New dated Excalidraw drawing', 'drawing', (h) => h.onNewDatedDrawing)

const newDiagram = create('new-diagram', 'New draw.io diagram', 'diagram', (h) => h.onNewDiagram)

/**
 * A create parent (YAZ-3085 D1): its click IS the first leaf of its flyout, so the two can never
 * disagree, and no leaf means no parent — `create`'s null-directory rule reaches it through them.
 */
const createParent = (id: string, label: string, kind: CreateKind, sections: readonly (readonly Leaf[])[]): Item => (t, h) => {
  const children = sections.map((section) => build(section, t, h))
  const first = children.flat()[0]
  if (first === undefined) return null
  return { id, label: unit(t, label), icon: kindIcon(kind), onSelect: first.onSelect, children }
}

/**
 * "New card" (YAZ-5037): after New page and before New drawing, a plain item with no flyout. It opens the name box as
 * New page does (YAZ-5101); the typed name is the card's title, and the file is named after it. Only where the vault makes cards: it uses IDs and its Review is on
 * (`cardDir`). "Card" is no page word: it never goes through the vault's word (`unit`).
 */
const newCard: Leaf = (t, h) => {
  const dir = t.cardDir ?? null
  return t.targetDir === null || dir === null ? null : { id: 'new-card', label: 'New card', icon: kindIcon('card'), tour: 'new-card', onSelect: () => h.onNewCard(dir) }
}

// The order is page, drawing, folder (Yasin, YAZ-3085 D3); the separator in the drawing flyout keeps the two apps apart.
const newPageMenu = createParent('new-page-menu', 'New page', 'file', [[newPage, newDatedPage]])
const newDrawingMenu = createParent('new-drawing-menu', 'New drawing', 'drawing', [[newDrawing, newDatedDrawing], [newDiagram]])
const newFolderMenu = createParent('new-folder-menu', 'New folder', 'dir', [[newFolder, newDatedFolder]])

// ---- (4) This row: acts ON the right-clicked row, so it sits after the Create group ----

/**
 * "Review this folder" (YAZ-2322): a FOLDER row only, either lens — a review session over the
 * pages due inside it, subfolders included. It leads the group: Rename keeps the bottom.
 */
const reviewFolder: Leaf = (t, h) => {
  const dir = t.reviewDir
  if (dir === null) return null
  return { id: 'review-folder', label: 'Review this folder', onSelect: () => h.onReviewFolder(dir) }
}

/**
 * "Review this page" (YAZ-4967, idea 4): a PAGE row that holds a card, either lens — a review session over that
 * page's due cards alone; "Review this card" on a card file (YAZ-5037). Beside "Review this folder"; the caller's null
 * target hides it.
 */
const reviewPage: Leaf = (t, h) => {
  const path = t.reviewPage
  if (path === null) return null
  // A card file's row (YAZ-5037): the same session, over its one card.
  return { id: 'review-page', label: t.reviewCard === true ? 'Review this card' : 'Review this page', onSelect: () => h.onReviewPage(path) }
}

/** Rename — a concrete row only, NEVER blank space: main refuses to rename a window's own vault root (E1b, GRO-2241). */
const rename: Leaf = (t, h) => {
  const path = t.renamePath
  if (path === null) return null
  // The pencil marks every row that changes a name (YAZ-5770).
  return { id: 'rename', label: 'Rename', icon: createElement(PencilIcon), onSelect: () => h.onRename(path) }
}

/**
 * "Change icon ▸" (YAZ-3440 D8; one item): a flyout that says what each choice changes.
 * "This file…" (a folder: "This folder…", a 2+ selection: "These N items…") is the rows' own pick in their vault's
 * `icons.json`; "All .gif files…" (else "All files named Makefile…", "All folders named src…") is the name rule of
 * the settings for every row like it, in every vault, and a selection whose rows want different rules has none.
 * Below a separator, "Reset this file" and "Reset all .gif files" where there is a pick or that rule to remove.
 * Each "…" opens the icon picker. A file or folder row or its selection, never a vault row, a shortcut row (its icon
 * is its page's) or blank space.
 */
const changeIcon: Item = (t, h) => {
  const paths = t.iconPaths
  if (paths === null) return null
  const what = paths.length > 1 ? `these ${paths.length} items` : t.rowKind === 'dir' ? 'this folder' : 'this file'
  const rule = t.iconRule
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
  const choose: MenuAction[] = [
    { id: 'change-icon-pick', label: `${cap(what)}…`, onSelect: () => h.onChangeIcon(paths) },
    ...(rule === null ? [] : [{ id: 'change-icon-rule', label: `${cap(rule.label)}…`, onSelect: () => h.onChangeIconRule(rule) }]),
  ]
  const reset: MenuAction[] = [
    ...(t.iconHasPick ? [{ id: 'reset-icon-pick', label: `Reset ${what}`, onSelect: () => h.onResetIcon(paths) }] : []),
    ...(rule !== null && t.iconRuleSet ? [{ id: 'reset-icon-rule', label: `Reset ${rule.label}`, onSelect: () => h.onResetIconRule(rule) }] : []),
  ]
  return { id: 'change-icon', label: 'Change icon', children: [choose, reset] }
}

/**
 * The favorite toggle (YAZ-1766 D3): ONE state-aware item on every ROW — file or dir, any lens —
 * never on blank space. Inside a 2+ selection it names the whole ordered selection and counts it
 * ("Add 3 to favorites"); `favoriteIsOn` is true only when EVERY path is already a favorite, so a
 * mixed selection reads as Add and the handler adds the missing ones. Sits directly below the
 * focus toggle in the "Open in ▸" group (YAZ-6550): a place-verb beside the OS place-verbs, one hairline above Delete.
 */
const toggleFavorite: Item = (t, h) => {
  const paths = t.favoritePaths
  if (paths === null) return null
  const isOn = t.favoriteIsOn
  const n = paths.length > 1 ? `${paths.length} ` : ''
  // The Favorites tab's own glyph (YAZ-3264 D6).
  const item = { id: 'toggle-favorite', label: isOn ? `Remove ${n}from favorites` : `Add ${n}to favorites`, icon: createElement(HeartIcon), onSelect: () => h.onToggleFavorite(paths, isOn) }
  const into = h.onFavoriteInFolder
  if (into === undefined) return item
  // YAZ-4460 demo: the Focus item's flyout, for the Favorites tab's folders.
  return { ...item, children: [...focusPlaces(t.favoriteFolders ?? [], isOn ? (t.favoriteFolderOf ?? null) : undefined, (to) => into(paths, to), 'favorites'), ...scopeRows('favorites', t.favoriteScopes, paths, h)] }
}

/**
 * "Hide all others" (YAZ-5790) — a FOLDER row of the Files tab: the Files tab shows that folder alone, as the Focus
 * tab's folder item does (YAZ-4460 F8). On the folder already shown alone it reads "Show all". Right after the favorite
 * toggle (Yaseen's place). A VIEW verb: nothing on disk changes, and nothing is saved.
 */
const hideOthers: Leaf = (t, h) => {
  const row = t.hideOthers
  const set = h.onHideOthers
  if (row == null || set === undefined) return null
  const icon = isMenuIconVisible('hideOthers') ? { icon: createElement(IsolateIcon) } : {}
  return row.on ? { id: 'files-show-all', label: 'Show all', ...icon, onSelect: () => set(null) } : { id: 'files-hide-others', label: 'Hide all others', ...icon, onSelect: () => set(row.dir) }
}

/**
 * "Add page shortcut" (YAZ-2290 D2) — a FOLDER row outside a plural selection: pick one
 * note that lives elsewhere, and it also appears in this folder. Under the favorite toggle: the
 * other item that shows a page in a second place.
 */
const addShortcut: Leaf = (t, h) => {
  const dir = t.shortcutDir
  if (dir === null) return null
  return { id: 'add-shortcut', label: unit(t, 'Add page shortcut'), onSelect: () => h.onAddShortcut(dir) }
}

/**
 * "Open by itself" (YAZ-2858 D4) — a VAULT row only, directly above "Open in ▸": the vault alone in
 * its own window, the ⌘O list's item under the same name. A window with one vault has no vault row,
 * so never there; a file row keeps its "Open in new window".
 */
const openAlone: Leaf = (t, h) => {
  const root = t.openAlone
  if (root === null) return null
  return { id: 'open-alone', label: 'Open by itself', onSelect: () => h.onOpenAlone(root) }
}

// ---- (5) Open in ▸: the OS verbs, one parent in a group of its own (D7 amended) ----

/**
 * "Open in new window" — a FILE row (D2, GRO-2168), and a FOLDER row since YAZ-4778 (its folder page); blank space hides it. Out of the "Open in ▸" flyout
 * since YAZ-4470: at the top, in the open group, where a file row of Files or Search shows it at once.
 */
const openInNewWindow: Leaf = (t, h) => {
  const path = t.newWindowPath
  if (path === null) return null
  return {
    id: 'open-window',
    label: 'Open in new window',
    ...(isMenuIconVisible('newWindow') ? { icon: createElement(NewWindowIcon) } : {}),
    onSelect: () => h.onOpenNewWindow(path),
  }
}

/**
 * Open in VS Code (YAZ-963): Reveal's sibling — same target rule (file, folder, or the vault ROOT
 * for blank space), same read-only posture, same passive notice when the row is stale.
 */
const openInVsCode: Leaf = (t, h) => {
  const path = t.openVsCodePath
  if (path === null) return null
  return { id: 'open-vscode', label: 'VS Code', onSelect: () => h.onOpenVsCode(path) }
}

/** Open in ▸ Default app (YAZ-1577): the third OS verb, directly below VS Code — same target rule, same posture. */
const openInDefault: Leaf = (t, h) => {
  const path = t.openDefaultPath
  if (path === null) return null
  return { id: 'open-default', label: 'Default app', onSelect: () => h.onOpenDefault(path) }
}

/**
 * Reveal in Finder (GRO-2274): available on every row type AND on blank space, where it reveals
 * the vault root — the same target Copy path uses. A read-only utility; inside the flyout it sits
 * alone below a separator (D7 amended) — it shows the row rather than opening it.
 */
const revealInFinder: Leaf = (t, h) => {
  const path = t.revealPath
  if (path === null) return null
  return { id: 'reveal', label: 'Reveal in Finder', onSelect: () => h.onReveal(path) }
}

/**
 * "Open in ▸" (D7 amended, YAZ-1674): the OS verbs collapse into one parent so the top level reads
 * as verbs about the ROW; it stands in its OWN group between the this-row items and Delete. The
 * flyout keeps every child's own gate — VS Code, Default app and Reveal share the root-on-blank-space
 * rule — and a separator (a second section) sets Reveal apart from the two "open" verbs. New window
 * left it for the open group (YAZ-4470). No child at all → no parent: an empty flyout is a lie.
 */
const openIn: Item = (t, h) => {
  const children = [build([openInVsCode, openInDefault], t, h), build([revealInFinder], t, h)]
  if (children.every((section) => section.length === 0)) return null
  return { id: 'open-in', label: 'Open in', children }
}

// ---- (6) Delete: LAST, alone (GRO-2272 `C1a-`, LOCKED) ----

/**
 * Rename and Delete render LAST (GRO-2272 `C1a-`, LOCKED): VS Code's Explorer puts both at the
 * bottom, and destructive-last is safer on its own merits — Delete used to sit directly under
 * Rename, which is the misclick pair that matters most; 🔒 D7 now puts a whole group ("Open in ▸")
 * and two separators between them.
 * Delete opens the confirm sheet; it must NEVER delete directly. Null on blank space: no target,
 * and main refuses the vault root anyway. Inside a 2+ selection it takes the whole ordered selection
 * and counts it by kind — "Delete 2 files" (YAZ-3272 D21, S70; YAZ-3293 D23), as Cut does; else the one row and the bare verb.
 */
const del: Leaf = (t, h) => {
  const paths = t.deletePaths
  if (paths === null) return null
  return { id: 'delete', label: paths.length >= 2 ? `Delete ${kindsOf(t, paths)}` : 'Delete', danger: true, onSelect: () => h.onDelete(paths) }
}

/**
 * "Info" (YAZ-3028 D11, Draw's 🔒 YAZ-1835 D6): ONE drawing or diagram row — never a page, a folder,
 * blank space or a multi-select — directly above Delete, in its group. A read-only item.
 */
const info: Leaf = (t, h) => {
  const path = t.infoPath
  if (path === null) return null
  return { id: 'info', label: 'Info', onSelect: () => h.onInfo(path) }
}

/**
 * "Share" (YAZ-3040, Draw's YAZ-1799 D6): Info's gate — one drawing or diagram row (Draw's 🔒 YAZ-1802
 * D11) — at the top of the Delete group, above "Version history".
 */
const share: Leaf = (t, h) => {
  const path = t.infoPath
  if (path === null) return null
  return { id: 'share', label: 'Share', onSelect: () => h.onShare(path) }
}

/** "Version history" (YAZ-1897 D4, YAZ-3039): Info's gate too — a draw.io diagram has pictures and Restore (Draw's 🔒 YAZ-1802 D10) — just above Info. */
const history: Leaf = (t, h) => {
  const path = t.infoPath
  if (path === null) return null
  return { id: 'history', label: 'Version history', onSelect: () => h.onHistory(path) }
}

/**
 * "Remove shortcut" (YAZ-2290 E5) stands where Delete would on a SHORTCUT row: the page stops
 * appearing in this folder and stays where it lives — the only place it can be deleted from. Not
 * `danger`, and no confirm: nothing is destroyed.
 */
const removeShortcut: Leaf = (t, h) => {
  const row = t.removeShortcut
  if (row === null) return null
  return { id: 'remove-shortcut', label: 'Remove shortcut', onSelect: () => h.onRemoveShortcut(row.path, row.dir) }
}

/**
 * "Remove from this window" (YAZ-2602 D7) stands where Delete would on a VAULT row: the vault
 * leaves the window with its tabs, and nothing on disk changes — so not `danger`, and no confirm.
 * A window with one vault has no vault row, and so no such item (S51).
 */
const removeVault: Leaf = (t, h) => {
  const root = t.removeVault
  if (root === null) return null
  return { id: 'remove-vault', label: 'Remove from this window', onSelect: () => h.onRemoveVault(root) }
}

/**
 * "Add vault to this window ▸" (YAZ-2602 D2): blank space only, where it closes the menu — under
 * "Open in ▸", the root's other parent, and alone once blank space is no one vault's (S10). The
 * flyout lists the known vaults that are not in this window, in the caller's order, then "Open
 * folder…" in its own section — so with no vault to list the parent still has a child.
 */
const addVault: Item = (t, h) => {
  const vaults = t.addVaults
  if (vaults === null) return null
  return {
    id: 'add-vault',
    label: 'Add vault to this window',
    children: [
      vaults.map((vault) => ({ id: `add-vault-${vault.path}`, label: vault.name, onSelect: () => h.onAddVault(vault.path) })),
      [{ id: 'add-vault-pick', label: 'Open folder…', onSelect: h.onPickVault }],
    ],
  }
}

// A row of "Recently closed" on the new tab page (YAZ-3487 D14): its own group, first.
const forgetClosed: Leaf = (t, h) => {
  const path = t.forgetClosed
  return path === null ? null : { id: 'forget-closed', label: 'Remove from Recently closed', onSelect: () => h.onForgetClosed(path) }
}
const clearClosed: Leaf = (t, h) => (t.forgetClosed === null ? null : { id: 'clear-closed', label: 'Clear Recently closed', onSelect: () => h.onClearClosed() })

const CLOSED_GROUP: readonly Item[] = [forgetClosed, clearClosed]
const OPEN_GROUP: readonly Item[] = [showInSidebar, open, openInNewTabs, openInNewWindow]
const CLIPBOARD_GROUP: readonly Item[] = [cut, copy, paste, copyPaths, copyPath, copyLink]
const CREATE_GROUP: readonly Item[] = [newPageMenu, newCard, newDrawingMenu, newFolderMenu]
const ROW_GROUP: readonly Item[] = [reviewFolder, reviewPage, rename, changeIcon]
const OPEN_IN_GROUP: readonly Item[] = [focus, toggleFavorite, hideOthers, addShortcut, openAlone, openIn, addVault]
const DELETE_GROUP: readonly Item[] = [share, history, info, del, removeShortcut, removeVault]

/** Runs a group's rules and keeps the items they offered — the root's groups and a flyout's leaves alike. */
const build = <T extends MenuItem>(group: readonly ((t: MenuSectionTargets, h: MenuHandlers) => T | null)[], t: MenuSectionTargets, h: MenuHandlers): T[] =>
  group.map((rule) => rule(t, h)).filter((item): item is T => item !== null)

/** The words of the card skill's own rows (YAZ-5108, YAZ-5109): one place, for the menu and its tests. */
export const CARD_SKILL_MENU = {
  copyPath: 'Copy path',
  prompt: 'Copy prompt for your agent',
  duplicate: (vault: string) => `Duplicate into ${vault}…`,
  hide: 'Hide card skill',
} as const

/**
 * The card skill's row (YAZ-5108; decisions 4 and 5, suggestion 19): the app's own vault, read only, so none of a
 * vault's rows (Rename, Remove from this window, Open by itself, New …, Paste). Three groups: Copy path, Copy prompt for
 * your agent · Duplicate into <vault>… · Hide card skill. The prompt is `cardSkillPrompt`, the sentence with the path
 * of the skill the vault uses (its own `Card skill` when it has one, `cardSkillFolder`); the menu pins it at the right-click.
 */
function cardSkillSections(root: string, t: MenuSectionTargets, h: MenuHandlers): MenuSection[] {
  const copy = copyPath({ ...t, copyPath: root }, h)!
  const prompt = t.cardSkillPrompt
  const into = t.cardSkillInto
  const copyPrompt: MenuAction | null =
    prompt == null
      ? null
      : {
          id: 'copy-card-skill-prompt',
          label: CARD_SKILL_MENU.prompt,
          onSelect: () => {
            void navigator.clipboard.writeText(prompt).then(
              () => h.onNotice('Copied the prompt for your agent', 'info', 'clipboard'),
              (error: unknown) => h.onNotice(`Can't copy the prompt: ${errorText(error)}`),
            )
          },
        }
  const duplicate: MenuAction | null = into == null || h.onDuplicateCardSkill === undefined ? null : { id: 'duplicate-card-skill', label: CARD_SKILL_MENU.duplicate(into.name), onSelect: () => h.onDuplicateCardSkill?.(into.root) }
  const hide: MenuAction | null = h.onHideCardSkill === undefined ? null : { id: 'hide-card-skill', label: CARD_SKILL_MENU.hide, onSelect: () => h.onHideCardSkill?.() }
  const some = (...items: (MenuAction | null)[]): MenuAction[] => items.filter((item): item is MenuAction => item !== null)
  return [some(copy, copyPrompt), some(duplicate), some(hide)]
}

/** The six groups of 🔒 D7 (as amended), in order, every null item dropped. An empty group is the component's to skip. */
export function buildMenuSections(targets: MenuSectionTargets, handlers: MenuHandlers): MenuSection[] {
  if (targets.cardSkill != null) return cardSkillSections(targets.cardSkill, targets, handlers)
  // A row of "Recently closed" (YAZ-3487 D14) adds its own group in front; every other menu keeps its six.
  return [...(targets.forgetClosed === null ? [] : [CLOSED_GROUP]), OPEN_GROUP, CLIPBOARD_GROUP, CREATE_GROUP, ROW_GROUP, OPEN_IN_GROUP, DELETE_GROUP].map((group) => build(group, targets, handlers))
}
