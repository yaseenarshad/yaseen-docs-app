import { useState } from 'react'
import { type ColorName, type ColorStrengthValue, MAX_CAL_LINE } from '@shared/types'
import { ColourSwatchDropdown } from '../../components/ColourGridControl'
import { calLineCss, monthShadeCss } from '../calendar'
import { Dropdown } from './Dropdown'
import { TextField } from './TextField'

const LINE_PRESETS = [1, 2, 3, 4] as const

/**
 * One calendar line's two controls (YAZ-4878, upgraded to Google Docs 10×8 `ColourGrid` in YAZ-6750):
 * "Thickness ▾" (1–4 px, or Custom) and a colour dot ▾ that opens the unified 10×8 `ColourGrid`
 * (with opacity support in `+`).
 */
export function CalLineControls({ label, width, color, onWidth, onColor, offable = false }: { label: string; width: number; color: ColorStrengthValue; onWidth: (px: number) => void; onColor: (next: ColorStrengthValue) => void; offable?: boolean }) {
  // "Custom" shows its box while it is chosen, or while the width is none of the presets.
  const [custom, setCustom] = useState(false)
  const off = offable && width === 0
  const preset = off || (LINE_PRESETS as readonly number[]).includes(width)
  return (
    <span className="cal-line">
      <Dropdown label={`${label} thickness`} className="cal-line__thickness" panelClassName="cal-line__panel ctx-menu--glyphs" trigger={off ? 'Off' : `${width} px`} onOpen={() => setCustom(false)}>
        {(close) => (
          <>
            {offable && (
              <button
                type="button"
                role="menuitem"
                className="ctx-menu__item"
                data-hint={!custom && off ? '✓' : undefined}
                onClick={() => {
                  if (!off) onWidth(0)
                  close()
                }}
              >
                Off
              </button>
            )}
            {LINE_PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                role="menuitem"
                className="ctx-menu__item"
                data-hint={!custom && width === n ? '✓' : undefined}
                onClick={() => {
                  if (width !== n) onWidth(n)
                  close()
                }}
              >
                {n} px
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              className="ctx-menu__item"
              data-hint={custom || !preset ? '✓' : undefined}
              onClick={() => {
                setCustom(true)
                // Custom starts at 5 px, the first width the presets do not have.
                if (preset) onWidth(5)
              }}
            >
              Custom…
            </button>
            {(custom || !preset) && (
              <span className="view-width-setting cal-line__custom">
                <TextField
                  className="view-input"
                  aria-label={`${label} in pixels`}
                  type="number"
                  inputMode="decimal"
                  min={1}
                  step={1}
                  value={String(width)}
                  normalize={(draft) => {
                    const n = Math.round(Number(draft))
                    return Number.isFinite(n) && n >= 1 && n <= MAX_CAL_LINE ? String(n) : null
                  }}
                  onCommit={(next) => onWidth(Number(next))}
                />
                <span>px</span>
              </span>
            )}
          </>
        )}
      </Dropdown>
      {!off && (
        <ColourSwatchDropdown
          label={`${label} colour`}
          value={color.color}
          swatch={calLineCss(color, 2)}
          noneLabel={offable ? 'Default (Blue)' : 'Default (Gray)'}
          allowAlpha
          onPick={(hex) => onColor({ color: hex as ColorName, strength: 'medium' })}
          onClear={() => onColor({ color: offable ? 'blue' : 'gray', strength: 'medium' })}
        />
      )}
    </span>
  )
}

/**
 * The colour dot for Rolling's "Shade every other month" (YAZ-6331, upgraded to Google Docs 10×8 `ColourGrid` in YAZ-6750).
 */
export function MonthShadeColorPicker({ label, color, onColor }: { label: string; color: ColorStrengthValue; onColor: (next: ColorStrengthValue) => void }) {
  return (
    <ColourSwatchDropdown
      label={`${label} colour`}
      value={color.color}
      swatch={color.color.startsWith('#') ? monthShadeCss(color) : calLineCss(color, 2)}
      noneLabel="Default (Light gray)"
      allowAlpha
      onPick={(hex) => onColor({ color: hex as ColorName, strength: 'medium' })}
      onClear={() => onColor({ color: 'gray', strength: 'light' })}
    />
  )
}

/**
 * The colour dot for Calendar's "Card style" (YAZ-6344, upgraded to Google Docs 10×8 `ColourGrid` in YAZ-6750),
 * with an "Accent (default)" reset button that clears back to `null` (`''`).
 */
export function CalendarCardColorPicker({ label, color, onColor }: { label: string; color: ColorStrengthValue | null; onColor: (next: ColorStrengthValue | null) => void }) {
  return (
    <ColourSwatchDropdown
      label={`${label} colour`}
      value={color?.color ?? null}
      swatch={color === null ? 'var(--accent)' : calLineCss(color, 2)}
      noneLabel="Accent (default)"
      allowAlpha
      onPick={(hex) => onColor({ color: hex as ColorName, strength: 'medium' })}
      onClear={() => onColor(null)}
    />
  )
}
