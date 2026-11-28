import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ORIGIN_MIGRATION_MARKER, ORIGIN_MIGRATION_PAIRS, migrateOriginStorage, needsOriginStorageMigration, type MigrationWindow } from './migrateOriginStorage'

const temps: string[] = []
function makeProfile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'yd-migrate-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('migrateOriginStorage (YAZ-6749)', () => {
  it('skips immediately and marks fresh profiles that have no Local Storage/leveldb', async () => {
    const profile = makeProfile()
    const createWindow = vi.fn<() => MigrationWindow>()
    expect(await needsOriginStorageMigration(profile)).toBe(false)
    expect(existsSync(join(profile, ORIGIN_MIGRATION_MARKER))).toBe(true)
    expect(await migrateOriginStorage(profile, createWindow)).toBe(false)
    expect(createWindow).not.toHaveBeenCalled()
  })

  it('migrates unpartitioned top-level localStorage entries from app://yaseen and app://files and writes marker once', async () => {
    const profile = makeProfile()
    mkdirSync(join(profile, 'Local Storage', 'leveldb'), { recursive: true })
    const buckets: Record<string, Record<string, string>> = {
      'app://yaseen': { 'explore:zoom': '150', 'inbox:focus': 'true' },
      'https://yaseen.localhost': { existing: 'keep' },
      'app://files': { 'files:sort': 'name' },
      'https://files.yaseen.localhost': {},
    }
    let currentOrigin = ''
    const destroy = vi.fn()
    const win: MigrationWindow = {
      loadURL: vi.fn(async (url: string) => {
        const parsed = new URL(url)
        currentOrigin = `${parsed.protocol}//${parsed.host}`
      }),
      executeJavaScript: vi.fn(async (code: string): Promise<unknown> => {
        if (code === 'Object.entries(localStorage)') {
          return Object.entries(buckets[currentOrigin] ?? {})
        }
        const match = code.match(/\)\((\[.*\])\)$/)
        const items = JSON.parse(match![1]) as [string, string][]
        const store = (buckets[currentOrigin] ??= {})
        for (const [k, v] of items) {
          if (store[k] === undefined) store[k] = v
        }
        return undefined
      }),
      destroy,
    }
    const createWindow = vi.fn(() => win)

    expect(await migrateOriginStorage(profile, createWindow)).toBe(true)
    expect(createWindow).toHaveBeenCalledTimes(1)
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(buckets['https://yaseen.localhost']).toEqual({ existing: 'keep', 'explore:zoom': '150', 'inbox:focus': 'true' })
    expect(buckets['https://files.yaseen.localhost']).toEqual({ 'files:sort': 'name' })
    expect(readFileSync(join(profile, ORIGIN_MIGRATION_MARKER), 'utf8').trim()).toBe('1')

    // Second run is a zero-cost no-op.
    expect(await migrateOriginStorage(profile, createWindow)).toBe(false)
    expect(createWindow).toHaveBeenCalledTimes(1)
  })

  it('destroys window and does NOT write marker if migration fails, so next launch retries', async () => {
    const profile = makeProfile()
    mkdirSync(join(profile, 'Local Storage', 'leveldb'), { recursive: true })
    const destroy = vi.fn()
    const win: MigrationWindow = {
      loadURL: vi.fn(async () => {
        throw new Error('transient load failure')
      }),
      executeJavaScript: vi.fn(),
      destroy,
    }
    await expect(migrateOriginStorage(profile, () => win)).rejects.toThrow('transient load failure')
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(existsSync(join(profile, ORIGIN_MIGRATION_MARKER))).toBe(false)
  })

  it('skips when marker already exists even if leveldb is present', async () => {
    const profile = makeProfile()
    mkdirSync(join(profile, 'Local Storage', 'leveldb'), { recursive: true })
    writeFileSync(join(profile, ORIGIN_MIGRATION_MARKER), '1\n')
    const createWindow = vi.fn<() => MigrationWindow>()
    expect(await migrateOriginStorage(profile, createWindow)).toBe(false)
    expect(createWindow).not.toHaveBeenCalled()
    expect(ORIGIN_MIGRATION_PAIRS).toHaveLength(2)
  })
})
