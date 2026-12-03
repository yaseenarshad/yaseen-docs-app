import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOGO_CANVAS, LOGO_CROP, LOGO_SOURCE, iconSvg, pngSize, SPLASH_SCREENS } from './images'
import { WORKER_SOURCES, shellFiles } from './pwaPlugin'
import { freePort } from './freePort'

/** The home-screen app (YAZ-5087): the manifest, the icons, the iOS tags, the splash, the publish config. */

const here = new URL('..', import.meta.url).pathname
const read = (path: string) => readFileSync(join(here, path), 'utf8')
const css = read('src/styles.css')
const token = (block: 'light' | 'dark', name: string) => {
  const from = block === 'light' ? css.indexOf(':root {') : css.indexOf(":root:where([data-scheme='dark'])")
  return new RegExp(`${name}:\\s*(#[0-9a-f]{6});`).exec(css.slice(from))![1]
}
const manifest = JSON.parse(read('public/manifest.webmanifest'))
const html = read('index.html')

describe("the app's name (YAZ-5476, Yaseen: \"make it actually call it like Yaseen Docs\")", () => {
  it('"Yaseen Docs" in each place iOS and the browser read it: the manifest name and short name, the page title, the Home Screen title, the landing page', () => {
    const NAME = 'Yaseen Docs'
    expect(read('friend.html')).toContain('<title>A friend on Yaseen Docs</title>')
    expect(read('friend.html')).not.toContain('Notecard')
    expect([manifest.name, manifest.short_name]).toEqual([NAME, NAME])
    expect(html).toContain(`<title>${NAME}</title>`)
    expect(html).toContain(`<meta name="apple-mobile-web-app-title" content="${NAME}" />`)
  })
})

describe('the web app manifest', () => {
  it('"Yaseen Docs" (YAZ-5476), standalone, the whole site', () => {
    expect(manifest.name).toBe('Yaseen Docs')
    expect(manifest.short_name).toBe('Yaseen Docs')
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.id).toBe('/')
  })

  it("its colours are the app's tokens: the dark background (no white flash in dark mode); YAZ-5661: no bar colour of its own", () => {
    expect(manifest.background_color).toBe(token('dark', '--bg'))
    // A manifest colour is one colour for light and dark: iOS showed it (white) behind the clock in the dark app.
    // The bar is the page's: the theme-color tags and the page's background, as Settings › Appearance says.
    expect('theme_color' in manifest).toBe(false)
  })

  it('YAZ-5476: the icon is the Mac app\'s own logo (desktop/build/icon.png), full-bleed; the Y is inside the maskable safe circle', () => {
    expect(LOGO_SOURCE.endsWith('/desktop/build/icon.png')).toBe(true)
    expect(pngSize(LOGO_SOURCE)).toEqual({ width: LOGO_CANVAS, height: LOGO_CANVAS })
    const svg = iconSvg()
    expect(svg).toContain(`data:image/png;base64,${readFileSync(LOGO_SOURCE).toString('base64')}`)
    expect(svg).toContain('<rect width="512" height="512" fill="url(#bg)"/>')
    // The crop is inside the Mac picture's rounded square (822 px from 101 px), past its bevel.
    expect(LOGO_CROP.from).toBeGreaterThan(101)
    expect(LOGO_CROP.from + LOGO_CROP.size).toBeLessThan(101 + 822)
    // The Y's farthest corner (its arms' tops, about x 346 and 677, y 325 in the Mac picture) inside a circle of 40% of the width.
    const k = 512 / LOGO_CROP.size
    const corner = Math.hypot((677 - LOGO_CROP.from) * k - 256, (325 - LOGO_CROP.from) * k - 256)
    expect(corner).toBeLessThan(0.4 * 512)
    // No old drawing left: the favicon is the 192 px icon.
    expect(existsSync(join(here, 'public/icons/icon.svg'))).toBe(false)
    expect(html).toContain('<link rel="icon" href="/icons/icon-192.png" type="image/png" sizes="192x192" />')
  })

  it('icons: 192, 512 and a maskable 512, each a real PNG of its size', () => {
    const want = [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]
    expect(manifest.icons).toEqual(want)
    for (const icon of want) {
      const [w, h] = icon.sizes.split('x').map(Number)
      expect([icon.src, pngSize(join(here, 'public', icon.src))]).toEqual([icon.src, { width: w, height: h }])
    }
  })
})

describe('the page head for iOS', () => {
  it('the Home Screen tags: the name, the 180 px icon, standalone, the status bar', () => {
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Yaseen Docs" />')
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />')
    expect(html).toContain('<meta name="mobile-web-app-capable" content="yes" />')
    expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="default" />')
    expect(html).toContain('<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />')
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
    expect(pngSize(join(here, 'public/icons/apple-touch-icon.png'))).toEqual({ width: 180, height: 180 })
  })

  it('the viewport covers the whole screen (the safe areas are the CSS\'s)', () => {
    expect(html).toMatch(/<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*"/)
  })

  it("light and dark: the bar colour of each, and the page's own colour scheme before any CSS", () => {
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${token('light', '--bg')}" />`)
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${token('dark', '--bg')}" />`)
    expect(html).toContain('<meta name="color-scheme" content="light dark" />')
    expect(html).toContain('<meta name="referrer" content="no-referrer" />')
  })

  it('YAZ-5661 round 2: the strip behind the clock is in the page from the start, before the app (aria-hidden, no tap)', () => {
    expect(html).toMatch(/<body>\s*(?:<!--[^>]*-->\s*)?<div class="status-strip" aria-hidden="true"><\/div>\s*<div id="root"><\/div>/)
  })

  it('YAZ-5661 round 3: the saved Appearance is on the page before its first paint: a classic script in the head, before the stylesheet', () => {
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head).toContain('<script src="/appearance-boot.js"></script>')
    expect(head).not.toMatch(/<script(?![^>]*src=)/)
    expect(existsSync(join(here, 'public/appearance-boot.js'))).toBe(true)
  })

  it('YAZ-5287: the supported iPhone sizes, each with a splash (points and scale)', () => {
    const sizes = SPLASH_SCREENS.map((s) => `${s.width}x${s.height}@${s.ratio}`).sort()
    for (const want of ['440x956@3', '420x912@3', '402x874@3', '430x932@3', '393x852@3', '428x926@3', '390x844@3', '414x896@3', '375x812@3', '414x896@2', '375x667@2']) {
      expect([want, sizes.includes(want)]).toEqual([want, true])
    }
  })

  it('a splash picture for each iPhone size, light and dark, in the background colour (iOS shows white without one)', () => {
    expect(SPLASH_SCREENS.length).toBeGreaterThanOrEqual(11)
    for (const s of SPLASH_SCREENS) {
      for (const scheme of ['light', 'dark'] as const) {
        const file = `/splash/${scheme}-${s.width * s.ratio}x${s.height * s.ratio}.png`
        const media = `(device-width: ${s.width}px) and (device-height: ${s.height}px) and (-webkit-device-pixel-ratio: ${s.ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`
        expect(html).toContain(`<link rel="apple-touch-startup-image" media="${media}" href="${file}" />`)
        expect([file, existsSync(join(here, 'public', file))]).toEqual([file, true])
      }
    }
  })
})

describe('the shell list the worker keeps', () => {
  it('the hashed build files, the pages under their served address, the manifest and icons; not the splash, the headers or the worker', () => {
    const list = shellFiles(
      ['index.html', 'friend.html', 'group.html', 'join.html', 'open.html', 'assets/index-a1.js', 'assets/engine-b2.js', 'assets/index-d4.css', 'assets/friend-e5.js', 'assets/open-f6.js', 'assets/x.js.map'],
      ['_headers', 'manifest.webmanifest', 'appearance-boot.js', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'splash/dark-1179x2556.png', 'sw.js', 'robots.txt'],
    )
    expect(list).toEqual([
      '/',
      '/appearance-boot.js',
      '/assets/engine-b2.js',
      '/assets/friend-e5.js',
      '/assets/index-a1.js',
      '/assets/index-d4.css',
      '/assets/open-f6.js',
      '/friend',
      '/group',
      '/icons/apple-touch-icon.png',
      '/icons/icon-192.png',
      '/join',
      '/manifest.webmanifest',
      '/open',
    ])
  })
})

describe("the worker's version (YAZ-5303)", () => {
  it("includes the worker's own code: a worker change alone is a new version, never the running version's cache", () => {
    for (const f of ['sw.ts', 'swCore.ts', 'killSwitch.ts']) expect([f, WORKER_SOURCES.some((s) => s.endsWith(`/src/pwa/${f}`))]).toEqual([f, true])
    for (const s of WORKER_SOURCES) expect([s, existsSync(new URL(s, new URL('./pwaPlugin.ts', import.meta.url)))]).toEqual([s, true])
  })
})

describe('the publish config (decision 8, round 12 item 14)', () => {
  const jsonc = (text: string) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''))
  const config = jsonc(read('wrangler.jsonc'))

  it('the phone Worker: static files, no workers.dev, the real address only; YAZ-5645: the script runs first for /api/github/* only', () => {
    expect(config.name).toBe('yaseen-notecards-preview')
    expect(config.account_id).toBe('06ed69083fae875c626d37f9c05405a3')
    expect(config.workers_dev).toBe(false)
    expect(config.preview_urls).toBe(false)
    // YAZ-5579: one address, the real one; the preview addresses are detached.
    expect(config.routes).toEqual([{ pattern: 'docs.yaseenarshad.com', custom_domain: true }])
    expect(config.assets).toEqual({ directory: './dist', binding: 'ASSETS', run_worker_first: ['/api/github/*', '/api/friends/*', '/auth/callback'], not_found_handling: 'single-page-application', html_handling: 'auto-trailing-slash' })
    expect(config.main).toBe('./worker/index.ts')
    // YAZ-6200: Friends uses one D1 binding (`FRIENDS_DB`); no KV, R2, Durable Object, or plaintext vars.
    expect(config.d1_databases).toEqual([
      expect.objectContaining({ binding: 'FRIENDS_DB', database_name: 'yaseen-docs-friends' }),
    ])
    for (const kind of ['kv_namespaces', 'r2_buckets', 'durable_objects', 'vars']) expect([kind, config[kind]]).toEqual([kind, undefined])
    expect(JSON.stringify(config)).not.toMatch(/"notecards?\.yaseenarshad\.com"|yaseen-notecards"/)
  })

  it('one script builds, then publishes the preview', () => {
    const root = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8'))
    // YAZ-5645 GHF: never a deploy without the Worker secret of "Sign in with GitHub" (`workerSecret.ts`).
    expect(root.scripts['mobile:publish:preview']).toMatch(/^npm run mobile:build && npm run mobile:prove-edge-back && npm run mobile:keep-previous && npm run mobile:check-secret -- before && npx --yes wrangler@\d+\.\d+\.\d+ deploy --config mobile\/wrangler\.jsonc && npm run mobile:check-secret -- after$/)
    // YAZ-5303: the live build's chunks stay on the host for one more deploy.
    expect(root.scripts['mobile:keep-previous']).toBe('vite-node mobile/publish/keepPreviousCli.ts')
  })

  it('the publish proofs take free ports: a Chrome that holds a port does not fail the publish', async () => {
    for (const f of ['proveEdgeBack.ts', 'proveLayout.ts']) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')
      expect([f, src.includes('const DEBUG = await freePort(process.env.PROOF_DEBUG)'), src.includes('const PORT = await freePort(process.env.PROOF_PORT)')]).toEqual([f, true, true])
    }
    const { createServer } = await import('node:net')
    const held = createServer()
    await new Promise<void>((r) => held.listen(0, '127.0.0.1', r))
    const taken = (held.address() as { port: number }).port
    const port = await freePort()
    expect(port).not.toBe(taken)
    const probe = createServer()
    await new Promise<void>((resolve, reject) => (probe.once('error', reject), probe.listen(port, '127.0.0.1', resolve)))
    await Promise.all([new Promise((r) => probe.close(r)), new Promise((r) => held.close(r))])
    expect(await freePort('9354')).toBe(9354)
  })

  it('YAZ-5285: one script publishes the kill switch to the PREVIEW; the README says what to do when a bad version ships', () => {
    const root = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8'))
    expect(root.scripts['mobile:publish:preview:kill-switch']).toMatch(/^NOTECARDS_KILL_SWITCH=1 npm run mobile:build && npm run mobile:keep-previous && npx --yes wrangler@\d+\.\d+\.\d+ deploy --config mobile\/wrangler\.jsonc$/)
    const readme = read('README.md')
    const part = readme.slice(readme.indexOf('## If a bad version ships'))
    expect(part.startsWith('## If a bad version ships')).toBe(true)
    for (const words of ['rollback', 'versions list', 'mobile:publish:preview:kill-switch', 'IndexedDB', 'app switcher']) expect([words, part.includes(words)]).toEqual([words, true])
  })
})
