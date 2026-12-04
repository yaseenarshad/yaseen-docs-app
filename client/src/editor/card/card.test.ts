/**
 * The card block in the page (YAZ-4961), against a real editor (`createCrepe`): the slash row and its ID, the card
 * line's round trip, the ⋯ menu, the pills, the outside write of the sweep, and the one render function the Inbox reuses.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx } from '@milkdown/kit/core'
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state'
import { undo, undoDepth } from '@milkdown/kit/prose/history'
import type { EditorView } from '@milkdown/kit/prose/view'
import { createCrepe, getMarkdownForSave, cardLook, type CreateCrepeOptions } from '../createCrepe'
import { applyExternalMarkdown } from '../external/applyExternalMarkdown'
import { createWikilinkResolveSource } from '../wikilink/wikilinkPlugin'
import { createViewOnlyLinkSource } from '../wikilink/viewOnlyLinkSource'
import { CrepeFeature } from '../crepe'
import { features } from '../featureConfig'
import { confirmResetHistory } from './testResetHistory'
import { CARD_OPEN, cardLanguage, cardBlockViewAt, setCardEditorKind, type CardOpenRequest } from './cardBlockView'
import { refreshCardLook, renderCard } from './cardRender'
import { READ_ONLY_EDIT, type ReadOnlyEditEvent } from '../readOnlyEdit'
import { CARD_PREVIEW, landOnCard, pageCardIn, takeCardLanding, type CardPreviewRequest } from './cardOpen'
import { FLASH_FRAMES } from '../toc/tocMotion'
import { pageCards } from '@shared/cardLine'
import { DEFAULT_REVIEW_SETTINGS } from '@shared/reviews'
import type { CardTitleMarkShow } from '@shared/cardTitleAt'
import { redrawCardHeads } from '../../review/cardHeadMarks'


/** A read-only page's ⋯ writes the card line to the file (`changeCardLine`): here it is only heard. */
const fileWrites = vi.hoisted(() => [] as Array<{ path: string; id: string; index: number | undefined; line: string | null }>)
vi.mock('../../review/cardFile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../review/cardFile')>()),
  changeCardLine: async (path: string, id: string, change: (l: import('@shared/cardLine').CardLine) => import('@shared/cardLine').CardLine, index?: number) => {
    const { formatCardLine, parseCardLine } = await import('@shared/cardLine')
    fileWrites.push({ path, id, index, line: formatCardLine(change(parseCardLine('<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->')!)) })
  },
}))

/** The page's file for the Reviews delete (YAZ-5000): the real card-line transforms, on bytes in memory. */
const disk = vi.hoisted(() => new Map<string, string>())
vi.mock('../../views/writeProperty', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../views/writeProperty')>()),
  transformFile: async (path: string, transform: (content: string) => string) => {
    const next = transform(disk.get(path) ?? '')
    disk.set(path, next)
    return { mtime: 1, content: next }
  },
}))

const mounted: Array<{ crepe: Crepe; root: HTMLElement }> = []

afterEach(async () => {
  setCardEditorKind('page')
  while (mounted.length > 0) {
    const current = mounted.pop()!
    await current.crepe.destroy()
    current.root.remove()
  }
})

/** An index that knows one page, "France", in a vault that gives IDs (or not). */
function vault(ids: boolean) {
  const source = createWikilinkResolveSource()
  source.update((target) => (target === 'France' ? '/v/France.md' : null), [], [], ids, ids ? ['WIKI'] : [])
  return source
}

async function mount(markdown: string, opts: Partial<CreateCrepeOptions> = {}): Promise<{ crepe: Crepe; root: HTMLElement; view: EditorView }> {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const crepe = createCrepe({ root, defaultValue: markdown, image: { root: '/v', pagePath: '/v/Page.md' }, ...opts })
  await crepe.create()
  mounted.push({ crepe, root })
  const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
  view.hasFocus = () => true
  return { crepe, root, view }
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/** Types `typed` as the whole text of the first paragraph, the caret after it (the slash menu's own way in). */
async function typeSlash(view: EditorView, typed: string): Promise<void> {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.firstChild!.nodeSize - 1)).insertText(typed))
  await tick(10)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1 + typed.length)))
}

const slashRows = (root: HTMLElement) => [...(root.querySelector('.milkdown-slash-menu')?.querySelectorAll('.menu-group li') ?? [])].map((li) => li.textContent?.trim() ?? '')

/** The first card's position. */
function cardPos(view: EditorView): number {
  let at = -1
  view.state.doc.descendants((node, pos) => {
    if (at === -1 && node.type.name === 'code_block' && node.attrs.language === 'card') at = pos
    return at === -1
  })
  return at
}

const CARD = '```card\nWhat is the capital of {{France}}?\n---\nParis\n```\n'

/** A click-twice row (YAZ-5966): armed by its first click, it says "Click again to …"; a second click runs it. */
const armed = (row: HTMLElement): boolean => row.isConnected && /ctx-menu__item--armed/.test(row.className)

/**
 * After a row's first click: a click-twice row (YAZ-5966) gets its second click; a row that asks in place (YAZ-5697,
 * the file rows) gets its answer, once the ask shows (the ask is a lazy chunk).
 */
async function answerAsk(row?: HTMLElement): Promise<void> {
  if (row !== undefined && armed(row)) return row.click()
  await new Promise((r) => setTimeout(r, 0))
  await vi.waitFor(() => void 0)
  const ask = document.querySelector('.ctx-menu__ask')
  if (ask === null) return
  ;[...ask.querySelectorAll<HTMLButtonElement>('button')].at(-1)!.click()
}

describe('the "Card" slash row (D1, idea 9)', () => {
  it('/card and /card find one row in a vault with IDs; it inserts a card that starts with its title line and takes its ID at once, and one ⌘Z removes it', async () => {
    // The raw-text fallback (YAZ-5026: `setCardEditorKind('code')`); the page's editor is `cardEditor.test.ts`.
    setCardEditorKind('code')
    let mint = (_path: string): Promise<string> => Promise.resolve('WIKI-512')
    const mintId = vi.fn((path: string) => mint(path))
    const { crepe, root, view } = await mount('x\n', { wikilinks: vault(true), cards: { path: '/v/Page.md', mintId } })
    for (const typed of ['/card', '/card']) {
      await typeSlash(view, typed)
      await vi.waitFor(() => expect(slashRows(root)).toEqual(['Card']))
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(cardPos(view)).toBe(0))
    expect(mintId).toHaveBeenCalledWith('/v/Page.md')
    // The card is edited at once: Crepe's code editor in the card, the caret in its text.
    expect(cardBlockViewAt(view, 0)?.editing).toBe(true)
    expect(view.state.selection.$from.parent.attrs.language).toBe('card')
    // YAZ-5308: the card starts empty, its title on its card line (none yet); the caret in its text.
    expect(view.state.selection.from).toBe(1)
    // The ID and created stamp land without any sweep, on the line under the fence.
    await vi.waitFor(() => expect(getMarkdownForSave(crepe)).toMatch(/^```card\n```\n<!-- card: WIKI-512, created \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z -->\n$/))
    // The ID is out of the undo history: one ⌘Z takes the card away whole.
    undo(view.state, view.dispatch)
    expect(cardPos(view)).toBe(-1)
    // A door that fails still stamps created on the new card.
    mint = () => Promise.reject(new Error('no IDs'))
  })

  it('/card without mintId still stamps created on the new inline card', async () => {
    setCardEditorKind('code')
    const { crepe, root, view } = await mount('x\n', { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    await typeSlash(view, '/card')
    await vi.waitFor(() => expect(slashRows(root)).toEqual(['Card']))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(cardPos(view)).toBe(0))
    await vi.waitFor(() => expect(getMarkdownForSave(crepe)).toMatch(/^```card\n```\n<!-- card: created \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z -->\n$/))
  })

  it('hides in a vault without IDs, and in an editor whose host gives no cards', async () => {
    const plain = await mount('x\n', { wikilinks: vault(false), cards: { path: '/v/Page.md', mintId: () => Promise.resolve('WIKI-1') } })
    await typeSlash(plain.view, '/card')
    await tick(60)
    expect(slashRows(plain.root)).not.toContain('Card')
    await typeSlash(plain.view, '/code')
    await vi.waitFor(() => expect(slashRows(plain.root)).toContain('Code'))
    const noHost = await mount('x\n', { wikilinks: vault(true) })
    await typeSlash(noHost.view, '/code')
    await vi.waitFor(() => expect(slashRows(noHost.root)).toContain('Code'))
    expect(slashRows(noHost.root)).not.toContain('Card')
  })

  it('D8: in a vault without IDs a ```card block is a plain code block: no card head, no ⋯, no Edit card', async () => {
    const { root } = await mount(`${CARD}<!-- card: WIKI-7 -->\n`, { wikilinks: vault(false), cards: { path: '/v/Page.md' } })
    expect(root.querySelector('.card')).toBeNull()
    expect(root.querySelector('.milkdown-code-block')).not.toBeNull()
  })

  it('YAZ-5937: a page drawn before the index lands (the page open at startup) draws its card as a card when the index says the vault gives IDs; a vault that says no IDs draws it as code again', async () => {
    // The app's source before the first index: no resolver, `ids` false.
    const source = createWikilinkResolveSource()
    const { root } = await mount(`${CARD}<!-- card: WIKI-7 -->\n`, { wikilinks: source, cards: { path: '/v/Page.md' } })
    source.update((target) => (target === 'France' ? '/v/France.md' : null), [], [], true, ['WIKI'])
    await tick(10)
    expect(root.querySelector('.card')).not.toBeNull()
    expect(root.querySelector('.card .card__id')?.textContent).toBe('WIKI-7')
    // The vault's IDs go off (Settings): the block is a code block again (D8).
    source.update((target) => (target === 'France' ? '/v/France.md' : null), [], [], false, [])
    await tick(10)
    expect(root.querySelector('.card')).toBeNull()
    expect(root.querySelector('.milkdown-code-block')).not.toBeNull()
  })
})

describe('the card line (load and save)', () => {
  it('joins the block on load and comes back byte for byte on save: unknown parts, a card in a bullet, a code comment, other code untouched', async () => {
    const md = [
      'Intro',
      '',
      '```card',
      'What is **the {{capital}} of** [[France]]?',
      '---',
      'Paris',
      '```',
      '<!-- card: WIKI-5, 2026-11-12T14:05:00.000Z good, mochi abc,  off -->',
      '<!-- code: width 900 -->',
      '',
      '* A bullet',
      '',
      '  ```card',
      '  Q',
      '  ```',
      '  <!-- card: WIKI-6 -->',
      '',
      '```js',
      'const card = 1',
      '```',
      '',
    ].join('\n')
    const { crepe, view } = await mount(md)
    const lines: unknown[] = []
    view.state.doc.descendants((node) => {
      if (node.type.name === 'code_block') lines.push([node.attrs.language, node.attrs.cardLine])
    })
    // The lines are the cards' attributes, not HTML blocks of the page (so line numbers match the worker, idea 29).
    expect(lines).toEqual([
      ['card', '<!-- card: WIKI-5, 2026-11-12T14:05:00.000Z good, mochi abc,  off -->'],
      ['card', '<!-- card: WIKI-6 -->'],
      ['js', null],
    ])
    expect(view.dom.querySelectorAll('.milkdown-html-block, [data-type="html"]')).toHaveLength(0)
    expect(getMarkdownForSave(crepe)).toBe(md)
  })
})

describe('a card fence never closed (the look-by-eye item 1)', () => {
  it('draws as a card, and the first save writes its closing fence: then the index reads it as a card and the sweep gives its ID', async () => {
    const { crepe, root } = await mount('Intro\n\n```card\nFront\n---\nBack')
    expect(root.querySelector('.card')).not.toBeNull()
    const saved = getMarkdownForSave(crepe)
    expect(saved).toBe('Intro\n\n```card\nFront\n---\nBack\n```\n')
    expect(pageCards(saved).map((c) => c.text)).toEqual(['Front\n---\nBack'])
  })
})

describe('the card in the page', () => {
  it('draws the head and the sides; hidden words highlighted; a link is the page pill that opens in Explore, ⌘-click in a tab', async () => {
    const follow: Array<[string, string]> = []
    const { view } = await mount(CARD.replace('{{France}}', '{{France}} ([[France]], [[Gone]])'), {
      wikilinks: vault(true),
      wikilinkNav: { root: '/v', createFolder: () => '', openCurrent: (p) => follow.push(['thisTab', p]), openBackground: (p) => follow.push(['backgroundTab', p]), openExplore: (p) => follow.push(['explore', p]), onNotice: () => {} },
    })
    const card = view.dom.querySelector<HTMLElement>('.card')!
    // The title is off the card line (YAZ-5308), in the band under the head (YAZ-5308 A3): this card has none, so it has
    // no band, and the head never says "Untitled card"; its first line is its question, in the body, its word hidden there.
    const shown = (el: Element | null) => [...(el?.children ?? [])].filter((c) => !(c as HTMLElement).hidden).map((c) => c.textContent).join('')
    expect(shown(card.querySelector('.card__head'))).toBe('Edit card⋯')
    expect(card.querySelector<HTMLElement>('.card-band')?.hidden).toBe(true)
    expect([...card.querySelectorAll('.card__side')].map((side) => side.textContent?.trim())).toEqual(['What is the capital of France (France, Gone)?', 'Paris'])
    expect(card.querySelector('.card__rule')).not.toBeNull()
    expect(card.querySelector('.card__hidden')?.textContent).toBe('France')
    // No CodeMirror until "Edit card" (idea 25).
    expect(card.querySelector('.cm-editor')).toBeNull()
    const [found, gone] = [...card.querySelectorAll<HTMLElement>('.wikilink')]
    expect(found.classList.contains('wikilink--unresolved')).toBe(false)
    expect(gone.classList.contains('wikilink--unresolved')).toBe(true)
    found.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    found.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, metaKey: true }))
    expect(follow).toEqual([
      ['explore', '/v/France.md'],
      ['backgroundTab', '/v/France.md'],
    ])
  })

  it('YAZ-5015: a board embed is its picture, and a click opens the board in Explore as its link (⌘-click a tab); YAZ-5014: a press on a sound`s player selects no card', async () => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    try {
      const follow: Array<[string, string]> = []
      // A board is a view-only file: its link resolves through the view-only catalog, as in the app.
      const viewOnlyLinks = createViewOnlyLinkSource()
      viewOnlyLinks.update({ entries: [], resolve: (target: string) => (target === 'Card loop.excalidraw' ? '/v/Card loop.excalidraw' : null) } as never)
      const { view } = await mount('```card\nThe loop\n---\n![[Card loop.excalidraw]] ![[tone.mp3]]\n```\n', {
        wikilinks: vault(true),
        viewOnlyLinks,
        wikilinkNav: { root: '/v', createFolder: () => '', openCurrent: (p) => follow.push(['thisTab', p]), openBackground: (p) => follow.push(['backgroundTab', p]), openExplore: (p) => follow.push(['explore', p]), onNotice: () => {} },
      })
      const card = view.dom.querySelector<HTMLElement>('.card')!
      const board = card.querySelector<HTMLElement>('.card__board')!
      expect(board.querySelector('img')?.getAttribute('loading')).toBe('lazy')
      board.querySelector('img')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      board.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, metaKey: true }))
      expect(follow).toEqual([
        ['explore', '/v/Card loop.excalidraw'],
        ['backgroundTab', '/v/Card loop.excalidraw'],
      ])
      card.querySelector('.card__audio-name')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      expect(card.classList.contains('ProseMirror-selectednode')).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('D20: the head shows the card ID first, small and grey; a click copies it and opens nothing; a card with no ID shows none', async () => {
    const { root } = await mount(`${CARD}<!-- card: WIKI-7 -->\n`, { cards: { path: '/v/Page.md' } })
    const id = root.querySelector<HTMLButtonElement>('.card__head > .card__id:first-child')!
    expect([id.textContent, id.hidden]).toEqual(['WIKI-7', false])
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const opened: unknown[] = []
    const onOpen = (e: Event) => opened.push(e)
    document.addEventListener(CARD_OPEN, onOpen)
    id.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    document.removeEventListener(CARD_OPEN, onOpen)
    expect(writeText).toHaveBeenCalledExactlyOnceWith('WIKI-7')
    expect(opened).toEqual([])
    const bare = await mount(CARD, { cards: { path: '/v/Page.md' } })
    expect(bare.root.querySelector<HTMLButtonElement>('.card__id')?.hidden).toBe(true)
  })

  it('YAZ-5164: each of the page\'s own cards carries its ID (`data-page-card`, `data-card-id`); Explore finds a card by its ID, its index only for one with none', async () => {
    const { root } = await mount(`${CARD}<!-- card: WIKI-7 -->\n\n${CARD}<!-- card: WIKI-8 -->\n\n${CARD}`, { cards: { path: '/v/Page.md' } })
    const own = [...root.querySelectorAll<HTMLElement>('.card')]
    expect(own.map((c) => [c.dataset.pageCard, c.dataset.cardId])).toEqual([['', 'WIKI-7'], ['', 'WIKI-8'], ['', undefined]])
    // By ID, whatever the index says (an index read before a card was added above it).
    expect(pageCardIn(root, { id: 'WIKI-8', index: 0 })).toBe(own[1])
    expect(pageCardIn(root, { id: 'wiki-404', index: 1 })).toBeNull()
    // A card with no ID yet: its place.
    expect(pageCardIn(root, { id: null, index: 2 })).toBe(own[2])
  })

  it('YAZ-5152: ⋯ › Preview, P on the selected card, and Edit card\'s Preview each send the one preview ask, with the card as shown (the typed text in Edit card); none writes', async () => {
    const { crepe, root, view } = await mount(`${CARD}<!-- card: WIKI-7, notitle, 2026-11-12T14:05:00.000Z good -->\n`, { cards: { path: '/v/Page.md' } })
    const asks: CardPreviewRequest[] = []
    document.addEventListener(CARD_PREVIEW, (e) => asks.push((e as CustomEvent<CardPreviewRequest>).detail))
    const before = getMarkdownForSave(crepe)
    root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    const row = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => b.textContent?.startsWith('Preview'))!
    expect(row.textContent).toContain('P')
    row.click()
    expect(asks).toEqual([{ path: '/v/Page.md', id: 'WIKI-7', text: 'What is the capital of {{France}}?\n---\nParis', title: '', notitle: true, reviews: [{ at: '2026-11-12T14:05:00.000Z', rating: 'good' }], properties: {} }])
    // P with the card selected: Preview, and the card is not typed over.
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, cardPos(view))))
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true, cancelable: true }))
    expect(asks).toHaveLength(2)
    expect(getMarkdownForSave(crepe)).toBe(before)
    // Edit card: its head has Preview beside Done (none while reading).
    const preview = () => root.querySelector<HTMLButtonElement>('.card__preview')!
    expect(preview().hidden).toBe(true)
    cardBlockViewAt(view, cardPos(view))!.edit()
    expect(preview().hidden).toBe(false)
    preview().dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    expect(asks).toHaveLength(3)
    expect(asks[2].text).toContain('What is the capital of {{France}}?')
    expect(getMarkdownForSave(crepe)).toBe(before)
  })

  it('YAZ-5697 round 2, YAZ-5966: the ⋯ is the ONE card menu; one click on Archive card never archives: it says "Click again to archive"; leaving the row puts it back; a second click archives', async () => {
    const { crepe, root } = await mount(`${CARD}<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->\n`, { cards: { path: '/v/Page.md' } })
    root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu .ctx-menu__item')]
    expect(rows().map((b) => b.textContent)).toEqual(['Open card', 'Preview', 'Move to Up next', 'Archive card', 'Fix later', 'Title in review', 'Copy card ID', 'Reset history'])
    const line = () => getMarkdownForSave(crepe).split('\n').find((l) => l.startsWith('<!-- card'))
    const archive = rows().find((b) => b.textContent === 'Archive card')!
    archive.click()
    expect(line()).toBe('<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->')
    expect(archive.isConnected).toBe(true)
    expect([archive.textContent, archive.classList.contains('ctx-menu__item--armed')]).toEqual(['Click again to archive', true])
    expect(document.querySelector('.ctx-menu__ask')).toBeNull()
    // Leaving the row puts it back; the next click arms it again.
    archive.dispatchEvent(new MouseEvent('mouseleave'))
    expect([archive.textContent, archive.className]).toEqual(['Archive card', 'ctx-menu__item'])
    archive.click()
    archive.click()
    expect(line()).toBe('<!-- card: WIKI-7, off, 2026-11-12T14:05:00.000Z good -->')
    expect(archive.isConnected).toBe(false)
  })

  it('the ⋯ menu changes the card line in one undo step each; Copy card ID; Open card sends the one hook', async () => {
    const { crepe, root, view } = await mount(`${CARD}<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good, kept -->\n`, { cards: { path: '/v/Page.md' } })
    const run = async (label: string) => {
      root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      const row = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => b.textContent?.startsWith(label))!
      row.click()
      await answerAsk(row)
    }
    const line = () => getMarkdownForSave(crepe).split('\n').find((l) => l.startsWith('<!-- card'))
    await run('Archive card')
    expect(line()).toBe('<!-- card: WIKI-7, off, 2026-11-12T14:05:00.000Z good, kept -->')
    // YAZ-5046: an archived card says "Archived" in its head and looks muted.
    expect(root.querySelector('.card__state')?.textContent).toBe('Archived')
    expect(root.querySelector('.card')?.classList.contains('card--off')).toBe(true)
    // YAZ-5376: Reset history is the menu's last row, after Copy card ID.
    root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    expect([...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].at(-1)?.textContent).toMatch(/^Reset history/)
    await run('Reset history')
    // YAZ-5376: it asks first, by typing; nothing changes until then.
    expect(line()).toBe('<!-- card: WIKI-7, off, 2026-11-12T14:05:00.000Z good, kept -->')
    await confirmResetHistory()
    expect(line()).toBe('<!-- card: WIKI-7, off, kept -->')
    undo(view.state, view.dispatch)
    expect(line()).toBe('<!-- card: WIKI-7, off, 2026-11-12T14:05:00.000Z good, kept -->')
    await run('Unarchive card')
    expect(line()).toBe('<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good, kept -->')
    expect(root.querySelector('.card__review-state')).toBeNull() // no Review here: no New or Due either (YAZ-5915)
    expect(root.querySelector('.card')?.classList.contains('card--off')).toBe(false)
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await run('Copy card ID')
    expect(writeText).toHaveBeenCalledWith('WIKI-7')
    const opened: CardOpenRequest[] = []
    document.addEventListener(CARD_OPEN, (e) => opened.push((e as CustomEvent<CardOpenRequest>).detail), { once: true })
    await run('Open card')
    expect(opened).toEqual([{ path: '/v/Page.md', cardId: 'WIKI-7', index: 0 }])
  })

  it('YAZ-5030, YAZ-5696, YAZ-5913, YAZ-5966: ⋯ Title in review › Never runs on a second click, then sets `notitle` in one undo step; Before Side 2 writes `title-side2`; the head says the title rule each time; the card still shows its title', async () => {
    const { crepe, root, view } = await mount(`${CARD}<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->\n`, { cards: { path: '/v/Page.md' }, cardReviews: { settings: () => ({ ...DEFAULT_REVIEW_SETTINGS, titleMark: 'always' }), deleteReview: vi.fn() } })
    const parentOf = () => {
      root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      return [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => b.textContent === 'Title in review')!
    }
    const choose = async (label: string) => {
      parentOf().click()
      const sub = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu__sub button')]
      expect(sub.map((b) => b.textContent)).toEqual(['Default', 'Never', 'Always', 'After the first click', 'Before Side 2'])
      const row = sub.find((b) => b.textContent === label)!
      row.click()
      return row
    }
    const line = () => getMarkdownForSave(crepe).split('\n').find((l) => l.startsWith('<!-- card'))
    const mark = () => root.querySelector<HTMLElement>('.card__title-mark')?.textContent
    expect(mark()).toBe('Title always (default)')
    expect(parentOf().dataset.hint).toBe('Default')
    // Round 3: no eye in the row (it stays by Settings › Cards › Show card titles).
    expect(document.querySelector('.ctx-menu .card-title-help')).toBeNull()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    // Never: the first click says "Click again to never show the title"; leaving the row writes nothing.
    let never = await choose('Never')
    expect([never.textContent, never.classList.contains('ctx-menu__item--armed-add')]).toEqual(['Click again to never show the title', true])
    never.dispatchEvent(new MouseEvent('mouseleave'))
    expect(never.textContent).toBe('Never')
    expect(line()).toBe('<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    never = await choose('Never')
    never.click()
    expect(line()).toBe('<!-- card: WIKI-7, notitle, 2026-11-12T14:05:00.000Z good -->')
    expect(mark()).toBe('Title hidden in review')
    expect(root.querySelector('.card__notitle')).not.toBeNull()
    // The page shows the whole card, its first line too.
    expect(root.querySelector('.card__body')?.textContent).toContain('What is the capital of')
    expect(parentOf().dataset.hint).toBe('Never')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    undo(view.state, view.dispatch)
    expect([line(), mark()]).toEqual(['<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->', 'Title always (default)'])
    const side2 = await choose('Before Side 2')
    expect(side2.textContent).toBe('Click again to show the title before Side 2')
    side2.click()
    await vi.waitFor(() => expect(line()).toBe('<!-- card: WIKI-7, title-side2, 2026-11-12T14:05:00.000Z good -->'))
    expect(mark()).toBe('Title before Side 2')
  })

  it('YAZ-5913, YAZ-5915: the head shows the review state and the title rule after the ID; a change of the vault`s settings redraws them', async () => {
    let settings = { ...DEFAULT_REVIEW_SETTINGS, enabled: true, titleAt: 'always' as const, titleMark: 'always' as CardTitleMarkShow }
    const { root } = await mount(`${CARD}<!-- card: WIKI-7, fix -->\n`, { cards: { path: '/v/Page.md' }, cardReviews: { settings: () => settings, deleteReview: vi.fn() } })
    const head = () => [...root.querySelectorAll('.card__head > .card__id, .card__head > .card__marks > span')].map((el) => el.textContent)
    expect(head()).toEqual(['WIKI-7', 'New', 'Title always (default)', 'To fix'])
    // YAZ-5965: Title mark in the card head — Only if different (the default): a card that follows the vault says none;
    // Never: none; a change redraws the head.
    settings = { ...settings, titleMark: 'different' }
    redrawCardHeads()
    expect(head()).toEqual(['WIKI-7', 'New', 'To fix'])
    settings = { ...settings, titleMark: 'never' }
    redrawCardHeads()
    expect(head()).toEqual(['WIKI-7', 'New', 'To fix'])
    settings = { ...settings, titleMark: 'always' }
    redrawCardHeads()
    settings = { ...settings, titleAt: 'click' as never }
    redrawCardHeads()
    expect(head()).toEqual(['WIKI-7', 'New', 'Title after first click (default)', 'To fix'])
    settings = { ...settings, enabled: false }
    redrawCardHeads()
    expect(head()).toEqual(['WIKI-7', 'To fix'])
  })

  it('YAZ-5097: ⋯ Fix later sets `fix` in one undo step; the head says "To fix"; Remove Fix later takes it off', async () => {
    const { crepe, root, view } = await mount(`${CARD}<!-- card: WIKI-7, next, 2026-11-12T14:05:00.000Z good -->\n`, { cards: { path: '/v/Page.md' } })
    const run = (label: string) => {
      root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      const row = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => b.textContent === label)
      expect(row, label).toBeDefined()
      // YAZ-5966 round 2: two clicks — the first says "Click again to …" and writes nothing.
      const before = line()
      row!.click()
      expect([row!.textContent, line()]).toEqual([label === 'Fix later' ? 'Click again to mark Fix later' : 'Click again to remove Fix later', before])
      row!.click()
    }
    const line = () => getMarkdownForSave(crepe).split('\n').find((l) => l.startsWith('<!-- card'))
    const mark = () => root.querySelector<HTMLElement>('.card__fix')?.textContent ?? null
    expect(mark()).toBeNull()
    run('Fix later')
    expect(line()).toBe('<!-- card: WIKI-7, next, fix, 2026-11-12T14:05:00.000Z good -->')
    expect(mark()).toBe('To fix')
    undo(view.state, view.dispatch)
    expect([line(), mark()]).toEqual(['<!-- card: WIKI-7, next, 2026-11-12T14:05:00.000Z good -->', null])
    run('Fix later')
    run('Remove Fix later')
    expect([line(), mark()]).toEqual(['<!-- card: WIKI-7, next, 2026-11-12T14:05:00.000Z good -->', null])
  })

  it('YAZ-4999: ⋯ Move to Up next and the chip`s × set and remove `next`, each in one undo step; read only, they write the FILE', async () => {
    const { crepe, root, view } = await mount(`${CARD}<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->\n`, { cards: { path: '/v/Page.md' } })
    const rowOf = (label: string) => {
      root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      return [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => b.textContent?.startsWith(label))
    }
    const line = () => getMarkdownForSave(crepe).split('\n').find((l) => l.startsWith('<!-- card'))
    const chip = () => root.querySelector<HTMLElement>('.card__next')!
    const remove = () => chip().querySelector('.card__next-remove')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    expect(chip().hidden).toBe(true)
    // YAZ-5966: two clicks — the first says "Click again to move to Up next" and writes nothing.
    const first = rowOf('Move to Up next')!
    first.click()
    expect([first.textContent, line()]).toEqual(['Click again to move to Up next', '<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->'])
    first.click()
    expect(line()).toBe('<!-- card: WIKI-7, next, 2026-11-12T14:05:00.000Z good -->')
    expect([chip().hidden, chip().textContent]).toEqual([false, 'Up next×'])
    expect(chip().querySelector('button')?.getAttribute('aria-label')).toBe('Remove from Up next')
    undo(view.state, view.dispatch)
    expect([line(), chip().hidden]).toEqual(['<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->', true])
    const again = rowOf('Move to Up next')!
    again.click()
    again.click()
    const off = rowOf('Remove from Up next')!
    off.click()
    expect([off.textContent, off.classList.contains('ctx-menu__item--armed')]).toEqual(['Click again to remove from Up next', true])
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    remove()
    expect([line(), chip().hidden]).toEqual(['<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->', true])
    undo(view.state, view.dispatch)
    expect(line()).toBe('<!-- card: WIKI-7, next, 2026-11-12T14:05:00.000Z good -->')
    // Read only: the mark is review, not text — the file is written (no question asked).
    fileWrites.length = 0
    crepe.setReadonly(true)
    remove()
    await tick()
    expect(fileWrites).toEqual([{ path: '/v/Page.md', id: 'WIKI-7', index: 0, line: '<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->' }])
  })

  it('read only locks the card`s text, not its review: no Edit card; ⋯ Archive card and Reset history write the FILE', async () => {
    fileWrites.length = 0
    const { crepe, root } = await mount(`${CARD}<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->\n`, { cards: { path: '/v/Page.md' } })
    crepe.setReadonly(true)
    const run = async (label: string) => {
      root.querySelector<HTMLElement>('.card__more')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      const row = [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => b.textContent?.startsWith(label))!
      expect(row.disabled).toBe(false)
      row.click()
      await answerAsk(row)
    }
    await run('Archive card')
    await run('Reset history')
    await confirmResetHistory()
    await tick()
    expect(fileWrites).toEqual([
      { path: '/v/Page.md', id: 'WIKI-7', index: 0, line: '<!-- card: WIKI-7, off, 2026-11-12T14:05:00.000Z good -->' },
      { path: '/v/Page.md', id: 'WIKI-7', index: 0, line: '<!-- card: WIKI-7 -->' },
    ])
    // The editor's own text is untouched: the file write comes back as an outside change.
    expect(getMarkdownForSave(crepe)).toContain('<!-- card: WIKI-7, 2026-11-12T14:05:00.000Z good -->')
  })

  it('Edit card is Crepe\'s code editor (made only then); YAZ-5001: ⌘↵ there is Done, while ⌘↵ in another code block still adds a line; the head says "Done (Esc / Cmd+Enter)"', async () => {
    // The raw-text fallback (YAZ-5026: `setCardEditorKind('code')`); the page's editor is `cardEditor.test.ts`.
    setCardEditorKind('code')
    const { root, view } = await mount(`${CARD}<!-- card: WIKI-8 -->\n\n\`\`\`js\nx\n\`\`\`\n`, { cards: { path: '/v/Page.md' } })
    const card = root.querySelector<HTMLElement>('.card')!
    const edit = () => card.querySelector('.card__edit')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    edit()
    const cm = card.querySelector<HTMLElement>('.cm-content')!
    expect(cm.textContent).toContain('What is the capital of {{France}}?')
    // The app's hotkey label (YAZ-5332): the action, then its keys in brackets, quieter.
    expect(card.querySelector('.card__edit')?.textContent).toBe('Done (Esc / Cmd+Enter)')
    expect(card.querySelector('.card__edit .key-label')?.textContent).toBe('(Esc / Cmd+Enter)')
    // The card language: Markdown with spell check (idea 8), once the language loads.
    await vi.waitFor(() => expect(cm.getAttribute('spellcheck')).toBe('true'))
    const opened: CardOpenRequest[] = []
    const listen = (e: Event) => opened.push((e as CustomEvent<CardOpenRequest>).detail)
    document.addEventListener(CARD_OPEN, listen)
    const modEnter = (el: HTMLElement) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }))
    const doc = view.state.doc
    modEnter(cm)
    // Done: the card draws again, selected; nothing opens and the text is the same.
    expect(card.querySelector('.cm-editor')).toBeNull()
    expect(card.querySelector('.card__edit')?.textContent).toBe('Edit card')
    expect(card.querySelector('.card__hidden')?.textContent).toBe('France')
    expect(view.state.doc.eq(doc)).toBe(true)
    expect(view.state.selection.from).toBe(0)
    expect(opened).toEqual([])
    // Another code block keeps its ⌘↵: a line below it (YAZ-4800).
    view.focus()
    const js = [...root.querySelectorAll<HTMLElement>('.milkdown-code-block')].find((b) => !card.contains(b))!
    let jsPos = -1
    view.state.doc.forEach((node, pos) => {
      if (node.attrs.language === 'js') jsPos = pos
    })
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, jsPos + 2)))
    await vi.waitFor(() => expect(js.querySelector('.cm-content')).not.toBeNull())
    const blocks = view.state.doc.childCount
    modEnter(js.querySelector<HTMLElement>('.cm-content')!)
    expect(view.state.doc.childCount).toBe(blocks + 1)
    expect(view.state.selection.$from.parent.type.name).toBe('paragraph')
    expect(opened).toEqual([])
    // Done by its button draws the card again too; then the card selected, ⌘↵ in the page opens it (D13).
    edit()
    expect(card.querySelector('.cm-editor')).not.toBeNull()
    edit()
    expect(card.querySelector('.cm-editor')).toBeNull()
    expect(view.state.selection.from).toBe(0)
    modEnter(view.dom)
    expect(opened).toEqual([{ path: '/v/Page.md', cardId: 'WIKI-8', index: 0 }])
    document.removeEventListener(CARD_OPEN, listen)
  })

  it("YAZ-5008: in Edit card a selection (a drag, a double or triple click) stays CodeMirror's and the page's TEXT selection, never the card's node selection; ⌘L wraps it", async () => {
    // The raw-text fallback (YAZ-5026: `setCardEditorKind('code')`); the page's editor is `cardEditor.test.ts`.
    setCardEditorKind('code')
    const { EditorView: CodeMirrorView } = await import('@codemirror/view')
    const { root, view } = await mount(`${CARD}<!-- card: WIKI-8 -->\n`, { cards: { path: '/v/Page.md' } })
    const card = root.querySelector<HTMLElement>('.card')!
    card.querySelector('.card__edit')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    const cm = CodeMirrorView.findFromDOM(card.querySelector<HTMLElement>('.cm-editor')!)!
    await vi.waitFor(() => expect(cm.contentDOM.getAttribute('spellcheck')).toBe('true'))
    const text = cm.state.doc.toString()
    const from = text.indexOf('capital')
    cm.dispatch({ selection: { anchor: from, head: from + 'capital'.length }, userEvent: 'select.pointer' })
    expect(view.state.selection.constructor.name).toBe('TextSelection')
    expect(view.state.doc.textBetween(view.state.selection.from, view.state.selection.to)).toBe('capital')
    expect(card.classList.contains('ProseMirror-selectednode')).toBe(false)
    expect(cm.state.selection.main).toMatchObject({ from, to: from + 'capital'.length })
    cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', metaKey: true, bubbles: true, cancelable: true }))
    expect(cm.state.doc.toString()).toContain('the {{capital}} of')
    expect(view.state.doc.textContent).toContain('the {{capital}} of')
  })

  it('draws the same in a read-only preview (idea 10: the hover preview, QuickLook, read-only pages mount this editor), with no Edit card', async () => {
    // `useReadOnlyPage.ts`'s features and its read-only switch.
    const { crepe, root } = await mount(CARD, { features: { ...features, [CrepeFeature.BlockEdit]: false, [CrepeFeature.Toolbar]: false }, wikilinks: vault(true) })
    crepe.setReadonly(true)
    expect(root.querySelector('.card__hidden')?.textContent).toBe('France')
    expect(root.querySelectorAll('.card__side')).toHaveLength(2)
    expect(root.querySelector('.ProseMirror[contenteditable="false"] .card__edit')).not.toBeNull() // hidden by card.css
    root.querySelector('.card__edit')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    expect(root.querySelector('.card .cm-editor')).toBeNull()
  })

  describe('YAZ-5896: the text of a card in a page selects as the page text does', () => {
    /** Presses the card's front text at `x`, lets go at `upX`; `drag` puts a browser selection over its words first. */
    const press = (root: HTMLElement, x: number, upX: number, drag: boolean): boolean => {
      const words = root.querySelector('.card__side p')!
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 10 })
      words.dispatchEvent(down)
      const selection = document.getSelection()!
      selection.removeAllRanges()
      const range = document.createRange()
      if (drag) range.selectNodeContents(words)
      else range.setStart(words.firstChild!, 2)
      selection.addRange(range)
      words.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: upX, clientY: 10 }))
      return down.defaultPrevented
    }
    const after = () => new Promise((resolve) => setTimeout(resolve, 0))
    const cardSelected = (view: EditorView) => view.state.selection instanceof NodeSelection && view.state.selection.node.type.name === 'code_block'

    it('a drag selects words and not the card; a click with no drag selects the card whole (D1), in a Read only page too', async () => {
      for (const readonly of [false, true]) {
        const { crepe, root, view } = await mount(`Intro\n\n${CARD}`)
        crepe.setReadonly(readonly)
        expect(press(root, 10, 60, true)).toBe(false) // the browser starts its selection
        expect(document.getSelection()!.toString()).toContain('capital')
        await after()
        expect(cardSelected(view)).toBe(false)
        expect(press(root, 10, 12, false)).toBe(false)
        await after()
        expect(cardSelected(view)).toBe(true)
        // A drag in the selected card: the page's selection lets the card go (its selected look hides the words' colour).
        press(root, 10, 60, true)
        await after()
        expect(cardSelected(view)).toBe(false)
        expect(root.querySelector('.card.ProseMirror-selectednode')).toBeNull()
      }
    })

    it('with words selected in a card, a key that edits does nothing in the page; ⌘C is left to the browser', async () => {
      const { root, view } = await mount(`Intro\n\n${CARD}`)
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)))
      press(root, 10, 60, true)
      const before = view.state.doc.toJSON()
      for (const key of ['Backspace', 'x', 'Enter']) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        view.dom.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(true)
      }
      expect(view.state.doc.toJSON()).toEqual(before)
      const copy = new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true, cancelable: true })
      view.dom.dispatchEvent(copy)
      expect(copy.defaultPrevented).toBe(false)
    })

    it('a double-click on the text never opens Edit card (YAZ-5964): the browser selects the word, in a Read only page and in a page you can edit; no ask', async () => {
      const { crepe, root } = await mount(CARD)
      crepe.setReadonly(true)
      const told: ReadOnlyEditEvent[] = []
      root.addEventListener(READ_ONLY_EDIT, (e) => told.push(e as ReadOnlyEditEvent))
      const twice = () => {
        const event = new MouseEvent('dblclick', { bubbles: true, cancelable: true })
        root.querySelector('.card__side p')!.dispatchEvent(event)
        return event.defaultPrevented
      }
      expect(twice()).toBe(false)
      expect(told).toEqual([])
      expect(root.querySelector('.card--editing')).toBeNull()
      crepe.setReadonly(false)
      expect(twice()).toBe(false)
      await new Promise((done) => setTimeout(done, 20))
      expect(root.querySelector('.card--editing')).toBeNull()
    })
  })

  it('YAZ-5145 round 3: the Edit card BUTTON of a card in a page locked by Read only asks too, and opens Edit card once the page is editable', async () => {
    const { crepe, root } = await mount(CARD)
    crepe.setReadonly(true)
    const told: ReadOnlyEditEvent[] = []
    root.addEventListener(READ_ONLY_EDIT, (e) => told.push(e as ReadOnlyEditEvent))
    root.querySelector('.card__edit')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    expect(told.map((e) => e.detail)).toEqual(['card'])
    expect(root.querySelector('.card--editing')).toBeNull()
    crepe.setReadonly(false)
    told[0].resume?.()
    await vi.waitFor(() => expect(root.querySelector('.card--editing')).not.toBeNull())
  })

  it("the sweep's write of the open page lands as one change of the card's line, the text around it kept", async () => {
    const { crepe, view } = await mount(`# Page\n\nSome text above the card.\n\n${CARD}\nMore text below.\n`)
    const before = view.state.doc.child(0)
    const result = applyExternalMarkdown(crepe, `# Page\n\nSome text above the card.\n\n${CARD}<!-- card: WIKI-9 -->\n\nMore text below.\n`)
    expect(result).toBe('applied')
    expect(view.state.doc.child(0).eq(before)).toBe(true)
    expect(getMarkdownForSave(crepe)).toBe(`# Page\n\nSome text above the card.\n\n${CARD}<!-- card: WIKI-9 -->\n\nMore text below.\n`)
    expect(view.state.doc.nodeAt(cardPos(view))?.attrs.cardLine).toBe('<!-- card: WIKI-9 -->')
    expect(view.dom.querySelector('.card__side')?.textContent).toContain('capital')
  })
})

describe('"Reviews (n)" under the card in the page (YAZ-5000)', () => {
  // YAZ-5033: the last review has its seconds (64 s); the older ones have none.
  const LINE = '<!-- card: WIKI-7, 2026-11-01T09:00:00.000Z good, 2026-11-05T09:00:00.000Z again 13s, 2026-11-06T09:00:00.000Z good 64s -->'
  const PAGE = `# Page\n\n${CARD}${LINE}\n\nAfter.\n`
  const settings = () => DEFAULT_REVIEW_SETTINGS
  // The strip's chunk (React and the properties panel's rows, YAZ-5383) loads once here, not inside the first waitFor.
  beforeAll(async () => void (await import('../../review/cardParts')), 60_000)
  const header = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.card .card-reviews .backlinks__header')
  // YAZ-5105 round 4: the strip is the Inbox's own `CardReviews` (a React root): a click toggles it, as there.
  const press = (el: Element) => (el as HTMLElement).click()
  /** Each row's answer (its glyph's word, the hover) — '' for the review to come. */
  const rows = (root: HTMLElement) => [...root.querySelectorAll('.card-reviews__table tbody tr')].map((tr) => tr.querySelector('.card-answer')?.getAttribute('title') ?? '')
  const cells = (root: HTMLElement) => [...root.querySelectorAll('.card-reviews__table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))

  it('a card with reviews shows "✓ 3 Reviews" closed, with no table, and the strip on the same row (YAZ-5032); a card with none shows the strip with "0 Reviews" dimmed (YAZ-5380); a preview with no door shows none', async () => {
    const { root } = await mount(`${PAGE}\n\`\`\`card\nAnother\n\`\`\`\n<!-- card: WIKI-8 -->\n`, { cards: { path: '/v/Page.md' }, cardReviews: { settings, deleteReview: vi.fn() } })
    const cards = root.querySelectorAll('.card')
    expect(cards).toHaveLength(2)
    await vi.waitFor(() => expect(header(root)?.textContent).toBe('3 Reviews'))
    // YAZ-5105 round 4: the ONE strip (the Inbox's), its host right after the card's text, so the text tucks over it.
    const strip = cards[0].querySelector('.card-reviews')!
    expect(strip.classList.contains('card-reviews--strip')).toBe(true)
    expect(strip.parentElement?.classList.contains('card__reviews')).toBe(true)
    expect(strip.parentElement?.previousElementSibling?.classList.contains('card__body')).toBe(true)
    expect(header(root)?.querySelector('svg')).not.toBeNull()
    expect(header(root)?.getAttribute('aria-expanded')).toBe('false')
    expect(root.querySelector('.card-reviews__table')).toBeNull()
    // YAZ-5381: closed, the strip says nothing on its right: the due date and the chance are in the open table.
    expect(cards[0].querySelector('.card-reviews__facts')).toBeNull()
    await vi.waitFor(() => expect(cards[1].querySelector('.card-reviews__toggle[data-part="reviews"]')?.textContent).toBe('0 Reviews'))
    expect(cards[1].querySelector('.card-reviews__toggle[data-part="reviews"]')?.hasAttribute('data-empty')).toBe(true)
    expect(cards[1].querySelector('.card-reviews__facts .card-strip__line')).toBeNull()
    const preview = await mount(PAGE, { cards: { path: '/v/Page.md' } })
    expect(preview.root.querySelector('.card-reviews')).toBeNull()
  })

  it('a click opens the card window`s table with each review and the upcoming row; open and closed are no change of the page and no undo step', async () => {
    const { crepe, root, view } = await mount(PAGE, { cards: { path: '/v/Page-open.md' }, cardReviews: { settings, deleteReview: vi.fn() } })
    const doc = view.state.doc
    await vi.waitFor(() => expect(header(root)).not.toBeNull())
    press(header(root)!)
    await vi.waitFor(() => expect(rows(root)).toEqual(['Remembered', 'Forgot', 'Remembered', '']))
    await vi.waitFor(() => expect(header(root)?.getAttribute('aria-expanded')).toBe('true'))
    // YAZ-5032, Yaseen's columns: Reviewed on · Answer · Gap · Time · Next due. Dates in full; the answer's glyph and
    // word; the Gap blank for the first, "Same day" for 0; the review to come in words, with no delete.
    expect([...root.querySelectorAll('.card-reviews__table th')].map((th) => th.textContent)).toEqual(['Reviewed on', 'Answer', 'Gap', 'Time', 'Next due', ''])
    const table = cells(root)
    expect(table.slice(0, 3).map((r) => r.slice(0, 4))).toEqual([
      ['Nov 1, 2026', 'Remembered', '', '—'],
      ['Nov 5, 2026', 'Forgot', '4 days', '13 s'],
      ['Nov 6, 2026', 'Remembered', '1 day', '1 min 4 s'],
    ])
    expect(table[0][4]).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/)
    // YAZ-5381: the last line, due on the LEFT and the chance on the RIGHT with its (i), the app's own tip.
    const due = root.querySelector('.card-reviews__next .card-reviews__due')!
    expect(due.textContent).toMatch(/^Due (today|later today|(tomorrow|yesterday|in \d+ days|\d+ days ago) \([A-Z][a-z]{2} \d{1,2}, \d{4}\))$/)
    const chance = root.querySelector('.card-reviews__next .card-reviews__chance')!
    expect(chance.textContent).toMatch(/^\d+% chance you remember it$/)
    expect(due.compareDocumentPosition(chance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(chance.querySelector('.card-strip__info .info-tip__button')).not.toBeNull()
    const trs = root.querySelectorAll('.card-reviews__table tbody tr')
    expect([...trs].map((tr) => tr.querySelector('button')?.getAttribute('title') ?? null)).toEqual(['Remove this review', 'Remove this review', 'Remove this review', null])
    expect(trs[3].classList.contains('card-reviews__next')).toBe(true)
    expect(view.state.doc).toBe(doc)
    expect(undoDepth(view.state)).toBe(0)
    expect(root.querySelector('.card')?.classList.contains('ProseMirror-selectednode')).toBe(false)
    press(header(root)!)
    await vi.waitFor(() => expect(root.querySelector('.card-reviews__table')).toBeNull())
    expect(getMarkdownForSave(crepe)).toBe(PAGE)
  })

  it('YAZ-5380: the strip`s parts open one at a time: Properties closes Reviews, a second click closes it; no change of the page, no undo step', async () => {
    const page = `# Page\n\n${CARD}<!-- card: WIKI-7, tags "europe" "capitals", level "A2", 2026-11-12T14:05:00.000Z good -->\n`
    const { crepe, root, view } = await mount(page, { cards: { path: '/v/Page-parts.md' }, cardReviews: { settings, deleteReview: vi.fn() } })
    const doc = view.state.doc
    const part = (name: string) => root.querySelector<HTMLButtonElement>(`.card .card-reviews__toggle[data-part="${name}"]`)
    await vi.waitFor(() => expect(part('properties')?.textContent).toBe('Properties2'))
    expect(part('properties')?.hasAttribute('data-empty')).toBe(false)
    press(part('reviews')!)
    await vi.waitFor(() => expect(root.querySelector('.card-reviews__table')).not.toBeNull())
    press(part('properties')!)
    await vi.waitFor(() => expect(root.querySelector('.card-strip__part .frontmatter-panel__row')).not.toBeNull(), { timeout: 5000 })
    expect(root.querySelector('.card-reviews__table')).toBeNull()
    expect([part('reviews'), part('properties')].map((b) => b?.getAttribute('aria-expanded'))).toEqual(['false', 'true'])
    expect([...root.querySelectorAll<HTMLElement>('.card-strip__part .frontmatter-panel__row')].map((li) => li.dataset.key)).toEqual(['tags', 'level'])
    press(part('properties')!)
    await vi.waitFor(() => expect(root.querySelector('.card-strip__part')).toBeNull())
    expect(view.state.doc).toBe(doc)
    expect(undoDepth(view.state)).toBe(0)
    expect(getMarkdownForSave(crepe)).toBe(page)
  })

  it('YAZ-5383: the Properties part is the page panel`s own rows; an edit, an add and a rename write the card line (one undo step each); a card line word is refused', async () => {
    const page = `# Page\n\n${CARD}<!-- card: WIKI-7, title "Capital", tags "europe" "capitals", level "A2", 2026-11-12T14:05:00.000Z good -->\n`
    const { crepe, root, view } = await mount(page, { cards: { path: '/v/Page-props.md' }, cardReviews: { settings, deleteReview: vi.fn(), vault: () => ({ root: null }) } })
    const part = (name: string) => root.querySelector<HTMLButtonElement>(`.card .card-reviews__toggle[data-part="${name}"]`)
    await vi.waitFor(() => expect(part('properties')).not.toBeNull())
    press(part('properties')!)
    const panel = () => root.querySelector<HTMLElement>('.card-strip__part .frontmatter-panel--card')!
    const row = (key: string) => panel().querySelector<HTMLElement>(`.frontmatter-panel__row[data-key="${key}"]`)!
    await vi.waitFor(() => expect(row('level')).not.toBeNull())
    // The panel's rows, open: no header of its own (the strip's part is the toggle), no "Edit as YAML".
    expect(panel().querySelector('.frontmatter-panel__header')).toBeNull()
    expect([...panel().querySelectorAll('button')].some((b) => b.textContent === 'Edit as YAML')).toBe(false)
    const typeIn = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const enter = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    // An edit: the value in place, Enter keeps it.
    ;(row('level').querySelector('[data-edit]') as HTMLElement).click()
    await vi.waitFor(() => expect(row('level').querySelector('input')).not.toBeNull())
    typeIn(row('level').querySelector('input')!, 'B1')
    enter(row('level').querySelector('input')!)
    await vi.waitFor(() => expect(getMarkdownForSave(crepe)).toContain('<!-- card: WIKI-7, title "Capital", tags "europe" "capitals", level "B1", 2026-11-12T14:05:00.000Z good -->'))
    expect(undoDepth(view.state)).toBe(1)
    await vi.waitFor(() => expect(part('properties')?.textContent).toBe('Properties2'))
    // + Add property: a name, Enter; a card line word is refused, with the panel's words.
    const addButton = () => [...panel().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Add property')!
    addButton().click()
    await vi.waitFor(() => expect(panel().querySelector('.frontmatter-add__name')).not.toBeNull())
    typeIn(panel().querySelector<HTMLInputElement>('.frontmatter-add__name')!, 'next')
    enter(panel().querySelector('.frontmatter-add__name')!)
    await vi.waitFor(() => expect(panel().querySelector('.frontmatter-panel__error')?.textContent).toBe('"next" is a word the card line uses — choose another name'))
    typeIn(panel().querySelector<HTMLInputElement>('.frontmatter-add__name')!, 'source')
    enter(panel().querySelector('.frontmatter-add__name')!)
    await vi.waitFor(() => expect(getMarkdownForSave(crepe)).toContain('level "B1", source "", 2026-11-12T14:05:00.000Z good -->'))
    // The page's own properties never move: the page has none, and still has none.
    expect(getMarkdownForSave(crepe).startsWith('# Page')).toBe(true)
  })

  it('works read only: × deletes through the vault`s door (the file), the open table follows the new line, and Undo puts the file back byte for byte', async () => {
    const path = '/v/Page-delete.md'
    disk.set(path, PAGE)
    let undoDelete: (() => Promise<unknown>) | null = null
    const { deleteCardReview, restoreCardReview } = await import('../../review/cardFile')
    const deleteReview = vi.fn(async (p: string, id: string, review: import('@shared/cardLine').CardReview) => {
      const at = await deleteCardReview(p, id, review.at)
      undoDelete = () => restoreCardReview(p, id, review, at)
    })
    const { crepe, root } = await mount(PAGE, { cards: { path }, cardReviews: { settings, deleteReview } })
    crepe.setReadonly(true)
    await vi.waitFor(() => expect(header(root)).not.toBeNull())
    press(header(root)!)
    await vi.waitFor(() => expect(rows(root)).toHaveLength(4))
    root.querySelectorAll<HTMLButtonElement>('.card-reviews__table tbody button')[1].click()
    // YAZ-5032 round 2: the bin asks first, and says what the remove does.
    await vi.waitFor(() => expect(document.querySelector('.confirm .confirm__title')?.textContent).toBe('Remove the review of Nov 5, 2026?'))
    expect(deleteReview).not.toHaveBeenCalled()
    ;[...document.querySelectorAll<HTMLButtonElement>('.confirm button')].find((b) => b.textContent === 'Remove review')!.click()
    await vi.waitFor(() => expect(document.querySelector('.confirm')).toBeNull())
    expect(deleteReview).toHaveBeenCalledWith(path, 'WIKI-7', { at: '2026-11-05T09:00:00.000Z', rating: 'again', seconds: 13 })
    await vi.waitFor(() => expect(disk.get(path)).toBe(PAGE.replace(' 2026-11-05T09:00:00.000Z again 13s,', '')))
    // The app merges its own write into the open page: the section counts again, and the open table shows the new rows.
    expect(applyExternalMarkdown(crepe, disk.get(path)!)).toBe('applied')
    await vi.waitFor(() => expect(rows(root)).toEqual(['Remembered', 'Remembered', '']))
    await vi.waitFor(() => expect(root.querySelector('.card-reviews')?.querySelector('.backlinks__title')?.textContent).toBe('2 Reviews'))
    await undoDelete!()
    expect(disk.get(path)).toBe(PAGE)
  })
})

describe('the card editor`s language (idea 8)', () => {
  it('is Markdown with no setext heading: the front line above --- is no heading; a # line still is', async () => {
    const { language } = await cardLanguage.load()
    const kinds = (text: string) => {
      const names: string[] = []
      language.parser.parse(text).iterate({ enter: (n) => void names.push(n.name) })
      return names
    }
    expect(kinds('Front\n---\nBack').some((n) => n.startsWith('SetextHeading'))).toBe(false)
    expect(kinds('# Front\n---\nBack')).toContain('ATXHeading1')
  })
})

describe('renderCard (the page and the Inbox, D18)', () => {
  const text = '**bold {{one}} more**\n\n* an item with {{two}}\n* [a link {{three}}](https://example.com)\n---\nBack {{four}}'

  it('renders each side as one Markdown text: hidden words inside bold, a list item and a link', () => {
    const el = renderCard(text)
    const [front] = el.querySelectorAll('.card__side')
    expect(front.querySelector('strong')?.innerHTML).toBe('bold <span class="card__hidden" data-hidden="0"><span class="card__word">one</span></span> more')
    expect(front.querySelector('li .card__hidden')?.textContent).toBe('two')
    expect(front.querySelector('a[href="https://example.com"] .card__hidden')?.textContent).toBe('three')
    expect([...el.querySelectorAll('.card__hidden')].map((s) => s.textContent)).toEqual(['one', 'two', 'three', 'four'])
  })

  it('steps: `sides` shows the first sides, `shown` the first hidden words in page order; a word not shown is a blank', () => {
    const step = renderCard(text, { sides: 1, shown: 1 })
    expect(step.querySelectorAll('.card__side')).toHaveLength(1)
    expect([...step.querySelectorAll('.card__hidden')].map((s) => s.textContent)).toEqual(['one'])
    const blanks = [...step.querySelectorAll<HTMLElement>('.card__blank')]
    expect(blanks.map((b) => b.dataset.hidden)).toEqual(['1', '2'])
    const last = renderCard(text, { sides: 2, shown: 3 })
    expect([...last.querySelectorAll('.card__blank')].map((b) => (b as HTMLElement).dataset.hidden)).toEqual(['3'])
  })

  it('YAZ-5053 round 3: the ONE blank the next Space shows carries `data-next`, from the same step; none when the next Space shows a side, none when all show', () => {
    const next = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-next]')].map((b) => [b.dataset.hidden, b.className])
    expect(next(renderCard(text, { sides: 1, shown: 0 }))).toEqual([['0', 'card__blank']])
    expect(next(renderCard(text, { sides: 1, shown: 2 }))).toEqual([['2', 'card__blank']])
    // Every word of side 1 shows: the next Space adds side 2, so no word is marked.
    expect(next(renderCard(text, { sides: 1, shown: 3 }))).toEqual([])
    expect(next(renderCard(text, { sides: 2, shown: 3 }))).toEqual([['3', 'card__blank']])
    // The page shows everything: nothing is next.
    expect(next(renderCard(text))).toEqual([])
    expect(next(renderCard(text, { sides: 2, shown: 4 }))).toEqual([])
    // YAZ-5995: `next: null` suppresses `data-next` on every blank (when the title is the next step); `undefined` keeps fallback to `shown`.
    expect(next(renderCard(text, { sides: 1, shown: 0, next: null }))).toEqual([])
    expect(next(renderCard(text, { sides: 1, shown: 0, next: undefined }))).toEqual([['0', 'card__blank']])
  })

  it('YAZ-5013: the blank and the shown word are the same two spans with the real word inside — only the class (and what a screen reader hears) changes — and a copy over a blank leaves the word out', () => {
    const outer = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-hidden="0"]')!
    const blank = outer(renderCard('Capital of {{France}} today', { shown: 0 }))
    const shown = outer(renderCard('Capital of {{France}} today', { shown: 1 }))
    // The word is inside the blank, so the blank is the word's width; nothing on the line moves when it shows.
    expect(blank.innerHTML).toBe('<span class="card__word" aria-hidden="true">France</span>')
    expect(shown.innerHTML).toBe('<span class="card__word">France</span>')
    expect([blank.className, blank.getAttribute('role'), blank.getAttribute('aria-label')]).toEqual(['card__blank', 'img', 'Hidden word'])
    expect([shown.className, shown.getAttribute('role'), shown.getAttribute('aria-label')]).toEqual(['card__hidden', null, null])
    expect(blank.style.width).toBe('')

    // A selection from "Capital" to "today", over the blank: the copy has no "France".
    const card = renderCard('Capital of {{France}} today', { shown: 0 })
    document.body.append(card)
    const text = card.querySelector('p')!
    const range = document.createRange()
    range.setStart(text.firstChild!, 0)
    range.setEnd(text.lastChild!, text.lastChild!.nodeValue!.length)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    const data = new Map<string, string>()
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(copy, 'clipboardData', { value: { setData: (type: string, value: string) => data.set(type, value) } })
    text.dispatchEvent(copy)
    expect(copy.defaultPrevented).toBe(true)
    expect(data.get('text/plain')).toBe('Capital of  today')
    expect(data.get('text/html')).not.toContain('France')
    // A selection inside the blank's word copies nothing of it.
    const word = card.querySelector('.card__word')!.firstChild!
    range.setStart(word, 1)
    range.setEnd(word, 4)
    text.dispatchEvent(copy)
    expect(data.get('text/plain')).toBe('')
    card.remove()
  })

  it('YAZ-4974: a pill drawn through the page`s look keeps `wikilink` (and `wikilink--unresolved`) beside the icon`s class; a refresh draws the new look', () => {
    const source = vault(true)
    const linkLook = { icon: (path: string) => ({ class: 'file-icon file-icon--file', 'data-icon-path': path }) }
    const card = renderCard('[[France]] and [[Gone]]', {}, cardLook(source, undefined, undefined, linkLook))
    // The link rides on the pill's group (YAZ-5792); the pill is its name.
    const name = (group: Element) => group.querySelector<HTMLElement>('.wikilink')!
    const [found, gone] = [...card.querySelectorAll<HTMLElement>('[data-card-link]')].map(name)
    expect([...found.classList]).toEqual(['wikilink', 'file-icon', 'file-icon--file'])
    expect(found.getAttribute('data-icon-path')).toBe('/v/France.md')
    expect([...gone.classList]).toEqual(['wikilink', 'wikilink--unresolved'])
    // The index changes: "Gone" now resolves and "France" does not. Only the pills draw again.
    source.update((target) => (target === 'Gone' ? '/v/Gone.md' : null), [], [], true, ['WIKI'])
    const side = card.querySelector('.card__side')!
    refreshCardLook(card, cardLook(source, undefined, undefined, linkLook))
    expect(card.querySelector('.card__side')).toBe(side)
    const [france, now] = [...card.querySelectorAll<HTMLElement>('[data-card-link]')].map(name)
    expect([...france.classList]).toEqual(['wikilink', 'wikilink--unresolved'])
    expect(france.hasAttribute('data-icon-path')).toBe(false)
    expect(now.getAttribute('data-icon-path')).toBe('/v/Gone.md')
  })

  it('sanitises: no script, no form control, and an image takes the vault URL from the look', () => {
    const el = renderCard('<script>alert(1)</script><input value="x">\n\n![pic|300](images/a%20b.png)', {}, { image: (src) => `app://vault/x/${src}` })
    expect(el.querySelector('script, input')).toBeNull()
    const img = el.querySelector('img')!
    expect(img.getAttribute('src')).toBe('app://vault/x/images/a%20b.png')
    expect(img.getAttribute('alt')).toBe('pic')
    expect(img.getAttribute('width')).toBe('300')
  })

  it('YAZ-6780 W5: on desktop, a failed card image swaps to an inert broken-image chip naming the raw src', () => {
    const el = renderCard('![portrait](../assets/missing.jpg)', {}, { image: (src) => `app://vault/?root=%2Fv&ref=${encodeURIComponent(src)}&from=People` })
    const img = el.querySelector('img')!
    expect(img).not.toBeNull()
    img.dispatchEvent(new Event('error'))
    expect(el.querySelector('img')).toBeNull()
    const chip = el.querySelector('.card__broken-img')
    expect(chip?.textContent).toBe('Broken image: ../assets/missing.jpg')
  })
})

/**
 * YAZ-5164 part 2 (Yaseen: "it kinda highlights it kinda like the animation we have with the table of contents"): a way
 * to a card in its page (search, a card link's ⌘-click, Explore's ⌘↵) lands on the card with the table of contents'
 * own landing, `landOn` (its scroll and its one flash), whether the page opens then or is open already.
 */
describe('YAZ-5164: landing on a card in its page, as the table of contents lands', () => {
  const realMatch = window.matchMedia
  let flashes: Element[] = []
  beforeEach(() => {
    flashes = []
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false }), configurable: true, writable: true })
    // jsdom draws nothing: the card shows (it has a box), and an animation is recorded. No size watch: a frame later.
    vi.stubGlobal('ResizeObserver', undefined)
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList)
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
      if (frames === FLASH_FRAMES) flashes.push(this)
      return {} as Animation
    }
  })
  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', { value: realMatch, configurable: true, writable: true })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate
  })
  const page = `x\n\n${CARD}<!-- card: WIKI-7 -->\n\n${CARD}<!-- card: WIKI-8 -->\n`

  it('a page that opens after the ask: its card of that ID flashes the outline`s flash, once', async () => {
    landOnCard('/v/Page.md', 'WIKI-8')
    const { root } = await mount(page, { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    const cards = root.querySelectorAll('.card')
    await vi.waitFor(() => expect(flashes).toEqual([cards[1]]))
    expect(takeCardLanding('/v/Page.md', 'WIKI-8')).toBe(false)
  })

  it('a page open already (the search of the page on show): its card lands at once, and the ask is taken', async () => {
    const { root } = await mount(page, { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    const cards = root.querySelectorAll('.card')
    landOnCard('/v/Page.md', 'wiki-7')
    await vi.waitFor(() => expect(flashes).toEqual([cards[0]]))
    expect(takeCardLanding('/v/Page.md', 'WIKI-7')).toBe(false)
    // Another page's card of no view here: the ask waits for its page.
    landOnCard('/v/Other.md', 'WIKI-7')
    expect(takeCardLanding('/v/Other.md', 'WIKI-7')).toBe(true)
  })

  it('survives StrictMode double-mount (detached first mount or destroy before landing) when a closed page opens fresh', async () => {
    // Case A: detached first mount (StrictMode cleanup removed wrapper before crepe.create finished) does not steal the landing.
    landOnCard('/v/Fresh.md', 'WIKI-8')
    const detachedRoot = document.createElement('div')
    const detachedCrepe = createCrepe({ root: detachedRoot, defaultValue: page, wikilinks: vault(true), cards: { path: '/v/Fresh.md' } })
    await detachedCrepe.create()
    await detachedCrepe.destroy()
    const { root } = await mount(page, { wikilinks: vault(true), cards: { path: '/v/Fresh.md' } })
    const cards = root.querySelectorAll('.card')
    await vi.waitFor(() => expect(flashes).toEqual([cards[1]]))
    expect(takeCardLanding('/v/Fresh.md', 'WIKI-8')).toBe(false)
  })
})

/**
 * YAZ-5164 part 3 (Yaseen: "Yes, build it"): ONE title UI for both kinds of card. A card in a page shows its title in its
 * head, in the page title's own component (`PageTitle`, as a card file's tab), and a click renames it; the body never
 * repeats it. Storage does not change: the title is the card's first line (`cardRetitled`).
 */
describe('YAZ-5164 part 3, YAZ-5308 A3: the card`s title band under its head shows the title (off its card line), a click renames it', () => {
  const flag = globalThis as unknown as Record<string, unknown>
  beforeEach(() => void (flag.IS_REACT_ACT_ENVIRONMENT = true))
  afterEach(() => void delete flag.IS_REACT_ACT_ENVIRONMENT)
  const TITLED = '```card\nWhich city is the capital?\n---\nParis\n```\n<!-- card: WIKI-7, title "Capital of France" -->\n'
  /** The band's title once React drew it (the page title's own component). */
  const headTitle = (root: HTMLElement) => root.querySelector<HTMLElement>('.card > .card-band:not([hidden]) .page-title .page-title__text')
  const setValue = (field: HTMLTextAreaElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }

  it('the band, right under the head, shows the title off the card line, with no label; the head has none; the body is the card`s text', async () => {
    const { root } = await mount(TITLED, { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    await vi.waitFor(() => expect(headTitle(root)?.textContent).toBe('Capital of France'))
    expect(root.querySelector('.card__head + .card-band')).not.toBeNull()
    expect(root.querySelector('.card__head')!.textContent).not.toContain('Capital of France')
    expect(root.querySelector('.card-band__label')).toBeNull()
    const body = root.querySelector('.card__body')!.textContent ?? ''
    expect(body).not.toContain('Capital of France')
    expect(body).toContain('Which city is the capital?')
  })

  it('a card with no title on its line: no band and no "Untitled card"; its first line is never the title, it stays the question', async () => {
    const { root } = await mount(CARD, { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    await vi.waitFor(() => expect(root.querySelector('.card__body .card__hidden')).not.toBeNull())
    expect(root.querySelector<HTMLElement>('.card > .card-band')?.hidden).toBe(true)
    expect(root.querySelector('.card')!.textContent).not.toContain('Untitled card')
    expect(root.querySelector('.card__body .card__hidden')?.textContent).toBe('France')
  })

  it('a click on the title renames the card: its card line, one undo step; Esc changes nothing', async () => {
    const { crepe, root, view } = await mount(`x\n\n${TITLED}`, { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    await vi.waitFor(() => expect(headTitle(root)).not.toBeNull())
    // A press, then its click, as the mouse gives them.
    headTitle(root)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    act(() => headTitle(root)!.click())
    const field = root.querySelector<HTMLTextAreaElement>('.card-band .page-title__input')!
    expect(field.value).toBe('Capital of France')
    act(() => {
      setValue(field, 'France`s capital')
      field.blur()
    })
    expect(getMarkdownForSave(crepe)).toContain('```card\nWhich city is the capital?\n---\nParis\n```\n<!-- card: WIKI-7, title "France`s capital" -->')
    await vi.waitFor(() => expect(headTitle(root)?.textContent).toBe('France`s capital'))
    undo(view.state, view.dispatch)
    expect(getMarkdownForSave(crepe)).toContain('<!-- card: WIKI-7, title "Capital of France" -->')
  })

  it('in a page locked by Read only a click on the title is an edit attempt that carries the rename (unlock, then continue)', async () => {
    const { crepe, root } = await mount(TITLED, { wikilinks: vault(true), cards: { path: '/v/Page.md' } })
    crepe.setReadonly(true)
    await vi.waitFor(() => expect(headTitle(root)).not.toBeNull())
    const told: ReadOnlyEditEvent[] = []
    root.addEventListener(READ_ONLY_EDIT, (e) => told.push(e as ReadOnlyEditEvent))
    headTitle(root)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    act(() => headTitle(root)!.click())
    expect(told.map((e) => e.detail)).toEqual(['card'])
    expect(root.querySelector('.card-band .page-title__input')).toBeNull()
    crepe.setReadonly(false)
    act(() => told[0].resume?.())
    expect(root.querySelector('.card-band .page-title__input')).not.toBeNull()
  })
})
