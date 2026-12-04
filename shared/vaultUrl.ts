/**
 * Shared codec for `app://vault/` URLs (YAZ-6780).
 *
 * Putting `root`, `ref`, and optional `from` in query parameters keeps WHATWG URL path
 * normalization from collapsing `..` segments in parent-relative links like `../assets/pic.png`
 * or `../../../assets/pic.png` before Electron's protocol handler sees the request.
 *
 * The trailing `/` (`app://vault/?...`) is preserved so existing `startsWith('app://vault/')`
 * checks stay true. Decoding uses raw `decodeURIComponent` on the query string (never
 * `URLSearchParams.get()`) so `+` stays `+` and malformed UTF-8 percent-escapes reject cleanly
 * instead of silently turning into `\uFFFD`.
 */

export interface VaultUrl {
  /** Absolute vault root, decoded. */
  root: string
  /** The asset link as written, decoded. */
  ref: string
  /** Root-relative directory of the linking page, decoded; absent when omitted (e.g. leading `/`). */
  from?: string
}

/** Builds an `app://vault/?root=…&ref=…[&from=…]` URL. */
export function buildVaultUrl(root: string, ref: string, from?: string): string {
  const base = `app://vault/?root=${encodeURIComponent(root)}&ref=${encodeURIComponent(ref)}`
  return from === undefined ? base : `${base}&from=${encodeURIComponent(from)}`
}

/** Parses an `app://vault/?root=…&ref=…[&from=…]` URL, or returns null for any malformed/unsafe input. */
export function parseVaultUrl(url: string): VaultUrl | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'app:' || parsed.host !== 'vault' || parsed.pathname !== '/') return null
  const raw = parsed.search.startsWith('?') ? parsed.search.slice(1) : ''
  if (raw === '') return null

  let root: string | undefined
  let ref: string | undefined
  let from: string | undefined

  for (const part of raw.split('&')) {
    if (part === '') continue
    const eq = part.indexOf('=')
    const rawKey = eq === -1 ? part : part.slice(0, eq)
    const rawVal = eq === -1 ? '' : part.slice(eq + 1)
    let key: string
    let val: string
    try {
      key = decodeURIComponent(rawKey)
      val = decodeURIComponent(rawVal)
    } catch {
      return null
    }
    if (key === 'root' && root === undefined) root = val
    else if (key === 'ref' && ref === undefined) ref = val
    else if (key === 'from' && from === undefined) from = val
  }

  if (root === undefined || !root.startsWith('/') || root.includes('\0')) return null
  if (ref === undefined || ref === '' || ref.includes('\0')) return null
  if (from !== undefined && from.includes('\0')) return null

  return from === undefined ? { root, ref } : { root, ref, from }
}
