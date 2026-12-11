/**
 * YAZ-6848: THE PAGE WIDTH KEPT ON THIS DEVICE (Decisions 2A & 2B): per-page reading width on wide screens (>= 720px),
 * by vault and page path, in `localStorage`. Device-local so iPad/mobile lives in its own world and never reads or
 * writes Mac's `page-width` frontmatter. Default is `'full'` (never written; choosing Full deletes the key). Every
 * read and write wraps `try/catch`: Private Browsing or full storage keeps the width while the page stays open.
 */
export const PAGE_WIDTH_KEY = 'notecard.pageWidth'

export const MOBILE_PAGE_WIDTHS = ['full', 'medium', 'narrow'] as const
export type MobilePageWidth = (typeof MOBILE_PAGE_WIDTHS)[number]

export type PageWidthStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const local = (): PageWidthStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const keyOf = (vault: string, path: string) => `${PAGE_WIDTH_KEY}\n${vault}\n${path}`

const isMobilePageWidth = (value: unknown): value is MobilePageWidth =>
  typeof value === 'string' && (MOBILE_PAGE_WIDTHS as readonly string[]).includes(value)

/** This page's saved reading width on this device (default `'full'`). */
export function readPageWidth(vault: string, path: string, storage: PageWidthStorage | null = local()): MobilePageWidth {
  try {
    const raw = storage?.getItem(keyOf(vault, path))
    return isMobilePageWidth(raw) ? raw : 'full'
  } catch {
    return 'full'
  }
}

/** Saves this page's reading width on this device; `'full'` removes the stored entry. */
export function writePageWidth(vault: string, path: string, width: MobilePageWidth, storage: PageWidthStorage | null = local()): void {
  try {
    if (width === 'full') storage?.removeItem(keyOf(vault, path))
    else storage?.setItem(keyOf(vault, path), width)
  } catch {
    // Private Browsing or full storage: keep the width in component state while open.
  }
}

/** A page renamed on the Mac (R6) keeps its device-local width under its new path. */
export function movePageWidth(vault: string, from: string, to: string, storage: PageWidthStorage | null = local()): void {
  const width = readPageWidth(vault, from, storage)
  if (width === 'full') return
  writePageWidth(vault, to, width, storage)
  writePageWidth(vault, from, 'full', storage)
}
