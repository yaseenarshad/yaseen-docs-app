import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ipcMain } from 'electron'
import { CONTRACT } from '@shared/ipc'
import type { IndexResponse } from '@shared/types'
import { createVaultRepoCache } from '../links/vaultRepoMap'
import { createStore } from '../store'
import { registerLinksIpc } from './links'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}))

const dirs: string[] = []
async function makeDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'yd-ipc-links-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  vi.mocked(ipcMain.handle).mockClear()
  while (dirs.length > 0) {
    await rm(dirs.pop()!, { recursive: true, force: true })
  }
})

function handlerOf(channel: string): (...args: unknown[]) => Promise<{ ok: boolean; value?: unknown; error?: unknown }> {
  const found = vi.mocked(ipcMain.handle).mock.calls.find(([ch]) => ch === channel)
  if (found === undefined) throw new Error(`No handler for ${channel}`)
  return found[1] as never
}

describe('registerLinksIpc (YAZ-6786)', () => {
  it('link:copy builds portable repo+ID URL, writes rich HTML + plain text clipboard, and escapes HTML', async () => {
    const base = await makeDir()
    const vault = path.join(base, 'ops')
    await mkdir(vault)
    const pagePath = path.join(vault, 'Q4 Strategy.md')
    await writeFile(pagePath, '# Q4 Strategy\n')

    const writeClipboard = vi.fn()
    const store = createStore(path.join(base, 'state.json'))
    const repoCache = createVaultRepoCache({
      originRemote: async () => 'https://github.com/demandkit/ops.git',
      isRealDirectory: async () => true,
    })

    const index: IndexResponse = {
      root: vault,
      records: [
        { path: pagePath, name: 'Q4 Strategy.md', basename: 'Q4 Strategy', folder: '', ext: 'md', size: 10, ctime: 1, mtime: 1, aliases: [], tags: [], id: 'YAZ-12', title: 'Q4 <Strategy> & Plan', properties: {}, links: [], embeds: [] },
      ],
      folders: [],
      boards: [],
      ids: true,
      letters: ['YAZ'],
      generatedAt: 1,
    }

    registerLinksIpc({
      store,
      repoCache,
      getIndex: async () => index,
      writeClipboard,
      handleLink: vi.fn(),
      routeResolved: vi.fn(),
      syncNow: vi.fn(async () => ({ state: 'synced' })),
      pickFolder: vi.fn(async () => null),
    })

    const copy = handlerOf(CONTRACT.link.copy.channel)
    const res = await copy({}, { path: pagePath, root: vault })
    expect(res).toEqual({
      ok: true,
      value: {
        url: 'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=YAZ-12',
        title: 'Q4 <Strategy> & Plan',
      },
    })
    expect(writeClipboard).toHaveBeenCalledWith({
      text: 'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=YAZ-12',
      html: '<a href="https://docs.yaseenarshad.com/open#r=demandkit/ops&amp;id=YAZ-12">Q4 &lt;Strategy&gt; &amp; Plan</a>',
    })

    // buildOnly returns URL without touching clipboard
    writeClipboard.mockClear()
    const buildRes = await copy({}, { path: pagePath, root: vault, buildOnly: true })
    expect(buildRes.ok).toBe(true)
    expect(writeClipboard).not.toHaveBeenCalled()
  })

  it('link:sync-and-retry pulls via syncNow and routes once file arrives', async () => {
    const base = await makeDir()
    const vault = path.join(base, 'ops')
    await mkdir(vault)
    const newPage = path.join(vault, 'Arrived.md')

    let synced = false
    const routeResolved = vi.fn()
    const store = createStore(path.join(base, 'state.json'))
    const repoCache = createVaultRepoCache({
      originRemote: async () => 'https://github.com/demandkit/ops.git',
      isRealDirectory: async () => true,
    })

    registerLinksIpc({
      store,
      repoCache,
      getIndex: async () => ({
        root: vault,
        records: synced
          ? [{ path: newPage, name: 'Arrived.md', basename: 'Arrived', folder: '', ext: 'md', size: 5, ctime: 1, mtime: 1, title: 'Arrived', aliases: [], tags: [], id: 'YAZ-99', properties: {}, links: [], embeds: [] }]
          : [],
        folders: [],
        boards: [],
        ids: true,
        letters: ['YAZ'],
        generatedAt: 1,
      }),
      writeClipboard: vi.fn(),
      handleLink: vi.fn(),
      routeResolved,
      syncNow: async () => {
        synced = true
        await writeFile(newPage, '# Arrived\n')
        return { state: 'synced' }
      },
      pickFolder: vi.fn(async () => null),
    })

    const syncAndRetry = handlerOf(CONTRACT.link.syncAndRetry.channel)
    const res = await syncAndRetry({}, { vaultRoot: vault, url: 'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=YAZ-99' })
    expect(res).toEqual({ ok: true, value: { ok: true } })
    expect(routeResolved).toHaveBeenCalledWith(vault, { path: newPage })
  })

  it('link:pick-folder-and-retry registers picked folder and opens target', async () => {
    const base = await makeDir()
    const vault = path.join(base, 'ops')
    await mkdir(vault)
    const docPath = path.join(vault, 'Spec.md')
    await writeFile(docPath, '# Spec\n')

    const routeResolved = vi.fn()
    const store = createStore(path.join(base, 'state.json'))
    const repoCache = createVaultRepoCache({
      originRemote: async () => 'https://github.com/demandkit/ops.git',
      isRealDirectory: async () => true,
    })

    registerLinksIpc({
      store,
      repoCache,
      getIndex: async () => ({ root: vault, records: [], folders: [], boards: [], ids: false, generatedAt: 1 }),
      writeClipboard: vi.fn(),
      handleLink: vi.fn(),
      routeResolved,
      syncNow: vi.fn(async () => ({ state: 'off' })),
      pickFolder: async () => vault,
    })

    const pickAndRetry = handlerOf(CONTRACT.link.pickFolderAndRetry.channel)
    const res = await pickAndRetry({}, { url: 'https://docs.yaseenarshad.com/open#r=demandkit/ops&p=Spec.md' })
    expect(res).toEqual({ ok: true, value: { ok: true } })
    expect(store.get().recents.some((r) => r.path === vault)).toBe(true)
    expect(routeResolved).toHaveBeenCalledWith(vault, { path: docPath })
  })
})
