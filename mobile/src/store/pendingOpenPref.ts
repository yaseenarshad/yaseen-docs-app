/**
 * YAZ-6789: Pending portable Docs link stashed by `/open#…` in sessionStorage so the
 * lazy-loaded web reader opens the target after navigating to `/`.
 * Stored under `mobile/src/store/` (the only folder allowed to touch browser storage).
 */
export const PENDING_OPEN_KEY = 'yaseendocs:pending-open'

export type PendingOpenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const session = (): PendingOpenStorage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function savePendingOpen(params: string, storage: PendingOpenStorage | null = session()): void {
  try {
    if (params.length > 0) storage?.setItem(PENDING_OPEN_KEY, params)
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

export function hasPendingOpen(storage: PendingOpenStorage | null = session()): boolean {
  try {
    const raw = storage?.getItem(PENDING_OPEN_KEY)
    return typeof raw === 'string' && raw.length > 0
  } catch {
    return false
  }
}

export function readPendingOpen(storage: PendingOpenStorage | null = session()): string | null {
  try {
    const raw = storage?.getItem(PENDING_OPEN_KEY)
    return typeof raw === 'string' && raw.length > 0 ? raw : null
  } catch {
    return null
  }
}

export function clearPendingOpen(storage: PendingOpenStorage | null = session()): void {
  try {
    storage?.removeItem(PENDING_OPEN_KEY)
  } catch {
    // Ignore storage errors.
  }
}

/** Reads and removes any pending open target so it is handled at most once. */
export function takePendingOpen(storage: PendingOpenStorage | null = session()): string | null {
  const raw = readPendingOpen(storage)
  if (raw !== null) clearPendingOpen(storage)
  return raw
}
