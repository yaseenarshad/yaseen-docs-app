import { type ReactNode, useContext, useState } from 'react'
import { HEADER_ROW_CHOICES, headerRowAttrs, headerRowLabel } from '@shared/types'
import { capital, headerRowStyle } from '../../editor/table/colours'
import { ColourGridMount } from '../../components/ColourGridControl'
import { FlyoutParent, MenuFlyout, useFlyout } from '../../components/Flyout'
import { Dropdown } from './Dropdown'

/**
 * The style panel (YAZ-4864 round 3, upgraded to unified Google Docs 10×8 `ColourGrid` in YAZ-6750):
 * "Plain …" on top, then Fill · Text · Style tabs (`fill-target`). Fill and Text mount the shared 10×8
 * Google Docs `ColourGrid` (Option 1 — no redundant Strength bar; picking any of the 80 shades or `+`
 * custom hex/opacity applies directly). Style holds Weight, and Align when `shown.align` is given.
 * Serves the View tab's "Style [Aa ▾]" (Table and Calendar), calendar day names' right-click,
 * a card's "Card style ›", Table column header "Header row ›", and Settings › Tables.
 */
export interface StyleShown {
  strength: string
  color: string | null
  text: string | null
  weight: string | null
  /** Absent: no Align (a card). */
  align?: string | null
}
export type StylePart = 'strength' | 'color' | 'text' | 'weight' | 'align'
export interface StylePanelProps {
  shown: StyleShown
  plainLabel: string
  plainOn: boolean
  onPlain: () => void
  onPick: (part: StylePart, value: string) => void
  /** Optional resize callback so parent flyouts/popovers re-measure when `+` custom drawer opens. */
  onResize?: () => void
}

type Tab = 'fill' | 'text' | 'style'
const TABS: readonly (readonly [Tab, string])[] = [['fill', 'Fill'], ['text', 'Text'], ['style', 'Style']]

const TEXT_EXTRA_ROW = {
  items: [{ key: 'muted', label: 'Muted', value: 'muted', swatch: 'var(--fg-muted)', isLight: false }],
} as const

/** One row of the panel: a ✓ at what shows. A press on the shown one does nothing. */
const item = (label: string, on: boolean, run: () => void) => (
  <button key={label} type="button" role="menuitem" className="ctx-menu__item" data-hint={on ? '✓' : undefined} onClick={() => !on && run()}>
    {label}
  </button>
)

/**
 * Fill colour picker backed by the unified Google Docs 10×8 `ColourGrid` (YAZ-6750).
 * Keeps legacy props signature compatible for callers while delegating to `ColourGridMount`.
 */
export function FillPicker({
  strength,
  color,
  onStrength,
  onColor,
  noneLabel = 'No fill',
  onResize,
}: {
  label?: string
  strengths?: readonly string[]
  strength: string
  color: string | null
  onStrength?: (strength: string) => void
  onColor: (color: string) => void
  noneLabel?: string | null
  onResize?: () => void
}) {
  return (
    <ColourGridMount
      value={strength === 'off' ? null : color}
      noneLabel={noneLabel}
      allowAlpha
      onPick={(hex) => onColor(hex)}
      onClear={onStrength ? () => onStrength('off') : undefined}
      onResize={onResize}
    />
  )
}

export function StylePanel({ shown, plainLabel, plainOn, onPlain, onPick, onResize }: StylePanelProps) {
  const [tab, setTab] = useState<Tab>('fill')
  let body: ReactNode
  if (tab === 'fill') {
    body = (
      <ColourGridMount
        value={shown.strength === 'off' ? null : shown.color}
        noneLabel="No fill"
        allowAlpha
        onPick={(hex) => onPick('color', hex)}
        onClear={() => onPick('strength', 'off')}
        onResize={onResize}
      />
    )
  } else if (tab === 'text') {
    body = (
      <ColourGridMount
        value={shown.text === 'full' ? null : shown.text}
        noneLabel="Default text"
        allowAlpha={false}
        extraRow={TEXT_EXTRA_ROW}
        onPick={(val) => onPick('text', val)}
        onClear={() => onPick('text', 'full')}
        onResize={onResize}
      />
    )
  } else {
    body = (
      <>
        <div className="ctx-menu__heading" role="presentation">
          Weight
        </div>
        {HEADER_ROW_CHOICES.weight.map((w) => item(capital(w), shown.weight === w, () => onPick('weight', w)))}
        {shown.align !== undefined && (
          <>
            <div className="ctx-menu__heading" role="presentation">
              Align
            </div>
            {HEADER_ROW_CHOICES.align.map((a) => item(headerRowLabel(a), shown.align === a, () => onPick('align', a)))}
          </>
        )}
      </>
    )
  }
  return (
    <>
      <div className="ctx-menu__group" role="group">
        {item(plainLabel, plainOn, onPlain)}
      </div>
      <div className="ctx-menu__group" role="group">
        <div className="fill-target" role="group" aria-label="Style part">
          {TABS.map(([t, name]) => (
            <button
              key={t}
              type="button"
              className="fill-target__opt"
              aria-pressed={t === tab}
              onClick={() => {
                setTab(t)
                onResize?.()
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {body}
      </div>
    </>
  )
}

/** The panel as a "<label> ›" row of a context menu, in the menu's one flyout (`MenuFlyout`). */
export function StyleFlyout({ label, ...panel }: { label: string } & Omit<StylePanelProps, 'onResize'>) {
  const own = useFlyout<string>()
  const flyout = useContext(MenuFlyout) ?? own
  const id = `style:${label}`
  const [measureTick, setMeasureTick] = useState(0)
  return (
    <FlyoutParent
      label={label}
      open={flyout.open === id}
      menuClassName="ctx-menu--glyphs"
      measureKey={measureTick}
      onHover={() => flyout.hover(id)}
      onOpen={() => flyout.openNow(id)}
      onCloseFlyout={() => flyout.openNow(null)}
    >
      <StylePanel {...panel} onResize={() => setMeasureTick((n) => n + 1)} />
    </FlyoutParent>
  )
}

/**
 * The compact "Aa ▾" control (YAZ-4864 round 3, YAZ-6750): a chip in the current fill, text colour and weight,
 * and the unified 10×8 `StylePanel` under it on the body (`Dropdown`).
 */
export function HeaderStyleControl({ label, shown, ...panel }: { label: string; shown: StyleShown & { align: string } } & Omit<StylePanelProps, 'shown' | 'onResize'>) {
  const chipParts = {
    color: shown.color ?? 'gray',
    strength: shown.strength,
    weight: shown.weight ?? 'bold',
    text: shown.text,
    align: shown.align,
  } as Parameters<typeof headerRowAttrs>[0]
  return (
    <Dropdown
      label={label}
      className="view-style"
      panelClassName="view-style__panel ctx-menu--glyphs"
      trigger={
        <span className="view-style__chip" {...headerRowAttrs(chipParts)} style={headerRowStyle(chipParts)}>
          Aa
        </span>
      }
    >
      {() => <StylePanel shown={shown} {...panel} />}
    </Dropdown>
  )
}
