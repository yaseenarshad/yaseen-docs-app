import { describe, expect, it, vi } from 'vitest'
import type { IndexRecord } from '@shared/types'
import { parseDocsLinkParams } from '@shared/links'
import { INDEX_STATE_NAME } from '../search/vaultData'
import { memoryBackend, openVaultStore, vaultId, type PhoneVault } from '../store'
import { PENDING_OPEN_KEY, savePendingOpen, type PendingOpenStorage } from '../store/pendingOpenPref'
import type { PhoneIndex } from '../sync/phoneIndex'
import { buildMobileDocsLink, buildMobileDocsLinkFromStore } from './copyDocsLink'
import { resolveTargetRoute, runOpenLinkHandoff } from './openLinkHandoff'

function memoryStorage(): PendingOpenStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

function rec(partial: Partial<IndexRecord> & Pick<IndexRecord, 'path' | 'name' | 'basename' | 'folder' | 'title'>): IndexRecord {
  return {
    ext: 'md',
    size: 100,
    ctime: 1,
    mtime: 1,
    properties: {},
    tags: [],
    aliases: [],
    links: [],
    embeds: [],
    ...partial,
  }
}

const SAMPLE_INDEX: PhoneIndex = {
  commit: 'abc123',
  rules: 7,
  records: {
    'notes/Welcome.md': rec({
      path: 'notes/Welcome.md',
      name: 'Welcome.md',
      basename: 'Welcome',
      folder: 'notes',
      title: 'Welcome',
      id: 'OPS-1',
      cards: [{ id: 'OPS-2', title: 'Inline card', off: false, next: false, reviews: [] }],
    }),
    'cards/Fact.md': rec({
      path: 'cards/Fact.md',
      name: 'Fact.md',
      basename: 'Fact',
      folder: 'cards',
      title: 'Fact',
      kind: 'card',
      id: 'OPS-3',
      cards: [{ id: 'OPS-3', title: 'Fact', off: false, next: false, reviews: [] }],
    }),
    'projects/.folder.md': rec({
      path: 'projects/.folder.md',
      name: '.folder.md',
      basename: '.folder',
      folder: 'projects',
      title: 'Projects',
      id: 'OPS-4',
    }),
  },
}

const SAMPLE_FILES = ['notes/Welcome.md', 'cards/Fact.md', 'projects/.folder.md', 'diagrams/arch.excalidraw', 'diagrams/flow.drawio', 'empty-dir/item.md']

describe('resolveTargetRoute', () => {
  it('resolves canonical IDs across pages, inline cards, card files, and folders (case-insensitive)', () => {
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&id=ops-1')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'page',
      path: 'notes/Welcome.md',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&id=OPS-2')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'card',
      path: 'notes/Welcome.md',
      id: 'OPS-2',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&id=OPS-3')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'card',
      path: 'cards/Fact.md',
      id: 'OPS-3',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&id=OPS-4')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'folder',
      path: 'projects',
    })
  })

  it('resolves vault-relative paths across pages, card files, drawings, folders, and vault-root', () => {
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&p=notes/Welcome.md')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'page',
      path: 'notes/Welcome.md',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&p=cards/Fact.md')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'card',
      path: 'cards/Fact.md',
      id: 'OPS-3',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&p=diagrams/arch.excalidraw')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'drawing',
      path: 'diagrams/arch.excalidraw',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&p=diagrams/flow.drawio')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'drawing',
      path: 'diagrams/flow.drawio',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&p=projects')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'folder',
      path: 'projects',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&p=projects/.folder.md')!, SAMPLE_INDEX, SAMPLE_FILES)).toEqual({
      kind: 'folder',
      path: 'projects',
    })
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops')!, SAMPLE_INDEX, SAMPLE_FILES)).toBe('vault-root')
    expect(resolveTargetRoute(parseDocsLinkParams('r=demandkit/ops&id=OPS-999')!, SAMPLE_INDEX, SAMPLE_FILES)).toBeNull()
  })
})

describe('runOpenLinkHandoff', () => {
  const v1: PhoneVault = { repo: 'demandkit/alpha', branch: 'main', addedAt: 1 }
  const v2: PhoneVault = { repo: 'demandkit/ops', branch: 'main', addedAt: 2 }

  async function seededStore() {
    const store = await openVaultStore(memoryBackend())
    const key = vaultId(v2)
    await store.setState(key, INDEX_STATE_NAME, SAMPLE_INDEX)
    await store.setCheckpoint(key, {
      commit: 'abc123',
      etag: null,
      shas: Object.fromEntries(SAMPLE_FILES.map((f) => [f, 'sha'])),
    })
    return store
  }

  it('returns none when storage is empty', async () => {
    const store = await seededStore()
    const storage = memoryStorage()
    const outcome = await runOpenLinkHandoff({
      phase: 'ready',
      list: { vaults: [v1, v2], open: vaultId(v1) },
      openKey: vaultId(v1),
      store,
      syncReady: true,
      switchVault: vi.fn(async () => {}),
      openRoute: vi.fn(),
      goHome: vi.fn(),
      storage,
    })
    expect(outcome).toEqual({ kind: 'none' })
  })

  it('switches to matching vault (case-insensitive) and opens resolved page route', async () => {
    const store = await seededStore()
    const storage = memoryStorage()
    savePendingOpen('r=DemandKit/OPS&id=OPS-1', storage)
    const switchVault = vi.fn(async () => {})
    const openRoute = vi.fn()
    const outcome = await runOpenLinkHandoff({
      phase: 'ready',
      list: { vaults: [v1, v2], open: vaultId(v1) },
      openKey: vaultId(v1),
      store,
      syncReady: true,
      switchVault,
      openRoute,
      goHome: vi.fn(),
      storage,
    })
    expect(switchVault).toHaveBeenCalledWith(vaultId(v2))
    expect(openRoute).toHaveBeenCalledWith({ kind: 'page', path: 'notes/Welcome.md' })
    expect(outcome).toEqual({ kind: 'opened', vaultKey: vaultId(v2), route: { kind: 'page', path: 'notes/Welcome.md' } })
    expect(storage.data.has(PENDING_OPEN_KEY)).toBe(false)
  })

  it('waits without clearing pending storage while matching vault has not finished initial sync', async () => {
    const store = await openVaultStore(memoryBackend())
    const storage = memoryStorage()
    savePendingOpen('r=demandkit/ops&id=OPS-1', storage)
    const outcome = await runOpenLinkHandoff({
      phase: 'ready',
      list: { vaults: [v2], open: vaultId(v2) },
      openKey: vaultId(v2),
      store,
      syncReady: false,
      switchVault: vi.fn(async () => {}),
      openRoute: vi.fn(),
      goHome: vi.fn(),
      storage,
    })
    expect(outcome).toEqual({ kind: 'wait' })
    expect(storage.data.get(PENDING_OPEN_KEY)).toBe('r=demandkit/ops&id=OPS-1')
  })

  it('shows dismissible add-vault notice naming the repo and iOS Safari / Home Screen storage split when vault is missing', async () => {
    const store = await seededStore()
    const storage = memoryStorage()
    savePendingOpen('r=other/repo&id=OTH-9', storage)
    const outcome = await runOpenLinkHandoff({
      phase: 'ready',
      list: { vaults: [v1], open: vaultId(v1) },
      openKey: vaultId(v1),
      store,
      syncReady: true,
      switchVault: vi.fn(async () => {}),
      openRoute: vi.fn(),
      goHome: vi.fn(),
      storage,
    })
    expect(outcome.kind).toBe('notice')
    if (outcome.kind === 'notice') {
      expect(outcome.notice.action).toBe('add-vault')
      expect(outcome.notice.message).toContain('other/repo')
      expect(outcome.notice.message).toContain('OTH-9')
      expect(outcome.notice.message).toContain('iOS Safari and the Home Screen app keep separate storage')
    }
    expect(storage.data.has(PENDING_OPEN_KEY)).toBe(false)
  })

  it('shows sign-in notice when user is signed out', async () => {
    const store = await seededStore()
    const storage = memoryStorage()
    savePendingOpen('r=demandkit/ops&id=OPS-1', storage)
    const outcome = await runOpenLinkHandoff({
      phase: 'sign-in',
      list: { vaults: [], open: null },
      openKey: null,
      store,
      syncReady: false,
      switchVault: vi.fn(async () => {}),
      openRoute: vi.fn(),
      goHome: vi.fn(),
      storage,
    })
    expect(outcome.kind).toBe('notice')
    if (outcome.kind === 'notice') {
      expect(outcome.notice.action).toBeNull()
      expect(outcome.notice.message).toContain('demandkit/ops')
      expect(outcome.notice.message).toContain('iOS Safari and the Home Screen app keep separate storage')
    }
  })

  it('shows missing-item notice with settings action when item is absent from synced vault', async () => {
    const store = await seededStore()
    const storage = memoryStorage()
    savePendingOpen('r=demandkit/ops&id=OPS-999', storage)
    const outcome = await runOpenLinkHandoff({
      phase: 'ready',
      list: { vaults: [v2], open: vaultId(v2) },
      openKey: vaultId(v2),
      store,
      syncReady: true,
      switchVault: vi.fn(async () => {}),
      openRoute: vi.fn(),
      goHome: vi.fn(),
      storage,
    })
    expect(outcome.kind).toBe('notice')
    if (outcome.kind === 'notice') {
      expect(outcome.notice.action).toBe('settings')
      expect(outcome.notice.message).toContain('OPS-999')
      expect(outcome.notice.message).toContain('demandkit/ops')
    }
  })
})

describe('buildMobileDocsLink', () => {
  it('prefers canonical ID from PhoneIndex and falls back to vault-relative path', async () => {
    expect(buildMobileDocsLink('demandkit/ops', { path: 'notes/Welcome.md' }, { records: SAMPLE_INDEX.records })).toBe(
      'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-1',
    )
    expect(buildMobileDocsLink('demandkit/ops', { path: 'notes/Welcome.md', id: 'OPS-2' }, { records: SAMPLE_INDEX.records })).toBe(
      'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-2',
    )
    expect(buildMobileDocsLink('demandkit/ops', { path: 'diagrams/arch.excalidraw' }, { records: SAMPLE_INDEX.records })).toBe(
      'https://docs.yaseenarshad.com/open#r=demandkit/ops&p=diagrams/arch.excalidraw',
    )
    expect(buildMobileDocsLink('demandkit/ops', { path: 'projects', isFolder: true }, { records: SAMPLE_INDEX.records })).toBe(
      'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-4',
    )
    expect(buildMobileDocsLink('demandkit/ops', { path: 'unindexed', isFolder: true }, { records: SAMPLE_INDEX.records })).toBe(
      'https://docs.yaseenarshad.com/open#r=demandkit/ops&p=unindexed',
    )

    const store = await openVaultStore(memoryBackend())
    await store.setState('demandkit/ops@main', INDEX_STATE_NAME, SAMPLE_INDEX)
    expect(await buildMobileDocsLinkFromStore(store, 'demandkit/ops@main', 'demandkit/ops', { path: 'projects', isFolder: true })).toBe(
      'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-4',
    )
  })
})
