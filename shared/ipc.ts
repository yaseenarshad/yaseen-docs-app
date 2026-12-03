/**
 * THE BRIDGE, DECLARED ONCE (YAZ-2131 🔒 D9, YAZ-2200). `CONTRACT` is every channel `window.yaseenDocs`
 * reaches, as data: an `invoke` is a request main answers (`ipcMain.handle`), a `push` is an event
 * main sends and a renderer subscribes to with `on…(listener)`, which returns its unsubscribe. The
 * preload builds the bridge from this table, main registers its handlers against it, the renderer's
 * `api` wraps it, and `YaseenDocsApi` is derived from it, so the allowlist stays fixed at build time
 * and a missing or mistyped door fails to compile. The hand-written specials are `SPECIAL`: watch
 * (multiplexed), the close/quit flush handshake, and menu Copy as / Paste as; the preload also
 * overrides three table doors to keep their wire behaviour: `state.setFolds` / `state.setBaseGroups`
 * (send a copy) and `properties.onChange` (unwraps `{ root, properties }`). Long form:
 * docs/CONTRACTS.md › Bridge API.
 */
import type { AppState, AssetResponse, AssetWriteRequest, AssetWriteResponse, BoardFoldArrowsRequest, BoardHeadResponse, BoardHoverLinksRequest, BoardHoverOutlineRequest, BoardPicturesRequest, BoardPicturesResponse, BoardReadOnlyRequest, BoardReadOnlyResponse, BoardVersion, BoardVersionScene, BridgeError, ClipboardPasteRequest, ColdStartDiffResponse, ComponentItem, ComponentReadResponse, ComponentRenameRequest, ComponentSaveRequest, ComponentSlugRequest, CreateBoardRequest, CreateBoardResponse, CreateDirRequest, CreateDirResponse, CreateFileRequest, CreateFileResponse, DeleteRequest, DeleteResponse, DuplicateRequest, DiagramLoadRequest, DiagramLoadResponse, DiagramSaveRequest, DiagramSaveResponse, DrawingLandAssetsRequest, DrawingLandAssetsResponse, DrawingLoadRequest, DrawingLoadResponse, DrawingResolveAssetsRequest, DrawingResolveAssetsResponse, DrawingSaveRequest, DrawingSaveResponse, FileClipRequest, FileClipState, FileDeletedEvent, FileHead, FileRenamedEvent, TextHead, FileResponse, FileWriteRequest, FileWriteResponse, FilesAction, FilesPreviewRequest, ImportRequest, ImportResponse, DragOutRequest, DragEndedEvent, DragLandedEvent, DroppedHereRequest, FolderPatch, GestureSound, GithubSyncStatus, IdsState, ImageDownloadRequest, ImageDownloadResponse, ImageResponse, IndexResponse, InboxCarry, MediaDrawingIndexResponse, MediaDrawingRequest, MediaDrawingResponse, MediaFavoritesRequest, MediaImportRequest, MediaImportResponse, MediaPreviewRequest, MediaPreviewResponse, MediaLibraryFile, MediaUsedRequest, MediaSearchRequest, MediaSearchResponse, MovedTab, OpenDrawingResponse, OpenLinkRequest, OpenSetResult, OpenWindowOptions, PageView, RestoreSessionResult, PasteRequest, PasteResponse, PdfResponse, PickFolderResponse, PickPicturesFolderRequest, PickPicturesFolderResponse, PopOutCarry, PutBackRequest, PutBackResponse, PropertiesResponse, PropertyDecl, ReleaseNotes, RenameFileRequest, RenameFileResponse, RetitleRequest, RevealRequest, RevealResponse, SaveDrawingRequest, SaveDrawingResponse, SaveImageRequest, SavePdfRequest, SecretHasRequest, SecretSetRequest, FriendsSendView, SettingsState, ShareAccount, TabAction, TabCanvasPatch, TabRef, ShareBoardRequest, ShareEntry, ShareListEntry, SharePermissionRequest, SharePublishRequest, ShareSetupProgress, ShareStatus, ShrinkResult, StoredMediaItem, StoredTab, TocSource, TreeResponse, UpdateState, VaultConfigChange, VaultStorageStats, WatchEvent, WindowIdentity, ZoomStep, ScreenPoint, TearOffResult, MemoryReport, StartView } from './types'
import type { FoundPage } from './pageBirth'
import type { CardSkillDuplicate, CardSkillFormats } from './cardSkillFolder'
import type { CoursePatch } from './courseState'
import type { CourseAudioChange, CourseAudioSound } from './courseAudio'
import type { AddToAutoSyncResult, AutoSyncStatus, ConnectRepoResult, CopyAsMode, CopyAsRich, CreateVaultLauncherRequest, CreateWorkspaceLauncherRequest, FavoriteCopiesStatus, FavoriteElementsSaveRequest, FocusFolder, GithubAuthStatus, GithubInstalledRepo, LauncherListItem, ListScope, PageMenuAction, PageMenuArg, MemoryTabFacts, VaultAppSidebarStart, VaultAppSummary, VaultLauncherStatus } from './types'
import type { LspHover, LspLocation, LspOpenRequest, LspOpenResponse, LspPositionRequest } from './lsp'
import type { LspHelpersState, LspInstallProgress, LspInstallResult } from './lspInstall'
import type { IconPackInfo, IconPacksRequest, IconPacksStatus } from './iconPacks'
import type { SystemHotkey } from './macosHotkeys'
import type { VaultIcons } from './vaultIcons'
import type { RendererCommand, RendererReply } from './automationNavigation'
import type { FilesOrderState, FilesSort } from './filesOrder'
import type { DeckFilePayload, DeckSettingsPayload, DeckTreePayload, DeckVaultConfig, FriendsBoardPayload } from './friendsApi'
import type { CopyDocsLinkRequest, CopyDocsLinkResult, DocsLinkRecoveryRequest, OpenFileLanding } from './links'

/** Result of `fs:backfill-created` (YAZ-6168): how many files were stamped and how many were skipped. */
export interface BackfillCreatedResult {
  written: number
  skipped: number
}

/**
 * A request main answers. `A` and `R` are phantom: at runtime only `kind`, `channel` and `arity`
 * exist. `arity` is checked against `A`, and the preload forwards exactly that many arguments,
 * which is what the hand-written bridge did.
 */
export interface Invoke<A extends unknown[], R> {
  readonly kind: 'invoke'
  readonly channel: string
  readonly arity: number
  readonly types?: (...args: A) => R
}

/** An event main sends; `T` is what the listener receives (`void` for nothing). */
export interface Push<T> {
  readonly kind: 'push'
  readonly channel: string
  readonly payload?: T
}

export const invoke = <A extends unknown[], R>(channel: string, arity: A['length']): Invoke<A, R> => ({ kind: 'invoke', channel, arity })
const push = <T = void>(channel: string): Push<T> => ({ kind: 'push', channel })

export const CONTRACT = {
  /** CLI navigation (YAZ-4502): main asks a window to show a target; the window says it is ready and replies once it shows it. */
  automation: {
    onRequest: push<RendererCommand>('automation:request'),
    ready: invoke<[ready: boolean], void>('automation:ready', 1),
    reply: invoke<[reply: RendererReply], void>('automation:reply', 1),
  },
  tree: invoke<[root: string], TreeResponse>('fs:tree', 1),
  /** Re-walk the active watcher for `root` and announce any missed events; resolves `true` if anything changed (YAZ-6439). */
  resync: invoke<[root: string], boolean>('fs:resync', 1),
  readFile: invoke<[path: string], FileResponse>('fs:read', 1),
  /** The top of each page in `paths`, in their order (YAZ-2648 D6): only the head is read off disk, never the file. `null` for a path that is no page or could not be read; one never fails the rest. */
  readHeads: invoke<[paths: readonly string[]], (FileHead | null)[]>('fs:read-heads', 1),
  /**
   * The top of a `text` kind file for its hover card (YAZ-3508): at most `TEXT_HEAD_READ_BYTES` off disk, cut to
   * `TEXT_HEAD_LINES` lines, never the whole file. Refused as `readFile` would refuse the file: `TOO_LARGE` over
   * `MAX_FILE_BYTES`, `IO_ERROR` for bytes that are not UTF-8 or hold a NUL (in the part read).
   */
  readTextHead: invoke<[path: string], TextHead>('fs:read-text-head', 1),
  readPdf: invoke<[path: string], PdfResponse>('fs:read-pdf', 1),
  readImage: invoke<[path: string], ImageResponse>('fs:read-image', 1),
  writeFile: invoke<[req: FileWriteRequest], FileWriteResponse>('fs:write', 1),
  createDir: invoke<[req: CreateDirRequest], CreateDirResponse>('fs:create-dir', 1),
  createFile: invoke<[req: string | CreateFileRequest], CreateFileResponse>('fs:create-file', 1),
  /**
   * The door (YAZ-2677 🔒 D4, R17): the next ID of the vault that holds `path`, for a caller that
   * must know it before its page exists (`CreateFileRequest.id`). The number is saved before it is
   * answered, so one that is never used is a gap and no ID is given two times. Null where the vault
   * does not use IDs.
   */
  mintPageId: invoke<[path: string], string | null>('fs:mint-page-id', 1),
  /**
   * Today's daily page of `vault`, a vault of the calling window, found on disk or made (YAZ-4269 D2): for the button
   * when its index has none. One maker at a time on this Mac, the command too, so the two never make two pages.
   */
  makeDailyPage: invoke<[vault: string], FoundPage>('fs:make-daily-page', 1),
  /**
   * Opt-in backfill of permanent created dates (YAZ-6168): stamps `created:` on unstamped pages
   * and `created <iso>` on unstamped card files under `root`, using each file's current OS birthtime.
   */
  backfillCreated: invoke<[root: string], BackfillCreatedResult>('fs:backfill-created', 1),
  /** Bases property index for `root` (GRO-2129): full scan on first call, watcher-incremental after. */
  index: invoke<[root: string], IndexResponse>('fs:index', 1),
  /** The cold-start reconcile diff for `root` (Links E1c, GRO-2242); null before the first `index(root)` build. Read it AFTER the first index snapshot. */
  coldDiff: invoke<[root: string], ColdStartDiffResponse | null>('fs:cold-diff', 1),
  /** A local image or drawing under `root` (GRO-2139, YAZ-876): `ref` is a wikilink target or path, resolved root-relative, then by Obsidian's shortest-path rule. */
  readAsset: invoke<[root: string, ref: string], AssetResponse>('fs:read-asset', 2),
  /** Writes a drawing (string) or an image (bytes) under `root` (YAZ-876, YAZ-1661): explicit path, atomic; see `AssetWriteRequest`. */
  writeAsset: invoke<[req: AssetWriteRequest], AssetWriteResponse>('fs:write-asset', 1),
  /** An Image cell's "Paste a link" (YAZ-4802): one picture off the web, its bytes only; see `ImageDownloadRequest`. */
  downloadImage: invoke<[req: ImageDownloadRequest], ImageDownloadResponse>('fs:download-image', 1),
  /**
   * A NEW board (YAZ-3028 D9): an empty `.excalidraw` or `.drawio`, its content picked and stamped by
   * main, never over an existing file (`ALREADY_EXISTS`). `createFile` stays Markdown-only.
   */
  createBoard: invoke<[req: CreateBoardRequest], CreateBoardResponse>('fs:create-board', 1),
  /** A board's Info (YAZ-3028 D11): its dates off the file head, its size and mtime — never the whole file. A path that is no board → `UNSUPPORTED_EXTENSION`; a missing file → `NOT_FOUND`. */
  boardHead: invoke<[path: string], BoardHeadResponse>('fs:board-head', 1),
  /**
   * The drawing DOCUMENT's two doors (YAZ-3028 D2, Draw's 🔒 YAZ-1810): one per direction, the only way a
   * `.excalidraw` opened in a TAB reads and writes. A load is the scene plus the pictures it names; a
   * save lands new pictures in `assets/` BEFORE the scene, under the mtime guard. A page embed keeps `readAsset` / `writeAsset`.
   */
  drawing: {
    load: invoke<[req: DrawingLoadRequest], DrawingLoadResponse>('drawing:load', 1),
    save: invoke<[req: DrawingSaveRequest], DrawingSaveResponse>('drawing:save', 1),
    /** Resolve image fileIds from `<vault>/assets/` for an inline Excalidraw drawing (YAZ-5040). */
    resolveAssets: invoke<[req: DrawingResolveAssetsRequest], DrawingResolveAssetsResponse>('drawing:resolve-assets', 1),
    /** Land pasted image bytes into `<vault>/assets/` for an inline Excalidraw drawing (YAZ-5040). */
    landAssets: invoke<[req: DrawingLandAssetsRequest], DrawingLandAssetsResponse>('drawing:land-assets', 1),
    /** The RESOLVED library folder (YAZ-3038, Draw's 🔒 YAZ-1775 D5): the setting, or `<userData>/library` — only main knows where userData is. */
    libraryFolder: invoke<[], string>('drawing:library-folder', 0),
  },
  /** The draw.io DIAGRAM document's two doors (YAZ-3028 D2, Draw's 🔒 YAZ-1802 D6): the XML text and its mtime. */
  diagram: {
    load: invoke<[req: DiagramLoadRequest], DiagramLoadResponse>('diagram:load', 1),
    save: invoke<[req: DiagramSaveRequest], DiagramSaveResponse>('diagram:save', 1),
  },
  /** A board's read-only switch, in the file (YAZ-3076 D1): one key or attribute, an atomic write, refused with `CONFLICT` when the file moved on. */
  setBoardReadOnly: invoke<[req: BoardReadOnlyRequest], BoardReadOnlyResponse>('board:set-read-only', 1),
  /** A drawing's pictures moved out to `assets/` or its own folder (`folder`, demo round 3), or taken back inside (YAZ-3943 D5): one atomic write, refused with `CONFLICT` when the file moved on. */
  setBoardPictures: invoke<[req: BoardPicturesRequest], BoardPicturesResponse>('board:set-pictures', 1),
  /** A drawing's "Link preview on hover" switch (YAZ-3943 demo 2): one atomic write, refused with `CONFLICT` when the file moved on. */
  setBoardHoverLinks: invoke<[req: BoardHoverLinksRequest], BoardReadOnlyResponse>('board:set-hover-links', 1),
  setBoardFoldArrows: invoke<[req: BoardFoldArrowsRequest], BoardReadOnlyResponse>('board:set-fold-arrows', 1),
  setBoardHoverOutline: invoke<[req: BoardHoverOutlineRequest], BoardReadOnlyResponse>('board:set-hover-outline', 1),
  /**
   * This Mac's list of pictures folders OUTSIDE a vault the app may write to (YAZ-3943 demo round 3; `AppState.approvedPictureFolders`,
   * `ipc/pictureFolders.ts`): a board's "Allow" sheet and Settings › Files & Links › "Allowed picture folders". `allow` checks the
   * path like a pick (`isValidPicturesFolder`, not a system folder, both at its real place) and refuses `BAD_REQUEST`; `remove` takes it off the list only.
   * Each answers the list after it.
   */
  pictureFolders: {
    list: invoke<[], string[]>('picture-folders:list', 0),
    allow: invoke<[folder: string], string[]>('picture-folders:allow', 1),
    remove: invoke<[folder: string], string[]>('picture-folders:remove', 1),
  },
  /** Native open-directory dialog parented to the calling window (GRO-2163). */
  pickFolder: invoke<[], PickFolderResponse>('dialog:pick-folder', 0),
  /**
   * A board's own pictures folder (YAZ-3943 demo round 3): the same dialog, opened on the board's folder or the vault. It answers a
   * vault-relative folder for a pick in the vault, and an absolute one for a pick outside it (remembered, or approved at once with
   * `approveNow`). The vault itself, a system folder, a hidden folder or node_modules, each at its real place, is `BAD_REQUEST`.
   */
  pickPicturesFolder: invoke<[req: PickPicturesFolderRequest], PickPicturesFolderResponse>('dialog:pick-pictures-folder', 1),
  /** Native save sheets, parented to the calling window, each with its write in the same door (YAZ-3028). */
  dialog: {
    /** File › Export Drawing… (Draw's YAZ-1821): pick a place, then the standalone `.excalidraw` is written there; `{ cancelled }` writes nothing. */
    saveDrawing: invoke<[req: SaveDrawingRequest], SaveDrawingResponse>('dialog:save-file', 1),
    /** A diagram's Export Image… (Draw's YAZ-1802 D9): a PNG / SVG sheet; the picked extension decides which picture is written. */
    saveImage: invoke<[req: SaveImageRequest], SaveDrawingResponse>('dialog:save-image', 1),
    /** A drawing's PDF (YAZ-3943 D6): a PDF sheet, then one page the size of the drawing, printed from the SVG in a hidden window. */
    savePdf: invoke<[req: SavePdfRequest], SaveDrawingResponse>('dialog:save-pdf', 1),
    /** The Components tab's Import (YAZ-3038, Draw's YAZ-1833): pick one `.excalidraw` outside the vault and get its bytes; `{ cancelled }` reads nothing. */
    openDrawing: invoke<[], OpenDrawingResponse>('dialog:open-file', 0),
  },
  /** The canvas panel's cross-vault media library over `<library>/media.json` and the Image Studio's providers (YAZ-3038; Draw's 🔒 YAZ-1775 D4 / D5). */
  media: {
    /** List / add / remove; every verb answers the list it produced. */
    favorites: invoke<[req: MediaFavoritesRequest], StoredMediaItem[]>('media:favorites', 1),
    /** List, record an add, or add a word (YAZ-4157); every verb answers the whole library. */
    used: invoke<[req: MediaUsedRequest], MediaLibraryFile>('media:used', 1),
    /** A library file changed (any `media-*.json`, or the old `media.json`): any vault, any writer, any Mac. */
    onChanged: push('media:changed'),
    /** The favorites' own copies (YAZ-4363): how many favorites, how many saved, how many still saving, and their size. */
    favoriteCopies: invoke<[], FavoriteCopiesStatus>('media:favorite-copies', 0),
    /** A favorite's elements copy (YAZ-4370: a library item, a shape, a component), as a component fragment's text; null = none. */
    favoriteElements: invoke<[itemKey: string], string | null>('media:favorite-elements', 1),
    /** Keep the Add panel's copy of a shape favorite with none yet (YAZ-4370); answers whether it was kept. */
    saveFavoriteElements: invoke<[req: FavoriteElementsSaveRequest], boolean>('media:save-favorite-elements', 1),
    /** The shape favorites with no copy yet: the Add panel builds and saves them (YAZ-4370). */
    favoritesForPanel: invoke<[], string[]>('media:favorites-for-panel', 0),
    /** Federated search: main fetches, curates and caches, so the renderer never holds a key or reaches a provider. */
    search: invoke<[req: MediaSearchRequest], MediaSearchResponse>('media:search', 1),
    /** One tile's picture as a dataURL, from main's 24 h disk cache when it is there. */
    preview: invoke<[req: MediaPreviewRequest], MediaPreviewResponse>('media:preview', 1),
    /** The full-size bytes, NEVER cached: they are about to become an `assets/` file. */
    import: invoke<[req: MediaImportRequest], MediaImportResponse>('media:import', 1),
    /** Every named item of Excalidraw's public libraries (YAZ-4157 demo 6K), from main's 24 h cache when it is there. */
    drawingIndex: invoke<[], MediaDrawingIndexResponse>('media:drawing-index', 0),
    /** One library item's elements, to draw its tile and to put it on the board. */
    drawing: invoke<[req: MediaDrawingRequest], MediaDrawingResponse>('media:drawing', 1),
    /**
     * The downloaded icon packs (YAZ-4359, `main/media/iconPacks.ts`): `status`, `download` (also "Download the rest"),
     * `stop`, `check` ("Check for new icons"), `remove`. Each answers the status after it; `download` and `check`
     * resolve when their run ends and never reject for a failed download (the status says why).
     */
    packs: invoke<[req: IconPacksRequest], IconPacksStatus>('media:packs', 1),
    /** Every status change of the packs, to every window: each pack done, a run starting or ending. */
    onPacksProgress: push<IconPacksStatus>('media:packs-progress'),
    /** Every pack the Add panel can name (YAZ-4360 Filter › Packs, YAZ-4361 the pack page): the Mac's, else Iconify's list. */
    packList: invoke<[], IconPackInfo[]>('media:pack-list', 0),
  },
  /** The canvas panel's cross-vault saved-component library over `<library>/components/` (YAZ-3038; Draw's 🔒 YAZ-1775 D5). */
  components: {
    /** The index, newest-updated first, reconciled against the folder. */
    list: invoke<[], ComponentItem[]>('components:list', 0),
    save: invoke<[req: ComponentSaveRequest], ComponentItem>('components:save', 1),
    read: invoke<[req: ComponentSlugRequest], ComponentReadResponse>('components:read', 1),
    /** The label only; both files keep their names. */
    rename: invoke<[req: ComponentRenameRequest], ComponentItem>('components:rename', 1),
    /** Both files to the OS trash, and the row out of the index. */
    delete: invoke<[req: ComponentSlugRequest], void>('components:delete', 1),
    /** The stored `<slug>.png` as a dataURL; `NOT_FOUND` when it is gone. */
    preview: invoke<[req: ComponentSlugRequest], string>('components:preview', 1),
    onChanged: push('components:changed'),
  },
  /** The secrets door (YAZ-3038; Draw's 🔒 YAZ-1775 D4): write and ask, never read — no channel answers a value. */
  secrets: {
    set: invoke<[req: SecretSetRequest], void>('secrets:set', 1),
    has: invoke<[req: SecretHasRequest], boolean>('secrets:has', 1),
  },
  /**
   * Friends backend (YAZ-6219): Cloudflare D1 API + Mac stats sender + card importer + deep-link push.
   * Tokens stay in main process; renderers never see GitHub or Friends session tokens.
   */
  friends: {
    status: invoke<[], FriendsSendView>('friends:status', 0),
    board: invoke<[force?: boolean], { ok: true; board: FriendsBoardPayload } | { ok: false; error: string }>('friends:board', 1),
    updatePrefs: invoke<
      [prefs: { vaults?: string[]; zone?: string | null; nickname?: string | null }],
      { ok: true; vaults: string[]; zone: string | null; nickname: string | null } | { ok: false; error: string }
    >('friends:update-prefs', 1),
    uploadAvatar: invoke<
      [payload: { contentType: string; dataBase64: string }],
      { ok: true; avatarUrl: string; hasCustomAvatar: true } | { ok: false; error: string }
    >('friends:upload-avatar', 1),
    deleteAvatar: invoke<
      [],
      { ok: true; avatarUrl: string | null; hasCustomAvatar: false } | { ok: false; error: string }
    >('friends:delete-avatar', 0),
    createInvite: invoke<[], { ok: true; code: string; link: string; expiresAt: string } | { ok: false; error: string }>('friends:create-invite', 0),
    acceptInvite: invoke<[code: string], { ok: true; result: unknown } | { ok: false; error: string }>('friends:accept-invite', 1),
    removeFriend: invoke<[userId: number, block?: boolean], { ok: true } | { ok: false; error: string }>('friends:remove-friend', 2),
    createGroup: invoke<[name: string], { ok: true; id: string; name: string; inviteCode: string; link: string } | { ok: false; error: string }>('friends:create-group', 1),
    renameGroup: invoke<[groupId: string, name: string], { ok: true; name: string } | { ok: false; error: string }>('friends:rename-group', 2),
    removeMember: invoke<[groupId: string, userId?: number], { ok: true; deleted?: boolean } | { ok: false; error: string }>('friends:remove-member', 2),
    banMember: invoke<[groupId: string, userId: number], { ok: true } | { ok: false; error: string }>('friends:ban-member', 2),
    unbanMember: invoke<[groupId: string, userId: number], { ok: true } | { ok: false; error: string }>('friends:unban-member', 2),
    rotateGroupInvite: invoke<[groupId: string], { ok: true; inviteCode: string; link: string } | { ok: false; error: string }>('friends:rotate-group-invite', 1),
    shareCards: invoke<
      [input: { groupId?: string; toUserIds?: number[]; folderName?: string; cards: { title: string; markdown: string; note?: string | null }[] }],
      { ok: true; count: number } | { ok: false; error: string }
    >('friends:share-cards', 1),
    setCardState: invoke<[cardId: string, status: 'pending' | 'accepted' | 'dismissed'], { ok: true } | { ok: false; error: string }>('friends:set-card-state', 2),
    setFolderState: invoke<[folderId: string, status: 'pending' | 'accepted' | 'dismissed'], { ok: true } | { ok: false; error: string }>('friends:set-folder-state', 2),
    deleteSharedCard: invoke<[cardId: string], { ok: true } | { ok: false; error: string }>('friends:delete-shared-card', 1),
    importCards: invoke<
      [input: { root: string; dir: string; cards: { id: string; title: string; markdown: string; senderLogin: string; upNext?: boolean; attachments?: { name: string; mime: string; dataBase64: string }[] }[]; createFolder?: string }],
      { ok: true; paths: string[] } | { ok: false; error: string }
    >('friends:import-cards', 1),
    deleteMe: invoke<[], { ok: true } | { ok: false; error: string }>('friends:delete-me', 0),
    setVaultIncluded: invoke<
      [vaultPath: string, included: boolean],
      { ok: true; knownVaults: { path: string; name: string; included: boolean }[] } | { ok: false; error: string }
    >('friends:set-vault-included', 2),
    getDeckSettings: invoke<[], { ok: true; settings: DeckSettingsPayload } | { ok: false; error: string }>('friends:get-deck-settings', 0),
    saveDeckSettings: invoke<
      [input: DeckSettingsPayload],
      { ok: true; settings: DeckSettingsPayload } | { ok: false; error: string }
    >('friends:save-deck-settings', 1),
    listInstallableRepos: invoke<[], { ok: true; repos: DeckVaultConfig[] } | { ok: false; error: string }>('friends:list-installable-repos', 0),
    browseDeckTree: invoke<
      [ownerId: number, repo: string],
      { ok: true; tree: DeckTreePayload } | { ok: false; error: string }
    >('friends:browse-deck-tree', 2),
    browseDeckFile: invoke<
      [ownerId: number, repo: string, path: string],
      { ok: true; file: DeckFilePayload } | { ok: false; error: string }
    >('friends:browse-deck-file', 3),
    browseDeckAsset: invoke<
      [ownerId: number, repo: string, path: string],
      { ok: true; mime: string; dataBase64: string } | { ok: false; error: string }
    >('friends:browse-deck-asset', 3),
    onInviteLink: push<{
      kind: 'friend' | 'group'
      code: string
      status?: 'accepted' | 'pending-auth' | 'error'
      result?: unknown
      error?: string
    }>('friends:invite-link'),
  },
  /** Targeted mutators (not a generic patch) so several windows never lose each other's writes. */
  state: {
    get: invoke<[], AppState>('state:get', 0),
    setSettings: invoke<[settings: SettingsState], void>('state:set-settings', 1),
    /** This Mac's settings folder (YAZ-3276 D2): the path, or null for this Mac only, and whether a chosen folder is missing now (D5). */
    settingsFolder: invoke<[], { folder: string | null; missing: boolean }>('state:settings-folder', 0),
    /** Point the settings at a folder, or null for this Mac only (YAZ-3276 D6): a folder with another Mac's file wins; an empty one takes this Mac's settings. */
    setSettingsFolder: invoke<[folder: string | null], void>('state:set-settings-folder', 1),
    /**
     * The Mac's own keys as this Mac has them (YAZ-3397 D3): `shared/macosHotkeys.ts` with the user's System
     * Settings choices laid over it. Read when Settings › Hotkeys shows; off macOS, no rows.
     */
    systemHotkeys: invoke<[], SystemHotkey[]>('state:system-hotkeys', 0),
    /** The tab board's canvas (YAZ-3343 D1): the switch, moved cards, forgotten cards (Tidy up). Sent on a drop or a click, never on each pointer move. */
    setTabCanvas: invoke<[patch: TabCanvasPatch], void>('state:set-tab-canvas', 1),
    /** The card course's place, finished chapters, offers, Mute and Speed (YAZ-5120): only the fields the patch names. Per machine. */
    setCourse: invoke<[patch: CoursePatch], void>('state:set-course', 1),
    /** The Favorites order of the window's vaults (YAZ-2631 D1); main merges it into the one list. */
    setFavoritesOrder: invoke<[roots: readonly string[], paths: readonly string[]], void>('state:set-favorites-order', 2),
    /** The focus order of the window's vaults (YAZ-2702 Decision 3); main merges it into the one list, as it does the Favorites order. */
    setFocusOrder: invoke<[roots: readonly string[], paths: readonly string[]], void>('state:set-focus-order', 2),
    /** Prepend to recents (de-duplicated, capped). */
    pushRecent: invoke<[path: string], void>('state:push-recent', 1),
    /** Drop a folder from recents (its directory vanished on disk, C2 — GRO-2164); unknown path is a no-op. */
    removeRecent: invoke<[path: string], void>('state:remove-recent', 1),
    /** Merge into `folders[root]`; missing root entries are created with defaults. `name` is cleaned main-side (YAZ-1974). */
    setFolder: invoke<[root: string, patch: FolderPatch], void>('state:set-folder', 2),
    /** Replace the fold keys for one file; an empty list removes the entry. The preload sends a copy of `keys`. */
    setFolds: invoke<[root: string, file: string, keys: readonly string[]], void>('state:set-folds', 3),
    /** What one page's table of contents is built from (YAZ-2700 D14): `headings`, `bullets`, or `null` for Auto, which removes the entry. */
    setTocSource: invoke<[root: string, file: string, source: TocSource | null], void>('state:set-toc-source', 3),
    /** Replace the folded rows of one page's table of contents (YAZ-3939 D1); an empty list removes the entry. The preload sends a copy of `keys`. */
    setTocFolds: invoke<[root: string, file: string, keys: readonly string[]], void>('state:set-toc-folds', 3),
    /** One code file's "Table of contents" switch (YAZ-2950, YAZ-3506): `true` or `false`, and each is stored. Only the delete of the file removes the entry. A page's switch is in its frontmatter (YAZ-4094 G4). */
    setTocSwitch: invoke<[root: string, file: string, on: boolean], void>('state:set-toc-switch', 3),
    /** Replace the collapsed group keys for one base view (`<basePath>::<viewName>`); an empty list removes the entry. The preload sends a copy of `collapsed`. */
    setBaseGroups: invoke<[root: string, key: string, collapsed: readonly string[]], void>('state:set-base-groups', 3),
    /** Fired in every window after any change. */
    onChange: push<AppState>('state:changed'),
  },
  hotkeys: {
    /**
     * A key recorder in the calling window is listening, or stopped (YAZ-3397 D6): while any is, main builds
     * the menu with NO key, so the keys pressed reach the page — on macOS a menu key fires before the page
     * hears it, and recording ⌘W must not close the tab. A window that closes or reloads stops by itself.
     */
    recording: invoke<[on: boolean], void>('hotkeys:recording', 1),
    /**
     * A drawing opened over a page in the calling window, or closed (YAZ-3564 K9): while it is open, main builds the
     * menu as for a drawing tab, so ⌘D duplicates instead of going to your place. A reload or close ends it by itself.
     */
    drawingInFront: invoke<[on: boolean], void>('hotkeys:drawing-in-front', 1),
    /**
     * No page is on show in the calling window, or one is again (YAZ-5041): the Inbox tab or the blank tab is in front.
     * The window's stored `file` is still the tab under it (for restore), so main builds the menu as for no tab while
     * this is on: the board items grey, and no tab's key picks (YAZ-3564 K9). A reload or close ends it by itself.
     */
    noPageInFront: invoke<[on: boolean], void>('hotkeys:no-page-in-front', 1),
  },
  window: {
    /** Who am I: main answers from `AppState.windows` by the `?win=<id>` in the window's URL. */
    identity: invoke<[], WindowIdentity>('window:identity', 0),
    /** Record this window's folder/file/tabs and chrome; main re-enforces the tabs invariant (GRO-2232). */
    setIdentity: invoke<[patch: Partial<Omit<WindowIdentity, 'id'>>], void>('window:set-identity', 1),
    open: invoke<[opts: OpenWindowOptions], void>('window:open', 1),
    /** `⌘⇧N` (GRO-2167): a new window on the same vaults, with NO tab — the blank tab and the search (YAZ-3343 replaced YAZ-2951 D5's copy). */
    duplicate: invoke<[], void>('window:duplicate', 0),
    /**
     * A tab's "Move to new window" (YAZ-2933): a new window on the caller's vaults with only `path` in it, sidebar hidden.
     * `carry` is what the tab takes along, handed to the new window once and never stored: its page view
     * (YAZ-2951 D2: the page starts with `carry.view`) and its display name (YAZ-2949 D7).
     */
    popOut: invoke<[path: string, carry?: PopOutCarry], void>('window:pop-out', 2),
    /**
     * A tab's "Move to ▸ <window>" (YAZ-3091 D1, D2): hand `path` with its `carry` to the open window `to`.
     * Main checks that `to` is live and shows a vault of `path`, raises it, and pushes `link:take-tab` to it.
     */
    moveTo: invoke<[to: string, path: string, carry?: PopOutCarry], void>('window:move-to', 3),
    /**
     * The Inbox tab's "Move to new window" and the sidebar Inbox row's "Open in new window" (YAZ-5054): a new window on
     * the caller's vaults with no page tab, the sidebar hidden, and `link:take-inbox` pushed to it with `carry`.
     */
    inboxToNewWindow: invoke<[carry: InboxCarry], void>('window:inbox-to-new-window', 1),
    /** The Inbox tab's "Move to ▸ <window>" (YAZ-5054): main checks `to` is live and shows `carry.root`, raises it, pushes `link:take-inbox`. */
    moveInboxTo: invoke<[to: string, carry: InboxCarry], void>('window:move-inbox-to', 2),
    /** A card of another window on the tab board (YAZ-3343 D3): raise `to` and make its tab `ref` active. */
    focusTab: invoke<[to: string, ref: TabRef], void>('window:focus-tab', 2),
    /** The ✕ of another window's cards, and Kill all with "Show all windows" on (YAZ-3343 D3, D10): window `to` closes these tabs itself. */
    closeTabs: invoke<[to: string, refs: readonly TabRef[]], void>('window:close-tabs', 2),
    /**
     * A card dropped in another window's frame (YAZ-3343 D13): window `from` sends its tab `ref` to the window `to`, as "Move to ▸" does.
     * Main checks that both are live and that `to` shows a vault of the page; `from` may be the caller.
     * A tab dropped on the caller's strip (YAZ-3637 D4) names the slot `at` it lands in; absent = the end, quietly.
     * A tab board card let go on the caller's strip (YAZ-3808 6H) names its slot and `background`: it lands there, quietly.
     */
    moveTab: invoke<[from: string, to: string, ref: TabRef, at?: number, background?: boolean], void>('window:move-tab', 5),
    /**
     * A tab of the strip let go where no surface took it (YAZ-3637 D1, D3, D5): `point` is where, on the screen. Main
     * answers `none` when the point is on an app window (that window's drop, or nothing); else a new window opens
     * there with `path` and its `carry`, sized as the caller, sidebar hidden — or, with `alone` (the caller's only
     * tab, nothing else open), the caller itself moves there.
     */
    tearOff: invoke<[path: string, carry: PopOutCarry, point: ScreenPoint, alone: boolean], TearOffResult>('window:tear-off', 4),
    /** A window frame's name on the tab board (YAZ-3343 D14): name the open window `id`, or `null` to go back to its automatic label. Any window can name any open window. */
    setName: invoke<[id: string, name: string | null], void>('window:set-name', 2),
    /**
     * "Close window" in a frame's menu on the tab board (YAZ-3343 D21): the open window `id` closes by its REAL
     * close, so its flush handshake saves its unsaved text first. Never the caller (it has `close-self`).
     */
    closeOther: invoke<[id: string], void>('window:close-other', 1),
    /**
     * "New window" from the tab board's empty canvas (YAZ-3343 D22, D23): a window on the CALLER's vaults with no tab,
     * HIDDEN until the user shows it from the board (the board keeps the focus). Answers the new window's id.
     */
    openBehind: invoke<[], string>('window:open-behind', 0),
    /**
     * The vault chip on an EMPTY window's frame on the tab board (YAZ-3343 D22): window `id` — live, with NO
     * tab — shows these vaults instead. Main checks and pushes `link:set-roots`; that window switches itself.
     */
    setRoots: invoke<[id: string, roots: readonly string[]], void>('window:set-roots', 2),
    /** "Move to new window" on ANOTHER window's card of the tab board (YAZ-3343 D37): window `from` moves its tab `ref` to a new window itself, quietly (its text saved first). */
    popOutTab: invoke<[from: string, ref: TabRef], void>('window:pop-out-tab', 2),
    /**
     * A tab board card dropped in the frame of window `to`, which does not show the card's vault (YAZ-3808 6B), after
     * the user said Add: window `to` adds `vault` itself, by its own rules, then takes the tab `ref` of window `from`,
     * quietly, as a board move does. Main checks both windows and pushes `link:add-vault-and-take`.
     */
    addVaultAndTake: invoke<[to: string, vault: string, from: string, ref: TabRef], void>('window:add-vault-and-take', 4),
    /**
     * A tab of another window over the caller's tab strip (YAZ-3808 6A6): the caller comes to the front, with no focus,
     * so the gap opens on a window that shows. The focus comes with the tab, at the drop.
     */
    raise: invoke<[], void>('window:raise', 0),
    /** A frame's "Show window" on the tab board (YAZ-3343): a window the board made, still hidden, shows and takes the focus. */
    showWindow: invoke<[id: string], void>('window:show', 1),
    /** A card menu's tab action on ANOTHER window's card (YAZ-3343): window `to` runs `action` on its tab `ref` itself. */
    tabAction: invoke<[to: string, ref: TabRef, action: TabAction], void>('window:tab-action', 3),
    /** The tab board's highlight on ANOTHER window's card (YAZ-3343 D33): window `to` lights that tab in its strip; `null` puts it out. A glance: dropped for a window that is not live. */
    highlightTab: invoke<[to: string, ref: TabRef | null], void>('window:highlight-tab', 2),
    /** The windows the tab board made that are still hidden (YAZ-3343), read when a board opens. */
    hiddenWindows: invoke<[], string[]>('window:hidden-windows-now', 0),
    /** The windows minimized in the Dock now (YAZ-3343 D23): the board tags their frames. */
    minimizedWindows: invoke<[], string[]>('window:minimized-windows-now', 0),
    /**
     * A "Move to ▸" row under the pointer or the keyboard (YAZ-3091 D8): the open window `to` glows, so you see which
     * window the row means; `null` puts it out. Main keeps one lit window per caller and puts it out when either closes.
     */
    highlight: invoke<[to: string | null], void>('window:highlight', 1),
    /** This window glows (`true`) or stops (`false`) because a "Move to ▸" row of another window points at it (YAZ-3091 D8). */
    onGlow: push<boolean>('window:glow'),
    /** The windows the tab board made that are still HIDDEN (YAZ-3343), to every window on each change: the board tags their frames. */
    onHiddenWindows: push<string[]>('window:hidden-windows'),
    /** The windows minimized in the Dock (YAZ-3343), to every window on each change. */
    onMinimizedWindows: push<string[]>('window:minimized-windows'),
    /** The vault switcher's one door (YAZ-1767 🔒 D1, D9): raise that vault's windows, else the EMPTY caller takes it, else open a new one on it, blank (YAZ-3487 D1, D7); `false` = the folder is gone and was pruned from the MRU. */
    openRecent: invoke<[path: string], boolean>('window:open-recent', 1),
    /** "Open by itself" (YAZ-2858 D1): raise the window that shows ONLY this vault, else the EMPTY caller takes it, else open a new one on it, blank (YAZ-3487 D1, D7); a workspace window that shows it does not count and does not change. `false` = the folder is gone and was pruned from the MRU. */
    openAlone: invoke<[path: string], boolean>('window:open-alone', 1),
    /** Tabs closed in THIS window (YAZ-3487 D10): main puts their pages in "Recently closed" of the window's vaults. */
    pageClosed: invoke<[files: readonly string[]], void>('window:page-closed', 1),
    /** "Remove from Recently closed" / "Clear Recently closed" (YAZ-3487 D14): drop these pages, or with null every closed page of THIS window's vaults. */
    forgetClosed: invoke<[files: readonly string[] | null], void>('window:forget-closed', 1),
    /** Open a saved set of vaults (YAZ-2602 D8, S65, S66): raise the window that shows exactly its vaults, else open one on them; a vault whose folder is gone is left out and named in `missing`; `opened: false` = no folder is left. */
    openSet: invoke<[id: string], OpenSetResult>('window:open-set', 1),
    /** Save THIS window's vaults as a set under `name` (S63); the same name replaces. `false` = refused: fewer than two vaults, an empty name, or a new name when MAX_VAULT_SETS exist (R12). */
    saveSet: invoke<[name: string], boolean>('window:save-set', 1),
    /** Rename a saved set (S67); `false` = refused: an unknown id, an empty name, or a name another set has. */
    renameSet: invoke<[id: string, name: string], boolean>('window:rename-set', 2),
    /** Forget a saved set (S67); the folders are not touched. */
    removeSet: invoke<[id: string], void>('window:remove-set', 1),
    /**
     * Save THIS window's tabs as a session (YAZ-3147 D2, S1): main reads them from the window's own entry,
     * copies and display names included, and keeps the vaults that hold them. With `replaceId` ("Update with
     * open tabs", S28) that session keeps its id and name and takes the tabs. Answers the session's id, or
     * `null` = refused: no tab, an empty name, an unknown `replaceId`, or a new session when MAX_SESSIONS exist (S7).
     */
    saveSession: invoke<[name: string, replaceId?: string], string | null>('window:save-session', 2),
    /** "Restore session" (D3): the session's tabs whose file exists, its vaults whose folder exists, and one missing path per tab that is gone (S20). It becomes the last used (S26). */
    restoreSession: invoke<[id: string], RestoreSessionResult>('window:restore-session', 1),
    /** Rename a session (S12); `false` = an unknown id or an empty name. Two sessions can have one name (S10). */
    renameSession: invoke<[id: string, name: string], boolean>('window:rename-session', 2),
    /** "Remove from session" (S30): the session keeps only `tabs`, checked as a window's strip is; `false` = an unknown id. */
    setSessionTabs: invoke<[id: string, tabs: StoredTab[]], boolean>('window:set-session-tabs', 2),
    /** "Delete session" (S32); no file and no tab changes. */
    removeSession: invoke<[id: string], void>('window:remove-session', 1),
    /** Close THIS window through the REAL close path, so the flush handshake runs (GRO-2232). */
    closeSelf: invoke<[], void>('window:close-self', 0),
    /**
     * A Files window (YAZ-3357 D5, D6): on the vault `root`, or with null on every vault of THIS window. It opens flush
     * left of this window, as tall, as wide as the sidebar. The vault menu's "Open in Files window"; ⌘⇧W is main's own.
     */
    openFiles: invoke<[root: string | null], void>('window:open-files', 1),
    /**
     * A click in THIS Files window (YAZ-3357 D2, D7): main picks the full window that shows the page's vault — the one
     * focused last, else the first — or opens one, pushes `link:open-from-files` to it and raises it by `action`'s rule.
     */
    openFromFiles: invoke<[action: FilesAction], void>('window:open-from-files', 1),
    /** Tabs Mission Control opens (`true`) or closes in THIS Files window (YAZ-3357 D3): main makes it wide, or narrow again. */
    filesWide: invoke<[open: boolean], void>('window:files-wide', 1),
    /** THIS Files window's floating preview (YAZ-3357 D9): main shows its popup beside the window at `req`, inactive; `null` hides it. */
    filesPreview: invoke<[req: FilesPreviewRequest | null], void>('window:files-preview', 1),
    /**
     * "Make full window" in THIS Files window (YAZ-3357 D13): a full window opens where it stands, on its
     * vaults and lens, on the blank tab with the caret in the search, and the Files window closes.
     */
    filesToNormal: invoke<[], void>('window:files-to-normal', 0),
    /**
     * THIS Files window's zoom menu opened (true) or closed (false) (YAZ-3444). While it is open, a new App size leaves
     * this window's size, so the menu stays under the pointer; the close gives it the width that keeps its page width.
     * A full window is refused: its size never follows the App size.
     */
    filesZoomMenu: invoke<[open: boolean], void>('window:files-zoom-menu', 1),
  },
  /** Menu gestures from the main process (B3, GRO-2161; tabs GRO-2232): main sends them to the focused window only. */
  menu: {
    /** File › Open Folder… (⌘⇧O): run the pick-folder flow. */
    onOpenFolder: push('menu:open-folder'),
    /** File › Open Recent chose `path`: Welcome switches in place, a vault window opens it beside (YAZ-1914). */
    onOpenRoot: push<string>('menu:open-root'),
    /** File › Search Vault (⌘K): focus the sidebar search bar (YAZ-804). */
    onSearch: push('menu:search'),
    /** File › Explore Vault… (⌘⇧F, YAZ-2571): open the explore stack, or add a search layer on top of it. */
    onExplore: push('menu:explore'),
    /** File › Switch Vault… (⌘O): open the sidebar header's vault switcher, un-collapsing the sidebar first (YAZ-1767 D8). */
    onSwitchVault: push('menu:switch-vault'),
    /** Yaseen Docs › Settings… (⌘,): open the settings dialog (YAZ-1679). */
    onSettings: push('menu:settings'),
    /** View › Toggle Sidebar (YAZ-1280). */
    onToggleSidebar: push('menu:toggle-sidebar'),
    /** View › Zoom In / Out / Actual Size (⌘+ / ⌘− / ⌘0): the renderer routes it to the focused page or the app (YAZ-1710). */
    onZoom: push<ZoomStep>('menu:zoom'),
    /** File › Close Tab (⌘W): close the active tab (GRO-2232). */
    onCloseTab: push('menu:close-tab'),
    /** Window › Next Tab (⌃Tab / ⌘⇧]): activate the tab to the right (GRO-2232). */
    onNextTab: push('menu:next-tab'),
    /** Window › Previous Tab (⌃⇧Tab / ⌘⇧[): activate the tab to the left (GRO-2232). */
    onPrevTab: push('menu:prev-tab'),
    /** Window › Tab Overview (⌘⇧M): show every open tab of the window at once, or go back to the page (YAZ-2648 D5). */
    onTabOverview: push('menu:tab-overview'),
    /** Window › Back (⌘⌥←): the window's Back list steps back (YAZ-3647 D7). */
    onBack: push('menu:back'),
    /** Window › Forward (⌘⌥→): the window's Back list steps forward again (YAZ-3647 D7). */
    onForward: push('menu:forward'),
    /** Window › Open Back in New Tab (no key by default): the nearest step behind, in a new tab behind this one (YAZ-4156 7). */
    onBackNewTab: push('menu:back-new-tab'),
    /** Window › Open Forward in New Tab (no key by default): the nearest step ahead, in a new tab behind this one (YAZ-4156 7). */
    onForwardNewTab: push('menu:forward-new-tab'),
    /** File › New Tab (⌘T): show the one blank tab, with the caret in the sidebar's search bar (YAZ-2655 D10, D11). */
    onNewTab: push('menu:new-tab'),
    /** File › New Window (⌘⇧N): the focused window calls `window.duplicate`, which opens a window on its vaults with no tab (YAZ-3343 D35). */
    onNewWindow: push('menu:new-window'),
    /** File › New… (⌘N, YAZ-3556 D1): open the New… box (a page, a drawing or a diagram). A window with no vault does nothing. */
    onNewItem: push('menu:new-item'),
    /** File › Show in Sidebar (⌘D, YAZ-3556 D1, D9): show the place of `settings.goTo`. A window with no vault does nothing. */
    onGoTo: push('menu:go-to'),
    /** File › Open Today's Daily Page (YAZ-3607 D11): open today's daily page, made first when today has none. A window with no vault does nothing. */
    onDailyPage: push('menu:daily-page'),
    /** Help › What's New… (YAZ-2976 D8): the window opens its "What's new" window. */
    onWhatsNew: push('menu:whats-new'),
    /** Help › Keys of This Tab… (YAZ-3564 K11): show the keys of the tab in front. */
    onKeySheet: push('menu:key-sheet'),
    // The board gestures from Draw's application menu (YAZ-3037, YAZ-3028 D10; Draw's 🔒 YAZ-1775 D10). The
    // renderer routes each to the VISIBLE board (`documents/boardCommand.ts`); main enables them only while
    // the focused window's active tab is a board of a kind they work for.
    /** File › Export Image… (⌘⇧E): a drawing opens the engine's export dialog; a diagram saves a PNG or SVG. */
    onExportImage: push('menu:export-image'),
    /** File › Export Excalidraw Drawing… (⌘⇧S, drawings only): write a standalone `.excalidraw`. */
    onExportDrawing: push('menu:export-drawing'),
    /** File › Share Link (⌘⇧L, any board): open the Share dialog for the visible board (YAZ-3040). */
    onShareLink: push('menu:share-link'),
    /** View › Canvas Background › a pick (drawings only): the visible drawing takes `color`. */
    onCanvasBackground: push<string>('menu:canvas-background'),
  },
  /** Deep links (E1, GRO-2171; portable Docs links YAZ-6786): main parses URLs (`shared/links.ts`) and routes them to the best window. */
  link: {
    /** A link resolved to this window: open `path` (or structured `OpenFileLanding` for folder pages, cards, inline drawings, lines). */
    onOpenFile: push<string | OpenFileLanding>('link:open-file'),
    /** A Docs link's item or vault was not found locally (YAZ-6786 D2): show actionable Sync / Folder recovery sheet. */
    onRecovery: push<DocsLinkRecoveryRequest>('link:recovery'),
    /** Another window moved a tab here (YAZ-3091 D1, D5): add it as a new active tab with its name and page view. */
    onTakeTab: push<MovedTab>('link:take-tab'),
    /** Another window moved its Inbox tab here, or opened one in this new window (YAZ-5054): open the Inbox, or go to the one open. */
    onTakeInbox: push<InboxCarry>('link:take-inbox'),
    /** Another window's tab board picked a tab of this window (YAZ-3343 D3): make it active (it is copy `ref.copy` of `ref.path`). */
    onFocusTab: push<TabRef>('link:focus-tab'),
    /** Another window's tab board closed tabs of this window (YAZ-3343 D3, D10). */
    onCloseTabs: push<TabRef[]>('link:close-tabs'),
    /** Another window's tab board moved this window's tab `ref` to the window `to` (YAZ-3343 D13): save it, send it with `window:move-to`, close it here. With `at` (YAZ-3637 D4) it lands at that slot of `to`'s strip, loud. */
    onSendTab: push<{ to: string; ref: TabRef; at?: number; background?: true }>('link:send-tab'),
    /** A tab board's vault chip picked this EMPTY window's vaults (YAZ-3343): show them, if it still has no tab. */
    onSetRoots: push<string[]>('link:set-roots'),
    /** A tab board of another window asked this one to move its tab `ref` to a new window, quietly (YAZ-3343): save it, pop it out behind. */
    onPopOutTab: push<TabRef>('link:pop-out-tab'),
    /** A tab board asked this window to add `vault`, then take the tab `ref` of window `from` (YAZ-3808 6B). */
    onAddVaultAndTake: push<{ vault: string; from: string; ref: TabRef }>('link:add-vault-and-take'),
    /** Another window's board highlights this window's tab `ref` (YAZ-3343): light it in the strip; `null` puts it out. */
    onHighlightTab: push<TabRef | null>('link:highlight-tab'),
    /** Another window's board asks a tab action of this window's tab `ref` (YAZ-3343): run it here. */
    onTabAction: push<{ ref: TabRef; action: TabAction }>('link:tab-action'),
    /** A Files window asked this window to act (YAZ-3357 D2): open the page, its history, its Share dialog, a review, an Inbox or a session. */
    onOpenFromFiles: push<FilesAction>('link:open-from-files'),
    /** A Vault App launcher asked this window to open a target view (`inbox` or `today`) in `root` (YAZ-5967, YAZ-6374). */
    onOpenTarget: push<{ root: string; target: 'inbox' | 'today' }>('link:open-target'),
    /** A Vault App or Workspace App asked this newly opened window to apply its Start View (YAZ-6682). */
    onSidebarStart: push<{ root?: string; sidebarStart: VaultAppSidebarStart }>('link:sidebar-start'),
    /** A link could not be opened (bad URL, unsupported, missing or non-regular file): show `message` unobtrusively. */
    onNotice: push<string>('link:notice'),
    /** Build and copy a portable Docs link (`https://docs.yaseenarshad.com/open#...`) with rich HTML + plain text (YAZ-6786). */
    copy: invoke<[req: CopyDocsLinkRequest], CopyDocsLinkResult>('link:copy', 1),
    /** Route a portable Docs URL (`https://docs.yaseenarshad.com/open#...`) or `yaseendocs://` URL directly in-app (YAZ-6786). */
    openDocsUrl: invoke<[url: string], void>('link:open-docs-url', 1),
    /** Route an existing absolute path to its own Vault App / window (replaces legacy `askToAdd`; YAZ-6786 D3). */
    openPathInVault: invoke<[req: { path: string; rootOverride?: string | null; isFolderPage?: boolean }], void>('link:open-path-in-vault', 1),
    /** Case A recovery (YAZ-6786 D2): run built-in GitHub sync pull on `vaultRoot`, re-resolve `url`, and open if found. */
    syncAndRetry: invoke<[req: { vaultRoot: string; url: string }], { ok: boolean; reason?: string }>('link:sync-and-retry', 1),
    /** Case B recovery (YAZ-6786 D2): pick an existing local folder via native dialog, register/open it, and resolve `url`. */
    pickFolderAndRetry: invoke<[req: { url: string }], { ok: boolean; cancelled?: true; reason?: string }>('link:pick-folder-and-retry', 1),
    /** This window's listeners above are on (YAZ-2589 A2): main sends the pushes it held while the page loaded. */
    ready: invoke<[], void>('link:ready', 0),
  },
  /** The file lifecycle (Links E1 GRO-2194, GRO-2272, YAZ-1674): each change is one invoke plus a push to EVERY window, its own included. */
  file: {
    /** In-app rename (Links E1 GRO-2194; folders E1b GRO-2241): same-directory, extension kind unchanged; never overwrites (`ALREADY_EXISTS`). */
    rename: invoke<[req: RenameFileRequest], RenameFileResponse>('fs:rename', 1),
    /** A title edit (YAZ-2420 🔒 D16): writes `title:`, then renames the page or folder to the name built from it; a changed path is repaired and pushed as `rename`'s is. */
    retitle: invoke<[req: RetitleRequest], RenameFileResponse>('fs:retitle', 1),
    /** Store/tab repair for a rename that ALREADY happened on disk (Links E1c, GRO-2242): `newPath` must exist, `oldPath` must not; pushes the same `file:renamed`. */
    repairRename: invoke<[req: RenameFileRequest], RenameFileResponse>('file:repair-rename', 1),
    /** Fired in every window after a successful rename or repair. */
    onRenamed: push<FileRenamedEvent>('file:renamed'),
    /** In-app delete (GRO-2272): to the SYSTEM TRASH only, never `fs.rm`; refuses dot-entries and the calling window's own root. Pages linking to it stay byte-identical. */
    delete: invoke<[req: DeleteRequest], DeleteResponse>('fs:delete', 1),
    /** The Undo of a delete (YAZ-3268 D16): an entry of the Trash back to its old place in a vault of the calling window. Never overwrites (`ALREADY_EXISTS`); `NOT_FOUND` when the entry left the Trash. No push: the watcher's add fills the tree. */
    putBack: invoke<[req: PutBackRequest], PutBackResponse>('fs:put-back', 1),
    /** Fired in every window after a successful delete. */
    onDeleted: push<FileDeletedEvent>('file:deleted'),
    /** Cut / Copy (YAZ-1674, D1): replace main's ONE app-wide clipboard with the ordered selection; nothing on disk is touched. */
    clip: invoke<[req: FileClipRequest], void>('fs:clip', 1),
    /** Paste INTO `targetDir` (YAZ-1674, D2–D4): per entry, a copy takes a free name, a cut moves through the rename pipeline; read `failed` for the notices. */
    paste: invoke<[req: PasteRequest], PasteResponse>('fs:paste', 1),
    /** A copy of one entry beside itself (YAZ-4592 S26): `copyEntry` into its own folder, a Paste of a Copy there, with neither clipboard touched. */
    duplicate: invoke<[req: DuplicateRequest], PasteResponse['pasted'][number]>('fs:duplicate', 1),
    /** The clipboard now, for a window that mounted after a clip: `{ count, op, paths }`, or null when empty. Never fails. */
    clipState: invoke<[], FileClipState>('fs:clip-state', 0),
    /** Finder's items dropped on a folder (YAZ-3253 D3, D9A): each MOVES in through the paste's move verb, or from another disk is copied; the app clipboard is untouched. */
    import: invoke<[req: ImportRequest], ImportResponse>('fs:import', 1),
    /** Rows dragged out to Finder (YAZ-3254 D4): main checks each path is in a vault of the calling window, then starts the OS drag (`startDrag`). */
    dragOut: invoke<[req: DragOutRequest], void>('fs:drag-out', 1),
    /** Files dropped anywhere in this window (YAZ-3263): main tells the window whose drag out they are, if another, that the drag landed in the app. Never asks anything. */
    droppedHere: invoke<[req: DroppedHereRequest], void>('fs:dropped-here', 1),
    /** Fired in the ONE window whose drag out another window of the app took (YAZ-3263): no box asks after it. */
    onDragLanded: push<DragLandedEvent>('file:drag-landed'),
    /** Fired in the ONE window whose drag out it was, when the mouse button comes up after it (YAZ-3294 D24, macOS): the drag's end, at once. */
    onDragEnded: push<DragEndedEvent>('file:drag-ended'),
    /** Fired in every window after every clipboard change (its own included); null = empty. */
    onClipChanged: push<FileClipState>('clip:changed'),
  },
  /** OS hand-offs (GRO-2274, YAZ-963, YAZ-1577), read-only: a path that no longer exists rejects `NOT_FOUND`. */
  shell: {
    /** Show `path` in the OS file manager, selected IN ITS PARENT (`shell.showItemInFolder`). */
    reveal: invoke<[req: RevealRequest], RevealResponse>('shell:reveal', 1),
    /** Open `path` in VS Code through `vscode://file/…` — `shell.openExternal`, never a spawned process (YAZ-963). */
    openVsCode: invoke<[req: RevealRequest], RevealResponse>('shell:openVsCode', 1),
    /**
     * Hand `path` to the OS default application (YAZ-1577) — how a tree row with no in-app viewer
     * (`kind: null`) opens. An OS refusal (`shell.openPath`'s returned message) rejects `IO_ERROR`
     * carrying that message.
     */
    openDefault: invoke<[req: RevealRequest], RevealResponse>('shell:openDefault', 1),
    /** Open a validated Markdown-link target through the OS; never creates an Electron window. */
    openLink: invoke<[req: OpenLinkRequest], void>('shell:open-link', 1),
  },
  /** Vault-local config in `<root>/.yaseendocs/` (Desktop J, GRO-2188): created lazily on first write; reading never creates it. */
  vaultConfig: {
    /** Parsed `<root>/.yaseendocs/<name>`, or null when the folder/file is missing; malformed JSON rejects `INVALID_CONFIG`. */
    read: invoke<[root: string, name: string], unknown>('vaultConfig:read', 2),
    /**
     * Creates `.yaseendocs/` on first write; atomic tmp+rename; pretty-printed JSON. `name` must be a plain `<stem>.json`.
     * `known` (YAZ-5483): the top-level keys this writer owns; every other top-level key of the file on disk is kept,
     * so an older build never erases a newer build's key.
     */
    write: invoke<[root: string, name: string, value: unknown, known?: readonly string[]], void>('vaultConfig:write', 4),
    /** Fired in every window after any vault's config change. */
    onChange: push<VaultConfigChange>('vaultConfig:changed'),
  },
  /** The card skill (YAZ-5059). */
  cardSkill: {
    /**
     * "Duplicate into <vault>…" (YAZ-5109): the app's copy into the top of `vault`, a vault of the calling window, as
     * `Card skill` — every file writable, with no `.yaseendocs` and no `.version`. With `Card skill` there it makes nothing
     * and answers `exists`; with `again`, it makes the next free `Card skill N`. Never over anything.
     */
    duplicate: invoke<[vault: string, again: boolean], CardSkillDuplicate>('card-skill:duplicate', 2),
  },
  /** A vault's IDs (YAZ-2677), each for a vault of the calling window: the switch in Settings and the duplicate check. */
  ids: {
    /**
     * Save the vault's answer in its `ids.json`, and with a yes its ID letters, in capitals (🔒 D2).
     * Every other key of the file stays (R10, R12), and the read and the write are one step in main,
     * so two windows that save at one moment each keep the other's change. A yes gives every page
     * and folder its number NOW, on this Mac (R32, S64); a Mac that only sees the yes arrive by the
     * sync waits (S65). A file that is not valid JSON is not written over (`INVALID_CONFIG`).
     */
    set: invoke<[root: string, enabled: boolean, letters?: string], void>('ids:set', 3),
    /**
     * "Check for duplicates" (🔒 D7, S55 to S57): the pages that share an ID are settled now, on this
     * Mac (R32), and the answer tells the result in one line: `No duplicates.`, what was fixed, or
     * which ID another Mac must fix (then nothing was written).
     */
    check: invoke<[root: string], string>('ids:check', 1),
    /** What the rows "ID letters" and "Old IDs" show (🔒 D5, D6): the letters and the counts, from main's index. A vault that does not use IDs → `BAD_REQUEST`. */
    state: invoke<[root: string], IdsState>('ids:state', 1),
    /**
     * "Change letters" (🔒 D5, S79 to S87): main FIRST saves `letters` and puts the letters of before
     * into `was`, THEN changes each `id:` line, link, `also_in` entry, folder-value key and built
     * file name. A number never changes, and an old ID is not touched. The letters the vault has
     * now are "Finish": only the files a stopped change left are written. Resolves when it is done,
     * to the state after it.
     */
    reletter: invoke<[root: string, letters: string], IdsState>('ids:reletter', 2),
    /**
     * "Give old IDs numbers" (🔒 D6, S88 to S90): each page and folder with an old 12-character ID
     * takes the vault's next number, oldest file first, and each link, `also_in` entry, folder-value
     * key and built file name follows. A second run finishes one that stopped, with the same numbers.
     * Resolves when it is done, to the state after it.
     */
    backfill: invoke<[root: string], IdsState>('ids:backfill', 1),
    /** Fired in every window when "Change letters" or "Give old IDs numbers" ends, done or stopped: the pages of `root` have new paths, so its index is read at once (YAZ-3102). Filter by `root`. */
    onChanged: push<{ root: string }>('ids:changed'),
  },
  /** Vault-wide property declarations over `.yaseendocs/properties.json` (YAZ-835): targeted, serialised mutators; a corrupt file rejects every write `INVALID_CONFIG`. */
  properties: {
    /** Empty declarations (no error) when .yaseendocs/properties.json does not exist; never creates anything. */
    get: invoke<[root: string], PropertiesResponse>('properties:get', 1),
    /** Upsert one vault-wide declaration. Creates the dotfolder and the file on demand. */
    setProperty: invoke<[root: string, name: string, def: PropertyDecl], void>('properties:set-property', 3),
    removeProperty: invoke<[root: string, name: string], void>('properties:remove-property', 2),
    /** Fired in every window of that root after any change, internal or external. Main sends `{ root, properties }`; the preload hands the listener `properties`. */
    onChange: push<PropertiesResponse>('properties:changed'),
  },
  /**
   * The Favorites list over `.yaseendocs/favorites.json` (YAZ-1766 6A): absolute paths in the user's order. `scope`
   * (YAZ-4450 D1): the vault's own list, or its workspace list in `.yaseendocs/favorites-workspace.json`.
   */
  favorites: {
    /** Absolute paths in stored order; `[]` when the file is absent or malformed. Never creates anything. */
    get: invoke<[root: string, scope: ListScope], string[]>('favorites:get', 2),
    /** Replace the list; every path must be inside `root` (→ `BAD_REQUEST`). Creates the dotfolder and file on first write. */
    set: invoke<[root: string, paths: readonly string[], scope: ListScope], void>('favorites:set', 3),
    /** Fired in every window after any change to a vault's favorites file of either list, own or external; filter by `root`. */
    onChanged: push<{ root: string; scope: ListScope }>('favorites:changed'),
  },
  /** The New… box's three place shortcuts over `.yaseendocs/new-places.json` (YAZ-4252 D3): absolute folders, null for an empty one. */
  newPlaces: {
    /** Three places; all null when the file is absent or malformed. Never creates anything. */
    get: invoke<[root: string], Array<string | null>>('newPlaces:get', 1),
    /** Replace the three; each must be inside `root` or null (→ `BAD_REQUEST`), a malformed file refuses (→ `INVALID_CONFIG`). Creates the dotfolder and file on the first write. */
    set: invoke<[root: string, places: ReadonlyArray<string | null>], void>('newPlaces:set', 2),
    /** Fired in every window after any change to a vault's new-places.json, own or external; filter by `root`. */
    onChanged: push<{ root: string }>('newPlaces:changed'),
  },
  /** A vault's one-row icon picks over `.yaseendocs/icons.json` (YAZ-3440 D8), by absolute path (`shared/vaultIcons.ts`); and (YAZ-5488) the vault's own name rules and icon colours, when it has them (absent: the app's settings). */
  icons: {
    /** The picks; none when the file is absent or malformed. Never creates anything. */
    get: invoke<[root: string], VaultIcons>('icons:get', 1),
    /** Replace the picks; every one must be inside `root` (→ `BAD_REQUEST`), a malformed file refuses (→ `INVALID_CONFIG`). Creates the dotfolder and file on the first write. */
    set: invoke<[root: string, icons: VaultIcons], void>('icons:set', 2),
    /** Fired in every window after any change to a vault's icons.json, own or external; filter by `root`. */
    onChanged: push<{ root: string }>('icons:changed'),
  },
  /**
   * The Files tab's Manual order (YAZ-5916) over `.yaseendocs/files-order.<mac id>.json`, one file for each Mac, the
   * newest is the order (`shared/filesOrder.ts`). Folders by absolute path; each list holds item NAMES.
   */
  filesOrder: {
    /** The newest valid file's order and Files sort; none (Name, A to Z) when there is no valid file. Never creates anything. */
    get: invoke<[root: string], FilesOrderState>('filesOrder:get', 1),
    /** Replace one folder's order (`dir` is the vault or a folder in it, → `BAD_REQUEST` else). Writes this Mac's file only, and nothing when it did not change. */
    setFolder: invoke<[root: string, dir: string, names: readonly string[]], void>('filesOrder:set-folder', 3),
    /** This Mac's Files sort (Q4), written at each change: the phone sorts its tree by the newest file's (D4). */
    setSort: invoke<[root: string, sort: FilesSort], void>('filesOrder:set-sort', 2),
    /** Fired in every window after any change to a vault's order files, own or another Mac's; filter by `root`. */
    onChanged: push<{ root: string }>('filesOrder:changed'),
  },
  /**
   * A vault's focus list (YAZ-2702): ONE list for each vault, kept in the vault as one file for each
   * Mac, `.yaseendocs/focus.<mac id>.json`; the newest file is the list. Absolute paths in the user's order. `scope`
   * (YAZ-4450 D1): the vault's own list, or its workspace list in `focus-workspace.<mac id>.json` by the same rules.
   */
  focus: {
    /** Absolute paths in stored order, from the newest valid file; `[]` when there is none. Never creates anything. */
    get: invoke<[root: string, scope: ListScope], string[]>('focus:get', 2),
    /** Replace the list; every path must be inside `root` (→ `BAD_REQUEST`). Writes this Mac's file only, and nothing when the list did not change. */
    set: invoke<[root: string, paths: readonly string[], scope: ListScope], void>('focus:set', 3),
    /** Fired in every window after any change to a focus file of a vault, an own write or another Mac's file from a sync; filter by `root`. */
    onChanged: push<{ root: string; scope: ListScope }>('focus:changed'),
  },
  /**
   * A vault's focus folders (YAZ-4460 F1, F2): `.yaseendocs/focus-folders.<mac id>.json` (the vault alone) or
   * `focus-folders-workspace.<mac id>.json` (in a workspace), one file for each Mac, the newest is the set.
   */
  focusFolders: {
    /** The folders as stored, tombstones too; `[]` when there is no file. Never creates anything. */
    get: invoke<[root: string, scope: ListScope], FocusFolder[]>('focusFolders:get', 2),
    /** Replace the folders; this Mac's file only, and nothing when they did not change. */
    set: invoke<[root: string, scope: ListScope, folders: readonly FocusFolder[]], void>('focusFolders:set', 3),
    /** Fired in every window after any change to a focus folders file of a vault; filter by `root` and `scope`. */
    onChanged: push<{ root: string; scope: ListScope }>('focusFolders:changed'),
  },
  /** A vault's favorite folders (YAZ-4460 demo), by the focus folders' rules: `.yaseendocs/favorite-folders[-workspace].<mac id>.json`. */
  favoriteFolders: {
    get: invoke<[root: string, scope: ListScope], FocusFolder[]>('favoriteFolders:get', 2),
    set: invoke<[root: string, scope: ListScope, folders: readonly FocusFolder[]], void>('favoriteFolders:set', 3),
    onChanged: push<{ root: string; scope: ListScope }>('favoriteFolders:changed'),
  },
  /** Per-vault GitHub sync, off by default (YAZ-1081); every call answers the same status the push carries. */
  github: {
    /** This root's current status, from the manager's last broadcast; for a root whose sync is OFF, a read-only inspection (remote + branch). Never a failure. */
    status: invoke<[root: string], GithubSyncStatus>('github:status', 1),
    /** Run a pass NOW (the manual "sync" button). A pass already running is joined, never raced; `off` roots answer `off`. */
    syncNow: invoke<[root: string], GithubSyncStatus>('github:sync-now', 1),
    /** The per-vault switch (D4): ON answers the first pass's real outcome, OFF is immediate and total. */
    setEnabled: invoke<[root: string, enabled: boolean], GithubSyncStatus>('github:set-enabled', 2),
    /** Mac GitHub App sign-in state (YAZ-6190). Never exposes tokens. */
    authStatus: invoke<[], GithubAuthStatus>('github:auth-status', 0),
    /** Starts PKCE GitHub App sign-in in the system browser (YAZ-6190). */
    signIn: invoke<[], GithubAuthStatus>('github:sign-in', 0),
    /** Revokes the GitHub App token and signs out on this Mac (YAZ-6190). */
    signOut: invoke<[], GithubAuthStatus>('github:sign-out', 0),
    /** Opens the yaseen-docs GitHub App repo picker in the system browser (YAZ-6190). */
    manageRepos: invoke<[], void>('github:manage-repos', 0),
    /** Lists repos the signed-in GitHub App can access (YAZ-6190). */
    listRepos: invoke<[], GithubInstalledRepo[]>('github:list-repos', 0),
    /** Connects a non-git or remote-less vault folder to an allowed GitHub repo and enables sync (YAZ-6190). */
    connectRepo: invoke<[root: string, repoFullName: string], ConnectRepoResult>('github:connect-repo', 2),
    /** Read-only check of GitHub AutoSync.app and its config.json for this vault (YAZ-6190). */
    autoSyncStatus: invoke<[root: string], AutoSyncStatus>('github:autosync-status', 1),
    /** Adds a vault folder to GitHub AutoSync via deep link (or opens the app on older builds) (YAZ-6190). */
    addToAutoSync: invoke<[root: string], AddToAutoSyncResult>('github:add-to-autosync', 1),
    /** Opens GitHub AutoSync.app if installed (YAZ-6190). */
    openAutoSync: invoke<[], boolean>('github:open-autosync', 0),
    /** Fired in every window when Mac GitHub App sign-in state changes (YAZ-6190). */
    onAuthChanged: push<GithubAuthStatus>('github:auth-changed'),
    /** Fired in every window on every transition of any vault; filter by `status.root`. */
    onStatus: push<GithubSyncStatus>('github:status-changed'),
    /** Version history (YAZ-1897 D4, YAZ-3039): a drawing's or diagram's committed versions, newest first. No git, or no commits: `[]`. */
    history: invoke<[root: string, path: string], BoardVersion[]>('github:history', 2),
    /** One version's content, its pictures resolved from `assets/` (a drawing) or its XML (a diagram). */
    version: invoke<[root: string, path: string, ref: string], BoardVersionScene>('github:version', 3),
    /** Writes that version over the board on disk; the open tab reloads it as an external change. */
    restore: invoke<[root: string, path: string, ref: string], void>('github:restore', 3),
  },
  /** Settings › Storage (YAZ-1801 in Draw, YAZ-3039): what the vault weighs (disk + local git, never the network), and moving pictures out of drawings. */
  storage: {
    stats: invoke<[root: string], VaultStorageStats>('storage:stats', 1),
    /** `skip` = absolute paths with unsaved edits in a tab; an unreadable drawing counts as skipped. */
    shrink: invoke<[root: string, skip: readonly string[]], ShrinkResult>('storage:shrink', 2),
  },
  /** Share links (Draw's YAZ-1799, YAZ-3040): main owns Cloudflare, the token and the upload password; the renderer hands over bytes. */
  share: {
    status: invoke<[], ShareStatus>('share:status', 0),
    /** The Cloudflare accounts a pasted key sees — more than one means a picker. */
    accounts: invoke<[token: string], ShareAccount[]>('share:accounts', 1),
    /** Provision everything from one pasted token; progress arrives on `onSetupProgress`. */
    setup: invoke<[token: string, accountId?: string], ShareStatus>('share:setup', 2),
    /** To the window that asked for `setup` only. */
    onSetupProgress: push<ShareSetupProgress>('share:setup-progress'),
    /** Cloudflare's "create API token" page (the fake one in the demo), in the browser. */
    openCloudflare: invoke<[], void>('share:open-cloudflare', 0),
    get: invoke<[req: ShareBoardRequest], ShareEntry | null>('share:get', 1),
    /** `check: false` skips the live check (no network): the sidebar badges' call. */
    list: invoke<[root: string, check?: boolean], ShareListEntry[]>('share:list', 2),
    /** First share (new id), or the automatic re-upload after a save (same id, permission untouched). */
    publish: invoke<[req: SharePublishRequest], ShareEntry>('share:publish', 1),
    /** "View and download" / "view only" on the SAME link — no re-upload. */
    setPermission: invoke<[req: SharePermissionRequest], ShareEntry>('share:set-permission', 1),
    /** Delete the object (the link dies at once) and forget the record. */
    stop: invoke<[req: ShareBoardRequest], void>('share:stop', 1),
    setDomain: invoke<[hostname: string | null], ShareStatus>('share:set-domain', 1),
    /** Forget the token and password; `deleteEverything` first wipes every object, the Worker and the bucket. */
    disconnect: invoke<[root: string | null, deleteEverything: boolean], ShareStatus>('share:disconnect', 2),
    /** Any status or shares.json change, in every window. */
    onChanged: push('share:changed'),
  },
  /** App-level doors that belong to no vault. */
  app: {
    /**
     * One sound for one gesture that succeeded (YAZ-3267 D15): `land` plays `Volume Mount.aif`, `trash`
     * plays `drag to trash.aif`. Main answers at once and plays with `afplay` in a child process it
     * does not wait for; a play that fails is ignored. Nothing plays off macOS, in the hidden e2e mode,
     * with the fake clipboard, or when "Play user interface sound effects" is off. Never fails.
     */
    sound: invoke<[kind: GestureSound], void>('app:sound', 1),
    /** This user's home folder (YAZ-3886 P2): the Welcome screen shows it as "~" in a folder's path. Never fails. */
    home: invoke<[], string>('app:home', 0),
    /**
     * The format hint on a new card (YAZ-5114): the `formats` folder of the card skill that `vault` uses (its own
     * `Card skill` folder, else the app's copy, `cardSkillFolder`) and the format names in it, A to Z. Null when that
     * skill has no `formats` folder. `vault` null: the app's copy. Never writes.
     */
    cardFormats: invoke<[vault: string | null], CardSkillFormats | null>('app:card-formats', 1),
    /**
     * The Mac's dark selection colour (YAZ-5941): System Settings › Appearance › Highlight colour as macOS shows it in
     * dark, `#rrggbb`. Null when it cannot be read, off macOS, or when the Mac shows the light one (the Mac is in Light
     * while the app is dark): the editor then keeps its fixed dark blue. A window reads it once, then follows the push.
     */
    selectionColour: invoke<[], string | null>('app:selection-colour', 0),
    /** Fired in every window when the colour changes: a new Highlight colour, or a change of the Mac's or the app's appearance. */
    onSelectionColour: push<string | null>('app:selection-colour-changed'),
  },
  /** macOS Vault App launchers (YAZ-5967, YAZ-6374): per-vault and per-workspace `.app` bundles, cached PNG icons, and Dock icon updates. */
  vaultLauncher: {
    status: invoke<[root: string, appId?: string], VaultLauncherStatus>('vault-launcher:status', 2),
    create: invoke<[req: CreateVaultLauncherRequest], VaultLauncherStatus>('vault-launcher:create', 1),
    remove: invoke<[root: string, appId?: string], void>('vault-launcher:remove', 2),
    clearSynced: invoke<[root: string, appId?: string], void>('vault-launcher:clear-synced', 2),
    reveal: invoke<[root: string, appId?: string], void>('vault-launcher:reveal', 2),
    test: invoke<[root: string, appId?: string], void>('vault-launcher:test', 2),
    icons: invoke<[], Record<string, string>>('vault-launcher:icons', 0),
    vaultApps: invoke<[], Record<string, VaultAppSummary[]>>('vault-launcher:vault-apps', 0),
    workspaceStatus: invoke<[workspaceId: string], VaultLauncherStatus>('vault-launcher:workspace-status', 1),
    createWorkspace: invoke<[req: CreateWorkspaceLauncherRequest], VaultLauncherStatus>('vault-launcher:create-workspace', 1),
    removeWorkspace: invoke<[workspaceId: string], void>('vault-launcher:remove-workspace', 1),
    clearSyncedWorkspace: invoke<[workspaceId: string], void>('vault-launcher:clear-synced-workspace', 1),
    revealWorkspace: invoke<[workspaceId: string], void>('vault-launcher:reveal-workspace', 1),
    testWorkspace: invoke<[workspaceId: string], void>('vault-launcher:test-workspace', 1),
    workspaceIcons: invoke<[], Record<string, string>>('vault-launcher:workspace-icons', 0),
    listAll: invoke<[], LauncherListItem[]>('vault-launcher:list-all', 0),
    removeOrphan: invoke<[appPath: string], void>('vault-launcher:remove-orphan', 1),
    onChanged: push<void>('vault-launcher:changed'),
  },
  /** The updater (YAZ-2976 D2): main owns it, and every window reads the same state. */
  update: {
    /** The current state; a window reads it once on mount, then follows `onState`. */
    state: invoke<[], UpdateState>('update:state', 0),
    /** Fired in every window on each change of the state. */
    onState: push<UpdateState>('update:state-changed'),
    /** The GitHub release notes for "What's new" (D5): every published release, newest first, up to 100, and this app's version (YAZ-2988 D13). Rejects when GitHub cannot be reached. */
    notes: invoke<[], ReleaseNotes>('update:notes', 0),
    /**
     * "Update to v<latest>" in "What's new" (YAZ-4371): one check now, the same as the timer's, and the state
     * it finds (`downloading` as soon as a download starts). A call during a check joins it (S6). Rejects when
     * GitHub cannot be reached. A dev run with no feed (S7) answers the state and fetches nothing.
     */
    check: invoke<[], UpdateState>('update:check', 0),
    /** "Restart to update" (D6): quit through the quit sequence, swap, open again. For `manual` (S13) it opens the GitHub release page instead. */
    restart: invoke<[], void>('update:restart', 0),
  },
  /** The memory meter (YAZ-3737 D1): main samples every window each 30 s and keeps the history in memory only. */
  memory: {
    /** Settings › Memory's rows now. It asks each window's preload for its JS heap (at most 1 s); nothing polls it. */
    report: invoke<[], MemoryReport>('memory:report', 0),
  },
  /**
   * The language helpers of the code tab (YAZ-3454 4B, YAZ-3455 4C; D9, D10): TypeScript 7 for TS,
   * JS and React, `pyright` for Python, each in its own process of main, one per project, at most 3.
   * A tab opens its file with its text and gets a handle; only `open` and `change` carry text, every
   * request a handle and a position. `null` = no helper answers (none fits, or it is down): the tab
   * falls back to Monaco's one-file help, with no message. Long form: docs/CONTRACTS.md › Bridge API.
   */
  /**
   * The course sound (YAZ-5159, 6D1): main downloads one chapter's file when the person starts that chapter, then the
   * next chapter's in the background, only while the course is open. A failed download is `missing`, never a rejection.
   */
  courseAudio: {
    /** The course layer opened (`true`) or closed (`false`) in this window. The last close stops the downloads. */
    open: invoke<[open: boolean], void>('course-audio:open', 1),
    /** A chapter starts (or "Try again"): its sound downloads when it is not here. */
    chapterStarting: invoke<[chapter: string], void>('course-audio:chapter-starting', 1),
    /** The chapter's sound when its checked file is here; else null. */
    chapter: invoke<[chapter: string], CourseAudioSound | null>('course-audio:chapter', 1),
    /** A chapter's sound arrived, is downloading, or could not come. */
    onChange: push<CourseAudioChange>('course-audio:changed'),
  },
  lsp: {
    open: invoke<[req: LspOpenRequest], LspOpenResponse | null>('lsp:open', 1),
    /** The tab's whole text now (debounced by the tab). */
    change: invoke<[handle: string, text: string], void>('lsp:change', 2),
    /** The tab closed; the helper stops with the last tab of its project. */
    close: invoke<[handle: string], void>('lsp:close', 1),
    definition: invoke<[req: LspPositionRequest], LspLocation[] | null>('lsp:definition', 1),
    references: invoke<[req: LspPositionRequest], LspLocation[] | null>('lsp:references', 1),
    hover: invoke<[req: LspPositionRequest], LspHover | null>('lsp:hover', 1),
    /** Are the helpers of this platform there (YAZ-3500)? `ready` = a switch-on needs no box and no download. */
    helpers: invoke<[], LspHelpersState>('lsp:helpers', 0),
    /**
     * "Download and turn on" (YAZ-3500): main downloads the pinned packages of this platform, checks each
     * one's sha512, unpacks it to `<userData>/lsp/<name>-<version>/`. Resolves when done or failed (never
     * rejects for a failed download); the switch is the renderer's to set after `{ ok: true }`. A second
     * call while one runs joins it. Progress arrives on `onInstallProgress`.
     */
    install: invoke<[], LspInstallResult>('lsp:install', 0),
    /** The box's Cancel during a download: stops it and deletes what it wrote. */
    cancelInstall: invoke<[], void>('lsp:cancel-install', 0),
    onInstallProgress: push<LspInstallProgress>('lsp:install-progress'),
  },
} as const

/** The hand-written specials' channels: the preload writes these functions itself. */
export const SPECIAL = {
  /** `watch(root, listener)`: one shared watcher per root in main; events are multiplexed by subscription id. */
  watchSubscribe: 'watch:subscribe',
  watchUnsubscribe: 'watch:unsubscribe',
  watchEvent: 'watch:event',
  /** The close/quit/reload flush handshake (GRO-2160): main sends `app:flush` and holds the window until `app:flushed` `{ clean }` (YAZ-3737 D2). */
  appFlush: 'app:flush',
  appFlushed: 'app:flushed',
  /** `memory.report()` asks each window's preload for its JS heap (YAZ-3737 D1): main sends `memory:heap` with a token, the preload answers `memory:heap-reply` `{ token, bytes }`. */
  memoryHeap: 'memory:heap',
  memoryHeapReply: 'memory:heap-reply',
  /** The memory reload (YAZ-3737 D4): main sends `window:views` with a token, the preload answers `window:views-reply` `{ token, views }` from `window.onViews`. */
  windowViews: 'window:views',
  windowViewsReply: 'window:views-reply',
  /** Settings › Memory's tab rows (YAZ-3946): `memory.report()` sends `window:tabs` with a token, the preload answers `window:tabs-reply` `{ token, tabs }` from `window.onTabs`. */
  windowTabs: 'window:tabs',
  windowTabsReply: 'window:tabs-reply',
  /** Edit › Copy as / Paste as: the focused editor claims the gesture, else the preload's native fallback answers through the two invokes. */
  menuCopyAs: 'menu:copy-as',
  menuPasteAs: 'menu:paste-as',
  menuCopyText: invoke<[text: string, html?: string], void>('menu:copy-text', 2),
  menuPasteTextFallback: invoke<[text: string], void>('menu:paste-text-fallback', 1),
  /** A page's own right-click menu (YAZ-3653): main runs the row on the sending window, as the native menu's roles do. */
  menuEdit: invoke<[action: PageMenuAction, arg?: PageMenuArg], void>('menu:edit', 2),
  /** The macOS spell checker's guesses for a word, best first; null when it is spelled right (YAZ-4464). */
  spellGuesses: invoke<[word: string], string[] | null>('spell:guesses', 1),
} as const

/** A table's leaves become functions: an invoke resolves its answer, a push subscribes and returns the unsubscribe. */
export type Bridge<C> = {
  -readonly [K in keyof C]: C[K] extends Invoke<infer A, infer R> ? (...args: A) => Promise<R> : C[K] extends Push<infer T> ? (listener: (payload: T) => void) => () => void : Bridge<C[K]>
}

/**
 * `window.yaseenDocs` (locked in GRO-2153, Desktop A1): the table, plus the specials. Every invoke
 * rejects with a plain `BridgeError`; `client/src/api.ts` wraps it in `BridgeRequestError`.
 */
export type YaseenDocsApi = Bridge<typeof CONTRACT> & {
  /** One watcher per root in main (`fs/treeWatcher.ts`), shared by every window; late joiners get `ready` at once. */
  watch(root: string, listener: (ev: WatchEvent) => void): () => void
  window: {
    /**
     * The close/quit/reload flush handshake (GRO-2160): main holds the window until every listener settled (hard 5s cap in main).
     * A listener answers whether its saves are clean (YAZ-3737 D2): `false`, a throw or a rejection makes the ack not clean,
     * and a reload then does not run. Nothing (`undefined`) counts as clean.
     */
    onFlush(listener: () => Promise<boolean | void> | boolean | void): () => void
    /**
     * The memory reload (YAZ-3737 D4): main asks for each tab's page view, in strip order, just before it reloads the
     * window. The first listener answers; none (the Welcome window) answers `[]`.
     */
    onViews(listener: () => (StartView | null)[]): () => void
    /**
     * Settings › Memory (YAZ-3946): main asks for each tab's facts, in strip order, when it builds a report. The first
     * listener answers; none (the Welcome window) answers `null`, and main shows the stored tabs with no facts.
     */
    onTabs(listener: () => MemoryTabFacts[]): () => void
  }
  file: {
    /** The path on disk of a `File` dropped from Finder (YAZ-3253 D3): `webUtils.getPathForFile`, since Electron removed `File.path`. Empty for a `File` made in JS. */
    pathFor(file: File): string
  }
  menu: {
    /** First focused editor returning an answer claims copy; empty text means no selection. `visible` may answer text and HTML. */
    onCopyAs(listener: (mode: CopyAsMode) => string | CopyAsRich | undefined): () => void
    /** Explicit paste targets the focused editor; return true when handled. */
    onPasteAs(listener: (request: ClipboardPasteRequest) => boolean): () => void
    /** A row of a page's own right-click menu (YAZ-3653); `arg` for `add-word`, `reveal-image` and `copy-image` only (YAZ-3727 D22). */
    edit(action: PageMenuAction, arg?: PageMenuArg): Promise<void>
  }
  spell: {
    /** The spellchecker's suggestions for a misspelled `word`, or null when it is spelled right (YAZ-3653, YAZ-4464). */
    suggestions(word: string): Promise<string[] | null>
  }
}

/**
 * Every `ipcMain.handle` answers with an envelope: Electron serialises a thrown Error down to its
 * message, so a structured `BridgeError` must travel as data. The preload unwraps it.
 */
export type Envelope<T> = { ok: true; value: T } | { ok: false; error: BridgeError }

export const isLeaf = (v: unknown): v is Invoke<unknown[], unknown> | Push<unknown> => typeof (v as { channel?: unknown }).channel === 'string'

/** Every door in `table` with its dotted name (`file.onRenamed`), depth first. */
export const leaves = (table: object, at = ''): Array<[name: string, door: Invoke<unknown[], unknown> | Push<unknown>]> =>
  Object.entries(table).flatMap(([key, v]) => (isLeaf(v) ? [[`${at}${key}`, v] as [string, typeof v]] : leaves(v as object, `${at}${key}.`)))
