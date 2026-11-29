// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeAll } from '../explore/sheets'
import { forgetSearch } from '../search/searchState'
import type { Harness } from '../screens/testing'
import { forgetFolderTabs } from './FolderBody'
import { openFolder, waitFor } from './folderTesting'
import { HOLD_MS } from '../search/holdFolder'
import { calendarFiles } from '../dev/folderVault'

/**
 * YAZ-5460, the other views, read only and made for a phone: Cards (one card under another), Board (the Mac's columns
 * side by side, a sideways scroll), Calendar (an agenda of the days with pages, the month of today). A tap opens the page.
 */
let h: Harness | null = null
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:phone/1')
  URL.revokeObjectURL = vi.fn()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 14, 9))
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
  await act(async () => closeAll())
  h?.unmount()
  h = null
  forgetSearch()
  forgetFolderTabs()
  document.body.replaceChildren()
})

const tab = async (x: Harness, name: string) => {
  await act(async () => [...x.host.querySelectorAll<HTMLElement>('.folder-tabs__tab')].find((t) => t.textContent === name)!.click())
  await x.settle()
}
const cards = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('.folder-card')].map((c) => [c.querySelector('.folder-card__title')?.textContent, ...[...c.querySelectorAll('.folder-card__field')].map((f) => f.textContent)].join(' / '))

describe('cards, board and calendar (YAZ-5460)', () => {
  it('Cards: each page a card, its fields with their labels, in the view order', async () => {
    h = await openFolder()
    await tab(h, 'Cards')
    expect(cards(h.host)).toEqual([
      'Bike repair / StatusDone / OwnerSam',
      'Garden shed / StatusDoing / OwnerSam',
      'Kitchen paint / StatusIdea / OwnerAna',
      'Photo album / StatusIdea / OwnerLee',
      // No sort: the index's order, as on the Mac (the subfolder's page after the folder's own).
      'Lisbon weekend / StatusDoing / OwnerLee',
    ])
    await act(async () => h!.host.querySelectorAll<HTMLElement>('.folder-card')[2].click())
    await h.waitText('Pick a soft green.')
  })

  it('Board: a column for each option with its cards, side by side', async () => {
    h = await openFolder()
    await tab(h, 'Board')
    const columns = [...h.host.querySelectorAll<HTMLElement>('.folder-board__column')]
    expect(columns.map((c) => c.querySelector('.folder-board__head')?.textContent)).toEqual(['Idea 2', 'Doing 2', 'Done 1'])
    expect(cards(columns[1])).toEqual(['Garden shed / OwnerSam / DueNov 20, 2026', 'Lisbon weekend / OwnerLee / DueNov 14, 2026'])
  })

  it('Calendar: the list, on the month that holds today (the Mac default Month), its count, No date kept', async () => {
    h = await openFolder()
    await tab(h, 'Calendar')
    expect(h.host.querySelector('.folder-cal__title')?.textContent).toBe('November 2026')
    expect(h.host.querySelector('.folder-agenda__month')?.textContent).toBe('November 2026')
    expect(days(h)).toEqual(['Mon, Nov 2: Bike repair', 'Sat, Nov 14 · Today: Lisbon weekend', 'Fri, Nov 20: Garden shed', 'Sat, Nov 28: Photo album'])
    expect(h.host.querySelector('.folder-agenda .folder-view__count')?.textContent).toBe('4 of 5 pages')
  })
})

const days = (x: Harness) => [...x.host.querySelectorAll<HTMLElement>('.folder-agenda__day')].map((d) => `${d.querySelector('.folder-agenda__date')?.textContent}: ${cards(d).map((c) => c.split(' / ')[0]).join(', ')}${[...d.querySelectorAll('.folder-agenda__until')].map((u) => ` (${u.textContent})`).join('')}`)
const press = async (x: Harness, name: string) => {
  const b = [...x.host.querySelectorAll<HTMLButtonElement>('.folder-agenda button')].find((el) => el.getAttribute('aria-label') === name || el.textContent === name)!
  expect(b.disabled).toBe(false)
  await act(async () => b.click())
  await x.settle()
}
const title = (x: Harness) => x.host.querySelector('.folder-cal__title')?.textContent
const pressed = (x: Harness) => x.host.querySelector('.folder-cal__modes [aria-pressed="true"]')?.textContent
const count = (x: Harness) => x.host.querySelector('.folder-agenda .folder-view__count')?.textContent
const undated = (x: Harness) => [...[...x.host.querySelectorAll('.folder-agenda__block')].at(-1)!.querySelectorAll('.folder-card__title')].map((t) => t.textContent)

/**
 * YAZ-5597: the Mac's header over the same list: the title, ‹ ›, Today, and Week / Month / Rolling, which pick the
 * days the list holds. The made-up Events folder: pages from September to January around Sunday, Nov 15, 2026, a ski
 * trip from Fri Nov 13 to Wed Nov 18, two with no date.
 */
describe('the calendar header and modes (YAZ-5597)', () => {
  beforeEach(() => vi.setSystemTime(new Date(2026, 10, 15, 9)))
  const events = (extra: Record<string, string> = {}) => openFolder('Events', { ...calendarFiles('2026-11-15'), ...extra })

  it('Month: that month only; ‹ › a month back or on; Today back; an empty month says so', async () => {
    h = await events()
    expect([...h.host.querySelectorAll('.folder-cal__modes button')].map((b) => b.textContent)).toEqual(['Week', 'Month', 'Rolling'])
    expect(pressed(h)).toBe('Month')
    expect(title(h)).toBe('November 2026')
    expect(days(h)).toEqual([
      'Tue, Nov 3: Choir night',
      'Thu, Nov 12: Dentist',
      'Fri, Nov 13: Ski trip (until Wed, Nov 18)',
      'Sun, Nov 15 · Today: Team lunch',
      'Mon, Nov 16: Yoga class',
      'Thu, Nov 19: Piano lesson',
      'Tue, Nov 24: Car service',
    ])
    // Today's date ringed.
    expect(h.host.querySelector('.folder-agenda__day--today .folder-agenda__day-name')?.textContent).toBe('Sun, Nov 15')
    expect(count(h)).toBe('9 of 14 pages')
    expect(undated(h)).toEqual(['Gift ideas', 'Reading list'])
    await press(h, 'Previous month')
    expect(title(h)).toBe('October 2026')
    expect(days(h)).toEqual(['Tue, Oct 6: Book club'])
    await press(h, 'Next month')
    await press(h, 'Next month')
    expect(title(h)).toBe('December 2026')
    expect(days(h)).toEqual(['Sat, Dec 5: Family dinner', 'Fri, Dec 18: Concert'])
    await press(h, 'Next month')
    expect(title(h)).toBe('January 2027')
    expect(days(h)).toEqual(['Fri, Jan 1: New year party'])
    await press(h, 'Next month')
    expect(days(h)).toEqual([])
    expect(h.text()).toContain('Nothing in February 2027')
    expect(undated(h)).toEqual(['Gift ideas', 'Reading list'])
    await press(h, 'Today')
    expect(title(h)).toBe('November 2026')
    expect(days(h)).toHaveLength(7)
  })

  it('Week: that week, Sunday first (the Mac default); a page begun before it on its first day; ‹ › a week', async () => {
    h = await events()
    await press(h, 'Week')
    expect(pressed(h)).toBe('Week')
    expect(title(h)).toBe('Nov 15 – Nov 21, 2026')
    expect(days(h)).toEqual(['Sun, Nov 15 · Today: Ski trip, Team lunch (since Fri, Nov 13, until Wed, Nov 18)', 'Mon, Nov 16: Yoga class', 'Thu, Nov 19: Piano lesson'])
    expect(count(h)).toBe('6 of 14 pages')
    await press(h, 'Next week')
    expect(title(h)).toBe('Nov 22 – Nov 28, 2026')
    expect(days(h)).toEqual(['Tue, Nov 24: Car service'])
    await press(h, 'Next week')
    expect(title(h)).toBe('Nov 29 – Dec 5, 2026')
    expect(days(h)).toEqual(['Sat, Dec 5: Family dinner'])
    await press(h, 'Previous week')
    await press(h, 'Previous week')
    await press(h, 'Previous week')
    expect(title(h)).toBe('Nov 8 – Nov 14, 2026')
    expect(days(h)).toEqual(['Thu, Nov 12: Dentist', 'Fri, Nov 13: Ski trip (until Wed, Nov 18)'])
    await press(h, 'Today')
    expect(title(h)).toBe('Nov 15 – Nov 21, 2026')
  })

  it('Week: Sunday first, the Mac default (its "Week starts on" is personal, never in folder-pages.json); an empty week says so', async () => {
    // A file that names a week start is not read: the Mac never writes it there.
    h = await events({ '.yaseendocs/folder-pages.json': '{"version": 1, "weekStartsOn": "monday"}' })
    await press(h, 'Week')
    expect(title(h)).toBe('Nov 15 – Nov 21, 2026')
    await press(h, 'Previous week')
    await press(h, 'Previous week')
    expect(title(h)).toBe('Nov 1 – Nov 7, 2026')
    expect(days(h)).toEqual(['Tue, Nov 3: Choir night'])
    await press(h, 'Previous week')
    expect(title(h)).toBe('Oct 25 – Oct 31, 2026')
    expect(days(h)).toEqual([])
    expect(h.text()).toContain('Nothing in Oct 25 – Oct 31, 2026')
  })

  it('opens on Rolling when the view says rolling (a Mac Rolling to come)', async () => {
    const files = calendarFiles('2026-11-15')
    h = await openFolder('Events', { ...files, 'Events/.folder.md': (files['Events/.folder.md'] as string).replace('      name: Calendar\n', '      name: Calendar\n      calendarScale: rolling\n') })
    expect(pressed(h)).toBe('Rolling')
    expect(days(h)).toHaveLength(12)
  })

  it('opens on Week when the view says Week (the Mac calendarScale)', async () => {
    const files = calendarFiles('2026-11-15')
    h = await openFolder('Events', { ...files, 'Events/.folder.md': (files['Events/.folder.md'] as string).replace('      name: Calendar\n', '      name: Calendar\n      calendarScale: week\n') })
    expect(pressed(h)).toBe('Week')
    expect(title(h)).toBe('Nov 15 – Nov 21, 2026')
  })

  it('this phone keeps the picked mode for the view after a reload; the folder page file is not written', async () => {
    h = await events()
    expect(pressed(h)).toBe('Month')
    await press(h, 'Rolling')
    const before = (await import('../dev/folderVault')).calendarFiles('2026-11-15')['Events/.folder.md']
    h.unmount()
    await act(async () => closeAll())
    forgetFolderTabs()
    document.body.replaceChildren()
    h = await events()
    expect(pressed(h)).toBe('Rolling')
    expect(title(h)).toBe('November 2026')
    expect(localStorage.getItem('notecard.calendarModes')).toContain('Rolling'.toLowerCase())
    // The pick is the phone's: the view's own setting in the file is as it was.
    expect(before).not.toContain('calendarScale')
  })

  it("storage that fails: the view's own scale, and the switch still works", async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    const files = calendarFiles('2026-11-15')
    h = await openFolder('Events', { ...files, 'Events/.folder.md': (files['Events/.folder.md'] as string).replace('      name: Calendar\n', '      name: Calendar\n      calendarScale: week\n') })
    expect(pressed(h)).toBe('Week')
    await press(h, 'Rolling')
    expect(pressed(h)).toBe('Rolling')
  })

  it('Rolling: every page in one list, opening at today; ‹ › go to the month heading before or after; Today back', async () => {
    h = await events()
    await press(h, 'Rolling')
    expect(pressed(h)).toBe('Rolling')
    expect(title(h)).toBe('November 2026')
    expect([...h.host.querySelectorAll('.folder-agenda__month')].map((m) => m.textContent)).toEqual(['September 2026', 'October 2026', 'November 2026', 'December 2026', 'January 2027', 'No date'])
    expect(days(h)).toHaveLength(12)
    expect(count(h)).toBe('14 pages')
    await press(h, 'Next month')
    expect(title(h)).toBe('December 2026')
    await press(h, 'Next month')
    expect(title(h)).toBe('January 2027')
    // The last month heading: no › past it.
    expect(h.host.querySelector<HTMLButtonElement>('[aria-label="Next month"]')!.disabled).toBe(true)
    await press(h, 'Today')
    expect(title(h)).toBe('November 2026')
    await press(h, 'Previous month')
    await press(h, 'Previous month')
    expect(title(h)).toBe('September 2026')
    expect(h.host.querySelector<HTMLButtonElement>('[aria-label="Previous month"]')!.disabled).toBe(true)
    // Back to Month keeps the place: September.
    await press(h, 'Month')
    expect(title(h)).toBe('September 2026')
    expect(days(h)).toEqual(['Sun, Sep 6: Winter fair'])
  })
})

/**
 * YAZ-6755: contextual calendar range (`Open`, `Card dates`, `Custom` both & half-open), future-only (`Earliest`),
 * folder/view keying, and the touch-friendly Month/Year Jump Picker.
 */
describe('contextual calendar range, keying, and Jump Picker (YAZ-6755)', () => {
  beforeEach(() => vi.setSystemTime(new Date(2026, 10, 15, 9)))

  const md = (props: string, body: string) => `---\n${props}---\n\n${body}\n`
  const navBtn = (x: Harness, label: string) => x.host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
  const titleBtn = (x: Harness) => x.host.querySelector<HTMLButtonElement>('.folder-cal__title-btn')!
  const picker = (x: Harness) => x.host.querySelector<HTMLElement>('.folder-cal__picker')
  const pickerMonth = (x: Harness, ym: string) => x.host.querySelector<HTMLButtonElement>(`.folder-cal__picker-month[data-month="${ym}"]`)!
  const clickEl = async (x: Harness, el: HTMLElement) => {
    await act(async () => el.click())
    await x.settle()
  }

  const makeCalendarFolder = (
    folder: string,
    viewYaml: string,
    entries: readonly { title: string; start: string; end?: string }[],
  ): Record<string, string> => {
    const files: Record<string, string> = {
      [`${folder}/.folder.md`]: md(
        `title: ${folder}\nfolder_settings:\n  columns:\n    Start:\n      kind: date\n      format: { style: medium }\n    End:\n      kind: date\n      format: { style: medium }\n  views:\n${viewYaml}`,
        `# ${folder}`,
      ),
    }
    for (const e of entries) {
      files[`${folder}/${e.title}.md`] = md(
        `title: ${e.title}\nStart: ${e.start}\n${e.end ? `End: ${e.end}\n` : ''}`,
        `${e.title}.`,
      )
    }
    return files
  }

  it('Card dates (past archive): opens on Latest, disables arrows with bound tooltips across Month, Week, and Rolling', async () => {
    const files = {
      ...calendarFiles('2026-11-15'),
      ...makeCalendarFolder(
        'Archive2021',
        '    - type: calendar\n      name: Calendar\n      dateProperty: note.Start\n      endDateProperty: note.End\n      calendarRange: cards\n',
        [
          { title: 'Kickoff', start: '2021-01-10' },
          { title: 'Summer retreat', start: '2021-06-15' },
          { title: 'Year end', start: '2021-11-28', end: '2021-12-03' },
        ],
      ),
    }
    h = await openFolder('Archive2021', files)
    // Multi-day End date extends max to Dec 3, 2021, so Dec 2021 opens with Latest.
    expect(title(h)).toBe('December 2021')
    expect(h.host.querySelector('.folder-cal__today')?.textContent).toBe('Latest')
    expect(navBtn(h, 'Next month').disabled).toBe(true)
    expect(navBtn(h, 'Next month').title).toBe('Latest page: Dec 3, 2021')
    expect(navBtn(h, 'Previous month').disabled).toBe(false)
    expect(navBtn(h, 'Previous month').title).toBe('Previous month')

    // Jump to January 2021 via stepping or Jump Picker and verify earliest bound tooltip.
    await clickEl(h, titleBtn(h))
    await clickEl(h, pickerMonth(h, '2021-01'))
    expect(title(h)).toBe('January 2021')
    expect(navBtn(h, 'Previous month').disabled).toBe(true)
    expect(navBtn(h, 'Previous month').title).toBe('Earliest page: Jan 10, 2021')
    expect(navBtn(h, 'Next month').disabled).toBe(false)

    // Latest returns to December 2021.
    await press(h, 'Latest')
    expect(title(h)).toBe('December 2021')

    // Week mode stops at last/first week and labels tooltips with bounds.
    await press(h, 'Week')
    expect(title(h)).toBe('Nov 28 – Dec 4, 2021')
    expect(navBtn(h, 'Next week').disabled).toBe(true)
    expect(navBtn(h, 'Next week').title).toBe('Latest page: Dec 3, 2021')
    expect(navBtn(h, 'Previous week').disabled).toBe(false)

    // Rolling mode stops at latest/earliest months with bound tooltips.
    await press(h, 'Rolling')
    expect(navBtn(h, 'Next month').disabled).toBe(true)
    expect(navBtn(h, 'Next month').title).toBe('Latest page: Dec 3, 2021')
    await press(h, 'Previous month')
    await press(h, 'Previous month')
    expect(title(h)).toBe('January 2021')
    expect(navBtn(h, 'Previous month').disabled).toBe(true)
    expect(navBtn(h, 'Previous month').title).toBe('Earliest page: Jan 10, 2021')
  })

  it('Card dates (future-only): opens on Earliest with disabled Previous arrow', async () => {
    const files = {
      ...calendarFiles('2026-11-15'),
      ...makeCalendarFolder(
        'Future2027',
        '    - type: calendar\n      name: Calendar\n      dateProperty: note.Start\n      calendarRange: cards\n',
        [
          { title: 'Launch', start: '2027-03-10' },
          { title: 'Followup', start: '2027-05-04' },
        ],
      ),
    }
    h = await openFolder('Future2027', files)
    expect(title(h)).toBe('March 2027')
    expect(h.host.querySelector('.folder-cal__today')?.textContent).toBe('Earliest')
    expect(navBtn(h, 'Previous month').disabled).toBe(true)
    expect(navBtn(h, 'Previous month').title).toBe('Earliest page: Mar 10, 2027')
    expect(navBtn(h, 'Next month').disabled).toBe(false)
    await press(h, 'Next month')
    await press(h, 'Next month')
    expect(title(h)).toBe('May 2027')
    expect(navBtn(h, 'Next month').disabled).toBe(true)
    expect(navBtn(h, 'Next month').title).toBe('Latest page: May 4, 2027')
    await press(h, 'Earliest')
    expect(title(h)).toBe('March 2027')
  })

  it('Custom range (both bounds): allows empty months inside range, clamps arrows, and filters Rolling', async () => {
    const files = {
      ...calendarFiles('2026-11-15'),
      ...makeCalendarFolder(
        'Year2022',
        '    - type: calendar\n      name: Calendar\n      dateProperty: note.Start\n      calendarRange: custom\n      calendarFrom: "2022-01-01"\n      calendarTo: "2022-12-31"\n',
        [
          { title: 'Too early', start: '2021-12-20' },
          { title: 'May note', start: '2022-05-12' },
          { title: 'Too late', start: '2023-01-05' },
        ],
      ),
    }
    h = await openFolder('Year2022', files)
    expect(title(h)).toBe('December 2022')
    expect(h.host.querySelector('.folder-cal__today')?.textContent).toBe('Latest')
    expect(navBtn(h, 'Next month').disabled).toBe(true)
    expect(navBtn(h, 'Next month').title).toBe('Range ends Dec 31, 2022')
    expect(h.text()).toContain('Nothing in December 2022')

    // Jump Picker shows dots only on May 2022, disables prev/next year, allows empty months inside 2022.
    await clickEl(h, titleBtn(h))
    expect(picker(h)).not.toBeNull()
    expect(navBtn(h, 'Previous year').disabled).toBe(true)
    expect(navBtn(h, 'Next year').disabled).toBe(true)
    expect(pickerMonth(h, '2022-05').dataset.populated).toBe('true')
    expect(pickerMonth(h, '2022-05').querySelector('.folder-cal__picker-dot')).not.toBeNull()
    expect(pickerMonth(h, '2022-03').dataset.populated).toBeUndefined()
    expect(pickerMonth(h, '2022-03').disabled).toBe(false)

    // Tapping empty March 2022 jumps there and closes picker.
    await clickEl(h, pickerMonth(h, '2022-03'))
    expect(picker(h)).toBeNull()
    expect(title(h)).toBe('March 2022')
    expect(h.text()).toContain('Nothing in March 2022')

    // Rolling mode filters agendaDays strictly to [2022-01-01, 2022-12-31].
    await press(h, 'Rolling')
    expect(days(h)).toEqual(['Thu, May 12: May note'])
    expect(count(h)).toBe('1 of 3 pages')
  })

  it('Custom range (half-open): bounds only the set side in Month, Rolling, and Jump Picker', async () => {
    const base = calendarFiles('2026-11-15')
    const folderMd = (base['Events/.folder.md'] as string).replace(
      '      name: Calendar\n',
      '      name: Calendar\n      calendarRange: custom\n      calendarFrom: "2026-11-01"\n',
    )
    h = await openFolder('Events', { ...base, 'Events/.folder.md': folderMd })
    expect(title(h)).toBe('November 2026')
    expect(h.host.querySelector('.folder-cal__today')?.textContent).toBe('Today')
    expect(navBtn(h, 'Previous month').disabled).toBe(true)
    expect(navBtn(h, 'Previous month').title).toBe('Range starts Nov 1, 2026')
    expect(navBtn(h, 'Next month').disabled).toBe(false)

    // Jump Picker disables Jan–Oct 2026 and Previous year, keeps Nov–Dec 2026 and Next year enabled.
    await clickEl(h, titleBtn(h))
    expect(navBtn(h, 'Previous year').disabled).toBe(true)
    expect(navBtn(h, 'Next year').disabled).toBe(false)
    expect(pickerMonth(h, '2026-10').disabled).toBe(true)
    expect(pickerMonth(h, '2026-11').disabled).toBe(false)
    expect(pickerMonth(h, '2026-12').disabled).toBe(false)
    // Open forward: advance to 2027 and jump to Feb 2027.
    await clickEl(h, navBtn(h, 'Next year'))
    expect(h.host.querySelector('.folder-cal__picker-year')?.textContent).toBe('2027')
    expect(pickerMonth(h, '2027-02').disabled).toBe(false)
    await clickEl(h, pickerMonth(h, '2027-02'))
    expect(title(h)).toBe('February 2027')
    expect(picker(h)).toBeNull()

    // Rolling mode filters out September and October 2026 while keeping November 2026 through January 2027.
    await press(h, 'Rolling')
    expect([...h.host.querySelectorAll('.folder-agenda__month')].map((m) => m.textContent)).toEqual([
      'November 2026',
      'December 2026',
      'January 2027',
      'No date',
    ])
  })

  it('Jump Picker works across Week, Month, and Rolling and closes on Escape', async () => {
    h = await openFolder('Events', calendarFiles('2026-11-15'))
    // Month mode: jump from November 2026 to September 2026.
    await clickEl(h, titleBtn(h))
    expect(pickerMonth(h, '2026-09').dataset.populated).toBe('true')
    expect(pickerMonth(h, '2026-08').dataset.populated).toBeUndefined()
    await clickEl(h, pickerMonth(h, '2026-09'))
    expect(title(h)).toBe('September 2026')
    expect(days(h)).toEqual(['Sun, Sep 6: Winter fair'])
    expect(picker(h)).toBeNull()

    // Week mode: jump to December 2026 (week containing Dec 1, 2026).
    await press(h, 'Week')
    await clickEl(h, titleBtn(h))
    await clickEl(h, pickerMonth(h, '2026-12'))
    expect(title(h)).toBe('Nov 29 – Dec 5, 2026')
    expect(days(h)).toEqual(['Sat, Dec 5: Family dinner'])

    // Rolling mode: jump to January 2027 across year boundary.
    await press(h, 'Rolling')
    await clickEl(h, titleBtn(h))
    await clickEl(h, navBtn(h, 'Next year'))
    expect(pickerMonth(h, '2027-01').dataset.populated).toBe('true')
    await clickEl(h, pickerMonth(h, '2027-01'))
    expect(title(h)).toBe('January 2027')
    expect(picker(h)).toBeNull()

    // Escape closes an open picker.
    await clickEl(h, titleBtn(h))
    expect(picker(h)).not.toBeNull()
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    await h.settle()
    expect(picker(h)).toBeNull()
  })

  it('keying resets anchor, mode, and Jump Picker when switching calendar views or folders', async () => {
    const files = {
      ...calendarFiles('2026-11-15'),
      ...makeCalendarFolder(
        'TwoViews',
        [
          '    - type: calendar',
          '      name: OpenCal',
          '      dateProperty: note.Start',
          '    - type: calendar',
          '      name: CardsCal',
          '      dateProperty: note.Start',
          '      calendarRange: cards',
          '',
        ].join('\n'),
        [{ title: 'Old item', start: '2021-08-14' }],
      ),
      ...makeCalendarFolder(
        'OtherArchive',
        '    - type: calendar\n      name: Calendar\n      dateProperty: note.Start\n      calendarRange: cards\n',
        [{ title: 'Spring note', start: '2020-04-02' }],
      ),
    }
    h = await openFolder('TwoViews', files)
    // OpenCal starts in Open Month on November 2026; move anchor, switch to Week, open Jump Picker.
    expect(title(h)).toBe('November 2026')
    await press(h, 'Week')
    await press(h, 'Next week')
    expect(title(h)).toBe('Nov 22 – Nov 28, 2026')
    await clickEl(h, titleBtn(h))
    expect(picker(h)).not.toBeNull()

    // Switching to CardsCal remounts FolderCalendar cleanly (no leaked Week mode, Nov 2026 anchor, or open picker).
    await tab(h, 'CardsCal')
    expect(pressed(h)).toBe('Month')
    expect(title(h)).toBe('August 2021')
    expect(h.host.querySelector('.folder-cal__today')?.textContent).toBe('Latest')
    expect(picker(h)).toBeNull()

    // Switch to another folder via Search: keying by `place` remounts cleanly with its own range and mode.
    await press(h, 'Rolling')
    await h.click('Search')
    await waitFor(h, () => h!.host.querySelector('.tree') !== null)
    await h.settle()
    const row = [...h.host.querySelectorAll<HTMLElement>('.tree__row')].find((r) => r.querySelector('.tree__label')?.textContent === 'OtherArchive')!
    await act(async () => void row.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })))
    await act(async () => void (await new Promise((r) => setTimeout(r, HOLD_MS + 30))))
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.hold-menu__item')].find((b) => b.textContent === 'Open folder page')!.click())
    await waitFor(h, () => h!.host.querySelector('.folder-cal__title')?.textContent === 'April 2020')
    await h.settle()
    expect(pressed(h)).toBe('Month')
    expect(title(h)).toBe('April 2020')
    expect(h.host.querySelector('.folder-cal__today')?.textContent).toBe('Latest')
    expect(picker(h)).toBeNull()
  })
})
