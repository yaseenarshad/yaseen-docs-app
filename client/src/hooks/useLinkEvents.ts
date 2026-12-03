import { useEffect } from 'react'
import type { DocsLinkRecoveryRequest, OpenFileLanding } from '@shared/links'
import type { FilesAction, InboxCarry, MovedTab, TabAction, TabRef, VaultAppSidebarStart } from '@shared/types'
import { api } from '../api'

interface UseLinkEventsOptions {
  /** A yaseendocs:// link resolved to this window: open `path` (guaranteed inside this window's root). */
  onOpenFile: (path: string) => void
  /** A structured deep link resolved to this window (folder page, card, inline drawing, line; YAZ-6786). */
  onOpenLanding?: (landing: OpenFileLanding) => void
  /** A Docs link's item or vault was missing locally: show actionable Sync / Folder recovery sheet (YAZ-6786 D2). */
  onRecovery?: (req: DocsLinkRecoveryRequest) => void
  /** A link could not be opened: show `message` unobtrusively (never a dialog). */
  onNotice: (message: string) => void
  /** Another window moved a tab here (YAZ-3091 D1, D5): its page, with its name and page view when it has them. */
  onTakeTab: (tab: MovedTab) => void
  /** Another window's tab board picked a tab of this window (YAZ-3343 D3): make copy `ref.copy` of `ref.path` active. Main raised the window already. */
  onFocusTab?: (ref: TabRef) => void
  /** Another window's tab board closed tabs of this window (YAZ-3343 D3, D10): close them here, as ⌘W does. */
  onCloseTabs?: (refs: TabRef[]) => void
  /** Another window's tab board dropped this window's tab `ref` in the frame of window `to` (YAZ-3343 D13): save it, send it with `window.moveTo`, close it here. */
  onSendTab?: (req: { to: string; ref: TabRef; at?: number; background?: true }) => void
  /** A tab board's vault chip picked this EMPTY window's vaults (YAZ-3343 D22): show them, if it still has no tab. */
  onSetRoots?: (roots: string[]) => void
  /** A tab board of another window asked this one to move its tab `ref` to a new window, quietly (YAZ-3343). */
  onPopOutTab?: (ref: TabRef) => void
  /** A tab board asked this window to add `vault`, then take the tab `ref` of window `from` (YAZ-3808 6B). */
  onAddVaultAndTake?: (req: { vault: string; from: string; ref: TabRef }) => void
  /** Another window's board highlights this window's tab `ref`, or `null` (YAZ-3343): the strip lights it. */
  onHighlightTab?: (ref: TabRef | null) => void
  /** Another window's board asks a tab action of this window's tab (YAZ-3343): run it here. */
  onTabAction?: (req: { ref: TabRef; action: TabAction }) => void
  /** A Files window asked this window to act (YAZ-3357 D2): run the matching callback here. Main raised the window by the action's rule. */
  onOpenFromFiles?: (action: FilesAction) => void
  /** Another window's Inbox moved here, or a new window opened on one (YAZ-5054): open it, or go to the one open. */
  onTakeInbox?: (carry: InboxCarry) => void
  /** A macOS Vault App launcher opened a vault with a target view (YAZ-5967, YAZ-6375): Cards Inbox or Today's Daily Page. */
  onOpenTarget?: (req: { root: string; target: 'inbox' | 'today' }) => void
  /** A macOS Vault App or Workspace App opened a window with a Start View (YAZ-6682). */
  onSidebarStart?: (req: { root?: string; sidebarStart: VaultAppSidebarStart }) => void
}

/**
 * Deep-link pushes from the main process (E1, GRO-2171); main routes each link to the best window. A tab moved from
 * another window comes the same way (YAZ-3091 D1), and so do the tab board's requests from other windows (YAZ-3343
 * D3, D13). Every listener is on BEFORE `link.ready`: main sends what it held at that call, and a push with no
 * listener is lost. The board's seven are optional: a window without them hears nothing of the board.
 */
export function useLinkEvents({ onOpenFile, onOpenLanding, onRecovery, onNotice, onTakeTab, onFocusTab, onCloseTabs, onSendTab, onSetRoots, onPopOutTab, onAddVaultAndTake, onHighlightTab, onTabAction, onOpenFromFiles, onTakeInbox, onOpenTarget, onSidebarStart }: UseLinkEventsOptions): void {
  useEffect(() => {
    const offs = [
      api.link.onOpenFile((payload) => {
        if (typeof payload === 'string') onOpenFile(payload)
        else if (onOpenLanding !== undefined) onOpenLanding(payload)
        else onOpenFile(payload.path)
      }),
      ...(onRecovery === undefined || typeof window.yaseenDocs?.link?.onRecovery !== 'function' ? [] : [api.link.onRecovery(onRecovery)]),
      api.link.onNotice(onNotice),
      api.link.onTakeTab(onTakeTab),
      ...(onFocusTab === undefined ? [] : [api.link.onFocusTab(onFocusTab)]),
      ...(onCloseTabs === undefined ? [] : [api.link.onCloseTabs(onCloseTabs)]),
      ...(onSendTab === undefined ? [] : [api.link.onSendTab(onSendTab)]),
      ...(onSetRoots === undefined ? [] : [api.link.onSetRoots(onSetRoots)]),
      ...(onPopOutTab === undefined ? [] : [api.link.onPopOutTab(onPopOutTab)]),
      ...(onAddVaultAndTake === undefined ? [] : [api.link.onAddVaultAndTake(onAddVaultAndTake)]),
      ...(onHighlightTab === undefined ? [] : [api.link.onHighlightTab(onHighlightTab)]),
      ...(onTabAction === undefined ? [] : [api.link.onTabAction(onTabAction)]),
      ...(onOpenFromFiles === undefined ? [] : [api.link.onOpenFromFiles(onOpenFromFiles)]),
      ...(onTakeInbox === undefined ? [] : [api.link.onTakeInbox(onTakeInbox)]),
      ...(onOpenTarget === undefined || typeof window.yaseenDocs?.link?.onOpenTarget !== 'function' ? [] : [api.link.onOpenTarget(onOpenTarget)]),
      ...(onSidebarStart === undefined || typeof window.yaseenDocs?.link?.onSidebarStart !== 'function' ? [] : [api.link.onSidebarStart(onSidebarStart)]),
    ]
    // Main holds a link push until this window can hear it (YAZ-2589 A2): a page that is still loading hears nothing.
    void api.link.ready()
    return () => {
      for (const off of offs) off()
    }
  }, [onOpenFile, onOpenLanding, onRecovery, onNotice, onTakeTab, onFocusTab, onCloseTabs, onSendTab, onSetRoots, onPopOutTab, onAddVaultAndTake, onHighlightTab, onTabAction, onOpenFromFiles, onTakeInbox, onOpenTarget, onSidebarStart])
}
