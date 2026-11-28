import { DEFAULT_FOLDER_PAGES } from './folderPagesDefault'
/**
 * Shared renderer/main contracts for Yaseen Docs (locked in GRO-1961, bridge in GRO-2153) —
 * see docs/CONTRACTS.md for the prose version.
 *
 * All paths are ABSOLUTE, POSIX-style (`/Users/...`). The main process imposes no
 * jail: any absolute path on the machine may be read or written.
 */

import type { IconRule } from './vaultIcons'
import type { CardRecord } from './cardLine'
import type { HotkeyOverrides } from './hotkeyBindings'
import { isAppVault } from './appVaults'
import { defaultCourseState, type CourseState } from './courseState'
export type { CoursePatch, CourseSpeed, CourseState } from './courseState'
import { DEFAULT_DAILY_PAGE_FORMAT } from './dailyPageDefault'
import { DEFAULT_MEDIA_FILTERS, type MediaFilters } from './iconPacks'
import { DEFAULT_CALENDAR_DAY, DEFAULT_TIME_FORMAT } from './timeFormat'
import { DEFAULT_MENU_ICONS, type MenuIconsSetting } from './menuIcons'
import { DEFAULT_WEB_LINKS } from './webLinksDefault'
import type { WebLinksStyle } from './webLinks'
import { sanitizeVaultLauncherBadge, type VaultLauncherPreset } from './vaultIcon'
export { DEFAULT_WEB_LINKS } from './webLinksDefault'
export type {
  WebLinkBox,
  WebLinkBoxFill,
  WebLinkBoxShape,
  WebLinkColor,
  WebLinkMark,
  WebLinkMarkColor,
  WebLinkMarkIcon,
  WebLinkMarkPlace,
  WebLinkMarkSize,
  WebLinkPreset,
  WebLinksStyle,
} from './webLinks'
export { IDS_IN_TABS, TAB_ID_LAYOUTS, type IdsInTabs, type TabIdLayout } from './showIds'
export type { VaultLauncherPreset } from './vaultIcon'
export {
  DEFAULT_MENU_ICONS,
  DEFAULT_MENU_ICON_PICKS,
  DUPLICATE_TAB_ICON_VARIANTS,
  HIDE_OTHERS_ICON_VARIANTS,
  MENU_ICON_ACTIONS,
  MENU_ICON_VARIANTS,
  NEW_WINDOW_ICON_VARIANTS,
  OPEN_NEW_TAB_ICON_VARIANTS,
  SHOW_IN_SIDEBAR_ICON_VARIANTS,
  isDefaultMenuIcons,
  isMenuIconsSetting,
  patchMenuIconPick,
  resolveMenuIcons,
  sanitizeMenuIcons,
  type DuplicateTabIconVariant,
  type HideOthersIconVariant,
  type MenuIconAction,
  type MenuIconVariantOf,
  type MenuIconsCustom,
  type MenuIconsSetting,
  type NewWindowIconVariant,
  type OpenNewTabIconVariant,
  type ResolvedMenuIconPicks,
  type ResolvedMenuIcons,
  type ShowInSidebarIconVariant,
} from './menuIcons'

// ---------- Errors ----------

export type BridgeErrorCode =
  | 'BAD_REQUEST' // missing/invalid argument
  | 'NOT_ABSOLUTE' // path is not absolute
  | 'NOT_FOUND' // path does not exist
  | 'NOT_A_DIRECTORY' // expected a directory
  | 'NOT_A_FILE' // expected a regular file
  | 'UNSUPPORTED_EXTENSION' // file extension is not supported by the requested capability
  | 'ALREADY_EXISTS' // create target already exists
  | 'FORBIDDEN' // OS permission denied
  | 'TOO_LARGE' // file exceeds MAX_FILE_BYTES
  | 'IO_ERROR' // any other fs error
  | 'PICKER_FAILED' // native folder dialog could not be run
  | 'INVALID_CONFIG' // a vault config file (e.g. .yaseendocs/properties.json) is unusable; the mutation is refused, the file never touched
  | 'UNSUPPORTED_TYPE' // YAZ-3038 (Draw's 🔒 YAZ-1775 D4): a media provider answered with something that is not an image
  | 'PROVIDER_FAILED' // Draw's 🔒 YAZ-1775 D4 (YAZ-3038 media, YAZ-3040 sharing): a media provider, Cloudflare or the share Worker was REACHED and refused, or answered nonsense
  | 'OFFLINE' // Draw's 🔒 YAZ-1775 D4 (YAZ-3038 media, YAZ-3040 sharing): the provider, Cloudflare or the share Worker could not be reached at all — a passive state in the UI, never an error banner
  | 'NOT_SET_UP' // Draw's YAZ-1799 (YAZ-3040): sharing is not set up on this computer yet (Settings › Sharing)

export const MARKDOWN_EXTENSIONS = ['.md', '.markdown'] as const
export const TEXT_VIEW_EXTENSIONS = [
  '.txt',
  '.log',
  '.csv',
  '.tsv',
  '.json',
  '.jsonc',
  '.jsonl',
  '.ndjson',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.xml',
  '.env',
  '.properties',
  '.lock',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.kts',
  '.c',
  '.h',
  '.cc',
  '.cpp',
  '.hpp',
  '.cs',
  '.swift',
  '.php',
  '.sh',
  '.bash',
  '.zsh',
  '.fish',
  '.ps1',
  '.sql',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.vue',
  '.svelte',
  '.graphql',
  '.gql',
  '.mdx',
  '.rst',
  '.tex',
  // YAZ-3438 D4 (YAZ-3450): 18 more code types. Names with no extension are `WELL_KNOWN_TEXT_NAMES` (YAZ-3505).
  '.lua',
  '.r',
  '.dart',
  '.scala',
  '.hs',
  '.clj',
  '.pl',
  '.proto',
  '.diff',
  '.patch',
  '.gradle',
  '.groovy',
  '.ml',
  '.erl',
  '.jl',
  '.cmake',
  '.fs',
  '.elm',
  // YAZ-4502: 20 more code/config extensions for external repos.
  '.tf',
  '.tfvars',
  '.hcl',
  '.bicep',
  '.bat',
  '.cmd',
  '.ex',
  '.exs',
  '.sol',
  '.wgsl',
  '.dockerfile',
  '.nix',
  '.prisma',
  '.zig',
  '.cue',
  '.rego',
  '.kdl',
  '.awk',
  '.glsl',
  '.just',
] as const
/**
 * Well-known files with no extension that open as `text` (YAZ-3505, 2D3; YAZ-3439 "Decision — Demo round 2"
 * reverses the D4 exclusion). The exact base name, case-sensitive as on disk; `Dockerfile.<anything>` too
 * (`WELL_KNOWN_TEXT_PREFIXES`) when its extension is no kind of its own. Dot-files (`.gitignore`) stay hidden
 * (`isSkipped`).
 */
export const WELL_KNOWN_TEXT_NAMES = ['Dockerfile', 'Makefile', 'Procfile', 'Gemfile', 'Jenkinsfile', 'Vagrantfile', 'LICENSE', 'CODEOWNERS', 'Justfile', 'Brewfile', 'Rakefile'] as const
/** `Dockerfile.dev`, `Dockerfile.prod`: a base name that starts with one of these, and goes on. */
export const WELL_KNOWN_TEXT_PREFIXES = ['Dockerfile.'] as const
export const PDF_EXTENSIONS = ['.pdf'] as const
export const IMAGE_VIEW_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
} as const
export const IMAGE_VIEW_EXTENSIONS = Object.freeze(Object.keys(IMAGE_VIEW_MIME)) as readonly (keyof typeof IMAGE_VIEW_MIME)[]

/** An Excalidraw drawing opened as a document in a tab (YAZ-3028 D2, Draw's YAZ-1810). */
export const DRAWING_VIEW_EXTENSIONS = ['.excalidraw'] as const
/** A draw.io diagram opened as a document in a tab (YAZ-3028 D2, Draw's YAZ-1802). `.drawio.svg` / `.drawio.png` stay unsupported, as in Draw. */
export const DIAGRAM_EXTENSIONS = ['.drawio'] as const

/**
 * The file kinds the app can open in-app (YAZ-1289, widened by YAZ-3028 D2). `markdown`, `drawing`
 * and `diagram` are writable; only `markdown` is semantic. A file of no kind still lists (YAZ-1577).
 */
export type FileKind = 'markdown' | 'text' | 'pdf' | 'image' | 'drawing' | 'diagram'
/** The two board kinds (YAZ-3028 D2): each has its own load and save doors, never `fs:write`. */
export type BoardKind = Extract<FileKind, 'drawing' | 'diagram'>
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_PDF_BYTES = 50 * 1024 * 1024
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024
/**
 * A board's read and write ceiling (Draw's YAZ-1810): a LEGACY scene embeds its images as base64 and
 * is routinely past 10 MiB. The cap refuses a file that has stopped being a document; a diagram's
 * pictures live inside its XML, so it shares the drawing's ceiling.
 */
export const MAX_DRAWING_BYTES = 200 * 1024 * 1024
export const MAX_DIAGRAM_BYTES = MAX_DRAWING_BYTES

// ---------- tree(root) ----------

export type TreeNode =
  | {
      type: 'dir'
      name: string
      path: string
      children: TreeNode[]
    }
  | {
      type: 'file'
      name: string
      path: string
      /** Byte size. */
      size: number
      /** mtime in epoch ms. */
      mtime: number
      /** Preview classification (`shared/fileKind.ts`); `null` = listed, but no in-app viewer (YAZ-1577 D1). */
      kind: FileKind | null
    }

/**
 * Liveness for the coalesced tree reads (YAZ-2191): main's one-walk-per-root and the renderer's
 * one tree feed both queue a caller behind the read in flight. A read that hangs (a network volume
 * gone away) must not hold every later caller forever, so one in flight longer than this is
 * bypassed: the caller reads on its own, exactly as every read did before coalescing, and a
 * volume that recovers answers again. Far above any real walk (42 ms at 10k pages).
 */
export const STALE_FLIGHT_MS = 10_000

export interface TreeResponse {
  root: string
  /** Recursive tree of the root. Supported markdown/text/PDF/image files are included; every directory shows, supported files or not (GRO-2022). Hidden (dot) entries and `node_modules` skipped. */
  tree: TreeNode[]
  /** Main-process time (epoch ms) when the tree was computed. */
  generatedAt: number
}

// ---------- Bases property index (GRO-2127; bridge method index(root) — Desktop D10) ----------

/** One markdown page as the Bases query engine sees it. */
export interface IndexRecord {
  /** Absolute path. */
  path: string
  /** Frontmatter `id` when it is a page id (`shared/pageId.ts`, YAZ-2293): the page's permanent identity, as the app writes it (YAZ-2677 R2: `YAZ-12`, or an old 12-character ID). Absent when it has none. */
  id?: string
  /** File name with extension. */
  name: string
  /** File name without extension. */
  basename: string
  /** What the app shows (YAZ-2420 🔒 D14): the frontmatter `title`, else `basename` — for a folder's settings file, the folder's own name. */
  title: string
  /** Root-relative folder, '/' separators, '' at the root. */
  folder: string
  /** 'md' | 'markdown' (no dot). */
  ext: string
  size: number
  /** birthtime ms (ctime ms when the platform has no birthtime). */
  ctime: number
  mtime: number
  /** Parsed frontmatter; {} when absent or invalid (then `frontmatterError` is set). YAML core schema: dates stay strings. */
  properties: Record<string, unknown>
  frontmatterError?: string
  /**
   * Frontmatter `aliases`: extra NAMES this page answers to (Links E2, GRO-2214). List items, or
   * a scalar string as ONE alias (never comma-split, unlike `tags`); trimmed, empties and
   * non-strings dropped, de-duplicated. Resolved after path/root-relative/basename, so a real
   * name always wins. Alias values are never outgoing `links`.
   */
  aliases: string[]
  /** Frontmatter `tags`/`tag` + inline `#tags`; no leading '#'; nested 'a/b' kept; de-duplicated, order of first appearance. */
  tags: string[]
  /**
   * `[[target]]` targets (`|alias` and `#heading` stripped) from body + frontmatter string values; embeds excluded.
   * Words that only LOOK like an ID keep both page sides, `Covid pages|COVID-19` (`indexTarget`, YAZ-4954): the
   * resolver picks (the left side when it is a page), so a reader passes each target to a resolver, never compares text.
   */
  links: string[]
  /** `![[target]]` targets, kept as `links` keeps them. */
  embeds: string[]
  /**
   * The page's cards (`shared/cardLine.ts`, YAZ-4960 D4), in page order: each card's ID (null before the sweep
   * gives one), whether review is off, and its reviews as its card line holds them; its title (its card line's `title`,
   * YAZ-5308: what a `[[card ID]]` link shows) and whether the title is hidden on the Inbox's front (YAZ-5030). No other card text: it is
   * read when a card shows. Absent when the page has no card, or was not read. When a card is due is computed (`cardSchedule.ts`).
   */
  cards?: CardRecord[]
  /** Inline Excalidraw drawings in the page (YAZ-6143), in page order: 0-based index and title ('' when untitled). Absent when none. */
  inlineDrawings?: readonly InlineDrawingRecord[]
  /**
   * `card` when the file is a CARD FILE (YAZ-5037): its properties hold `kind: card` (`shared/cardFileFormat.ts`). Its
   * `title` is then its card's title (off its card line, YAZ-5308; its file name when it has none), and `cards` holds every card in it (one, unless the file is not valid). Absent
   * for a page.
   */
  kind?: 'card'
}

/** One inline Excalidraw drawing entry stored on `IndexRecord` (YAZ-6143). */
export interface InlineDrawingRecord {
  index: number
  title: string
}

export interface IndexResponse {
  root: string
  /** Every markdown page under `root` (dot-entries and `node_modules` skipped), sorted by path. */
  records: IndexRecord[]
  /** Every folder's settings file (`FOLDER_SETTINGS_FILE`, YAZ-2290 D8), sorted by path; never in `records`. */
  folders: IndexRecord[]
  /** Main-process time (epoch ms) when this snapshot was taken. */
  generatedAt: number
  /**
   * Does this vault give its pages IDs (YAZ-2523 🔒 V5)? True only when its `ids.json` says yes.
   * When false no record carries an `id`, and each one's `title` is its file name (🔒 V12).
   */
  ids: boolean
  /**
   * Only when `ids`: the vault's ID letters (YAZ-2677 R9), the current ones first and then each it
   * had before (`was`). Every record's `id` is an ID of THIS vault and, when it is a number ID,
   * carries the current letters (R5); `vaultPageId` reads a typed or linked ID with this list.
   */
  letters?: string[]
  /**
   * Only while the vault's answer is not yes, so for one that said no too (YAZ-2677 🔒 D2): what a
   * yes would write (🔒 V2). `pages` would be given an id, `foreign` of them over another tool's
   * `id`; `folders` would be given a `.folder.md`, or an `id` in the one they have.
   */
  ask?: {
    pages: number
    folders: number
    foreign: number
    /** The ID letters the vault's `ids.json` already holds (YAZ-2677 S9): the box asks for these. None: the user chooses them (S5). */
    letters?: string
    /**
     * The number IDs the pages and folders already hold, by their letters, the biggest group first (YAZ-4922 🔒 D2).
     * Only where some group is not an ID of the vault yet: the box then offers "Keep <letters>" of the first group.
     */
    groups?: IdGroup[]
    /** With `groups`: how many of the `pages` hold no ID at all, the only ones a yes then gives a number (YAZ-4922 D2). */
    bare?: number
  }
  /** Only when `ids`: a run of "Give old IDs numbers" stopped with files left, and its plan is in the vault (YAZ-2677 🔒 D6, S90): a second run finishes it. */
  unfinished?: true
  /**
   * Only when `ids`: each board (`.excalidraw`) whose `yaseendraw` block holds an ID of this vault (YAZ-3943 4C), sorted
   * by path, the ID with the current letters. Read off each board's head; a board is no record, so it is never in `records`.
   * `was`: the IDs it held before a two-Mac merge (YAZ-4071 7I, `formerIds`), with the current letters; a link to one still opens it.
   */
  boards?: { path: string; id: string; was?: string[] }[]
}

/** One group of number IDs with the same letters, and how many pages and folders hold one (YAZ-4922 D2). */
export interface IdGroup {
  letters: string
  count: number
}

// ---------- coldDiff(root) (Links E1c, GRO-2242) ----------

/** How the persistent index cache loaded at cold start (`desktop/src/main/vaultIndex/cache.ts`). */
export type IndexCacheStatus = 'hit' | 'miss' | 'corrupt' | 'version-mismatch'

/** One file's identity stats in a `ColdStartDiffResponse` — the (size, mtime) rename join key. */
export interface DiffFileStat {
  /** Absolute path. */
  path: string
  /** Byte size. */
  size: number
  /** mtime in epoch ms. */
  mtime: number
}

/**
 * What changed between the persistent index cache and the disk at cold start — the E1c
 * external-rename detection feed (GRO-2242). `removed` carries the CACHED stats and `added`
 * the ON-DISK ones, so an external rename/move (which preserves size + mtime) joins them 1:1.
 * Honest miss semantics: on any `cacheStatus` other than `'hit'` there was no before-snapshot,
 * so all three lists are EMPTY (never "everything added") and `cacheStatus` says why —
 * consumers MUST gate on `cacheStatus === 'hit'` before trusting them.
 */
export interface ColdStartDiffResponse {
  root: string
  /** Epoch ms when the reconcile ran. */
  scannedAt: number
  cacheStatus: IndexCacheStatus
  /** On disk but not in the cache; ON-DISK stats. Sorted by path. */
  added: DiffFileStat[]
  /** In the cache but no longer on disk; CACHED stats. Sorted by path. */
  removed: DiffFileStat[]
  /** Present in both but mtime or size moved (re-scanned). Sorted. */
  changed: string[]
}

// ---------- readFile(path) ----------

export interface FileResponse {
  path: string
  /** UTF-8 file contents; Markdown includes frontmatter and supported view-only text is strictly decoded. */
  content: string
  mtime: number
  size: number
}

// ---------- readHeads(paths) (YAZ-2648 D6) ----------

/** How many bytes of a page `readHeads` reads off disk: room for the frontmatter block and the head under it. */
export const HEAD_READ_BYTES = 8192
/** How much of a page's body `readHeads` answers with, in UTF-16 units: the first lines of a page of the tab board. */
export const HEAD_CHARS = 600

/** The top of one page, for its page of the tab board (YAZ-2648 D6). */
export interface FileHead {
  path: string
  mtime: number
  /** The first `HEAD_CHARS` of the body, the frontmatter block off; '' when the block alone fills the bytes read. */
  text: string
}

// ---------- readTextHead(path) (YAZ-3508) ----------

/** How many bytes of a code file `readTextHead` reads off disk at most: room for `TEXT_HEAD_LINES` lines of code. */
export const TEXT_HEAD_READ_BYTES = 16384
/** How many lines of a code file the hover card shows, at most. */
export const TEXT_HEAD_LINES = 60

/** The top of one code file, for its hover card (YAZ-3508): never the whole file. */
export interface TextHead {
  path: string
  mtime: number
  size: number
  /** The first `TEXT_HEAD_LINES` lines (at most `TEXT_HEAD_READ_BYTES` bytes), each break as `\n`, no BOM. */
  text: string
  /** The file goes on after `text`. */
  cut: boolean
}

/** Dedicated binary response for the native PDF viewer; never base64-encoded or sent through `readFile`. */
export interface PdfResponse {
  path: string
  data: Uint8Array
  mtime: number
  size: number
}

/** Dedicated exact-path binary response for the static raster-image viewer. */
export interface ImageResponse {
  path: string
  data: Uint8Array
  mime: (typeof IMAGE_VIEW_MIME)[keyof typeof IMAGE_VIEW_MIME]
  mtime: number
  size: number
}

// ---------- readAsset(root, ref) / writeAsset(req) (Bases 4E, GRO-2139 — Desktop D10: bridge methods, never routes) ----------

/**
 * The image extensions the asset pipe serves (no dot): `readAsset`, the `app://vault` image
 * protocol (YAZ-1658) and a byte `writeAsset` (YAZ-1661); anything else rejects
 * `UNSUPPORTED_EXTENSION` (or, over the protocol, 404s).
 */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'] as const

/**
 * The sound extensions the `app://vault` protocol serves (no dot, YAZ-5014): a card's one-line player. Over the
 * protocol only, with the image rules (the same resolver and vault edge) and byte ranges for seeking; never through
 * `readAsset` or `writeAsset`.
 */
export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'ogg'] as const

/**
 * Drawing sidecars the asset pipe reads AND writes (Excalidraw embed, YAZ-852 / YAZ-876): scene
 * JSON standing on its own in the vault (`assets/drawings/` by default), a page holding only
 * `![[<name>.excalidraw]]`. Since YAZ-3028 D2 the same file is also the `drawing` FileKind: the
 * Files tree lists it and a tab opens it through `drawing:load` / `drawing:save`. The Markdown
 * index still omits it, and a page embed still rides this pipe (the modal, rule 28).
 */
export const DRAWING_EXTENSIONS = ['excalidraw'] as const

export interface AssetResponse {
  /** Absolute path the ref resolved to. */
  path: string
  /** Mime type derived from the extension (`application/json` for a drawing). */
  mime: string
  /** The file's bytes, base64-encoded (the renderer builds a `data:` URL, or decodes scene JSON). */
  data: string
  /** Byte size; capped at MAX_FILE_BYTES (above → `TOO_LARGE`). */
  size: number
  /**
   * Disk mtime at the moment of the read — `writeAsset`'s `expectedMtime` guard, from the door
   * that read the bytes (YAZ-879: the drawing modal loads here and saves back through that guard,
   * and a read with no mtime would have left the save with nothing honest to guard on).
   */
  mtime: number
}

/**
 * `writeAsset` — the write half of the asset pipe (YAZ-876). Drawings landed first and images
 * were deliberately NOT widened then; YAZ-1656 (images as first-class citizens, D5) reverses
 * that: THE BODY'S TYPE PICKS THE FILE KIND — bytes → an `IMAGE_EXTENSIONS` path, a string →
 * a `DRAWING_EXTENSIONS` path, any other pairing `UNSUPPORTED_EXTENSION`.
 */
export interface AssetWriteRequest {
  /** Vault root; the resolved target must sit under it (else `BAD_REQUEST`). */
  root: string
  /** The asset's vault-relative path (absolute under `root` also accepted). Never a basename search — writes are never fuzzy. */
  path: string
  /** Scene JSON as UTF-8 (a drawing), or the raw bytes of an image (YAZ-1656); above MAX_FILE_BYTES → `TOO_LARGE`. */
  content: string | Uint8Array
  /** Optimistic-concurrency guard, `writeFile`'s exactly: a differing disk mtime rejects `CONFLICT` and nothing is written. */
  expectedMtime?: number
  /** Create mode (`createFile`'s `wx`): an existing target rejects `ALREADY_EXISTS` and is never overwritten. */
  create?: boolean
}

export interface AssetWriteResponse {
  path: string
  mtime: number
  size: number
}

/**
 * "Paste a link" of an Image cell (YAZ-4802): main downloads one picture from the web, ONCE. `http:`/`https:` only, an
 * `image/*` answer only, at most `MAX_FILE_BYTES` (what `writeAsset` takes), within a timeout. Nothing is written: the
 * renderer saves the bytes through `writeAsset`, the one door into `assets/images/`.
 */
export interface ImageDownloadRequest {
  url: string
}

export interface ImageDownloadResponse {
  bytes: Uint8Array
  /** The answer's `Content-Type`, without parameters (`image/png`). */
  mimeType: string
  /** A file name from the URL's last part, made safe, without its extension ('' when the URL names none). */
  name: string
}

// ---------- drawing:* / diagram:* / fs:create-board (YAZ-3028 D2, ported from Draw's YAZ-1810 / YAZ-1802) ----------

/**
 * The two dates every board main writes carries (Draw's 🔒 YAZ-1834 D1): a drawing's first key
 * `{ "yaseendraw": { createdAt, updatedAt } }`, a diagram's two `yaseendraw-*` attributes on its
 * root `<mxfile>`. Set by main only. Rules and readers: `shared/drawingAssets.ts`, `shared/diagramFile.ts`.
 */
export interface BoardMeta {
  /** Epoch ms. Born on create or on the first save of a board without one; never rewritten once it is a finite number. */
  createdAt: number
  /** Epoch ms of the last in-app save. */
  updatedAt: number
}

/**
 * One image the canvas holds, as it crosses the bridge: the engine's own mime plus a base64
 * `data:` URL. Deliberately NOT the engine's `BinaryFileData`: the bridge must not depend on a
 * renderer package, and `created` / `lastRetrieved` are the engine's bookkeeping, not the file's.
 */
export interface DrawingFileEntry {
  mimeType: string
  /** `data:<mime>;base64,<payload>` — the only form either side accepts. */
  dataURL: string
}

export interface DrawingLoadRequest {
  /** Vault root; the document must resolve inside it. */
  root: string
  /** The document, vault-relative or absolute under `root`. Never a basename search. */
  path: string
  /**
   * For a PICTURE of the scene, never an editor (Draw's 🔒 YAZ-2073 D6): the longest side, in pixels,
   * of the image the scene is drawn into. Each picture then comes back no bigger than it can appear.
   */
  imageMaxPx?: number
}

export interface DrawingLoadResponse {
  /** Absolute path that was read — what every later save addresses. */
  path: string
  /** The file's bytes as UTF-8 text, exactly as on disk — except that a LEGACY scene's embedded `files` map comes back empty: those bytes travel once, in `files`. */
  json: string
  /** Disk mtime of the read: the `expectedMtime` the first save goes back with. */
  mtime: number
  size: number
  /** Every image the scene still references and whose bytes were found, keyed by `fileId`. An id with no bytes is absent: the engine draws its placeholder. */
  files: Record<string, DrawingFileEntry>
  /**
   * The ids of `files` the renderer never ships back: all of them for a board with its pictures
   * inside (YAZ-3943 D5: the save finds them itself), only the ones from the `assets/` store for a
   * "pictures out" board.
   */
  stored: string[]
}

/** One image a save must land in the store before the scene that names it is written. */
export interface DrawingNewFile extends DrawingFileEntry {
  /** Excalidraw's own content id (the SHA-1 of the bytes) — the file's name under `assets/`. */
  fileId: string
}

export interface DrawingSaveRequest {
  root: string
  path: string
  /** The serialized scene. Written verbatim but for the store's own `files: {}` rewrite and the date stamp. */
  json: string
  /** The mtime the renderer last read or wrote; a differing disk mtime rejects `CONFLICT` and writes NOTHING — assets included. */
  expectedMtime?: number
  /** Images the store does not have yet. Written first, so the scene on disk never names bytes that are missing. */
  newFiles: DrawingNewFile[]
}

export interface DrawingSaveResponse {
  path: string
  mtime: number
  size: number
  /** The ids now on disk — the renderer adds them to its persisted set so it never ships them twice. */
  persisted: string[]
  /**
   * YAZ-3943 D5: this save put the pictures inside the file, and `persisted` is EVERY picture the file now holds. The
   * renderer's set becomes it, not grows by it: a deleted picture left the file, so an undo must ship it again (6A item 1).
   */
  inside?: true
  /** YAZ-3943 D5, the 50 MB rule: this save moved the board's pictures out to `assets/` (the block now says so). */
  movedOut?: true
  /** YAZ-3943 4C: the ID this save gave the board (its first save in a vault that gives IDs). Absent when it had one. */
  id?: string
}

/** Resolve image fileIds from `<vault>/assets/` for an inline Excalidraw drawing (YAZ-5040). */
export interface DrawingResolveAssetsRequest {
  root: string
  fileIds: string[]
  imageMaxPx?: number
}

export interface DrawingResolveAssetsResponse {
  files: Record<string, DrawingFileEntry>
  stored: string[]
}

/** Land pasted image bytes into `<vault>/assets/` before saving an inline drawing back into `.md` (YAZ-5040). */
export interface DrawingLandAssetsRequest {
  root: string
  newFiles: DrawingNewFile[]
}

export interface DrawingLandAssetsResponse {
  persisted: string[]
}

export interface DiagramLoadRequest {
  /** Vault root; the document must resolve inside it. */
  root: string
  /** The `.drawio`, vault-relative or absolute under `root`. */
  path: string
}

export interface DiagramLoadResponse {
  /** Absolute path that was read. */
  path: string
  /** The file's XML exactly as it sits on disk (compressed pages included — draw.io inflates them). */
  xml: string
  mtime: number
  size: number
}

export interface DiagramSaveRequest {
  root: string
  path: string
  /** The document as draw.io serialised it: plain `<mxfile>` XML (Draw's 🔒 YAZ-1802 D3). */
  xml: string
  /** A differing disk mtime rejects `CONFLICT` and writes NOTHING. */
  expectedMtime?: number
}

export interface DiagramSaveResponse {
  path: string
  mtime: number
  size: number
}

/**
 * `board:set-read-only` (YAZ-3076 D1): the human's read-only switch, written IN a drawing or a diagram
 * (`shared/readOnly.ts`). The kind comes from the extension of `path`. One read, one atomic write.
 */
export interface BoardReadOnlyRequest {
  root: string
  path: string
  on: boolean
  /** Required: the mtime the tab last read or wrote. A differing disk mtime rejects `CONFLICT` and writes NOTHING (S13). */
  expectedMtime: number
}

/** The file after the write — or as it was, when it already held that value (S11: nothing written, the mtime unmoved). */
export interface BoardReadOnlyResponse {
  path: string
  mtime: number
  size: number
}

/**
 * `board:set-pictures` (YAZ-3943 D5): the cog's "Move pictures out" (`out: true`) and "Keep pictures
 * inside" (`out: false`) on a drawing. One read, one atomic write; nothing is deleted from `assets/`.
 */
export interface BoardPicturesRequest {
  root: string
  path: string
  out: boolean
  /**
   * With `out: true` (YAZ-3943 demo round 3): the board's own pictures folder, relative to the vault root with `/`
   * separators, or absolute for one outside the vault (`isValidPicturesFolder`, else `BAD_REQUEST`; an outside folder the
   * user has not picked in the folder window is `BAD_REQUEST` too). Absent: the vault's `assets/`, and the key is cleared.
   */
  folder?: string
  /** Required: the mtime the tab last read or wrote. A differing disk mtime rejects `CONFLICT` and writes NOTHING. */
  expectedMtime: number
}

/** The file after the write — or as it was, when it already was that way (nothing written, the mtime unmoved). */
export type BoardPicturesResponse = BoardReadOnlyResponse

/**
 * `dialog:pick-pictures-folder` (YAZ-3943 demo round 3): the native folder dialog for a board's own pictures folder —
 * the cog's "Choose a folder…" and Settings › Files & Links › "In a folder you pick". It opens on `current` (the
 * board's folder, relative or absolute) or the vault root, and answers the picked folder RELATIVE to `root` (`/`
 * separators) when it is inside the vault, ABSOLUTE when it is outside — and then puts it on the approved list, so the
 * app may write there. The vault itself, a system folder (`fs/picturesFolders.ts`) or a folder `isValidPicturesFolder`
 * refuses is `BAD_REQUEST` with a readable message.
 */
export interface PickPicturesFolderRequest {
  root: string
  current?: string
  /**
   * Settings' "Choose…" (YAZ-4074 6A item 3): no confirm box follows, so an outside pick is approved at once. The cog
   * leaves it out: its pick is approved only when the move is confirmed (`board:set-pictures`).
   */
  approveNow?: true
}

export type PickPicturesFolderResponse = { folder: string } | { cancelled: true }

/**
 * `board:set-hover-links` (YAZ-3943 demo 2): the cog's "Link preview on hover" on a drawing, `on: false` written as
 * `"hoverLinks": false` in the board's `yaseendraw` block. One read, one atomic write, as Read only.
 */
export interface BoardHoverLinksRequest {
  root: string
  path: string
  on: boolean
  /** Required: the mtime the tab last read or wrote. A differing disk mtime rejects `CONFLICT` and writes NOTHING. */
  expectedMtime: number
}

/**
 * `board:set-fold-arrows` (YAZ-4277 D5, D18, D19): the cog's "Fold arrows" on a drawing: `'app'` (no key: the app
 * setting), or `"foldArrows": "hover"` / `"always"` / `"off"` in the board's `yaseendraw` block. One read, one atomic write, as Read only.
 */
export interface BoardFoldArrowsRequest {
  root: string
  path: string
  value: 'app' | FoldArrowMode
  /** Required: the mtime the tab last read or wrote. A differing disk mtime rejects `CONFLICT` and writes NOTHING. */
  expectedMtime: number
}

/**
 * `board:set-hover-outline` (YAZ-4469 demo): the cog's "Hover outline" on a drawing: `'app'` (no key: the app
 * setting), or `"hoverOutline": true` / `false` in the board's `yaseendraw` block. One read, one atomic write, as Read only.
 */
export interface BoardHoverOutlineRequest {
  root: string
  path: string
  value: 'app' | boolean
  /** Required: the mtime the tab last read or wrote. A differing disk mtime rejects `CONFLICT` and writes NOTHING. */
  expectedMtime: number
}

/**
 * `fs:create-board` (YAZ-3028 D9): a NEW drawing or diagram, born with its empty content. Main picks
 * the content by the kind of `path` — the renderer sends none — stamps the dates, and never
 * overwrites (`ALREADY_EXISTS`). No page ID: IDs are for pages only.
 */
export interface CreateBoardRequest {
  /** Vault root; `path` must resolve inside it. */
  root: string
  /** The new `.excalidraw` or `.drawio`, absolute under `root`. Its parent must exist. */
  path: string
}

export interface CreateBoardResponse {
  path: string
  mtime: number
  size: number
}

/**
 * `fs:board-head` (YAZ-3028 D11): a board's Info, off its file head — one open, a 1 KB read, one
 * `fstat`. Docs' tree carries no dates and does not refresh on a save, so the Info popover asks.
 */
export interface BoardHeadResponse {
  path: string
  mtime: number
  size: number
  /** The board's own dates, or null when it has none yet (the next save writes them). */
  meta: BoardMeta | null
}

/**
 * File › Export Drawing… (Draw's 🔒 YAZ-1775 D3, YAZ-1821; ported by YAZ-3028): the native SAVE sheet
 * and the write behind it, ONE door — a standalone `.excalidraw`, every image embedded, written
 * wherever the user picks. A renderer never holds an arbitrary path it may write to: the only path
 * written is the one the user just typed into the sheet. The vault file is not touched.
 */
export interface SaveDrawingRequest {
  /** The name the sheet opens on, extension included (`<board name>.excalidraw`). */
  defaultName: string
  /** The bytes to write, atomically (tmp + rename), once the user has picked. */
  content: string
}

/** Where the file landed, or `{ cancelled: true }` when the sheet was dismissed and nothing was written. */
export type SaveDrawingResponse = { path: string } | { cancelled: true }

/**
 * `dialog.openDrawing()` (YAZ-3038, Draw's YAZ-1833): the native OPEN-FILE dialog, filtered to
 * `.excalidraw`, for the Components tab's "Import". It answers the BYTES and not just a path: the file
 * an import reaches for is outside the vault, and the renderer has no door that reads an arbitrary
 * absolute path. The read is bounded by `MAX_DRAWING_BYTES`, as `drawing:load` is.
 */
export type OpenDrawingResponse =
  | {
      /** Absolute path of the chosen file. */
      path: string
      /** Its base name WITHOUT the `.excalidraw` extension — what an import names the component. */
      name: string
      /** Its UTF-8 bytes. */
      content: string
    }
  | { cancelled: true }

/**
 * File › Export Image… for a draw.io diagram (YAZ-3028, Draw's 🔒 YAZ-1802 D9): `SaveDrawingRequest`'s
 * one-door rule with a PNG / SVG sheet. The picked name's extension decides which of the two pictures
 * is written, so both arrive with the request, already drawn.
 */
export interface SaveImageRequest {
  /** The name the sheet opens on, extension included (`<diagram name>.png`). */
  defaultName: string
  /** The picture as a `data:image/png;base64,` URL. */
  png: string
  /** The same picture as a `data:image/svg+xml;base64,` URL. */
  svg: string
}

/**
 * The PDF button of a drawing's export box (YAZ-3943 D6): `SaveDrawingRequest`'s one-door rule with a
 * PDF sheet. Main draws the SVG in a hidden window and prints one page the size of the drawing.
 */
export interface SavePdfRequest {
  /** The name the sheet opens on, extension included (`<drawing name>.pdf`). */
  defaultName: string
  /** The engine's export (`exportToSvg`): the fonts and the pictures inline. */
  svg: string
  /** Its size in CSS pixels. */
  width: number
  height: number
}

// ---------- writeFile(req) ----------

export interface FileWriteRequest {
  path: string
  /** Full file contents to write (frontmatter already re-prepended by client). Written atomically (tmp + rename). */
  content: string
  /**
   * Optional optimistic-concurrency guard: the mtime the renderer last read.
   * If provided and the file's current mtime differs, the call rejects with a
   * `BridgeError` whose code is `CONFLICT` (carrying the disk `mtime`) and does NOT write.
   */
  expectedMtime?: number
  /**
   * A tidy-up write that the user did not make on this file (YAZ-3235 D1): a link rewrite after a
   * rename, a deleted column stripped from each page, stale folder values dropped after a move, a
   * folder's id. The bytes land as for any write; the save log skips it, so Recents does not list it.
   */
  quiet?: boolean
}

export interface FileWriteResponse {
  path: string
  mtime: number
  size: number
}

// ---------- createDir(req) ----------

/** `createDir` takes `{ path, title }`: the title its `.folder.md` is born holding (YAZ-2420 🔒 D6). */
export interface CreateDirRequest {
  path: string
  /** The folder's title; omitted → a `.folder.md` holding only its `id`. */
  title?: string
}

export interface CreateDirResponse {
  path: string
}

// ---------- createFile(req) ----------

/**
 * `createFile` takes the bare path or `{ path, content }` (Bible B, GRO-2202): when `content`
 * is given it lands in the same atomic `wx` write — content-at-create, so scaffolded pages and
 * starter bases keep the never-overwrite guarantee without a create-then-write race.
 */
export interface CreateFileRequest {
  path: string
  /** Initial file contents; omitted → a file holding only its `id`. */
  content?: string
  /** The page id to be born with (YAZ-2293), for a caller that needs it before the file exists; omitted → a fresh one. */
  id?: string
}

export interface CreateFileResponse {
  path: string
  mtime: number
  /** The created file's byte length. */
  size: number
  /** The page id written into the file's frontmatter; absent when the seed's frontmatter would not parse. */
  id?: string
}

// ---------- file.rename(req) (Links E1 + E1b, GRO-2194 / GRO-2241) ----------

/**
 * In-app rename/move. Files rename in place or move between folders (extension KIND
 * unchanged: md↔md, base↔base); directories rename/move too (`kind: 'dir'` in the
 * response — no extension rules, dot-dirs and the calling window's own vault root are
 * refused `BAD_REQUEST`). The target's parent must already exist (`NOT_FOUND` — never a
 * mkdir). Never overwrites: an existing target rejects `ALREADY_EXISTS`. The same handler
 * repairs every stored path reference — for a dir, everything at or UNDER it: window
 * roots/files/tabs, recents, folder-state keys and their expanded/lastFile/fold/base-group
 * entries — and pushes `file:renamed` to every window.
 */
export interface RenameFileRequest {
  oldPath: string
  newPath: string
}

/**
 * What Settings shows about the IDs of a vault that uses them (YAZ-2677 🔒 D5, D6), counted by the
 * main process from its index. A folder's settings file counts like a page.
 */
export interface IdsState {
  /** The vault's ID letters now; the default of its folder's name while its `ids.json` holds none (R11). */
  letters: string
  /** Pages that hold a number ID: what "Change letters" changes (S80). */
  pages: number
  /** Pages that still have letters the vault had before, in their ID, in an ID they name or in their file name (S83). */
  stale: number
  /** Pages that hold an old 12-character ID (S88). */
  old: number
  /** A run of "Give old IDs numbers" stopped with files left (`IndexResponse.unfinished`, S90). */
  unfinished: boolean
}

export interface RenameFileResponse {
  oldPath: string
  newPath: string
  /** What moved: a single file, or a directory (E1b — renderers then remap by prefix). */
  kind: 'file' | 'dir'
}

// ---------- file.retitle(req) (YAZ-2420) ----------

/**
 * A title edit (🔒 D16), for a page or a folder: `title` is written to its frontmatter (a folder's
 * `.folder.md`), then it is renamed to the name built from that title. Answers as a rename does,
 * with `newPath` equal to `oldPath` when the built name is the one it has; a path that changed is
 * repaired and pushed exactly as `file.rename`'s is.
 */
export interface RetitleRequest {
  path: string
  title: string
}

/** Pushed to EVERY window after a successful in-app rename; renderers remap their own tabs (a `dir` event remaps every tab under the old prefix). */
export interface FileRenamedEvent {
  oldPath: string
  newPath: string
  kind: 'file' | 'dir'
}

// ---------- file clipboard (YAZ-1674) ----------

/**
 * Cut / Copy from the sidebar (YAZ-1674, D1): the ONE app-wide clipboard lives in main, so a
 * paste in any window — on the same vault or another — takes what any window cut or copied.
 * `paths` is the ORDERED selection (one row, or the whole multi-select), absolute; `op` decides
 * what a later paste does (D2: a cut MOVES through the rename pipeline and pastes once; a copy
 * COPIES and pastes again and again). Session-only, never persisted. Rejects `BAD_REQUEST` for
 * a missing/unknown `op` or an empty `paths`, `NOT_ABSOLUTE` for a relative entry.
 */
export interface FileClipRequest {
  paths: string[]
  op: 'copy' | 'cut'
}

/**
 * `clip:changed` — pushed to EVERY window after every clipboard change: how many, which verb, and
 * the paths as main holds them (absolute, de-duplicated, ordered), so a window can say what
 * pasting a Cut would move (D21); null when empty (the menu's disabled "Paste").
 */
export type FileClipState = { count: number; op: 'copy' | 'cut'; paths: string[] } | null

/**
 * Paste the clipboard INTO this folder (D5: a dir row → itself, a file row → its parent, blank space → the vault root). Must exist — never created.
 * `expect` is the clip the window confirmed with a fresh `clipState()` read at paste time (YAZ-3266): its verb and paths, as
 * main answered them. Main pastes only that clip: when its own choice (`clipNow()`) differs, nothing is pasted and the paste
 * fails `CONFLICT` with `CLIP_CHANGED`. So the window's D21 sheet, D20 and undo record always speak for the clip that ran.
 */
export interface PasteRequest {
  targetDir: string
  expect: { op: 'copy' | 'cut'; paths: string[] }
}

/** `fs:paste`'s `CONFLICT` (YAZ-3266): the clipboard is not the one the window confirmed, so nothing was pasted. */
export const CLIP_CHANGED = 'The clipboard changed. Paste again.'

/**
 * Per-entry outcome of a paste (D3): every clipboard entry lands in exactly one of the two
 * lists, in clipboard order — except a cut entry already in `targetDir`, which is skipped
 * silently (nothing to do). A copy that clashes takes Finder's next free name (`Page copy.md`,
 * `Page copy 2.md`; folders keep the whole name); a cut that clashes fails `ALREADY_EXISTS`.
 * A cut across volumes fails `IO_ERROR` ("cannot move across disks; copy it instead"); a
 * stale entry `NOT_FOUND`; a hidden source or a folder into itself `BAD_REQUEST`.
 */
export interface PasteResponse {
  pasted: { from: string; to: string; kind: 'file' | 'dir' }[]
  failed: { from: string; code: BridgeErrorCode; message: string }[]
}

/** "Duplicate page" in a folder page's row menu (YAZ-4592 S26): `path` is copied beside itself. The answer is the one entry that landed. */
export interface DuplicateRequest {
  path: string
}

/**
 * Finder's items dropped on a folder of the sidebar (YAZ-3253 D3, D9A): absolute paths, as the
 * preload's `file.pathFor` reads them, moved INTO `targetDir`, which must be in a vault of the
 * calling window. The app clipboard is never read or written.
 */
export interface ImportRequest {
  paths: string[]
  targetDir: string
}

/** The sentence a move between two vaults hears (YAZ-2602 R11): from the sidebar, App's door and main (`fs:import`, S22) alike. */
export const BETWEEN_VAULTS = 'To move between vaults, use cut and paste'

/**
 * Per-item outcome of a drop from Finder (YAZ-3253 D9A), in the order of `paths`. From the same
 * disk an item MOVES (`moved`, through the paste's move verb); from another disk (`EXDEV`) it is
 * COPIED under its own name and stays in Finder (`copied`). A clash fails `ALREADY_EXISTS` and the
 * item stays (S19). An item inside another vault the app has open fails `BAD_REQUEST` "To move
 * between vaults, use cut and paste" (S22). A hidden item (its name starts with ".") is in no list (S20).
 */
export interface ImportResponse {
  moved: PasteResponse['pasted']
  copied: PasteResponse['pasted']
  failed: PasteResponse['failed']
}

/**
 * Rows dragged out of the sidebar (YAZ-3254 D4): each path absolute and inside a vault of the
 * calling window (never a vault itself); `icon` the drag's pill (D6), a `data:image/png;base64,`
 * URL under 64 KB. Main starts the OS drag (`webContents.startDrag`), and Finder takes copies.
 */
export interface DragOutRequest {
  paths: string[]
  icon: string
}

/**
 * Files dropped anywhere in a window of the app (YAZ-3263): their absolute paths, as the preload's
 * `file.pathFor` reads them. Main matches them to the last drag out of ANOTHER window: a drop in a
 * window of the app is no copy to Finder, so that window's box must not ask.
 */
export interface DroppedHereRequest {
  paths: string[]
}

/** `file:drag-landed`, to the ONE window whose drag out another window of the app took (YAZ-3263): the paths of that drag, as its `fs:drag-out` sent them. */
export interface DragLandedEvent {
  paths: string[]
}

/**
 * `file:drag-ended`, to the ONE window whose `fs:drag-out` started the drag (YAZ-3294 D24): the mouse
 * button came up. The paths of that drag, as its `fs:drag-out` sent them. macOS only.
 */
export interface DragEndedEvent {
  paths: string[]
  /** The release was over a Finder window or the desktop (YAZ-5840 D1): only there did Finder take a copy. */
  overFinder: boolean
}

/**
 * The sound of a gesture that succeeded (YAZ-3267 D15), as Finder plays it: `land` when items land
 * (a paste, a drag-move, a Finder drop, an undo or a redo of a move), `trash` when items go to the Trash.
 */
export type GestureSound = 'land' | 'trash'

// ---------- pickFolder() ----------

/**
 * Opens Electron's native open-directory dialog, parented to the calling window, and resolves
 * once the user picks a folder or cancels. Dialog failure → rejects `PICKER_FAILED`. One dialog
 * in flight per window: a call while that window's dialog is open resolves `{ cancelled: true }`.
 */
export type PickFolderResponse =
  | {
      /** Absolute path of the chosen folder, without trailing slash. */
      path: string
    }
  | {
      /** The user dismissed the dialog. */
      cancelled: true
    }

// ---------- watch(root, listener) ----------

/**
 * Delivered to the listener for as long as the subscription lives. A `ready` event is sent
 * once the watcher has completed its initial scan (at once for late joiners of a shared root).
 */
export type WatchEvent =
  | { type: 'ready'; root: string }
  | { type: 'add'; path: string; mtime: number }
  | { type: 'change'; path: string; mtime: number }
  | { type: 'unlink'; path: string }
  | { type: 'addDir'; path: string }
  | { type: 'unlinkDir'; path: string }
  | { type: 'error'; message: string }

// ---------- App state (main-owned `yaseendocs.json`, D9 — GRO-2159) ----------

/** `AppState.recents` — most-recent first, max MAX_RECENT_ROOTS, de-duplicated. */
export type RecentRoots = Array<{ path: string; lastOpened: number }>
export const MAX_RECENT_ROOTS = 10

/** Pure: prepend `path` to the MRU list, de-duplicated, capped — shared by the client cache and the main store. The app's own vault (the card skill, YAZ-5108) never joins: `list` comes back as it is. */
export function addRecentRoot(list: RecentRoots, path: string, now: number): RecentRoots {
  if (isAppVault(path)) return list
  return [{ path, lastOpened: now }, ...list.filter((r) => r.path !== path)].slice(0, MAX_RECENT_ROOTS)
}

/** Trailing slash off (never off `/` itself), so `/v` and `/v/` name the same root. */
export const stripSlash = (p: string): string => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p)

/** A window shows this many vaults at most (YAZ-2602 R7): each one holds a watcher and an index. */
export const MAX_WINDOW_ROOTS = 8

/**
 * The vault-list invariant (YAZ-2602 D1), shared by the loader, the IPC boundary and the client cache:
 * `root` is the FIRST entry, the rest follow in their order with the trailing slash off, a vault
 * appears once, the list is cut at MAX_WINDOW_ROOTS, and `root: null` ⇔ `[]`.
 */
export function normalizeRoots(roots: readonly string[], root: string | null): string[] {
  if (root === null) return []
  const seen = new Set([stripSlash(root)])
  const out = [root]
  for (const r of roots) {
    const vault = stripSlash(r)
    if (seen.has(vault)) continue
    seen.add(vault)
    out.push(vault)
  }
  return out.slice(0, MAX_WINDOW_ROOTS)
}

/** The vault of `roots` that holds `path` (or is it) — the most specific one, by segment; null when none does (YAZ-2602). */
export function rootOfPath(roots: readonly string[], path: string): string | null {
  let best: string | null = null
  for (const root of roots) {
    const r = stripSlash(root)
    if (path !== r && !path.startsWith(r === '/' ? '/' : `${r}/`)) continue
    if (best === null || r.length > stripSlash(best).length) best = root
  }
  return best
}

/** The same SET of vaults (YAZ-2602 D8, S65): the order and a trailing slash do not count, and a vault counts once. */
export function sameVaults(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a.map(stripSlash))
  const right = new Set(b.map(stripSlash))
  return left.size === right.size && [...left].every((vault) => right.has(vault))
}

/**
 * THE PLACE OF A WINDOW (YAZ-4922 🔒 D3). A window's `roots` are its places: each is a vault, or "a folder of <vault>"
 * (`FolderState.in`). The place is the window's identity — the recents, the vault switcher's rows, Open / Not open, ⌘1–9,
 * the workspaces and the windows a reopen brings back all name it. What a place's pages are read and written AS is its
 * vault: the index, the IDs, the links, the sync and `.yaseendocs`. `placeVault` is that vault; a vault is its own.
 */
export const placeVault = (folders: Readonly<Record<string, Pick<FolderState, 'in'> | undefined>> | undefined, place: string): string => folders?.[place]?.in ?? place

/** Each place's vault (`placeVault`), in order: what the main process reads and writes a window's pages as. */
export const placeVaults = (folders: Readonly<Record<string, Pick<FolderState, 'in'> | undefined>> | undefined, places: readonly string[]): string[] => places.map((place) => placeVault(folders, place))

/** What the app calls a place (YAZ-4922 D3): its display name, else its folder name; "a folder of" reads "<folder> · in <vault>". */
export function placeName(folders: Readonly<Record<string, Pick<FolderState, 'in' | 'name'> | undefined>>, place: string): string {
  const own = folders[place]?.name ?? basename(place)
  const vault = folders[place]?.in
  return vault == null ? own : `${own} · in ${folders[vault]?.name ?? basename(vault)}`
}

/** Last path segment (trailing slashes ignored); the input itself for `/`. The client's `lib/paths` hands it on; it is here so `listVaults` and `keyedVaults` name a folder the same way (YAZ-2556). */
export function basename(p: string): string {
  const trimmed = p.replace(/\/+$/, '')
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || p
}

/**
 * The open vaults (YAZ-2555 D1): every vault of every window (YAZ-2602 D6), once per vault, Welcome
 * windows (no vault) left out. `listVaults` reads it for the vault switcher's list; main's door (`openRecentBeside`) has its own filter
 * over the live windows, and both compare roots through `stripSlash`.
 */
export function openVaultRoots(windows: readonly { roots: readonly string[] }[]): string[] {
  const roots: string[] = []
  for (const w of windows) {
    for (const vault of w.roots) {
      const root = stripSlash(vault)
      if (!roots.includes(root)) roots.push(root)
    }
  }
  return roots
}

/** Collapsed outline fold keys per file (see client `outlineFoldKeys.ts`) are capped at this many. */
export const MAX_FOLD_KEYS_PER_FILE = 500

/** Collapsed group keys per base view (Bases 4C, GRO-2137) are capped at this many. */
export const MAX_COLLAPSED_GROUP_KEYS = 200

/** A vault display name (YAZ-1974 D3) is cut to this many characters (code points, so an emoji is never split). */
export const MAX_VAULT_NAME = 80

/** A display name as stored (YAZ-1974 D3): trimmed and capped; empty or not a string → null (= the folder name). */
export function cleanVaultName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = [...raw.trim()].slice(0, MAX_VAULT_NAME).join('')
  return name === '' ? null : name
}

/** A vault's number (YAZ-2555 D2): a whole number 1–9, else null. */
export function cleanVaultKey(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 9 ? raw : null
}

/** A vault that has a number (YAZ-2555 D2), as the Window menu and the "Set shortcut" flyout list it: `name` is its display name, else its folder name. */
export interface KeyedVault {
  key: number
  path: string
  name: string
}

/**
 * The vaults that have a number, in number order (YAZ-2555 D2). ONE function since YAZ-2556: the
 * Window menu's rows (`menuKeyedVaults`), the "Set shortcut" flyout (`storage.keyedVaults`) and
 * `listVaults` all call it, so the three cannot name or order a numbered vault differently.
 */
export function keyedVaults(folders: Readonly<Record<string, FolderState>>): KeyedVault[] {
  return Object.entries(folders)
    .flatMap(([path, folder]) => (folder.key === null ? [] : [{ key: folder.key, path, name: folder.name ?? basename(path) }]))
    .sort((a, b) => a.key - b.key)
}

/** Entries in a vault's `.yaseendocs/favorites.json` (YAZ-1766 D2, in the vault since 6A/D11) are capped at this many on read and write. */
export const MAX_FAVORITES = 500
/** A vault's focus list (YAZ-2619; in the vault since YAZ-2702) holds at most this many paths, on read and write. */
export const MAX_FOCUS = 500
/**
 * The Favorites order across vaults (YAZ-2631 D1) holds at most this many paths: MAX_FAVORITES for each of MAX_WINDOW_ROOTS vaults.
 * The focus order across vaults (`AppState.focusOrder`, YAZ-2702 Decision 3) has the same limit: MAX_FOCUS is MAX_FAVORITES.
 */
export const MAX_FAVORITES_ORDER = 4000

/**
 * The Favorites order across vaults once a window hands in `paths` for the vaults `roots` (YAZ-2631
 * R5): after a drag, its favorites in their new order, for the vaults whose list it has read (R25);
 * after a remove, the stored order without the removed paths (R23). The paths take the places the
 * entries of `roots` held, a path with no place goes last, and an entry of a vault that is not in
 * `roots` keeps its place. Main merges with it and the renderer's cache does too, so both hold one
 * answer. `stored` itself when nothing changes. The focus order across vaults (`AppState.focusOrder`,
 * YAZ-2702 Decision 3) is merged by this same function: one rule for the two lists.
 */
export function mergeFavoritesOrder(stored: string[], roots: readonly string[], paths: readonly string[]): string[] {
  const mine = new Set(paths)
  const fresh = [...mine]
  let taken = 0
  // One path for each place a window's entry held; a place with no path left for it closes.
  const placed = stored.flatMap((path) => (mine.has(path) ? (taken < fresh.length ? [fresh[taken++]] : []) : rootOfPath(roots, path) === null ? [path] : []))
  const next = [...placed, ...fresh.slice(taken)].slice(0, MAX_FAVORITES_ORDER)
  return next.length === stored.length && next.every((path, at) => path === stored[at]) ? stored : next
}

/**
 * `WindowEntry.sidebarLens` — which lens the sidebar's chrome-v2 ROW 1 tabs show (YAZ-847):
 * `files` (the file explorer), `focus` (the focus lists of the window's vaults, YAZ-2619, in the
 * vault since YAZ-2702 — the tab between the two), `favorites` (the pinned files and folders, YAZ-1766 D1)
 * or `sessions` (the saved sessions of the app, YAZ-3147 D4 — a stored lens like the other three).
 * Window identity like `sidebarCollapsed` since YAZ-1628 (global, like `sidebarWidth`, from
 * YAZ-847 until then): the tabs are not per-folder view state, so there is no per-root keying
 * and no `FolderState` entry. Default `DEFAULT_SIDEBAR_LENS` (`files` since YAZ-1846) — a
 * pre-847 state file simply gains it, and a pre-1628 file's retired global value seeds every
 * window that has none of its own. A state file that still names the retired `topics` lens reads
 * as the default one, and its two retired keys are ignored on load (`store.ts`).
 */
export type SidebarLens = 'files' | 'focus' | 'favorites' | 'sessions' | 'recents'
/** The tabs' order, left→right — independent of the default lens (🔒 D3, YAZ-1846). Recents (YAZ-3235 D4) stands last, right of Sessions (YAZ-3147 D4). */
export const SIDEBAR_LENSES: readonly SidebarLens[] = ['files', 'focus', 'favorites', 'sessions', 'recents']
/** The lens a brand-new window, and a switch to a different vault, opens on (🔒 D1/D2, YAZ-1846). */
export const DEFAULT_SIDEBAR_LENS: SidebarLens = 'files'
export const isSidebarLens = (v: unknown): v is SidebarLens => SIDEBAR_LENSES.includes(v as SidebarLens)
/** The tabs of the sidebar's row 1 (YAZ-2638 D2): the lenses, and Search — a tab that is never stored. */
export type SidebarTab = SidebarLens | 'search'
/** The order the tabs are drawn in: Search stands right after Files. */
export const SIDEBAR_TABS: readonly SidebarTab[] = ['files', 'search', 'focus', 'favorites', 'sessions', 'recents']
/** The buttons at the right end of the tab row that can leave the bar (YAZ-3273 D9, D10): Sort, Collapse all, and the ⋯ button itself. */
export type SidebarButton = 'sort' | 'fold' | 'more'
export const SIDEBAR_BUTTONS: readonly SidebarButton[] = ['sort', 'fold', 'more']
/**
 * The tab row as the reader set it (YAZ-3273 D8): `order` has each tab once, `hidden` the tabs that
 * live in the ⋯ menu — never `files` (D6) — and `hiddenButtons` the buttons that left the bar (D9, D10).
 * Global to this Mac, like `sidebarSort`; the loader repairs it (`sanitizeSidebarTabs`, `store.ts`).
 */
export interface SidebarTabsPrefs {
  order: SidebarTab[]
  hidden: SidebarTab[]
  hiddenButtons: SidebarButton[]
}
/** The `SIDEBAR_TABS` order, nothing hidden: the row before YAZ-3273. */
export const DEFAULT_SIDEBAR_TABS: SidebarTabsPrefs = { order: [...SIDEBAR_TABS], hidden: [], hiddenButtons: [] }
/**
 * The selection toolbar's groups, each with its buttons in the default order (YAZ-3806 T5). Which group a button is
 * in never changes: the user changes only the order and which buttons show.
 */
export const TOOLBAR_LAYOUT = {
  lineType: ['h1', 'h2', 'h3', 'text'],
  lists: ['checklist', 'bulletList', 'numberedList'],
  // `highlight-more` (YAZ-4348 demo round 2): the ▾ of the highlight colour panel. Last, so a saved order (the loader
  // appends a new button) puts it right after the highlight buttons too. Pink left the strip for the panel (demo round
  // 2, Yasin): a saved setting that still names `highlight-pink` loses it on load, as any unknown name.
  textStyle: ['bold', 'italic', 'underline', 'strikethrough', 'font-size', 'text-color', 'highlight', 'highlight-green', 'highlight-blue', 'highlight-more'],
  insert: ['code', 'link'],
} as const
export type ToolbarGroupId = keyof typeof TOOLBAR_LAYOUT
export type ToolbarButtonId = (typeof TOOLBAR_LAYOUT)[ToolbarGroupId][number]
export const TOOLBAR_GROUPS = Object.keys(TOOLBAR_LAYOUT) as ToolbarGroupId[]
export const TOOLBAR_BUTTONS: readonly ToolbarButtonId[] = Object.values(TOOLBAR_LAYOUT).flat()
/**
 * The selection toolbar as the user set it (YAZ-3806 T5): `groups` and `buttons` have each name once — a group's
 * buttons go in their `buttons` order — and `hidden` the buttons that do not show. Travels with the settings; the
 * loader repairs it (`sanitizeToolbarPrefs`, `store.ts`).
 */
export interface ToolbarPrefs {
  groups: ToolbarGroupId[]
  buttons: ToolbarButtonId[]
  hidden: ToolbarButtonId[]
}
export const DEFAULT_TOOLBAR: ToolbarPrefs = { groups: [...TOOLBAR_GROUPS], buttons: [...TOOLBAR_BUTTONS], hidden: [] }
/** A custom highlight colour (lowercase `#rrggbb`) and how many times it was picked (YAZ-4348 demo round 2). */
export interface HighlightCustomColor {
  color: string
  uses: number
}
/** How many custom highlight colours the settings keep: more than the row shows, so a new colour can climb into it. */
export const HIGHLIGHT_CUSTOM_COLORS_KEPT = 10
/** How many the highlight panel's "Most used custom colours" row shows: one row of its grid. */
export const HIGHLIGHT_CUSTOM_COLORS_SHOWN = 5
/** A custom highlight colour exactly as the page's mark and this setting keep it: lowercase `#rrggbb` or `#rrggbbaa`. */
export const isHighlightHex = (v: unknown): v is `#${string}` => typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v)
/** Named soft-wash highlights allowed in quick highlight slots (`yellow` saves as `==text==`). */
export const QUICK_HIGHLIGHT_NAMES = ['yellow', 'green', 'blue', 'pink', 'orange', 'purple', 'red', 'gray'] as const
export type QuickHighlightSlot = (typeof QUICK_HIGHLIGHT_NAMES)[number] | `#${string}`
export type QuickHighlightColors = [QuickHighlightSlot, QuickHighlightSlot, QuickHighlightSlot]
export const DEFAULT_QUICK_HIGHLIGHT_COLORS: QuickHighlightColors = ['yellow', 'green', 'blue']
export const isQuickHighlightSlot = (v: unknown): v is QuickHighlightSlot =>
  typeof v === 'string' && ((QUICK_HIGHLIGHT_NAMES as readonly string[]).includes(v) || isHighlightHex(v))
export const isQuickHighlightColors = (v: unknown): v is QuickHighlightColors =>
  Array.isArray(v) && v.length === 3 && v.every(isQuickHighlightSlot)
export const sanitizeQuickHighlightColors = (v: unknown): QuickHighlightColors => {
  if (!Array.isArray(v)) return [...DEFAULT_QUICK_HIGHLIGHT_COLORS]
  return [
    isQuickHighlightSlot(v[0]) ? v[0] : DEFAULT_QUICK_HIGHLIGHT_COLORS[0],
    isQuickHighlightSlot(v[1]) ? v[1] : DEFAULT_QUICK_HIGHLIGHT_COLORS[1],
    isQuickHighlightSlot(v[2]) ? v[2] : DEFAULT_QUICK_HIGHLIGHT_COLORS[2],
  ]
}
/** A kept entry: a lowercase `#rrggbb` and a whole count of one or more. */
export const isHighlightCustomColor = (v: unknown): v is HighlightCustomColor =>
  typeof v === 'object' && v !== null && isHighlightHex((v as HighlightCustomColor).color) &&
  Number.isInteger((v as HighlightCustomColor).uses) && (v as HighlightCustomColor).uses >= 1
/** How a tab of the sidebar orders its rows (YAZ-3227 D4). `manual` is the drag order of Focus and Favorites, and of Files since YAZ-5916 (each folder's order in the vault, `shared/filesOrder.ts`). `best` is Search's alone (YAZ-3511 D12). */
export type SortBy = 'manual' | 'name' | 'updated' | 'best'
/**
 * One tab's sort (YAZ-3227): `reverse` flips the natural way — Name reads A to Z, Last updated newest first.
 * `kinds` is the menu's "Kind first" (YAZ-4614 D66): the rows of a level go by kind (folders, pages, drawings, diagrams,
 * PDFs, images, text files, other files), then by the sort inside each kind. Absent = off, so a file from before reads as before.
 */
export interface TabSort {
  by: SortBy
  reverse: boolean
  kinds?: boolean
}
/** The tabs that sort (YAZ-3227 D5). Search has its own `searchSort` (YAZ-3511); Sessions and Recents (YAZ-3235) have none. */
export type SortedTab = 'files' | 'focus' | 'favorites'
export type SidebarSort = Record<SortedTab, TabSort>
/** The tabs the sort menu serves: the sorted tabs and Search, whose sort is its own (YAZ-3511 D3). */
export type SortMenuTab = SortedTab | 'search'
export const SORT_MENU_TABS: readonly SortMenuTab[] = ['files', 'focus', 'favorites', 'search']
/** Files by name, A to Z (as before YAZ-3227); Focus and Favorites in their own drag order (D6). */
export const DEFAULT_SIDEBAR_SORT: SidebarSort = { files: { by: 'name', reverse: false }, focus: { by: 'manual', reverse: false }, favorites: { by: 'manual', reverse: false } }
/** The Search tab's sort (YAZ-3511 D12): Best match. Never Manual: a search has no drag order. */
export const DEFAULT_SEARCH_SORT: TabSort = { by: 'best', reverse: false }
/** Which tabs show the last updated date at the right end of each row (YAZ-3511 D10, YAZ-6537): one switch per tab; `recents` defaults to on when omitted. */
export type RowDateTab = SortMenuTab | 'recents'
export type RowDates = Record<SortMenuTab, boolean> & { recents?: boolean }
export const DEFAULT_ROW_DATES: RowDates = { files: false, focus: false, favorites: false, search: true }
/** Which list of a vault the window shows (YAZ-4450 D1): its own, or its list for a window with two or more vaults. */
export type ListScope = 'vault' | 'workspace'
export const LIST_SCOPES: readonly ListScope[] = ['vault', 'workspace']
/** "Separate list for workspaces" (YAZ-4450 D4): one switch for Focus, one for Favorites. On by default: a workspace shows its own lists. */
export type WorkspaceLists = Record<'focus' | 'favorites', boolean>
export const DEFAULT_WORKSPACE_LISTS: WorkspaceLists = { focus: true, favorites: true }

/**
 * `AppState.sidebarWidth` — the drag-to-resize bounds (YAZ-738), clamped on every write and on load. The max is only a
 * bound on a stored value since YAZ-3511 D18: the sidebar grows until the page keeps `MAIN_WORKSPACE_MIN_W`.
 */
export const SIDEBAR_MIN_W = 180
export const SIDEBAR_MAX_W = 2000
export const SIDEBAR_DEFAULT_W = 260

/** Per-window right-panel geometry. Width persists even while the panel is hidden. */
export const RIGHT_PANEL_MIN_W = 320
export const RIGHT_PANEL_MAX_W = 720
export const RIGHT_PANEL_DEFAULT_W = 440
/** Main workspace width reserved before the right panel switches to temporary overlay mode. */
export const MAIN_WORKSPACE_MIN_W = 360

export interface RightPanelIdentity {
  open: boolean
  width: number
  /** Absolute page paths in visible header order; disjoint from the window's main `tabs`. */
  items: string[]
  /** The one expanded right item, or null when all headers are collapsed. */
  expanded: string | null
}

export function defaultRightPanelIdentity(): RightPanelIdentity {
  return { open: false, width: RIGHT_PANEL_DEFAULT_W, items: [], expanded: null }
}

/** Global content-width presets, ordered exactly as shown in Settings (YAZ-1176). */
export const CONTENT_WIDTHS = ['narrow', 'medium', 'full'] as const
/** A step of Content width by its name. */
export type ContentStep = (typeof CONTENT_WIDTHS)[number]
/**
 * Content width (YAZ-5871 D1): a step by its name, or Custom, whole px of text from `PAGE_WIDTH_MIN` to `PAGE_WIDTH_MAX`.
 * Settings' `contentWidth` and a page's `page-width` hold one. An old value (a step) stays valid; an old app copy reads a
 * number as Narrow.
 */
export type ContentWidth = ContentStep | number
export const PAGE_WIDTH_MIN = 400
/** Settings' Explore window width (YAZ-5976): the Custom px box's range and its start. The window cuts it further. */
export const EXPLORE_WIDTH_MIN = 400
export const EXPLORE_WIDTH_MAX = 4000
export const EXPLORE_WIDTH_START = 800
export const isExploreWidth = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= EXPLORE_WIDTH_MIN && v <= EXPLORE_WIDTH_MAX)
export const PAGE_WIDTH_MAX = 2400
/** Custom's start in the controls: Medium's px. */
export const PAGE_WIDTH_START = 900
export const isContentWidth = (v: unknown): v is ContentWidth =>
  (typeof v === 'string' && (CONTENT_WIDTHS as readonly string[]).includes(v)) || (typeof v === 'number' && Number.isInteger(v) && v >= PAGE_WIDTH_MIN && v <= PAGE_WIDTH_MAX)
/** Global tab-width presets shared by Active tab width and Inactive tab width (YAZ-6464, YAZ-6485). */
export const TAB_WIDTH_PRESETS = ['auto', 'compact', 'medium', 'wide'] as const
export type TabWidthPreset = (typeof TAB_WIDTH_PRESETS)[number]
export type TabWidth = TabWidthPreset | number
export const TAB_WIDTH_MIN = 80
export const TAB_WIDTH_MAX = 400
export const TAB_WIDTH_START = 200
export const isTabWidth = (v: unknown): v is TabWidth =>
  (typeof v === 'string' && (TAB_WIDTH_PRESETS as readonly string[]).includes(v)) || (typeof v === 'number' && Number.isInteger(v) && v >= TAB_WIDTH_MIN && v <= TAB_WIDTH_MAX)
/**
 * Page position (YAZ-5871 D2): where a page's column sits when the window is wider than it. Centre (the default, the look
 * before) or Left. Full has no position: its column fills the window. Settings' `contentPosition` and a page's
 * `page-position` hold one.
 */
export const CONTENT_POSITIONS = ['center', 'left'] as const
export type ContentPosition = (typeof CONTENT_POSITIONS)[number]
export const isContentPosition = (v: unknown): v is ContentPosition => typeof v === 'string' && (CONTENT_POSITIONS as readonly string[]).includes(v)
/**
 * Each Content width step as the widest the text gets, px; `null` is the whole window (YAZ-5144, Yaseen: "even though
 * its set to "narrow" it doesnt look like there's a big change bw the options?"). The steps were the shell's 1040 px
 * and 1440 px: at a 1180 px page (a 1440 px window less the sidebar) the text was 944 px, then 1084 px for Medium AND
 * Full. Now: Narrow 640 px, about 75 letters of 16 px text, a book's line; Medium 900 px; Full the window. Each step
 * is about 250 px apart at a common window. The pages' column adds its 48 px sides (`--content-max-width`); Card
 * width uses the same steps for a card's text (`--card-text-width`).
 */
export const CONTENT_TEXT_WIDTHS: Readonly<Record<ContentStep, number | null>> = { narrow: 640, medium: 900, full: null }
/**
 * Settings › Review › Card width, Custom (YAZ-5144 round 2, Yaseen: "custom gives you a px that you can adjust"): the
 * card's text at most this many px. It starts at Narrow's 640; Clean sets Mochi's line, about 62 letters (31em of the
 * Inbox's 16.8 px text, so 520 px).
 */
export const CARD_WIDTH_MIN = 400
export const CARD_WIDTH_MAX = 1600
export const CARD_WIDTH_START = 640
export const CARD_WIDTH_CLEAN = 520
export const isCardWidth = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= CARD_WIDTH_MIN && v <= CARD_WIDTH_MAX
/**
 * Settings › Cards › Card look › Card text size, Custom (YAZ-5387, Yaseen: "add text sizing for cards ... same as pages
 * versus custom"): a card's text in whole px. It starts at the pages' default 16 px; 12–32, so a card read at arm's
 * length in the Inbox can be larger than any page.
 */
export const CARD_TEXT_SIZE_MIN = 12
export const CARD_TEXT_SIZE_MAX = 32
export const CARD_TEXT_SIZE_START = 16
export const isCardTextSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= CARD_TEXT_SIZE_MIN && v <= CARD_TEXT_SIZE_MAX
/**
 * Card look › Card title size (YAZ-5387, Yaseen: "why wouldn't we just give them the px just like we give them px for
 * everything else? ... default or custom"): `null`, Default, follows the card's text at `CARD_TITLE_SCALE` (18 px next to
 * 16 px text), so a bigger card text brings its title along; else Custom, whole px, 12–40, everywhere a card shows.
 * Custom starts at Default's size for the card text of the moment (`cardTitleSizeStart`). `--card-title-size` on `.app`,
 * Custom only. A file saved with round 1's Small · Medium · Large fails the door and reads Default.
 */
export const CARD_TITLE_SCALE = 1.125
export const CARD_TITLE_SIZE_MIN = 12
export const CARD_TITLE_SIZE_MAX = 40
export const isCardTitleSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= CARD_TITLE_SIZE_MIN && v <= CARD_TITLE_SIZE_MAX
/** Default's title size in whole px for a Card text size (`null`, Same as pages, reads the pages' 16 px). */
export const cardTitleSizeStart = (cardTextSize: number | null): number => Math.round((isCardTextSize(cardTextSize) ? cardTextSize : CARD_TEXT_SIZE_START) * CARD_TITLE_SCALE)

/**
 * `AppState.settings` — app-global editor preferences (GRO-2024). Applied as CSS custom
 * properties on the app container; never written into the markdown on disk.
 */
// ---------- Canvas preferences (Draw's 🔒 YAZ-1775 D9, ported by YAZ-3028) ----------

/**
 * The user-level canvas preferences held in `SettingsState.canvas` (ported from Draw by YAZ-3028; the Settings › Canvas page, YAZ-3037): the engine's
 * `browser: true, export: false` appState (`packages/excalidraw/appState.ts`) plus frame
 * visibility. The TYPE and the DEFAULTS live in this leaf file; the mapping to and from the
 * engine's appState keys is `shared/canvasPrefs.ts`, which imports from here so that nothing
 * downstream of the mapping has to know about the engine.
 *
 * WHY here and not in the engine's own localStorage (the web app's answer): the engine package
 * does not persist appState, so grid / tool lock / zen would reset on every mount, be invisible
 * to the settings cog, and differ per window. One store, broadcast to every window, is the rule.
 */
export const SELECT_ON_MODES = ['wrap', 'overlap'] as const
export type SelectOn = (typeof SELECT_ON_MODES)[number]
/** The engine's roughness presets (`ROUGHNESS`): architect 0, artist 1, cartoonist 2. */
export const ROUGHNESS_LEVELS = [0, 1, 2] as const
export type Roughness = (typeof ROUGHNESS_LEVELS)[number]
export const TEXT_ALIGNS = ['left', 'center', 'right'] as const
export type TextAlign = (typeof TEXT_ALIGNS)[number]

/**
 * The laser's own settings (🔒 YAZ-1989 D1), in the fork's spelling so the mapping is a straight
 * copy; the first of each list is the stock laser and the default. `canvasPrefsEngine.test.ts`
 * pins the lists and defaults to the vendored engine's exports.
 */
export const LASER_TRAIL_MODES = ['fade', 'hold', 'sticky'] as const
export type LaserTrailMode = (typeof LASER_TRAIL_MODES)[number]
export const LASER_COLORS = ['#ff0000', '#ffd400', '#00c853', '#2979ff', '#d500f9'] as const
export type LaserColor = (typeof LASER_COLORS)[number]
export const LASER_SIZES = ['S', 'M', 'L'] as const
export type LaserSize = (typeof LASER_SIZES)[number]
export const SNAP_GAP_STYLES = ['pill', 'bracket', 'band'] as const
export type SnapGapStyle = (typeof SNAP_GAP_STYLES)[number]
export const SNAP_COLOR_PRESETS = ['#e024a7', '#3b82f6', '#10b981', '#f97316', '#ef4444', '#8b5cf6'] as const

/**
 * The fork's `FONT_FAMILY` ids the Settings › Canvas "Default font" row offers
 * (`packages/common/src/constants.ts`; ported from Draw by YAZ-3037), Assistant first because it is the
 * default. Id 4 is deliberately absent: the fork leaves it unused for historical reasons.
 */
export const FONT_FAMILY_OPTIONS: ReadonlyArray<{ id: number; label: string }> = [
  { id: 10, label: 'Assistant' },
  { id: 5, label: 'Excalifont' },
  { id: 1, label: 'Virgil' },
  { id: 2, label: 'Helvetica' },
  { id: 3, label: 'Cascadia' },
  { id: 6, label: 'Nunito' },
  { id: 7, label: 'Lilita One' },
  { id: 8, label: 'Comic Shanns' },
  { id: 9, label: 'Liberation Sans' },
  { id: 11, label: 'Inter' },
  { id: 12, label: 'Roboto' },
  { id: 13, label: 'Liberation Serif' },
  { id: 14, label: 'IBM Plex Mono' },
]

export interface CanvasPrefs {
  gridModeEnabled: boolean
  objectsSnapModeEnabled: boolean
  /** YAZ-5986 D5: how equal-spacing gap guides and Option-hover distances render. */
  snapGapStyle: SnapGapStyle
  /** YAZ-5986: custom `#rrggbb` color for snap guides, gap spacing, and distance pills. */
  snapColor: string
  /** YAZ-5986: opt-in live W × H pixel badge while resizing shapes (default off). */
  showResizeSizeBadge: boolean
  /** The engine's `isMidpointSnappingEnabled`. */
  snapToMidpoints: boolean
  /** The engine's `isBindingEnabled` (arrows bind to the shapes they touch). */
  arrowBinding: boolean
  /** The engine's `boxSelectionMode`: `wrap` = `contain`, `overlap` = `overlap`. */
  selectOn: SelectOn
  /** `activeTool.locked` — NOT a plain key: a live update has to merge with the CURRENT tool. */
  toolLock: boolean
  zenModeEnabled: boolean
  writingMode: boolean
  /** The engine's `currentItemWritingStrokeWidth` (`WRITING_STROKE_WIDTH.default`). */
  writingStrokeWidth: number
  /** The engine's `currentItemVectorStrokeWidth` (`STROKE_WIDTH.medium`). */
  vectorStrokeWidth: number
  /**
   * `frameRendering.outline` + `.name` together — the grey box and its label. NEVER `clip` or
   * `enabled`: turning `enabled` off would also stop frames clipping their children. Applied
   * through the engine's `updateFrameRendering`, never through appState.
   */
  framesVisible: boolean
  /** New text's font (`currentItemFontFamily`, a `FONT_FAMILY_OPTIONS` id): Assistant (10). */
  defaultFontFamily: number
  /**
   * New text's size on screen, in px (YAZ-4247): a new text's font size is this over the zoom when it is made, so it
   * shows at this size at every zoom. `NEW_TEXT_SCREEN_SIZE_MIN`–`MAX`. Never appState: the engine's
   * `setNewTextScreenSize`.
   */
  newTextScreenSize: number
  /**
   * Wrap new text before the edge, in screen px (YAZ-4247): a click-started text starts to wrap this far before the
   * right edge of the visible canvas; 0 = at the edge. `NEW_TEXT_WRAP_MARGIN_MAX` at most. The engine's
   * `setNewTextWrapMargin`, never appState.
   */
  newTextWrapMargin: number
  /** New shapes' sloppiness (`currentItemRoughness`): architect (0). */
  defaultRoughness: Roughness
  /** New text's alignment (`currentItemTextAlign`): the engine's `DEFAULT_NEW_TEXT_ALIGN`. */
  defaultTextAlign: TextAlign
  /** The laser's trail (`laserTrailMode`): `fade` (🔒 YAZ-1989 D1). */
  laserTrailMode: LaserTrailMode
  /** The laser's colour (`laserColor`, a `LASER_COLORS` swatch): red (🔒 YAZ-1989 D1). */
  laserColor: LaserColor
  /** The laser's size (`laserSize`): `S` (🔒 YAZ-1989 D1). */
  laserSize: LaserSize
  /**
   * YAZ-4277 D5: when an open bullet in a text box shows its fold arrow ▾: on hover over its line, or always. A folded
   * bullet always shows ▸. A board's cog can override it (`"foldArrows"` in its `yaseendraw` block). Never appState:
   * the engine's `foldArrows` prop.
   */
  foldArrowsOpen: FoldArrowMode
  /** YAZ-4277 D7: the fold arrow's size, in % of its text size. `FOLD_ARROW_SIZE_MIN`–`MAX`. */
  foldArrowSize: number
  /** YAZ-4277 D7: the fold arrow's line. */
  foldArrowThickness: FoldArrowThickness
  /**
   * YAZ-4277 D7: the smallest fold arrow on screen, px: zoomed out, an arrow stops shrinking here, so a folded bullet
   * shows from afar. Screen only: exports use the size alone. `FOLD_ARROW_MIN_SIZE_MIN`–`MAX`.
   */
  foldArrowMinSize: number
  /**
   * YAZ-4277 D14: "New shapes and text". `default`: a style changed on a selection stays on it, a style picked for a
   * tool lasts until the selection tool, and the defaults above change only here. `keep`: the last style carries to the
   * next shape, and a pick writes the font, sloppiness, align and line widths back here (the behaviour before D14).
   * Never appState: the engine's `newElementStyle` prop.
   */
  newElementStyle: NewElementStyleMode
  /**
   * YAZ-4277 demo: "Text color follows the fill". A dark fill on dark text turns the text white; a light fill (or
   * none) on white text turns it black; any other text color stays. Never appState: the engine's `fillSetsTextColor`.
   */
  fillSetsTextColor: boolean
  /**
   * YAZ-4277 demo: "New shapes match the zoom". A new shape's line width, corner radius, wobble and arrowheads keep
   * their screen size at the zoom it is made at, and the width and corner pickers speak screen px. Never appState: the
   * engine's `newShapesMatchZoom` prop.
   */
  newShapesMatchZoom: boolean
  /**
   * YAZ-4469 demo: "Hover outline". While the selection tool hovers, a faint outline shows what a click will pick. A
   * board's cog can override it (`"hoverOutline"` in its `yaseendraw` block). Never appState: the engine's
   * `hoverOutline` prop.
   */
  hoverOutline: boolean
  /**
   * YAZ-5771: "Double-click a text box edge". A double click on the left or right edge of a selected free text snaps
   * its width. `shrink`: the box keeps its line breaks and becomes as wide as its widest line, never wider. `fit`: each
   * paragraph on one line, the box grows with the text (the right-click menu's "Enable text auto-resizing"). Drawings
   * only. Never appState: the engine's `textEdgeDoubleClick` prop.
   */
  textEdgeDoubleClick: TextEdgeDoubleClickMode
}

/** YAZ-5771: "Only shrink" or "Fit the text". */
export const TEXT_EDGE_DOUBLE_CLICK_MODES = ['shrink', 'fit'] as const
export type TextEdgeDoubleClickMode = (typeof TEXT_EDGE_DOUBLE_CLICK_MODES)[number]

/** YAZ-4277 D14: "Start with the default style" or "Keep the last style". */
export const NEW_ELEMENT_STYLE_MODES = ['default', 'keep'] as const
export type NewElementStyleMode = (typeof NEW_ELEMENT_STYLE_MODES)[number]

/**
 * YAZ-4277 D5: when an open bullet shows its fold arrow. `'off'` (demo round 1): no folding at all; the saved folds
 * stay in the file, unshown, and come back when folding is on again (`ExcalidrawSurface.tsx`).
 */
export const FOLD_ARROW_MODES = ['hover', 'always', 'off'] as const
export type FoldArrowMode = (typeof FOLD_ARROW_MODES)[number]
/** YAZ-4277 D7: the fold arrow's line, thin to thick. */
export const FOLD_ARROW_THICKNESSES = ['thin', 'normal', 'thick'] as const
export type FoldArrowThickness = (typeof FOLD_ARROW_THICKNESSES)[number]
/**
 * YAZ-4277 D5, D7: what the engine's `foldArrows` prop gets (`foldArrowsOf`). The engine has its own copy of these
 * three types (`FoldArrowPrefs` in `engine/packages/element/src/textFoldArrows.ts`), because `shared/` never imports
 * the engine and the engine never imports `shared/`. `client/src/drawings/foldArrowTypes.test.ts` keeps them equal.
 */
export type FoldArrowPrefs = Readonly<{ openArrows: FoldArrowMode; size: number; thickness: FoldArrowThickness; minScreenSize: number }>
/** YAZ-4277 D7: the fold arrow's size, % of the text size. */
export const FOLD_ARROW_SIZE_MIN = 50
export const FOLD_ARROW_SIZE_MAX = 300
/** YAZ-4277 D7: the smallest fold arrow on screen, px. */
export const FOLD_ARROW_MIN_SIZE_MIN = 6
export const FOLD_ARROW_MIN_SIZE_MAX = 48

/** New text's size on screen (YAZ-4247), px. */
export const NEW_TEXT_SCREEN_SIZE_MIN = 8
export const NEW_TEXT_SCREEN_SIZE_MAX = 48
/** Wrap new text before the edge (YAZ-4247), px on screen. */
export const NEW_TEXT_WRAP_MARGIN_MAX = 600

/** The engine's own defaults (`appState.ts` `getDefaultAppState()` + `constants.ts`). */
export const DEFAULT_CANVAS_PREFS: CanvasPrefs = {
  gridModeEnabled: false,
  objectsSnapModeEnabled: true,
  snapGapStyle: 'pill',
  snapColor: '#e024a7',
  showResizeSizeBadge: false,
  snapToMidpoints: true,
  arrowBinding: true,
  selectOn: 'wrap',
  toolLock: false,
  zenModeEnabled: false,
  writingMode: false,
  writingStrokeWidth: 0.5,
  vectorStrokeWidth: 2,
  framesVisible: true,
  defaultFontFamily: 10,
  newTextScreenSize: 14,
  newTextWrapMargin: 120,
  defaultRoughness: 0,
  defaultTextAlign: 'center',
  laserTrailMode: 'fade',
  laserColor: '#ff0000',
  laserSize: 'S',
  foldArrowsOpen: 'hover',
  foldArrowSize: 100,
  foldArrowThickness: 'thick',
  foldArrowMinSize: 14,
  newElementStyle: 'default',
  fillSetsTextColor: true,
  newShapesMatchZoom: true,
  hoverOutline: true,
  textEdgeDoubleClick: 'shrink',
}

/**
 * The in-canvas docked panel's tabs (YAZ-3038; Draw's ⚡ YAZ-1775 D8 amended), in the order its strip shows
 * them. The tab NAMES are the engine's sidebar tab names, kept as the web app spelled them so the
 * engine's own sidebar state reads the same on both sides. `image-studio` is the Add tab: images, shapes and
 * components in one search (YAZ-4157 D6). A stored `components` tab, from before, reads as it.
 */
export const CANVAS_PANEL_TABS = ['image-studio', 'presentation'] as const
export type CanvasPanelTab = (typeof CANVAS_PANEL_TABS)[number]
export const isCanvasPanelTab = (v: unknown): v is CanvasPanelTab => (CANVAS_PANEL_TABS as readonly string[]).includes(v as string)

/**
 * What the canvas panel remembers between mounts (YAZ-3038; Draw's 🔒 YAZ-1775 D10): the tab the hamburger
 * opens on, and whether the panel is docked. App-global in `SettingsState`, and every window follows a
 * change live. Whether the panel is OPEN is not remembered: it starts closed on every mount.
 */
export interface CanvasPanelState {
  tab: CanvasPanelTab
  docked: boolean
  /** The width the user dragged the panel to (YAZ-4157 demo 6C); absent is the engine's own 302 px. */
  width?: number
}

/** The canvas panel's drag range (YAZ-4157 demo 6C). The default is the engine's `RIGHT_SIDEBAR_WIDTH`. */
export const CANVAS_PANEL_DEFAULT_W = 302
export const CANVAS_PANEL_MIN_W = 260
export const CANVAS_PANEL_MAX_W = 720
export const isCanvasPanelWidth = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= CANVAS_PANEL_MIN_W && v <= CANVAS_PANEL_MAX_W

export const DEFAULT_CANVAS_PANEL: CanvasPanelState = { tab: 'image-studio', docked: false }

// ---------- The canvas panel's library (YAZ-3038; Draw's 🔒 YAZ-1775 D4 / D5), and the providers and secrets behind it ----------

/**
 * Where the media a board can reach comes from (the web app's `ImageStudioProvider`, ported
 * verbatim): Pixabay photos and illustrations, Iconify icons and logos, and the app's own shapes.
 * `shape` needs no network and no key at all. `component` is a saved component of the library, its
 * `providerId` the slug (YAZ-4157 D2): so it can be a favorite, a recent and a counted use like any item.
 * `excalidraw` is one item of Excalidraw's public libraries (YAZ-4157 demo 6K), its `providerId` `<source>#<index>`.
 */
type MediaProvider = 'pixabay' | 'iconify' | 'shape' | 'component' | 'excalidraw'
const MEDIA_PROVIDERS: readonly MediaProvider[] = ['pixabay', 'iconify', 'shape', 'component', 'excalidraw']
export const isMediaProvider = (v: unknown): v is MediaProvider => MEDIA_PROVIDERS.includes(v as MediaProvider)

/** What the item IS, independent of who served it (the web app's `ImageStudioItemKind`). */
export type MediaItemKind = 'photo' | 'illustration' | 'icon' | 'logo' | 'shape' | 'component' | 'drawing'
const MEDIA_ITEM_KINDS: readonly MediaItemKind[] = ['photo', 'illustration', 'icon', 'logo', 'shape', 'component', 'drawing']
export const isMediaItemKind = (v: unknown): v is MediaItemKind => MEDIA_ITEM_KINDS.includes(v as MediaItemKind)

/**
 * A POINTER to something a provider can serve — never the bytes. Field for field the web app's
 * `mediaItemValidator` (`convex/mediaTypes.ts`) so a library written by either app reads in the
 * other: `itemKey` is the identity (de-dupe and removal both key on it), the rest is attribution
 * and layout metadata the studio shows.
 *
 * `previewUrl` is stored but NEVER TRUSTED: a provider's CDN URL expires, and a stale one in a
 * file that syncs between machines would render a broken tile. YAZ-1818 re-derives every preview it
 * shows from `provider` + `providerId` and treats this field as a hint at best.
 */
export interface MediaItem {
  itemKey: string
  provider: MediaProvider
  providerId: string
  kind: MediaItemKind
  title: string
  previewUrl?: string
  creator?: string
  creatorUrl?: string
  collectionName?: string
  sourceUrl?: string
  licenseName?: string
  licenseUrl?: string
  attribution?: string
  width?: number
  height?: number
  trademarkNotice?: boolean
}

/**
 * A `MediaItem` as the library FILE holds it — the web app's `storedItemValidator`: the pointer
 * plus the moment it was last favorited or used. `updatedAt` is stamped by the main process on
 * every write and is what both lists are ordered by (newest first); a renderer never supplies it.
 */
export type StoredMediaItem = MediaItem & { updatedAt: number }

/**
 * One row of `used` (YAZ-4157 D1): an item the user added to a board, how many times, and the words that found it
 * (newest first; a search they added it from, or one they typed in "Add a word…"). Taking it out of the favorites
 * starts its count again (demo 6A).
 */
export type UsedMediaItem = StoredMediaItem & { count: number; words: string[] }

/**
 * The cross-vault media library (🔒 YAZ-1775 D5): ONE library for the whole account.
 * The lists are newest-first and de-duplicated by `itemKey`; `favorites` is the user's pinned
 * set, `recent` is an MRU of what they actually placed on a board, `used` is what the Add tab learned from
 * those adds (YAZ-4157 D1). Still version 1: a build from before drops `used` and `removed` and reads the rest.
 *
 * Two Macs (YAZ-4364, round 3 decision 2): each Mac writes only `<library>/media-<macId>.json`, and a read merges
 * every Mac's file and an old `media.json` (`mergeMediaLibraries`). `removed` is each favorite taken out (itemKey →
 * when), so a merge does not bring it back.
 */
export interface MediaLibraryFile {
  version: 1
  favorites: StoredMediaItem[]
  recent: StoredMediaItem[]
  used: UsedMediaItem[]
  removed: Record<string, number>
}

/** The library file of a build from before YAZ-4364, inside the library folder: still read, never written. */
export const MEDIA_LIBRARY_FILE = 'media.json'
/**
 * The removals a library keeps, the newest first (YAZ-4364): older ones drop, but never one that still holds back a
 * favorite in another library file (YAZ-4366, `mergeMediaLibraries`).
 */
export const MAX_MEDIA_REMOVED = 2000
/**
 * `<library>/components/` (🔒 YAZ-1775 D5): where YAZ-1819 writes a saved component's `.excalidraw` + `.png`.
 * Named here so nothing else claims it; YAZ-1817 creates NOTHING — the folder appears on YAZ-1819's first write.
 */
export const LIBRARY_COMPONENTS_DIR = 'components'
/** The components index beside that folder: `<library>/components.json` (🔒 YAZ-1775 D5, YAZ-1819). */
export const COMPONENTS_INDEX_FILE = 'components.json'
/**
 * `<library>/favorites/` (YAZ-4363): one full-quality copy of each favorite, of every kind (YAZ-4370), named
 * `<sha1(itemKey)>.<ext>` — the name comes from the id, so no field in `media.json` can lose it.
 * Favorites have NO cap (YAZ-4363, round 2 decision 7): a list the user builds by hand never deletes itself.
 */
export const LIBRARY_FAVORITES_DIR = 'favorites'
/** The MRU's length, the web app's `RECENT_LIMIT` exactly. */
export const RECENT_LIMIT = 60
/** The `used` rows kept; the one used longest ago falls off (YAZ-4157 D1). */
export const MAX_MEDIA_USED = 500
/** The words one item keeps, newest first. */
export const MAX_ITEM_WORDS = 20
/** A word's longest length; a longer search is not a word worth keeping. */
export const MAX_ITEM_WORD_LENGTH = 60
/** The add that makes an item a favorite on its own (YAZ-4157 D9). */
export const AUTO_FAVORITE_USES = 3

/** `media:favorites` — one channel, three verbs; every verb answers the resulting list. */
export type MediaFavoritesRequest = { op: 'list' } | { op: 'add'; item: MediaItem } | { op: 'remove'; itemKey: string }
/**
 * `media:used` (YAZ-4157 D1) — every verb answers the whole library: `record` is one add (the MRU, the count, the
 * word `query`, and the favorite at the third), `add-word` is "Add a word…" (the item, so a row can start at 0).
 */
export type MediaUsedRequest =
  | { op: 'list' }
  | { op: 'record'; item: MediaItem; query: string }
  | { op: 'add-word'; item: MediaItem; word: string }
  // YAZ-4348 demo round 2: the × on a word chip in Search words…
  | { op: 'remove-word'; itemKey: string; word: string }

/**
 * `media:favorite-copies` (YAZ-4363, YAZ-4370): Settings › Images' line about the favorites' own copies. Every favorite
 * needs one, whatever its kind. Each is `saved`, `saving` (the backfill has it still to do), `waitingForKey` (Pixabay,
 * with no key on this Mac), `waitingForPanel` (a shape: the Add panel makes its copy when it opens) or `failed` (the
 * last try could not get it). `bytes` is the size of every copy in the folder.
 */
export interface FavoriteCopiesStatus {
  favorites: number
  saved: number
  saving: number
  waitingForKey: number
  waitingForPanel: number
  failed: number
  bytes: number
}

/**
 * `media:save-favorite-elements` (YAZ-4370): the Add panel's copy of a shape favorite, a component fragment's text.
 * Main keeps it only for a favorite with no copy yet.
 */
export interface FavoriteElementsSaveRequest {
  itemKey: string
  fragmentJson: string
}

// ---------- Image Studio: the provider doors (🔒 YAZ-1775 D4, YAZ-1818) ----------

/**
 * Which providers a search asks. The web app's `ImageStudioSearchSource` exactly: `all` is the
 * federated mix (Iconify 14 + Pixabay 4 of `SEARCH_LIMIT` 18), the other two are one provider each.
 */
export type MediaSearchSource = 'all' | 'iconify' | 'pixabay'
const MEDIA_SEARCH_SOURCES: readonly MediaSearchSource[] = ['all', 'iconify', 'pixabay']
export const isMediaSearchSource = (v: unknown): v is MediaSearchSource => MEDIA_SEARCH_SOURCES.includes(v as MediaSearchSource)

/**
 * A search RESULT — the same pointer `media.json` stores, so favoriting one is a copy rather than
 * a conversion. It carries NO `previewUrl`: in the web app that field held the Worker route that
 * would serve the picture, and this app has no routes — a preview is asked for by `provider` +
 * `providerId` over `media:preview`, which is also why a stored `previewUrl` is never trusted.
 */
export type StudioItem = MediaItem

/** The two providers that serve BYTES; `shape` is drawn by the renderer and never fetched. */
export type MediaBytesProvider = 'pixabay' | 'iconify'
const MEDIA_BYTES_PROVIDERS: readonly MediaBytesProvider[] = ['pixabay', 'iconify']
export const isMediaBytesProvider = (v: unknown): v is MediaBytesProvider => MEDIA_BYTES_PROVIDERS.includes(v as MediaBytesProvider)

/** `media:search` — the query, the providers, and the opaque cursor of the page before this one. */
export interface MediaSearchRequest {
  q: string
  source: MediaSearchSource
  /** The `nextCursor` of the previous page; absent or null starts over. Opaque: main minted it, main reads it. */
  cursor?: string | null
  /**
   * The Filter menu's choices (YAZ-4360, `shared/iconPacks.ts`); main applies them to the icons. Absent = no filter.
   * With exactly one pack in `packs`, `q` may be empty: that is the pack page's every icon (YAZ-4361).
   */
  filters?: MediaFilters
}

/**
 * `media:search`'s answer. `nextCursor` is null when the providers are exhausted — that is what
 * stops the infinite scroll. `pixabayAvailable` is the ONE thing the renderer learns about the
 * key (🔒 YAZ-1775 D4: never the value): false hides the Pixabay section instead of showing an error.
 */
export interface MediaSearchResponse {
  items: StudioItem[]
  nextCursor: string | null
  pixabayAvailable: boolean
  /** A provider that was reached and failed while ANOTHER answered — the web app's warning banner. */
  warnings: string[]
}

/** `media:preview` / `media:import` — a provider and its own id for the item. */
export interface MediaBytesRequest {
  provider: MediaBytesProvider
  id: string
  /**
   * `media:preview` only. The hover zoom's sharp picture (YAZ-4447 demo round 2): a Pixabay item's `webformatURL` at
   * this width, which fits the zoom box. Never cached by main (the panel keeps the last 40); an icon ignores it.
   */
  zoomWidth?: MediaZoomWidth
}
/** The sizes Pixabay serves a `webformatURL` at (its `_640` swapped): the hover zoom asks the one that fits its box. */
export const MEDIA_ZOOM_WIDTHS = [340, 640, 960] as const
export type MediaZoomWidth = (typeof MEDIA_ZOOM_WIDTHS)[number]
export const isMediaZoomWidth = (v: unknown): v is MediaZoomWidth => (MEDIA_ZOOM_WIDTHS as readonly unknown[]).includes(v)
/** The hover zoom's sizes (YAZ-4447 demo round 2), `SettingsState.mediaHoverZoomSize`. */
export const MEDIA_HOVER_ZOOM_SIZES = ['small', 'medium', 'large'] as const
export type MediaHoverZoomSize = (typeof MEDIA_HOVER_ZOOM_SIZES)[number]
export type MediaPreviewRequest = MediaBytesRequest
export type MediaImportRequest = MediaBytesRequest

/** The tile picture. A dataURL because the renderer is sandboxed and there is no custom protocol. */
export interface MediaPreviewResponse {
  mimeType: string
  dataURL: string
}

/**
 * The full-size bytes, plus the item as the PROVIDER describes it now — which is how a Recent row
 * gets a fresh size and attribution even when the caller's copy came out of an old `media.json`.
 * Only the fields main can actually know are set; the caller's own item supplies the rest.
 */
export interface MediaImportResponse extends MediaPreviewResponse {
  item: StudioItem
}

/**
 * Excalidraw's public libraries (YAZ-4157 demo 6K): hand-drawn items that go on the board as editable elements.
 * `media.drawingIndex` answers every named item of every library (about 3,000), which the Add tab ranks itself as
 * you type; `media.drawing` answers one item's elements. Main fetches and caches both for 24 h.
 */
export interface MediaDrawingIndexResponse {
  items: StudioItem[]
}
/** `id` is the item's `providerId`, `<source>#<index>`. */
export interface MediaDrawingRequest {
  id: string
}
export interface MediaDrawingResponse {
  elements: unknown[]
}

// ---------- Saved components (`<library>/components/` — 🔒 YAZ-1775 D5, YAZ-1819) ----------

/**
 * ONE saved component as the index names it (🔒 YAZ-1775 D5). The SLUG is the identity: it is the file's
 * own basename (`<library>/components/<slug>.excalidraw` + `<slug>.png`), so the folder can be
 * read back into an index with nothing else on hand. The NAME is only the label, which is why a
 * rename never moves a file — a component inserted into a board is not addressed by either.
 */
export interface ComponentItem {
  slug: string
  name: string
  elementCount: number
  createdAt: number
  updatedAt: number
}

/** `<library>/components.json`: the index, rebuilt from the folder whenever it is missing or unreadable. */
export interface ComponentsIndexFile {
  version: 1
  items: ComponentItem[]
}

/**
 * `components:save` — the fragment and its picture, both already made by the renderer (only it has
 * an engine). `fragmentJson` is a whole `.excalidraw` document with the component's image bytes
 * EMBEDDED (🔒 YAZ-1775 D5: a component is small and self-contained, so it inserts into any vault);
 * `previewPng` is a `data:image/png;base64,…` dataURL, which is the only way bytes cross the bridge.
 */
export interface ComponentSaveRequest {
  name: string
  fragmentJson: string
  previewPng: string
}

/** `components:read` / `components:delete` / `components:preview` — a component by its slug. */
export interface ComponentSlugRequest {
  slug: string
}

/** `components:rename` — the label only; the slug, and therefore both files, stay put. */
export interface ComponentRenameRequest {
  slug: string
  name: string
}

/** `components:read`'s answer: the fragment's bytes, exactly as they are on disk. */
export interface ComponentReadResponse {
  fragmentJson: string
}

/** The longest name a component may carry — the web app's `MAX_SAVED_COMPONENT_NAME_LENGTH`. */
export const MAX_COMPONENT_NAME_LENGTH = 120

/**
 * The biggest picture a paste or a drop saves (YAZ-4157 polish, audit 11): the 20 MB a web import may bring. A component
 * file holds its picture as text, about a third more, so `components:save` takes a document of 32 MB at most.
 */
export const MAX_PASTED_PICTURE_BYTES = 20 * 1024 * 1024
export const MAX_COMPONENT_FRAGMENT_BYTES = 32 * 1024 * 1024

// ---------- Secrets (`userData/secrets.json` — 🔒 YAZ-1775 D4) ----------

/** `secrets:set` — a value to store, or null to clear the name entirely. */
export interface SecretSetRequest {
  name: string
  value: string | null
}

/** `secrets:has` — the ONLY question a renderer may ask about a secret. */
export interface SecretHasRequest {
  name: string
}

/** The name the Pixabay API key is stored under (🔒 YAZ-1775 D4); YAZ-1818 reads it in main, never here. */
export const PIXABAY_SECRET = 'pixabayApiKey'

/**
 * The name the GitHub token is stored under (YAZ-5098; Settings › Cards › "Friends").
 * The friends sender (4E5, YAZ-5086) reads it in main with
 * `secrets.read(GITHUB_TOKEN_SECRET)`. A fine-grained token: Contents (read and write) and Gists (decisions 13, 17).
 * A renderer may write it (`secrets:set`, checked with `cleanToken`) and ask `secrets:has`; it never reads it back.
 */
export const GITHUB_TOKEN_SECRET = 'githubToken'

/**
 * The Mac's send of the numbers to friends (YAZ-5086, 4E5; decision 16), as Settings › Cards › "Friends" shows
 * it. Numbers and words only: no token, no gist ID, no repo name.
 * - `no-token`: no GitHub token saved. `no-friends`: no friend and no group (decision 22). `no-list`: no friends list
 *   on the token's account (`login`): a person with no friends yet, or a token of another account (YAZ-5254).
 * - `missing-vaults`: this Mac cannot count every vault that counts (`missing` of them): not on this Mac, older than
 *   GitHub's copy (`behind`), or not readable (`unreadable`). YAZ-5252: "holds" means "on this Mac".
 * - `phone-first`: the friends list waits for a change that the phone makes (a remove, a numbers gist to make again, two
 *   lists to join). The Mac only sends, so it waits.
 * - `waiting`: the 5-minute rule; `slowed`: near GitHub's limit or a rate limit; both say `retryAt`.
 * - `no-gists`, `sign-in-again`, `offline`, `needs-repair`, `needs-newer-app`, `failed`: quiet failures, in plain words.
 */
export type FriendsSendStatus =
  | 'idle'
  | 'no-token'
  | 'no-friends'
  | 'no-list'
  | 'missing-vaults'
  | 'phone-first'
  | 'waiting'
  | 'slowed'
  | 'sent'
  | 'unchanged'
  | 'no-gists'
  | 'sign-in-again'
  | 'offline'
  | 'needs-repair'
  | 'needs-newer-app'
  /** YAZ-5083: the friends list is in a vault (`home`) that is not open on this Mac. */
  | 'list-elsewhere'
  /** YAZ-5083: the token cannot read the vault that holds the friends list. */
  | 'no-list-access'
  | 'failed'

export interface FriendsSendView {
  status: FriendsSendStatus
  /** The last update of the numbers gist from THIS Mac (ms), or null. */
  lastSentAt: number | null
  retryAt: number | null
  /** Friends and groups in the friends list, as last read. */
  friends: number
  groups: number
  /** For `missing-vaults`: how many vaults that count this Mac cannot count now (all three kinds below together). */
  missing: number
  /**
   * YAZ-5391: of `missing`, the closed vaults whose copy on this Mac is older than the newest the Mac knows (its HEAD is
   * behind its remote-tracking branch, from the last fetch).
   */
  behind?: number
  /** YAZ-5388, YAZ-5395, YAZ-5396: of `missing`, the closed vaults the count could not read (a link inside, a read error). */
  unreadable?: number
  /** For `no-list`: the GitHub login of the Mac's token, or null when GitHub did not say. */
  login?: string | null
  /** For `list-elsewhere` (YAZ-5083): the vault (`owner/name`) that holds the friends list. */
  home?: string | null
  /** Known vaults on this Mac with per-vault Friends include/exclude state (YAZ-6275). */
  knownVaults?: { path: string; name: string; included: boolean }[]
}

/** The choices of each Settings › Folder pages row that is not a switch (YAZ-4585). The first is the default. */
export const FOLDER_PAGE_CHOICES = {
  weekStartsOn: ['sunday', 'monday'],
  rowHeight: ['short', 'medium', 'tall'],
  textInCells: ['kind', 'wrap', 'clip'],
  groupIndent: ['medium', 'small', 'large'],
  subfolders: ['pages', 'rows', 'both', 'hide'],
  // YAZ-5588: Rolling, one scrolling column of week rows with no month breaks.
  calendarScale: ['month', 'week', 'rolling'],
  cardTitles: ['clip', 'wrap'],
  // YAZ-6331: Calendar default card (pill) style: Soft Accent, Soft Slate, White + Bar, White.
  calendarCardStyle: ['accent', 'slate', 'bar', 'plain'],
  columnMarks: ['icon', 'name', 'off'],
  // YAZ-4798: a grouped table's group lines, the three choices of Settings › Sidebar › Level lines (`TocLines`), and their look (`SidebarLineStyle`).
  groupLines: ['hover', 'always', 'off'],
  groupLineStyle: ['plain', 'thread'],
  // YAZ-5582: what a plain click on a Calendar or Board card opens. A background tab first: a Calendar's click before the setting.
  cardClickOpens: ['background', 'window'],
} as const

/**
 * Settings › Folder pages (YAZ-4585, D34 of YAZ-4501). Every default is the look before the page existed.
 * YAZ-5489 REPLACES D34's "global side": the view and page defaults (27 parts, `FOLDER_PAGES_VAULT_PARTS`) are the
 * vault's, in `.yaseendocs/folder-pages.json` (`shared/folderPages.ts`); these app values are the fallback for a vault
 * with no file. The personal parts stay here.
 * - Personal, in Settings only: `weekStartsOn`, `rowBand`, `keepWindowPinned` (and "Preview rows on hover" and "Preview
 *   links on hover", which stay `hoverPreviewIn.folderViews` and `hoverPreviewIn.folderLinks`).
 * - View defaults: a view with no key of its own reads these (`views/viewDefaults.tsx`).
 * - Page default: `showFolderPageFiles`, the sidebar's folder page file rows (D37); a folder's `show_page_file` beats it.
 *   `showOtherFiles`, the Other files tray at the foot of a folder page (YAZ-4597, D43); a folder's `show_other_files` beats it.
 *   `inheritColumns`, a folder page shows its parent folders' columns too (YAZ-4713 C2, C12); a folder's `inherit_columns` beats it.
 */
export interface FolderPagesSettings {
  /** The calendar view's first day. */
  weekStartsOn: (typeof FOLDER_PAGE_CHOICES.weekStartsOn)[number]
  /** A folder table's row band on hover. null = as Settings › Editor › Tables › Row band: on unless that is Off. */
  rowBand: boolean | null
  /** The page window opens pinned. null = as Settings › Editor › Cell notes › Keep cell notes open. */
  keepWindowPinned: boolean | null
  rowHeight: (typeof FOLDER_PAGE_CHOICES.rowHeight)[number]
  rowNumbers: boolean
  /** "Column type icons" (YAZ-4779): a table header shows each column's type icon before its name. A view can say otherwise (`columnTypeIcons`). */
  columnTypeIcons: boolean
  /** "Folder icon" (YAZ-4848): a subfolder's row shows the folder icon before its title, in every view. A view can say otherwise (`folderIcons`). */
  folderIcons: boolean
  /** "Pages inside count" (YAZ-4848): a subfolder's row shows how many pages its page holds ("2 inside"). Off by default. A view can say otherwise (`folderCounts`). */
  folderCounts: boolean
  /** A table column with no Wrap or Clip of its own (D29): `kind` wraps the chip kinds and clips the rest. */
  textInCells: (typeof FOLDER_PAGE_CHOICES.textInCells)[number]
  groupIndent: (typeof FOLDER_PAGE_CHOICES.groupIndent)[number]
  /**
   * "Sticky group headers" (YAZ-4798): in a grouped table, the headers of the groups the top rows are in stay under the
   * column header while the rows scroll, one level under another, as the sidebar's sticky folders (YAZ-3440). A view
   * can say otherwise (`stickyGroups`).
   */
  stickyGroups: boolean
  /** "Group lines" (YAZ-4798): a thin line from each open group's header down to its last row — on hover (the pointer over the table), always, or never. A view can say otherwise (`groupLines`). */
  groupLines: (typeof FOLDER_PAGE_CHOICES.groupLines)[number]
  /** "Group line style" (YAZ-4798): `plain` grey lines, or `thread`: the lines and headers of the groups that hold the row under the pointer light up, as the sidebar's thread. A view can say otherwise (`groupLineStyle`). */
  groupLineStyle: (typeof FOLDER_PAGE_CHOICES.groupLineStyle)[number]
  /** A Table's "Show empty groups" (its `showEmptyColumns`). Separate from the Board's (YAZ-4608 C2). */
  showEmptyGroups: boolean
  /** A Board's "Show empty columns" (its `showEmptyColumns`, YAZ-4608 C2). A stored file without it starts from `showEmptyGroups`. */
  showEmptyColumns: boolean
  subfolders: (typeof FOLDER_PAGE_CHOICES.subfolders)[number]
  foldersFirst: boolean
  /** "Calendar opens in": Month or Week. */
  calendarScale: (typeof FOLDER_PAGE_CHOICES.calendarScale)[number]
  cardTitles: (typeof FOLDER_PAGE_CHOICES.cardTitles)[number]
  /** A calendar's default card (pill) style (YAZ-6331): Soft Accent, Soft Slate, White + Bar, or White. */
  calendarCardStyle: (typeof FOLDER_PAGE_CHOICES.calendarCardStyle)[number]
  /** A calendar's default card colour and strength (YAZ-6344): `readColorStrength`, or `''` for the app's `--accent` at Light. */
  calendarCardColor: string
  /** A calendar's "Hide weekends" (YAZ-4595 S33): Monday to Friday only. */
  hideWeekends: boolean
  /** A calendar's lines (YAZ-4878): the width between weeks and between days, whole px 1–`MAX_CAL_LINE`, and each line's colour and strength (`readColorStrength`: `gray`, `blue light`). */
  weekLine: number
  dayLine: number
  weekLineColor: string
  dayLineColor: string
  /** Rolling's "Shade every other month" (YAZ-5608, YAZ-6331): on/off and its colour + strength (`readColorStrength`, default `'gray light'`). */
  monthShade: boolean
  monthShadeColor: string
  /** A calendar's line "Between months" (YAZ-5608, YAZ-6331): 0 (Off) or 1–`MAX_CAL_LINE` px, and its colour + strength (default `'blue'`). */
  monthLine: number
  monthLineColor: string
  showFolderPageFiles: boolean
  /** A folder page's "Delete page…" asks first (YAZ-4592 S26). Its own switch: Files › Confirm before deleting does not touch it. */
  askBeforeDelete: boolean
  /** "Confirm changes" (YAZ-3746 13AN): a change to a page's values from a folder page asks first. A folder's cog can say otherwise (`confirm_changes`). */
  confirmChanges: boolean
  /** "Show New buttons" (YAZ-3746 13BL): the toolbar's + New, a table's + New rows, a board's + New card. A folder's `show_new_buttons` beats it. */
  showNewButtons: boolean
  showOtherFiles: boolean
  inheritColumns: boolean
  /**
   * "Show where columns come from" (YAZ-4713 C11): the column header's mark — `icon` (↳ from a parent folder, ↑ from a
   * subfolder, a lock for a separate value; the folder's name on hover), `name` (the icon and the folder's name in small
   * text), `off`. A folder's `column_marks` beats it.
   */
  columnMarks: (typeof FOLDER_PAGE_CHOICES.columnMarks)[number]
  /**
   * "Clicking a card opens" (YAZ-5582): a plain click on a Calendar or Board card opens its page in a `background` tab
   * or in the folder page's mini `window`. A view can say otherwise (`clickOpens`). ⌘, ⌥ and ⇧ keep their own meaning.
   */
  cardClickOpens: (typeof FOLDER_PAGE_CHOICES.cardClickOpens)[number]
}

// The Settings › Folder pages defaults live in their own module (YAZ-5460): the phone's folder page reads them from a
// lazy chunk, and a value here would sit in the phone's first load, where `types.ts` is.
export { DEFAULT_FOLDER_PAGES } from './folderPagesDefault'

export interface SettingsState {
  /** Line height within a block (Google-Docs-style presets). */
  lineSpacing: number
  /** Vertical padding above and below each block, px (spacing between blocks = 2×). */
  blockGap: number
  /** Settings › Editor › Bullet threading › "Bullet threading default" (GRO-2094, YAZ-4432): accent the root → caret bullet path on each page with no choice in its cog (`bullet-threading`) and in every editor with no cog. A page's choice wins. Off by default (D29); a saved value stays. */
  bulletThreading: boolean
  /** Thread line width in px: 1 | 2 | 3, like logseq-bullet-threading (GRO-2109). */
  threadWidth: number
  /** Custom thread colour as `#rrggbb`, or null = the app accent (GRO-2109). */
  threadColor: string | null
  /** Settings › Outline › "Guide lines default" (YAZ-4094 D2): the thin grey lines of nested bullets, on or off, for each page with no choice in its cog (`guide-lines`) and in every editor with no cog. A page's choice wins. */
  guideLinesOnByDefault: boolean
  /** Settings › Outline › "Guide lines show" (YAZ-4094 G2): always, or only while the mouse is over the page (Section indent's rule). */
  guideLinesShow: GuideLinesShow
  /** Settings › Outline › "Guide line darkness" (YAZ-4094 G3): a percent of the text colour, `GUIDE_LINE_DARKNESS_MIN`–`MAX` in steps of 5, the grid of Text formatting's line darkness (YAZ-3208). */
  guideLineDarkness: number
  /** Settings › Outline › "Folding default" (YAZ-4094 F1): bullets and headings fold, or not, on each page with no choice in its cog (`folding`) and in every editor with no cog. A page's choice wins. */
  foldingOnByDefault: boolean
  /** Appearance (Desktop K, GRO-2218): explicit values win; `system` tracks the OS live. */
  theme: Theme
  /** Global reading surface width (YAZ-1176): its text at most `CONTENT_TEXT_WIDTHS` (YAZ-5144: 640 px, 900 px, or the window), or Custom px (YAZ-5871). */
  contentWidth: ContentWidth
  /** Settings › Appearance › Page position (YAZ-5871 D2): the pages' column at Centre (the default) or at the Left. Off with Full. */
  contentPosition: ContentPosition
  /** Settings › Appearance › Tabs › Active tab width (YAZ-6464): Auto (200px, auto-widens for inline IDs), Compact (150px), Medium (200px), Wide (270px), or Custom px (80–400). */
  tabWidth: TabWidth
  /** Settings › Appearance › Tabs › Inactive tab width (YAZ-6485): Auto (shrink to fit), Compact (150px), Medium (200px), Wide (270px), or Custom px (80–400). */
  inactiveTabWidth: TabWidth
  /** Files & Links (Links C2-, GRO-2240): where a BARE unresolved `[[link]]` creates its page. */
  newPageLocation: NewPageLocation
  /** Root-relative folder for `newPageLocation: 'folder'` ('' = the vault root); ignored otherwise. Interpreted per-vault against each window's root. */
  newPageFolder: string
  /**
   * Show the confirm sheet before deleting (GRO-2272 — VS Code's `explorer.confirmDelete`).
   * Defaults TRUE and should stay that way: the sheet is the ONLY guard on delete, because
   * `shell.trashItem` has no programmatic undo, so there is no in-app restore to fall back
   * on. Cleared from the sheet's own "Don't ask me again" and re-enabled from the settings
   * cog — a one-way switch would leave hand-editing `yaseendocs.json` as the only way back.
   */
  confirmDelete: boolean
  /** Show the rename sheet, with its count of links to update, before a page or folder is renamed (YAZ-2420 3C1). Off renames at once; the links still follow. */
  confirmRename: boolean
  /** Files & Links (YAZ-3808 D2, D3): where a page opened in a new tab opens — next to the current tab, or at the end of the strip. ⌘T, the "+", Move to ▸ and Restore session always go to the end; a tab dropped on the strip goes where it is dropped. */
  newTabPlace: NewTabPlace
  /** Files & Links (YAZ-3943 demo 2): where a NEW board keeps its pictures. 'assets' writes `"pictures": "assets"` into the board the app makes; existing boards are not touched. */
  newBoardPictures: NewBoardPictures
  /**
   * Files & Links (YAZ-3943 demo round 3): with `newBoardPictures: 'folder'`, the folder a new board's pictures go to, relative to
   * the root of whatever vault the board is made in, or absolute for a folder outside the vault (`isValidPicturesFolder`), written
   * as `picturesFolder` beside `"pictures": "assets"`. `''` (not chosen yet) behaves as 'assets'.
   */
  newBoardPicturesFolder: string
  /** Rest the pointer on a page, drawing or diagram row to see it (Draw's YAZ-1800 D2; YAZ-3044 A20; pages since YAZ-3075 D5). Text, PDF and image rows never preview. */
  hoverPreview: boolean
  /** Each place's own say on the hover preview (YAZ-3403), under the `hoverPreview` master switch: a place shows it only while both are on (`hoverOn`). A place missing from a stored state reads on. */
  hoverPreviewIn: Record<HoverPlace, boolean>
  /** Comment stream order (YAZ-1515): how you READ, global, never part of a page. */
  commentsOrder: CommentsOrder
  /** YAZ-4615 D5: where resolved comments sit — a folded group at the bottom, or in their place by time. */
  commentsResolved: CommentsResolvedPlace
  /** YAZ-4615 D10: each new page the app creates carries `COMMENTS_HINT` at the top of its frontmatter. */
  commentsHint: boolean
  /**
   * Settings › Review › "Card skill in the sidebar" (YAZ-5059 decision 3, YAZ-5108): Show (true, the default) or Hide. On
   * Show, a window whose vault has reviews on shows the app's copy of the card skill as its own row at the bottom of the sidebar.
   */
  cardSkillInSidebar: boolean
  /** YAZ-4615 D1/D7: who you are on a comment; null until set. Travels with the settings folder. */
  profile: CommentProfile | null
  /** Each sidebar tab's sort (YAZ-3227 D1): how you READ, global to this Mac, never part of a vault. */
  sidebarSort: SidebarSort
  /** The Search tab's own sort (YAZ-3511 D1, D12): Files can stay by name while a search shows the best match first. */
  searchSort: TabSort
  /** Which tabs show each row's Last updated at the right end (YAZ-3511 D7, D10): one switch for each tab of the sort menu. */
  rowDates: RowDates
  /** Each tab's "Separate list for workspaces" (YAZ-4450 D4): a window with two or more vaults shows each vault's workspace list. Travels with the settings. */
  workspaceLists: WorkspaceLists
  /** Recents in a window with two or more vaults splits each day by vault (YAZ-4450 D7). Travels with the settings. */
  recentsByVault: boolean
  /** The tab row's order, its hidden tabs and its hidden buttons (YAZ-3273 D8): global to this Mac, never part of a vault. */
  sidebarTabs: SidebarTabsPrefs
  /** The selection toolbar's group order, button order and hidden buttons (YAZ-3806 T5). Travels with the settings. */
  selectionToolbar: ToolbarPrefs
  /**
   * The custom highlight colours picked in the page's highlight panel (YAZ-4348 demo round 2), most used first: its
   * "Most used custom colours" row shows the first `HIGHLIGHT_CUSTOM_COLORS_SHOWN`. Travels with the settings.
   */
  highlightCustomColors: HighlightCustomColor[]
  /** The 3 default quick highlight colours shown as buttons in the selection toolbar (YAZ-6729). Travels with settings. */
  quickHighlightColors: QuickHighlightColors
  /** Which windows come back when the app starts with nothing asked of it (YAZ-2589 D2). */
  startupWindows: StartupWindows
  /** Show a confirmation popup before Cmd+Q / Alfred Quit All closes a Vault App or Yaseen Docs (YAZ-6641). Default true. */
  confirmBeforeQuit: boolean
  /** Reveal all open (non-minimized) windows of a Vault App when activating it from Dock, Cmd+Tab, or Alfred (YAZ-6679). Default true. */
  vaultAppActivateAllWindows: boolean
  /** What a vault opens on (YAZ-3487 D15): every vault open reads it — main's new windows, `openRoot`, `bootTabs`, the empty-window door. */
  vaultOpensOn: VaultOpensOn
  /** Section indent (YAZ-2709): the width of one step in px, 24 | 30 | 36. On or off is per page (the page cog), never here. View-only. */
  sectionStep: number
  /** Section indent (YAZ-2709): the grey section lines show always, or only while the pointer is over the page. */
  sectionLines: SectionLines
  /**
   * A card's shown hidden word (YAZ-5005): highlighted (the default) or underlined, in the page, the Inbox and
   * the card window. YAZ-5484 replaces YAZ-5005's "for every vault": the VAULT's (`card-look.json`, `shared/cardLook.ts`);
   * this app value is the fallback for a vault with no file. `--shown-hidden-words`. The blanks do not change.
   */
  shownHiddenWords: ShownHiddenWords
  /**
   * Settings › Review › Mark the next hidden word (YAZ-5053 round 3, Yaseen: "can it have a color to it so we know that
   * that is where the eye should go?"): the one blank the next Space shows takes a colour, in the look of Shown hidden
   * words. `--mark-next-hidden` (the vault's since YAZ-5484, as all of Card look); the render marks the blank (`data-next`).
   */
  markNextHidden: boolean
  /** Its colour: `null` is the theme's calm default (`--next-hidden` in `app.css`, light and dark); else a hex colour for both. */
  nextHiddenColour: string | null
  /**
   * Settings › Review › Card tips (YAZ-5114, YAZ-5059 decision 8): the quiet format hint under a new, empty card in Edit
   * card names the formats of the card skill. On by default; Off hides it. For the whole app.
   */
  cardTips: boolean
  /**
   * Settings › Review › Card spacing (YAZ-5050): how a card reads in the Inbox, the card window and the page.
   * `pages` (the default) follows the pages' Line spacing, Space between blocks, Bullet indent and Bullet gap; `custom`
   * uses the four `card*` values below, on `.app` as `--card-line-height`, `--card-block-gap`, `--card-bullet-indent`
   * and `--card-bullet-gap`. Round 3: Custom starts at Mochi's clean values (`CARD_SPACING_CLEAN`). Round 4: `clean`
   * uses them, with Mochi's softer text, Inbox padding and line length (`--card-clean`, the vault's since YAZ-5484); Custom keeps that look.
   */
  cardSpacing: CardSpacing
  /**
   * Settings › Review › Card width (YAZ-5144, Yaseen: "a global setting for card pages to have a certain width ... same as
   * pages or select a different one"): how wide a card's text reads in the Inbox, the card window and a card file's
   * tab. `null`, Same as pages (the default), follows Content width; round 2: else Custom, whole px (`isCardWidth`).
   * `--card-text-width` on `.app`. Card spacing's Clean sets it to `CARD_WIDTH_CLEAN`, Mochi's line.
   */
  cardWidth: number | null
  /**
   * Settings › Cards › Card look › Card text size (YAZ-5387): `null`, Same as pages (the default), reads the page's text
   * size (a card in a page, its embed, a card file's tab) or the screen's own (the Inbox, Preview, Explore); else Custom,
   * whole px everywhere a card shows (`isCardTextSize`). `--card-text-size` on `.app`, Custom only.
   */
  cardTextSize: number | null
  /** Card look › Card title size (YAZ-5387): `null`, Default (the card's text × `CARD_TITLE_SCALE`); else Custom px (`isCardTitleSize`). */
  cardTitleSize: number | null
  /**
   * Settings › Review › Card look › Card tables (YAZ-5136 round 3, Yaseen: "it might be different for cards vs pages"):
   * where a table sits in a card, read anywhere and in Edit card. `pages` (the default) follows `tablePosition`.
   * `--card-table-inline` on `.app`, read by the one Table position rule (`table.css`).
   */
  cardTablePosition: CardTablePosition
  /**
   * Settings › Cards › Inbox: O opens the page at (YAZ-5307, Yaseen: "by default it open at top of page but if someone
   * wants to change it to go to the card on the page they can"): where the Inbox's O (and the links that open as O does)
   * opens a card that lives in a page. `top` (the default) is the page's top, as YAZ-5022; `card` lands on the card with
   * the one flash every way to a card in its page has (Explore's page layer `card`, `landOn`, YAZ-5164). A card file and E do not change.
   */
  inboxOpenAt: InboxOpenAt
  /**
   * Settings › Cards › Card look › Card sides in pages (YAZ-5904 D1): `true` folds Side 2 and after of a card in a page,
   * an embed, the hover preview and the phone's page (`--card-sides-fold-pages`). A page's `card-sides` key wins.
   * `false` (the default) shows all. Never the Inbox, Preview, Review or Edit card.
   */
  cardSidesFold: boolean
  /** Card look › Card sides on card pages (YAZ-5904 Q1): the same fold on a card page, a card file's tab (`--card-sides-fold-card-pages`). Its `card-sides` key wins. Default `false`, Show all. */
  cardSidesFoldCardPages: boolean
  /** Card look › Card sides in Explore (YAZ-5904 D3): the same fold in Explore's page and card layers (`--card-sides-fold-explore`). Default `false`, Show all. */
  cardSidesFoldExplore: boolean
  /** Card spacing, Custom (YAZ-5050): the card's line spacing, as `lineSpacing`. */
  cardLineSpacing: number
  /** Card spacing, Custom (YAZ-5050): the card's space between blocks, px per side, as `blockGap`. */
  cardBlockGap: number
  /** Card spacing, Custom (YAZ-5050): the card's bullet indent, px, as `pageBulletIndent`. */
  cardBulletIndent: number
  /** Card spacing, Custom (YAZ-5050): the card's bullet gap, px, as `pageBulletGap`. */
  cardBulletGap: number
  /** Card spacing, Custom (YAZ-5050 round 3): the space above and below each bullet, px per side; Same as pages uses the space between blocks. */
  cardBulletSpace: number
  /** The table of contents at a page's right edge (YAZ-2700): how you READ, global, never part of a page. Settings › "Pin default"; the card's "Pin" and "Unpin" write it too. */
  tableOfContents: TableOfContents
  /** Settings › "Table of contents default" (YAZ-3558 D2): on or off for each page that made no choice in its cog: a page's choice is its `toc` key (YAZ-4094 G4), a code file's is in `tocSwitches`. A page's choice wins. */
  tocOnByDefault: boolean
  /** The width of the table of contents' names column (YAZ-2752): whole px, `TOC_MIN_W` to `TOC_MAX_W`. The reader drags the column's edge; one width for every page and window. */
  tableOfContentsWidth: number
  /** The table of contents (YAZ-2762): its level lines — the grey ones and the path to the current row — show only while the mouse or the keyboard is in the list (`hover`; the path also while the reader moves the page with the wheel), always, or never. */
  tocLines: TocLines
  /** Settings › Editor › Find › Folded bullets (YAZ-4787): what ⌘F does with folded bullets and headings that hide a match. A page's `find-folds` key wins. */
  findFolds: FindFolds
  /** Settings › Editor › Outside changes (YAZ-3704 D5): how long the words that an AI or another app changed in an open page glow. `off`: no glow and no one-line note; the merge still runs. */
  outsideChangeGlow: OutsideChangeGlow
  /** Settings › Editor › Outside changes (YAZ-6398): thickness of outside-change outlines on boards. */
  outsideOutlineThickness: OutsideOutlineThickness
  /** Settings › Editor › Outside changes (YAZ-6398): hex colors for added, changed, and clashing shapes on boards. */
  outsideOutlineColors: OutsideOutlineColors
  /** Settings › Editor › Outside changes › Pin default (YAZ-3704 demo): the numbered list of the changes sits left of the page; off, it opens from the bar's count. The list's own Pin and Unpin write it. */
  outsideListPinned: boolean
  /**
   * Settings › Editor › Code blocks › Width (YAZ-4783 layer 3): every code block's width in px at 100% zoom
   * (`isBlockWidth`), or `null`, "Text column" (the look before). `--code-block-width` on `.app`. A page's `code-width`
   * key and a block's own width (`<!-- code: width … -->`) win over it.
   */
  codeBlockWidth: number | null
  /**
   * Settings › Editor › Code blocks › Inline code (YAZ-6452): how `` `inline code` `` looks in every page — one of
   * `INLINE_CODE_PRESETS`, or a custom `{ fg, bg }` (`fg`: `'text'` or `#rrggbb`; `bg`: `'auto'`, `'none'`, or `#rrggbb`).
   * Applied via `data-inline-code-style` and CSS vars on `.app` (no editor remount).
   */
  inlineCodeStyle: InlineCodeStyle
  /**
   * Settings › Links & IDs › Web links (YAZ-6580): how external hyperlinks render (underline, colour, box,
   * before/after SVG or custom mark, hover). Global default with sparse per-vault override in `settings.json`.
   */
  webLinks: WebLinksStyle
  /**
   * Settings › Tables › All tables › Width (YAZ-4783 layer 3): every page table's width in px at 100% zoom
   * (`isBlockWidth`), its columns shared evenly, or `null`, "Text column" (the look before). `--table-width` on `.app`.
   * A page's `table-width` key wins over it; a table whose every column has a width keeps its own.
   */
  tableWidth: number | null
  /** Settings › Editor › Tables › Row band (YAZ-4167, YAZ-4159 D16): a light accent band on the table row under the caret or the mouse, its first cell bold — in no table, in calendar tables, or in all tables. A look, never in the file: `data-table-row-band` on `.app`. */
  tableRowBand: TableRowBand
  /** Settings › Editor › Tables › Band colour (the YAZ-3818 demo): `accent`, a table colour (`red` … `brown`), or a `#rrggbb`. `--table-band-colour` on `.app`. */
  tableBandColour: string
  /** Settings › Editor › Tables › Band strength (the YAZ-3818 demo): how strong the band's colour is, a percent, `TABLE_BAND_STRENGTH_MIN`–`MAX` in steps of `TABLE_BAND_STRENGTH_STEP`. `--table-band-strength` on `.app`. */
  tableBandStrength: number
  /** Settings › Editor › Tables › Rows it marks (the YAZ-3818 demo): the caret's row and the mouse's, or one of them. `data-table-band-rows` on `.app`. */
  tableBandRows: TableBandRows
  /** Settings › Editor › Tables › Bold first cell (the YAZ-3818 demo): On shows the band's row's first cell in bold. Off (the default, YAZ-5668) keeps the band alone. `--table-band-bold` (`tableLookVars`). */
  tableBandBold: boolean
  /** Settings › Tables › All tables › Header row (YAZ-4774): every table's header row, a page table's and a folder table's. A table's comment or a view can say otherwise. `data-table-header-*` on `.app`. */
  tableHeaderRow: HeaderRow
  /** Settings › Tables › All tables › Subheader row (YAZ-4899): the look of every page table's subheader rows. A table's own `subheader` part can say otherwise. `data-table-subheader-*` on `.app`. */
  tableSubheaderRow: HeaderRow
  /** Settings › Tables › All tables › Sticky subheaders (YAZ-4899): a subheader row stays at the top of the page while its section scrolls by. On by default; a table's own `sticky` / `nosticky` wins. `data-table-sticky-subheaders` on `.app`. */
  tableStickySubheaders: boolean
  /** Settings › Tables › All tables › Sticky header row (YAZ-4899 round 2): the header row stays at the top of the page while the table scrolls by (frozen, as "Freeze up to this row"). On by default; a table's own `stickyheader` / `nostickyheader` wins, and its own freeze over that. */
  tableStickyHeader: boolean
  /** Settings › Tables › All tables › Text in cells (YAZ-4900): every page table's cells Wrap (default) or Clip (one line, cut with "…"). A table's own `wrap` / `nowrap` wins, and a column's own `text` over that. `data-table-text` on `.app`. */
  tableTextInCells: TableTextInCells
  /**
   * Settings › Tables › Table position (YAZ-5136 round 2): `center` centres every table, in pages (edited and read) and in
   * cards read anywhere: `data-table-position` on `.app`, one rule in `table.css`. The file never changes.
   */
  tablePosition: TablePosition
  /**
   * Settings › Drawings and diagrams › Embeds in pages › Drawing position (YAZ-6354): `left` (default) or `center`
   * for inline drawings, embedded drawings, and draw.io diagrams in pages.
   */
  drawingPosition: TablePosition
  /** Settings › Images › Pictures in pages › Picture position (YAZ-6420). */
  imagePosition: TablePosition
  /** Settings › Editor › Calendar tables › Mark the current time (YAZ-4162 D6): a calendar table's now row shows a red line, a red tint, or both. A look, never in the file: `data-table-now` on `.app`. */
  tableNowMark: TableNowMark
  /**
   * Settings › Editor › Calendar tables › Shade the next time slot (YAZ-5541): a calendar table's body row right after the
   * now row gets a light tint, at the now tint's strength, in `tableNextColour`. Off by default. The vault's
   * table-look.json (`look.nextShade`), as the now mark.
   */
  tableNextShade: boolean
  /** Its colour (YAZ-5541): the band colour's choices (`isBandColour`: the accent, a table colour, `#rrggbb`). A table colour is its TEXT colour, so `red`, the default, is the now mark's red. */
  tableNextColour: string
  /** Settings › Editor › Calendar tables › Now button (the YAZ-4163 demo): the "Now" chip under a calendar table whose now row is off the screen. A table's own `nonow` turns off its chip alone. `data-table-now-button` on `.app`. */
  tableNowButton: boolean
  /** Settings › Tables › Cell notes › Add button (YAZ-4790): the "+" on the corner of a table cell that adds a cell note. Off by default (YAZ-4790 demo). A table's own `notebutton` / `nonotebutton` turns its button on or off alone. `data-cell-note-button` on `.app`. */
  tableCellNoteButton: boolean
  /** Settings › Tables › All tables › New tables start as (YAZ-4869 item 22): the slash menu's "Table" makes a plain table (default) or a Super table. Read at the click. */
  tableNewStyle: TableNewStyle
  /** Settings › Editor › Calendar tables › Dim past rows (YAZ-4162 D14; the shade from the YAZ-4163 demo): a calendar table's rows before now show grey text, or grey text on a light grey shade. `data-table-dim-past` on `.app`. */
  tableDimPast: TableDimPast
  /** Settings › Editor › Calendar tables › Shade darkness (YAZ-4163 demo): the past rows' shade, a percent of the text colour, `TABLE_SHADE_MIN`–`MAX` in steps of `TABLE_SHADE_STEP`. `--table-past-shade` on the root. */
  tableShadeDarkness: number
  /** Settings › Editor › Calendar tables › Calendar day (YAZ-4163 demo): the first and the last time of a new calendar table, minutes from midnight on the half hour (`isCalendarDayTime`). A start not before the end is the default day. */
  tableDayStart: number
  tableDayEnd: number
  /** Settings › Editor › Tables › Bullet indent in cells (the YAZ-3818 demo): how far each child bullet steps in, in a table cell or a cell note card, px, `TABLE_CELL_BULLET_INDENT_MIN`–`MAX`; the dot's column is a fixed 16px. `--cell-bullet-indent` on `.app`. */
  tableCellBulletIndent: number
  /**
   * Settings › Editor › Outline › Bullet indent (the YAZ-3818 demo): how far each child bullet steps in, px,
   * `PAGE_BULLET_INDENT_MIN`–`MAX`. The default is the page's own 2.15em (34px at 16px): `--page-bullet-indent` on
   * `.app` only when it differs, so nothing moves until it is changed.
   */
  pageBulletIndent: number
  /** Settings › Editor › Outline › Bullet gap (the YAZ-3818 demo): the space between a bullet and its text, px, `PAGE_BULLET_GAP_MIN`–`MAX`. `--page-bullet-gap` on `.app` when it differs from 10. */
  pageBulletGap: number
  /** Settings › Editor › Tables › Bullet gap in cells (the YAZ-3818 demo): the gap between a cell bullet's marker and its text, px, `TABLE_CELL_BULLET_GAP_MIN`–`MAX`. `--cell-bullet-gap` on `.app`. */
  tableCellBulletGap: number
  /** Settings › Editor › Cell notes › New cell note starts with (round 3 of the YAZ-3818 demo): Markdown a new cell note starts with, lines and lists only; '' for one empty line. At most `CELL_NOTE_TEMPLATE_MAX` characters. */
  tableCellNoteTemplate: string
  /** Settings › Files & Links › New pages › New item name starts with (YAZ-4246, YAZ-4252): the name the New… box (⌘N) starts a page, drawing, diagram or folder with; `{YYYY}`, `{YY}`, `{MM}`, `{DD}`, `{HH}`, `{mm}` are the date and time (`renderTitleTemplate`). '' for a blank title. At most `NEW_PAGE_TITLE_MAX` characters. */
  newPageTitleTemplate: string
  /** Settings › Editor › Cell notes › Keep cell notes open (round 3 of the YAZ-3818 demo): a new tab's cell note card starts pinned (a click outside does not close it). Its pin button still toggles it for that tab. */
  tableCellNotePinned: boolean
  /** Settings › Tables › Cell notes › Hover preview lines (YAZ-5717): how many lines of a cell note its hover box shows, then "…". Whole lines, `CELL_NOTE_PREVIEW_LINES_MIN`–`MAX`. A setting of this Mac, not of `table-look.json`. */
  tableCellNotePreviewLines: number
  /** Settings › Editor › Cell notes › All notes opens at (YAZ-4276 A1): a calendar table's "All notes" opens at the time block of the cell you came from, or at now. */
  tableAllNotesOpensAt: AllNotesOpensAt
  /** Settings › Editor › Typing › Arrows (YAZ-4273 D8): `->`, `==>`, `<-`, `<->` and the rest become one arrow character as you type (`typingArrows.ts`). */
  typingArrows: boolean
  /** Settings › Editor › Typing › Enter keeps the text style, in pages (YAZ-3746 13AB): Enter at the end of a styled line, and the new line types in that style (`enterKeepsStyle.ts`). */
  enterKeepsStylePages: boolean
  /** Settings › Editor › Typing › Enter keeps the text style, in drawing text boxes (YAZ-3746 13AB). */
  enterKeepsStyleBoxes: boolean
  /** Settings › Editor › Calendar tables › Time format (YAZ-4163 D15): a style of `shared/timeFormat.ts`, like `h:mm a`, for new tables, new times in a table with none, and "Current time". */
  tableTimeFormat: string
  /** The sidebar tree (YAZ-3309 D3): its level lines, one below each open folder, show only while the mouse is over the list or a row has keyboard focus (`hover`), always, or never. It travels with the settings folder. */
  sidebarLines: TocLines
  /** The sidebar tree (YAZ-3309 D7, D8): how its level lines look — `plain` grey lines (the default), or `thread`: the bullet-threading path to the row under the mouse. It travels with the settings folder. */
  sidebarLineStyle: SidebarLineStyle
  /** The sidebar tree (YAZ-3309 D9): the colour of its thread, `#rrggbb`; null = the Bullet threading colour, else the app accent. It travels with the settings folder. */
  sidebarThreadColor: string | null
  /** The sidebar tree (YAZ-3440 D1, D2): how many levels of open folders stick at the top of the list while their rows scroll under them; 0 = off. Fewer stick while the stack would cover more than 40% of the list (`stickyFolders.ts`). It travels with the settings folder. */
  sidebarStickyLevels: SidebarStickyLevels
  /** The sidebar tree (YAZ-3440 D4): which icons its rows show — `material` (Material Icon Theme's, by file name, extension and folder name; the default) or `line` (the app's own line glyphs, one per kind). It travels with the settings folder. */
  sidebarIconSet: SidebarIconSet
  /** The sidebar tree (YAZ-3440 D4): its file icons — `quiet` (every page grey, the other kinds in colour; the default), `color` (pages in colour too), `grey` (every file icon grey) or `off` (no file icons). A row's own pick or a rule keeps its colours in `quiet`. Folder icons are `sidebarFolderIcons`. It travels with the settings folder. */
  sidebarFileIcons: SidebarFileIcons
  /** The sidebar tree (YAZ-3440 D5 amended, YAZ-3554): a folder icon before each folder's name — `plain` (with Material its default folder for every folder; the default), `named` (with Material its folder-name icon, else the default folder) or `off`. With Line it is a grey folder either way; a pick or a rule still wins; the open twin while it is open. A vault row never has one. A stored boolean (before YAZ-3554) is not read: it becomes the default (D2). Independent of `sidebarFileIcons`, which is the file rows' alone. It travels with the settings folder. */
  sidebarFolderIcons: SidebarFolderIcons
  /** The sidebar tree (YAZ-3440 D6): a folder's arrow turns at once (`instant`, the default) or over 0.12s (`smooth`, as before). Reduce motion always turns it at once. It travels with the settings folder. */
  sidebarArrowMotion: SidebarArrowMotion
  /** Settings › Appearance › Menus › Menu icons (YAZ-6567): `'on'` (approved defaults), `'off'` (hide all action icons), or per-action variant overrides. Global-only; travels with the settings folder. */
  menuIcons: MenuIconsSetting
  /**
   * The sidebar tree (YAZ-3440 D13): the Files tab follows the open tab, as VS Code's "Auto Reveal" does. When the
   * active tab changes to a file or a folder in a vault of the window, Files opens the folders above it and scrolls
   * its row into view: to the centre if it was off screen, not at all if it shows. No flash, no focus change; while
   * another tab of the sidebar shows, it waits until Files shows. A vault row the user closed opens for it (over YAZ-2602 R9). Off by default: the tree starts closed (YAZ-1642).
   * It travels with the settings folder.
   */
  sidebarRevealActive: boolean
  /**
   * What keeps the sidebar's place (YAZ-5701): `window`, one place for the window (the default, as before), or `tab`,
   * a place for each page tab — its sidebar tab, open folders, shut focus and favorite folders and scroll — in the
   * window's memory for the session. With `tab` the window neither writes nor reads the open folders that the windows
   * on a vault share. It travels with the settings folder.
   */
  sidebarPlace: SidebarPlace
  /** When `sidebarPlace === 'tab'`, also remember a custom sidebar width per tab (default `true`). */
  sidebarPerTabWidth: boolean
  /** The sidebar tree (YAZ-3440 D4): each kind's own icon colour, `#rrggbb`; a kind not in it has the built-in colour (`{}` = all built in). It travels with the settings folder, as a whole. */
  sidebarIconColors: SidebarIconColors
  /** The sidebar tree (YAZ-3440 D9): the name rules, `[{ match, kind, icon }]` (`shared/vaultIcons.ts`), the first that matches a row's name and kind naming its Material icon, after the row's own pick in its vault's `icons.json`. A personal preference: one list for every vault, and it travels with the settings folder. */
  sidebarIconRules: IconRule[]
  /**
   * The canvas preferences every drawing, every window and every relaunch share (Draw's 🔒 YAZ-1775 D9,
   * YAZ-3028): seeded into a canvas at mount and kept in step with the engine both ways. See `CanvasPrefs`.
   */
  canvas: CanvasPrefs
  /**
   * How draw.io diagrams look in dark mode (YAZ-3028, Draw's 🔒 YAZ-1802 D16): `adapt` lets draw.io
   * re-colour them so an ordinary diagram stays readable, `keep` shows every diagram in its own
   * colours. The DEFAULT only — a file whose `<mxGraphModel>` says `adaptiveColors="none"` keeps its
   * colours either way. The diagram tab and its pictures follow it, live. Its row is Settings › Appearance (YAZ-3037).
   */
  diagramDarkColors: DiagramDarkColors
  /**
   * Board embeds in pages (YAZ-4820 D9): after this many seconds with no use, a Live window RESTS — the wheel scrolls
   * the page and one click wakes it. 0 = never. One of `EMBED_REST_SECONDS`. Its row is Settings › Drawings and diagrams.
   */
  embedRestSeconds: EmbedRestSeconds
  /**
   * Where "/drawing" and "/diagram" put a new board made from a page (YAZ-4820 item 3): `page` = the page's own folder,
   * `assets` = the vault's `assets/drawings/`. The file is named after the page either way.
   */
  newBoardFolder: NewBoardFolder
  /**
   * Where "/drawing" puts a new Excalidraw drawing inside a page (YAZ-5040): `inline` = inside the `.md` file
   * as a ```` ```excalidraw ```` block (default), `file` = separate `.excalidraw` file.
   */
  newPageDrawing: NewPageDrawing
  /** Whether Search and Explore include inline drawings and inline cards by default (YAZ-6143). */
  searchIncludeInline: boolean
  /**
   * The canvas panel's library folder (YAZ-3038; Draw's 🔒 YAZ-1775 D5): ONE folder every vault shares, for
   * saved components and media favorites. null = the default, `<userData>/library`, which only main
   * can resolve (`drawing.libraryFolder()`); never `''`, which would resolve to the process cwd.
   */
  libraryFolder: string | null
  /** The canvas panel's last tab and dock preference (YAZ-3038). See `CanvasPanelState`. */
  canvasPanel: CanvasPanelState
  /** The Add panel's Filter menu (YAZ-4360): Colors, Style, Packs, License. Travels with the settings. */
  mediaFilters: MediaFilters
  /** The packs "Pin pack" pinned (YAZ-4361), by prefix, first pinned first: they lead Filter › Packs. Travels. */
  mediaPinnedPacks: string[]
  /**
   * The Add panel's "+41" groups (YAZ-4348 demo round 2): true shows one tile per icon with its look-alikes behind
   * "+N"; false shows every icon as its own tile. Filter › Similar icons. Travels; Clear filters keeps it. Default
   * false, "Show each one" (YAZ-4447, D34). A stored value stays: the store writes every field, so no migration.
   */
  mediaGroupSimilar: boolean
  /**
   * The Add panel's hover zoom (YAZ-4447, D34): the pointer resting on a picture tile shows it bigger. Filter › Hover
   * zoom and Settings › Images › Add panel are the same switch. Travels; Clear filters keeps it. Default on.
   */
  mediaHoverZoom: boolean
  /**
   * How big the hover zoom is (YAZ-4447 demo round 2): Small 3 times the tile (240 px at most), Medium 8 times (640 px),
   * Large 12 times (960 px); every size stays inside the window. Filter › Hover size and Settings › Images › Add panel
   * are the same choice. Travels. Default Medium.
   */
  mediaHoverZoomSize: MediaHoverZoomSize
  /**
   * Where the downloaded icon packs live (YAZ-4359, D5 update): ONE folder for every vault and window of this Mac.
   * null = `<userData>/icon-packs`, which only main can resolve. Stays on this Mac (`LOCAL_SETTINGS`).
   */
  iconPacksFolder: string | null
  /** How long a toast stays (YAZ-3303 D5). A toast with Undo stays at least `UNDO_NOTICE_MS`. */
  noticeLength: NoticeLength
  /** The toasts of a move, a rename or a delete, with Undo (YAZ-3303 D6). Off: no toast; ⌘Z still works. */
  noticeUndo: boolean
  /** The toasts of Copy, Cut, Paste and "Copy path" (YAZ-3303 D6). */
  noticeClipboard: boolean
  /** The toasts of Favorites and Focus (YAZ-3303 D6). */
  noticeLists: boolean
  /** The land and trash sounds (YAZ-3267 D15, YAZ-3303 D7). macOS can still say no. */
  gestureSounds: boolean
  /**
   * The keys the user changed (YAZ-3397 D2): only the changes, by command (`shared/hotkeyBindings.ts`);
   * null is "No key". `{}` is every default. It travels with the other settings.
   */
  hotkeys: HotkeyOverrides
  /**
   * The "Let drawings, diagrams and code keep this key" switches of App keys (YAZ-3564 K9): only the changes, by App
   * row id ('app.goTo'); `{}` is every default. It travels with the other settings.
   */
  hotkeysAside: Partial<Record<string, boolean>>
  /**
   * Default Sidebar zoom in percent for brand-new windows with no source window (YAZ-6490).
   * Copied windows inherit their source window's zoom instead. Stays on this Mac (`LOCAL_SETTINGS`).
   * The steps are `SIDEBAR_ZOOM_STEPS`; a stored value is kept within 50–200 (`SIDEBAR_ZOOM_MIN` / `_MAX`).
   */
  newWindowSidebarZoom: number
  /**
   * Settings › Sidebar › Row spacing (YAZ-5885 D1–D3): the height of one row of the sidebar's lists in CSS px, before
   * the sidebar zoom. Compact 22 (VS Code) · Default 25.5 (the look before) · Roomy 30 · any Custom px within 20–40
   * (`SIDEBAR_ROW_HEIGHT_MIN` / `_MAX`). It sizes the Files, Favorites, Focus and Recents rows and the search results,
   * a Files window too, through `--tree-row-h` on `.sidebar__body`. Stays on this Mac (`LOCAL_SETTINGS`).
   */
  sidebarRowHeight: number
  /**
   * Default Table of Contents zoom in percent for brand-new windows with no source window (YAZ-6490).
   * Copied windows inherit their source window's TOC zoom instead. Stays on this Mac (`LOCAL_SETTINGS`).
   * The steps are `SIDEBAR_ZOOM_STEPS`; a stored value is kept within 50–200.
   */
  newWindowTocZoom: number
  /**
   * The App size in percent (YAZ-3432): the Chromium page zoom of EVERY window, a Files window too, set by main
   * (`webContents.setZoomFactor`). Only `APP_ZOOM_STEPS`; anything else is stored as 100. Mouse only: the footer's
   * zoom menu writes it, never ⌘+ / ⌘− / ⌘0. The sidebar zoom and a page's zoom stack on it. Stays on this Mac (`LOCAL_SETTINGS`).
   */
  appZoom: number
  /**
   * Default Search size in percent for brand-new windows with no source window (YAZ-6490): on `APP_ZOOM_STEPS`;
   * 125 by default (`EXPLORE_SIZE_DEFAULT`). Copied windows inherit their source window's Search size instead.
   * Stays on this Mac (`LOCAL_SETTINGS`).
   */
  newWindowExploreSize: number
  /**
   * Explore window width (YAZ-5976): the width, in px, a fresh Explore page or board window starts at — `null` (Default)
   * is the page panel's own width (`PAGE_WIDTH`, explore/layers.ts); a number (`EXPLORE_WIDTH_MIN`–`EXPLORE_WIDTH_MAX`)
   * is that width. Both are cut to the window, and Search size scales neither (YAZ-5977). The search panel keeps its own
   * width. A window opened from a window sized by hand takes that one's size (YAZ-5975); a window resized by hand keeps
   * its box.
   */
  exploreWidth: number | null
  /**
   * Code files (YAZ-3449, YAZ-3438 D5): every code tab opens read only, and shows the Read only chip. One app setting
   * for all code files, never stored with a file. "Allow edits" on a tab's chip unlocks that tab until it closes.
   */
  codeReadOnly: boolean
  /** Code files (YAZ-3438 D8): long lines wrap in every code tab. Alt+Z flips one tab and saves nothing. */
  codeWrap: boolean
  /** Code files (YAZ-3438 D6): every code tab shows Monaco's minimap. */
  codeMinimap: boolean
  /** The code Outline (YAZ-3486): how its rows are sorted, from its "…" menu. One value for every code tab. */
  codeOutlineSort: CodeOutlineSort
  /** The code Outline (YAZ-3486): the kinds of symbol it hides, from its "…" menu. Empty = every kind shows, as in VS Code. */
  codeOutlineHidden: CodeSymbolKind[]
  /**
   * The code Outline (YAZ-3507): "…" › Show › "Variables inside functions". Off (the default): a variable or
   * constant declared inside a function, method or arrow function is not a row. One value for every code tab.
   */
  codeOutlineLocals: boolean
  /**
   * Code files (YAZ-3500): "Jump across files (Cmd+click, Shift+F12)". Off (the default): no language helper
   * ever starts, and Cmd+click / Shift+F12 work inside one file only (Monaco's own help). On: the helpers of
   * YAZ-3454 / YAZ-3455. The first switch-on downloads them (`lsp.install`). Stays on this Mac (`LOCAL_SETTINGS`):
   * the helpers are a download on this Mac.
   */
  codeLanguageHelpers: boolean
  /**
   * Where ⌘D goes (YAZ-3556 D2): a sidebar tab, a folder or a file by its root-relative path (the `newPageFolder`
   * rule), or today's daily page (YAZ-3607 D1). Each window reads the path in the vault of its active tab, else its
   * first vault. Travels whole (`WHOLE_FIELDS`).
   */
  goTo: GoToPlace
  /**
   * Daily pages (YAZ-3607): the one switch. Off (the default): no "Today's daily page" in Go to, no footer button, and
   * no File menu item or Hotkeys row for "Open today's daily page". On: all of them, and the rows below.
   */
  dailyPages: boolean
  /** The daily pages folder (YAZ-3607 D2), root-relative ('' = the vault root): the `newPageFolder` rule. */
  dailyPageFolder: string
  /** The name style of a daily page (D4): a style of `shared/dailyPage.ts`, like `YYYY-MM-DD`. */
  dailyPageFormat: string
  /** Make a folder for each day (D9): today's page goes in a folder of the same name. */
  dailyPageDayFolder: boolean
  /**
   * The button opens (YAZ-4164 D11): `now` (the default) opens today's page at the now row of its first calendar table,
   * the caret in the first empty cell; `page` opens it as before. The footer button, ⌘D and File › Open Today's Daily Page.
   */
  dailyPageOpens: DailyPageOpens
  /**
   * Settings › Memory (YAZ-3737 D10): how long a tab stays unseen before it sleeps (tab sleep, 5A). Travels with the
   * other settings. Its row is in place before 5A reads it.
   */
  tabSleepAfter: TabSleepAfter
  /** Settings › Memory (YAZ-3737 D6, D10): a window that holds too much memory reloads by itself (6). On by default; travels. */
  memoryReload: boolean
  /** Settings › Folder pages (YAZ-4585, D34 of YAZ-4501): one object, `FolderPagesSettings`. Travels. */
  folderPages: FolderPagesSettings
  /**
   * Multi-vault workspace chrome overrides (YAZ-6546): keyed by `ws:<vaultSetId>` for saved workspaces or
   * `roots:<sortedRoots>` for ad-hoc multi-vault windows. Holds only chrome keys overridden for that workspace;
   * omitted keys inherit Global defaults. Travels across Macs via the Settings folder.
   */
  workspaceSettings: Record<string, Record<string, unknown>>
  /**
   * Synced workspace launcher badge presets (YAZ-6560): keyed by normalized lowercase workspace name
   * (`workspaceLauncherKey(name)`), so workspace launcher icons travel across Macs via the Settings folder
   * even when each Mac has a different local `VaultSet.id`. Travels whole (`WHOLE_FIELDS`).
   */
  workspaceLaunchers: Record<string, VaultLauncherPreset>
}

/** ⌘D's place (YAZ-3556 D2): a tab of the sidebar, a folder or a file by its path inside the vault ('' = the vault root), or today's daily page (YAZ-3607 D1). */
export type GoToPlace = { kind: 'tab'; tab: SidebarLens } | { kind: 'folder' | 'file'; path: string } | { kind: 'daily' }
export const DEFAULT_GO_TO: GoToPlace = { kind: 'tab', tab: 'files' }

/**
 * The settings that stay on this Mac when a settings folder is set (YAZ-3276 D1, YAZ-6490): paths, panel memory,
 * drag widths, App size, and new-window zoom defaults each fit one Mac only. So does the code tab's helper switch
 * (YAZ-3500): its helpers are a download on this Mac. Every other field travels.
 */
export const LOCAL_SETTINGS: readonly (keyof SettingsState)[] = ['libraryFolder', 'canvasPanel', 'tableOfContentsWidth', 'codeLanguageHelpers', 'iconPacksFolder', 'sidebarRowHeight', 'appZoom', 'newWindowSidebarZoom', 'newWindowExploreSize', 'newWindowTocZoom']

/**
 * The places a hover preview opens (YAZ-3403), each with its own switch in Settings › Files & Links › Preview on hover.
 * A folder page has two (YAZ-4601 demo 13D, in Settings › Folder pages): `folderViews` is "Preview rows on hover" (a
 * row, a card, an Other files line) and `folderLinks` "Preview links on hover" (a link pill in a cell). A stored
 * state without `folderLinks` reads it as `folderViews` (`sanitizeHoverPreviewIn`): the one switch it was keeps its Off.
 */
export type HoverPlace = 'sidebar' | 'search' | 'newTab' | 'tabBoard' | 'tabs' | 'backlinks' | 'folderViews' | 'folderLinks' | 'links' | 'drawings'
export const HOVER_PLACES: readonly HoverPlace[] = ['sidebar', 'search', 'newTab', 'tabBoard', 'tabs', 'backlinks', 'folderViews', 'folderLinks', 'links', 'drawings']

/** Whether `place` shows the hover preview (YAZ-3403): the master switch and the place's own are both on. */
export function hoverOn(settings: Pick<SettingsState, 'hoverPreview' | 'hoverPreviewIn'>, place: HoverPlace): boolean {
  return settings.hoverPreview && settings.hoverPreviewIn[place]
}

/** Settings › Folder pages › Row band on hover (YAZ-4585): its own switch, else as the table block's Row band (on unless Off). `data-folder-row-band` on `.app`. */
export const folderRowBandOn = (settings: Pick<SettingsState, 'folderPages' | 'tableRowBand'>): boolean => settings.folderPages.rowBand ?? settings.tableRowBand !== 'off'

/** Settings › Folder pages › Keep the mini window pinned (YAZ-4585; the name is YAZ-4605 D57): its own switch, else as "Keep cell notes open". */
export const folderWindowPinned = (settings: Pick<SettingsState, 'folderPages' | 'tableCellNotePinned'>): boolean => settings.folderPages.keepWindowPinned ?? settings.tableCellNotePinned ?? true

export type DiagramDarkColors = 'adapt' | 'keep'
export const DIAGRAM_DARK_COLORS: readonly DiagramDarkColors[] = ['adapt', 'keep']
/** YAZ-4820 D9: the resting times a board embed offers; 0 = never. */
export type EmbedRestSeconds = 10 | 30 | 60 | 300 | 0
export const EMBED_REST_SECONDS: readonly EmbedRestSeconds[] = [10, 30, 60, 300, 0]
/** YAZ-4820 item 3: where a board made from a page goes. */
export type NewBoardFolder = 'page' | 'assets'
export const NEW_BOARD_FOLDERS: readonly NewBoardFolder[] = ['page', 'assets']
/** YAZ-5040: whether `/drawing` creates an inline drawing inside `.md` or a standalone `.excalidraw` file. */
export type NewPageDrawing = 'inline' | 'file'
export const NEW_PAGE_DRAWINGS: readonly NewPageDrawing[] = ['inline', 'file']

/** How long a tab stays unseen before it sleeps (YAZ-3737 D10): 30 min is the default. */
export type TabSleepAfter = '15m' | '30m' | '1h' | '2h' | 'never'
export const TAB_SLEEP_AFTER: readonly TabSleepAfter[] = ['15m', '30m', '1h', '2h', 'never']

/** How long a toast stays (YAZ-3303 D5): 4 s (the length before 3303), 8 s, 15 s, or until closed. */
export type NoticeLength = '4s' | '8s' | '15s' | 'closed'
export const NOTICE_LENGTHS: readonly NoticeLength[] = ['4s', '8s', '15s', 'closed']

export const THREAD_WIDTHS: readonly number[] = [1, 2, 3]

/** Section indent (YAZ-2709): the widths of one step, in px, in the order Settings shows them. */
export const SECTION_STEPS: readonly number[] = [24, 30, 36]

/** Section indent (YAZ-2709): when the grey section lines show. */
export type SectionLines = 'always' | 'hover'
export const SECTION_LINES: readonly SectionLines[] = ['always', 'hover']
/** A shown hidden word's look (YAZ-5005); `box` (YAZ-5053) is Mochi's: a grey box while hidden, a light one when shown. */
export type ShownHiddenWords = 'highlight' | 'underline' | 'box'
export const SHOWN_HIDDEN_WORDS: readonly ShownHiddenWords[] = ['highlight', 'underline', 'box']
/** Settings › Review › Card spacing (YAZ-5050); `clean` (round 4) is Mochi's look in one click. */
export type CardSpacing = 'pages' | 'clean' | 'custom'
export const CARD_SPACINGS: readonly CardSpacing[] = ['pages', 'clean', 'custom']
/** A card's own space between blocks (YAZ-5050), px per side. */
export const CARD_BLOCK_GAP_MAX = 24
/**
 * Card spacing's Clean values (YAZ-5050 round 3 and 4; updated YAZ-6035): roomy 1.65 line height, 8 px paragraph gap,
 * and 3 px per side (6 px total) between list items. Clean uses them; Custom starts from them. Separate from the
 * pages' own defaults.
 */
export const CARD_SPACING_CLEAN = { cardLineSpacing: 1.65, cardBlockGap: 8, cardBulletIndent: 34, cardBulletGap: 10, cardBulletSpace: 3 } as const

/** Guide lines (YAZ-4094 G2): when they show — `near` is while the mouse is over the page. */
export type GuideLinesShow = 'always' | 'near'
export const GUIDE_LINES_SHOW: readonly GuideLinesShow[] = ['always', 'near']
/** Guide line darkness (YAZ-4094 G3): the range and the grid of Text formatting's line darkness (`@shared/line`). */
export const GUIDE_LINE_DARKNESS_MIN = 5
export const GUIDE_LINE_DARKNESS_MAX = 100
export const GUIDE_LINE_DARKNESS_STEP = 5

/** The table of contents (YAZ-2762): when its level lines show. */
export type TocLines = 'hover' | 'always' | 'off'
export const TOC_LINES: readonly TocLines[] = ['hover', 'always', 'off']

/**
 * ⌘F and folds (YAZ-4787): `current` opens only the fold that hides the match you are on and folds it again when you
 * move on; `all` opens every fold that hides a match (before YAZ-4787); `keep` opens nothing and finds only what shows.
 */
export type FindFolds = 'current' | 'all' | 'keep'
export const FIND_FOLDS: readonly FindFolds[] = ['current', 'all', 'keep']
/** Outside changes (YAZ-3704 D5): a glow stays until you check it, ends after 10 s or 1 min, or never shows. */
/** The glow of outside changes (YAZ-3704 D5): timed, until checked, or off. 10 seconds went in the YAZ-4272 demo: too quick to read. */
export type OutsideChangeGlow = 'until-checked' | '60s' | '5m' | 'off'
export const OUTSIDE_CHANGE_GLOWS: readonly OutsideChangeGlow[] = ['until-checked', '60s', '5m', 'off']
/** Outside-change outline thickness on drawings/diagrams (YAZ-6398). */
export type OutsideOutlineThickness = 'thin' | 'normal' | 'thick'
export const OUTSIDE_OUTLINE_THICKNESSES: readonly OutsideOutlineThickness[] = ['thin', 'normal', 'thick']
/** Outside-change outline hex colors on drawings/diagrams (YAZ-6398). */
export interface OutsideOutlineColors {
  added: string
  changed: string
  clash: string
}
export const DEFAULT_OUTSIDE_OUTLINE_COLORS: OutsideOutlineColors = {
  added: '#16a34a',
  changed: '#d97706',
  clash: '#dc2626',
}
/** Where a calendar table's "All notes" opens (YAZ-4276 A1): the time block of the cell you came from, or now's. */
export type AllNotesOpensAt = 'cell' | 'now'
export const ALL_NOTES_OPENS_AT: readonly AllNotesOpensAt[] = ['cell', 'now']

/** Daily pages (YAZ-4164 D11): the button opens the page, or the page at the now row of its calendar table. */
export type DailyPageOpens = 'page' | 'now'
export const DAILY_PAGE_OPENS: readonly DailyPageOpens[] = ['page', 'now']

/** Tables (YAZ-4167 D16): where the row band shows. */
export type TableRowBand = 'off' | 'calendar' | 'all'
/** What a new table starts as (YAZ-4869 item 22). */
export const TABLE_NEW_STYLES = ['plain', 'super'] as const
export type TableNewStyle = (typeof TABLE_NEW_STYLES)[number]
/** Text in a page table's cells (YAZ-4900): Wrap onto more lines, or Clip to one line cut with "…". */
/** Settings › Tables › Table position (YAZ-5136 round 2, Yaseen's pick A): every table at the left (the look before) or centred. */
export const TABLE_POSITIONS = ['left', 'center'] as const
export type TablePosition = (typeof TABLE_POSITIONS)[number]
/** Settings › Review › Card look › Card tables (YAZ-5136 round 3): Same as pages (Table position), or the cards' own. */
export const CARD_TABLE_POSITIONS = ['pages', ...TABLE_POSITIONS] as const
export type CardTablePosition = (typeof CARD_TABLE_POSITIONS)[number]
/** Settings › Cards › Inbox: O opens the page at (YAZ-5307): the page's top (the default), or the card. */
export const INBOX_OPEN_AT = ['top', 'card'] as const
export type InboxOpenAt = (typeof INBOX_OPEN_AT)[number]
export const TABLE_TEXT_IN_CELLS = ['wrap', 'clip'] as const
export type TableTextInCells = (typeof TABLE_TEXT_IN_CELLS)[number]
export const TABLE_ROW_BANDS: readonly TableRowBand[] = ['off', 'calendar', 'all']

/** Tables (the YAZ-3818 demo): the rows the band marks. */
export type TableBandRows = 'both' | 'caret' | 'mouse'
export const TABLE_BAND_ROWS: readonly TableBandRows[] = ['both', 'caret', 'mouse']
export const TABLE_BAND_STRENGTH_MIN = 1
export const TABLE_BAND_STRENGTH_MAX = 60
export const TABLE_BAND_STRENGTH_STEP = 1
/**
 * A width for every code block or every table (YAZ-4783 layers 2 and 3): Settings' `codeBlockWidth` / `tableWidth`, and a
 * page's `code-width` / `table-width` key (`pageSwitches.ts`). Whole px at 100% document zoom, `BLOCK_WIDTH_MIN` to
 * `BLOCK_WIDTH_MAX`; `null` in Settings is "Text column", the look before.
 */
export const BLOCK_WIDTH_MIN = 240
export const BLOCK_WIDTH_MAX = 4000
/** A block width, checked: a whole number of px in range. */
export const isBlockWidth = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= BLOCK_WIDTH_MIN && v <= BLOCK_WIDTH_MAX
/**
 * Inline code style (YAZ-6452): 7 Light/Dark-adaptive presets, or a custom `{ fg, bg }` where `fg` is `'text'`
 * (follows theme body text color in Light & Dark) or `#rrggbb`, and `bg` is `'auto'` (adaptive tint from `fg`),
 * `'none'` (transparent), or `#rrggbb`.
 */
export const INLINE_CODE_PRESETS = ['default', 'classic', 'subtle', 'github', 'accent', 'plum', 'plain'] as const
export type InlineCodePreset = (typeof INLINE_CODE_PRESETS)[number]
export interface InlineCodeCustom {
  fg: string // '#rrggbb' or 'text' (follows theme body text color in Light & Dark)
  bg: string // '#rrggbb', 'auto' (adaptive tint from fg in Light & Dark), or 'none' (transparent)
}
export type InlineCodeStyle = InlineCodePreset | InlineCodeCustom
const INLINE_CODE_HEX_RE = /^#[0-9a-f]{6}$/i
export function isInlineCodeStyle(v: unknown): v is InlineCodeStyle {
  if (typeof v === 'string') return (INLINE_CODE_PRESETS as readonly string[]).includes(v)
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const rec = v as Record<string, unknown>
  if (Object.keys(rec).length !== 2) return false
  const { fg, bg } = rec
  const fgOk = fg === 'text' || (typeof fg === 'string' && INLINE_CODE_HEX_RE.test(fg))
  const bgOk = bg === 'auto' || bg === 'none' || (typeof bg === 'string' && INLINE_CODE_HEX_RE.test(bg))
  return fgOk && bgOk
}
/** A band colour: the accent, a table colour, or a `#rrggbb`. */
export const isBandColour = (v: unknown): v is string =>
  typeof v === 'string' && (v === 'accent' || ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'grey', 'brown'].includes(v) || /^#[0-9a-f]{6}$/i.test(v))

/**
 * Header row (YAZ-4774): one look for a page table's header row and a folder table's. Gray is each table's own text
 * colour; the others are the cell fill colours. Light is the 6% tint of before; Off is no tint.
 * YAZ-4794: `text` is the text colour, Muted, Full or one of the eight fill colours (each its cell text colour, darker in
 * light and lighter in dark, `table.css`); `align` is the whole row's alignment, `follow` (each header cell as its
 * column, the look before) or Left / Center / Right.
 */
export const HEADER_ROW_CHOICES = {
  // Black (YAZ-4794 demo: "option for black fill") goes all the way to solid black at Strong.
  color: ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'black'],
  strength: ['off', 'light', 'medium', 'strong'],
  weight: ['bold', 'regular'],
  // White (YAZ-4794 demo: "option for white text"), for a dark or black header.
  text: ['muted', 'full', 'white', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'],
  align: ['follow', 'left', 'center', 'right'],
} as const
export const HEADER_FILL_HEX_RE = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i
export const HEADER_TEXT_HEX_RE = /^#[0-9a-f]{6}$/i
export type HeaderRowColor = (typeof HEADER_ROW_CHOICES.color)[number] | `#${string}`
export type HeaderRowText = (typeof HEADER_ROW_CHOICES.text)[number] | `#${string}`
export type HeaderRowOwn = {
  color?: HeaderRowColor
  strength?: (typeof HEADER_ROW_CHOICES.strength)[number]
  weight?: (typeof HEADER_ROW_CHOICES.weight)[number]
  text?: HeaderRowText
  align?: (typeof HEADER_ROW_CHOICES.align)[number]
}
/** Settings' header row: every part set, but `text`: null is each table's own (full in a page table, muted in a folder table). */
export type HeaderRow = Required<Omit<HeaderRowOwn, 'text'>> & { text: NonNullable<HeaderRowOwn['text']> | null }
export const HEADER_ROW_PARTS = Object.keys(HEADER_ROW_CHOICES) as (keyof HeaderRowOwn)[]
export const DEFAULT_HEADER_ROW: HeaderRow = { color: 'gray', strength: 'light', weight: 'bold', text: null, align: 'follow' }
/** A header row choice's name in a menu or a control (YAZ-4794): Align's `follow` is "Follow column", the rest capitalised. */
export const headerRowLabel = (value: string): string => (value === 'follow' ? 'Follow column' : value.charAt(0).toUpperCase() + value.slice(1))
/** The parts of `raw` that are one of their choices (or custom hex for `color` / `text`); the rest are left out. */
export function headerRowOwn(raw: unknown): HeaderRowOwn {
  if (typeof raw !== 'object' || raw === null) return {}
  const src = raw as Record<string, unknown>
  const out: HeaderRowOwn = {}
  for (const part of HEADER_ROW_PARTS) {
    const value = src[part]
    if ((HEADER_ROW_CHOICES[part] as readonly unknown[]).includes(value)) {
      Object.assign(out, { [part]: value })
    } else if (part === 'color' && typeof value === 'string' && HEADER_FILL_HEX_RE.test(value)) {
      out.color = value.toLowerCase() as `#${string}`
    } else if (part === 'text' && typeof value === 'string' && HEADER_TEXT_HEX_RE.test(value)) {
      out.text = value.toLowerCase() as `#${string}`
    }
  }
  return out
}
/** The `data-table-header-*` attributes of the set parts: on `.app` (Settings), a page table's block and a folder table (`table.css`). */
export const headerRowAttrs = (parts: Partial<HeaderRow>): Record<string, string> =>
  Object.fromEntries(HEADER_ROW_PARTS.filter((part) => typeof parts[part] === 'string').map((part) => [`data-table-header-${part}`, parts[part] as string]))
/**
 * Subheader rows (YAZ-4899): a page table's body rows made subheaders share one look, the header row's parts, with
 * their own default: stronger than the header row (Gray, Medium, Bold, Full, Follow column). Settings › Tables ›
 * Subheader row is every table's default; a table's own `subheader` part says otherwise.
 */
export const DEFAULT_SUBHEADER_ROW: HeaderRow = { color: 'gray', strength: 'medium', weight: 'bold', text: 'full', align: 'follow' }
/** The `data-table-subheader-*` attributes of the set parts: on `.app` (Settings) and a page table's block (`table.css`). */
export const subheaderRowAttrs = (parts: Partial<HeaderRow>): Record<string, string> =>
  Object.fromEntries(HEADER_ROW_PARTS.filter((part) => typeof parts[part] === 'string').map((part) => [`data-table-subheader-${part}`, parts[part] as string]))

/**
 * A colour with a strength (YAZ-4878, YAZ-4906): a calendar line's colour (`weekLineColor`) and a page's `color`
 * property, one string a person can read: the colour name, then the strength when it is not Medium — `gray`,
 * `blue light`, `black strong`. The colours are the header row's (`HEADER_ROW_CHOICES.color`). A card's Light, Medium and
 * Strong are 15 %, 30 % and 50 % of the colour (`views.css`), Black 30 / 60 / 100 %; a calendar line's are 35 / 65 / 100 %
 * (`calendar.ts` `calLineCss`).
 */
export const COLOR_STRENGTHS = ['light', 'medium', 'strong'] as const
export type ColorStrength = (typeof COLOR_STRENGTHS)[number]
export type ColorName = (typeof HEADER_ROW_CHOICES.color)[number] | `#${string}`
export interface ColorStrengthValue {
  color: ColorName
  strength: ColorStrength
}
/** The colour and strength `raw` names, or null: supports named colours (`blue`, `blue light`) and hex (`#rrggbb`, `#rrggbbaa`, YAZ-6750). */
export function readColorStrength(raw: unknown): ColorStrengthValue | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (HEADER_FILL_HEX_RE.test(trimmed)) {
    return { color: trimmed.toLowerCase() as `#${string}`, strength: 'medium' }
  }
  const [color, strength = 'medium', more] = trimmed.toLowerCase().split(/\s+/)
  if (more !== undefined || !(HEADER_ROW_CHOICES.color as readonly string[]).includes(color) || !(COLOR_STRENGTHS as readonly string[]).includes(strength)) return null
  return { color: color as ColorName, strength: strength as ColorStrength }
}
/** The string a colour and strength are written as: hex as-is (`#c9daf8`), named `blue` for Medium, else `blue light`. */
export const writeColorStrength = ({ color, strength }: ColorStrengthValue): string =>
  color.startsWith('#') ? color.toLowerCase() : strength === 'medium' ? color : `${color} ${strength}`
/**
 * A card's style in its page (YAZ-4906, YAZ-6750): three properties, snake_case as the app's own keys are (`show_page_file`).
 * `color` is the fill (`readColorStrength`: named or `#rrggbb[aa]`); `text_color` one of the header row's Text choices or `#rrggbb` (`readCardText`, no
 * key = full); `weight` is `bold` (`readCardWeight`, no key = regular).
 */
export const CARD_STYLE_KEYS = { fill: 'color', text: 'text_color', weight: 'weight' } as const
export type CardText = (typeof HEADER_ROW_CHOICES.text)[number] | `#${string}`
export type CardWeight = (typeof HEADER_ROW_CHOICES.weight)[number]
export function readCardText(raw: unknown): CardText | null {
  if (typeof raw !== 'string') return null
  const word = raw.trim().toLowerCase()
  if (HEADER_TEXT_HEX_RE.test(word)) return word as `#${string}`
  return (HEADER_ROW_CHOICES.text as readonly string[]).includes(word) ? (word as CardText) : null
}
export function readCardWeight(raw: unknown): CardWeight | null {
  const word = typeof raw === 'string' ? raw.trim().toLowerCase() : null
  return word !== null && (HEADER_ROW_CHOICES.weight as readonly string[]).includes(word) ? (word as CardWeight) : null
}
/** The widest a calendar grid line may be (YAZ-4878). */
export const MAX_CAL_LINE = 12
/** A calendar grid line's width (YAZ-4878): a stored whole number 1–`MAX_CAL_LINE`, else 1 (the line before the setting). */
export const calLine = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_CAL_LINE ? value : 1)

/** Calendar tables (YAZ-4162 D6): how the now row is marked. */
export type TableNowMark = 'line' | 'tint' | 'both'
export const TABLE_NOW_MARKS: readonly TableNowMark[] = ['line', 'tint', 'both']

/** Calendar tables (YAZ-4162 D14, the YAZ-4163 demo): how the rows before now look. */
export type TableDimPast = 'off' | 'text' | 'shade'
export const TABLE_DIM_PASTS: readonly TableDimPast[] = ['off', 'text', 'shade']
export const TABLE_SHADE_MIN = 2
export const TABLE_SHADE_MAX = 30
export const TABLE_SHADE_STEP = 2

/** Bullets in pages (the YAZ-3818 demo), in px. */
export const PAGE_BULLET_INDENT_MIN = 8
export const PAGE_BULLET_INDENT_MAX = 48
export const PAGE_BULLET_GAP_MIN = 2
export const PAGE_BULLET_GAP_MAX = 20
/** Tables (the YAZ-3818 demo): the bullets in a cell, in px; whole px. */
export const TABLE_CELL_BULLET_INDENT_MIN = 8
export const TABLE_CELL_BULLET_INDENT_MAX = 32
export const TABLE_CELL_BULLET_GAP_MIN = 2
export const TABLE_CELL_BULLET_GAP_MAX = 12
/** The lines a cell note's hover box shows (YAZ-5717): whole lines. */
export const CELL_NOTE_PREVIEW_LINES_MIN = 6
export const CELL_NOTE_PREVIEW_LINES_MAX = 60
/** The longest new cell note template (the YAZ-3818 demo), in characters. */
export const CELL_NOTE_TEMPLATE_MAX = 2000
/** The longest "New item name starts with" (YAZ-4246), in characters. */
export const NEW_PAGE_TITLE_MAX = 200

/** The sidebar tree (YAZ-3309 D7, D8): the look of its level lines. */
export type SidebarLineStyle = 'plain' | 'thread'
export const SIDEBAR_LINE_STYLES: readonly SidebarLineStyle[] = ['plain', 'thread']

/** The sidebar tree (YAZ-3440 D2): how many levels of folders can stick at the top of the list, in the order Settings shows them; 0 = off. */
export type SidebarStickyLevels = 0 | 3 | 5 | 7
export const SIDEBAR_STICKY_LEVELS: readonly SidebarStickyLevels[] = [0, 3, 5, 7]

/** The sidebar tree (YAZ-3440 D4): which icons its rows show, in the order Settings shows them. */
export type SidebarIconSet = 'material' | 'line'
export const SIDEBAR_ICON_SETS: readonly SidebarIconSet[] = ['material', 'line']

/** The sidebar tree (YAZ-3440 D4): how its file and folder icons look, in the order Settings shows them. */
export type SidebarFileIcons = 'quiet' | 'color' | 'grey' | 'off'
export const SIDEBAR_FILE_ICONS: readonly SidebarFileIcons[] = ['quiet', 'color', 'grey', 'off']

/** The sidebar tree (YAZ-3554): how its folder icons look, in the order Settings shows them. */
export type SidebarFolderIcons = 'plain' | 'named' | 'off'
export const SIDEBAR_FOLDER_ICONS: readonly SidebarFolderIcons[] = ['plain', 'named', 'off']

/** The sidebar tree (YAZ-3440 D6): how a folder's arrow turns. */
export type SidebarArrowMotion = 'instant' | 'smooth'
export const SIDEBAR_ARROW_MOTIONS: readonly SidebarArrowMotion[] = ['instant', 'smooth']

/** What keeps the sidebar's place (YAZ-5701): the window, or each page tab. */
export type SidebarPlace = 'window' | 'tab'
export const SIDEBAR_PLACES: readonly SidebarPlace[] = ['window', 'tab']

/**
 * The sidebar tree (YAZ-3440 D4): the kinds whose icon has a colour of its own, in the order Settings shows them. `page`
 * is a Markdown file's: grey with "Colour" until a colour is picked. `card` and `folder` (YAZ-5100 round 2) colour in both
 * icon sets; `text`, `pdf` and `image` in the Line set alone (Material has an icon per file type for them).
 */
export const SIDEBAR_ICON_KINDS = ['page', 'card', 'drawing', 'diagram', 'folder', 'text', 'pdf', 'image'] as const
export type SidebarIconKind = (typeof SIDEBAR_ICON_KINDS)[number]
export type SidebarIconColors = Partial<Record<SidebarIconKind, string>>

/** Heading styles (YAZ-3049 D5): the levels a style can change, in the order Settings shows them. Since 1.0.16 they are saved in each vault (`shared/textFormatting.ts`, YAZ-3066). */
export const HEADING_KEYS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
export type HeadingKey = (typeof HEADING_KEYS)[number]

/** The highlight colours of a heading: the colours of the `==highlight==` mark (app.css `--mark-bg`, `--mark-bg-<name>`). */
export const HEADING_HIGHLIGHTS = ['yellow', 'green', 'blue', 'pink'] as const
export type HeadingHighlight = (typeof HEADING_HIGHLIGHTS)[number]

/** The smallest and the largest heading size, whole px. */
export const HEADING_SIZE_MIN = 12
export const HEADING_SIZE_MAX = 48

/** What one heading level changed (D5). A missing field keeps the app's look: the default size, bold on, no underline, no highlight. */
export interface HeadingStyle {
  /** Whole px, `HEADING_SIZE_MIN` to `HEADING_SIZE_MAX`. */
  size?: number
  /** `false` draws the heading at normal weight (400). */
  bold?: boolean
  underline?: boolean
  highlight?: HeadingHighlight
}

/** Only the levels the reader changed (D1). "Reset" removes a level's key; it never stores the defaults. */
export type HeadingStyles = Partial<Record<HeadingKey, HeadingStyle>>

/** Obsidian's Appearance vocabulary and order — also exactly Electron's `nativeTheme.themeSource`. */
export type Theme = 'system' | 'light' | 'dark'
export const THEMES: readonly Theme[] = ['system', 'light', 'dark']

/**
 * Obsidian's "Default location for new pages" options and order (Links C2-, GRO-2240):
 * vault folder · same folder as current file · the folder named in `newPageFolder`.
 */
export type NewPageLocation = 'root' | 'current' | 'folder'
export const NEW_PAGE_LOCATIONS: readonly NewPageLocation[] = ['root', 'current', 'folder']

/** Where a new tab opens (YAZ-3808 D2): right after the current tab, or at the end of the strip. */
export type NewTabPlace = 'next' | 'end'
export const NEW_TAB_PLACES: readonly NewTabPlace[] = ['next', 'end']

/** Where a new board keeps its pictures (YAZ-3943 demo 2): inside the board (D5, the default), in the assets folder, or in a folder the user picked (`newBoardPicturesFolder`, demo round 3). */
export type NewBoardPictures = 'inside' | 'assets' | 'folder'
export const NEW_BOARD_PICTURES: readonly NewBoardPictures[] = ['inside', 'assets', 'folder']

/** Comment stream order (YAZ-1515): oldest-first (the model's order) or newest-first by the ROOT's `at`. */
export type CommentsOrder = 'oldest' | 'newest'
export const COMMENTS_ORDERS: readonly CommentsOrder[] = ['oldest', 'newest']

/** YAZ-4615 D5: a resolved thread moves to a folded "Resolved" group, or stays in time order, dimmed. */
export type CommentsResolvedPlace = 'bottom' | 'inPlace'
export const COMMENTS_RESOLVED_PLACES: readonly CommentsResolvedPlace[] = ['bottom', 'inPlace']

/** YAZ-4615 D1: who you are on a comment. A comment holds `handle` in `by`; the vault's people file holds the rest. */
export interface CommentProfile {
  /** Lowercase letters, digits and `-`; filled from the name, editable. Stable when the name changes. */
  handle: string
  /** Your preferred name, as others see it. */
  name: string
  /** A 96 px WebP data URL, or null for initials. */
  picture: string | null
}

/** A handle the app writes: lowercase letters, digits and single inner hyphens, 1–32 characters. */
export const HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** The handle an agent signs with when it gives no name of its own (the CLI's default `--by`). A person cannot take it. */
export const AGENT_HANDLE = 'agent'
/** The picture is a small data URL; anything bigger is not one the app made. */
export const PROFILE_PICTURE_MAX = 64 * 1024

export function isCommentProfile(v: unknown): v is CommentProfile {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const p = v as Record<string, unknown>
  return (
    typeof p.handle === 'string' && p.handle.length <= 32 && HANDLE_RE.test(p.handle) && p.handle !== AGENT_HANDLE &&
    typeof p.name === 'string' && p.name.trim() !== '' && p.name.length <= 80 &&
    (p.picture === null || (typeof p.picture === 'string' && p.picture.startsWith('data:image/') && p.picture.length <= PROFILE_PICTURE_MAX))
  )
}

/** A handle from a name: `Yaseen Arshad` → `yaseen-arshad`; '' when the name has no letter or digit. */
export function handleFromName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '')
}

/** What a plain launch brings back (YAZ-2589 D2): every window · the windows of the vault used last · none (the list of vaults). */
export type StartupWindows = 'all' | 'last' | 'none'
export const STARTUP_WINDOWS: readonly StartupWindows[] = ['all', 'last', 'none']

/** What a vault opens on (YAZ-3487 D15): a blank tab (the default, D7), or its remembered last page (the old YAZ-1767 D2). */
export type VaultOpensOn = 'blank' | 'last'
export const VAULT_OPENS_ON: readonly VaultOpensOn[] = ['blank', 'last']

/**
 * A page's table of contents (YAZ-2700): `auto` shows the names of its rows — its headings, or its
 * bullets (`TocSource`) — when the window has room beside the text and small lines when it has
 * not, `pinned` keeps the names open, `off` shows nothing. `off` is the editor's mode for a page that
 * shows none, never a stored setting (YAZ-3558 D2: on or off is `tocOnByDefault` and the page's own choice).
 */
export type TableOfContents = 'auto' | 'pinned' | 'off'
/** The values the setting stores. */
export const TABLE_OF_CONTENTS: readonly TableOfContents[] = ['auto', 'pinned']

/** The names column of the table of contents (YAZ-2752): the narrowest and the widest a drag makes it, and its width until the reader drags. */
export const TOC_MIN_W = 160
export const TOC_MAX_W = 480
export const TOC_DEFAULT_W = 200

/** The code Outline (YAZ-3486): its rows by where they are in the file (the default), by name, or by kind ("Type"). */
export type CodeOutlineSort = 'position' | 'name' | 'type'
export const CODE_OUTLINE_SORTS: readonly CodeOutlineSort[] = ['position', 'name', 'type']

/**
 * The kinds of a code symbol (YAZ-3486), in Monaco's `SymbolKind` order: the index is Monaco's number,
 * and LSP's number is the index plus 1. The code Outline's "…" › Show hides a kind by this name.
 */
export const CODE_SYMBOL_KINDS = ['file', 'module', 'namespace', 'package', 'class', 'method', 'property', 'field', 'constructor', 'enum', 'interface', 'function', 'variable', 'constant', 'string', 'number', 'boolean', 'array', 'object', 'key', 'null', 'enumMember', 'struct', 'event', 'operator', 'typeParameter'] as const
export type CodeSymbolKind = (typeof CODE_SYMBOL_KINDS)[number]

/**
 * What ONE page's table of contents is built from when the reader chose (YAZ-2700 D14): `headings`
 * is every H1-H5 of the page (YAZ-3051), the ones inside bullets too; `bullets` is its bullets, however many
 * headings it has. The third choice, Auto — the page's own structure decides — is the ABSENCE of
 * a choice: it is never stored, and reads as `null` everywhere.
 */
export type TocSource = 'headings' | 'bullets'
export const TOC_SOURCES: readonly TocSource[] = ['headings', 'bullets']
export const isTocSource = (v: unknown): v is TocSource => TOC_SOURCES.includes(v as TocSource)

/**
 * Valid `newPageFolder`: '' (the vault root) or root-relative — no leading/trailing `/`, no
 * empty segments, and no segment create-on-click would refuse: leading-`.` names (hidden —
 * subsumes `.` and `..`) and NUL. The segment rules mirror `validateEntryName` in
 * `client/src/sidebar/createEntry.ts`, which `createFromLink` runs over every segment at
 * click time; `shared/` cannot import from `client/`, so the rule is replicated — keep the
 * two in step (GRO-2197: `.archive` used to save cleanly here, then fail EVERY create).
 */
export function isValidNewPageFolder(v: string): boolean {
  return v === '' || v.split('/').every((s) => s.trim() !== '' && !s.trim().startsWith('.') && !s.includes('\0'))
}

/** Matches the app's pre-settings look (Crepe: line-height 1.5, block padding 4px); threading off (YAZ-4432), 2px, accent; new pages beside the source page (YAZ-1643); section steps of 30px with the grey lines always there (YAZ-2709). */
export const DEFAULT_SETTINGS: SettingsState = {
  lineSpacing: 1.5,
  blockGap: 4,
  bulletThreading: false,
  threadWidth: 2,
  threadColor: null,
  guideLinesOnByDefault: true,
  guideLinesShow: 'always',
  guideLineDarkness: 15,
  foldingOnByDefault: true,
  theme: 'system',
  contentWidth: 'narrow',
  contentPosition: 'center',
  tabWidth: 'auto',
  inactiveTabWidth: 'auto',
  newPageLocation: 'current',
  newPageFolder: '',
  confirmDelete: true,
  newTabPlace: 'next',
  newBoardPictures: 'inside',
  newBoardPicturesFolder: '',
  confirmRename: true,
  hoverPreview: true,
  hoverPreviewIn: { sidebar: true, search: true, newTab: true, tabBoard: true, tabs: true, backlinks: true, folderViews: true, folderLinks: true, links: true, drawings: true },
  commentsOrder: 'oldest',
  commentsResolved: 'bottom',
  commentsHint: true,
  /** Show the built-in Card skill vault in the sidebar (default Hide; only applies when Cards are on in a vault). */
  cardSkillInSidebar: false,
  profile: null,
  sidebarSort: DEFAULT_SIDEBAR_SORT,
  searchSort: DEFAULT_SEARCH_SORT,
  rowDates: DEFAULT_ROW_DATES,
  workspaceLists: DEFAULT_WORKSPACE_LISTS,
  recentsByVault: true,
  sidebarTabs: DEFAULT_SIDEBAR_TABS,
  selectionToolbar: DEFAULT_TOOLBAR,
  highlightCustomColors: [],
  quickHighlightColors: DEFAULT_QUICK_HIGHLIGHT_COLORS,
  startupWindows: 'last',
  confirmBeforeQuit: true,
  vaultAppActivateAllWindows: true,
  vaultOpensOn: 'blank',
  sectionStep: 30,
  sectionLines: 'always',
  shownHiddenWords: 'highlight',
  markNextHidden: true,
  nextHiddenColour: null,
  cardTips: true,
  cardSpacing: 'pages',
  cardWidth: null,
  cardTextSize: null,
  cardTitleSize: null,
  cardTablePosition: 'pages',
  inboxOpenAt: 'top',
  cardSidesFold: false,
  cardSidesFoldCardPages: false,
  cardSidesFoldExplore: false,
  ...CARD_SPACING_CLEAN,
  tableOfContents: 'auto',
  tocOnByDefault: true,
  tableOfContentsWidth: TOC_DEFAULT_W,
  tocLines: 'hover',
  findFolds: 'current',
  outsideChangeGlow: 'until-checked',
  outsideOutlineThickness: 'normal',
  outsideOutlineColors: { ...DEFAULT_OUTSIDE_OUTLINE_COLORS },
  outsideListPinned: false,
  codeBlockWidth: null,
  inlineCodeStyle: 'default',
  webLinks: DEFAULT_WEB_LINKS,
  tableWidth: null,
  tableRowBand: 'all',
  tableBandColour: 'accent',
  tableBandStrength: 10,
  tableBandRows: 'both',
  tableBandBold: false,
  tableHeaderRow: DEFAULT_HEADER_ROW,
  tableSubheaderRow: DEFAULT_SUBHEADER_ROW,
  tableStickySubheaders: true,
  tableStickyHeader: true,
  tableTextInCells: 'wrap',
  tablePosition: 'left',
  drawingPosition: 'left',
  imagePosition: 'left',
  tableNowMark: 'line',
  tableNextShade: false,
  tableNextColour: 'red',
  tableNowButton: true,
  tableCellNoteButton: false,
  tableNewStyle: 'plain',
  tableDimPast: 'shade',
  tableShadeDarkness: 6,
  tableCellBulletIndent: 20,
  pageBulletIndent: 34,
  pageBulletGap: 10,
  tableCellBulletGap: 4,
  tableCellNoteTemplate: '',
  newPageTitleTemplate: '{MM}_{DD}- ',
  tableCellNotePinned: true,
  tableCellNotePreviewLines: 20,
  tableAllNotesOpensAt: 'cell',
  typingArrows: true,
  enterKeepsStylePages: false,
  enterKeepsStyleBoxes: true,
  tableDayStart: DEFAULT_CALENDAR_DAY.start,
  tableDayEnd: DEFAULT_CALENDAR_DAY.end,
  tableTimeFormat: DEFAULT_TIME_FORMAT,
  sidebarLines: 'hover',
  sidebarLineStyle: 'plain',
  sidebarThreadColor: null,
  sidebarStickyLevels: 7,
  sidebarIconSet: 'material',
  sidebarFileIcons: 'quiet',
  sidebarFolderIcons: 'plain',
  sidebarArrowMotion: 'instant',
  menuIcons: DEFAULT_MENU_ICONS,
  sidebarRevealActive: false,
  sidebarPlace: 'window',
  sidebarPerTabWidth: true,
  sidebarIconColors: {},
  sidebarIconRules: [],
  canvas: DEFAULT_CANVAS_PREFS,
  diagramDarkColors: 'adapt',
  embedRestSeconds: 30,
  newBoardFolder: 'page',
  newPageDrawing: 'inline',
  searchIncludeInline: true,
  libraryFolder: null,
  canvasPanel: DEFAULT_CANVAS_PANEL,
  mediaFilters: DEFAULT_MEDIA_FILTERS,
  mediaPinnedPacks: [],
  mediaGroupSimilar: false,
  mediaHoverZoom: true,
  mediaHoverZoomSize: 'medium',
  iconPacksFolder: null,
  noticeLength: '4s',
  noticeUndo: true,
  noticeClipboard: true,
  noticeLists: true,
  gestureSounds: true,
  hotkeys: {},
  hotkeysAside: {},
  newWindowSidebarZoom: 100,
  sidebarRowHeight: 25.5,
  newWindowTocZoom: 100,
  appZoom: 100,
  newWindowExploreSize: 125,
  exploreWidth: null,
  codeReadOnly: false,
  codeWrap: true,
  codeMinimap: false,
  codeOutlineSort: 'position',
  codeOutlineHidden: [],
  codeOutlineLocals: false,
  codeLanguageHelpers: false,
  goTo: DEFAULT_GO_TO,
  dailyPages: false,
  dailyPageFolder: '',
  dailyPageFormat: DEFAULT_DAILY_PAGE_FORMAT,
  dailyPageDayFolder: false,
  dailyPageOpens: 'now',
  tabSleepAfter: '30m',
  memoryReload: true,
  folderPages: DEFAULT_FOLDER_PAGES,
  workspaceSettings: {},
  workspaceLaunchers: {},
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

/** One tab as a window stores it (YAZ-3057). A copy is a second entry with the same path. */
export interface StoredTab {
  path: string
  /** The tab's display name (YAZ-2949), cleaned like a vault's (`cleanVaultName`). */
  name?: string
  /** The zoom key of the bullet the tab is zoomed into (YAZ-3646 D14, `isZoomKey`): absent = the whole page. */
  zoom?: string
  /** 0-based index of an inline Excalidraw drawing block in `path` (YAZ-6134): absent = the whole file. */
  inlineDrawing?: number
  /** On the active copy of `file` only: which of two copies of one file was on show. */
  active?: true
}

/** A zoom key as `zoom.ts` makes it (`stem:occurrence`, YAZ-3646 D14): a short base-36 hash and a count. */
export const isZoomKey = (raw: unknown): raw is string => typeof raw === 'string' && /^[0-9a-z]{1,8}:\d{1,6}$/.test(raw)

/** A valid stored inline-drawing block index (YAZ-6134): non-negative integer < 10,000. */
export const isInlineDrawingIndex = (raw: unknown): raw is number => typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < 10_000

/**
 * A window's kind (YAZ-3357 D1): `'files'` is a Files window, a window that is ONLY the sidebar — the vault
 * switcher, the lenses, the search and the tree — with no tab strip, no editor and no right panel. A click
 * in it opens the page in a full window (`FilesAction`). Absent = a full window.
 */
export type WindowKind = 'files'

/** The width of a Files window that has no source window to take the sidebar's width from (YAZ-3357 D6). */
export const FILES_WINDOW_DEFAULT_W = 280
/** The height of a Files window that has no source window (YAZ-3357 D6). */
export const FILES_WINDOW_DEFAULT_H = 800
/** How wide a Files window grows while Tabs Mission Control shows in it (YAZ-3357 D3); clamped to the screen. */
export const FILES_WINDOW_WIDE_W = 1200
/** The old Chromium zoom levels a Files window kept before YAZ-3389 D13 (−8 … 9): never a sidebar zoom percent. */
const OLD_FILES_ZOOM_LEVEL_MAX = 9
/**
 * A window's own sidebar zoom in percent (YAZ-6490), from any value: missing, not a finite number, or an old
 * Chromium level (−8 … 9) → `fallback` (default `100`); otherwise rounded and clamped to `SIDEBAR_ZOOM_MIN` … `_MAX`.
 */
export function normalizeSidebarZoom(v: unknown, fallback = 100): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) <= OLD_FILES_ZOOM_LEVEL_MAX) return fallback
  return Math.min(SIDEBAR_ZOOM_MAX, Math.max(SIDEBAR_ZOOM_MIN, Math.round(v)))
}
/**
 * The frame name of a Files window's ONE floating preview popup (YAZ-3357 D9): `window.open('about:blank', this)`.
 * Main allows exactly this name with `about:blank`, from a Files window only; every other popup is denied.
 */
export const FILES_PREVIEW_FRAME = 'yaseen-files-preview'

/** How a page opens from a Files window (YAZ-3357 D7): a click previews, a double click or Enter keeps, ⌘-click opens a background tab. */
export type FilesOpenHow = 'preview' | 'keep' | 'background'

/**
 * What a Files window asks of a full window (YAZ-3357 D2), through ONE door (`window:open-from-files`): main picks
 * the window and pushes the action to it (`link:open-from-files`), and that window runs its own callback for it.
 */
export type FilesAction =
  // `copy` (YAZ-3943 5B): a ⌘-click's background tab, a copy when the page is open; the daily page's background open has none
  | { kind: 'open'; path: string; how: FilesOpenHow; copy?: true }
  | { kind: 'history' | 'share'; path: string }
  // `page` (YAZ-4967, "Review this page"): `dir` is the page's path, and the review takes that page's cards alone
  | { kind: 'review'; dir: string; page?: true }
  | { kind: 'inbox'; root: string }
  | { kind: 'session'; id: string }

/**
 * Where a Files window's floating preview goes (YAZ-3357 D9): the popup's size, and the hovered row's top and
 * bottom in the Files window's own page coordinates. Main places it beside the window, on the row's height.
 */
export interface FilesPreviewRequest {
  width: number
  height: number
  top: number
  bottom: number
}

/**
 * One open window, saved for the next launch (GRO-2160), which brings back the ones it is asked for or
 * the ones `settings.startupWindows` names (YAZ-2589). `root` null = Welcome screen.
 *
 * Tabs (GRO-2232): `tabs` is every open file as absolute paths, de-duplicated, ordered
 * left→right; `file` doubles as the ACTIVE tab — there is no separate activeTab field.
 * Invariants: `file ∈ tabs` whenever `file` is non-null, and `tabs: []` ⇔ `file: null`
 * (the no-tabs state). Deliberately additive within `AppState.version` 1 — bumping the
 * version would make `sanitizeState` treat every existing store file as corrupt. An old
 * build's field-by-field sanitizer silently drops the unknown `tabs` key and falls back
 * to `file` (graceful downgrade); this build repairs a missing `tabs` from `file`.
 */
export interface WindowEntry {
  id: string
  root: string | null
  /**
   * Every vault this window shows (YAZ-2602 D1), in the order they were added, or the order a drag
   * of a vault row gave them (YAZ-2631 D5). `root` is the FIRST.
   * Invariants, like `tabs` / `file` (`normalizeRoots`): `roots[0] === root`, and `roots: []` ⇔
   * `root: null`. Additive within version 1: a file without it repairs from `root`, and an old build
   * drops the key and opens `root` alone.
   */
  roots: string[]
  file: string | null
  tabs: string[]
  /**
   * The tabs as the strip shows them (YAZ-3057): copies, display names and the active copy. Its paths,
   * each once and in order, are `tabs` (`normalizeTabStrip`). Absent when no tab has a copy or a name.
   * Additive within version 1: an old build drops the key and opens `tabs`.
   */
  tabStrip?: StoredTab[]
  /**
   * The window's name (YAZ-3343 D14), cleaned like a vault's (`cleanVaultName`). Absent = the automatic label
   * (the active page and "+ N more tabs", as a "Move to ▸" row). Additive within version 1: an old build drops the key.
   * A duplicate window does not copy it.
   */
  name?: string
  rightPanel: RightPanelIdentity
  /** Whether this window's sidebar is hidden (YAZ-1280); independent from every other window. */
  sidebarCollapsed: boolean
  /**
   * Which sidebar lens THIS window shows (YAZ-847; per window since YAZ-1628, `sidebarCollapsed`'s
   * rule): independent from every other window — a duplicate inherits it and then diverges — and
   * kept across a root change, being a view preference rather than vault content. A pre-1628
   * file's retired global value seeds every window that has none of its own.
   */
  sidebarLens: SidebarLens
  // No focus list (YAZ-2702 Decision 1): a vault's focus list is in the vault (`FocusConfig`), not on
  // the window. A file of an older build still holds `focusList` here; the loader does not read it
  // (Decision 4: no migration), so the next write drops the key.
  bounds: WindowBounds
  /**
   * `'files'` for a Files window (YAZ-3357 D1); absent for a full window. Additive within version 1: an old build
   * drops the key and opens a full window. A Files window is never the target of a link, a moved tab or a raise.
   * ⌘⇧N, "Move to new window" and the tab board's "New window" never copy it.
   */
  kind?: WindowKind
  /**
   * This window's own sidebar zoom in percent (50–200, YAZ-6490): applies to both full windows and Files windows.
   * Only the sidebar's lists grow; the header, tab row, footer, menus and pages keep their size.
   */
  zoom?: number
  /** This window's own Explore Search size in percent (`APP_ZOOM_STEPS`, default 125; YAZ-6490). */
  exploreSize?: number
  /** This window's own Table of Contents zoom in percent (50–200, default 100; YAZ-6490). */
  tocZoom?: number
  /** This window's own sidebar width in CSS px, within [SIDEBAR_MIN_W, SIDEBAR_MAX_W] (default SIDEBAR_DEFAULT_W; YAZ-6490). */
  sidebarWidth?: number
}

/** How much a page is used (YAZ-2663 D2): `score` is what its uses were worth at `last`, the time (ms) it last came on show. */
export interface OpenStat {
  score: number
  last: number
}
/** A vault's open history keeps this many pages at most (YAZ-2663 R4). */
export const MAX_OPENS = 100
/** A score is worth half after this long with no use (YAZ-2663 D2): 14 days. */
export const OPEN_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000

/** Pure: what a score is worth at `now` (YAZ-2663 D2) — half for each OPEN_HALF_LIFE_MS since the last use. A clock that went back takes nothing off. */
export function openScore(stat: OpenStat, now: number): number {
  return stat.score * 0.5 ** (Math.max(0, now - stat.last) / OPEN_HALF_LIFE_MS)
}

/**
 * Pure: `opens` with one more use of `file` at `now` (YAZ-2663 D2) — on what its score is worth now.
 * Past MAX_OPENS the pages whose scores are worth the least now go; the page just used stays, so
 * "Recent" never misses it.
 */
export function addOpen(opens: Record<string, OpenStat>, file: string, now: number): Record<string, OpenStat> {
  const prev = opens[file]
  const next = { ...opens, [file]: { score: (prev === undefined ? 0 : openScore(prev, now)) + 1, last: now } }
  const over = Object.keys(next).length - MAX_OPENS
  if (over <= 0) return next
  const least = Object.keys(next).filter((path) => path !== file).sort((a, b) => openScore(next[a], now) - openScore(next[b], now))
  for (const path of least.slice(0, over)) delete next[path]
  return next
}

/** A vault's save log keeps this many files at most (YAZ-3235 D1): the oldest saves go. */
export const MAX_EDITS = 500
/** A vault's "Recently closed" list keeps this many pages at most (YAZ-3487 D9): the oldest go. */
export const MAX_CLOSED = 50

/** Pure: `closed` with each of `files` closed at `now` (YAZ-3487 D9). Past MAX_CLOSED the oldest go. */
export function addClosed(closed: Readonly<Record<string, number>>, files: readonly string[], now: number): Record<string, number> {
  const next = { ...closed }
  for (const file of files) next[file] = now
  return Object.fromEntries(Object.entries(next).sort((a, b) => b[1] - a[1]).slice(0, MAX_CLOSED))
}

/** A save this soon after the last logged save of the same file is not logged again (YAZ-3235 D1): one commit a minute while you type. */
export const EDIT_GAP_MS = 60_000

/**
 * Pure: `edits` with `file` saved at `now` (YAZ-3235 D1); null when its last logged save is under
 * EDIT_GAP_MS old, so the caller commits nothing. A clock that went back logs the save. Past
 * MAX_EDITS the oldest saves of the OTHER files go: the file just saved stays.
 */
export function addEdit(edits: Readonly<Record<string, number>>, file: string, now: number): Record<string, number> | null {
  const last = edits[file]
  if (last !== undefined && now >= last && now - last < EDIT_GAP_MS) return null
  const next = { ...edits, [file]: now }
  const over = Object.keys(next).length - MAX_EDITS
  if (over > 0) for (const path of Object.keys(next).filter((p) => p !== file).sort((a, b) => next[a] - next[b]).slice(0, over)) delete next[path]
  return next
}

/** One batched edit entry for `addEdits` / `store.addEdits` (YAZ-6501). */
export interface EditEntry {
  file: string
  at: number
}

/**
 * Pure: `edits` with a batch of `entries` applied at once (YAZ-6501); null when nothing changes.
 * Preserves `EDIT_GAP_MS` (60s) and caps at `MAX_EDITS` (500) newest-first. With `onlyNewer: true`
 * (cold-start diffs and watcher echoes), an existing entry is never overwritten by an older or
 * equal timestamp, and a newer timestamp within `EDIT_GAP_MS` is skipped.
 */
export function addEdits(
  edits: Readonly<Record<string, number>>,
  entries: readonly EditEntry[],
  opts?: { onlyNewer?: boolean },
): Record<string, number> | null {
  if (entries.length === 0) return null
  const merged = new Map<string, number>()
  for (const { file, at } of entries) {
    if (!Number.isFinite(at)) continue
    const prev = merged.get(file)
    if (prev === undefined || at > prev) merged.set(file, at)
  }
  const next: Record<string, number> = { ...edits }
  let applied = false
  for (const [file, at] of merged) {
    const last = edits[file]
    if (opts?.onlyNewer === true) {
      if (last !== undefined && (at <= last || at - last < EDIT_GAP_MS)) continue
    } else {
      if (last !== undefined && at >= last && at - last < EDIT_GAP_MS) continue
    }
    next[file] = at
    applied = true
  }
  if (!applied) return null
  const pairs = Object.entries(next)
  if (pairs.length <= MAX_EDITS) return next
  const kept = Object.fromEntries(pairs.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_EDITS))
  const keptKeys = Object.keys(kept)
  if (keptKeys.length === Object.keys(edits).length && keptKeys.every((k) => kept[k] === edits[k])) return null
  return kept
}

/**
 * View state that only means something inside that folder (the retired localStorage mdapp.expanded / lastFile / folds).
 * `expanded` is a SESSION list (YAZ-1642): shared by every window on the
 * vault through the main-owned store, never written to disk and never restored — a launch starts
 * the tree collapsed. The other fields persist.
 */
export interface FolderState {
  expanded: string[]
  lastFile: string | null
  /** file → collapsed outline fold keys (max MAX_FOLD_KEYS_PER_FILE). Never written to the markdown. */
  folds: Record<string, string[]>
  /** `<pagePath>::<viewName>` → collapsed group keys (max MAX_COLLAPSED_GROUP_KEYS). Session chrome, never written to the page's own card (GRO-2137). */
  baseGroups: Record<string, string[]>
  /** The open history (YAZ-2663 D1): page → how much it is used, and when it was last on show (max MAX_OPENS). The main process alone adds a use (`upsertWindow`). Persisted, per machine. */
  opens: Record<string, OpenStat>
  /** The save log (YAZ-3235 D1): file → when the app last saved it, ms (max MAX_EDITS). The main process alone adds a save, in the save doors; a pull never writes it. Persisted, per machine. Additive: a file without it loads as `{}`. */
  edits: Record<string, number>
  /** The pages you closed (YAZ-3487 D9, "Recently closed"): file → when, ms (max MAX_CLOSED). The main process alone adds one (`addClosed`). Persisted, per machine. Additive: a file without it loads as `{}`. */
  closed: Record<string, number>
  /** file → what its table of contents is built from (YAZ-2700 D14), for the pages where the reader chose. A page on Auto has NO entry. Keyed by page, as `folds` is. Never written to the markdown. Additive: a file without it loads as `{}`. */
  tocSources: Record<string, TocSource>
  /** file → the folded rows of its table of contents (YAZ-3939 D1): `tocFoldKeys` keys, max MAX_FOLD_KEYS_PER_FILE. Keyed by page, as `folds` is. Never written to the markdown. Additive: a file without it loads as `{}`. */
  tocFolds: Record<string, string[]>
  /** Legacy (YAZ-2709 D2, until YAZ-4094 G4): file → a page's "Section indent" switch. The switch is now IN the page (`section-indent`, `shared/pageSwitches.ts`); `movePageSwitches.ts` moves each entry there once and nothing writes this list again. Only the move reads it: no rename or delete in the store follows it. A later release removes the field, once every Mac has run the move (YAZ-4111). Additive: a file without it loads as `{}`. */
  sectionIndents: Record<string, boolean>
  /** file → a CODE file's "Table of contents" switch (YAZ-2950, YAZ-3506), for the files where the reader used it. A file with NO entry follows Settings › "Table of contents default". `true` and `false` are both kept. Keyed by page. A page's switch is IN the page since YAZ-4094 G4 (`toc`); `movePageSwitches.ts` moves the old page entries there once. Additive: a file without it loads as `{}`. */
  tocSwitches: Record<string, boolean>
  /** The vault's display name (YAZ-1974 D3) when this bucket's root is a vault; null = its folder name. Persisted, per machine. */
  name: string | null
  /** The vault's number, 1–9 (YAZ-2555 D2): ⌘<key> goes to it; null = none. One vault per number. Persisted, per machine. */
  key: number | null
  /**
   * "A folder of <vault>" (YAZ-4922 🔒 D3): this bucket's path is a FOLDER of the vault `in`, opened in a window of its
   * own (`placeVault`). Its windows show the folder, and their IDs, links, sync and `.yaseendocs` are the vault's.
   * Absent (or null) for a vault. Persisted, per machine. Additive within version 1: an old build drops the key.
   */
  in?: string | null
  /**
   * "Up next a day" (YAZ-5028): the card IDs of this vault whose Up next mark an answer took off on local day `day`
   * (`YYYY-M-D`), so the day's places hold over an Inbox closed and the app restarted. The card line keeps no trace of
   * the mark, so this Mac keeps it; another Mac does not see it. Persisted, per machine. Additive: absent = none.
   */
  upNext?: UpNextTaken
  /**
   * "Add more for today" (YAZ-5042): how many new cards and Up next cards the Inbox added past the Settings numbers on
   * local day `day` (`YYYY-M-D`). The Settings numbers never change; an added number of another day is none (it resets
   * at midnight). Persisted, per machine; another Mac does not see it. Additive: absent = none.
   */
  added?: CardsAdded
  /**
   * Legacy single macOS Vault App launcher metadata (YAZ-5967, YAZ-6374): retained for read compatibility.
   * Canonical storage is `launchers` (YAZ-6681); use `vaultLaunchersOf(folder)` to read.
   */
  launcher?: VaultLauncherInfo
  /**
   * Canonical list of macOS Vault Apps installed for this vault (YAZ-6681).
   * Persisted, per machine; additive (old builds ignore it). Absent = no apps.
   */
  launchers?: VaultLauncherInfo[]
  /**
   * Per-vault "Show last updated" switches by sidebar tab (YAZ-6529). Persisted per machine in `yaseendocs.json`,
   * so read-only vaults keep their own switches without writing to disk inside the vault. Absent = fall back to `settings.rowDates`.
   */
  rowDates?: RowDates
  /** Last remembered window bounds for this vault (YAZ-6625 #3). Persisted per machine; clamped on restore. */
  lastBounds?: WindowBounds
}

/** Optional view opened when launching a vault via its macOS `.app` launcher (YAZ-5967). */
export type VaultLauncherTarget = 'normal' | 'inbox' | 'today'

/** Optional sidebar start view applied when a fresh Vault App or Workspace App window opens (YAZ-6682). */
export interface VaultAppSidebarStart {
  tab: SidebarLens
  folderKind?: 'collection' | 'disk'
  folderId?: string
  folderPath?: string
  /** Optional display name for collection or workspace-qualified folders in settings badges. */
  folderName?: string
  /** Optional vault root for multi-root Workspace App disk folders. */
  folderRoot?: string
  onlyFolder?: boolean
}

/** Pure (the store and the bridge): a valid `VaultAppSidebarStart`, or null (YAZ-6682). */
export function cleanVaultAppSidebarStart(raw: unknown): VaultAppSidebarStart | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (!isSidebarLens(r.tab)) return null
  const out: VaultAppSidebarStart = { tab: r.tab }
  if (r.folderKind === 'collection' || r.folderKind === 'disk') {
    out.folderKind = r.folderKind
  }
  if (typeof r.folderId === 'string') {
    const id = r.folderId.trim()
    if (id.length > 0 && id.length <= 200 && !id.includes('\0')) {
      out.folderId = id
    }
  }
  if (typeof r.folderPath === 'string') {
    const fp = r.folderPath.trim()
    if (
      fp.length > 0 &&
      !fp.startsWith('/') &&
      !fp.startsWith('\\') &&
      !fp.includes('\0') &&
      !fp.split(/[\\/]/).includes('..')
    ) {
      out.folderPath = fp
    }
  }
  if (typeof r.folderName === 'string') {
    const fn = r.folderName.trim()
    if (fn.length > 0 && fn.length <= 200 && !fn.includes('\0')) {
      out.folderName = fn
    }
  }
  if (typeof r.folderRoot === 'string') {
    const fr = stripSlash(r.folderRoot.trim())
    if (fr.length > 0 && fr.length <= 1024 && !fr.includes('\0')) {
      out.folderRoot = fr
    }
  }
  if (typeof r.onlyFolder === 'boolean') {
    out.onlyFolder = r.onlyFolder
  }
  return out
}

/** Badge icon recipe saved alongside a vault launcher so the editor can prefill on edit and sync to Mobile/other Macs (YAZ-5967, YAZ-6560). */
export interface VaultLauncherBadge {
  kind: 'emoji' | 'letters' | 'material'
  value: string
  color: string
  /** Optional compact SVG `<path d="...">` strings extracted at save time for `material` icons so Mobile renders crisp vector icons with zero bundle weight. */
  svgPaths?: string[]
  /** Optional SVG `viewBox` for `svgPaths` (defaults to `'0 0 16 16'` when omitted). */
  svgViewBox?: string
}

/** Per-Mac metadata for a vault's `.app` launcher (YAZ-5967, YAZ-6374, YAZ-6681, YAZ-6682). */
export interface VaultLauncherInfo {
  /** Stable per-vault app id (`'default'` for primary/migrated app, 8-char hex for extra apps; YAZ-6681). */
  id?: string
  name: string
  appPath: string
  iconPath: string
  target?: VaultLauncherTarget
  badge?: VaultLauncherBadge
  /** Optional sidebar start view applied when a fresh app window opens (YAZ-6682). */
  sidebarStart?: VaultAppSidebarStart
  /** Independent remembered window bounds for this app (YAZ-6681). */
  lastBounds?: WindowBounds
}

/** Pure helper: canonical list of Vault Apps for a folder, with legacy `launcher` fallback (YAZ-6681). */
export function vaultLaunchersOf(folder: Pick<FolderState, 'launcher' | 'launchers'> | undefined): VaultLauncherInfo[] {
  if (folder === undefined) return []
  if (Array.isArray(folder.launchers) && folder.launchers.length > 0) return folder.launchers
  if (folder.launcher !== undefined) return [folder.launcher]
  return []
}

/** Compact summary of an installed Vault App for menus and lists (YAZ-6681). */
export interface VaultAppSummary {
  id: string
  name: string
  target?: VaultLauncherTarget
  sidebarStart?: VaultAppSidebarStart
}

/** Status returned by `vaultLauncher.status` and `vaultLauncher.create` (YAZ-6374, YAZ-6560, YAZ-6681). */
export interface VaultLauncherStatus {
  supported: boolean
  launcher: VaultLauncherInfo | null
  exists: boolean
  iconDataUrl: string | null
  /** All installed Vault Apps for this vault with existence and icon data (YAZ-6681). */
  launchers?: Array<{ launcher: VaultLauncherInfo; exists: boolean; iconDataUrl: string | null }>
  /** Portable launcher preset synced from `.yaseendocs/settings.json` (vault) or `SettingsState.workspaceLaunchers` (workspace), when present. */
  synced?: VaultLauncherPreset | null
  /** Preview data URL for `synced` (SVG for badge presets, PNG for custom `.yaseendocs/vault-icon.png`). */
  syncedIconDataUrl?: string | null
  /** All portable synced Vault Apps from `<vault>/.yaseendocs/settings.json` (YAZ-6743). */
  syncedApps?: Array<{ preset: VaultLauncherPreset; iconDataUrl: string | null }>
}

/** Request payload for `vaultLauncher.create` (YAZ-6374, YAZ-6681, YAZ-6682). */
export interface CreateVaultLauncherRequest {
  root: string
  /** Target app id to update (`'default'` or existing id); absent creates a new app (or `'default'` when none exist). */
  appId?: string
  name: string
  pngBase64: string
  target?: VaultLauncherTarget
  badge?: VaultLauncherBadge
  sidebarStart?: VaultAppSidebarStart
}

/** Request payload for `vaultLauncher.createWorkspace` (YAZ-6682). */
export interface CreateWorkspaceLauncherRequest {
  workspaceId: string
  name: string
  pngBase64: string
  badge?: VaultLauncherBadge
  sidebarStart?: VaultAppSidebarStart
}

/** Entry returned by `vaultLauncher.listAll` for the All Launchers manager (YAZ-6447, YAZ-6681, YAZ-6682). */
export interface LauncherListItem {
  kind: 'vault' | 'workspace' | 'orphan'
  /** Vault root path (for vault), workspace id (for workspace), or appPath (for orphan). */
  id: string
  /** Per-vault app id for `kind === 'vault'` (`'default'` or 8-char hex; YAZ-6681). */
  appId?: string
  name: string
  appPath: string
  exists: boolean
  iconDataUrl: string | null
  /** Display name of the target vault/workspace, or parsed vault/workspace label for orphans. */
  targetName: string
  target?: VaultLauncherTarget
  sidebarStart?: VaultAppSidebarStart
  /** Raw `YaseenDocsVaultPath` for orphan inspection. */
  vaultPath?: string
}

const VAULT_LAUNCHER_TARGETS = ['normal', 'inbox', 'today'] as const
const VAULT_LAUNCHER_ID_RE = /^[a-z0-9_-]{1,64}$/i

/** Pure (the store and the bridge): a valid `VaultLauncherInfo`, or null. */
export function cleanVaultLauncher(raw: unknown): VaultLauncherInfo | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const name = cleanVaultName(r.name)
  if (name === null) return null
  if (typeof r.appPath !== 'string' || !r.appPath.startsWith('/') || r.appPath.includes('\0')) return null
  if (typeof r.iconPath !== 'string' || !r.iconPath.startsWith('/') || r.iconPath.includes('\0')) return null
  const out: VaultLauncherInfo = {
    name,
    appPath: r.appPath,
    iconPath: r.iconPath,
  }
  if (typeof r.id === 'string') {
    const id = r.id.trim()
    if (VAULT_LAUNCHER_ID_RE.test(id)) out.id = id
  }
  if (typeof r.target === 'string' && (VAULT_LAUNCHER_TARGETS as readonly string[]).includes(r.target)) {
    out.target = r.target as VaultLauncherTarget
  }
  const badge = sanitizeVaultLauncherBadge(r.badge)
  if (badge !== undefined) out.badge = badge
  const sidebarStart = cleanVaultAppSidebarStart(r.sidebarStart)
  if (sidebarStart !== null) out.sidebarStart = sidebarStart
  if (typeof r.lastBounds === 'object' && r.lastBounds !== null && !Array.isArray(r.lastBounds)) {
    const b = r.lastBounds as Record<string, unknown>
    if (
      typeof b.x === 'number' && Number.isFinite(b.x) &&
      typeof b.y === 'number' && Number.isFinite(b.y) &&
      typeof b.width === 'number' && Number.isFinite(b.width) && b.width > 0 &&
      typeof b.height === 'number' && Number.isFinite(b.height) && b.height > 0
    ) {
      out.lastBounds = { x: b.x, y: b.y, width: b.width, height: b.height }
    }
  }
  return out
}

/** The Up next marks an answer took off on one day (YAZ-5028): at most `MAX_UP_NEXT_TAKEN` card IDs. */
export interface UpNextTaken {
  day: string
  cards: string[]
}

export const MAX_UP_NEXT_TAKEN = 1000

/** Pure (the store and the bridge): a valid `UpNextTaken`, or null — a day of `YYYY-M-D`, the string IDs kept once, cut at the limit. */
export function cleanUpNextTaken(raw: unknown): UpNextTaken | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const { day, cards } = raw as { day?: unknown; cards?: unknown }
  if (typeof day !== 'string' || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(day) || !Array.isArray(cards)) return null
  const ids = [...new Set(cards.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200))]
  return { day, cards: ids.slice(0, MAX_UP_NEXT_TAKEN) }
}

/** The numbers the Inbox added for one day (YAZ-5042): whole numbers, 0 to `MAX_CARDS_ADDED`. */
export interface CardsAdded {
  day: string
  newCards: number
  upNext: number
}

export const MAX_CARDS_ADDED = 100_000

/** Pure (the store and the bridge): a valid `CardsAdded`, or null — a day of `YYYY-M-D` and two whole numbers in range. */
export function cleanCardsAdded(raw: unknown): CardsAdded | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const { day, newCards, upNext } = raw as { day?: unknown; newCards?: unknown; upNext?: unknown }
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_CARDS_ADDED
  if (typeof day !== 'string' || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(day) || !whole(newCards) || !whole(upNext)) return null
  return { day, newCards, upNext }
}

/** Pure (the store and the bridge): a valid `RowDates`, or null — one boolean for every `SORT_MENU_TABS` tab, plus optional boolean `recents` (YAZ-6529, YAZ-6537). */
export function cleanRowDates(raw: unknown): RowDates | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (!SORT_MENU_TABS.every((tab) => typeof r[tab] === 'boolean')) return null
  if (r.recents !== undefined && typeof r.recents !== 'boolean') return null
  return { files: r.files as boolean, focus: r.focus as boolean, favorites: r.favorites as boolean, search: r.search as boolean, ...(r.recents !== undefined && { recents: r.recents }) }
}

/** What `state.setFolder` may merge into a bucket — every other field has its own targeted mutator. */
export type FolderPatch = Partial<Pick<FolderState, 'expanded' | 'lastFile' | 'name' | 'key' | 'in' | 'upNext' | 'added' | 'rowDates'>> & {
  launcher?: VaultLauncherInfo | null
}

/** Pure: `folders` with `key` taken from the vault that has it (YAZ-2555 D2: one vault per number) — shared by the client cache and the main store. */
export function freeVaultKey(folders: Record<string, FolderState>, key: number): Record<string, FolderState> {
  return Object.fromEntries(Object.entries(folders).map(([root, folder]) => [root, folder.key === key ? { ...folder, key: null } : folder]))
}

/** The app keeps this many saved sets of vaults at most (YAZ-2602 R12): a save under a new name past it is refused. */
export const MAX_VAULT_SETS = 20

/**
 * A saved set of vaults (YAZ-2602 D8). The user reads "workspace"; the code says `VaultSet`, because
 * `workspace` already names the tabs code. Saved by hand from a window that shows two or more vaults,
 * and a COPY: a later change to that window's vaults does not change it (S69).
 */
export interface VaultSet {
  id: string
  /** Its name, cleaned like a vault's display name (`cleanVaultName`). One set per name: a save under the same name replaces (S63). */
  name: string
  /** Its vaults in the saved order, trailing slash off, each once: two at least, MAX_WINDOW_ROOTS at most. */
  roots: string[]
  /** When it was last saved or opened (ms); 0 = not known. */
  lastUsed: number
  /** Per-Mac macOS `.app` launcher metadata for this workspace. Absent = no launcher. */
  launcher?: VaultLauncherInfo
  /** Last remembered window bounds for this workspace (YAZ-6625 #3). Persisted per machine; clamped on restore. */
  lastBounds?: WindowBounds
}

/** What `window.openSet` answers (YAZ-2602 S66): `missing` is the set's vaults whose folder is gone, as absolute paths; `opened: false` = none is left, and no window opened. */
export interface OpenSetResult {
  opened: boolean
  missing: string[]
}

/** The app keeps this many sessions at most (YAZ-3147 D2): a save of a new session past it is refused. */
export const MAX_SESSIONS = 30
/** A session keeps this many tabs at most (YAZ-3147 D2): a save keeps the first ones. */
export const MAX_SESSION_TABS = 40

/**
 * A session (YAZ-3147 D1): a named, saved COPY of a window's tabs. It changes only when it is saved
 * again ("Update with open tabs"); it never follows the tabs live. Per machine, in the app state.
 */
export interface Session {
  id: string
  /** Its name, cleaned like a vault's display name (`cleanVaultName`). Two sessions can have one name (S10). */
  name: string
  /** Its tabs left→right, as a window stores them (YAZ-3057): copies, display names and the active mark. MAX_SESSION_TABS at most. */
  tabs: StoredTab[]
  /** The vaults that hold its tabs, in the window's order: each once, trailing slash off. A vault with no tab left is not kept. */
  roots: string[]
  /** When it was last saved or restored (ms); 0 = not known. */
  lastUsed: number
}

/**
 * What `window.restoreSession` answers (YAZ-3147 D3): the session's tabs whose file exists, in the saved
 * order; its vaults whose folder exists; and `missing`, ONE path for each tab whose file is gone (a copy
 * counts again), so its length is the number of tabs that did not pass the file check.
 */
export interface RestoreSessionResult {
  tabs: StoredTab[]
  roots: string[]
  missing: string[]
}

/**
 * The whole persisted app state — one user-global JSON file, owned by the main process
 * (`~/Library/Application Support/Yaseen Docs/yaseendocs.json`). Settings are global so
 * they apply to every folder and travel to another machine by copying this one file.
 */
export interface AppState {
  version: 1
  settings: SettingsState
  /** Most-recent first, max 10, de-duplicated. */
  recents: RecentRoots
  windows: WindowEntry[]
  folders: Record<string, FolderState>
  /**
   * Saved sets of vaults (YAZ-2602 D8), last used first, max MAX_VAULT_SETS. Per machine. Additive
   * within version 1, like `WindowEntry.roots`: a file without it loads as `[]`, and an old build drops the key.
   */
  vaultSets: VaultSet[]
  /** The Favorites tab's order ACROSS vaults (YAZ-2631 D1): absolute paths, MAX_FAVORITES_ORDER at most. Per machine. A file without it loads as `[]`. */
  favoritesOrder: string[]
  /**
   * The Focus tab's order ACROSS vaults (YAZ-2702 Decision 3), by the rule of `favoritesOrder`: it
   * says which VAULT has each place of the flat list, and each vault's own focus file (`FocusConfig`)
   * gives the order inside that vault. Absolute paths, MAX_FAVORITES_ORDER at most. Per machine: the
   * mix of two vaults does not travel, the order inside each vault does. A file without it loads as `[]`.
   */
  focusOrder: string[]
  /**
   * The saved sessions (YAZ-3147 D2), last used first, MAX_SESSIONS at most. Per machine: never in a
   * vault, so they do not sync. Additive within version 1, like `vaultSets`: a file without it loads as `[]`, and an old build drops the key.
   */
  sessions: Session[]
  /**
   * The settings folder (YAZ-3276 D2): an absolute path, or null for the default — `settings` above, on
   * this Mac only. Per machine: the pointer never goes into the folder. `settings` stays the copy that a
   * missing folder falls back on (D5). Additive within version 1: an old build drops the key.
   */
  settingsFolder: string | null
  /**
   * The pictures folders OUTSIDE a vault that the user picked in the folder window (YAZ-3943 demo round 3), absolute. A
   * board's block may name any folder, and the app reads pictures from it, but WRITES to an outside folder only when it
   * is here (`fs/picturesFolders.ts`): a board file from someone else never makes the app write to an arbitrary place.
   * Per machine, not in Settings; additive within version 1: an old build drops the key.
   */
  approvedPictureFolders: string[]
  /** The time of the settings this Mac has now (YAZ-3276 D3): its own last change of a field that travels, or the `savedAt` of the folder file it took. 0 = none. */
  settingsSavedAt: number
  /**
   * The tab board's canvas (YAZ-3343 D1): the "Show all windows" switch and the cards the user moved. Per machine.
   * Additive within version 1: a file without it loads the default, and an old build drops the key.
   */
  tabCanvas: TabCanvasState
  /**
   * The card course (YAZ-5120): the place, the finished chapters, the offers' flags, Mute and Speed. Per machine
   * (`shared/courseState.ts`). Additive within version 1: a file without it loads the default, and an old build drops the key.
   */
  course: CourseState
  /**
   * The vault settings move (YAZ-5491 and the rows after it; scoping section 6): for each vault root, the
   * `.yaseendocs/` files (or `<file>#<part>`) this Mac has seeded from its app values, or found there. One that is in the
   * list is never seeded again, so one a person deleted on purpose does not come back. Per machine. Absent is none; an old build drops the key.
   */
  seededVaultConfig?: Record<string, string[]>
}

/** At most this many moved cards are kept (YAZ-3343 D1), last moved first: about 60 KB of the state file. */
export const MAX_CANVAS_CARDS = 500
/** At most this many stored window frames (YAZ-3343 D16: an empty frame drags freely too). */
export const MAX_CANVAS_FRAMES = 100

/** Where a window's frame stands on the board's 'window' layout (YAZ-3343): its label row's top-left, in world px. */
export interface CanvasFrame {
  win: string
  x: number
  y: number
}

/**
 * A tab of a window, named without its tab id (ids never reach storage, YAZ-2940 D1): its path, and which copy
 * of that path it is in the window's strip — 0 for the first tab of the path, 1 for its first copy (YAZ-3057).
 */
export interface TabRef {
  path: string
  copy: number
}

/**
 * A tab action ANOTHER window's board asks of this window's tab (YAZ-3343 D31: one card menu for every card):
 * the owner runs it itself. `show-in-sidebar` also raises the owner.
 */
export type TabAction = { kind: 'duplicate' } | { kind: 'set-name'; name: string | null } | { kind: 'show-in-sidebar' }

/** The two layouts of the board (YAZ-3343 D8): this window in folder groups, or every window in its own frame. */
export type CanvasLayout = 'folder' | 'window'

/** A card the user moved on the tab board (YAZ-3343 D1). A card that is not stored stands in its group. */
export interface CanvasCard extends TabRef {
  /** The id of the window that has the tab (`WindowEntry.id`). */
  win: string
  /** The layout the card was moved in: each layout keeps its own places. */
  by: CanvasLayout
  /** World coordinates of the card's top-left corner, in px at zoom 1. */
  x: number
  y: number
}

export interface TabCanvasState {
  /** "Show all windows" (YAZ-3343 D8): on, the board shows every window, each in its own frame. */
  allWindows: boolean
  /** "Snap to grid" (YAZ-3343 D26): a dropped card goes to the nearest free cell of its frame's own grid. On by default. */
  snap: boolean
  /** The moved cards, last moved first, MAX_CANVAS_CARDS at most. One entry per (win, path, copy, by). */
  cards: CanvasCard[]
  /**
   * The frames the user (or the board) placed, 'window' layout only (YAZ-3343 D16): an EMPTY frame stands here and
   * drags freely; the first cards that arrive take its first cells. One per window, MAX_CANVAS_FRAMES at most. The
   * store's sanitizer gives a file from before it none; an old build drops the key.
   */
  frames: CanvasFrame[]
}

/** One change to the canvas (YAZ-3343 D1), sent on a drop or a switch — never on each pointer move. */
export interface TabCanvasPatch {
  allWindows?: boolean
  snap?: boolean
  /** Frames to store, each replacing that window's (YAZ-3343); `forgetFrames` drops them by window id. */
  setFrames?: CanvasFrame[]
  forgetFrames?: string[]
  /** Cards to store: each replaces the entry with the same (win, path, copy, by). */
  set?: CanvasCard[]
  /** Cards to forget ("Tidy up", D9): the entries with these (win, path, copy, by) go. */
  forget?: Array<TabRef & { win: string; by: CanvasLayout }>
}

/** "Show all windows" is ON by default (YAZ-3343 D19): a stored `false` stays off. */
export function defaultTabCanvas(): TabCanvasState {
  return { allWindows: true, snap: true, cards: [], frames: [] }
}

/** A card's key on the tab board (YAZ-3343 D1): (win, path, copy, by). One stored card per key. A path holds no NUL, so the joined string cannot collide. */
export const canvasCardKey = (c: TabRef & { win: string; by: CanvasLayout }): string => `${c.win}\0${c.path}\0${c.copy}\0${c.by}`

/**
 * One canvas patch over a canvas (YAZ-3343 D1), the ONE rule of main's store and the renderer's cache: `allWindows`
 * sets the switch; each card of `set` replaces the card with its key and goes to the front, the first of `set`
 * frontmost (a key twice in `set`: the first wins); `forget` drops cards by key. A card of a window that `windows`
 * lacks is not stored: that window is gone, and its card would be an orphan. The list is cut at MAX_CANVAS_CARDS.
 * Answers `canvas` ITSELF when nothing changes, so a caller can skip a commit by identity.
 */
export function applyTabCanvasPatch(canvas: TabCanvasState, patch: TabCanvasPatch, windows: ReadonlySet<string>): TabCanvasState {
  const seen = new Set<string>()
  const set = (patch.set ?? []).filter((c) => {
    const key = canvasCardKey(c)
    if (!windows.has(c.win) || seen.has(key)) return false
    seen.add(key)
    return true
  })
  for (const c of patch.forget ?? []) seen.add(canvasCardKey(c))
  const cards = [...set, ...canvas.cards.filter((c) => !seen.has(canvasCardKey(c)))].slice(0, MAX_CANVAS_CARDS)
  const allWindows = patch.allWindows ?? canvas.allWindows
  const snap = patch.snap ?? canvas.snap
  // The frames by the same rule, keyed by window (YAZ-3343): set first, then forget, a window the state lacks dropped.
  const held = canvas.frames
  const framesSeen = new Set<string>()
  const setFrames = (patch.setFrames ?? []).filter((f) => {
    if (!windows.has(f.win) || framesSeen.has(f.win)) return false
    framesSeen.add(f.win)
    return true
  })
  for (const win of patch.forgetFrames ?? []) framesSeen.add(win)
  const frames = [...setFrames, ...held.filter((f) => !framesSeen.has(f.win))].slice(0, MAX_CANVAS_FRAMES)
  const next = { allWindows, snap, cards, frames }
  return sameTabCanvas(next, canvas) ? canvas : next
}

/** Two canvases that store the same switches, the same cards and the same frames, in the same order (YAZ-3343 D1). */
export function sameTabCanvas(a: TabCanvasState, b: TabCanvasState): boolean {
  return a.allWindows === b.allWindows && a.snap === b.snap && a.cards.length === b.cards.length && a.frames.length === b.frames.length
    && a.cards.every((c, i) => canvasCardKey(c) === canvasCardKey(b.cards[i]) && c.x === b.cards[i].x && c.y === b.cards[i].y)
    && a.frames.every((f, i) => f.win === b.frames[i].win && f.x === b.frames[i].x && f.y === b.frames[i].y)
}

/** A fresh default state (a factory, so no caller can mutate a shared constant). */
export function defaultAppState(): AppState {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, recents: [], windows: [], folders: {}, vaultSets: [], favoritesOrder: [], focusOrder: [], sessions: [], settingsFolder: null, approvedPictureFolders: [], settingsSavedAt: 0, tabCanvas: defaultTabCanvas(), course: defaultCourseState() }
}

export function defaultFolderState(): FolderState {
  return { expanded: [], lastFile: null, folds: {}, baseGroups: {}, opens: {}, edits: {}, closed: {}, tocSources: {}, tocFolds: {}, sectionIndents: {}, tocSwitches: {}, name: null, key: null }
}

/** One vault as the app lists it (YAZ-2556 D2): a row of the ⌘O panel, and of `yaseendocs vaults`. */
export interface VaultEntry {
  path: string
  /** Its display name (YAZ-1974 D3), else its folder name. */
  name: string
  /** Its number, 1–9, or null (YAZ-2555 D2). */
  key: number | null
  /** A window is on it. */
  open: boolean
  /** When it was last used (ms): its time in the recents, or null for a vault that is not among them. */
  lastUsed: number | null
}

/**
 * Every vault the app knows (YAZ-2556 D2), the rows and the order of YAZ-2555 A1: the recents, last
 * used first, then the open vaults and the numbered ones (in number order) that are not among them.
 * ONE list for the ⌘O panel and for `yaseendocs vaults`, so the two cannot disagree.
 */
export function listVaults(state: { recents: Readonly<RecentRoots>; windows: readonly { roots: readonly string[] }[]; folders: Readonly<Record<string, FolderState>> }): VaultEntry[] {
  const open = openVaultRoots(state.windows)
  const recents = new Map(state.recents.map((r) => [r.path, r.lastOpened]))
  // The app's own vault (the card skill, YAZ-5108) is no vault of the person: never a row, whatever a list holds.
  return [...new Set([...recents.keys(), ...open, ...keyedVaults(state.folders).map((v) => v.path)])].filter((path) => !isAppVault(path)).map((path) => {
    const folder = state.folders[path]
    return { path, name: placeName(state.folders, path), key: folder?.key ?? null, open: open.includes(path), lastUsed: recents.get(path) ?? null }
  })
}

// ---------- Vault-local config (`<root>/.yaseendocs/`, Desktop J — GRO-2188) ----------

/**
 * The `.obsidian/`-style dotfolder that travels with a vault, and THE one definition of its name
 * (YAZ-861): main joins paths under it.
 */
export const VAULT_CONFIG_DIR = '.yaseendocs'

/**
 * A folder's own settings, `<folder>/.folder.md`: frontmatter only (YAZ-2290 D1). The one dot-entry
 * the index and the watcher see (D8); the Files tree never lists it.
 */
export const FOLDER_SETTINGS_FILE = '.folder.md'

/** The settings file of the folder at `dir`. */
export const folderSettingsPath = (dir: string): string => `${dir}/${FOLDER_SETTINGS_FILE}`

/** Whether `folder` is `ancestor` or under it. Both absolute, or both as the index names folders: root-relative, '' the root, which holds every folder. */
export const inFolder = (folder: string, ancestor: string): boolean => ancestor === '' || folder === ancestor || folder.startsWith(`${ancestor}/`)

/** Whether `path` is a folder's settings file, either separator. */
export const isFolderSettingsPath = (path: string): boolean => path.split(/[\\/]/).at(-1) === FOLDER_SETTINGS_FILE

/**
 * Pushed to every window after a config file under `<root>/.yaseendocs/` changes — an own
 * `vaultConfig.write` or an external edit (sync tools). Renderers filter by their own root,
 * the same posture as `state:changed`, and re-read the named file.
 */
export interface VaultConfigChange {
  root: string
  /** Config file name inside `.yaseendocs/`, e.g. `properties.json`. */
  name: string
}

// ---------- GitHub sync (`<root>/.yaseendocs/github.json` — YAZ-1081) ----------

/**
 * The per-vault sync switch (YAZ-1081 D4), stored as `<root>/.yaseendocs/github.json` so it
 * travels with the folder like every other vault-local setting. OFF by default and off for any
 * shape that isn't exactly `{ enabled: true }` — a vault someone copies onto a second machine
 * therefore syncs there too, and a corrupt or hand-edited file fails closed rather than starting
 * background git work nobody asked for.
 */
export interface GithubSyncConfig {
  enabled: boolean
}

/**
 * Why a root is stuck, when it is. Each value is a DIFFERENT thing to say to the user, which is
 * the whole reason the set is closed: `no-git` wants "install git" (the Command Line Tools on a Mac, Git for Windows on a PC),
 * `no-identity` wants "set a name and email", `auth` wants "sign in again", `conflict` wants
 * "two machines edited the same lines" (the lossless rule: the working tree was put back exactly
 * as it was — see `git/sync.ts`; since YAZ-3039 boards merge instead, `git/resolve.ts`, so a
 * conflict is a page or another file sync does not merge), `too-large` wants "shrink it or move it
 * out" (YAZ-1801 D3: files held back under `tooLarge`, everything else synced), and `error` is the
 * honest catch-all that carries a message.
 */
export type GithubSyncAttention = 'no-git' | 'no-identity' | 'auth' | 'repo-not-allowed' | 'conflict' | 'error' | 'too-large'

/** Mac GitHub App sign-in state (YAZ-6190). Tokens never leave the main process. */
export interface GithubAuthStatus {
  signedIn: boolean
  login?: string
  hasManualToken: boolean
  pending?: boolean
  error?: string
}

/** One repo the yaseen-docs GitHub App is allowed to access (YAZ-6190). */
export interface GithubInstalledRepo {
  fullName: string
  private: boolean
  defaultBranch: string
}

/** Read-only detection of the separate GitHub AutoSync Mac app (YAZ-6190). */
export interface AutoSyncStatus {
  installed: boolean
  vaultSynced: boolean
  supportsDeepLink: boolean
}

/** Result of trying to add a vault folder to GitHub AutoSync (YAZ-6190). */
export interface AddToAutoSyncResult {
  ok: boolean
  method: 'deep-link' | 'opened-app' | 'not-installed'
}

/** Result of connecting a non-git vault folder to an allowed GitHub repo (YAZ-6190). */
export interface ConnectRepoResult {
  ok: boolean
  status?: GithubSyncStatus
  error?: string
}

/**
 * YAZ-1801 D3 (Draw, ported by YAZ-3039): the size at which a sync pass holds a file back instead
 * of committing it. GitHub REFUSES any file over 100 MiB, and one such file inside a commit rejects
 * the whole push — so every other edit in the vault would stop syncing behind it. 95 MiB leaves a
 * margin for a file that grows between the check and the push. `too-large` is the attention that says so.
 */
export const GITHUB_FILE_LIMIT_BYTES = 95 * 1024 * 1024
/**
 * GitHub warns on a push past 50 MiB (YAZ-1801): from here a file is listed under Settings ›
 * Storage's "Needs attention" — amber below `GITHUB_FILE_LIMIT_BYTES`, red at or above it (the
 * same line the sync guard holds files back at, so the page's colour and sync never disagree).
 */
export const GITHUB_FILE_WARN_BYTES = 50 * 1024 * 1024
/** GitHub: ideally under 1 GB, strongly under 5 GB, and 10 GB is its stated maximum — the bar's three steps. */
export const GITHUB_REPO_SOFT_BYTES = 1024 * 1024 * 1024
export const GITHUB_REPO_HARD_BYTES = 5 * 1024 * 1024 * 1024
export const GITHUB_REPO_MAX_BYTES = 10 * 1024 * 1024 * 1024

/**
 * What a vault's sync is doing right now — one object per root, pushed on every transition.
 *
 * `off` is not a failure: it is a vault with sync disabled, or one that is not a repo, or a repo
 * with no `origin`. `pending` means "there is work to do and it will happen" — edits waiting out
 * the quiet period (D2 cadence) or a pass that found the network down and armed a retry — so it
 * is the one non-terminal state the UI should show as calm rather than alarming.
 */
export interface GithubSyncStatus {
  root: string
  state: 'off' | 'synced' | 'pending' | 'syncing' | 'attention'
  attention?: GithubSyncAttention
  message?: string
  /** Read-only repo facts for the settings panel; absent when they could not be read at all. */
  repo?: { remoteUrl: string | null; branch: string | null }
  /**
   * Whether the per-vault SWITCH is on — i.e. the manager is running this root. Distinct from
   * `state: 'off'`, which also covers not-a-repo and no-remote: a vault the user just enabled
   * that has no remote yet is `enabled: true` + `state: 'off'`, and the settings switch reads
   * THIS field so it never contradicts the click that set it. Stamped by the manager; absent
   * on statuses that never passed through it (a bare `syncPass` call in tests).
   */
  enabled?: boolean
  /**
   * YAZ-1801 D3: vault-relative POSIX paths the last pass held back because each is at or
   * over `GITHUB_FILE_LIMIT_BYTES`. They stay on this machine only; everything else synced. Present
   * (and non-empty) only while there is at least one — the sidebar's cloud-off icon, the chip's
   * "N files not synced" and the `too-large` banner all read this one list.
   */
  tooLarge?: readonly string[]
  /**
   * YAZ-1897 D4: what THIS pass merged — present only on the status of the pass that did it (the
   * manager never keeps it as the root's last status, so a late `status()` cannot replay the notice).
   */
  merged?: readonly GithubSyncMerge[]
}

/**
 * One file a pass merged instead of stopping (YAZ-1897 D1/D3, YAZ-3039). A drawing merged shape by
 * shape has no `copy`; a diagram kept both versions — the remote's at `path`, ours at `copy` — and
 * the notice has to say where ours went. A page is never here: a page conflict still stops (D4).
 */
export interface GithubSyncMerge {
  /** Vault-relative POSIX path. */
  path: string
  /** Who made the remote's side of it ("Sara", "Sara and Sam"). */
  author: string
  /** Shapes both machines edited; the newest edit of each was kept. */
  clashes: number
  /** Vault-relative POSIX path of our copy, when both versions were kept. */
  copy?: string
  /** YAZ-4615: a PAGE (its comments merged by id); absent for a drawing or diagram. */
  kind?: 'page'
  /** YAZ-4615 D4: our comments that took a new number, `#4` → `#5`. */
  renumbered?: readonly { from: string; to: string }[]
  /** YAZ-4615: a page's title (its `title`, else its file or folder name) — what the notice calls it. */
  title?: string
}

/** One entry in a drawing's or diagram's Version history (YAZ-1897 D4, YAZ-3039). */
export interface BoardVersion {
  /** Opaque to the renderer: hand it back to `version` / `restore`. */
  ref: string
  author: string
  /** Epoch milliseconds of the commit. */
  at: number
  /** The version a sync merge produced (its commit carries a `Merged-with:` trailer). */
  merged: boolean
  /** "Your version before the merge": never pushed, kept on this machine only until the next merge. */
  localOnly: boolean
}

export type BoardVersionScene = { kind: 'drawing'; json: string; files: Record<string, DrawingFileEntry> } | { kind: 'diagram'; xml: string }

// ---------- Storage (Settings › Storage — YAZ-1801, ported by YAZ-3039) ----------

/** One file in "Needs attention" (YAZ-1801): any file in the vault at or over `GITHUB_FILE_WARN_BYTES`. */
export interface VaultStorageFile {
  /** Vault-relative POSIX path. */
  path: string
  bytes: number
}

/**
 * What a vault weighs, from the disk and the LOCAL git only (YAZ-1801 D2) — never the network.
 * Every number is bytes. `git` is null when the vault is not a git repo (or there is no git).
 */
export interface VaultStorageStats {
  root: string
  /** Every `.excalidraw` and `.drawio` under the vault (dot-folders skipped), `assets/` included. */
  boards: { bytes: number; count: number }
  /** Every other file in the top-level `assets/` folder: page images and the drawings' picture store. */
  pictures: { bytes: number; count: number }
  /** Everything else that is not a dot-entry: pages, a video, a PDF someone dropped in. */
  other: { bytes: number; count: number }
  git: {
    /** `git count-objects -v`: loose + packed, i.e. everything `.git` holds for this repo. */
    historyBytes: number
    /** The compressed size of the objects HEAD's tree needs — the current snapshot. */
    headBytes: number
    /** `max(0, history − head)`: what a history reset would free (YAZ-1801 D6 shows it, never does it). */
    oldVersionsBytes: number
  } | null
  /** Every file — board, picture in `assets/`, anything else — at or over `GITHUB_FILE_WARN_BYTES`, biggest first. */
  large: VaultStorageFile[]
  /** Pictures still inside drawings outside `assets/` (the ones "Move pictures out" moves): their `dataURL` bytes and how many drawings carry any. */
  embedded: { bytes: number; boards: number }
}

/** What "Move pictures out of drawings" did (YAZ-1801 D5). `bytesMoved` is how much lighter the drawings got. */
export interface ShrinkResult {
  shrunk: number
  skipped: number
  bytesMoved: number
}

// ---------- Share links (Draw's YAZ-1799, ported by YAZ-3040) ----------

/**
 * SHARE LINK (YAZ-1799): one board, uploaded to the user's OWN Cloudflare (one R2
 * bucket + one small Worker), reachable by anyone with its long random link. ALWAYS LIVE
 * (🔒 YAZ-1799 D3): every save of a shared board re-uploads it to the same link (`liveShare.ts`).
 *
 * WHO OWNS WHAT:
 *  - MAIN owns Cloudflare: the API token and the Worker's upload password live in `secrets.json`
 *    (the secrets door — the renderer can never read either), and every HTTP call is main's.
 *  - The RENDERER assembles the bytes (the same standalone `.excalidraw` Export Drawing writes,
 *    🔒 YAZ-1799 D3) because only it has the engine; it hands them to main to upload.
 *  - The vault remembers which boards are shared in `<vault>/.yaseendocs/shares.json`:
 *    `{ version: 1, shares: { "<vault-relative path>": { id, allowDownload, sharedAt, updatedAt } } }`.
 *  - ONE LINK per board, `/b/<id>`, plus a permission the owner flips on that same link (the
 *    Google Docs model): "can view and download" (default) or "can view only". The Worker
 *    enforces it — `/raw/<id>` is 403 when downloads are off.
 */

/**
 * The Workers free-plan request body limit — the Worker enforces it and main pre-checks it,
 * so a board over it is refused with an explanation instead of a failed upload. Decimal megabytes,
 * as Cloudflare states the limit.
 */
export const MAX_SHARE_BYTES = 100 * 1000 * 1000

/** The two secrets sharing keeps in `secrets.json`. Neither ever reaches a renderer. */
export const CLOUDFLARE_TOKEN_SECRET = 'cloudflareApiToken'
export const SHARE_UPLOAD_PASSWORD_SECRET = 'shareUploadPassword'

/** One Cloudflare account a pasted key can see: the setup's account picker lists these. */
export interface ShareAccount {
  id: string
  name: string
}

/** What Settings › Sharing shows at the top. Holds no secret. */
export interface ShareStatus {
  state: 'off' | 'ready'
  /** The public origin links are built on: the custom domain when attached, else workers.dev. */
  url: string | null
  /** The workers.dev address, even when a custom domain is attached. */
  workersDevUrl: string | null
  customDomain: string | null
  accountName: string | null
  workerName: string | null
  bucketName: string | null
  readyAt: number | null
  /** True when this build talks to the local fake Cloudflare (the demo). */
  demo: boolean
}

/** The setup flow's steps, in order — the progress list renders exactly these. */
export const SHARE_SETUP_STEPS = ['verify', 'account', 'bucket', 'viewer', 'worker', 'subdomain', 'test'] as const
export type ShareSetupStep = (typeof SHARE_SETUP_STEPS)[number]

export const SHARE_SETUP_LABELS: Record<ShareSetupStep, string> = {
  verify: 'Checking the key',
  account: 'Finding your Cloudflare account',
  bucket: 'Creating the storage bucket (R2)',
  viewer: 'Uploading the viewer page',
  worker: 'Uploading the share Worker and its upload password',
  subdomain: 'Turning on the workers.dev address',
  test: 'Test upload',
}

export interface ShareSetupProgress {
  step: ShareSetupStep
  state: 'running' | 'done' | 'failed'
  /** Plain-English detail: what was found, or what went wrong and what to do about it. */
  message?: string
}

/**
 * Where a shared board's ALWAYS-LIVE link stands (Yasin's amendment): every save re-uploads, so
 * the interesting facts are "is an upload running" and "did the last one fail, and why". Kept by
 * main in memory — a relaunch starts from `ok`, and the next save tells the truth again.
 */
export interface ShareSync {
  state: 'ok' | 'uploading' | 'failed'
  /** The last failure, in plain English. */
  message?: string
  /** When the last failure happened. */
  failedAt?: number
}

/** One board's share record as the renderer sees it. `path` is absolute. */
export interface ShareEntry {
  path: string
  id: string
  /** `/b/<id>` on the share origin. */
  url: string
  /** "can view and download" (true, the default for a new share) or "can view only" (false). */
  allowDownload: boolean
  sharedAt: number
  /** When the link last got a successful upload. */
  updatedAt: number
  sync: ShareSync
  /** The Worker last answered 404 for this link (a Settings check or a permission change): its copy is gone until the next save puts it back. */
  stale: boolean
}

/** A Settings list row: the record plus whether the board is still at its path. Whether the link is still live is `stale` (a checked list sets it). */
export interface ShareListEntry extends ShareEntry {
  fileExists: boolean
}

export interface ShareBoardRequest {
  root: string
  path: string
}

export interface SharePublishRequest extends ShareBoardRequest {
  /** The standalone `.excalidraw` text (images embedded), or a diagram's `.drawio` XML (🔒 YAZ-1802 D11). */
  content: string
  /**
   * A re-upload's link: main finds the record by it even if a rename moved the board since the
   * save, and refuses (NOT_FOUND) if it was stopped. Absent: share `path` (or re-upload it if shared).
   */
  id?: string
}

export interface SharePermissionRequest extends ShareBoardRequest {
  allowDownload: boolean
}

// ---------- Vault-wide property declarations (`<root>/.yaseendocs/properties.json` — YAZ-835) ----------

/**
 * The editor set that exists (5B's `EditorKind`) plus the link/multi-link split. An unknown
 * `kind` string on disk is preserved there and read back as `text` (forward compat).
 */
export const PROPERTY_KINDS = ['text', 'number', 'date', 'checkbox', 'list', 'link', 'multi-link', 'select', 'multi-select', 'image', 'mentions'] as const
export type PropertyKind = (typeof PROPERTY_KINDS)[number]

/**
 * The kinds a page's own field can have: all but `mentions`, a folder column's Linked mentions (YAZ-4738 L1), which the
 * app works out from the index and never writes into a page. The vault-wide declarations and the page's Properties
 * panel offer these.
 */
export type PagePropertyKind = Exclude<PropertyKind, 'mentions'>
export const PAGE_PROPERTY_KINDS: readonly PagePropertyKind[] = PROPERTY_KINDS.filter((kind): kind is PagePropertyKind => kind !== 'mentions')

/**
 * The ONE property-name rule (YAZ-4551 D19): any name, as typed — "Due Date", "Yaseen". A name is
 * a string, not empty, with no space at either end and no line break. The properties write
 * boundary (`desktop/src/main/properties/`), the page's Properties panel and "+ Add column" hold it.
 */
export function isPropertyName(name: unknown): name is string {
  return typeof name === 'string' && name !== '' && name === name.trim() && !/[\r\n]/.test(name)
}

/**
 * Why a NEW property name is refused where a view could read it (YAZ-4637 M7), or null: a name under `file.`, `formula.`
 * or `note.` would clash with the built-in columns of those prefixes. A stored key still reads — this guards the doors
 * that make one: "+ Add column" and the Properties panel's add and rename.
 */
export function builtInPrefixRefusal(name: string): string | null {
  const prefix = ['file.', 'formula.', 'note.'].find((p) => name.startsWith(p))
  return prefix === undefined ? null : `${name} starts with ${prefix}, which the built-in columns use — choose another name`
}

/**
 * Folder-name grammar (GRO-2226, GRO-2204 audit fold-in): root-relative, '/'-separated
 * plain segments — no leading '/', no drive-like prefix, no '\' or NUL, and no '..' or other
 * leading-dot segments (dotfolders are invisible to the tree; '..' could aim a create outside
 * the vault). A STORED folder outside this grammar still reads — report-don't-block: use sites
 * treat it as absent, a vault is never refused over it.
 */

/** One declared property: what kind of editor it gets, and what a link points at. */
export interface PropertyDecl {
  kind: PropertyKind
  /** Ordered exact labels for Select and Multi-select; page values remain ordinary YAML strings/lists. */
  options?: string[]
  /** Display order; omitted means manual. The options array retains its manual order. */
  optionSort?: 'manual' | 'ascending' | 'descending'
  /** link/multi-link only: the picker constraint — a wikilink to a FOLDER ("the pages in [[X]]", resolved by belongsToBasenames; YAZ-2290 D10). */
  target?: string
  /** Metadata for the future validation report (report-never-block: gates nothing in v1). */
  required?: boolean
  /** What the column holds, in words (YAZ-4590 S23): Edit column sets it; the table header shows it on hover. */
  description?: string
  /** number/date only: how a cell shows the value (YAZ-4591 S21/S22). Display only — the stored value never changes. */
  format?: PropertyFormat
  /**
   * mentions only (YAZ-4739 L2): which links count. `column`, a column key: only links held in that field of the linking
   * page. `folder`, a link to a folder (`[[API]]`): only pages and folders under it. Absent: every link counts.
   */
  from?: MentionsFrom
  /**
   * mentions only (YAZ-4781 R1): the column is the other side of the link column `from.column` of the folder
   * `from.folder` ("Both ways"). Its cells edit that link column's values in the linking pages (R2).
   */
  pair?: true
  /**
   * select/multi-select only (YAZ-4799 option parents): the column one level up (`column`, its key) and, for each of this
   * column's options, its parent option there (`of`). Grouped parent › this column, a page joins only the groups whose
   * parent is the parent group it is in. An option with no entry in `of` shows under every parent, as before.
   */
  parent?: OptionParent
  /** image only (YAZ-4802): the picture's box in px, `IMAGE_SIZE_MIN`–`IMAGE_SIZE_MAX`; absent is `IMAGE_SIZE_DEFAULT`, the text height. */
  size?: number
  /** image only (YAZ-4802): absent is "as is" (the whole picture, never cropped); `rounded` and `circle` fill the box. */
  shape?: ImageShape
}

/** An Image column's shapes besides "as is" (YAZ-4802). */
export const IMAGE_SHAPES = ['rounded', 'circle'] as const
export type ImageShape = (typeof IMAGE_SHAPES)[number]
/** An Image column's size in px (YAZ-4802): the text height by default, so a row stays one line. */
export const IMAGE_SIZE_DEFAULT = 18
export const IMAGE_SIZE_MIN = 12
export const IMAGE_SIZE_MAX = 240

/** A column's option parents (YAZ-4799): `parent: { column: Layer, of: { "2) API": "4) App" } }`. */
export interface OptionParent {
  column: string
  of: Record<string, string>
  /**
   * The options picked as "Any <column>" (YAZ-4799 demo): an empty group under every parent group. An option in
   * neither `of` nor `any` is "Not set": it shows only under the parents its pages are in, with no empty groups.
   */
  any?: string[]
}

/** A Linked mentions column's narrowing (YAZ-4739 L2): `from: { column?, folder? }` on the column; either or both. */
export interface MentionsFrom {
  column?: string
  folder?: string
}

/**
 * A Number or Date column's display format (YAZ-4591, YAZ-6167). Number styles: `plain` (the default),
 * `grouped` (1,234), `currency`, `percent`, with `decimals` 0–4 and `currency` an ISO 4217 code.
 * Date styles: `iso` (the default), `medium` ("Nov 7, 2026"), `relative` ("in 3 days") and `custom`
 * (with token `pattern`, e.g. `ddd MMM D`).
 */
export interface PropertyFormat {
  style: 'plain' | 'grouped' | 'currency' | 'percent' | 'iso' | 'medium' | 'relative' | 'custom'
  decimals?: number
  currency?: string
  pattern?: string
}

export interface PropertiesResponse {
  root: string
  /** The file's `version` (1 when the file is absent or unusable). >1 = readable, not mutable. */
  version: number
  /** Vault-wide declarations, keyed by bare frontmatter key. */
  properties: Record<string, PropertyDecl>
  /** Set when properties.json exists but is unusable; `properties` is then {}. */
  error?: string
}

// ---------- Favorites (`<root>/.yaseendocs/favorites.json` — YAZ-1766 6A, D11) ----------

/** The file on disk: VAULT-RELATIVE POSIX paths in the user's order (`MAX_FAVORITES` at most). */
export interface FavoritesConfig {
  version: 1
  favorites: string[]
}

// ---------- Focus (`<root>/.yaseendocs/focus.<mac id>.json` — YAZ-2702, Decisions 1 and 2) ----------

/**
 * One Mac's focus file on disk: VAULT-RELATIVE POSIX paths in the user's order (`MAX_FOCUS` at
 * most), and `at`, the ISO time of the write. Each Mac writes only its own file, so a sync cannot
 * conflict; the file with the latest `at` is the vault's list.
 */
export interface FocusConfig {
  version: 1
  at: string
  focus: string[]
}

/* MAX_FOCUS_FOLDERS, MAX_FOLDER_ITEMS and isFocusFolder live in `vaultLists.ts` (YAZ-5453): the phone reads them from its lazy chunk, and this module is in its first load. */

/**
 * One focus folder (YAZ-4460 F1, F2): a named group of focus items, in the user's order, that moves nothing on disk.
 * Each item names its vault by the vault's FOLDER NAME and the path inside it, so a copy reads the same on each Mac.
 * `at` (ms) is the folder's last change: of two copies the later wins. `deleted` keeps a deleted folder as a tombstone.
 */
export interface FocusFolder {
  id: string
  name: string
  /** When it was made (ms): the order of the folders on the tab, after the dragged ones. */
  created: number
  at: number
  items: { vault: string; path: string }[]
  deleted?: true
  /** Its place on the tab once a drag set it (YAZ-4470, 13): 0 first; a folder with none goes after, by `created`. */
  pos?: number
}


/** One Mac's focus folders file of a vault (YAZ-4460 F1), by `FocusConfig`'s rule: the latest `at` is the set. */
export interface FocusFoldersConfig {
  version: 1
  at: string
  folders: FocusFolder[]
  /** The vault's folder name when the file was written (YAZ-4470, 2): a read that finds another name heals the vault's items. */
  self?: string
}

// ---------- Bridge payloads: `window.yaseenDocs` itself is `CONTRACT` in shared/ipc.ts (GRO-2153, YAZ-2200) ----------

/**
 * Every bridge promise rejects with a plain object satisfying `BridgeError` (the preload
 * unwraps the IPC envelope; `client/src/api.ts` wraps it in `BridgeRequestError`).
 * `CONFLICT` carries the current on-disk `mtime`.
 */
export interface BridgeError {
  code: BridgeErrorCode | 'CONFLICT'
  message: string
  path?: string
  mtime?: number
}

/** Reveal in Finder (GRO-2274): the absolute path to show in the OS file manager. */
export interface RevealRequest {
  path: string
}

/** Reveal in Finder (GRO-2274): echoes the revealed path. */
export interface RevealResponse {
  path: string
}

/** Standard Markdown link intent; main validates and resolves it before any OS side effect. */
export interface OpenLinkRequest {
  href: string
  /** Absolute current-page path, required only when `href` is relative. */
  sourcePath?: string
}

/** In-app delete (GRO-2272): the absolute path of the entry to move to the system Trash. */
export interface DeleteRequest {
  path: string
}

/** In-app delete (GRO-2272): what moved to the system Trash. */
export interface DeleteResponse {
  path: string
  kind: 'file' | 'dir'
  /**
   * Where the entry is in the Trash now (YAZ-3268 D16), found by its file ID (`ino` + `dev`), also
   * under a name the Trash gave it. Null when main did not find it: then the delete has no Undo (S61).
   */
  trashed: string | null
}

/** The Undo of a delete (YAZ-3268 D16): `trashed` (a `DeleteResponse.trashed`) goes back to `path`, its old place. */
export interface PutBackRequest {
  trashed: string
  path: string
}

/** What came back from the Trash (YAZ-3268 D16), and where it is now. */
export interface PutBackResponse {
  path: string
  kind: 'file' | 'dir'
}

/** `file:deleted` — pushed to EVERY window after a successful delete (GRO-2272). */
export interface FileDeletedEvent {
  path: string
  kind: 'file' | 'dir'
}

export interface WindowIdentity {
  id: string
  root: string | null
  /** Every vault this window shows, `root` first (YAZ-2602 D1; the same list as `WindowEntry.roots`). */
  roots: string[]
  file: string | null
  /** Open tabs left→right (GRO-2232); `file` is the active one (same invariants as `WindowEntry.tabs`). */
  tabs: string[]
  /** The tabs with their copies, display names and active copy (YAZ-3057), as `WindowEntry.tabStrip`. */
  tabStrip?: StoredTab[]
  /** The window's name (YAZ-3343 D14), as `WindowEntry.name`. */
  name?: string
  rightPanel: RightPanelIdentity
  /** Whether this window's sidebar is hidden (YAZ-1280). */
  sidebarCollapsed: boolean
  /** Which sidebar lens this window shows (YAZ-847, per window since YAZ-1628). */
  sidebarLens: SidebarLens
  /**
   * The page view the active tab starts with (YAZ-2951 D2): set by "Move to new window" (⌘⇧N copies none since YAZ-3343 D35),
   * given out by the FIRST `window:identity` of the new window only (S17). Never stored.
   */
  startView?: StartView
  /**
   * This window was opened EMPTY on purpose (YAZ-3343, the tab board's "New window"): it boots on the blank tab with the
   * caret in the search (every window boots with no tab of its own now, YAZ-3487 D7). Given out by its FIRST `window:identity` only, as `startView`. Never stored.
   */
  startEmpty?: true
  /**
   * A NEW window (⌘⇧N, the board's "New window", a new Files window — YAZ-3487, demo round 3): its Files tree starts with
   * every folder closed, not with the vault's open folders. Given out by its FIRST `window:identity` only. Never stored.
   */
  startCollapsed?: true
  /**
   * The memory reload (YAZ-3737 D4): each tab's page view before main reloaded this window, by its place in the strip,
   * with its path; `null` = that tab had none. Given out by the FIRST `window:identity` after that reload only. Never stored.
   */
  reloadViews?: (StartView | null)[]
  /** The memory reload's size (YAZ-3737 D12), MB: the window shows its notice once. Given out with `reloadViews`. */
  reloadedAtMb?: number
  /**
   * The card skill's copy, `<userData>/card-skill` (YAZ-5108): the app's own vault, which the sidebar shows after the
   * window's vaults while Settings › Review says Show. Given out by EVERY identity read, never stored. Absent: main has no copy.
   */
  cardSkill?: string
  /** `'files'` for a Files window (YAZ-3357 D1), as `WindowEntry.kind`. */
  kind?: WindowKind
  /** This window's own sidebar zoom in percent (50–200, YAZ-6490), as `WindowEntry.zoom`. */
  zoom?: number
  /** This window's own Explore Search size in percent (`APP_ZOOM_STEPS`, YAZ-6490), as `WindowEntry.exploreSize`. */
  exploreSize?: number
  /** This window's own Table of Contents zoom in percent (50–200, YAZ-6490), as `WindowEntry.tocZoom`. */
  tocZoom?: number
  /** This window's own sidebar width in CSS px (YAZ-6490), as `WindowEntry.sidebarWidth`. */
  sidebarWidth?: number
  /**
   * Transient read-only window (YAZ-4502): opened with `--read-only`, keeps the vault read-only in memory without
   * writing `.yaseendocs/read-only.json`. Given out by EVERY identity read (so reloads keep it); never persisted to `WindowEntry`.
   */
  readOnly?: true
}

/**
 * How a page looks now (YAZ-2951 D1): what "Duplicate tab" and "Move to new window" give the
 * copy. Read once, on the action (`client/src/lib/pageView.ts`). Never stored (CONTRACTS rule 12).
 */
export interface PageView {
  /** The editor scroller's `scrollTop`, px. */
  scrollTop: number
  /** The drilled-in bullet's zoom key (`zoom.ts` `zoomKeyAt`), or null when not drilled in. */
  zoomKey: string | null
  /** The live fold keys: bullet keys and `h:` heading keys, as `setFolds` takes them. */
  folds: string[]
  /** The text size (⌘+ / ⌘−), percent; 100 = normal. */
  magnification: number
  /**
   * The caret (YAZ-3737 D3): a page's ProseMirror positions, a code tab's text offsets. Absent where the tab has none
   * (a drawing) or the view is a new start (a bullet's new tab).
   */
  selection?: { anchor: number; head: number }
  /** A drawing's pan and zoom (YAZ-3737 D13): the engine's `scrollX`, `scrollY` and `zoom.value`. Only a drawing has it. */
  canvas?: { scrollX: number; scrollY: number; zoom: number }
  /**
   * The place in the TEXT (YAZ-5164, `client/src/editor/pagePlace.ts`): the block at the scroller's top, by its document
   * position, and how far below the top edge it starts, px (negative: above). Explore's reading layer gives it to its
   * editor, another view with other things above the text, where `scrollTop` would land elsewhere. Given and drawn, it
   * wins over `scrollTop`. A tab's own view has none: its copy is the same editor.
   */
  top?: { pos: number; offset: number }
}

/** A page view for one file: what a popped-out window starts its active tab with (YAZ-2951 D2). Never stored. */
export interface StartView {
  path: string
  view: PageView
}

/**
 * What "Move to new window" carries along with the page, one options object (YAZ-2951 D2, YAZ-2949 D7):
 * its page view and its display name. Each side reads its own field.
 */
export interface PopOutCarry {
  view?: PageView
  /** The tab's display name (YAZ-2949 D7), if it has one: main stores it with the new window's tab (YAZ-3057 D3). */
  name?: string
  /**
   * A QUIET move (YAZ-3343 D20): a move FROM THE TAB BOARD — a card dropped in another window's frame, its "Move to ▸",
   * a search pick. Main does not raise the target, and the target adds the tab in the background: its page on show
   * stays. "Move to ▸" from the tab strip sends none, and raises and shows the tab as before. With "Move to new
   * window" from the board, the new window is HIDDEN until the board shows it (D23, D37).
   */
  background?: true
  /** The slot in the target's strip (YAZ-3637 D4): a tab dropped on another window's strip lands there. Absent = the end. */
  at?: number
}

/** A point on the screen, in Electron's screen coordinates (YAZ-3637 D1): where a drag was let go. */
export interface ScreenPoint {
  x: number
  y: number
}

/**
 * What a tab let go off every surface came to (YAZ-3637 D3, D5): `none` — the point is on a window, so no new window
 * (that window took the drop, or refused it); `moved` — the source window itself moved there, its only tab along;
 * `opened` — a new window opened there with the tab.
 */
export type TearOffResult = 'none' | 'moved' | 'opened'

/** A tab that another window hands to this one (YAZ-3091 D1): its page plus the same carry as "Move to new window". */
export interface MovedTab extends PopOutCarry {
  path: string
}

/** The Inbox's filters (YAZ-5017; no Archived since YAZ-5319, no To fix since YAZ-5430: a carried `fix` is left out, so All cards), as `useCardReview`'s `CardFilter`. */
export const INBOX_FILTERS = ['all', 'next', 'due', 'new'] as const
export type InboxFilter = (typeof INBOX_FILTERS)[number]

/**
 * An Inbox tab that goes to another window (YAZ-5054): its vault, what it reviews (a folder, root-relative, or one page,
 * absolute; neither = the whole vault), its filter and the card on show. The window that takes it opens its own review
 * of that scope, on that filter, at that card when it is still in the queue. Absent filter: All cards. Never stored.
 */
export interface InboxCarry {
  root: string
  folder?: string
  page?: string
  filter?: InboxFilter
  card?: { path: string; id: string }
}

export interface OpenWindowOptions {
  root: string | null
  file: string | null
  /** More vaults for the window, after `root` (YAZ-2602); absent = `root` alone. */
  roots?: string[]
  /** Transient read-only mode (YAZ-4502): never persisted to `WindowEntry` or `.yaseendocs/`. */
  readOnly?: boolean
  /** Explicit initial bounds (YAZ-6539, e.g. `--tile` on `navigation.open`). */
  bounds?: WindowBounds
  /** Open without stealing OS focus (YAZ-6539, `--no-focus`: `show: false` then `showInactive()`). */
  inactive?: boolean
}

/** Clipboard text captured when the user chooses an explicit paste mode. */
export interface ClipboardPasteRequest {
  /** `cells`: Paste as › Cells only (YAZ-4206 D18): the clipboard's cells with no cell notes. */
  mode: 'plain' | 'markdown' | 'cells'
  text: string
  /** The clipboard's HTML, for `cells` only. */
  html?: string
}

/** Edit › Copy as and the right-click Copy as: `visible` is Without folded lines (YAZ-3653). */
export type CopyAsMode = 'plain' | 'markdown' | 'visible'

/** What `visible` answers: the two formats normal Copy writes. */
export interface CopyAsRich { text: string; html: string }

/** A row of a page's right-click menu (YAZ-3653): main runs it on the window that sent it. */
export type PageMenuAction = 'cut' | 'copy' | 'paste' | `copy-${CopyAsMode}` | `paste-${ClipboardPasteRequest['mode']}` | 'add-word' | 'copy-image' | 'reveal-image'

/** What a page menu row sends with its action: the word (`add-word`), the image's `src` (`reveal-image`), or the point right-clicked in page px (`copy-image`, YAZ-3727 D22). */
export type PageMenuArg = string | { x: number; y: number }

/** One ⌘+ / ⌘− / ⌘0 press: up, down, or back to the default (YAZ-1710). */
export type ZoomStep = -1 | 0 | 1

/** The sidebar zoom's steps in percent (YAZ-3389): the zoom menu's Sidebar − / + and an unclaimed ⌘− / ⌘+ walk them. */
export const SIDEBAR_ZOOM_STEPS = [50, 75, 90, 100, 125, 150, 200] as const
export const SIDEBAR_ZOOM_MIN = SIDEBAR_ZOOM_STEPS[0]
export const SIDEBAR_ZOOM_MAX = SIDEBAR_ZOOM_STEPS[SIDEBAR_ZOOM_STEPS.length - 1]

/**
 * Settings › Sidebar › Row spacing (YAZ-5885 D1): the three named heights of a sidebar row in CSS px, and the range of
 * a Custom one. A row is its 13px * 1.5 line plus equal padding above and below (app.css `.tree__row`).
 */
export const SIDEBAR_ROW_HEIGHTS = { compact: 22, default: 25.5, roomy: 30 } as const
export const SIDEBAR_ROW_HEIGHT_DEFAULT = SIDEBAR_ROW_HEIGHTS.default
export const SIDEBAR_ROW_HEIGHT_MIN = 20
export const SIDEBAR_ROW_HEIGHT_MAX = 40

/** The App sizes in percent (YAZ-3432): the zoom menu's App size row walks them with − and +. Up to 200% (YAZ-3487, demo round 3). */
export const APP_ZOOM_STEPS = [90, 100, 110, 125, 150, 175, 200] as const

/** Explore size's default and ⌘0 (YAZ-5881 D1, D3): one of `APP_ZOOM_STEPS`. */
export const EXPLORE_SIZE_DEFAULT = 125

/**
 * One zoom step along `steps` (ascending): the next step in `direction`. A value between two steps snaps to the next
 * one that way; at a wall (the first step down, the last up) the value comes back unchanged.
 */
export function stepZoom(steps: readonly number[], percent: number, direction: 1 | -1): number {
  const next = direction === 1 ? steps.find((p) => p > percent) : [...steps].reverse().find((p) => p < percent)
  return next ?? percent
}

/** One sidebar zoom step (YAZ-3389) along `SIDEBAR_ZOOM_STEPS`: 50% down and 200% up are the walls. */
export function stepSidebarZoom(percent: number, direction: 1 | -1): number {
  return stepZoom(SIDEBAR_ZOOM_STEPS, percent, direction)
}

/** The memory meter samples every window this often (YAZ-3737 D1); Settings › Memory asks for its report at the same rate. */
export const MEMORY_SAMPLE_MS = 30_000

/** One window's row of Settings › Memory (YAZ-3737 D1, D9). Every size is bytes, resident (RSS). */
export interface MemoryWindowRow {
  /** The window's id. */
  id: string
  /** `WindowEntry.name`, else the window's title. */
  title: string
  /** What it has open, as "2 pages, 2 drawings"; '' with no tab. */
  open: string
  /** Its renderer plus every frame process in it (draw.io, PDF). */
  bytes: number
  /** The page's JS heap in use, from its preload, read only for this report; null = the window did not answer. */
  jsHeapBytes: number | null
  /** "Growing": it grew more than 150 MB or 20 % since the sample about 1 h ago. Never in its first hour. */
  grew: boolean
  /** Its tabs in strip order, copies included (YAZ-3934, YAZ-3945). No size: the tabs share one heap. */
  tabs: MemoryTabRow[]
}

/**
 * A tab's sleep state as its window says it (YAZ-3946): `shown` = the tab on show (it never sleeps); `unsaved` = its
 * file is not saved yet (it does not sleep); `unloaded` = not opened since the window started, so no editor (YAZ-3958);
 * `awake` with `sleepsAt` = its sleep timer runs, without = it does not (Sleep is Never).
 */
export type MemoryTabState = 'shown' | 'awake' | 'unsaved' | 'unloaded' | 'asleep'

/** What a window answers main's tabs ask (`window.onTabs`, YAZ-3946) for one tab, in strip order. Times are epoch ms. */
export interface MemoryTabFacts {
  path: string
  /** As its tab bar shows it: the display name, else the page's title, else the file name. */
  title: string
  state: MemoryTabState
  /** When it last left the front; null for the tab on show and a tab not shown since the window started. */
  lastSeen: number | null
  /** When its sleep timer puts it to sleep; null unless `state` is `awake` and the timer runs. */
  sleepsAt: number | null
}

/**
 * One tab's row of Settings › Memory (YAZ-3945, YAZ-3946): its window's answer to the tabs ask, and the file's mtime.
 * A window that did not answer gives its stored strip: `title` = the display name or null, the facts null.
 */
export interface MemoryTabRow {
  path: string
  title: string | null
  state: MemoryTabState | null
  lastSeen: number | null
  sleepsAt: number | null
  /** The file's mtime on disk (`fs.stat`), epoch ms; null = the stat failed. */
  changed: number | null
}

/** `memory.report()` (YAZ-3737 D1): the windows in the order they opened (a row never moves under the pointer), then App core and the code helpers. */
export interface MemoryReport {
  windows: MemoryWindowRow[]
  /** The main process, the GPU and utility processes, and any process no window owns (`other`, e.g. DevTools). `bytes` is their sum. */
  core: { bytes: number; main: number; gpu: number; utility: number; other: number }
  /** The language helpers of the code tab (`ps` RSS); null while none runs. */
  helpers: { bytes: number; count: number } | null
}

/**
 * The updater's state (YAZ-2976), owned by main and pushed to every window. `downloading` and `ready`
 * name the new version; `manual` = a newer version exists but this copy cannot replace itself (Windows,
 * an unpackaged run, a read-only or translocated folder, an ad-hoc build — S13). The first launch after
 * the swap is `idle` (YAZ-3698): the user read the pages before the install. `idle` with `failed` = the download
 * of that version failed (S9: a wrong sha256, or a stalled download) and the next check tries again; What's New says
 * so in one line (YAZ-4384).
 */
export type UpdateState = { kind: 'idle'; failed?: string } | { kind: 'downloading' | 'ready' | 'manual'; version: string }

/** One GitHub release for the "What's new" window (YAZ-2976 D5): `body` is the release's Markdown as GitHub holds it. */
export interface ReleaseNote {
  version: string
  title: string
  /** ISO 8601, GitHub's `published_at`. */
  date: string
  body: string
}

/**
 * The answer of `update.notes()` (YAZ-2988 D13): every published release, newest first, up to 100, and the
 * running app's version. The renderer has no other way to know `current`, and the sheet needs it for the tag
 * "Your current version" and the release it opens on (D10, D11). One answer, so the two always agree.
 */
export interface ReleaseNotes {
  current: string
  /** False in a dev run with no update feed (S7): the sheet then offers no update from the **Latest** row (YAZ-4371). */
  checks: boolean
  releases: ReleaseNote[]
}
