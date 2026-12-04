/**
 * THE PREVIEW PANEL OF THE SEARCH (YAZ-2662 D5): Space on a highlighted file of the search tree
 * holds that file up over the page area, as Quick Look does on a Mac. It is no tab and no page: it
 * opens nothing, writes nothing and stores nothing (S42), and it takes no focus — the caret stays
 * in the search bar, whose keys show, move and close it (`useSidebarSearch`).
 *
 * READ, NEVER OPEN: a page is `ReadOnlyPage` — the saved text (S44) in the read-only render, the
 * same page the sidebar's hover preview shows (YAZ-3075 D1); never `Editor`, which would start an
 * autosave, store folds and take the caret. Each other kind is the read-only viewer of its page. A
 * code file is the code tab's Monaco, read only (`CodePreview`, YAZ-3450), in its own chunk: Monaco
 * loads only when a code file is held up.
 */
import { lazy, Suspense, type CSSProperties } from 'react'
import { fileKind } from '@shared/fileKind'
import { parseInlineRef } from '@shared/inlineRef'
import type { DiagramDarkColors } from '@shared/types'
import { ReadOnlyPage } from '../editor/ReadOnlyPage'
import type { WikilinkResolveSource } from '../editor/wikilink/wikilinkPlugin'
import type { WatchSource } from '../hooks/useWatch'
import { basename } from '../lib/paths'
import { PlaceName } from '../sidebar/PlaceName'
import { ImageViewer } from '../viewers/ImageViewer'
import { PdfViewer } from '../viewers/PdfViewer'
import './quickLook.css'

/** A board's picture (YAZ-3044 A22), in its own chunk with the preview cache it shares with the hover panel. */
const QuickLookBoard = lazy(() => import('./QuickLookBoard'))
/** A code file (YAZ-3450): Monaco, read only, in its own chunk with Monaco behind it. */
const CodePreview = lazy(() => import('../code/CodePreview'))
/** An inline card or inline Excalidraw drawing (YAZ-6468): its own chunk, shared with the hover panel. */
const InlineRefPreview = lazy(() => import('../sidebar/InlineHoverPreview'))

const MARKDOWN_EXT_RE = /\.(?:md|markdown)$/i

interface QuickLookProps {
  /** The file on preview. */
  path: string
  /** That file as the tree names it: the header, and the line of a page that is gone. */
  title: string
  /** The watcher and the link source of the vault that holds the file. */
  watch: WatchSource
  wikilinks: WikilinkResolveSource
  /** The vault that holds the file and the draw.io dark colours: a drawing or diagram shows its picture with them (A22). */
  root?: string | null
  darkColors?: DiagramDarkColors
  /** The text formatting of the vault that holds the file (YAZ-3067 D12): `--text-size` and the `--hN-*` variables. */
  style?: CSSProperties
  /** The ✕ (S43), and Esc with the keyboard focus inside the panel (S66). */
  onClose: () => void
}

export function QuickLook({ path, title, watch, wikilinks, root = null, darkColors = 'adapt', style, onClose }: QuickLookProps) {
  const inlineRef = parseInlineRef(path)
  // The kinds are the ones `Editor` shows as a page (S39); a file with no viewer gets one line (S40).
  const kind = inlineRef === null ? fileKind(path) : undefined
  const parentRecord = inlineRef === null ? undefined : wikilinks.records.find((r) => r.path === inlineRef.page)
  const inlinePlace = inlineRef === null ? undefined : (parentRecord?.title ?? basename(inlineRef.page).replace(MARKDOWN_EXT_RE, ''))
  const explicitInlineTitle = inlineRef !== null && title !== '' && title !== basename(path) && title !== path ? title : undefined
  const indexedInlineTitle =
    inlineRef === null
      ? undefined
      : inlineRef.kind === 'card'
        ? (parentRecord?.cards?.find((c) => c.id?.toLowerCase() === inlineRef.id.toLowerCase())?.title ?? undefined)
        : (parentRecord?.inlineDrawings?.find((d) => d.index === inlineRef.index)?.title || undefined)
  const headerTitle =
    inlineRef === null
      ? title
      : (explicitInlineTitle ?? indexedInlineTitle ?? (inlineRef.kind === 'card' ? inlineRef.id : 'Untitled drawing'))
  return (
    // The panel takes no focus when it shows. A click in it — to select text — puts the keyboard
    // focus on it (no Tab stop), so the search bar's Esc is out of reach: Esc here closes the panel (S66).
    <section
      className="quicklook"
      style={style}
      aria-label="Preview"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
    >
      <header className="quicklook__header">
        <span className="quicklook__title">{headerTitle}</span>
        {inlineRef !== null && inlinePlace !== undefined && inlinePlace !== '' && <PlaceName className="quicklook__place" path={inlineRef.page} kind="page" label={inlinePlace} />}
        {/* A press on the ✕ takes no focus: the caret stays in the search bar. */}
        <button type="button" className="quicklook__close" aria-label="Close preview" title="Close preview" onMouseDown={(e) => e.preventDefault()} onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="quicklook__body">
        {inlineRef !== null ? (
          <Suspense fallback={null}>
            <InlineRefPreview
              key={path}
              inlineRef={inlineRef}
              name={explicitInlineTitle ?? indexedInlineTitle}
              place={inlinePlace}
              root={root ?? undefined}
              wikilinks={wikilinks}
              textVars={style}
              diagramDarkColors={darkColors}
              compact
            />
          </Suspense>
        ) : kind === 'markdown' ? (
          // A page that is gone, or that the app cannot read (S41), named as the tree names it.
          <ReadOnlyPage key={path} className="quicklook__page" path={path} root={root} wikilinks={wikilinks} unreadable={<>Can&apos;t preview &quot;{title}&quot; — it is no longer there</>} />
        ) : kind === 'text' ? (
          <Suspense fallback={null}>
            <CodePreview key={path} path={path} watch={watch} />
          </Suspense>
        ) : kind === 'pdf' ? (
          <PdfViewer path={path} watch={watch} />
        ) : kind === 'image' ? (
          <ImageViewer key={path} path={path} watch={watch} />
        ) : (kind === 'drawing' || kind === 'diagram') && root !== null ? (
          <Suspense fallback={null}>
            <QuickLookBoard key={path} root={root} path={path} darkColors={darkColors} />
          </Suspense>
        ) : (
          <p className="editor-msg">No preview for this file.</p>
        )}
      </div>
    </section>
  )
}
