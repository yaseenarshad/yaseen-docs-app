import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IndexResponse } from '@shared/types'
import { resolveDocsLink } from './resolveDocsLink'
import { collectKnownVaultRoots, createVaultRepoCache } from './vaultRepoMap'

const dirs: string[] = []
async function makeDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'yd-docs-link-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  while (dirs.length > 0) {
    await rm(dirs.pop()!, { recursive: true, force: true })
  }
})

function emptyIndex(root: string, overrides: Partial<IndexResponse> = {}): IndexResponse {
  return {
    root,
    records: [],
    folders: [],
    boards: [],
    ids: true,
    letters: ['YAZ'],
    generatedAt: 1,
    ...overrides,
  }
}

describe('resolveDocsLink & vaultRepoMap (YAZ-6786)', () => {
  it('resolves vault by GitHub repo (case-insensitive) in strict priority order: open window -> connected shim -> recents', async () => {
    const base = await makeDir()
    const recentVault = path.join(base, 'ops-recent')
    const openVault = path.join(base, 'ops-open')
    await mkdir(recentVault)
    await mkdir(openVault)
    await writeFile(path.join(openVault, 'Plan.md'), '# Plan\n')

    const remotes = new Map<string, string | null>([
      [recentVault, 'git@github.com:DemandKit/Ops.git'],
      [openVault, 'https://github.com/demandkit/ops.git'],
    ])
    const repoCache = createVaultRepoCache({
      originRemote: async (r) => remotes.get(r) ?? null,
      isRealDirectory: async () => true,
    })

    const orderedRoots = collectKnownVaultRoots(
      {
        windows: [],
        recents: [{ path: recentVault, lastOpened: 100 }],
        folders: {},
        vaultSets: [],
      } as never,
      { liveWindowRoots: [openVault] },
    )

    const res = await resolveDocsLink(
      { vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'path', relPath: 'Plan.md' } },
      { repoCache, orderedRoots, getIndex: async (r) => emptyIndex(r) },
    )
    expect(res).toEqual({
      kind: 'resolved',
      vaultRoot: openVault,
      landing: { path: path.join(openVault, 'Plan.md') },
    })
  })

  it('resolves IDs across all 4 index buckets: pages, folder pages (with isFolderPage), boards, and inline cards', async () => {
    const vault = await makeDir()
    const subDir = path.join(vault, 'Strategy')
    await mkdir(subDir)
    const pagePath = path.join(vault, 'Roadmap.md')
    const folderSettingsPath = path.join(subDir, '.folder.md')
    const boardPath = path.join(vault, 'Arch.excalidraw')
    const cardsPagePath = path.join(vault, 'Notes.md')
    await writeFile(pagePath, '---\nid: YAZ-12\n---\n')
    await writeFile(folderSettingsPath, '---\nid: YAZ-20\n---\n')
    await writeFile(boardPath, '{}')
    await writeFile(cardsPagePath, '# Notes\n')

    const index = emptyIndex(vault, {
      letters: ['YAZ', 'OLD'],
      records: [
        { path: pagePath, name: 'Roadmap.md', basename: 'Roadmap', folder: '', ext: 'md', size: 10, ctime: 1, mtime: 1, title: 'Roadmap', aliases: [], tags: [], id: 'YAZ-12', properties: {}, links: [], embeds: [] },
        {
          path: cardsPagePath,
          name: 'Notes.md',
          basename: 'Notes',
          folder: '',
          ext: 'md',
          size: 10,
          ctime: 1,
          mtime: 1,
          title: 'Notes',
          aliases: [],
          tags: [],
          properties: {},
          links: [],
          embeds: [],
          cards: [{ id: 'YAZ-45', title: 'ATP', off: false, next: false, reviews: [] }],
        },
      ],
      folders: [
        { path: folderSettingsPath, name: '.folder.md', basename: '.folder', folder: 'Strategy', ext: 'md', size: 10, ctime: 1, mtime: 1, title: 'Strategy', aliases: [], tags: [], id: 'YAZ-20', properties: {}, links: [], embeds: [] },
      ],
      boards: [{ path: boardPath, id: 'YAZ-30' }],
    })

    const repoCache = createVaultRepoCache({
      originRemote: async () => 'https://github.com/demandkit/ops.git',
      isRealDirectory: async () => true,
    })
    const deps = { repoCache, orderedRoots: [vault], getIndex: async () => index }

    // 1. Page by former `was` ID + drawingIndex
    expect(
      await resolveDocsLink({ vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'OLD-12', drawingIndex: 1 } }, deps),
    ).toEqual({
      kind: 'resolved',
      vaultRoot: vault,
      landing: { path: pagePath, drawingIndex: 1 },
    })

    // 2. Folder page ID resolves to directory path with `isFolderPage: true` (never solo vault)
    expect(
      await resolveDocsLink({ vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'YAZ-20' } }, deps),
    ).toEqual({
      kind: 'resolved',
      vaultRoot: vault,
      landing: { path: subDir, isFolderPage: true },
    })

    // 3. Board ID
    expect(
      await resolveDocsLink({ vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'YAZ-30' } }, deps),
    ).toEqual({
      kind: 'resolved',
      vaultRoot: vault,
      landing: { path: boardPath },
    })

    // 4. Inline card ID
    expect(
      await resolveDocsLink({ vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'YAZ-45' } }, deps),
    ).toEqual({
      kind: 'resolved',
      vaultRoot: vault,
      landing: { path: cardsPagePath, cardId: 'YAZ-45' },
    })
  })

  it('rejects hidden/dot entries, traversal, symlink escapes, and unsupported file types (P14)', async () => {
    const base = await makeDir()
    const vault = path.join(base, 'vault')
    const outside = path.join(base, 'secret.md')
    await mkdir(path.join(vault, '.yaseendocs'), { recursive: true })
    await writeFile(path.join(vault, '.yaseendocs', 'settings.json'), '{}')
    await writeFile(path.join(vault, 'archive.zip'), 'PK')
    await writeFile(outside, 'secret')
    await symlink(outside, path.join(vault, 'escape.md'))

    const repoCache = createVaultRepoCache({
      originRemote: async () => null,
      isRealDirectory: async () => true,
    })
    const deps = { repoCache, orderedRoots: [vault], getIndex: async (r: string) => emptyIndex(r) }

    expect((await resolveDocsLink({ vault: { kind: 'vault', vault: 'vault' }, item: { kind: 'path', relPath: '.yaseendocs/settings.json' } }, deps)).kind).toBe('rejected')
    expect((await resolveDocsLink({ vault: { kind: 'vault', vault: 'vault' }, item: { kind: 'path', relPath: '../secret.md' } }, deps)).kind).toBe('rejected')
    expect((await resolveDocsLink({ vault: { kind: 'vault', vault: 'vault' }, item: { kind: 'path', relPath: 'escape.md' } }, deps)).kind).toBe('rejected')
    expect((await resolveDocsLink({ vault: { kind: 'vault', vault: 'vault' }, item: { kind: 'path', relPath: 'archive.zip' } }, deps)).kind).toBe('rejected')
  })

  it('returns missing-vault when repo is unknown and missing-item when vault exists locally but ID is not pulled yet', async () => {
    const vault = await makeDir()
    const repoCache = createVaultRepoCache({
      originRemote: async () => 'https://github.com/demandkit/ops.git',
      isRealDirectory: async () => true,
    })

    const missingVault = await resolveDocsLink(
      { vault: { kind: 'repo', repo: 'demandkit/other' }, item: { kind: 'id', id: 'YAZ-99' } },
      { repoCache, orderedRoots: [vault], getIndex: async (r) => emptyIndex(r) },
    )
    expect(missingVault).toEqual({
      kind: 'missing-vault',
      vaultLabel: 'demandkit/other',
      repo: 'demandkit/other',
      itemLabel: 'YAZ-99',
    })

    const missingItem = await resolveDocsLink(
      { vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'YAZ-999' } },
      { repoCache, orderedRoots: [vault], getIndex: async (r) => emptyIndex(r) },
    )
    expect(missingItem).toEqual({
      kind: 'missing-item',
      vaultRoot: vault,
      repo: 'demandkit/ops',
      itemLabel: 'YAZ-999',
    })
  })

  it('caches repo probe results and only re-probes on miss', async () => {
    const vault = await makeDir()
    await writeFile(path.join(vault, 'Doc.md'), '# Doc\n')
    const originRemote = vi.fn(async () => 'https://github.com/demandkit/ops.git')
    const repoCache = createVaultRepoCache({ originRemote, isRealDirectory: async () => true })
    const deps = { repoCache, orderedRoots: [vault], getIndex: async (r: string) => emptyIndex(r) }

    await resolveDocsLink({ vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'path', relPath: 'Doc.md' } }, deps)
    await resolveDocsLink({ vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'path', relPath: 'Doc.md' } }, deps)
    expect(originRemote).toHaveBeenCalledTimes(1)
  })
})
