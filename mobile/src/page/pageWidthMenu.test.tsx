// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READER_FILES, seedReaderVault } from '../dev/readerVault'
import { forgetSearch } from '../search/searchState'
import { mount, newPhone, type Harness } from '../screens/testing'
import { PAGE_WIDTH_KEY } from '../store/pageWidthPref'

const FILES: Record<string, string | Uint8Array> = {
  ...READER_FILES,
  // Has Mac's `page-width: narrow` in frontmatter — mobile must ignore it (Decision 2A).
  'MacNarrow.md': '---\ntitle: Mac Narrow\npage-width: narrow\npage-position: left\n---\n\n# Mac Narrow\n\nBody line.\n',
}

let h: Harness | null = null
beforeEach(() => {
  localStorage.clear()
  URL.createObjectURL = vi.fn(() => 'blob:phone/1')
  URL.revokeObjectURL = vi.fn()
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
})
afterEach(() => {
  h?.unmount()
  h = null
  forgetSearch()
  localStorage.clear()
})

async function waitFor(x: Harness, done: () => boolean, ms = 5000): Promise<void> {
  const until = Date.now() + ms
  while (!done()) {
    if (Date.now() > until) throw new Error(`Timed out. Screen: ${x.text().slice(0, 300)}`)
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))))
  }
}

describe('YAZ-6848: device-local Page width menu in PageView (Decisions 2A & 2B)', () => {
  it('ignores Mac page-width frontmatter, defaults to Full, and switches device-local width via ⋯ without touching vault files', async () => {
    const phone = await newPhone()
    await seedReaderVault(phone.store, phone.tokens, FILES)
    const x = await mount({ phone })
    h = x
    await x.click('Search')
    await waitFor(x, () => x.button(/^Mac Narrow, page/) !== null)
    await x.click(/^Mac Narrow, page/)
    await waitFor(x, () => x.host.querySelector('.reader__body h1') !== null)

    const reader = () => x.host.querySelector<HTMLElement>('article.reader')!
    // Default is Full (no data-page-width attribute), even though frontmatter has `page-width: narrow`.
    expect(reader().getAttribute('data-page-width')).toBeNull()

    // Open ⋯ menu -> select Medium (900px)
    await h.click('Page tools')
    const mediumBtn = [...h.host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((b) => b.textContent?.includes('Medium (900px)'))
    expect(mediumBtn).toBeDefined()
    await act(async () => void mediumBtn!.click())
    expect(reader().getAttribute('data-page-width')).toBe('medium')

    // Stored device-local in localStorage under PAGE_WIDTH_KEY
    const storedKeys = Object.keys(localStorage).filter((k) => k.startsWith(`${PAGE_WIDTH_KEY}\n`))
    expect(storedKeys.length).toBe(1)
    expect(localStorage.getItem(storedKeys[0]!)).toBe('medium')

    // Reset back to Full (Default) -> removes data attribute and localStorage entry
    await h.click('Page tools')
    const fullBtn = [...h.host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((b) => b.textContent?.includes('Full (Default)'))
    expect(fullBtn).toBeDefined()
    await act(async () => void fullBtn!.click())
    expect(reader().getAttribute('data-page-width')).toBeNull()
    expect(localStorage.getItem(storedKeys[0]!)).toBeNull()
  })
})
