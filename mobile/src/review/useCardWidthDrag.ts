import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

/**
 * YAZ-6848 (Decision 3B): desktop-parity left/right card edge-drag resize (modeling `client/src/review/inboxCardWidth.ts`,
 * YAZ-5019 & YAZ-6054). Dragging either edge widens or narrows a centered card symmetrically using pointer events (works
 * with touch, Apple Pencil, trackpad, and mouse). Review keeps its width in session memory across cards and tab switches;
 * standalone CardView keeps its width transiently per opened card. Nothing is written to disk.
 */

/** Narrowest card width (px). Widest is the container's inner width less side margins. */
export const CARD_MIN_WIDTH = 420
/** Horizontal side margin kept inside the container (px). */
export const CARD_SIDE_MARGIN = 16

let sessionWidth: number | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Session-remembered Review card width (px), or null when using the CSS default. */
export const reviewCardWidth = (): number | null => sessionWidth

export function setReviewCardWidth(next: number | null): void {
  if (next === sessionWidth) return
  sessionWidth = next
  listeners.forEach((listener) => listener())
}

/** Clamp `w` to `[CARD_MIN_WIDTH, room]`; if `room < CARD_MIN_WIDTH`, returns `CARD_MIN_WIDTH` (CSS caps to 100%). */
export const clampCardWidth = (w: number, room: number): number => Math.round(Math.max(CARD_MIN_WIDTH, Math.min(w, room)))

function useEdgeDrag(
  cardRef: RefObject<HTMLElement | null>,
  containerRef: RefObject<HTMLElement | null>,
  onWidth: (next: number) => void,
  sideMargin: number,
) {
  const [dragging, setDragging] = useState(false)
  const cleanupRef = useRef<(() => void) | null>(null)
  const onWidthRef = useRef(onWidth)
  onWidthRef.current = onWidth

  useEffect(() => () => cleanupRef.current?.(), [])

  const startDrag = useCallback(
    (side: -1 | 1) => (event: ReactPointerEvent<HTMLElement>) => {
      const card = cardRef.current
      const box = containerRef.current
      if (card === null || box === null) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const activeId = event.pointerId
      const handle = event.currentTarget
      try {
        handle.setPointerCapture?.(activeId)
      } catch {
        // Synthetic or jsdom pointer events may not support capture.
      }

      const start = card.getBoundingClientRect().width
      const x0 = event.clientX
      const room = Math.max(CARD_MIN_WIDTH, box.clientWidth - 2 * sideMargin)

      const move = (e: PointerEvent) => {
        if (e.pointerId !== activeId) return
        onWidthRef.current(clampCardWidth(start + side * 2 * (e.clientX - x0), room))
      }
      const finish = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', onEnd)
        window.removeEventListener('pointercancel', onEnd)
        try {
          handle.releasePointerCapture?.(activeId)
        } catch {
          // Capture may already have been released when pointer ended or element unmounted.
        }
        document.body.classList.remove('card-width--sizing')
        setDragging(false)
        cleanupRef.current = null
      }
      const onEnd = (e: PointerEvent) => {
        if (e.pointerId !== activeId) return
        finish()
      }

      cleanupRef.current?.()
      cleanupRef.current = finish
      setDragging(true)
      document.body.classList.add('card-width--sizing')
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', onEnd)
      window.addEventListener('pointercancel', onEnd)
    },
    [cardRef, containerRef, sideMargin],
  )

  return { dragging, startDrag }
}

/** Session-remembered left/right edge drag for Review cards (matches desktop `useInboxCardWidth`). */
export function useReviewCardWidth(cardRef: RefObject<HTMLElement | null>, stageRef: RefObject<HTMLElement | null>) {
  const width = useSyncExternalStore(subscribe, reviewCardWidth)
  const { dragging, startDrag } = useEdgeDrag(cardRef, stageRef, setReviewCardWidth, CARD_SIDE_MARGIN)
  const reset = useCallback(() => setReviewCardWidth(null), [])
  return { width, dragging, startDrag, reset }
}

/** View-local left/right edge drag for standalone CardView (matches desktop `useTransientCardWidth`, resets on `resetKey`). */
export function useTransientCardWidth(
  cardRef: RefObject<HTMLElement | null>,
  containerRef: RefObject<HTMLElement | null>,
  resetKey: string,
  sideMargin = 0,
) {
  const [state, setState] = useState<{ key: string; width: number | null }>({ key: resetKey, width: null })
  const width = state.key === resetKey ? state.width : null
  const update = useCallback((next: number) => setState({ key: resetKey, width: next }), [resetKey])
  const { dragging, startDrag } = useEdgeDrag(cardRef, containerRef, update, sideMargin)
  const reset = useCallback(() => setState({ key: resetKey, width: null }), [resetKey])
  return { width, dragging, startDrag, reset }
}
