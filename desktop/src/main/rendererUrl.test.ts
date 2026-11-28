import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_RENDERER_URL, FILES_RENDERER_HOST, RENDERER_HOST, isRendererHost, isRendererUrl, rendererUrlFor, resolveRendererFile } from './rendererUrl'

describe('rendererUrlFor (YAZ-3357, YAZ-6749): a Files window has an origin of its own, and production uses standard https://yaseen.localhost', () => {
  it('moves https://yaseen.localhost to files.yaseen.localhost, app://yaseen to app://files, and dev localhost to [::1]', () => {
    expect(DEFAULT_RENDERER_URL).toBe(`https://${RENDERER_HOST}/index.html`)
    expect(rendererUrlFor(DEFAULT_RENDERER_URL, false).toString()).toBe('https://yaseen.localhost/index.html')
    expect(rendererUrlFor(DEFAULT_RENDERER_URL, true).toString()).toBe(`https://${FILES_RENDERER_HOST}/index.html`)
    expect(rendererUrlFor('app://yaseen/index.html', false).toString()).toBe('app://yaseen/index.html')
    expect(rendererUrlFor('app://yaseen/index.html', true).toString()).toBe('app://files/index.html')
    expect(rendererUrlFor('http://localhost:5175/', true).toString()).toBe('http://[::1]:5175/')
    expect(new URL(rendererUrlFor('http://localhost:5175/', true)).origin).not.toBe(new URL('http://localhost:5175/').origin)
  })

  it('isRendererHost matches only the two virtual renderer hosts (case-insensitive, rejects ports and lookalikes)', () => {
    expect(isRendererHost(RENDERER_HOST)).toBe(true)
    expect(isRendererHost(FILES_RENDERER_HOST)).toBe(true)
    expect(isRendererHost('YASEEN.LOCALHOST')).toBe(true)
    expect(isRendererHost('yaseen.localhost:8443')).toBe(false)
    expect(isRendererHost('example.com')).toBe(false)
    expect(isRendererHost('api.github.com')).toBe(false)
    expect(isRendererHost('yaseen.localhost.evil.com')).toBe(false)
  })

  it('isRendererUrl takes either renderer, and nothing else', () => {
    expect(isRendererUrl('https://yaseen.localhost/index.html?win=a', DEFAULT_RENDERER_URL)).toBe(true)
    expect(isRendererUrl('https://files.yaseen.localhost/index.html?win=f', DEFAULT_RENDERER_URL)).toBe(true)
    expect(isRendererUrl('https://yaseen.localhost:8443/index.html', DEFAULT_RENDERER_URL)).toBe(false)
    expect(isRendererUrl('https://example.com/index.html', DEFAULT_RENDERER_URL)).toBe(false)
    expect(isRendererUrl('app://yaseen/index.html?win=a', 'app://yaseen/index.html')).toBe(true)
    expect(isRendererUrl('app://files/index.html?win=f', 'app://yaseen/index.html')).toBe(true)
    expect(isRendererUrl('app://drawio/index.html', 'app://yaseen/index.html')).toBe(false)
    expect(isRendererUrl('http://[::1]:5175/?win=f', 'http://localhost:5175/')).toBe(true)
    expect(isRendererUrl('https://example.com/', 'http://localhost:5175/')).toBe(false)
    expect(isRendererUrl('not a url', 'http://localhost:5175/')).toBe(false)
  })

  it('resolveRendererFile confines decoded paths inside baseDir and rejects traversal, null bytes, and malformed escapes', () => {
    const base = '/tmp/yd-renderer-root'
    expect(resolveRendererFile(base, '/')).toEqual({ file: resolve(base, 'index.html') })
    expect(resolveRendererFile(base, '//')).toEqual({ file: resolve(base, 'index.html') })
    expect(resolveRendererFile(base, '/assets/app.js')).toEqual({ file: resolve(base, 'assets/app.js') })
    expect(resolveRendererFile(base, '/assets/my%20font.woff2')).toEqual({ file: resolve(base, 'assets/my font.woff2') })
    expect(resolveRendererFile(base, '/../etc/passwd')).toEqual({ status: 403 })
    expect(resolveRendererFile(base, '/%2e%2e/etc/passwd')).toEqual({ status: 403 })
    expect(resolveRendererFile(base, '/assets/..%2f..%2fsecret')).toEqual({ status: 403 })
    expect(resolveRendererFile(base, '/..%2fyd-renderer-root-other/x.js')).toEqual({ status: 403 })
    expect(resolveRendererFile(base, '/.')).toEqual({ status: 403 })
    expect(resolveRendererFile(base, '/assets/a%00b.js')).toEqual({ status: 400 })
    expect(resolveRendererFile(base, '/%E0%A4%A')).toEqual({ status: 400 })
  })
})
