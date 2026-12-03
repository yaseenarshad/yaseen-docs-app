/**
 * A card's text as the reader sees it (YAZ-4961; the Inbox's too, YAZ-4962 D18): ONE pure function,
 * `renderCard(text, show, look)` → an element. No editor, no app state: the page's card block (`cardBlockView.ts`)
 * and the Inbox call the same function.
 *
 *  - The sides (`cardSides`, `---` alone on a line) in order, a thin rule (`.card__rule`) between two.
 *  - Each side is ONE Markdown text (`marked`, GitHub flavour, a single newline is a line break, as a comment reads,
 *    `comments/markdown.ts`), sanitised by DOMPurify with the comments' profile: no script, style or form control.
 *  - A hidden word (`{{word}}`, `{{1::word}}`) becomes a placeholder in the text BEFORE the Markdown render (a private
 *    use character pair around its number, `markHidden`), so `**bold {{word}} more**`, a hidden word in a list item or
 *    in a link's text render as Markdown does. After DOMPurify, each placeholder in a TEXT node becomes a span:
 *    `.card__hidden` (the word, highlighted or underlined) while it shows, `.card__blank` while it does not.
 *    YAZ-5013 (Yaseen: "never jumping around"): BOTH hold the real word in `.card__word`, so the blank is exactly
 *    the word's width and a show changes only the class. In a blank the word is invisible (`visibility: hidden`), out
 *    of a selection (`user-select: none`), out of the accessibility tree (`aria-hidden`; the blank says "Hidden word"),
 *    and out of a copy (`copyWithoutHidden`).
 *  - `show.sides`: how many sides show (default all); `show.shown`: how many hidden words show, in page order over
 *    the whole card (default all); the blank the next Space shows has `data-next` (YAZ-5053 round 3). The page shows everything (idea 21 is later); the Inbox steps one word, then one
 *    side, at a time (D18).
 *  - `show.fold` (YAZ-5904, `cardFold.ts`): Side 2 and after start hidden, each rule a button ("▸ Side 2")
 *    that opens its side. Every side is drawn all the same: the hidden words keep their numbers, and ⌘F finds in them.
 *  - `[[link]]` is a pill: a group that holds `data-card-link="inner"`, with the label, the unresolved class, the
 *    icon attributes and the vault format's ends `look.link` gives (the page's own pill rules, `wikilinkPlugin.ts`;
 *    YAZ-5792); an `![[embed]]` stays its text; a link to a card (YAZ-5030, `look.link` gives `card`) is the card pill
 *    (`cardPill`): its title between the format's ends, with the card icon.
 *    `look.image` gives an image's URL (the vault's `app://vault/…`, `imageSrc.ts`); Obsidian's `alt|300`
 *    is the width. Without `look`, a link shows its text and an image keeps its source.
 *  - A GFM table (YAZ-5136) is a real table, its hidden words as anywhere else, in a box that scrolls sideways
 *    (`.card__table`); DOMPurify's HTML profile keeps the table tags and `align`, and drops a handler as anywhere.
 *    `card.css` and `table.css` draw it as the page's tables. YAZ-5867: the comment after it (`<!-- table: … -->`)
 *    gives its widths and its whole look — each cell's alignment, fill, text colour, merges, the header row… — as the
 *    page saved them (`tableMarks.ts`, the phone's page's reader too).
 *  - A sound (`![](x.mp3)`, `![[x.mp3]]`; YAZ-5014) is the one-line player, its URL by `look.image`; a board embed
 *    (`![[x.excalidraw]]`, `![[x.drawio]]`; YAZ-5015) is the board's still picture, its file by `look.board` (no
 *    `look.board`: its text; it does not resolve: the unresolved pill). Both are built AFTER DOMPurify from a marker
 *    span, as the hidden words are (`cardMedia.ts`).
 */
import DOMPurify from 'dompurify'
import { Marked, type Token, type TokenizerAndRendererExtension, type Tokens } from 'marked'
import { cardSides, hiddenCount, markHidden } from '@shared/cardText'
import { docsLinkVaultLabel, parseDocsLink } from '@shared/links'
import { highlightContrastToneFromStyle } from '@shared/palette'
import type { HotkeyOverrides } from '@shared/hotkeyBindings'
import type { GestureAction, MouseMods } from '@shared/keys'
import { parseAlt } from '../image/imageSrc'
import { WIKILINK_CLASS, WIKILINK_GROUP_CLASS, cardPill, pillPieces, type PillEnds } from '../wikilink/cardPill'
import { linkClickAction } from '../linkGesture'
import { cardSafety } from './cardSafety'
import { cleanLocal, LOCAL_SRC, localMark, urlOf } from './localOnly'
import { parseTableComment, type TableStyle } from '../table/tableComment'
import { applyTableMarks } from '../table/tableMarks'
import { FOLD_REVEAL_EVENT, onFoldClick, onFoldKey, onFoldReveal, setCardFold } from './cardFold'
import { audioPlayer, boardPicture, isAudioRef, isBoardRef, missingBoard, CARD_AUDIO_ATTR, CARD_BOARD_ATTR, type CardBoardLook } from './cardMedia'

/** How much of the card shows (the Inbox's steps, D18). Absent: everything, as in the page. */
export interface CardShow {
  /** How many sides show, from the first. */
  sides?: number
  /** How many hidden words show, in page order over the whole card. */
  shown?: number
  /** Words shown out of order (YAZ-5049 round 4: a click shows THAT word), by their number over the card. */
  picked?: readonly number[]
  /** The blank the next Space shows (`data-next`), when it is not the first hidden one (round 4: after a click); `null` marks no blank (when the title is the next step, YAZ-5995). */
  next?: number | null
  /**
   * Side 2 and after start folded (YAZ-5904, `cardFold.ts`): each rule is a button, "▸ Side 2". Only the
   * main tabs ask (a page, an embed, a card page, the hover preview, the phone's page, Explore by its own setting); never
   * the Inbox, Preview, Review or Edit card.
   */
  fold?: boolean
}

/** What a `[[link]]` shows: its label, whether it resolves, and the icon attributes of its page (`LinkLook`). */
export interface CardRenderLink {
  label: string
  resolved: boolean
  attrs?: Record<string, string>
  /** A link to a card (YAZ-5030): the card's ID. Its pill is `cardPill`. */
  card?: string
  /** The vault format's pieces before and after the label (YAZ-5792, `pillParts`). Absent: none. */
  ends?: PillEnds
  /** The icon stands on the label (`{icon}{name}`, `pillIconPlace` 'name'); else it is a piece of an end, or nowhere. Absent: on the label. */
  iconOnName?: boolean
}

/** The host's look-ups: the page's link pills and its image URLs. Each absent one leaves the text as written. */
export interface CardLook {
  link?: (inner: string) => CardRenderLink
  image?: (src: string) => string
  /** A board embed's file (YAZ-5015): its root and path, or null when it does not resolve. Absent: the embed's text. */
  board?: CardBoardLook
}

/** On a pill: the raw `inner` of its `[[inner]]`, for the click (`cardBlockView.ts`, `review/cardParts.tsx`). */
export const CARD_LINK_ATTR = 'data-card-link'

/**
 * Where a press on a pill in a card opens its page (idea 6), for the page and the screens alike: a plain click on top
 * (Explore), a bound gesture (⌘-click by default) as the page's links; another modifier, nowhere (null).
 */
export const cardLinkWhere = (event: MouseMods, hotkeys: HotkeyOverrides | undefined): GestureAction | 'explore' | null =>
  linkClickAction({ editable: true }, event, hotkeys) ?? (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ? null : 'explore')

const OPEN = ''
const CLOSE = ''
const PLACEHOLDER_RE = /(\d+)/g

/**
 * The name a mark of this renderer is written under. The Mac: its own name. The phone (YAZ-5280): the secret name of the
 * one allow list, which drops every `data-*` of the text and gives the renderer's marks their names back after the clean.
 */
const mark = (attr: string): string => (cardSafety.local ? localMark(attr) : attr)

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

interface LinkToken extends Tokens.Generic {
  inner: string
  embed: boolean
}

/** `[[inner]]` → a pill span; `![[inner]]` → its text. Before marked's own links, which would read `[x]`. */
const wikilinks: TokenizerAndRendererExtension = {
  name: 'cardLink',
  level: 'inline',
  start(src) {
    const at = src.indexOf('[[')
    return at < 0 ? undefined : at > 0 && src[at - 1] === '!' ? at - 1 : at
  },
  tokenizer(src) {
    const m = /^(!?)\[\[([^[\]\n]+?)\]\]/.exec(src)
    return m === null ? undefined : ({ type: 'cardLink', raw: m[0], inner: m[2], embed: m[1] === '!' } as LinkToken)
  },
  renderer(token) {
    const { inner, embed, raw } = token as LinkToken
    // A sound or a board: a marker span DOMPurify keeps as text, built into its DOM after (`applyLook`).
    if (embed && isAudioRef(inner)) return `<span ${mark(CARD_AUDIO_ATTR)}="${escapeHtml(inner.split('|')[0].trim())}">${escapeHtml(raw)}</span>`
    if (embed && isBoardRef(inner)) return `<span ${mark(CARD_BOARD_ATTR)}="${escapeHtml(inner)}">${escapeHtml(raw)}</span>`
    return embed ? escapeHtml(raw) : `<span class="wikilink" ${mark(CARD_LINK_ATTR)}="${escapeHtml(inner)}">${escapeHtml(inner)}</span>`
  },
}

const markdown = new Marked({ gfm: true, breaks: true })
// A task box is a glyph, as in a comment: no `<input>` survives the sanitiser.
markdown.use({ extensions: [wikilinks], renderer: { checkbox: ({ checked }) => (checked ? '☑ ' : '☐ ') } })

const PURIFY = { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea'] }

let purifier: ReturnType<typeof DOMPurify> | null = null
/** The card's own DOMPurify copy: hooks another part of the app adds to the shared one never reach it. */
function sanitize(html: string): DocumentFragment {
  // The phone (YAZ-5209): local media only, by the one allow list of `localOnly.ts`. The Mac never sets it.
  if (cardSafety.local) return cleanLocal(html)
  purifier ??= DOMPurify(window)
  return purifier.sanitize(html, { ...PURIFY, RETURN_DOM_FRAGMENT: true })
}

/** One hidden word's Markdown as a sanitised fragment. */
const inlineOf = (text: string): DocumentFragment => sanitize(markdown.parseInline(text, { async: false }))

/** A column's least width in the page's tables, px (`tableColumnResize.ts`: prosemirror-tables' `cellMinWidth`). */
const CELL_MIN_WIDTH = 24

/** A raw HTML `<table>` in the text: a table of the render that has no comment of the page's. */
const HTML_TABLE = /<table\b/gi

/**
 * The look the page editor saved for each table of `tokens`, in page order: the `<!-- table: … -->` comment right
 * after a table (`tableComment.ts`, the page's one reader), whole (YAZ-5867: it was its `widths` only, YAZ-5136
 * round 2). `null`: no comment. A raw HTML table counts as a table with none, so the next ones keep their own.
 */
function tableStyles(tokens: readonly Token[], out: Array<TableStyle | null> = []): Array<TableStyle | null> {
  tokens.forEach((token, at) => {
    if (token.type === 'table') {
      const next = tokens[at + 1]
      out.push(next?.type === 'html' ? parseTableComment(next.raw) : null)
      return
    }
    if (token.type === 'html') out.push(...Array<null>(token.raw.match(HTML_TABLE)?.length ?? 0).fill(null))
    if (token.type === 'list') for (const item of (token as Tokens.List).items) tableStyles(item.tokens, out)
    else if ('tokens' in token && Array.isArray(token.tokens)) tableStyles(token.tokens, out)
  })
  return out
}

/**
 * The saved widths on a read table, as the page's tables take them (prosemirror-tables): a `<col>` per column, and
 * a fixed layout; a table with every column sized is their sum wide, one with an `auto` column fills its box and is
 * at least the sum (an `auto` column counted at `CELL_MIN_WIDTH`). Set after DOMPurify, from numbers only.
 */
function sizeTable(table: HTMLTableElement, own: ReadonlyArray<number | null>): void {
  if (!own.some((w) => w !== null)) return
  const columns = table.rows[0]?.cells.length ?? 0
  const group = document.createElement('colgroup')
  let sum = 0
  for (let c = 0; c < columns; c++) {
    const w = own[c] ?? null
    const col = document.createElement('col')
    if (w !== null) col.style.width = `${w}px`
    group.append(col)
    sum += w ?? CELL_MIN_WIDTH
  }
  table.prepend(group)
  table.dataset.sized = ''
  if (Array.from({ length: columns }, (_, c) => own[c] ?? null).every((w) => w !== null)) table.style.width = `${sum}px`
  else table.style.minWidth = `${sum}px`
}

/**
 * One side's Markdown as a sanitised fragment, each table with the look the page saved (YAZ-5867): its widths, then
 * its marks (`tableMarks.ts`, the phone's page reads them too; `card.css` draws them). Both after DOMPurify, from the
 * parser's values only. The widths first: a merge takes cells out of the header row they count.
 */
function sideOf(text: string): DocumentFragment {
  const tokens = markdown.lexer(text)
  const styles = tableStyles(tokens)
  const fragment = sanitize(markdown.parser(tokens))
  fragment.querySelectorAll('table').forEach((table, at) => {
    const style = styles[at]
    if (style == null) return
    sizeTable(table, style.widths)
    applyTableMarks(table, style)
    lookVars(table)
  })
  return fragment
}

/** The variable a header part's value sets (`cardTable.css`'s mapping, as values: the eager CSS stays small). */
const HEADER_VARS: Record<string, (value: string) => Record<string, string>> = {
  color: (v): Record<string, string> => (v.startsWith('#') ? { hue: v, scale: '1' } : { hue: v === 'gray' ? 'initial' : `var(--table-fill-solid-${v})`, scale: v === 'gray' ? '1' : v === 'black' ? '5' : '2.5', 'auto-ink': 'initial' }),
  strength: (v): Record<string, string> => ({ strength: String({ off: 0, light: 6, medium: 12, strong: 20 }[v] ?? 6), ...(v === 'off' ? { 'auto-ink': 'initial' } : {}) }),
  weight: (v) => ({ weight: v === 'regular' ? '400' : 'initial' }),
  text: (v): Record<string, string> => (v === 'muted' || v === 'full' ? { mute: v === 'muted' ? '1' : '0', ink: 'initial', ...(v === 'muted' ? { 'auto-ink': 'initial' } : {}) } : { ink: v === 'white' ? '#fff' : v.startsWith('#') ? v : `var(--table-text-${v})` }),
}

/**
 * A card's read table (YAZ-5867): the variables its marks name, set from the parser's values. The header and subheader
 * rows' parts as `cardTable.css`'s variables (`--table-header-hue` …, `--table-subheader-hue` …), which its header rule
 * and `card.css` paint; each cell's fill and named text colour as `--cell-fill` and `--cell-ink` (`card.css`). A phone
 * page's own rules (`tables.css`) read none of them.
 */
function lookVars(table: HTMLTableElement): void {
  for (const row of ['header', 'subheader'])
    for (const [part, vars] of Object.entries(HEADER_VARS)) {
      const value = table.getAttribute(`data-${row}-${part}`)
      if (value !== null) for (const [name, v] of Object.entries(vars(value))) table.style.setProperty(`--table-${row}-${name}`, v)
    }
  for (const cell of table.querySelectorAll<HTMLElement>('[data-fill], [data-color]')) {
    const fill = cell.getAttribute('data-fill')
    if (fill !== null) cell.style.setProperty('--cell-fill', fill.startsWith('#') ? 'var(--table-fill-custom)' : `var(--table-fill-${fill})`)
    const color = cell.getAttribute('data-color')
    if (color !== null && !color.startsWith('#')) cell.style.setProperty('--cell-ink', `var(--table-text-${color})`)
  }
}

/** Each table of `root` in a box that scrolls sideways (YAZ-5136): a wide table scrolls in the card, not the view. */
function boxTables(root: ParentNode): void {
  for (const table of root.querySelectorAll('table')) {
    const box = document.createElement('div')
    box.className = 'card__table'
    table.replaceWith(box)
    box.append(table)
  }
}

/** The text nodes of `root` that hold a placeholder. */
function placeholderTexts(root: Node): Text[] {
  const found: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) if (node.nodeValue?.includes(OPEN) === true) found.push(node as Text)
  return found
}

/** Each placeholder of `root` as its hidden word: the word highlighted while it shows (`open`), else a blank; `next` the marked blank. */
function fillHidden(root: Node, words: readonly string[], open: (n: number) => boolean, next: number): void {
  for (const text of placeholderTexts(root)) {
    const value = text.nodeValue ?? ''
    const out = document.createDocumentFragment()
    let from = 0
    for (const m of value.matchAll(PLACEHOLDER_RE)) {
      if (m.index > from) out.append(value.slice(from, m.index))
      const n = Number(m[1])
      const word = words[n] ?? ''
      // The same two spans either way (YAZ-5013): only the class (and what a screen reader hears) differs.
      const span = document.createElement('span')
      const inner = document.createElement('span')
      inner.className = 'card__word'
      inner.append(inlineOf(word))
      span.className = open(n) ? 'card__hidden' : 'card__blank'
      if (!open(n)) {
        span.setAttribute('role', 'img')
        span.setAttribute('aria-label', 'Hidden word')
        inner.setAttribute('aria-hidden', 'true')
      }
      span.dataset.hidden = String(n)
      // YAZ-5053 round 3: the blank the next Space shows (the Inbox's step, never computed again elsewhere).
      if (n === next) span.dataset.next = ''
      span.append(inner)
      out.append(span)
      from = m.index + m[0].length
    }
    if (from < value.length) out.append(value.slice(from))
    text.replaceWith(out)
  }
  // A placeholder in an attribute (an image's alt): the word, or nothing while it hides.
  for (const el of (root as ParentNode).querySelectorAll<HTMLElement>('[alt], [title]')) {
    for (const name of ['alt', 'title']) {
      const value = el.getAttribute(name)
      if (value?.includes(OPEN) === true) el.setAttribute(name, value.replace(PLACEHOLDER_RE, (_, n: string) => (open(Number(n)) ? (words[Number(n)] ?? '') : '…')))
    }
  }
}

const BLANK = '.card__blank'
const BLOCK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|TR|UL|OL)$/

/** The plain text of copied nodes: a line break for `<br>` and after each block. */
function plainText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? ''
  const el = node as Element
  if (el.tagName === 'BR') return '\n'
  const inner = [...node.childNodes].map(plainText).join('')
  return node.nodeType === Node.ELEMENT_NODE && BLOCK.test(el.tagName) && !inner.endsWith('\n') ? `${inner}\n` : inner
}

/**
 * A copy of a selection over a blank (YAZ-5013): the blank's word stays out. `user-select: none` keeps it out of the
 * browser's own copy; this covers a selection that starts or ends inside it. A selection with no blank is the browser's.
 */
/** A folded side (YAZ-5904, `cardFold.ts`). */
const FOLDED = '.card__side[hidden]'

export function copyWithoutHidden(event: ClipboardEvent): void {
  const box = event.currentTarget
  const selection = document.getSelection()
  if (!(box instanceof Element) || selection === null || selection.rangeCount === 0 || event.clipboardData === null) return
  const range = selection.getRangeAt(0)
  if (![...box.querySelectorAll(`${BLANK}, ${FOLDED}`)].some((blank) => range.intersectsNode(blank))) return
  const common = range.commonAncestorContainer
  const inBlank = (common instanceof Element ? common : common.parentElement)?.closest(`${BLANK}, ${FOLDED}`) != null
  const part = inBlank ? document.createDocumentFragment() : range.cloneContents()
  for (const blank of part.querySelectorAll(BLANK)) blank.replaceChildren()
  // YAZ-5904: a folded side does not show, so it does not copy.
  for (const side of part.querySelectorAll(FOLDED)) side.remove()
  const html = document.createElement('div')
  html.append(part.cloneNode(true))
  event.preventDefault()
  event.stopPropagation()
  event.clipboardData.setData('text/plain', plainText(part).replace(/\n$/, ''))
  event.clipboardData.setData('text/html', html.innerHTML)
}

const NO_ENDS: PillEnds = { head: null, tail: null }

/**
 * The pills of `root` drawn again by `look`: each pill is made new, a group (`wikilink-group`) that holds the link
 * (`data-card-link`, what a click finds) and the pill's pieces — the format's head, the name, its tail (YAZ-5792). The
 * name: `wikilink`, `wikilink--unresolved` when it does not resolve, and the icon's attributes, its `class` ADDED to
 * those (YAZ-4974: it replaced `wikilink`, so the pill lost its look) when the icon stands on the name; else the icon is
 * a piece of an end. A link to a card is the card pill (`cardPill`). A pill made new drops the icon of the page it no
 * longer opens.
 */
export function refreshCardLook(root: ParentNode, look: CardLook | undefined): void {
  if (look?.link === undefined) return
  for (const pill of root.querySelectorAll<HTMLElement>(`[${CARD_LINK_ATTR}]`)) {
    const inner = pill.getAttribute(CARD_LINK_ATTR) ?? ''
    const shown = look.link(inner)
    const ends = shown.ends ?? NO_ENDS
    const onName = shown.iconOnName ?? true
    let next: HTMLElement
    if (shown.card !== undefined) next = cardPill(shown.label, ends, onName)
    else {
      const { class: icon, ...attrs } = shown.attrs ?? {}
      const cls = shown.resolved ? WIKILINK_CLASS : `${WIKILINK_CLASS} wikilink--unresolved`
      const name = document.createElement('span')
      if (onName) for (const [key, value] of Object.entries(attrs)) name.setAttribute(key, value)
      name.className = onName && icon !== undefined ? `${cls} ${icon}` : cls
      name.textContent = shown.label
      next = document.createElement('span')
      next.className = WIKILINK_GROUP_CLASS
      next.append(...pillPieces(ends, name, cls, shown.attrs))
    }
    next.setAttribute(CARD_LINK_ATTR, inner)
    pill.replaceWith(next)
  }
}

/** On the phone: a picture's address from `look.image` that is not the app's own bytes, never set as `src` (YAZ-5242). */
export const CARD_SRC_ATTR = 'data-card-src'

/** A picture's source as written: its `src`, or on the phone (local media only) its vault path, `data-local-src`. */
const srcOf = (img: Element): string | null => img.getAttribute('src') ?? img.getAttribute(LOCAL_SRC)

/** The sounds of `root` as players and its board embeds as pictures (YAZ-5014, YAZ-5015): made after the sanitiser. */
function buildMedia(root: ParentNode, look: CardLook | undefined): void {
  const url = (src: string) => (look?.image === undefined ? src : look.image(src))
  for (const marker of root.querySelectorAll<HTMLElement>(`span[${CARD_AUDIO_ATTR}]`)) {
    const src = marker.getAttribute(CARD_AUDIO_ATTR) ?? ''
    marker.replaceWith(audioPlayer(url(src), src.slice(src.lastIndexOf('/') + 1)))
  }
  for (const img of root.querySelectorAll('img')) {
    const src = srcOf(img)
    if (src === null || !isAudioRef(src)) continue
    let name = src.split(/[?#]/)[0]
    name = name.slice(name.lastIndexOf('/') + 1)
    try {
      name = decodeURIComponent(name)
    } catch {
      // As written.
    }
    img.replaceWith(audioPlayer(url(src), name))
  }
  if (look?.board === undefined) return
  for (const marker of root.querySelectorAll<HTMLElement>(`span[${CARD_BOARD_ATTR}]`)) {
    const inner = marker.getAttribute(CARD_BOARD_ATTR) ?? ''
    const file = look.board(inner)
    marker.replaceWith(file === null ? missingBoard(inner) : boardPicture(inner, file.root, file.path, file.picture))
  }
}

/** The pills' labels and looks, and the images' URLs and widths, by `look`. */
function applyLook(root: ParentNode, look: CardLook | undefined): void {
  buildMedia(root, look)
  refreshCardLook(root, look)
  // Portable Docs links in Review/Inbox cards (YAZ-6786 W2): post-DOMPurify pill class + subtle vault badge.
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const target = parseDocsLink(anchor.getAttribute('href') ?? '')
    if (target === null) continue
    anchor.classList.add(WIKILINK_CLASS, 'link-pill', 'link-pill--docs', 'link-pill--first', 'link-pill--last')
    if (anchor.querySelector('.link-pill__vault') === null) {
      const badge = document.createElement('span')
      badge.className = 'link-pill__vault'
      badge.textContent = ` (${docsLinkVaultLabel(target)})`
      anchor.append(badge)
    }
  }
  for (const img of root.querySelectorAll('img')) {
    if (img.classList.contains('card__board-img')) continue
    const src = srcOf(img)
    img.removeAttribute(LOCAL_SRC)
    if (src !== null && look?.image !== undefined) {
      const url = look.image(src)
      // The phone (YAZ-5242): an address is set only when it is the app's own bytes; any other stays a mark
      // (`data-card-src`) that the phone's card turns into its bytes or a calm line. The Mac sets it as before.
      if (cardSafety.local && urlOf(url).kind !== 'own') {
        img.removeAttribute('src')
        img.setAttribute(CARD_SRC_ATTR, url)
      } else img.setAttribute('src', url)
    }
    const { text, width } = parseAlt(img.getAttribute('alt') ?? '')
    img.setAttribute('alt', text)
    if (width !== null) img.setAttribute('width', String(width))
  }
}

/**
 * The card `text` (its raw Markdown between the fences) as an element: `div.card__sides`, a
 * `div.card__side` for each side that shows, a `div.card__rule` between two. See the header.
 */
export function renderCard(text: string, show: CardShow = {}, look?: CardLook): HTMLElement {
  const sides = cardSides(text)
  const count = Math.max(1, Math.min(sides.length, show.sides ?? sides.length))
  const shown = show.shown ?? Number.POSITIVE_INFINITY
  const picked = show.picked ?? []
  const open = (n: number): boolean => n < shown || picked.includes(n)
  const next = show.next === undefined ? shown : (show.next ?? -1)
  const out = document.createElement('div')
  out.className = 'card__sides'
  out.addEventListener('copy', copyWithoutHidden)
  out.addEventListener('click', onFoldClick)
  out.addEventListener('keydown', onFoldKey)
  // YAZ-5923: Next change rang a glow in a folded side: the side opens.
  out.addEventListener(FOLD_REVEAL_EVENT, onFoldReveal)
  let from = 0
  for (let i = 0; i < count; i++) {
    const words: string[] = []
    const marked = markHidden(
      sides[i],
      (word, n) => {
        words[n] = word
        return `${OPEN}${n}${CLOSE}`
      },
      from,
    )
    const side = document.createElement('div')
    side.className = 'card__side'
    side.dataset.side = String(i)
    side.append(sideOf(marked))
    boxTables(side)
    fillHidden(side, words, open, next)
    applyLook(side, look)
    // Auto-contrast text tone on solid / >=50% custom hex highlights inside cards (YAZ-6733, YAZ-6739).
    for (const markEl of side.querySelectorAll<HTMLElement>('mark[style]')) {
      const tone = highlightContrastToneFromStyle(markEl.style.backgroundColor)
      if (tone !== null) markEl.setAttribute('data-mark-tone', tone)
    }
    if (i > 0) {
      const rule = document.createElement('div')
      rule.className = 'card__rule'
      rule.setAttribute('role', 'separator')
      out.append(rule)
    }
    out.append(side)
    from += hiddenCount(sides[i])
  }
  if (show.fold === true) setCardFold(out, true)
  return out
}
