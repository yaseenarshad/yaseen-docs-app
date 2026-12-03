import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DocsLinkRecoveryRequest } from '@shared/links'
import { DocsLinkRecoverySheet } from './DocsLinkRecoverySheet'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const OPS_URL = 'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-12'

const CASE_A: DocsLinkRecoveryRequest = {
  kind: 'missing-item',
  url: OPS_URL,
  target: { vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'OPS-12' } },
  vaultRoot: '/Users/me/ops',
  vaultName: 'Ops',
  repo: 'demandkit/ops',
  itemLabel: 'OPS-12',
  autoSync: { installed: true, vaultSynced: true, supportsDeepLink: true },
}

const CASE_B: DocsLinkRecoveryRequest = {
  kind: 'missing-vault',
  url: OPS_URL,
  target: { vault: { kind: 'repo', repo: 'demandkit/ops' }, item: { kind: 'id', id: 'OPS-12' } },
  vaultLabel: 'ops',
  repo: 'demandkit/ops',
  itemLabel: 'OPS-12',
}

let root: Root | null = null
let container: HTMLDivElement | null = null

const bridge = {
  link: {
    syncAndRetry: vi.fn(),
    pickFolderAndRetry: vi.fn(),
  },
  github: {
    openAutoSync: vi.fn(),
    addToAutoSync: vi.fn(),
  },
  shell: {
    openLink: vi.fn(),
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  bridge.link.syncAndRetry.mockResolvedValue({ ok: true })
  bridge.link.pickFolderAndRetry.mockResolvedValue({ ok: true })
  bridge.github.openAutoSync.mockResolvedValue(true)
  bridge.github.addToAutoSync.mockResolvedValue({ ok: true, method: 'deep-link' })
  bridge.shell.openLink.mockResolvedValue(undefined)
  ;(window as unknown as { yaseenDocs: unknown }).yaseenDocs = bridge
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
})

function mount(req: DocsLinkRecoveryRequest, onClose = vi.fn()) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root?.render(<DocsLinkRecoverySheet req={req} onClose={onClose} />))
  return { el: container, onClose }
}

const btn = (el: HTMLElement, label: string) =>
  Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === label)

describe('DocsLinkRecoverySheet (YAZ-6786 D2 Cases A & B)', () => {
  it('Case A (missing-item): renders Sync now & open, Open GitHub AutoSync, Open on GitHub, and closes on successful sync', async () => {
    const { el, onClose } = mount(CASE_A)
    expect(el.textContent).toContain("Can't find OPS-12 in Ops yet. Pull the latest changes to open it.")
    expect(btn(el, 'Sync now & open')).toBeDefined()
    expect(btn(el, 'Open GitHub AutoSync')).toBeDefined()
    expect(btn(el, 'Open on GitHub')).toBeDefined()

    await act(async () => {
      btn(el, 'Sync now & open')!.click()
      await Promise.resolve()
    })
    expect(bridge.link.syncAndRetry).toHaveBeenCalledExactlyOnceWith({ vaultRoot: '/Users/me/ops', url: OPS_URL })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Case A: shows inline error when syncAndRetry returns { ok: false }, and offers Add to GitHub AutoSync when not synced', async () => {
    bridge.link.syncAndRetry.mockResolvedValueOnce({ ok: false, reason: 'Still not found in Ops after syncing.' })
    const { el, onClose } = mount({
      ...CASE_A,
      autoSync: { installed: true, vaultSynced: false, supportsDeepLink: true },
    })
    expect(btn(el, 'Add to GitHub AutoSync')).toBeDefined()
    await act(async () => {
      btn(el, 'Sync now & open')!.click()
      await Promise.resolve()
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Still not found in Ops after syncing.')

    await act(async () => {
      btn(el, 'Add to GitHub AutoSync')!.click()
      await Promise.resolve()
    })
    expect(bridge.github.addToAutoSync).toHaveBeenCalledExactlyOnceWith('/Users/me/ops')
  })

  it('Case A: Open on GitHub opens https://github.com/<repo> (never bouncing docs.yaseenarshad.com/open# back to desktop)', () => {
    const { el, onClose } = mount(CASE_A)
    act(() => btn(el, 'Open on GitHub')!.click())
    expect(bridge.shell.openLink).toHaveBeenCalledExactlyOnceWith({ href: 'https://github.com/demandkit/ops' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Case B (missing-vault): renders Open existing folder…, Open on GitHub, and closes on successful pick', async () => {
    const { el, onClose } = mount(CASE_B)
    expect(el.textContent).toContain('Vault ops is not open in Yaseen Docs on this Mac.')
    await act(async () => {
      btn(el, 'Open existing folder…')!.click()
      await Promise.resolve()
    })
    expect(bridge.link.pickFolderAndRetry).toHaveBeenCalledExactlyOnceWith({ url: OPS_URL })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Case B: stays open quietly on cancel and shows inline error if item not in picked folder; Escape closes', async () => {
    bridge.link.pickFolderAndRetry
      .mockResolvedValueOnce({ ok: false, cancelled: true })
      .mockResolvedValueOnce({ ok: false, reason: 'Opened Other, but could not find OPS-12 there.' })
    const { el, onClose } = mount(CASE_B)

    await act(async () => {
      btn(el, 'Open existing folder…')!.click()
      await Promise.resolve()
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(el.querySelector('[role="alert"]')).toBeNull()

    await act(async () => {
      btn(el, 'Open existing folder…')!.click()
      await Promise.resolve()
    })
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('could not find OPS-12')

    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
