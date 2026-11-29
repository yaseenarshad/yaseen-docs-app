import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CalendarJumpPopover, type CalendarJumpPopoverProps } from './CalendarJumpPopover'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLElement | null = null
let anchorEl: HTMLButtonElement | null = null

function mount(overrides: Partial<CalendarJumpPopoverProps> = {}) {
  const onPickMonth = overrides.onPickMonth ?? vi.fn()
  const onClose = overrides.onClose ?? vi.fn()

  anchorEl = document.createElement('button')
  anchorEl.textContent = 'Calendar title'
  document.body.appendChild(anchorEl)

  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)

  const props: CalendarJumpPopoverProps = {
    anchor: anchorEl,
    currentMonth: '2021-12',
    minDay: null,
    maxDay: null,
    populatedMonths: new Set<string>(),
    ...overrides,
    onPickMonth,
    onClose,
  }

  act(() => {
    root?.render(<CalendarJumpPopover {...props} />)
  })

  const dialog = container.querySelector<HTMLElement>('[role="dialog"][aria-label="Jump to month"]')
  if (dialog === null) throw new Error('missing Jump to month popover')
  return { dialog, onPickMonth, onClose }
}

const monthBtn = (dialog: HTMLElement, ym: string): HTMLButtonElement => {
  const el = dialog.querySelector<HTMLButtonElement>(`button[data-jump-month="${ym}"]`)
  if (el === null) throw new Error(`missing month button ${ym}`)
  return el
}

const yearStepBtn = (dialog: HTMLElement, label: 'Previous year' | 'Next year'): HTMLButtonElement => {
  const el = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (el === null) throw new Error(`missing ${label} button`)
  return el
}

const click = (el: HTMLElement) => {
  act(() => {
    el.click()
  })
}

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
  anchorEl?.remove()
  anchorEl = null
  vi.restoreAllMocks()
})

describe('CalendarJumpPopover', () => {
  it('renders 12 months with accent dots on populated months and keeps empty months clickable', () => {
    const populatedMonths = new Set(['2021-01', '2021-05', '2021-12'])
    const { dialog, onPickMonth, onClose } = mount({
      currentMonth: '2021-12',
      minDay: '2021-01-01',
      maxDay: '2021-12-31',
      populatedMonths,
    })

    expect(dialog.classList.contains('view-cal__jump')).toBe(true)
    expect(dialog.querySelector('.view-cal__jump-year')?.textContent).toBe('2021')

    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button[data-jump-month]'))
    expect(buttons).toHaveLength(12)
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ])

    for (const btn of buttons) {
      const ym = btn.dataset.jumpMonth!
      const isPopulated = populatedMonths.has(ym)
      expect(btn.disabled).toBe(false)
      expect(btn.dataset.populated).toBe(isPopulated ? 'true' : undefined)
      expect(btn.querySelector('.view-cal__jump-dot') !== null).toBe(isPopulated)
      expect(btn.getAttribute('aria-current')).toBe(ym === '2021-12' ? 'true' : null)
    }

    // Empty month inside bounds stays visible and clickable.
    const feb = monthBtn(dialog, '2021-02')
    expect(feb.querySelector('.view-cal__jump-dot')).toBeNull()
    click(feb)
    expect(onPickMonth).toHaveBeenCalledTimes(1)
    expect(onPickMonth).toHaveBeenCalledWith('2021-02')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('disables both year arrows on a single-year bounded archive (2021)', () => {
    const { dialog } = mount({
      currentMonth: '2021-12',
      minDay: '2021-01-01',
      maxDay: '2021-12-31',
      populatedMonths: new Set(['2021-03', '2021-12']),
    })

    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(true)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(true)
  })

  it('disables out-of-bounds months and both year arrows for a single-month range (May 2022)', () => {
    const { dialog, onPickMonth, onClose } = mount({
      currentMonth: '2022-05',
      minDay: '2022-05-02',
      maxDay: '2022-05-31',
      populatedMonths: new Set(['2022-05']),
    })

    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(true)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(true)

    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button[data-jump-month]'))
    for (const btn of buttons) {
      expect(btn.disabled).toBe(btn.dataset.jumpMonth !== '2022-05')
    }

    // Clicking a disabled month does nothing.
    click(monthBtn(dialog, '2022-04'))
    click(monthBtn(dialog, '2022-06'))
    expect(onPickMonth).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Clicking May 2022 works.
    click(monthBtn(dialog, '2022-05'))
    expect(onPickMonth).toHaveBeenCalledWith('2022-05')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('supports half-open lower bound (From: 2026-01-01) and stepping forward into future years', () => {
    const { dialog, onPickMonth, onClose } = mount({
      currentMonth: '2026-04',
      minDay: '2026-01-01',
      maxDay: null,
      populatedMonths: new Set(['2026-04', '2027-02']),
    })

    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(true)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(false)

    // Step forward into 2027: Previous year unlocks, all 2027 months are enabled, currentMonth highlight does not leak.
    click(yearStepBtn(dialog, 'Next year'))
    expect(dialog.querySelector('.view-cal__jump-year')?.textContent).toBe('2027')
    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(false)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(false)
    expect(monthBtn(dialog, '2027-04').getAttribute('aria-current')).toBeNull()
    expect(monthBtn(dialog, '2027-02').dataset.populated).toBe('true')
    expect(monthBtn(dialog, '2027-02').querySelector('.view-cal__jump-dot')).not.toBeNull()

    // Stepping back to 2026 re-disables Previous year.
    click(yearStepBtn(dialog, 'Previous year'))
    expect(dialog.querySelector('.view-cal__jump-year')?.textContent).toBe('2026')
    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(true)

    // Stepping forward again and picking a future month fires callbacks.
    click(yearStepBtn(dialog, 'Next year'))
    click(monthBtn(dialog, '2027-02'))
    expect(onPickMonth).toHaveBeenCalledWith('2027-02')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('disables partial-year out-of-bounds months across multi-year bounds', () => {
    const { dialog } = mount({
      currentMonth: '2022-06',
      minDay: '2021-10-15',
      maxDay: '2023-03-10',
      populatedMonths: new Set(['2021-11', '2022-06', '2023-02']),
    })

    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(false)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(false)

    // Step to lower bound year (2021): Jan-Sep disabled, Oct-Dec enabled, Previous year disabled.
    click(yearStepBtn(dialog, 'Previous year'))
    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(true)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(false)
    expect(monthBtn(dialog, '2021-09').disabled).toBe(true)
    expect(monthBtn(dialog, '2021-10').disabled).toBe(false)
    expect(monthBtn(dialog, '2021-12').disabled).toBe(false)

    // Step to upper bound year (2023): Jan-Mar enabled, Apr-Dec disabled, Next year disabled.
    click(yearStepBtn(dialog, 'Next year'))
    click(yearStepBtn(dialog, 'Next year'))
    expect(dialog.querySelector('.view-cal__jump-year')?.textContent).toBe('2023')
    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(false)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(true)
    expect(monthBtn(dialog, '2023-03').disabled).toBe(false)
    expect(monthBtn(dialog, '2023-04').disabled).toBe(true)
  })

  it('steps freely into past and future years in Open mode (minDay: null, maxDay: null)', () => {
    const { dialog, onPickMonth, onClose } = mount({
      currentMonth: '2026-11',
      minDay: null,
      maxDay: null,
      populatedMonths: new Set(['2026-11']),
    })

    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(false)
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(false)

    // Step forward two years to 2028.
    click(yearStepBtn(dialog, 'Next year'))
    click(yearStepBtn(dialog, 'Next year'))
    expect(dialog.querySelector('.view-cal__jump-year')?.textContent).toBe('2028')
    expect(yearStepBtn(dialog, 'Next year').disabled).toBe(false)
    expect(monthBtn(dialog, '2028-07').disabled).toBe(false)

    // Step backward four years to 2024.
    click(yearStepBtn(dialog, 'Previous year'))
    click(yearStepBtn(dialog, 'Previous year'))
    click(yearStepBtn(dialog, 'Previous year'))
    click(yearStepBtn(dialog, 'Previous year'))
    expect(dialog.querySelector('.view-cal__jump-year')?.textContent).toBe('2024')
    expect(yearStepBtn(dialog, 'Previous year').disabled).toBe(false)
    expect(monthBtn(dialog, '2024-01').disabled).toBe(false)

    click(monthBtn(dialog, '2024-08'))
    expect(onPickMonth).toHaveBeenCalledWith('2024-08')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes when Escape is pressed', () => {
    const { onClose } = mount({
      currentMonth: '2026-11',
    })

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
