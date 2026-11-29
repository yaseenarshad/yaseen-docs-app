import { useState } from 'react'
import type { DayKey } from '../calendar'
import { Popover } from './Popover'
import './calendarJump.css'

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export interface CalendarJumpPopoverProps {
  anchor: HTMLElement | null
  /** Current shown month (`YYYY-MM`). */
  currentMonth: string
  /** Lower bound (`YYYY-MM-DD`), or null when open backward. */
  minDay: DayKey | null
  /** Upper bound (`YYYY-MM-DD`), or null when open forward. */
  maxDay: DayKey | null
  /** `YYYY-MM` months that contain at least one dated card or bar. */
  populatedMonths: ReadonlySet<string>
  onPickMonth: (ym: string) => void
  onClose: () => void
}

/**
 * Contextual Month/Year Jump Picker anchored under the calendar title (YAZ-6754).
 * Shows a year header with bounded `‹` / `›` arrows and a 3×4 grid of 12 months.
 * Months in `populatedMonths` show an accent dot; empty in-range months stay visible and clickable.
 */
export function CalendarJumpPopover({
  anchor,
  currentMonth,
  minDay,
  maxDay,
  populatedMonths,
  onPickMonth,
  onClose,
}: CalendarJumpPopoverProps) {
  const [year, setYear] = useState(() => {
    const parsed = Number(currentMonth.slice(0, 4))
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear()
  })

  const minYear = minDay === null ? null : Number(minDay.slice(0, 4))
  const maxYear = maxDay === null ? null : Number(maxDay.slice(0, 4))
  const minMonth = minDay === null ? null : minDay.slice(0, 7)
  const maxMonth = maxDay === null ? null : maxDay.slice(0, 7)

  const prevDisabled = minYear !== null && year <= minYear
  const nextDisabled = maxYear !== null && year >= maxYear
  const yearPrefix = String(year).padStart(4, '0')

  const stepYear = (delta: -1 | 1) => {
    setYear((current) => {
      const next = current + delta
      if (minYear !== null && next < minYear) return minYear
      if (maxYear !== null && next > maxYear) return maxYear
      return next
    })
  }

  return (
    <Popover anchor={anchor} label="Jump to month" onClose={onClose} className="view-cal__jump" focusOn="field">
      <div className="view-cal__jump-head">
        <button
          type="button"
          className="view-cal__jump-step"
          aria-label="Previous year"
          disabled={prevDisabled}
          onClick={() => stepYear(-1)}
        >
          ‹
        </button>
        <span className="view-cal__jump-year">{year}</span>
        <button
          type="button"
          className="view-cal__jump-step"
          aria-label="Next year"
          disabled={nextDisabled}
          onClick={() => stepYear(1)}
        >
          ›
        </button>
      </div>
      <div className="view-cal__jump-grid" role="group" aria-label={`Months in ${year}`}>
        {SHORT_MONTHS.map((label, index) => {
          const ym = `${yearPrefix}-${String(index + 1).padStart(2, '0')}`
          const disabled = (minMonth !== null && ym < minMonth) || (maxMonth !== null && ym > maxMonth)
          const populated = populatedMonths.has(ym)
          const current = ym === currentMonth
          return (
            <button
              key={ym}
              type="button"
              className="view-cal__jump-month"
              data-jump-month={ym}
              data-populated={populated ? 'true' : undefined}
              aria-current={current ? 'true' : undefined}
              disabled={disabled}
              onClick={() => {
                if (disabled) return
                onPickMonth(ym)
                onClose()
              }}
            >
              <span className="view-cal__jump-label">{label}</span>
              {populated && <span className="view-cal__jump-dot" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </Popover>
  )
}
