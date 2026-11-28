import { access, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FILES_RENDERER_HOST, RENDERER_HOST } from './rendererUrl'

/**
 * One-time lossless `localStorage` migration from legacy top-level `app://yaseen` & `app://files`
 * origins to top-level `https://yaseen.localhost` & `https://files.yaseen.localhost` (YAZ-6749).
 *
 * Uses a hidden top-level BrowserWindow (NOT a cross-site iframe, because Chromium's Third-Party
 * Storage Partitioning isolates cross-site iframe `localStorage` from the user's top-level bucket).
 *
 * Fast paths (non-blocking `node:fs/promises`):
 * - Already migrated (marker file exists): returns `false` without creating a window.
 * - Fresh profile (no `Local Storage/leveldb` directory yet): writes marker and returns `false`.
 */
export const ORIGIN_MIGRATION_MARKER = '.migrated-https-origin-v1'
export const MIGRATE_STORAGE_PATH = '/__migrate-storage.html'

export const ORIGIN_MIGRATION_PAIRS: readonly (readonly [string, string])[] = [
  [`app://yaseen${MIGRATE_STORAGE_PATH}`, `https://${RENDERER_HOST}${MIGRATE_STORAGE_PATH}`],
  [`app://files${MIGRATE_STORAGE_PATH}`, `https://${FILES_RENDERER_HOST}${MIGRATE_STORAGE_PATH}`],
]

export interface MigrationWindow {
  loadURL: (url: string) => Promise<void>
  executeJavaScript: (code: string) => Promise<unknown>
  destroy: () => void
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

/**
 * Returns true only when an existing profile has a Chromium `Local Storage/leveldb` directory and
 * has not yet completed the `app://` -> `https://*.yaseen.localhost` migration.
 */
export async function needsOriginStorageMigration(userData: string): Promise<boolean> {
  const marker = join(userData, ORIGIN_MIGRATION_MARKER)
  if (await pathExists(marker)) return false
  const leveldb = join(userData, 'Local Storage', 'leveldb')
  if (!(await pathExists(leveldb))) {
    try {
      await writeFile(marker, '1\n')
    } catch {
      // Non-fatal: fresh profile has nothing to migrate anyway.
    }
    return false
  }
  return true
}

export async function migrateOriginStorage(userData: string, createWindow: () => MigrationWindow): Promise<boolean> {
  if (!(await needsOriginStorageMigration(userData))) return false
  const win = createWindow()
  try {
    for (const [fromUrl, toUrl] of ORIGIN_MIGRATION_PAIRS) {
      await win.loadURL(fromUrl)
      const entries = await win.executeJavaScript('Object.entries(localStorage)')
      if (!Array.isArray(entries) || entries.length === 0) continue
      await win.loadURL(toUrl)
      await win.executeJavaScript(
        `(function(items){for(const [k,v] of items){if(typeof k==='string'&&typeof v==='string'&&localStorage.getItem(k)===null){localStorage.setItem(k,v)}}})(${JSON.stringify(entries)})`,
      )
    }
    await writeFile(join(userData, ORIGIN_MIGRATION_MARKER), '1\n')
    return true
  } finally {
    win.destroy()
  }
}
