import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import type { OnListFold } from './listFold'
import { createPortal } from 'react-dom'
import { MAX_VAULT_NAME, cleanVaultName, rootOfPath, type Session } from '@shared/types'
import { api } from '../api'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { isFolderPath, pageLabel, type PathTitles } from '../lib/pageLabel'
import { storage } from '../lib/storage'
import { TextField } from '../views/view/TextField'
import { ContextMenu } from './ContextMenu'
import { FileIcon, NameEnding } from './FileIcon'
import { PencilIcon } from '../views/view/icons'
import type { MenuSection } from './menuSections'

/** The help line of an empty Sessions tab (YAZ-3147 S37). */
export const NO_SESSIONS_HELP = 'Save your open tabs as a session. Restore them later in one click.'

/**
 * A rename asks for two clicks ON THE NAME, at most this far apart (ms) — tighter than the Mac's own
 * double-click time, so two quick clicks to fold and unfold a row do not rename it (Yaseen, guided test).
 */
export const RENAME_CLICK_GAP_MS = 300

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const failed = (what: string) => (err: unknown): void => console.error(`[sessions] ${what} failed:`, err)

interface SessionListProps {
  /** The names of the pages (YAZ-2420 D14): a tab row with no display name shows its page's name, as the tab strip does. */
  titles: PathTitles
  /** A click on a tab row (S33): App's `openCurrent`, as a click on a tree row — the preview tab. */
  onOpenFile: (path: string) => void
  /** "Restore session" (D3): App adds the session's tabs to this window. */
  onRestore: (id: string) => void
  /** "Save open tabs" (D5): App saves this window's tabs as a new session. Absent in a Files window (YAZ-3357 D8), which has no tabs: no button. */
  onSave?: () => void
  /** "Update with open tabs" (S28): App saves this window's tabs into the session. Absent in a Files window: no menu item. */
  onUpdate?: (id: string) => void
  /** A save just made this session (D5, S1): its row opens its name field, with the name selected, once it is in the list. */
  renameRequest: string | null
  /** The request was acted on: it must not open the field again. */
  onRenameConsumed: () => void
  /** The rows' fold, for the expand-all button (YAZ-3511 D19). */
  onFold?: OnListFold
}

type Menu = { x: number; y: number; id: string; tab: number | null }

/**
 * The Sessions tab (YAZ-3147 D4, D6): the saved sessions, last used first as main keeps them. A bar
 * counts them and saves the open tabs. A session row folds and unfolds on a click, and its name
 * becomes a field on two quick clicks on the name (RENAME_CLICK_GAP_MS). Each row has its menu; a tab row opens its page.
 * It reads the sessions from the cache, which answers the same array until they change, so the list
 * renders again only then (and for its own folds, menus and field).
 * Memo: App draws again on each app-state broadcast; the list draws only when its own props or the sessions change.
 */
export const SessionList = memo(function SessionList({ titles, onOpenFile, onRestore, onSave, onUpdate, renameRequest, onRenameConsumed, onFold }: SessionListProps) {
  const sessions = useSyncExternalStore(storage.subscribe, storage.getSessions)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const [renaming, setRenaming] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [deleting, setDeleting] = useState<Session | null>(null)
  // The new session reaches the cache with main's broadcast, which can come after the save's answer: the field opens when its row is there.
  useEffect(() => {
    if (renameRequest === null || !sessions.some((s) => s.id === renameRequest)) return
    setRenaming(renameRequest)
    onRenameConsumed()
  }, [renameRequest, sessions, onRenameConsumed])

  // The rows' fold for the expand-all button (YAZ-3511 D19): a row of a session that is gone counts for nothing.
  useEffect(() => {
    if (onFold === undefined) return
    const ids = sessions.map((s) => s.id)
    onFold({ open: ids.some((id) => open.has(id)), any: ids.length > 0, setAll: (all) => setOpen(all ? new Set(ids) : new Set()) })
  }, [onFold, sessions, open])
  useEffect(() => (onFold === undefined ? undefined : () => onFold(null)), [onFold])

  const toggle = useCallback((id: string) => setOpen((was) => {
    const next = new Set(was)
    if (!next.delete(id)) next.add(id)
    return next
  }), [])
  const openMenu = useCallback((e: MouseEvent, id: string, tab: number | null) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, id, tab })
  }, [])
  const rename = useCallback((id: string, name: string) => {
    void api.window.renameSession(id, name).catch(failed('rename'))
  }, [])
  const endRename = useCallback(() => setRenaming(null), [])

  const target = menu === null ? undefined : sessions.find((s) => s.id === menu.id)
  const sections = (session: Session, tab: number | null): MenuSection[] =>
    tab === null
      ? [
          [
            { id: 'restore-session', label: 'Restore session', onSelect: () => onRestore(session.id) },
            ...(onUpdate === undefined ? [] : [{ id: 'update-session', label: 'Update with open tabs', onSelect: () => onUpdate(session.id) }]),
            { id: 'rename-session', label: 'Rename', icon: <PencilIcon />, onSelect: () => setRenaming(session.id) },
          ],
          [{ id: 'delete-session', label: 'Delete session', danger: true, onSelect: () => setDeleting(session) }],
        ]
      : [[{
          id: 'remove-from-session',
          label: 'Remove from session',
          // The tab leaves the saved copy only (S30): the file and the open tabs do not change.
          onSelect: () => void api.window.setSessionTabs(session.id, session.tabs.filter((_, i) => i !== tab)).catch(failed('remove from session')),
        }]]

  return (
    <>
      <div className="sidebar__focus-bar">
        <span>{sessions.length === 0 ? 'No sessions' : count(sessions.length, 'session', 'sessions')}</span>
        {onSave !== undefined && (
          <button type="button" className="sidebar__focus-clear" onClick={onSave}>
            Save open tabs
          </button>
        )}
      </div>
      {sessions.length === 0 && <p className="sidebar__msg">{NO_SESSIONS_HELP}</p>}
      {sessions.length > 0 && (
        // A plain list, not a `tree`: the sidebar's arrow keys walk file rows only, so the rows are buttons that Tab reaches.
        <ul className="tree" aria-label="Sessions">
          {sessions.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              open={open.has(session.id)}
              renaming={renaming === session.id}
              titles={titles}
              onToggle={toggle}
              onStartRename={setRenaming}
              onRename={rename}
              onEndRename={endRename}
              onMenu={openMenu}
              onOpenFile={onOpenFile}
            />
          ))}
        </ul>
      )}
      {/* On the page, not in the list (YAZ-3389): the list zooms with the sidebar zoom, and a menu or a sheet never does. */}
      {createPortal(
        <>
          {menu !== null && target !== undefined && <ContextMenu x={menu.x} y={menu.y} sections={sections(target, menu.tab)} onClose={() => setMenu(null)} />}
          {deleting !== null && (
            <ConfirmSheet
              labelId="confirm-delete-session-text"
              text={
                <>
                  <strong>Delete &quot;{deleting.name}&quot;?</strong>
                  <br />
                  Your files and open tabs do not change.
                </>
              }
              confirmLabel="Delete"
              danger
              onConfirm={() => {
                setDeleting(null)
                void api.window.removeSession(deleting.id).catch(failed('delete'))
              }}
              onCancel={() => setDeleting(null)}
            />
          )}
        </>,
        document.body,
      )}
    </>
  )
})

interface SessionRowProps {
  session: Session
  open: boolean
  renaming: boolean
  titles: PathTitles
  onToggle: (id: string) => void
  onStartRename: (id: string) => void
  onRename: (id: string, name: string) => void
  onEndRename: () => void
  onMenu: (e: MouseEvent, id: string, tab: number | null) => void
  onOpenFile: (path: string) => void
}

/** One session and, unfolded, its tabs (D6). Memo: a fold, a menu or a field of another row does not render it again. */
const SessionRow = memo(function SessionRow({ session, open, renaming, titles, onToggle, onStartRename, onRename, onEndRename, onMenu, onOpenFile }: SessionRowProps) {
  const { id, name, tabs, roots } = session
  // When the last click on this row's name landed; a second one inside RENAME_CLICK_GAP_MS renames.
  const lastNameClick = useRef(-Infinity)
  const click = (e: MouseEvent) => {
    onToggle(id)
    if ((e.target as Element).closest('.tree__label') === null) return
    const at = performance.now()
    if (e.detail >= 2 && at - lastNameClick.current <= RENAME_CLICK_GAP_MS) onStartRename(id)
    lastNameClick.current = at
  }
  return (
    <li>
      {renaming ? (
        // The name field (S11–S15): the name selected; Return saves, Esc keeps the name, a blank name is refused, a long one is cut at 80.
        <div className="create-inline" style={{ paddingLeft: 8 }}>
          <TextField className="create-inline__input" value={name} aria-label="Session name" autoFocus selectOnMount maxLength={MAX_VAULT_NAME} normalize={cleanVaultName} onCommit={(next) => onRename(id, next)} onDone={onEndRename} />
        </div>
      ) : (
        <button type="button" className="tree__row" aria-expanded={open} onClick={click} onContextMenu={(e) => onMenu(e, id, null)}>
          <span className={`tree__chevron${open ? ' tree__chevron--open' : ''}`} />
          <span className="tree__label">{name}</span>
          <span className="tree__count">{count(tabs.length, 'tab', 'tabs')}</span>
        </button>
      )}
      {open && tabs.length > 0 && (
        <ul className="tree">
          {tabs.map((tab, i) => {
            const vault = rootOfPath(roots, tab.path)
            return (
              // A session may hold two copies of one page: the place in the list is the key.
              <li key={i}>
                <button type="button" className="tree__row" style={{ paddingLeft: 36 }} title={tab.path} onClick={() => onOpenFile(tab.path)} onContextMenu={(e) => onMenu(e, id, i)}>
                  {/* File/folder icon matches the sidebar tree; board extension shows only when File icons are Off (YAZ-6779 W3). */}
                  <span className="tree__label">
                    <FileIcon path={tab.path} folder={isFolderPath(vault, tab.path)} />
                    {tab.name ?? pageLabel(tab.path, false, titles)}
                    {tab.name === undefined && <NameEnding path={tab.path} />}
                  </span>
                  {vault !== null && <span className="tree__vault">{storage.vaultName(vault)}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
})
