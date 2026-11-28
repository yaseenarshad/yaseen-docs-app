import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ColourGrid, type ExtraSwatchItem } from '../editor/colourGrid'
import type { Hex } from '../lib/colour'
import { Dropdown } from '../views/view/Dropdown'

export interface ColourGridMountProps {
  /** Currently active colour value (named token or `#rrggbb` / `#rrggbbaa`), or `null` / `undefined` when unset. */
  value: string | null | undefined
  /** Top reset button label (e.g. `'No fill'`, `'Default text'`, `'Accent (default)'`), or `null` to omit. */
  noneLabel: string | null
  /** Whether custom colours allow `#rrggbbaa` opacity and show the Opacity slider in `ColourBox`. */
  allowAlpha?: boolean
  /** Optional extra preset row rendered above the 10×8 Google Docs grid. */
  extraRow?: { heading?: string; items: readonly ExtraSwatchItem[] }
  /** Default hex shown when opening `+` with no hex value active. */
  defaultBoxHex?: Hex
  /** Called when the user picks a swatch or commits a custom colour. */
  onPick: (value: string, isCustom: boolean) => void
  /** Called when the user clicks the top reset button. */
  onClear?: () => void
  /** Called whenever the custom drawer toggles or custom dots resize so menus/popovers can re-measure. */
  onResize?: () => void
  /** Optional class name on the wrapper element. */
  className?: string
}

const isHexValue = (v: string | null | undefined): v is Hex =>
  typeof v === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)

/**
 * Shared React wrapper around the unified Google Docs 10×8 `ColourGrid` (`editor/colourGrid.ts`, YAZ-6750).
 * Keeps the DOM `ColourGrid` instance stable across value updates so dragging inside the `+` custom
 * `ColourBox` stays open and responsive without remounting.
 */
export function ColourGridMount({
  value,
  noneLabel,
  allowAlpha = false,
  extraRow,
  defaultBoxHex = '#000000',
  onPick,
  onClear,
  onResize,
  className = 'ctx-menu__grid-wrap',
}: ColourGridMountProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<ColourGrid | null>(null)
  const pickRef = useRef(onPick)
  pickRef.current = onPick
  const clearRef = useRef(onClear)
  clearRef.current = onClear
  const resizeRef = useRef(onResize)
  resizeRef.current = onResize
  const defaultHexRef = useRef(defaultBoxHex)
  defaultHexRef.current = defaultBoxHex
  const valueRef = useRef(value)
  valueRef.current = value
  const extraKey = extraRow ? `${extraRow.heading ?? ''}:${extraRow.items.map((i) => `${i.key}=${i.value}`).join(',')}` : ''

  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    const grid = new ColourGrid(document, {
      noneLabel,
      allowAlpha,
      extraRow,
      defaultBoxHex: () => (isHexValue(valueRef.current) ? valueRef.current : defaultHexRef.current),
      onPick: (picked, isCustom) => {
        pickRef.current(picked, isCustom && grid.boxOpen)
        grid.render([picked], isHexValue(picked) ? picked : defaultHexRef.current)
      },
      onClear: () => {
        clearRef.current?.()
        grid.render([], defaultHexRef.current)
      },
      onResize: () => resizeRef.current?.(),
    })
    gridRef.current = grid
    const cur = valueRef.current
    grid.render(cur ? [cur] : [], isHexValue(cur) ? cur : defaultHexRef.current)
    host.replaceChildren(grid.el)
    return () => {
      gridRef.current = null
      grid.destroy()
      host.replaceChildren()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- structural options only; value updates go through render()
  }, [noneLabel, allowAlpha, extraKey])

  useEffect(() => {
    const grid = gridRef.current
    if (grid === null) return
    grid.render(value ? [value] : [], isHexValue(value) ? value : defaultBoxHex)
  }, [value, defaultBoxHex])

  return <div ref={hostRef} className={className} />
}

export interface ColourSwatchDropdownProps {
  /** Accessible button & popover label. */
  label: string
  /** Current value passed to `ColourGrid` (hex or named token), or `null`/`undefined` for unset. */
  value: string | null | undefined
  /** CSS color string shown inside the trigger swatch dot (e.g. `#3b82f6`, `var(--accent)`, `calLineCss(...)`). */
  swatch: string
  /** Top reset button label inside the 10×8 grid, or `null` to omit. */
  noneLabel?: string | null
  /** Whether custom colours allow `#rrggbbaa` opacity and show the Opacity slider. */
  allowAlpha?: boolean
  /** Optional extra preset row rendered above the 10×8 grid. */
  extraRow?: { heading?: string; items: readonly ExtraSwatchItem[] }
  /** Default hex shown when opening `+` with no active hex value. */
  defaultBoxHex?: Hex
  /** Optional custom trigger node replacing the default swatch dot. */
  trigger?: ReactNode
  /** Optional extra class on the trigger button. */
  className?: string
  /** Optional extra class on the dropdown panel. */
  panelClassName?: string
  /** Close dropdown immediately after clicking a non-custom palette swatch (default true). */
  closeOnPick?: boolean
  /** Called when a colour is picked. */
  onPick: (value: string) => void
  /** Called when the reset button is clicked. */
  onClear?: () => void
}

/**
 * Compact colour swatch trigger + body-portaled Google Docs 10×8 `ColourGrid` popover (YAZ-6750).
 * Drop-in replacement for old `FillPicker` dropdowns, `BandColourControl`, `LinkColorSwatches`, and
 * native `<input type="color">` pickers across Views and Settings.
 */
export function ColourSwatchDropdown({
  label,
  value,
  swatch,
  noneLabel = null,
  allowAlpha = false,
  extraRow,
  defaultBoxHex = '#000000',
  trigger,
  className = 'cal-line__colour',
  panelClassName = 'cal-line__panel view-style__panel ctx-menu--glyphs colour-swatch-dropdown__panel',
  closeOnPick = true,
  onPick,
  onClear,
}: ColourSwatchDropdownProps) {
  const [, setTick] = useState(0)
  return (
    <Dropdown
      label={label}
      className={className}
      panelClassName={panelClassName}
      trigger={trigger ?? <span className="table-menu-swatch cal-line__dot" style={{ background: swatch }} />}
    >
      {(close) => (
        <ColourGridMount
          value={value}
          noneLabel={noneLabel}
          allowAlpha={allowAlpha}
          extraRow={extraRow}
          defaultBoxHex={defaultBoxHex}
          onPick={(picked, isCustom) => {
            onPick(picked)
            if (closeOnPick && !isCustom) close()
          }}
          onClear={() => {
            onClear?.()
            close()
          }}
          onResize={() => setTick((n) => n + 1)}
        />
      )}
    </Dropdown>
  )
}
