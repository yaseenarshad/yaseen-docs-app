import { useEffect, useRef, useState } from 'react'
import type { DocsLinkRecoveryRequest } from '@shared/links'
import { api } from '../api'

export interface DocsLinkRecoverySheetProps {
  req: DocsLinkRecoveryRequest
  onClose: () => void
}

/**
 * Actionable sync & folder recovery sheet pushed by main when a portable Docs link cannot be
 * opened locally yet (YAZ-6786 D2 Cases A & B):
 * - Case A (`missing-item`): vault is on this Mac, item is missing — offer "Sync now & open",
 *   optional GitHub AutoSync action, and "Open on GitHub".
 * - Case B (`missing-vault`): vault is not known on this Mac — offer "Open existing folder…",
 *   and "Open on GitHub".
 *
 * Never passes `docs.yaseenarshad.com/open#...` to `api.shell.openLink`, because main intercepts
 * Docs links and would bounce back into Desktop.
 */
export function DocsLinkRecoverySheet({ req, onClose }: DocsLinkRecoverySheetProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const before = document.activeElement
    primaryRef.current?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (!busy) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onClose])

  const openOnGitHub = (): void => {
    if (req.repo === null) return
    void api.shell.openLink({ href: `https://github.com/${req.repo}` }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : String(err))
    })
    onClose()
  }

  const syncAndOpen = async (): Promise<void> => {
    if (req.kind !== 'missing-item' || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.link.syncAndRetry({ vaultRoot: req.vaultRoot, url: req.url })
      if (res.ok) {
        onClose()
        return
      }
      setError(res.reason ?? `Still could not find ${req.itemLabel} in ${req.vaultName}.`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const runAutoSync = async (): Promise<void> => {
    if (req.kind !== 'missing-item' || busy) return
    setError(null)
    try {
      if (req.autoSync.vaultSynced) {
        const opened = await api.github.openAutoSync()
        if (!opened) setError("Could not open GitHub AutoSync.")
      } else {
        const res = await api.github.addToAutoSync(req.vaultRoot)
        if (!res.ok) setError('Could not add vault to GitHub AutoSync.')
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const pickFolderAndOpen = async (): Promise<void> => {
    if (req.kind !== 'missing-vault' || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.link.pickFolderAndRetry({ url: req.url })
      if (res.ok) {
        onClose()
        return
      }
      if (res.cancelled === true) return
      setError(res.reason ?? `Could not find ${req.itemLabel} in that folder.`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const text =
    req.kind === 'missing-item'
      ? `Can't find ${req.itemLabel} in ${req.vaultName} yet. Pull the latest changes to open it.`
      : `Vault ${req.vaultLabel} is not open in Yaseen Docs on this Mac.`

  return (
    <div
      className="confirm-overlay"
      onMouseDown={() => {
        if (!busy) onClose()
      }}
    >
      <div
        className="confirm confirm--choices"
        role="dialog"
        aria-modal="true"
        aria-labelledby="docs-link-recovery-text"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <p className="confirm__text" id="docs-link-recovery-text">
          {text}
        </p>
        {error !== null && (
          <p className="confirm__text" role="alert" style={{ color: 'var(--danger, #d93025)', marginTop: 8 }}>
            {error}
          </p>
        )}
        <div className="confirm__actions">
          <button type="button" className="confirm__btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {req.repo !== null && (
            <button type="button" className="confirm__btn" disabled={busy} onClick={openOnGitHub}>
              Open on GitHub
            </button>
          )}
          {req.kind === 'missing-item' && req.autoSync.installed && (
            <button type="button" className="confirm__btn" disabled={busy} onClick={() => void runAutoSync()}>
              {req.autoSync.vaultSynced ? 'Open GitHub AutoSync' : 'Add to GitHub AutoSync'}
            </button>
          )}
          {req.kind === 'missing-item' ? (
            <button ref={primaryRef} type="button" className="confirm__btn" disabled={busy} onClick={() => void syncAndOpen()}>
              {busy ? 'Syncing…' : 'Sync now & open'}
            </button>
          ) : (
            <button ref={primaryRef} type="button" className="confirm__btn" disabled={busy} onClick={() => void pickFolderAndOpen()}>
              {busy ? 'Opening…' : 'Open existing folder…'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
