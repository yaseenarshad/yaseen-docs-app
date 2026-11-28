import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readCardText, readColorStrength, writeColorStrength } from '@shared/types'
import { calendarCardColorVars, calLineCss, monthShadeCss } from '../views/calendar'
import { cardStyleAttrs, cardStyleInline } from '../views/view/cardLines'
import { headerRowStyle } from '../editor/table/colours'
import { ColourGridMount, ColourSwatchDropdown } from './ColourGridControl'

;(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
})

describe('ColourGridControl & hex colour parity (YAZ-6750)', () => {
  it('ColourGridMount keeps the ColourGrid DOM stable across value updates so the + drawer never collapses', () => {
    const onPick = vi.fn()
    function Harness() {
      const [val, setVal] = useState<string | null>('#ff0000')
      return (
        <ColourGridMount
          value={val}
          noneLabel="No fill"
          allowAlpha
          onPick={(next) => {
            onPick(next)
            setVal(next)
          }}
          onClear={() => setVal(null)}
        />
      )
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root!.render(<Harness />))

    const initialGridEl = container.querySelector('.colour-grid')!
    expect(initialGridEl).not.toBeNull()
    expect(container.querySelectorAll('.colour-grid__rows .colour-grid__dot')).toHaveLength(80)

    act(() => container!.querySelector<HTMLButtonElement>('[data-item="custom-plus"]')!.click())
    const drawer = container.querySelector<HTMLElement>('.colour-grid__drawer')!
    expect(drawer.hidden).toBe(false)

    act(() => container!.querySelector<HTMLButtonElement>('.colour-grid__dot[aria-label="Blue"]')!.click())
    expect(onPick).toHaveBeenLastCalledWith('#0000ff')
    expect(container.querySelector('.colour-grid')).toBe(initialGridEl)
    expect(container.querySelector('.colour-grid__dot[aria-label="Blue"]')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('ColourSwatchDropdown opens a body-portaled 10×8 ColourGrid, picks colours, and clears on reset', () => {
    const onPick = vi.fn()
    const onClear = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() =>
      root!.render(
        <ColourSwatchDropdown
          label="Test colour"
          value="#ff0000"
          swatch="#ff0000"
          noneLabel="Default"
          allowAlpha={false}
          onPick={onPick}
          onClear={onClear}
        />,
      ),
    )

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Test colour"]')!
    act(() => trigger.click())
    expect(document.body.querySelectorAll('.colour-grid__rows .colour-grid__dot')).toHaveLength(80)
    act(() => document.body.querySelector<HTMLButtonElement>('.colour-grid__dot[aria-label="Green"]')!.click())
    expect(onPick).toHaveBeenCalledWith('#00ff00')
    expect(document.body.querySelector('.colour-grid')).toBeNull()

    act(() => trigger.click())
    act(() => document.body.querySelector<HTMLButtonElement>('.colour-grid__reset')!.click())
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(document.body.querySelector('.colour-grid')).toBeNull()
  })

  it('shared colour parsers accept both legacy named colours and direct #rrggbb / #rrggbbaa hex values', () => {
    expect(readColorStrength('#1c4587')).toEqual({ color: '#1c4587', strength: 'medium' })
    expect(readColorStrength('#1C458780')).toEqual({ color: '#1c458780', strength: 'medium' })
    expect(readColorStrength('orange light')).toEqual({ color: 'orange', strength: 'light' })
    expect(writeColorStrength({ color: '#1C4587', strength: 'light' })).toBe('#1c4587')
    expect(writeColorStrength({ color: 'blue', strength: 'strong' })).toBe('blue strong')
    expect(readCardText('#ffffff')).toBe('#ffffff')
    expect(readCardText('red')).toBe('red')
    expect(readCardText('#12345')).toBeNull()
  })

  it('hex card fills compute auto-contrast attributes and inline CSS vars without breaking legacy named colours', () => {
    expect(cardStyleAttrs({ color: '#1c4587' })).toEqual({ 'data-color': '#1c4587', 'data-card-contrast': 'dark' })
    expect(cardStyleAttrs({ color: '#fff2cc' })).toEqual({ 'data-color': '#fff2cc', 'data-card-contrast': 'light' })
    expect(cardStyleAttrs({ color: '#1c458780' })).toEqual({ 'data-color': '#1c458780', 'data-card-contrast': 'dark' })
    expect(cardStyleAttrs({ color: '#1c458740' })).toEqual({ 'data-color': '#1c458740' })
    expect(cardStyleInline({ color: '#1c4587', text_color: '#ffd966' })).toEqual({
      '--card-fill': '#1c4587',
      '--card-hue': '#1c4587',
      '--card-ink': '#ffd966',
    })
    expect(cardStyleInline({ color: 'blue light', text_color: 'red' })).toBeUndefined()
  })

  it('hex calendar lines, month shade, card colour, and header rows emit direct hex CSS variables', () => {
    expect(calLineCss({ color: '#4a86e8', strength: 'medium' }, 2)).toBe('#4a86e8')
    expect(calLineCss({ color: '#4a86e880', strength: 'medium' }, 2)).toBe('#4a86e880')
    expect(monthShadeCss({ color: '#d9ead3', strength: 'medium' })).toBe('color-mix(in srgb, #d9ead3 10%, var(--bg))')
    expect(monthShadeCss({ color: '#d9ead380', strength: 'medium' })).toBe('#d9ead380')
    expect(calendarCardColorVars({ color: '#9900ff', strength: 'medium' })).toEqual({
      '--cal-card-accent': '#9900ff',
      '--cal-card-fill-wash': '14%',
      '--cal-card-border-wash': '36%',
      '--cal-card-hover-wash': '62%',
    })
    expect(headerRowStyle({ color: '#1c4587', strength: 'light', text: null })).toEqual({
      '--table-header-hue': '#1c4587',
      '--table-header-auto-ink': '#ffffff',
    })
    expect(headerRowStyle({ color: '#1c4587', strength: 'light', text: 'muted' })).toEqual({
      '--table-header-hue': '#1c4587',
    })
    expect(headerRowStyle({ color: '#1c458740', strength: 'light', text: null })).toEqual({
      '--table-header-hue': '#1c458740',
      '--table-header-auto-ink': 'initial',
    })
    expect(headerRowStyle({ color: '#fff2cc', strength: 'light', text: '#333333' })).toEqual({
      '--table-header-hue': '#fff2cc',
      '--table-header-ink': '#333333',
    })
  })
})
