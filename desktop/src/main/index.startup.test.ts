/**
 * THE GLUE in `index.ts` (YAZ-2131 1E, YAZ-2172): the Electron wiring no other suite loads, with
 * Electron and the heavy modules stubbed and the real link queue, link parser and profile override
 * left in. Every rule here is one a launch or size refactor (lazy imports, deferred IPC, the V8
 * code cache on `app://`) could break without an error: a cold-start link opening nothing, a test
 * profile taking the real app's lock, the renderer losing its secure origin, a quit that exits
 * before the last edit is written.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fileLink, workspaceLink } from '@shared/links'

const h = vi.hoisted(() => {
  const s = {
    order: [] as string[],
    on: new Map<string, (...args: unknown[]) => void>(),
    ready: (): void => undefined,
    windows: [] as Array<{ isDestroyed: () => boolean; isMinimized: () => boolean; restore: () => void; focus: () => void }>,
    /** The store's windows, as far as this file reads them: each one's id and its vaults. */
    stored: [] as Array<{ id: string; roots: string[] }>,
    vaultSets: [] as Array<{ id: string; name: string; roots: string[]; lastUsed: number }>,
  }
  const log = (entry: string) => () => void s.order.push(entry)
  const app = {
    isPackaged: true,
    setName: vi.fn(),
    setPath: vi.fn((name: string) => s.order.push(`setPath:${name}`)),
    requestSingleInstanceLock: vi.fn(() => (s.order.push('singleInstanceLock'), true)),
    setAsDefaultProtocolClient: vi.fn(),
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      s.order.push(`on:${event}`)
      s.on.set(event, fn)
    }),
    whenReady: vi.fn(() => new Promise<void>((resolve) => (s.ready = () => (s.order.push('ready'), resolve())))),
    getPath: vi.fn(() => '/profile'),
    getAppPath: vi.fn(() => '/Applications/Yaseen Docs.app/Contents/Resources/app.asar'),
    getVersion: vi.fn(() => '1.0.12'),
    // The memory meter (YAZ-3737 D1): one read each 30 s, none in these tests.
    getAppMetrics: vi.fn(() => []),
    quit: vi.fn(),
    exit: vi.fn(log('exit')),
    startAppShimServer: vi.fn(),
    stopAppShimServer: vi.fn(),
  }
  const manager = {
    // A path under `/gone` cannot open: the manager says it has no vault (YAZ-2589 A6).
    rootFor: vi.fn((path: string): string | null => (path.startsWith('/gone') ? null : `root-of:${path}`)),
    // Paths without a file extension (like `/vault` or `/vaults/daily`) are vault folders; files have an extension.
    isDir: vi.fn((path: string): boolean => !path.startsWith('/gone') && !/\.[^/]+$/.test(path)),
    restore: vi.fn((which: readonly (string | { exact: readonly string[] })[] | string) => void s.order.push(`restore:${String(which)}`)),
    routeToFile: vi.fn((path: string) => s.order.push(`route:${path}`)),
    openVaultSet: vi.fn((id: string) => {
      s.order.push(`openVaultSet:${id}`)
      return s.vaultSets.some((ws) => ws.id === id) ? { opened: true, missing: [] } : { opened: false, missing: [] }
    }),
    linkNotice: vi.fn(),
    idFor: vi.fn(),
    flushAllForQuit: vi.fn(async (): Promise<void> => void s.order.push('flushAllForQuit')),
    // The memory reload's watch (YAZ-3737 D6) asks these after each 30 s sample: none in these tests.
    blurredAt: vi.fn(() => null),
    lastFocused: vi.fn(() => undefined),
    busy: vi.fn(() => false),
    memoryReload: vi.fn(async () => false),
  }
  const store = {
    get: () => ({ settings: { theme: 'system', startupWindows: 'none' }, windows: s.stored, recents: [], vaultSets: s.vaultSets }),
    flush: vi.fn(async () => void s.order.push('store.flush')),
    // The 1.0.15 heading styles (YAZ-3066 D11): none here, so the move writes nothing.
    takeLegacyHeadingStyles: vi.fn(() => (s.order.push('takeLegacyHeadingStyles'), {})),
  }
  /** The updater's face to index.ts (YAZ-2976); `updater.test.ts` tests the updater itself. */
  const updater = {
    kind: 'idle' as string,
    start: vi.fn(log('updater.start')),
    check: vi.fn(async (): Promise<{ kind: string }> => ({ kind: 'idle' })),
    checks: true,
    state: vi.fn(() => ({ kind: updater.kind })),
    pages: vi.fn(async () => []),
    installOnExit: vi.fn((reopen: boolean) => void s.order.push(`installOnExit:${String(reopen)}`)),
  }
  const gitSync = { notifyFocus: vi.fn(), notifyWake: vi.fn(), flushForQuit: vi.fn(async (): Promise<void> => void s.order.push('gitSync.flushForQuit')) }
  return {
    s,
    app,
    manager,
    store,
    gitSync,
    updater,
    createUpdater: vi.fn(() => updater),
    /** `ipcMain.handle` by channel: the update doors register through the real envelope. */
    handles: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
    protocol: { registerSchemesAsPrivileged: vi.fn(log('registerSchemesAsPrivileged')), handle: vi.fn() },
    flushIndexCache: vi.fn(async () => void s.order.push('flushIndexCache')),
    // The settings folder (YAZ-3276 D4) with no folder chosen: its first read is done at once, and quit has nothing to write.
    settingsFolder: { ready: Promise.resolve(), missing: () => false, hasOtherMacs: async () => false, settled: async () => undefined, flush: vi.fn(async () => undefined), close: async () => undefined },
    // The language helpers' pool (YAZ-3737 D1): the memory meter reads its PIDs, only for a report.
    registerIpc: vi.fn(() => (s.order.push('registerIpc'), { sync: gitSync, secrets: {}, lsp: { running: () => [] } })),
    registerClipboardIpc: vi.fn(log('registerClipboardIpc')),
    /** The card skill's copy (YAZ-5107); `cardSkill.test.ts` tests the copy itself. A real copy reads the disk, which ends after `settle` (YAZ-5149). */
    ensureCardSkill: vi.fn(async (userData: string, _shipped: string, _version: string): Promise<string> => (s.order.push('ensureCardSkill'), `${userData}/card-skill`)),
    cardSkillStamp: vi.fn(async (_shipped: string, version: string): Promise<string> => `${version}+dev.stub`),
  }
})

// Electron sets it in a real app; main reads it at `ready` for the share viewer's place (YAZ-3040).
Object.defineProperty(process, 'resourcesPath', { value: '/Applications/Yaseen Docs.app/Contents/Resources', configurable: true })

vi.mock('./migrateOriginStorage', () => ({ MIGRATE_STORAGE_PATH: '/__migrate-storage.html', migrateOriginStorage: vi.fn(async () => false) }))
vi.mock('electron', () => ({
  app: h.app,
  // `on`: the memory meter's heap answers (YAZ-3737 D1).
  ipcMain: { handle: vi.fn((channel: string, fn: (...args: unknown[]) => Promise<unknown>) => h.handles.set(channel, fn)), on: vi.fn() },
  protocol: h.protocol,
  net: { fetch: vi.fn() },
  BrowserWindow: { getAllWindows: () => h.s.windows, getFocusedWindow: () => null },
  ClipboardItem: class {
    constructor(readonly items: Record<string, unknown>) {}
  },
  clipboard: { read: vi.fn(async () => []), readText: vi.fn(async () => ''), write: vi.fn(async () => undefined), writeText: vi.fn(async () => undefined) },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() },
  // `on`/`off`: the selection colour re-reads on an appearance change (YAZ-5941).
  nativeTheme: { shouldUseDarkColors: false, on: vi.fn(), off: vi.fn() },
  systemPreferences: { getColor: vi.fn(() => '#3F638BFF'), subscribeNotification: vi.fn(() => 1), unsubscribeNotification: vi.fn() },
  powerMonitor: { on: vi.fn() },
  screen: { getPrimaryDisplay: vi.fn(), getAllDisplays: vi.fn(() => []) },
  shell: { openExternal: vi.fn(), showItemInFolder: vi.fn() },
  // Save Heap Snapshot (YAZ-3737 D9) finds the window's debugger by id; no test clicks it.
  webContents: { fromId: vi.fn() },
}))
vi.mock('../automation/server', () => ({ startAutomationServer: vi.fn(async () => ({ close: vi.fn(async () => {}) })) }))
vi.mock('./store', () => ({ createStore: () => h.store }))
vi.mock('./windows', () => ({ createWindowManager: () => h.manager }))
// The diaries of links (YAZ-2677 R27) are flushed with the index cache, in the same step.
vi.mock('./vaultIndex', () => ({ initIndexCache: vi.fn(), flushIndexCache: h.flushIndexCache, flushDiaries: vi.fn(async () => undefined) }))
vi.mock('./ipc', () => ({ registerIpc: h.registerIpc }))
vi.mock('./settingsFolder', () => ({ followSettingsFolder: () => h.settingsFolder }))
vi.mock('./library/folder', () => ({ ensureLibraryFolder: vi.fn(async () => '/userData/library') }))
vi.mock('./updater', async (importOriginal) => ({ shortVersion: (await importOriginal<typeof import('./updater')>()).shortVersion, createUpdater: h.createUpdater, runFile: vi.fn(), spawnDetached: vi.fn(), RELEASES_PAGE: 'https://github.com/yaseenarshad/yaseen-docs-app/releases/latest' }))
vi.mock('./ipc/clipboard', () => ({ registerClipboardIpc: h.registerClipboardIpc }))
// The Mac's send of the numbers (YAZ-5086) has its own tests (`friends/`): here it is a stub, with no watcher and no call.
const friendsStub = vi.hoisted(() => ({ on: false, start: vi.fn() }))
vi.mock('./friends', () => ({ startFriendsSend: friendsStub.start.mockImplementation(() => ({ look: vi.fn(async () => ({ status: 'idle' })), tokenChanged: vi.fn(), stop: vi.fn(async () => undefined) })) }))
// YAZ-5652: the Friends switch, as `index.ts` reads it on ready.
vi.mock('@shared/features', () => ({
  get FRIENDS_ENABLED() {
    return friendsStub.on
  },
}))
vi.mock('./cardSkill', async (importOriginal) => ({ ...(await importOriginal<typeof import('./cardSkill')>()), ensureCardSkill: h.ensureCardSkill, cardSkillStamp: h.cardSkillStamp }))
vi.mock('./theme', () => ({ subscribeNativeTheme: vi.fn(), windowBackgroundColor: vi.fn() }))
vi.mock('./appZoom', () => ({ subscribeAppZoom: vi.fn(), appZoomFactor: () => 1 }))
// YAZ-5491: main's watch of the vaults' daily-pages.json, for the menu.
vi.mock('./dailyPagesVaultFile', () => ({ watchDailyPages: vi.fn(() => ({ on: () => false, stop: () => undefined })) }))
vi.mock('./menu', () => ({
  buildContextMenuTemplate: vi.fn(),
  buildMenuTemplate: vi.fn(() => []),
  createMenuHandlers: vi.fn(() => ({})),
  gateOnBoardKind: vi.fn((_kind: unknown, apply: () => void) => ({ apply, applyIfMoved: apply })),
  menuKeyedVaults: vi.fn(() => []),
  menuKindsInFront: vi.fn(() => ({ activeKind: null, frontKind: null })),
  pickMenuTargetWindow: vi.fn(),
  subscribeMenuRebuild: vi.fn(),
  subscribeMenuRebuildOnActiveFile: vi.fn(),
}))

const PAGE = '/vault/Plans/Roadmap.md'
const event = () => ({ preventDefault: vi.fn() })
/** Lets `whenReady().then(…)` and a `.then` chain run to their ends. */
const settle = () => new Promise((r) => setTimeout(r, 0))
/** A promise and the function that resolves it, to hold one quit step open. */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void
  const promise = new Promise<void>((r) => (open = r))
  return { promise, open }
}

beforeEach(async () => {
  vi.clearAllMocks()
  friendsStub.on = false
  Object.assign(h.s, { order: [], on: new Map(), windows: [], stored: [], vaultSets: [] })
  h.handles.clear()
  h.updater.kind = 'idle'
  vi.stubEnv('YASEEN_DOCS_USER_DATA_DIR', '/tmp/isolated-profile')
  vi.stubEnv('YASEEN_DOCS_E2E', '')
  vi.resetModules()
  await import('./index')
})

describe('main startup order (YAZ-2172)', () => {
  it('applies the isolated profile before the single-instance lock, so a test profile runs beside the real app', () => {
    expect(h.app.setPath).toHaveBeenCalledWith('userData', '/tmp/isolated-profile')
    expect(h.s.order.indexOf('setPath:userData')).toBeLessThan(h.s.order.indexOf('singleInstanceLock'))
  })

  it('claims the yaseendocs:// and yaseendraw:// handlers once each, and never under the e2e harness or unpackaged dev mode (YAZ-2131 🔒 D8, YAZ-3028 D7, YAZ-6367)', async () => {
    expect(h.app.setAsDefaultProtocolClient.mock.calls).toEqual([['yaseendocs'], ['yaseendraw']])
    vi.clearAllMocks()
    vi.stubEnv('YASEEN_DOCS_E2E', '1')
    vi.resetModules()
    await import('./index')
    expect(h.app.setAsDefaultProtocolClient).not.toHaveBeenCalled()
    vi.clearAllMocks()
    vi.stubEnv('YASEEN_DOCS_E2E', '')
    h.app.isPackaged = false
    try {
      vi.resetModules()
      await import('./index')
      expect(h.app.setAsDefaultProtocolClient).not.toHaveBeenCalled()
    } finally {
      h.app.isPackaged = true
    }
  })

  it('registers app:// with exactly standard + secure + fetch + code cache + stream (YAZ-5014: a card`s sound), before ready', () => {
    expect(h.protocol.registerSchemesAsPrivileged).toHaveBeenCalledExactlyOnceWith([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true, stream: true } }])
    expect(h.s.order).not.toContain('ready')
  })

  it('listens for open-url and open-file before ready; a launch with a waiting link asks the manager for that link\'s vault only, and routes the link after the windows are restored (YAZ-2589 D1)', async () => {
    expect(h.s.order).toEqual(expect.arrayContaining(['on:second-instance', 'on:open-url', 'on:open-file']))
    expect(h.s.order).not.toContain('ready')
    const e = event()
    h.s.on.get('open-file')!(e, PAGE)
    expect(e.preventDefault).toHaveBeenCalled()
    expect(h.manager.routeToFile).not.toHaveBeenCalled()
    h.s.ready()
    await settle()
    // Every door registered before the windows restore; the cold-start link routes only after them.
    const at = (entry: string) => h.s.order.indexOf(entry)
    for (const door of ['registerClipboardIpc', 'registerIpc']) expect(at(door)).toBeGreaterThan(at('ready'))
    for (const door of ['registerClipboardIpc', 'registerIpc']) expect(at(door)).toBeLessThan(at(`restore:root-of:${PAGE}`))
    expect(at(`route:${PAGE}`)).toBeGreaterThan(at(`restore:root-of:${PAGE}`))
    expect(h.manager.rootFor).toHaveBeenCalledExactlyOnceWith(PAGE, null)
    expect(h.manager.restore).toHaveBeenCalledExactlyOnceWith([`root-of:${PAGE}`])
  })

  it('a launch with two waiting links asks for both vaults; a link that cannot be read and a path that cannot open ask for nothing, and are handled all the same (YAZ-2589 S6, S7, A6)', async () => {
    h.s.on.get('open-url')!(event(), 'https://example.com')
    h.s.on.get('open-url')!(event(), `${fileLink('/work/a.md')}?root=${encodeURIComponent('/work')}`)
    h.s.on.get('open-file')!(event(), '/gone/x.md')
    h.s.on.get('open-file')!(event(), '/vault')
    h.s.ready()
    await settle()
    expect(h.manager.rootFor.mock.calls).toEqual([['/work/a.md', '/work'], ['/gone/x.md', null], ['/vault', null]])
    expect(h.manager.restore).toHaveBeenCalledExactlyOnceWith(['root-of:/work/a.md', { exact: ['root-of:/vault'] }])
    expect(h.manager.linkNotice).toHaveBeenCalledExactlyOnceWith("Can't open link: https://example.com")
    expect(h.manager.routeToFile.mock.calls).toEqual([['/work/a.md', '/work'], ['/gone/x.md', null], ['/vault', null]]) // the manager says why the dead one cannot open
  })

  it.each<[string, string[], Array<[string]>, Array<[string, null]>]>([
    ['nothing waits', [], [], []],
    ['the only link cannot be read (S7)', ['https://example.com'], [["Can't open link: https://example.com"]], []],
    ['the only request is a file that is gone (S8, A6)', [fileLink('/gone/x.md')], [], [['/gone/x.md', null]]],
  ])('a plain launch gives the manager the setting, and only then handles what waits (YAZ-2589 D2): %s', async (_case, urls, notices, routes) => {
    for (const url of urls) h.s.on.get('open-url')!(event(), url)
    h.s.ready()
    await settle()
    expect(h.manager.restore).toHaveBeenCalledExactlyOnceWith('none')
    // The 1.0.15 heading styles move once, before `restore` drops the windows a launch does not bring back (YAZ-3066 D11).
    expect(h.store.takeLegacyHeadingStyles).toHaveBeenCalledOnce()
    expect(h.s.order.indexOf('takeLegacyHeadingStyles')).toBeLessThan(h.s.order.indexOf('restore:none'))
    expect(h.manager.rootFor.mock.calls).toEqual(routes)
    expect(h.manager.linkNotice.mock.calls).toEqual(notices)
    expect(h.manager.routeToFile.mock.calls).toEqual(routes)
    const restored = h.manager.restore.mock.invocationCallOrder[0]
    for (const handled of [...h.manager.linkNotice.mock.invocationCallOrder, ...h.manager.routeToFile.mock.invocationCallOrder]) expect(handled).toBeGreaterThan(restored)
  })

  it('after ready a link routes at once, and a bad one gets the notice instead of a route', async () => {
    h.s.ready()
    await settle()
    h.s.on.get('open-url')!(event(), fileLink(PAGE))
    expect(h.manager.routeToFile).toHaveBeenCalledWith(PAGE, null)
    h.s.on.get('open-url')!(event(), 'https://example.com')
    expect(h.manager.linkNotice).toHaveBeenCalledWith("Can't open link: https://example.com")
  })

  it('a second launch routes the link in its argv, and without one focuses the first window', async () => {
    h.s.ready()
    await settle()
    const win = { isDestroyed: () => false, isMinimized: () => true, restore: vi.fn(), focus: vi.fn() }
    h.s.windows = [win]
    h.s.on.get('second-instance')!(event(), ['/Applications/Yaseen Docs.app/Contents/MacOS/Yaseen Docs', fileLink(PAGE)])
    expect(h.manager.routeToFile).toHaveBeenCalledWith(PAGE, null)
    expect(win.focus).not.toHaveBeenCalled()
    // Draw's scheme rides the same door (YAZ-3028 D7).
    h.s.on.get('second-instance')!(event(), ['/Applications/Yaseen Docs.app/Contents/MacOS/Yaseen Docs', 'yaseendraw:///vault/Board%20one.excalidraw'])
    expect(h.manager.routeToFile).toHaveBeenLastCalledWith('/vault/Board one.excalidraw', null)
    expect(win.focus).not.toHaveBeenCalled()
    h.s.on.get('second-instance')!(event(), ['/Applications/Yaseen Docs.app/Contents/MacOS/Yaseen Docs', '--flag'])
    expect([win.restore, win.focus].map((f) => f.mock.calls.length)).toEqual([1, 1])
  })

  it('a yaseendraw:// link opens the file like a yaseendocs:// one (YAZ-3028 D7)', async () => {
    h.s.ready()
    await settle()
    h.s.on.get('open-url')!(event(), 'yaseendraw:///vault/Board%20one.excalidraw?root=%2Fvault')
    expect(h.manager.routeToFile).toHaveBeenCalledWith('/vault/Board one.excalidraw', '/vault')
  })

  it('a yaseendocs://workspace/<id> link restores only that exact workspace on cold start, routes via openVaultSet, and notices when missing (YAZ-6446 D1)', async () => {
    h.s.vaultSets = [{ id: 'ws-1', name: 'Work Suite', roots: ['/vaults/a', '/vaults/b'], lastUsed: 1 }]
    h.s.on.get('open-url')!(event(), workspaceLink('ws-1'))
    h.s.ready()
    await settle()
    expect(h.manager.restore).toHaveBeenCalledExactlyOnceWith([{ exact: ['/vaults/a', '/vaults/b'] }])
    expect(h.manager.openVaultSet).toHaveBeenCalledExactlyOnceWith('ws-1')
    expect(h.manager.routeToFile).not.toHaveBeenCalled()
    expect(h.manager.linkNotice).not.toHaveBeenCalled()

    // Unknown workspace after ready shows linkNotice instead of routing to file.
    h.s.on.get('open-url')!(event(), workspaceLink('ws-missing'))
    expect(h.manager.openVaultSet).toHaveBeenLastCalledWith('ws-missing')
    expect(h.manager.linkNotice).toHaveBeenCalledWith("Can't open workspace: ws-missing")
  })

  it('YAZ-6446 D1: a cold-start vault launcher link (?open=today) passes an exact solo target to restore and routes with openTarget', async () => {
    h.s.on.get('open-url')!(event(), `${fileLink('/vaults/daily')}?open=today`)
    h.s.ready()
    await settle()
    expect(h.manager.restore).toHaveBeenCalledExactlyOnceWith([{ exact: ['root-of:/vaults/daily'] }])
    expect(h.manager.routeToFile).toHaveBeenCalledExactlyOnceWith('/vaults/daily', null, 'today')
  })

  it('copies the card skill into the profile before the windows restore, stamped with the app version (YAZ-5107, YAZ-5149)', async () => {
    h.s.ready()
    await settle()
    expect(h.ensureCardSkill).toHaveBeenCalledExactlyOnceWith('/profile', '/Applications/Yaseen Docs.app/Contents/Resources/card-skill', '1.0.12')
    expect(h.s.order.indexOf('ensureCardSkill')).toBeLessThan(h.s.order.indexOf('restore:none'))
  })

  it('a failed card skill copy is logged, and the windows restore all the same (YAZ-5149)', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    h.ensureCardSkill.mockRejectedValueOnce(new Error('EACCES'))
    h.s.ready()
    await settle()
    expect(logged).toHaveBeenCalledWith('[cardSkill] the copy failed: Error: EACCES')
    expect(h.manager.restore).toHaveBeenCalledExactlyOnceWith('none')
    logged.mockRestore()
  })
})

describe('a window focus is a pull trigger (YAZ-1081 D2)', () => {
  it('asks the sync manager to pull EVERY vault the focused window shows, and no vault of another window; a Welcome window or an unknown one asks for none (YAZ-2602 S43)', async () => {
    h.s.ready()
    await settle() // `whenReady` ran: registerIpc handed back the sync manager (and the one secrets instance)
    h.s.stored = [{ id: 'w1', roots: ['/pages', '/work'] }, { id: 'w2', roots: ['/other'] }, { id: 'w3', roots: [] }]
    const focus = (id: string | undefined) => {
      const webContents = { id: 7 }
      h.manager.idFor.mockReturnValue(id)
      h.gitSync.notifyFocus.mockClear()
      h.s.on.get('browser-window-focus')!(event(), { webContents })
      expect(h.manager.idFor).toHaveBeenLastCalledWith(webContents)
      return h.gitSync.notifyFocus.mock.calls
    }
    expect(focus('w1')).toEqual([['/pages'], ['/work']])
    expect(focus('w2')).toEqual([['/other']])
    expect(focus('w3')).toEqual([])
    expect(focus(undefined)).toEqual([])
  })
})

describe('main quit order: before-quit runs runQuitSequence with the live deps (YAZ-2172, YAZ-2174)', () => {
  it('flushes the renderers first, then the store, index cache and git sync, and exits only once those settle (YAZ-1081 D2)', async () => {
    h.s.ready()
    await settle() // `whenReady` ran: registerIpc handed back the sync manager (and the one secrets instance)
    const renderers = gate()
    const git = gate()
    h.manager.flushAllForQuit.mockImplementationOnce(() => (h.s.order.push('flushAllForQuit'), renderers.promise))
    h.gitSync.flushForQuit.mockImplementationOnce(() => (h.s.order.push('gitSync.flushForQuit'), git.promise))
    h.s.order.length = 0
    const quit = h.s.on.get('before-quit')!
    const first = event()
    quit(first)
    expect(first.preventDefault).toHaveBeenCalled()
    await settle()
    expect(h.s.order).toEqual(['flushAllForQuit'])
    // `app.exit` fires no quit events, but a second ⌘Q while flushing must not start a second sequence.
    const again = event()
    quit(again)
    expect(again.preventDefault).toHaveBeenCalled()
    expect(h.manager.flushAllForQuit).toHaveBeenCalledTimes(1)
    renderers.open()
    await settle()
    expect(h.s.order).toEqual(['flushAllForQuit', 'store.flush', 'flushIndexCache', 'gitSync.flushForQuit'])
    git.open()
    await settle()
    // The swap starts last, with no reopen for a plain quit (YAZ-2976 S22), right before the exit.
    expect(h.s.order).toEqual(['flushAllForQuit', 'store.flush', 'flushIndexCache', 'gitSync.flushForQuit', 'installOnExit:false', 'exit'])
    expect(h.app.exit).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('one rejected step skips none of the others, and the app still exits', async () => {
    h.s.ready()
    await settle()
    h.manager.flushAllForQuit.mockRejectedValueOnce(new Error('a window hung'))
    h.store.flush.mockRejectedValueOnce(new Error('disk full'))
    h.s.order.length = 0
    h.s.on.get('before-quit')!(event())
    await settle()
    expect(h.s.order).toEqual(['flushIndexCache', 'gitSync.flushForQuit', 'installOnExit:false', 'exit'])
    expect(h.store.flush).toHaveBeenCalledOnce()
    expect(h.manager.flushAllForQuit).toHaveBeenCalledOnce()
  })

  it('a quit before ready (no sync manager yet) still flushes and exits', async () => {
    h.s.on.get('before-quit')!(event())
    await settle()
    expect(h.s.order.slice(h.s.order.indexOf('flushAllForQuit'))).toEqual(['flushAllForQuit', 'store.flush', 'flushIndexCache', 'installOnExit:false', 'exit'])
  })
})

describe('the updater in index.ts (YAZ-2976)', () => {
  const invoke = (channel: string) => h.handles.get(channel)!({})

  it('is created once at load with the bundle, the version and the feed, and broadcasts each state to every window (S20)', async () => {
    expect(h.createUpdater).toHaveBeenCalledOnce()
    const [host, onState] = h.createUpdater.mock.calls[0] as unknown as [Record<string, unknown>, (s: unknown) => void]
    expect(host).toMatchObject({ bundle: '/Applications/Yaseen Docs.app', version: '1.0.12', userData: '/profile', isPackaged: true, pid: process.pid })
    const send = vi.fn()
    h.s.windows = [{ isDestroyed: () => false, webContents: { isDestroyed: () => false, send } }] as never
    onState({ kind: 'ready', version: '1.0.13' })
    expect(send).toHaveBeenCalledExactlyOnceWith('update:state-changed', { kind: 'ready', version: '1.0.13' })
  })

  it('on ready registers the four update doors (and the memory meter\'s, YAZ-3737 D1; the spell checker\'s, YAZ-4464; the selection colour\'s, YAZ-5941) before the windows restore, then starts the timer (D7)', async () => {
    expect([...h.handles.keys()]).toEqual([])
    h.s.ready()
    await settle()
    expect([...h.handles.keys()].sort()).toEqual(['app:selection-colour', 'automation:ready', 'automation:reply', 'course-audio:chapter', 'course-audio:chapter-starting', 'course-audio:open', 'memory:report', 'spell:guesses', 'update:check', 'update:notes', 'update:restart', 'update:state'])
    expect(h.s.order.indexOf('updater.start')).toBeLessThan(h.s.order.indexOf('restore:none'))
    h.updater.kind = 'manual'
    await expect(invoke('update:state')).resolves.toEqual({ ok: true, value: { kind: 'manual' } })
    // The Mac's dark highlight, as getColor answers it (#RRGGBBAA), lands as #rrggbb.
    await expect(invoke('app:selection-colour')).resolves.toEqual({ ok: true, value: '#3f638b' })
  })

  it('YAZ-5652: with Friends off, the friends sender never starts and `friends:status` is not there', async () => {
    h.s.ready()
    await settle()
    expect(friendsStub.start).not.toHaveBeenCalled()
    expect(h.handles.has('friends:status')).toBe(false)
  })

  it("YAZ-5652: with Friends on, today's start: the sender starts once and `friends:status` answers its look", async () => {
    vi.clearAllMocks()
    friendsStub.on = true
    h.handles.clear()
    vi.resetModules()
    await import('./index')
    h.s.ready()
    await settle()
    await settle()
    expect(friendsStub.start).toHaveBeenCalledOnce()
    await expect(invoke('friends:status')).resolves.toEqual({ ok: true, value: { status: 'idle' } })
  })

  it('the course sound (YAZ-5159): its doors are there at start, and nothing downloads at app start', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this test'))
    h.s.ready()
    await settle()
    expect(h.handles.has('course-audio:chapter-starting')).toBe(true)
    await expect(h.handles.get('course-audio:chapter')!({}, 'why')).resolves.toEqual({ ok: true, value: null })
    await settle()
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('course-audio'))).toEqual([])
  })

  it('restart: manual opens the release page (S13, D3); ready quits, and the swap then reopens the app (S21); any other state does nothing', async () => {
    const { shell } = await import('electron')
    h.s.ready()
    await settle()
    h.updater.kind = 'idle'
    await invoke('update:restart')
    h.updater.kind = 'manual'
    await invoke('update:restart')
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith('https://github.com/yaseenarshad/yaseen-docs-app/releases/latest')
    expect(h.app.quit).not.toHaveBeenCalled()
    h.updater.kind = 'ready'
    await invoke('update:restart')
    expect(h.app.quit).toHaveBeenCalledOnce()
    h.s.order.length = 0
    h.s.on.get('before-quit')!(event())
    await settle()
    expect(h.s.order.slice(-2)).toEqual(['installOnExit:true', 'exit'])
  })

  it('Check for Updates… answers in the window in front for each state: nothing newer says the version (S4), a download says so, a staged or manual update opens the sheet (S6), a failure says so (S5)', async () => {
    const menu = await import('./menu')
    const whatsNew = vi.fn()
    vi.mocked(menu.createMenuHandlers).mockReturnValueOnce({ whatsNew } as never)
    h.s.ready()
    await settle()
    const host = vi.mocked(menu.createMenuHandlers).mock.calls[0][1]
    const answers = [{ kind: 'idle' }, { kind: 'downloading', version: '1.0.13' }, { kind: 'ready', version: '1.0.13' }, { kind: 'manual', version: '1.0.13' }]
    for (const answer of answers) {
      h.updater.check.mockResolvedValueOnce(answer)
      host.checkForUpdates()
      await settle()
    }
    h.updater.check.mockRejectedValueOnce(new Error('offline'))
    host.checkForUpdates()
    await settle()
    expect(h.manager.linkNotice.mock.calls).toEqual([['Yaseen Docs 1.0.12 is the newest version'], ['Downloading Yaseen Docs 1.0.13…'], ["Can't check for updates. Try again later"]])
    expect(whatsNew).toHaveBeenCalledTimes(2)
  })

})

describe('runQuitSequence (YAZ-2174)', () => {
  it('never rejects, whichever step fails, and always exits', async () => {
    const { runQuitSequence } = await import('./quitSequence')
    const exit = vi.fn()
    const fail = () => Promise.reject(new Error('no'))
    await expect(runQuitSequence({ flushWindows: fail, flushStore: fail, flushIndex: fail, flushSync: fail, stopHelpers: fail, exit })).resolves.toBeUndefined()
    expect(exit).toHaveBeenCalledOnce()
  })
})

describe('the CLI connection in index.ts (YAZ-4502)', () => {
  it('starts on ready for this profile, and quit closes it before the renderers flush', async () => {
    h.s.ready(); await settle()
    const { startAutomationServer } = await import('../automation/server')
    expect(vi.mocked(startAutomationServer)).toHaveBeenCalledWith('/profile', expect.any(Function))
    const server = await vi.mocked(startAutomationServer).mock.results.at(-1)!.value as { close: ReturnType<typeof vi.fn> }
    server.close.mockImplementationOnce(async () => void h.s.order.push('cli.close'))
    h.s.order.length = 0
    h.s.on.get('before-quit')!(event()); await settle(); await settle()
    expect(h.s.order.slice(0, 2)).toEqual(['cli.close', 'flushAllForQuit'])
  })

  it('calls app.startAppShimServer with 0 arguments when no isolated profile server name is set (YAZ-6620)', async () => {
    if (process.platform !== 'darwin') return
    h.s.ready()
    await settle()
    expect(h.app.startAppShimServer).toHaveBeenCalledOnce()
    expect(h.app.startAppShimServer.mock.calls[0]).toEqual([])
  })
})
