import { isSupportedFile } from '@shared/fileKind'
import { landOnInlineDrawing } from '../editor/drawing/inlineDrawingLand'
import { copyDocsLink } from '../lib/copyDocsLink'
import { copyText } from '../lib/copyText'
import { resolveInlineCopyPath } from '../lib/inlinePath'
import { osVerbs } from '../lib/osVerbs'
import { ContextMenu } from '../sidebar/ContextMenu'
import { CopyIcon, DuplicateTabIcon, EyeIcon, HeartIcon, LinkIcon, NewWindowIcon, PencilIcon, ShowInSidebarIcon } from '../views/view/icons'
import { isMenuIconVisible, useMenuIcons } from '../views/view/menuIconsStore'
import { focusPlaces, scopeGroup, type MenuAction, type MenuSection } from '../sidebar/menuSections'
import type { ListState } from '../lists/useVaultListsHere'
import { useUnit } from '../vault/unitWord'

/** An open tab menu: where it stands, the tab it is about, and that tab's review state as it was when the menu opened. */
export interface TabMenuAt {
  x: number
  y: number
  /** The tab's own id (YAZ-2940 D1): a copy's menu is about that copy. */
  id: string
  /** The page it shows: every file action of the menu takes this. */
  path: string
  /** The tab has a display name (YAZ-2949 D3): offers "Reset to page name". */
  named: boolean
  /** 0-based index when this tab shows an inline Excalidraw drawing inside `path` (YAZ-6468). */
  inlineDrawing?: number
  /**
   * Whether the page is in Focus and in Favorites (YAZ-3264 D2), read when the menu opened (S14).
   * Absent or null hides both items: a page in no vault of the window, or one whose lists are not read yet (S7, S8).
   */
  lists?: ListState | null
}

/** One other open window that can take this tab (YAZ-3091 D2): its id for main, and its row text (D7). */
export interface MoveTarget {
  id: string
  label: string
}

export interface TabMenuProps {
  menu: TabMenuAt
  /** The tab as the menu's notices name it. */
  label: string
  onClose: () => void
  /** Context-menu equivalent of dragging this tab into the right panel: "Move to ▸ Right panel" (YAZ-3091 D3). */
  onMoveToRight?: (path: string) => void
  /** The other windows that show this page's vault (YAZ-3091 D2), read only while the menu is open: the top of "Move to ▸". */
  moveTargets?: readonly MoveTarget[]
  /** "Move to ▸ <window>" (YAZ-3091 D1): the tab goes to the open window `to` — the page by path, and only this tab (by id) closes here. */
  onMoveToWindow?: (to: string, path: string, id: string) => void
  /** A window row under the pointer or the keyboard lights up that window (YAZ-3091 D8); `null` puts it out. */
  onHighlightWindow?: (to: string | null) => void
  /** "Move to new window" (YAZ-2933): the tab leaves for a window of its own — the page by path, and only this tab (by id) closes here (YAZ-2940 S16). */
  onMoveToNewWindow?: (path: string, id: string) => void
  /** "Duplicate tab" (YAZ-2940 D5): a copy of this tab, by id, opens right after it in this window. */
  onDuplicate?: (id: string) => void
  /** "Set display name" (YAZ-2949 D3, D4): the tab's name turns into a field where it was right-clicked. */
  onRename?: (id: string) => void
  /** "Reset to page name" (YAZ-2949 D3): the tab shows its page's own name again. */
  onResetName?: (id: string) => void
  /** Reveal this exact tab in the sidebar without activating it. */
  onShowInSidebar?: (path: string) => void
  /** "Show in page" for an inline drawing tab (YAZ-6468): opens the parent page after landing on the drawing. */
  onShowInPage?: (path: string, index: number) => void
  /** "Rename file" (YAZ-4248): the file shows in the sidebar, as "Show in sidebar" does, and its own rename starts there. */
  onRenameFile?: (path: string) => void
  /** "Add to focus" / "Remove from focus" (YAZ-3264 D2): App's lists (D1), with the state the menu read. No jump to the Focus tab (D3). */
  onToggleFocus?: (paths: string[], isOn: boolean) => void
  /** "Add to favorites" / "Remove from favorites" (YAZ-3264 D2), as `onToggleFocus`. */
  onToggleFavorite?: (paths: string[], isOn: boolean) => void
  /** Where a failed OS action says so (YAZ-963) — App's passive notice. */
  onNotice?: (message: string) => void
  /** Items before the menu's own groups, and after them (YAZ-3343, the tab board's cards: "Go to tab", "Close tab"). */
  leading?: MenuAction[]
  trailing?: MenuAction[]
}

/**
 * A tab's right-click menu, in ONE place (YAZ-2648): the strip's tabs and the board's pages are
 * the same open files, so they offer the same items — the sidebar row's Copy path (YAZ-922) and
 * its OS actions (YAZ-963: Reveal in Finder, Open in VS Code), Show in sidebar, the move to a
 * new window (YAZ-2933), "Duplicate tab" (YAZ-2940) and "Move to ▸" another window or the right panel (YAZ-3091), the tab's
 * display name (YAZ-2949), the review toggle (YAZ-2322), and Focus and Favorites (YAZ-3264). Drawn as data by the sidebar's own
 * `ContextMenu` (YAZ-2949 D6), so its groups have the same lines as every other menu of the app.
 */
export function TabMenu({ menu, label, onClose, onMoveToRight, moveTargets = [], onMoveToWindow, onHighlightWindow, onMoveToNewWindow, onDuplicate, onRename, onResetName, onShowInSidebar, onShowInPage, onRenameFile, onToggleFocus, onToggleFavorite, onNotice, leading = [], trailing = [] }: TabMenuProps) {
  useMenuIcons()
  const unit = useUnit()
  /** The menu's OS actions (YAZ-963): the sidebar's verbs and notices (`lib/osVerbs.ts`), a stale tab named by its label. */
  const os = osVerbs((message) => onNotice?.(message), () => label)
  // "Move to ▸" (YAZ-3091 D3): the other windows, a line, then "Right panel". An empty group is left out, and with no group there is no item.
  const moveTo: MenuAction[][] = [
    onMoveToWindow === undefined ? [] : moveTargets.map((t) => ({ id: `move-window:${t.id}`, label: t.label, onSelect: () => onMoveToWindow(t.id, menu.path, menu.id), onPreview: (on: boolean) => onHighlightWindow?.(on ? t.id : null) })),
    onMoveToRight === undefined ? [] : [{ id: 'move-right', label: 'Right panel', onSelect: () => onMoveToRight(menu.path) }],
  ].filter((group) => group.length > 0)
  // Four groups (YAZ-2949 D6), in this order: the tab's place · find the file · this tab
  // and its page · outside the app. `ContextMenu` skips an empty group and closes the menu after each item.
  // The two list toggles (YAZ-3264 D2) stand where the sidebar's file menu has them: focus right above
  // favorites at the top of the last group (YAZ-6550), each with its sidebar tab's glyph (D6). Each acts on the state the menu read (S14).
  const lists = menu.lists ?? null
  /** The flyouts' last group (YAZ-4460 demo): "Workspace" and "Vault", each a ✓ toggle of that list, as in the sidebar's menu. */
  const tabScopeRows = (kind: 'focus' | 'favorites') => {
    const scopes = lists?.scopes?.[kind]
    const set = lists?.setScope
    if (scopes === undefined || set === undefined) return []
    return [scopeGroup(kind, scopes, (scope, on) => set(kind, [menu.path], scope, on))]
  }
  const inlineDrawingIndex = menu.inlineDrawing
  const sections: MenuSection[] = [
    leading,
    [
      ...(onMoveToNewWindow === undefined ? [] : [{ id: 'new-window', label: 'Move to new window', ...(isMenuIconVisible('newWindow') ? { icon: <NewWindowIcon /> } : {}), onSelect: () => onMoveToNewWindow(menu.path, menu.id) }]),
      // Right after "Move to new window" (YAZ-2940 D5).
      ...(onDuplicate === undefined ? [] : [{ id: 'duplicate', label: 'Duplicate tab', ...(isMenuIconVisible('duplicateTab') ? { icon: <DuplicateTabIcon /> } : {}), onSelect: () => onDuplicate(menu.id) }]),
      ...(moveTo.length === 0 ? [] : [{ id: 'move-to', label: 'Move to', children: moveTo }]),
    ],
    [
      ...(inlineDrawingIndex === undefined
        ? []
        : [
            {
              id: 'show-in-page',
              label: unit('Show in page'),
              onSelect: () => {
                landOnInlineDrawing(menu.path, inlineDrawingIndex)
                onShowInPage?.(menu.path, inlineDrawingIndex)
              },
            },
          ]),
      { id: 'show-in-sidebar', label: 'Show in sidebar', ...(isMenuIconVisible('showInSidebar') ? { icon: <ShowInSidebarIcon /> } : {}), onSelect: () => onShowInSidebar?.(menu.path) },
      {
        id: 'copy-path',
        label: 'Copy path',
        icon: <CopyIcon />,
        onSelect: () => {
          if (inlineDrawingIndex !== undefined) {
            void resolveInlineCopyPath({ kind: 'drawing', page: menu.path, index: inlineDrawingIndex }).then((resolved) => {
              copyText(resolved, 'path', (message) => onNotice?.(message))
            })
            return
          }
          copyText(menu.path, 'path', (message) => onNotice?.(message))
        },
      },
      {
        id: 'copy-link',
        label: 'Copy link',
        icon: <LinkIcon />,
        onSelect: () => {
          void copyDocsLink(
            { path: menu.path, ...(inlineDrawingIndex !== undefined ? { drawingIndex: inlineDrawingIndex } : {}) },
            (message) => onNotice?.(message),
          )
        },
      },
    ],
    [
      // Never "Rename": that word renames on disk in the file menu (YAZ-2949 D3, the vault menu's words).
      ...(onRename === undefined ? [] : [{ id: 'rename', label: 'Set display name', onSelect: () => onRename(menu.id) }]),
      ...(menu.named && onResetName !== undefined ? [{ id: 'reset-name', label: unit('Reset to page name'), onSelect: () => onResetName(menu.id) }] : []),
    ],
    // "Rename file" (YAZ-4248), a group of its own after the tab's name, so the file's name and the tab's are apart.
    // Omitted for inline drawing tabs (YAZ-6468: would rename the parent Markdown page unexpectedly); grey on a tab that shows no file.
    onRenameFile === undefined || inlineDrawingIndex !== undefined ? [] : [{ id: 'rename-file', label: 'Rename file', icon: <PencilIcon />, disabled: !isSupportedFile(menu.path), onSelect: () => onRenameFile(menu.path) }],
    [
      ...(lists === null || onToggleFocus === undefined
        ? []
        : [
            {
              id: 'focus',
              label: lists.focus ? 'Remove from focus' : 'Add to focus',
              icon: <EyeIcon />,
              onSelect: () => onToggleFocus([menu.path], lists.focus),
              // YAZ-4460 F4: the focus folders, as the sidebar row's menu has them — in focus too, to move the page; a click still adds or removes.
              ...(lists.intoFolder === undefined ? {} : { children: [...focusPlaces(lists.folders ?? [], lists.focus ? (lists.folderId ?? null) : undefined, (to) => lists.intoFolder?.([menu.path], to)), ...tabScopeRows('focus')] }),
            },
          ]),
      ...(lists === null || onToggleFavorite === undefined
        ? []
        : [
            {
              id: 'toggle-favorite',
              label: lists.favorite ? 'Remove from favorites' : 'Add to favorites',
              icon: <HeartIcon />,
              onSelect: () => onToggleFavorite([menu.path], lists.favorite),
              // YAZ-4460 demo: the Favorites tab's folders, then "Workspace" / "Vault", as the sidebar row's menu has them.
              ...(lists.intoFavoriteFolder === undefined ? {} : { children: [...focusPlaces(lists.favoriteFolders ?? [], lists.favorite ? (lists.favoriteFolderId ?? null) : undefined, (to) => lists.intoFavoriteFolder?.([menu.path], to), 'favorites'), ...tabScopeRows('favorites')] }),
            },
          ]),
      { id: 'reveal', label: 'Reveal in Finder', onSelect: () => os.reveal(menu.path) },
      { id: 'open-vscode', label: 'Open in VS Code', onSelect: () => os.openVsCode(menu.path) },
    ],
  ]
  return <ContextMenu x={menu.x} y={menu.y} sections={[...sections, trailing]} onClose={onClose} />
}
