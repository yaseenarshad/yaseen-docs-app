import { describe, expect, it } from 'vitest'
import { renderCard } from './cardRender'

describe('renderCard portable Docs links (YAZ-6786 W2)', () => {
  it('applies Docs pill classes and subtle vault badge post-DOMPurify while leaving ordinary web links untouched', () => {
    const docsUrl = 'https://docs.yaseenarshad.com/open#r=demandkit/ops&id=OPS-12'
    const el = renderCard(`See [Runbook](${docsUrl}) and [Web](https://example.com)`)
    const anchors = Array.from(el.querySelectorAll<HTMLAnchorElement>('a'))
    expect(anchors).toHaveLength(2)

    const docsLink = anchors[0]!
    expect(docsLink.getAttribute('href')).toBe(docsUrl)
    expect(docsLink.classList.contains('wikilink')).toBe(true)
    expect(docsLink.classList.contains('link-pill')).toBe(true)
    expect(docsLink.classList.contains('link-pill--docs')).toBe(true)
    expect(docsLink.querySelector('.link-pill__vault')?.textContent).toBe(' (ops)')

    const webLink = anchors[1]!
    expect(webLink.classList.contains('link-pill')).toBe(false)
    expect(webLink.querySelector('.link-pill__vault')).toBeNull()
  })
})
