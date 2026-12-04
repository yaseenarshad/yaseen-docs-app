/**
 * A page's hover preview (YAZ-3075 D1, D2): the frame and header of the board panel, and the Space
 * preview's `ReadOnlyPage` cut to `PAGE_PREVIEW_CHARS` at a line end. `createCrepe` and `api` are
 * stand-ins, as in `QuickLook.test.tsx`; the C-numbers are the cases on YAZ-3086.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createRef, type CSSProperties } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { DEFAULT_SETTINGS } from '@shared/types'
import { cutAtLineEnd } from '../editor/ReadOnlyPage'
import { storage } from '../lib/storage'
import { createWikilinkResolveSource } from '../editor/wikilink/wikilinkPlugin'
import PagePreview, { PAGE_PREVIEW_CHARS } from './PagePreview'
import { IconsContext } from './FileIcon'
import { NO_ROW_ICONS } from './rowIcons'
import { placeOf } from '../test-placeName'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const { readFile, crepes } = vi.hoisted(() => ({
  readFile: vi.fn<(path: string) => Promise<{ path: string; content: string; mtime: number; size: number }>>(),
  crepes: [] as Array<{ defaultValue?: string; foldingOn?: () => boolean; image?: { root: string; pagePath: string }; destroy: () => void }>,
}))

// The panel reads one file and writes nothing.
vi.mock('../api', () => ({ api: { readFile } }))

/** A stand-in Crepe: records the Markdown it was handed. */
vi.mock('../editor/createCrepe', () => ({
  createCrepe: vi.fn((opts: { root: HTMLElement; defaultValue?: string; foldingOn?: () => boolean; image?: { root: string; pagePath: string } }) => {
    const inst = { defaultValue: opts.defaultValue, foldingOn: opts.foldingOn, image: opts.image, create: vi.fn(async () => {}), setReadonly: vi.fn(), destroy: vi.fn() }
    crepes.push(inst)
    return inst
  }),
}))

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  crepes.length = 0
  readFile.mockReset()
  document.body.replaceChildren()
})

/** The panel as the host mounts it, beside a sidebar. */
async function show(
  path = '/v/pages/Plan.md',
  textVars: CSSProperties = {},
  hint?: string,
  cards?: ReadonlySet<string>,
  opts?: { wikilinks?: ReturnType<typeof createWikilinkResolveSource>; idInTitle?: boolean },
) {
  const aside = document.createElement('aside')
  document.body.appendChild(aside)
  const anchor = createRef<HTMLElement>() as { current: HTMLElement | null }
  anchor.current = aside
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const here = { rowIcons: NO_ROW_ICONS, roots: ['/v'], cards }
  await act(async () =>
    root?.render(
      <IconsContext.Provider value={here}>
        <PagePreview root="/v" node={{ path }} name="Plan" hint={hint} wikilinks={opts?.wikilinks ?? createWikilinkResolveSource()} idInTitle={opts?.idInTitle} textVars={textVars} anchor={anchor} />
      </IconsContext.Provider>,
    ),
  )
  await act(async () => new Promise((r) => setTimeout(r, 0)))
  return document.querySelector<HTMLElement>('.page-preview')!
}

const file = (content: string) => async (path: string) => ({ path, content, mtime: 1, size: content.length })

describe('cutAtLineEnd (C17)', () => {
  it('cuts at the last line end before the limit, at the limit with no line end, and not at all under it', () => {
    expect(cutAtLineEnd('one\ntwo\nthree', 9)).toBe('one\ntwo')
    expect(cutAtLineEnd('abcdefghij', 4)).toBe('abcd')
    expect(cutAtLineEnd('short\n', 100)).toBe('short\n')
    expect(cutAtLineEnd('no limit at all', undefined)).toBe('no limit at all')
  })
})

describe('PagePreview', () => {
  it('a link\'s card says how to open it, in one quiet line under the header (YAZ-3935, point 9); a card with no hint has no line', async () => {
    readFile.mockImplementation(file('the body\n'))
    const panel = await show('/v/pages/Plan.md', {}, '⌘-click to open in a background tab')
    expect(panel.querySelector('.board-preview__hint')?.textContent).toBe('⌘-click to open in a background tab')
    act(() => root?.unmount())
    root = null
    document.body.replaceChildren()
    const plain = await show()
    expect(plain.querySelector('.board-preview__hint')).toBeNull()
  })

  it('a card file (YAZ-5037, from the index) has the card icon before its name in the header; a page has none', async () => {
    readFile.mockImplementation(file('```card\nTitle\n```\n'))
    const card = await show('/v/geo-140.md', {}, undefined, new Set(['/v/geo-140.md']))
    expect(card.querySelector('.board-preview__header > .card-file-icon + .board-preview__name')).not.toBeNull()
    act(() => root?.unmount())
    root = null
    document.body.replaceChildren()
    const page = await show('/v/pages/Plan.md', {}, undefined, new Set(['/v/geo-140.md']))
    expect(page.querySelector('.card-file-icon')).toBeNull()
  })

  it('C15, C16, C20: the board frame and header, the body below the frontmatter, in the vault`s text formatting', async () => {
    readFile.mockImplementation(file('---\ntitle: Plan\n---\n\n# Hello\n\nthe body\n'))
    const panel = await show('/v/pages/Plan.md', { '--text-size': '18px' } as CSSProperties)
    expect(panel.classList.contains('board-preview')).toBe(true)
    expect(panel.querySelector('.board-preview__name')?.textContent).toBe('Plan')
    expect(panel.querySelector('.board-preview__folder')?.textContent).toBe('pages')
    expect(placeOf(panel.querySelector('.board-preview__folder'))).toEqual({ kind: 'folder', icon: 'folder', title: 'Folder: pages' })
    expect(panel.style.getPropertyValue('--text-size')).toBe('18px')
    expect(readFile).toHaveBeenCalledExactlyOnceWith('/v/pages/Plan.md')
    expect(crepes).toHaveLength(1)
    expect(crepes[0].defaultValue).toBe('\n# Hello\n\nthe body\n')
    expect(panel.querySelector('.page-preview__body .editor-instance')).not.toBeNull()
    // C28: the panel closing destroys its Crepe — nothing grows between hovers.
    act(() => root?.unmount())
    root = null
    await act(async () => new Promise((r) => setTimeout(r, 0)))
    expect(crepes[0].destroy).toHaveBeenCalledTimes(1)
  })

  it('C17: a long body is drawn only up to the last line end before PAGE_PREVIEW_CHARS', async () => {
    const line = `${'x'.repeat(99)}\n` // 100 characters a line
    readFile.mockImplementation(file(line.repeat(100))) // 10,000 characters
    await show()
    const drawn = crepes[0].defaultValue ?? ''
    expect(drawn.length).toBeLessThan(PAGE_PREVIEW_CHARS)
    expect(drawn).toBe(line.repeat(PAGE_PREVIEW_CHARS / 100 - 1) + 'x'.repeat(99))
  })

  it('C18: an empty body, or one of only spaces, says "Empty page" and draws no Crepe', async () => {
    readFile.mockImplementation(file('---\ntitle: Plan\n---\n  \n\n'))
    const panel = await show()
    expect(panel.querySelector('.page-preview__body')?.textContent).toBe('Empty page')
    expect(crepes).toHaveLength(0)
  })

  it('C19: a page that cannot be read says "Preview unavailable"', async () => {
    readFile.mockRejectedValue({ code: 'TOO_LARGE', message: 'over 10 MB' })
    const panel = await show()
    expect(panel.querySelector('.page-preview__body')?.textContent).toBe('Preview unavailable')
    expect(crepes).toHaveLength(0)
  })

  it('YAZ-4094 G4: the page\'s own "Guide lines" and "Folding" go on its instance, and the editor is built with the page\'s folding', async () => {
    readFile.mockImplementation(file('---\nguide-lines: false\nfolding: false\n---\n* a\n  * b\n'))
    const panel = await show()
    const instance = panel.querySelector<HTMLElement>('.page-preview__body .editor-instance')!
    expect([instance.dataset.guideLines, instance.dataset.folding]).toEqual(['off', 'off'])
    expect(crepes[0].foldingOn?.()).toBe(false)
  })

  it('YAZ-4432: the page\'s own "Bullet threading" goes on its instance (a page with no choice carries no key: the test below)', async () => {
    readFile.mockImplementation(file('---\nbullet-threading: true\n---\n* a\n  * b\n'))
    const panel = await show()
    expect(panel.querySelector<HTMLElement>('.page-preview__body .editor-instance')!.dataset.threading).toBe('on')
  })

  it('YAZ-4094 F1: a page with no choice carries no key, and folds as Settings › "Folding default" says', async () => {
    const settings = vi.spyOn(storage, 'getSettings').mockReturnValue({ ...DEFAULT_SETTINGS, foldingOnByDefault: false })
    try {
      readFile.mockImplementation(file('* a\n  * b\n'))
      const panel = await show()
      const instance = panel.querySelector<HTMLElement>('.page-preview__body .editor-instance')!
      expect(instance.hasAttribute('data-guide-lines') || instance.hasAttribute('data-folding') || instance.hasAttribute('data-threading')).toBe(false)
      expect(crepes[0].foldingOn?.()).toBe(false)
      settings.mockReturnValue(DEFAULT_SETTINGS)
      act(() => root?.unmount())
      root = null
      crepes.length = 0
      document.body.replaceChildren()
      await show()
      expect(crepes[0].foldingOn?.()).toBe(true)
    } finally {
      settings.mockRestore()
    }
  })

  it('YAZ-6780 W6: passes vault root and pagePath as image options to ReadOnlyPage so local images resolve', async () => {
    readFile.mockImplementation(file('![pic](../assets/p.png)\n'))
    await show('/v/pages/Plan.md')
    expect(crepes[0].image).toEqual({ root: '/v', pagePath: '/v/pages/Plan.md' })
  })

  it('YAZ-6567 1E: shows a page ID or card-file ID right after the name when idInTitle is on, and hides it when off or absent', async () => {
    readFile.mockImplementation(file('body\n'))
    const source = createWikilinkResolveSource()
    source.update(
      () => null,
      [
        { path: '/v/pages/Plan.md', title: 'Plan', id: 'EMB-46', aliases: [], links: [], properties: {} } as never,
        { path: '/v/cards/card.md', title: 'DNS', kind: 'card', cards: [{ id: 'EMB-90', off: false, next: false, reviews: [] }], aliases: [], links: [], properties: {} } as never,
        { path: '/v/pages/Plain.md', title: 'Plain', aliases: [], links: [], properties: {} } as never,
      ],
      [],
      true,
    )
    const pageOn = await show('/v/pages/Plan.md', {}, undefined, undefined, { wikilinks: source, idInTitle: true })
    expect(pageOn.querySelector('.board-preview__name + .board-preview__id')?.textContent).toBe('EMB-46')
    act(() => root?.unmount())
    root = null
    document.body.replaceChildren()

    const pageOff = await show('/v/pages/Plan.md', {}, undefined, undefined, { wikilinks: source, idInTitle: false })
    expect(pageOff.querySelector('.board-preview__id')).toBeNull()
    act(() => root?.unmount())
    root = null
    document.body.replaceChildren()

    const cardOn = await show('/v/cards/card.md', {}, undefined, new Set(['/v/cards/card.md']), { wikilinks: source, idInTitle: true })
    expect(cardOn.querySelector('.board-preview__name + .board-preview__id')?.textContent).toBe('EMB-90')
    act(() => root?.unmount())
    root = null
    document.body.replaceChildren()

    const plainOn = await show('/v/pages/Plain.md', {}, undefined, undefined, { wikilinks: source, idInTitle: true })
    expect(plainOn.querySelector('.board-preview__id')).toBeNull()
  })
})
