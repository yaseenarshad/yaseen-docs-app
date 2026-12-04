/**
 * A PAGE HELD UP, NEVER OPENED (YAZ-2662 D5; shared by YAZ-3075 D1): the page of the Space preview
 * and of the sidebar's hover preview. Its body comes from `api.readFile` — the saved text (S44) —
 * below its frontmatter, into the read-only render (`useReadOnlyPage`); never `Editor`, which would
 * start an autosave, store folds and take the caret.
 *
 * Read one time for each mount (R3, C25): a surface keys it by its path, so a read that lands after
 * the row or the highlight moved finds it gone. No cache and no live redraw (C26).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { splitFrontmatter } from '@shared/frontmatter'
import { readCardSides, readPageSwitches, type CardSides, type PageSwitches } from '@shared/pageSwitches'
import { api } from '../api'
import { useReadOnlyPage } from './useReadOnlyPage'
import type { WikilinkResolveSource } from './wikilink/wikilinkPlugin'
import { useUnit } from '../vault/unitWord'

type Content = { kind: 'loading' } | { kind: 'body'; body: string; switches: PageSwitches; cardSides: CardSides | null } | { kind: 'empty' } | { kind: 'gone' }

/**
 * The top of `body` (C17): at most `maxChars`, cut at the last line end before the limit, so no
 * line shows half; a body with no line end there is cut at the limit itself. No limit → all of it.
 */
export function cutAtLineEnd(body: string, maxChars?: number): string {
  if (maxChars === undefined || body.length <= maxChars) return body
  const end = body.lastIndexOf('\n', maxChars - 1)
  return body.slice(0, end > 0 ? end : maxChars)
}

interface ReadOnlyPageProps {
  path: string
  /** Vault root for resolving local relative images (YAZ-6780 W6); absent keeps Crepe's stock `<img>`. */
  root?: string | null
  wikilinks: WikilinkResolveSource
  /** The class of the host the render goes in: each surface lays it out its own way. */
  className: string
  /** The line for a page that cannot be read — gone, too large, no permission (S41, C19): each surface says it in its own words. */
  unreadable: ReactNode
  /** Hover (C17): draw only the first this-many characters of the body. Space passes none. */
  maxChars?: number
}

export function ReadOnlyPage({ path, root, wikilinks, className, unreadable, maxChars }: ReadOnlyPageProps) {
  const unit = useUnit()
  const hostRef = useRef<HTMLDivElement>(null)
  const [content, setContent] = useState<Content>({ kind: 'loading' })

  useEffect(() => {
    let live = true
    api.readFile(path).then(
      (file) => {
        if (!live) return
        const body = splitFrontmatter(file.content).body
        // The page's own Guide lines and Folding (YAZ-4094 G4) come with its body: the frontmatter holds them.
        setContent(body.trim() === '' ? { kind: 'empty' } : { kind: 'body', body: cutAtLineEnd(body, maxChars), switches: readPageSwitches(file.content), cardSides: readCardSides(file.content) })
      },
      () => live && setContent({ kind: 'gone' }),
    )
    return () => {
      live = false
    }
  }, [path, maxChars])

  useReadOnlyPage(hostRef, content.kind === 'body' ? content.body : null, wikilinks, content.kind === 'body' ? content.switches : undefined, root ? { root, pagePath: path } : undefined)

  return (
    // YAZ-5904: the page's own `card-sides` folds its cards' Side 2 and after here too (`card.css`).
    <div className={className} ref={hostRef} data-card-sides={content.kind === 'body' ? (content.cardSides ?? undefined) : undefined}>
      {content.kind === 'gone' && <p className="editor-msg">{unreadable}</p>}
      {content.kind === 'empty' && <p className="editor-msg">{unit('Empty page')}</p>}
    </div>
  )
}
