/**
 * Image node view CSS specificity and alignment rules (YAZ-6422, YAZ-6772), read as text (jsdom computes no imported sheet):
 * lone non-board, non-folded pictures stay inline-block and align via --image-text-align on parent <p>,
 * bullet-nested pictures stay flush left unless explicitly aligned, and data-align overrides win without `!important`.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { beats, rules, specificity } from '../cssRules'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const imageCss = read('./imageView.css')

const LONE_IMAGE_P_SELECTOR =
  ".milkdown p:has(> .image-view[data-lone-image='true']:not(.board-embed):not([data-outline-folded-image='true']):not(.image-view--broken))"

describe('imageView.css', () => {
  it('YAZ-6772 / YAZ-6422: lone pictures stay inline-block (no trailing <br> ghost line), align on parent <p> via --image-text-align, guard bullet nesting, and honor data-align overrides', () => {
    const baseInline = rules(imageCss, '.milkdown .image-view').find((r) => r.selector === '.milkdown .image-view')
    expect(baseInline).toBeDefined()
    expect(baseInline!.body).toMatch(/display:\s*inline-block/)
    // Never turn `.image-view` into `display: block`: ProseMirror appends a trailing `<br>` after inline blockified atom nodeViews.
    expect(rules(imageCss, '.image-view[data-lone-image').filter((r) => /display:\s*block/.test(r.body))).toEqual([])

    const lone = rules(imageCss, LONE_IMAGE_P_SELECTOR).find(
      (r) => r.selector === LONE_IMAGE_P_SELECTOR && /text-align:\s*var\(--image-text-align,\s*left\)/.test(r.body),
    )
    expect(lone).toBeDefined()
    expect(lone!.body).not.toContain('!important')

    const bulletGuard = rules(
      imageCss,
      "li p:has(> .image-view[data-lone-image='true']:not(.board-embed):not([data-outline-folded-image='true']):not(.image-view--broken):not([data-align]))",
    ).find((r) => /text-align:\s*left/.test(r.body))
    expect(bulletGuard).toBeDefined()
    expect(bulletGuard!.body).not.toContain('!important')
    expect(beats(specificity(bulletGuard!.selector), specificity(lone!.selector))).toBe(true)

    for (const [align, expected] of [
      ['left', /text-align:\s*left/],
      ['center', /text-align:\s*center/],
      ['right', /text-align:\s*right/],
    ] as const) {
      const override = rules(imageCss, `[data-align='${align}']`).find((r) => expected.test(r.body))
      expect(override).toBeDefined()
      expect(override!.body).not.toContain('!important')
      expect(beats(specificity(override!.selector), specificity(lone!.selector))).toBe(true)
      expect(imageCss.indexOf(override!.selector)).toBeGreaterThan(imageCss.indexOf(lone!.selector))
    }
  })
})
