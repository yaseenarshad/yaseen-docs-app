import { lstat, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { isAppVault } from '@shared/appVaults'
import type { DocsVaultRef } from '@shared/links'
import { stripSlash, vaultLaunchersOf, type AppState } from '@shared/types'
import { git, resolveGit } from '../git/exec'
import { repoOfRemote } from '../git/repoOfRemote'

/**
 * Rebuildable in-memory cache mapping local vault roots to their GitHub `owner/repo` slug (YAZ-6786 D2).
 *
 * Enforces the same `.git`-at-root gate as `desktop/src/main/git/detect.ts` so a subfolder vault nested inside
 * a larger monorepo never inherits the parent repo's `origin` and collides on `r=`. Never writes to disk.
 */

const CACHE_TTL_MS = 60_000
const GIT_REMOTE_TIMEOUT_MS = 2_000

export interface VaultRepoProbe {
  /** Reads the `origin` remote URL of `root` ONLY when `.git` exists directly at `root`. */
  originRemote(root: string): Promise<string | null>
  /** True when `root` is a real (non-symlink) directory whose realpath equals `path.resolve(root)`. */
  isRealDirectory(root: string): Promise<boolean>
}

export const defaultVaultRepoProbe: VaultRepoProbe = {
  async originRemote(root: string): Promise<string | null> {
    if ((await stat(path.join(root, '.git')).catch(() => null)) === null) return null
    const bin = await resolveGit()
    if (bin === null) return null
    const res = await git(bin, root, ['remote', 'get-url', 'origin'], { timeoutMs: GIT_REMOTE_TIMEOUT_MS })
    return res.code === 0 ? res.stdout.trim() || null : null
  },
  async isRealDirectory(root: string): Promise<boolean> {
    if (!path.isAbsolute(root)) return false
    const st = await lstat(root).catch(() => null)
    if (st === null || st.isSymbolicLink() || !st.isDirectory()) return false
    return (await realpath(root).catch(() => null)) === path.resolve(root)
  },
}

export interface VaultRepoCache {
  /** GitHub `owner/repo` slug for `root` (or null when non-git / subfolder / non-github.com). */
  repoForVault(root: string, opts?: { refresh?: boolean }): Promise<string | null>
  /** Resolves a `DocsVaultRef` against priority-ordered known local roots. */
  findLocalVault(vaultRef: DocsVaultRef, orderedRoots: readonly string[]): Promise<string | null>
  /** Drops cached entries (e.g. after a folder picker or repo connect). */
  invalidate(root?: string): void
}

export function createVaultRepoCache(
  probe: VaultRepoProbe = defaultVaultRepoProbe,
  now: () => number = () => Date.now(),
): VaultRepoCache {
  const entries = new Map<string, { repo: string | null; checkedAt: number }>()

  const repoForVault = async (root: string, opts?: { refresh?: boolean }): Promise<string | null> => {
    const clean = stripSlash(root)
    const cached = entries.get(clean)
    if (opts?.refresh !== true && cached !== undefined && now() - cached.checkedAt < CACHE_TTL_MS) {
      return cached.repo
    }
    const remote = await probe.originRemote(clean).catch(() => null)
    const repo = remote !== null ? repoOfRemote(remote) : null
    entries.set(clean, { repo, checkedAt: now() })
    return repo
  }

  const findLocalVault = async (vaultRef: DocsVaultRef, orderedRoots: readonly string[]): Promise<string | null> => {
    if (orderedRoots.length === 0) return null

    // Verify directories in parallel while preserving strict caller priority order.
    const validFlags = await Promise.all(orderedRoots.map((root) => probe.isRealDirectory(root).catch(() => false)))
    const validRoots = orderedRoots.filter((_, i) => validFlags[i])
    if (validRoots.length === 0) return null

    if (vaultRef.kind === 'vault') {
      const wanted = vaultRef.vault.toLowerCase()
      return validRoots.find((root) => path.basename(root).toLowerCase() === wanted) ?? null
    }

    const wanted = vaultRef.repo.toLowerCase()
    const checkAll = async (refresh: boolean): Promise<string | null> => {
      const slugs = await Promise.all(validRoots.map((root) => repoForVault(root, { refresh })))
      for (let i = 0; i < validRoots.length; i++) {
        if (slugs[i]?.toLowerCase() === wanted) return validRoots[i]
      }
      return null
    }

    const first = await checkAll(false)
    if (first !== null) return first
    // Re-probe once on miss in case a remote was recently configured or a clone was updated.
    return checkAll(true)
  }

  const invalidate = (root?: string): void => {
    if (root === undefined) entries.clear()
    else entries.delete(stripSlash(root))
  }

  return { repoForVault, findLocalVault, invalidate }
}

/**
 * Collects all known local vault roots in strict resolution priority (YAZ-6786 D2 / P7):
 * 1. Most-recently-focused live open windows
 * 2. Connected Vault App Shims
 * 3. Installed Vault App Shims (folders with configured launchers)
 * 4. `recents` MRU order
 * 5. Remaining known `folders` and `vaultSets` roots
 */
export function collectKnownVaultRoots(
  state: AppState,
  opts?: {
    liveWindowRoots?: readonly string[]
    connectedShimRoots?: readonly string[]
  },
): string[] {
  const seen = new Set<string>()
  const ordered: string[] = []
  const add = (raw: string): void => {
    if (!path.isAbsolute(raw)) return
    const clean = stripSlash(raw)
    if (isAppVault(clean) || seen.has(clean)) return
    seen.add(clean)
    ordered.push(clean)
  }

  // 1. Live open windows (focus order if provided, else stored windows list)
  if (opts?.liveWindowRoots !== undefined) {
    for (const root of opts.liveWindowRoots) add(root)
  } else {
    for (const win of state.windows) {
      if (win.kind === 'files') continue
      for (const root of win.roots) add(root)
    }
  }

  // 2. Connected Vault App Shims
  if (opts?.connectedShimRoots !== undefined) {
    for (const root of opts.connectedShimRoots) add(root)
  }

  // 3. Installed Vault App Shims
  for (const [root, folder] of Object.entries(state.folders ?? {})) {
    if (vaultLaunchersOf(folder).length > 0) add(root)
  }

  // 4. Recents MRU
  for (const recent of state.recents ?? []) add(recent.path)

  // 5. Remaining known folders & saved workspaces
  for (const root of Object.keys(state.folders ?? {})) add(root)
  for (const set of state.vaultSets ?? []) {
    for (const root of set.roots) add(root)
  }

  return ordered
}
