// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CARD_MIN_WIDTH, clampCardWidth, reviewCardWidth, setReviewCardWidth, useReviewCardWidth, useTransientCardWidth } from './useCardWidthDrag'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function ReviewHarness({ boxWidth = 1000, startWidth = 720 }: { boxWidth?: number; startWidth?: number }) {
  const stage = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const drag = useReviewCardWidth(card, stage)
  return (
    <div
      ref={(el) => {
        stage.current = el
        if (el) Object.defineProperty(el, 'clientWidth', { configurable: true, value: boxWidth })
      }}
    >
      <div
        ref={(el) => {
          card.current = el
          if (el)
            el.getBoundingClientRect = () => ({
              width: drag.width ?? startWidth,
              height: 300,
              top: 0,
              left: 0,
              right: drag.width ?? startWidth,
              bottom: 300,
              x: 0,
              y: 0,
              toJSON: () => ({}),
            })
        }}
        data-width={drag.width ?? 'default'}
      >
        <div data-edge="left" onPointerDown={drag.startDrag(-1)} />
        <div data-edge="right" onPointerDown={drag.startDrag(1)} />
      </div>
    </div>
  )
}

function CardHarness({ resetKey, boxWidth = 1000, startWidth = 720 }: { resetKey: string; boxWidth?: number; startWidth?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const drag = useTransientCardWidth(card, box, resetKey, 24)
  return (
    <div
      ref={(el) => {
        box.current = el
        if (el) Object.defineProperty(el, 'clientWidth', { configurable: true, value: boxWidth })
      }}
    >
      <div
        ref={(el) => {
          card.current = el
          if (el)
            el.getBoundingClientRect = () => ({
              width: drag.width ?? startWidth,
              height: 300,
              top: 0,
              left: 0,
              right: drag.width ?? startWidth,
              bottom: 300,
              x: 0,
              y: 0,
              toJSON: () => ({}),
            })
        }}
        data-card="true"
        data-width={drag.width ?? 'default'}
      >
        <div data-edge="right" onPointerDown={drag.startDrag(1)} />
      </div>
    </div>
  )
}

function pointerEvent(type: string, clientX: number, pointerType = 'mouse', button = 0, pointerId = 1): Event {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button })
  Object.defineProperty(e, 'pointerType', { value: pointerType })
  Object.defineProperty(e, 'pointerId', { value: pointerId })
  return e
}

let host: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
  if (root !== null) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  setReviewCardWidth(null)
  document.body.classList.remove('card-width--sizing')
})

function mountEl(el: React.ReactElement) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(el))
  return { host, root }
}

describe('YAZ-6848: desktop-parity card edge-drag resize (useCardWidthDrag)', () => {
  it('clamps card widths between CARD_MIN_WIDTH (420px) and available room', () => {
    expect(CARD_MIN_WIDTH).toBe(420)
    expect(clampCardWidth(250, 968)).toBe(420)
    expect(clampCardWidth(780.4, 968)).toBe(780)
    expect(clampCardWidth(1400, 968)).toBe(968)
    expect(clampCardWidth(500, 360)).toBe(420)
  })

  it('resizes Review card symmetrically from right and left edges, clamps to stage room, and persists in session memory', () => {
    const { host: el } = mountEl(<ReviewHarness boxWidth={1000} startWidth={720} />)
    const right = el.querySelector<HTMLElement>('[data-edge="right"]')!
    const left = el.querySelector<HTMLElement>('[data-edge="left"]')!

    // Drag right edge +50px -> symmetric +100px (720 -> 820)
    act(() => {
      right.dispatchEvent(pointerEvent('pointerdown', 860, 'mouse', 0))
    })
    expect(document.body.classList.contains('card-width--sizing')).toBe(true)
    act(() => {
      window.dispatchEvent(pointerEvent('pointermove', 910))
    })
    expect(reviewCardWidth()).toBe(820)

    // Drag beyond room (1000 - 32 = 968) -> clamps at 968
    act(() => {
      window.dispatchEvent(pointerEvent('pointermove', 1200))
    })
    expect(reviewCardWidth()).toBe(968)

    // Pointer up releases cursor lock
    act(() => {
      window.dispatchEvent(pointerEvent('pointerup', 1200))
    })
    expect(document.body.classList.contains('card-width--sizing')).toBe(false)

    // Drag left edge inward +100px -> shrinks symmetrically by 200px (968 -> 768)
    act(() => {
      left.dispatchEvent(pointerEvent('pointerdown', 100, 'touch', 0))
      window.dispatchEvent(pointerEvent('pointermove', 200))
    })
    expect(reviewCardWidth()).toBe(768)
    act(() => {
      window.dispatchEvent(pointerEvent('pointercancel', 200))
    })
    expect(document.body.classList.contains('card-width--sizing')).toBe(false)

    // Remounting keeps session width in memory
    act(() => root!.unmount())
    root = createRoot(el)
    act(() => root!.render(<ReviewHarness boxWidth={1000} startWidth={720} />))
    expect(el.querySelector('[data-width="768"]')).not.toBeNull()
  })

  it('keeps CardView drag width transient and resets when switching to another card', () => {
    const { host: el } = mountEl(<CardHarness resetKey="v1\na.md\nNC-1" boxWidth={1000} startWidth={674} />)
    const right = el.querySelector<HTMLElement>('[data-edge="right"]')!
    act(() => {
      right.dispatchEvent(pointerEvent('pointerdown', 800, 'mouse', 0))
      window.dispatchEvent(pointerEvent('pointermove', 860))
      window.dispatchEvent(pointerEvent('pointerup', 860))
    })
    expect(el.querySelector('[data-card]')?.getAttribute('data-width')).toBe('794')

    act(() => root!.render(<CardHarness resetKey="v1\nb.md\nNC-2" boxWidth={1000} startWidth={674} />))
    expect(el.querySelector('[data-card]')?.getAttribute('data-width')).toBe('default')
  })

  it('YAZ-6861: ignores events from other touch pointers during an active drag and releases pointer capture on end', () => {
    const { host: el } = mountEl(<ReviewHarness boxWidth={1000} startWidth={720} />)
    const right = el.querySelector<HTMLElement>('[data-edge="right"]')!
    const setCap = vi.fn()
    const releaseCap = vi.fn()
    right.setPointerCapture = setCap
    right.releasePointerCapture = releaseCap

    // Finger 1 starts drag at x = 860 and moves to 900 (+40 -> 800px)
    act(() => {
      right.dispatchEvent(pointerEvent('pointerdown', 860, 'touch', 0, 1))
      window.dispatchEvent(pointerEvent('pointermove', 900, 'touch', 0, 1))
    })
    expect(setCap).toHaveBeenCalledWith(1)
    expect(reviewCardWidth()).toBe(800)

    // Finger 2 (palm/other finger) moves wildly and lifts — must NOT jump or cancel Finger 1's drag
    act(() => {
      window.dispatchEvent(pointerEvent('pointermove', 50, 'touch', 0, 2))
      window.dispatchEvent(pointerEvent('pointerup', 50, 'touch', 0, 2))
    })
    expect(reviewCardWidth()).toBe(800)
    expect(document.body.classList.contains('card-width--sizing')).toBe(true)
    expect(releaseCap).not.toHaveBeenCalled()

    // Finger 1 keeps dragging to 920 (+60 -> 840px) and lifts cleanly
    act(() => {
      window.dispatchEvent(pointerEvent('pointermove', 920, 'touch', 0, 1))
    })
    expect(reviewCardWidth()).toBe(840)
    act(() => {
      window.dispatchEvent(pointerEvent('pointerup', 920, 'touch', 0, 1))
    })
    expect(document.body.classList.contains('card-width--sizing')).toBe(false)
    expect(releaseCap).toHaveBeenCalledWith(1)
  })
})
