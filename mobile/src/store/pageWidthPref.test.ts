import { describe, expect, it } from 'vitest'
import { PAGE_WIDTH_KEY, movePageWidth, readPageWidth, writePageWidth, type PageWidthStorage } from './pageWidthPref'

function memory(): PageWidthStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

describe('YAZ-6848: device-local per-page width preference (pageWidthPref)', () => {
  it('defaults to full when unset or corrupt', () => {
    const s = memory()
    expect(readPageWidth('v1', 'notes/a.md', s)).toBe('full')
    s.setItem(`${PAGE_WIDTH_KEY}\nv1\nnotes/a.md`, 'bogus')
    expect(readPageWidth('v1', 'notes/a.md', s)).toBe('full')
  })

  it('persists medium and narrow per vault + path, and deletes the key when reset to full', () => {
    const s = memory()
    writePageWidth('v1', 'notes/a.md', 'medium', s)
    writePageWidth('v1', 'notes/b.md', 'narrow', s)
    writePageWidth('v2', 'notes/a.md', 'narrow', s)
    expect(readPageWidth('v1', 'notes/a.md', s)).toBe('medium')
    expect(readPageWidth('v1', 'notes/b.md', s)).toBe('narrow')
    expect(readPageWidth('v2', 'notes/a.md', s)).toBe('narrow')

    writePageWidth('v1', 'notes/a.md', 'full', s)
    expect(readPageWidth('v1', 'notes/a.md', s)).toBe('full')
    expect(s.data.has(`${PAGE_WIDTH_KEY}\nv1\nnotes/a.md`)).toBe(false)
  })

  it('migrates the stored width when a page is renamed (R6)', () => {
    const s = memory()
    writePageWidth('v1', 'old.md', 'narrow', s)
    movePageWidth('v1', 'old.md', 'new.md', s)
    expect(readPageWidth('v1', 'old.md', s)).toBe('full')
    expect(readPageWidth('v1', 'new.md', s)).toBe('narrow')
    // Default full is a clean no-op on rename.
    movePageWidth('v1', 'missing.md', 'target.md', s)
    expect(s.data.has(`${PAGE_WIDTH_KEY}\nv1\ntarget.md`)).toBe(false)
  })

  it('degrades safely when storage throws (Private Browsing / quota)', () => {
    const broken: PageWidthStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readPageWidth('v1', 'a.md', broken)).toBe('full')
    expect(() => writePageWidth('v1', 'a.md', 'medium', broken)).not.toThrow()
    expect(() => writePageWidth('v1', 'a.md', 'full', broken)).not.toThrow()
  })
})
