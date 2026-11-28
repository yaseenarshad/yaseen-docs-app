/**
 * Shared link-styling UI primitives reused by `LinkPillsControl` and `WebLinksControl` (YAZ-6584):
 * one single source of truth for palette + custom colour swatches, B/I/U & named-colour toggles,
 * labelled toolbar rows, strength/hover options, and mark icon names.
 */
import type { ReactNode } from 'react'
import {
  LINK_PALETTE_COLORS,
  isLinkHex,
  type LinkHex,
  type LinkHoverStyle,
  type LinkPaletteColor,
  type LinkStrength,
  type SharedLinkMark,
} from '@shared/linkStyle'
import { ColourSwatchDropdown } from '../components/ColourGridControl'
import type { Option } from './options'

export const LINK_STRENGTH_OPTIONS: readonly Option<LinkStrength>[] = [
  { label: 'Light', value: 'light' },
  { label: 'Medium', value: 'medium' },
  { label: 'Strong', value: 'strong' },
]

export const LINK_HOVER_STYLE_OPTIONS: readonly Option<LinkHoverStyle>[] = [
  { label: 'Wash', value: 'wash' },
  { label: 'Underline', value: 'underline' },
  { label: 'Text colour', value: 'text' },
  { label: 'Off', value: 'off' },
]

export const LINK_HOVER_STRENGTH_OPTIONS: readonly Option<LinkStrength>[] = [
  { label: 'Subtle', value: 'light' },
  { label: 'Medium', value: 'medium' },
  { label: 'Strong', value: 'strong' },
]

/** Human-readable labels for all shared SVG mark icons (9 marks including Globe). */
export const LINK_MARK_NAMES: Readonly<Record<SharedLinkMark, string>> = {
  'arrow-up-right': 'Arrow up-right',
  link: 'Link',
  globe: 'Globe',
  'arrow-right': 'Arrow right',
  return: 'Return arrow',
  dot: 'Dot',
  diamond: 'Diamond',
  star: 'Star',
  bookmark: 'Bookmark',
}

/** Where the colour box opens when the row holds no custom colour, as the table's "Custom colour…" does. */
const CUSTOM_START: LinkHex = '#000000'

/**
 * Unified Google Docs 10×8 `ColourGrid` colour picker for link styling (YAZ-6750), replacing the
 * old 10-swatch bar + raw `ColourBox`. Preserves display of legacy named `LinkPaletteColor` values
 * on the swatch trigger while writing `#rrggbb` `LinkHex` values on new picks.
 */
export function LinkColorSwatches({
  label,
  value,
  swatch,
  onPick,
}: {
  label: string
  value: string | undefined
  swatch: (c: LinkPaletteColor) => string
  onPick: (c: LinkPaletteColor | LinkHex) => void
}) {
  const custom = isLinkHex(value) ? value : undefined
  const isPalette = value !== undefined && (LINK_PALETTE_COLORS as readonly string[]).includes(value)
  const preview =
    custom ??
    (isPalette
      ? swatch(value as LinkPaletteColor)
      : value === 'same'
        ? 'var(--fg)'
        : value === 'muted'
          ? 'var(--fg-muted)'
          : value === 'none'
            ? 'transparent'
            : 'var(--accent)')
  return (
    <ColourSwatchDropdown
      label={label}
      value={value ?? null}
      swatch={preview}
      allowAlpha={false}
      defaultBoxHex={custom ?? CUSTOM_START}
      onPick={(hex) => onPick(hex.toLowerCase() as LinkHex)}
    />
  )
}

/** A small toggle or pick button of the link style toolbar (B/I/U, Accent/Text/Muted/Auto, etc.). */
export function LinkStyleToggle({
  label,
  on,
  mark,
  onClick,
  className = '',
}: {
  label: string
  on: boolean
  mark: string
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      className={`settings__option pill-toolbar__item${on ? ' settings__option--active' : ''}${className}`}
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {mark}
    </button>
  )
}

/** One labelled row of a link style panel: short label on the left, controls beside it. */
export function LinkStyleRow({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="pill-toolbar__row">
      <span className={`pill-toolbar__label${wide ? ' pill-toolbar__label--wide' : ''}`}>{label}</span>
      {children}
    </div>
  )
}
