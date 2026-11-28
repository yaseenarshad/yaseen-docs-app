import { resolve, sep } from 'node:path'

/**
 * The renderer's address for a window (YAZ-3357 D11, YAZ-6749):
 *
 * Production windows load from standard secure virtual origins (`https://yaseen.localhost/index.html` and
 * `https://files.yaseen.localhost/index.html`, served locally via `protocol.handle('https', ...)`). Using a built-in
 * Chromium standard scheme (`https:`) instead of custom `app:` guarantees Electron 45 macOS App Shim processes
 * (`app_shim_loader`) always validate `url.mojom.Origin` during `remote_cocoa.mojom.WebContentsNSView.StartDrag`
 * (preventing `VALIDATION_ERROR_DESERIALIZATION_FAILED` window closes on HTML5 drags).
 *
 * A Files window still keeps its own origin (`files.yaseen.localhost`, or `[::1]` in dev) so Chromium's per-origin
 * zoom remains isolated from normal windows.
 */
const FILES_APP_HOST = 'files'
export const RENDERER_HOST = 'yaseen.localhost'
export const FILES_RENDERER_HOST = 'files.yaseen.localhost'
export const DEFAULT_RENDERER_URL = `https://${RENDERER_HOST}/index.html`

export const isRendererHost = (host: string): boolean => {
  const lower = host.toLowerCase()
  return lower === RENDERER_HOST || lower === FILES_RENDERER_HOST
}

/**
 * Resolve a request pathname against `baseDir` safely (modeled on `drawioFilePath`):
 * - Decodes percent-encoding (400 on malformed sequences)
 * - Rejects null bytes (400)
 * - Maps empty / root path to `index.html`
 * - Strictly confines the resolved path inside `baseDir + sep` (403 on escape or bare directory)
 */
export function resolveRendererFile(baseDir: string, pathname: string): { file: string } | { status: 400 | 403 } {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return { status: 400 }
  }
  if (decoded.includes('\0')) return { status: 400 }
  const stripped = decoded.replace(/^\/+/, '')
  const rel = stripped === '' ? 'index.html' : stripped
  const root = resolve(baseDir)
  const file = resolve(root, rel)
  if (!file.startsWith(root + sep)) return { status: 403 }
  return { file }
}

export function rendererUrlFor(base: string, files: boolean): URL {
  const url = new URL(base)
  if (!files) return url
  if (url.protocol === 'app:') url.host = FILES_APP_HOST
  else if (url.hostname === RENDERER_HOST) url.hostname = FILES_RENDERER_HOST
  else if (url.hostname === 'localhost') url.hostname = '[::1]'
  return url
}

/** `raw` is the renderer of a full window or of a Files window: the same scheme and path, on either host. */
export function isRendererUrl(raw: string, base: string): boolean {
  try {
    const actual = new URL(raw)
    return [rendererUrlFor(base, false), rendererUrlFor(base, true)].some((renderer) => actual.protocol === renderer.protocol && actual.host === renderer.host && actual.pathname === renderer.pathname)
  } catch {
    return false
  }
}
