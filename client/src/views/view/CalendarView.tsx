import { type CSSProperties, type DragEvent as ReactDragEvent, Fragment, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useUnit } from '../../vault/unitWord'
import { holdFrames } from '../../lib/colResize'
import { edgeScroller } from '../../lib/edgeScroll'
import { type CardClick, openByKey } from '../../lib/openGesture'
import { clickCard } from './cardClick'
import {
  type BarPlace, type CalendarScale, type DayKey, CALENDAR_SCALES, type Span, type SpanPreview, bucketByDay, addDays, calLineColor, calLineCss, calendarCardColorOf, calendarCardColorVars, calendarCardStyleOf, calendarStartColumn, canStepPeriod, clampDay, dayLabel, dayOf, daysBetween, layoutWeek, monthEdges, monthLineColorOf, monthLineOf, monthShadeColorOf, monthShadeCss, monthStart, monthWeeks, populatedMonthsOf, resolveCalendarRange, rollingEnds, shadedMonth, spanDays, spanOf, stepTooltip, timeFirst, timeOf,
  firstShownOfMonth, todayKey, weekDays, weekendHomes, weekendOf, weekLabel, withoutWeekends,
} from '../calendar'
import { type ColorStrengthValue, type IndexRecord, calLine, headerRowAttrs } from '@shared/types'
import { type Row, propertyKeys, propertyLabel } from '../engine'
import { type Resolver, isEmpty } from '../expr'
import { type FolderSettings, pageColumnKeys } from '../folderSettings'
import { NO_READ_ONLY } from '../readOnlyRows'
import type { Mutate, ViewDef, ViewSet } from '../viewSchema'
import { CardLine, CardProp, cardLines, cardStyleAttrs, cardStyleInline } from './cardLines'
import { headerRowStyle } from '../../editor/table/colours'
import { CardStyleFlyout, type CardStyleWrite } from './CardStyleMenu'
import { ContextMenuSurface } from '../../components/ContextMenuSurface'
import { MenuFlyout, useFlyout } from '../../components/Flyout'
import { StyleFlyout } from './StylePanel'
import { plainHeaderRow, setHeaderRowPart, shownHeaderRow, toggleHeaderRowPlain, useFolderHeaderRow } from './TableLookSettings'
import type { ValueHistory } from './valueHistory'
import { canonicalKey } from './keys'
import { type PageWindowLink, currentItemClass, usePageWindowItems } from './PageWindow'
import { PageContextMenu } from './PageContextMenu'
import { Popover } from './Popover'
import { CalendarJumpPopover } from './CalendarJumpPopover'
import { type CardPageDoors, cardMenuItems } from './rowMenuItems'
import { ItemName, useItemLock } from './ReadOnlyMark'
import { FolderIcon } from './icons'
import { FolderPages } from './GroupHeader'
import { isFolderRow } from '../../links/shortcuts'
import type { ViewHover } from './viewHover'

export interface CalendarViewProps {
  hover: ViewHover
  /** The view's set, the view and its records, the page's settings and the resolver: a card draws the view's shown columns as the board does (YAZ-4857). */
  def: ViewSet
  view: ViewDef
  records: readonly IndexRecord[]
  settings: FolderSettings
  resolve?: Resolver
  /** The engine's filtered and sorted rows, after search (D4): group by does not apply, days are the groups. */
  rows: readonly Row[]
  /** The bare key the calendar shows by (`calendarDateKey`); null = the folder has no date column. */
  dateKey: string | null
  /** The bare key of the End date (`calendarEndKey`, YAZ-4858): a later end makes a card a bar over its days; null = none chosen. */
  endKey?: string | null
  /** The folder's date columns (`dateColumns`): the "Choose End date" picker lists those that are not the start. */
  dateColumns?: readonly string[]
  /** Read-only pages do not drag (YAZ-3076 D6). */
  readOnly?: ReadonlySet<string>
  onOpenFile?: (path: string) => void
  onOpenFileRight?: (path: string) => void
  onOpenFileBackground?: (path: string) => void
  /** "Open in mini window ⇧↩" (D57) and ⇧Enter (YAZ-4605 D56) in the card's right-click menu (YAZ-4547 D24): ViewsPane's card; absent = no item. */
  onOpenWindow?: (path: string) => void
  /** What a plain click on a card opens (YAZ-5582, `cardClickOf`): the mini window or a background tab. Absent: a background tab. */
  clickOpens?: CardClick
  /** The card's link: the calendar writes its order and marks the card's page (D24). */
  windowLink?: PageWindowLink
  /** Where a failed page action of the right-click menu says so. */
  onNotice?: (message: string) => void
  /** A drop on a day, or on the "No date" tray (`null`): ViewsPane's optimistic write. */
  onMoveToDay: (path: string, day: DayKey | null) => void
  /**
   * A card's new days (YAZ-4858): an edge drag, or a drop of a card with an end. `start` / `end` absent = that date
   * stays; `null` = it goes. ONE optimistic write with the move's Undo, as `onMoveToDay`.
   */
  onMoveSpan?: (path: string, next: { start?: DayKey | null; end?: DayKey | null }) => void
  /** "Choose End date" in the no-End-column message (YAZ-4858): writes `endDateProperty`. */
  onChooseEnd?: (column: string) => void
  /** "Add a date column" there, when the folder has no other date column: a Date column, chosen as the End date. */
  onAddEndColumn?: () => void
  /** The last failed move, flagged on its card. */
  moveError: { path: string; message: string } | null
  /** "+" on a day (S10): a new page with that date. */
  onNewOnDay?: (day: DayKey) => void
  /** The card menu's page items (YAZ-3746 13BO): Open, the new page beside a card, Duplicate, Delete. Absent: none. */
  pageDoors?: CardPageDoors
  /** "Card style ›" in a card's menu (YAZ-4906): ViewsPane writes the page's `color`, `text_color` and `weight` (undefined removes a key). Absent: no item. */
  onStyle?: (path: string, writes: CardStyleWrite[]) => void
  /** The page's ⌘Z / ⇧⌘Z history of value changes (`valueHistory.ts`): a card colour is one step of it. Absent: the keys do nothing here. */
  history?: ValueHistory
  /** The day names' "Header row ›" (YAZ-4864 round 3): ONE write of this view, as the View tab's row writes it. Absent: no right-click menu there. */
  onHeaderRow?: (mutate: (view: ViewDef) => void) => void
  /** The tab's `calendarScale` (YAZ-4558 D22): a month grid, one week of 7 tall days, or Rolling (YAZ-5588): week rows that scroll on with no month breaks. */
  scale: CalendarScale
  /** The Month / Week / Rolling switch: ViewsPane writes `calendarScale` (Settings' scale deletes it). */
  onScale: (scale: CalendarScale) => void
  /** `cardTitles: wrap` (YAZ-4558 D23): titles take more lines and the day grows; else one line with "…". */
  wrap?: boolean
  /** Settings › Folder pages › Week starts on Sunday (YAZ-4585); else Monday (D11). */
  sundayFirst?: boolean
  /** "Hide weekends" (YAZ-4595 S33): Monday to Friday only; a weekend page shows on the Friday before (the Monday after when that Friday is off the grid, YAZ-4635 P3), marked Sat or Sun. */
  hideWeekends?: boolean
  /** "Fold long days" (YAZ-5586): Month folds a busy day to `DAY_CARDS` and "+N more"; off, every day shows all its cards and bars and its row grows. */
  foldDays?: boolean
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const SUNDAY_FIRST = ['Sun', ...WEEKDAYS.slice(0, 6)]
/** The column heads while weekends hide (YAZ-4595 S33). */
const WORKDAYS = WEEKDAYS.filter((d) => d !== 'Sat' && d !== 'Sun')
/** Cards a day shows before "+N more" (D11); the bars on the day count first (YAZ-4858). */
const DAY_CARDS = 3
/** The lanes of bars a folded week row shows (YAZ-5604 item 7): fewer than `DAY_CARDS`, so a day under bars keeps room for a one-day card. */
const DAY_BARS = 2
/** ms a drag or a stretch holds over ‹ or › before the month or the week turns, and again for each next turn (YAZ-5604 item 13). */
export const STEP_HOLD_MS = 700
/** Cards the "No date" tray shows before "+N more" (YAZ-4544): a folder with no dates yet renders 20, not 1000, on each drag over. */
const TRAY_CARDS = 20
/** The drop id of the "No date" tray; a day's id is its key. */
const NO_DATE = 'none'
const NO_COLUMNS: readonly string[] = []
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3))
/**
 * Rolling (YAZ-5588, round 3: it scrolls with the page): the week rows in the DOM at once (about 3 months), the rows
 * added at an end the page scroll nears (as many go at the other end), and the rows above the week a jump (Today, ‹ ›)
 * puts at the top. A window tall enough to show more rows than the window less two steps gets a bigger window
 * (`rollCount`), so the two ends never both load.
 */
export const ROLL_WEEKS = 13
export const ROLL_STEP = 4
const ROLL_LEAD = 4

/** Rolling's window (YAZ-5588): its first week's first day, its size, and the week a jump puts at the top (null = keep the place). */
interface Roll {
  first: DayKey
  count: number
  pin: DayKey | null
}

/** The shown day under `x` on a bar (YAZ-4858): its days are in `data-bar-days`, left to right, each an equal part of it. */
function dayInBar(bar: HTMLElement, x: number): DayKey {
  const days = (bar.dataset.barDays ?? '').split(' ')
  const r = bar.getBoundingClientRect()
  const i = r.width > 0 ? Math.floor(((x - r.left) / r.width) * days.length) : 0
  return days[Math.max(0, Math.min(days.length - 1, i))]
}

/**
 * The page's scroller (YAZ-5588 round 3): Rolling has no scroller of its own, the nearest box above it that scrolls up
 * and down does (the tab's `.editor-host`), else the document.
 */
function pageScroller(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p !== null && p !== document.body; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY
    if (y === 'auto' || y === 'scroll' || y === 'overlay') return p
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}
const isDocument = (scroller: HTMLElement) => scroller === document.scrollingElement || scroller === document.documentElement
/** The part of the page scroller on screen, in screen px. */
function viewOf(scroller: HTMLElement): { top: number; bottom: number } {
  const box = isDocument(scroller) ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect()
  return { top: Math.max(0, box.top), bottom: Math.min(window.innerHeight, box.bottom) }
}
/** Rolling's day names, the grid's first row: sticky under the sticky month bar (views.css). */
const headOf = (grid: HTMLElement): HTMLElement | null => grid.querySelector<HTMLElement>('.view-cal__week')
/** Where the day names stick, in screen px: a row put at the top (a jump) has its top here, under the view's toolbar (`top`, YAZ-5609), the bar and the day names. */
function stuckLine(grid: HTMLElement, scroller: HTMLElement, top: number): number {
  const nav = grid.parentElement?.querySelector('.view-cal__nav')?.getBoundingClientRect().height ?? 0
  return viewOf(scroller).top + top + nav + (headOf(grid)?.getBoundingClientRect().height ?? 0)
}
/** The view's toolbar (view tabs, sort, filter, settings, + New): the calendar's sibling in the views pane. */
const toolbarOf = (root: HTMLElement): HTMLElement | null => root.parentElement?.querySelector<HTMLElement>(':scope > .view-toolbar') ?? null

/** A bar over a weekend alone (YAZ-4858): with the weekends hidden it has no day on the grid, so it is a one-day card on its start's home day. */
const weekendOnly = (span: Span): boolean => daysBetween(span.start, span.end) <= 1 && weekendOf(span.start) !== null && weekendOf(span.end) !== null

/** The ‹ or › under a drag (YAZ-5604 item 13): its step, -1 or 1; null elsewhere or when disabled (YAZ-6751). */
function stepAt(el: Element | null): -1 | 1 | null {
  const button = el?.closest<HTMLButtonElement>('[data-cal-step]')
  if (button === null || button === undefined || button.matches(':disabled')) return null
  const step = Number(button.dataset.calStep)
  return step === -1 || step === 1 ? step : null
}

/** The local midnight that starts the next day, in ms from now (YAZ-5604 item 1); a little after, so the clock has passed it. */
function msToMidnight(): number {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 50
}

/** An edge drag's span (YAZ-4858): the dragged edge on `day`, stopped at the other edge, so the end is never before the start. */
const stretched = (span: { start: DayKey; end: DayKey }, edge: 'start' | 'end', day: DayKey): { start: DayKey; end: DayKey } =>
  edge === 'start' ? { start: day < span.end ? day : span.end, end: span.end } : { start: span.start, end: day > span.start ? day : span.start }

/**
 * The calendar view (YAZ-4540, YAZ-949): a month grid, Monday first (D11), with ‹, › and Today.
 * Each page goes on the date part of its `dateKey` value as written (S3); a day shows 3 cards and
 * "+N more", which opens the whole day in place. Today's date wears a ring (S7). A plain click opens
 * the page as "Clicking a card opens" says (YAZ-5582: a background tab or the mini window), ⌘-click a background tab, ⌥-click in the right panel, Enter in this tab (D11). Dragging a card
 * to a day writes that day and keeps the time (D4); the "No date" tray below takes a card (its date
 * goes) and gives one. Only the drag and the shown day are state here: the rows go into days ONCE per
 * rows change, in a `useMemo`, and a dragover sets state only when the hovered target changes.
 * Week (YAZ-4558 D22): Monday to Sunday as 7 tall days with every card, the timed ones first in time
 * order; ‹ › step a week. Both scales show the month or the week that holds `anchor`, so the switch
 * keeps the place.
 * Days (YAZ-4858): with an End date column, a card that ends after its start is a bar over its days, in the lanes
 * above the one-day cards (`layoutWeek`); each week row is a grid whose days span all its rows (subgrid), so a lane is
 * as tall as its tallest bar. A card's edges stretch it, a day per step, with one write on release.
 */
/**
 * The grid's lines (YAZ-4878): the view's widths and colours (Settings filled in) as custom properties that views.css
 * reads. The look of before (1 px, Gray, Medium) sets nothing; a Gray, Medium line wider than 1 px is a little darker
 * (`calLineCss`), so the step shows in light and dark mode.
 */
function gridLines(view: ViewDef): CSSProperties | undefined {
  const week = calLine(view.weekLine)
  const day = calLine(view.dayLine)
  const weekColor = calLineColor(view.weekLineColor)
  const dayColor = calLineColor(view.dayLineColor)
  // "Between months" (YAZ-5608) and "Shade every other month" (YAZ-6331): custom properties for views.css.
  const month = monthLineOf(view)
  const monthVars: Record<string, string> = {
    ...(month === 0 ? {} : { '--cal-month-line': `${month}px`, '--cal-month-line-color': calLineCss(monthLineColorOf(view), month) }),
    ...(view.monthShade !== false ? { '--cal-month-shade': monthShadeCss(monthShadeColorOf(view)) } : {}),
  }
  const plain = (c: ColorStrengthValue) => c.color === 'gray' && c.strength === 'medium'
  if (week === 1 && day === 1 && plain(weekColor) && plain(dayColor)) return Object.keys(monthVars).length === 0 ? undefined : (monthVars as unknown as CSSProperties)
  return {
    '--cal-week-line': `${week}px`,
    '--cal-day-line': `${day}px`,
    ...(week > 1 || !plain(weekColor) ? { '--cal-week-line-color': calLineCss(weekColor, week) } : {}),
    ...(day > 1 || !plain(dayColor) ? { '--cal-day-line-color': calLineCss(dayColor, day) } : {}),
    ...monthVars,
  } as unknown as CSSProperties
}

/**
 * Each day of `weeks` with its cards, the timed cards first in time order (D22). While weekends hide (YAZ-4595 S33) a
 * weekday also takes the cards of the weekend days that go to it (`weekendHomes` over `allWeeks`, YAZ-4635 P3).
 */
function cardsByDay(allWeeks: readonly DayKey[][], weeks: readonly DayKey[][], singles: ReadonlyMap<DayKey, readonly Row[]>, dateKey: string | null, hideWeekends: boolean): Map<DayKey, Row[]> {
  const of = (day: DayKey) => (dateKey === null ? [] : timeFirst(singles.get(day) ?? [], dateKey))
  const homes = hideWeekends ? weekendHomes(allWeeks) : null
  return new Map(weeks.flat().map((day) => [day, homes === null ? of(day) : [...of(day), ...(homes.get(day) ?? []).flatMap(of)]]))
}

/** The mini window's order over `weeks` (YAZ-4547 D24): day by day, a day's bars first (a bar once, on its first day there), then its cards. Each card's day too. */
function dayOrder(weeks: readonly DayKey[][], layouts: readonly { bars: readonly BarPlace[] }[], dayCards: ReadonlyMap<DayKey, readonly Row[]>): { order: Row[]; dayOfCard: Map<string, DayKey> } {
  const order: Row[] = []
  const dayOfCard = new Map<string, DayKey>()
  const add = (row: Row, day: DayKey) => {
    order.push(row)
    dayOfCard.set(row.record.path, day)
  }
  weeks.forEach((week, w) =>
    week.forEach((day, c) => {
      for (const bar of layouts[w].bars) if (bar.col === c && !dayOfCard.has(bar.span.row.record.path)) add(bar.span.row, day)
      for (const row of dayCards.get(day) ?? []) add(row, day)
    }),
  )
  return { order, dayOfCard }
}

export function CalendarView({ hover, def, view, records, settings, resolve, rows, dateKey, endKey = null, dateColumns = NO_COLUMNS, readOnly = NO_READ_ONLY, onOpenFile, onOpenFileRight, onOpenFileBackground, onOpenWindow, clickOpens = 'background', windowLink, onNotice, onMoveToDay, onMoveSpan, onChooseEnd, onAddEndColumn, moveError, onNewOnDay, pageDoors, onStyle, history, onHeaderRow, scale, onScale, wrap = false, sundayFirst = false, hideWeekends = false, foldDays = true }: CalendarViewProps) {
  const unitText = useUnit()
  // Month's cards and bar lanes per day before "+N more" (D11); with "Fold long days" off (YAZ-5586), no limit, so nothing folds.
  const dayCap = foldDays ? DAY_CARDS : Infinity
  // The lanes of bars a folded row shows (YAZ-5604 item 7): the third bar and up go into "+N more", as the cards do.
  const barCap = foldDays ? DAY_BARS : Infinity
  /**
   * Today's ring (S7) follows the clock (YAZ-5604 item 1): drawn again at the next midnight, and when the window comes
   * back (focus, or the page shows again), since a Mac that slept runs no timer.
   */
  const [today, setToday] = useState<DayKey>(todayKey)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const wake = () => {
      setToday(todayKey())
      clearTimeout(timer)
      timer = setTimeout(wake, msToMidnight())
    }
    timer = setTimeout(wake, msToMidnight())
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [])
  // The view's "Folder icon" (YAZ-4848), through the page's folder context; on outside a folder page.
  const folderIcons = useContext(FolderPages)?.folderIcons ?? true
  // Committed buckets (YAZ-6751): filtered rows without bar-resize preview, so bounds stay stable mid-drag.
  const committed = useMemo(() => bucketByDay(rows, dateKey, endKey), [rows, dateKey, endKey])
  const hasDated = committed.days.size > 0 || committed.multi.length > 0
  const rangeFrom = view.calendarFrom ?? ''
  const rangeTo = view.calendarTo ?? ''
  const rangeView = useMemo(
    () => ({ calendarRange: view.calendarRange, calendarFrom: view.calendarFrom, calendarTo: view.calendarTo }),
    [view.calendarRange, view.calendarFrom, view.calendarTo],
  )
  const range = useMemo(() => resolveCalendarRange(rangeView, committed.days.keys(), committed.multi, today), [rangeView, committed, today])
  // The day whose month (or week) shows: contextual home on mount (YAZ-6751); Month's ‹ › step by month.
  const [anchor, setAnchor] = useState<DayKey>(() => range.home.day)
  /** True once the user explicitly clicks ‹, ›, home button, or scrolls Rolling (YAZ-6751). */
  const userMoved = useRef(false)
  /** True once this mount has seen at least one dated row (distinguishes cold async load from mid-session empty search). */
  const hadDated = useRef(hasDated)
  const prevRangeConfig = useRef({ mode: range.mode, from: rangeFrom, to: rangeTo })
  const shownAnchor = range.min !== null || range.max !== null ? clampDay(anchor, range.min, range.max) : anchor
  const month = { y: Number(shownAnchor.slice(0, 4)), m: Number(shownAnchor.slice(5, 7)) - 1 }
  const rolling = scale === 'rolling'
  // Rolling's ends (YAZ-5609, YAZ-6751): bounded strictly in Card dates / Custom, open-forward in Open.
  // When Card dates temporarily has 0 dated rows mid-session (e.g. Search), hold around `anchor` instead of jumping to `today`.
  const emptyHoldDay = range.mode === 'cards' && !hasDated && hadDated.current ? anchor : null
  const ends = useMemo(() => {
    const dated: DayKey[] = [...committed.days.keys()]
    for (const span of committed.multi) dated.push(span.start, span.end)
    return rollingEnds(dated, emptyHoldDay ?? today, sundayFirst, range)
  }, [committed, emptyHoldDay, today, sundayFirst, range])
  const totalWeeks = daysBetween(ends.first, ends.last) / 7 + 1
  /** Rolling's window inside its ends: no more weeks than they hold, its first week between them. */
  const fit = (r: Roll): Roll => {
    const count = Math.min(r.count, totalWeeks)
    const latest = addDays(ends.last, -7 * (count - 1))
    const aligned = weekDays(r.first, sundayFirst)[0]
    const first = aligned < ends.first ? ends.first : aligned > latest ? latest : aligned
    return first === r.first && count === r.count ? r : { ...r, first, count }
  }
  /** Initial Rolling window for a home/reset target: pins the first week of `max`'s month when opening at Latest on a multi-month range. */
  const initialRollFor = (targetDay: DayKey, isLatest: boolean): Roll => {
    const pinSource = isLatest && range.max !== null ? monthStart(range.max, 0) : targetDay
    const targetWeek = weekDays(pinSource, sundayFirst)[0]
    const clampedWeek = targetWeek < ends.first ? ends.first : targetWeek > ends.last ? ends.last : targetWeek
    const count = Math.min(ROLL_WEEKS, totalWeeks)
    const latest = addDays(ends.last, -7 * (count - 1))
    const needsPin = clampedWeek > ends.first && (isLatest || clampedWeek > latest)
    if (needsPin) return fit({ first: addDays(clampedWeek, -7 * ROLL_LEAD), count: ROLL_WEEKS, pin: clampedWeek })
    return fit({ first: clampedWeek, count: ROLL_WEEKS, pin: null })
  }
  const [roll, setRoll] = useState<Roll | null>(() => (rolling ? initialRollFor(range.home.day, range.home.label === 'Latest') : null))
  // Entering or leaving Rolling syncs `roll` after commit so switching Month/Week -> Rolling pins cleanly (YAZ-6767).
  useEffect(() => {
    if (!rolling && roll !== null) {
      setRoll(null)
      return
    }
    if (rolling && roll === null) {
      const atLatestMonth = range.home.label === 'Latest' && range.max !== null && shownAnchor.slice(0, 7) === range.max.slice(0, 7)
      setRoll(initialRollFor(shownAnchor, atLatestMonth))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolling, roll])
  // Cold async load & Range setting changes (YAZ-6751): snap to home on cold load before user navigation, or clamp/reset when Range changes.
  useEffect(() => {
    const prev = prevRangeConfig.current
    const modeChanged = prev.mode !== range.mode
    const customChanged = prev.from !== rangeFrom || prev.to !== rangeTo
    prevRangeConfig.current = { mode: range.mode, from: rangeFrom, to: rangeTo }

    if (!hadDated.current && hasDated) {
      hadDated.current = true
      if (!userMoved.current) {
        setAnchor(range.home.day)
        if (rolling) setRoll(initialRollFor(range.home.day, range.home.label === 'Latest'))
        return
      }
    } else if (hasDated) {
      hadDated.current = true
    }

    if (modeChanged || customChanged) {
      const outOfBounds = (range.min !== null && anchor < range.min) || (range.max !== null && anchor > range.max)
      if (outOfBounds) {
        const target = modeChanged ? range.home.day : clampDay(anchor, range.min, range.max)
        setAnchor(target)
        if (rolling) setRoll(initialRollFor(target, range.home.label === 'Latest' && target === range.max))
      } else if (rolling && (range.min !== null || range.max !== null)) {
        setRoll((r) => (r === null ? r : fit(r)))
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDated, range.mode, range.min, range.max, range.home.day, range.home.label, rangeFrom, rangeTo, rolling])
  const fallbackRoll: Roll | null = rolling ? { first: weekDays(shownAnchor, sundayFirst)[0], count: ROLL_WEEKS, pin: null } : null
  const live = rolling ? fit(roll ?? fallbackRoll!) : null
  const [rollBounds, setRollBounds] = useState(() => {
    const top = live === null ? ends.first : (live.pin ?? live.first)
    return { atStart: top <= ends.first, atEnd: top >= ends.last }
  })
  const gridRef = useRef<HTMLDivElement>(null)
  /** The page's scroller while Rolling shows (`pageScroller`). */
  const scrollerRef = useRef<HTMLElement | null>(null)
  /** The latest scroll handler: the page scroller's listener calls it, so it reads this render's window. */
  const onScrollRef = useRef<() => void>(() => undefined)
  /** The week row that keeps its place over a window change (YAZ-5588): its key and its top's distance below the grid's top. */
  const hold = useRef<{ week: DayKey; at: number } | null>(null)
  /** Tracks scrollTop set programmatically by `useLayoutEffect` so synthetic scroll events do not mark `userMoved`. */
  const programmaticScrollTop = useRef<number | null>(null)
  const [expanded, setExpanded] = useState<DayKey | null>(null)
  const [trayAll, setTrayAll] = useState(false)
  /** Contextual Month/Year Jump Picker popover (YAZ-6754). */
  const [jumpOpen, setJumpOpen] = useState(false)
  const titleRef = useRef<HTMLButtonElement>(null)
  const populatedMonths = useMemo(() => populatedMonthsOf(committed.days.keys(), committed.multi), [committed])
  /** A whole-card drag: `from` is the day it left (no write on a drop there), `base` the day a drop's shift counts from (YAZ-4858). */
  const [drag, setDrag] = useState<{ path: string; row: Row; from: DayKey | null; base: DayKey | null } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  /** The card's right-click menu (YAZ-4547 D24), as the board's. */
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; title: string; day: DayKey | null; locked: boolean } | null>(null)
  /** The read-only cards (YAZ-5587): a vault-locked card still drags and resizes, and its drop asks first; a lock only when the page is not locked too. */
  const itemLock = useItemLock(readOnly)
  /** The day names' right-click (YAZ-4864 round 3): "Header row ›" with the style panel, in place of the page's greyed-out Cut / Copy / Paste. Before the no-date-column return: a hook. */
  const [headMenu, setHeadMenu] = useState<{ x: number; y: number } | null>(null)
  const headFlyout = useFlyout<string>()
  /** An edge drag (YAZ-4858): the card, the edge, its days when it began, and the day the pointer is on now. */
  const [resize, setResize] = useState<{ path: string; edge: 'start' | 'end'; start: DayKey; end: DayKey; day: DayKey } | null>(null)
  /** The message an edge drag shows with no End date column (YAZ-4858 item 4): at that card; `choosing` shows the picker. */
  const [endAsk, setEndAsk] = useState<{ anchor: HTMLElement; choosing: boolean } | null>(null)
  /** The window listeners of an edge drag in progress, taken off on unmount too. */
  const stopResize = useRef<(() => void) | null>(null)
  useEffect(() => () => stopResize.current?.(), [])
  /** A release after an edge drag clicks the card; that click opens nothing. */
  const resized = useRef(false)
  const preview = useMemo<SpanPreview | null>(() => (resize === null ? null : { path: resize.path, ...stretched(resize, resize.edge, resize.day) }), [resize])
  const { days, multi, undated } = useMemo(
    () => (preview === null ? committed : bucketByDay(rows, dateKey, endKey, preview)),
    [committed, rows, dateKey, endKey, preview],
  )
  // While weekends hide, a bar over a Saturday and Sunday alone has no shown day: it is a one-day card on its start,
  // which `weekendHomes` takes to the Friday (or the Monday) as any weekend card.
  const { singles, bars } = useMemo(() => {
    if (!hideWeekends || !multi.some(weekendOnly)) return { singles: days, bars: multi }
    const singles = new Map(days)
    for (const span of multi) if (weekendOnly(span)) singles.set(span.start, [...(singles.get(span.start) ?? []), span.row])
    return { singles, bars: multi.filter((span) => !weekendOnly(span)) }
  }, [days, multi, hideWeekends])
  // The card's lines (YAZ-4857): the view's shown columns in the board's layout (`cardLines`), less the date columns the
  // card sits on; the name's line holds the time and the weekend mark. Once per view or records change.
  const lines = useMemo(() => {
    const dates = new Set([dateKey, endKey].filter((k) => k !== null).map((k) => `note.${k}`))
    const keys = propertyKeys(def, view, records, pageColumnKeys(settings)).filter((k) => !dates.has(canonicalKey(k)))
    const all = cardLines(keys, view)
    return all.some((line) => line.some((k) => canonicalKey(k) === 'file.name')) ? all : [['file.name'], ...all]
  }, [def, view, records, settings, dateKey, endKey])
  // The grid with its weekends; `weeks` is what shows.
  const rollFirst = live?.first ?? null
  const rollCount = live?.count ?? ROLL_WEEKS
  const allWeeks = useMemo(
    () =>
      scale === 'week'
        ? [weekDays(shownAnchor, sundayFirst)]
        : scale === 'rolling'
          ? Array.from({ length: rollCount }, (_, w) => weekDays(addDays(rollFirst ?? weekDays(shownAnchor, sundayFirst)[0], 7 * w), sundayFirst))
          : monthWeeks(month.y, month.m, sundayFirst),
    [scale, shownAnchor, month.y, month.m, sundayFirst, rollFirst, rollCount],
  )
  const weeks = useMemo(() => (hideWeekends ? allWeeks.map(withoutWeekends) : allWeeks), [allWeeks, hideWeekends])
  // Each week row's bars and lanes (YAZ-4858), once per rows or page change. With a sort the bars follow it, as the
  // one-day cards do (YAZ-5603): the rows come in the view's sort.
  const sorted = (view.sort?.length ?? 0) > 0
  const layouts = useMemo(() => weeks.map((week) => layoutWeek(week, bars, sorted)), [weeks, bars, sorted])
  // Each day on screen in its order, the timed cards first in time order (D22), in Month and in Week alike, so the
  // page window steps exactly as the days show. While weekends hide (YAZ-4595 S33) a weekday also takes the cards of
  // the weekend days that go to it (`weekendHomes`, YAZ-4635 P3: a Friday its Saturday's then its Sunday's; a Monday
  // the Sunday whose Friday is off the grid), each day in that order. Once per rows or page change, not on each dragover.
  const dayCards = useMemo(() => cardsByDay(allWeeks, weeks, singles, dateKey, hideWeekends), [allWeeks, weeks, singles, dateKey, hideWeekends])
  /**
   * Month's budget per day (D11, YAZ-4858): a week row shows at most `barCap` lanes of bars; a day then shows its
   * one-day cards in the room its shown bars leave, and "+N more" counts the rest, hidden bars too.
   */
  const budgets = useMemo(() => {
    const out = new Map<DayKey, { cards: number; hiddenBars: number }>()
    weeks.forEach((week, w) => {
      const cap = Math.min(layouts[w].lanes, barCap)
      week.forEach((day, c) => {
        let shownBars = 0
        let hiddenBars = 0
        for (const bar of layouts[w].bars) if (bar.col <= c && c < bar.col + bar.cols) bar.lane < cap ? shownBars++ : hiddenBars++
        out.set(day, { cards: Math.max(0, dayCap - shownBars), hiddenBars })
      })
    })
    return out
  }, [weeks, layouts, dayCap, barCap])
  // The page window (YAZ-4547 D24): day by day across the days on screen, a day's bars first (a bar once, on its first
  // day there), then its timed cards (every card, also those behind "+N more"), then "No date". Rolling steps through
  // every populated week between its ends in O(populatedWeeks) (YAZ-5648 #2, YAZ-6751): a step to an undrawn week moves
  // the window there without walking empty years caused by an outlier card.
  const rollWalk = useMemo(() => {
    if (!rolling || dateKey === null) return null
    const endDay = addDays(ends.last, 6)
    const weekStarts = new Set<DayKey>()
    const addWeek = (day: DayKey) => {
      const w = weekDays(day, sundayFirst)[0]
      if (w >= ends.first && w <= ends.last) weekStarts.add(w)
    }
    for (const day of singles.keys()) {
      if (day < ends.first || day > endDay) continue
      addWeek(day)
      // Sunday-first + Hide weekends maps a Sunday card to the Friday in the previous week when that Friday is in span.
      if (hideWeekends && sundayFirst && weekendOf(day) === 'Sun') addWeek(addDays(day, -2))
    }
    for (const span of bars) {
      if (span.end < ends.first || span.start > endDay) continue
      let first = span.start < ends.first ? ends.first : span.start
      if (hideWeekends) {
        const wk = weekendOf(first)
        if (wk !== null) first = addDays(first, wk === 'Sat' ? 2 : 1)
        if (first > span.end || first > endDay) continue
      }
      addWeek(first)
    }
    const all = [...weekStarts].sort().map((w) => weekDays(w, sundayFirst))
    const shown = hideWeekends ? all.map(withoutWeekends) : all
    return dayOrder(shown, shown.map((week) => layoutWeek(week, bars, sorted)), cardsByDay(all, shown, singles, dateKey, hideWeekends))
  }, [rolling, dateKey, ends.first, ends.last, sundayFirst, hideWeekends, bars, sorted, singles])
  const { windowOrder, dayOfCard } = useMemo(() => {
    if (dateKey === null) return { windowOrder: [], dayOfCard: new Map<string, DayKey>() }
    const walk = rollWalk ?? dayOrder(weeks, layouts, dayCards)
    return { windowOrder: [...walk.order, ...undated], dayOfCard: walk.dayOfCard }
  }, [rollWalk, weeks, layouts, dayCards, undated, dateKey])
  const rootRef = useRef<HTMLDivElement>(null)
  // The mini window's card under a "+N more" (YAZ-3746 13J): that day (or `NO_DATE`, the tray) shows every card while
  // the window is on one of its hidden ones, so ‹ › and the arrow keys show each page highlighted; it folds again when
  // the window moves on or closes. `show` tells each step; the revealed card is in the DOM only after that render, so
  // the effect marks and scrolls it then. A bar in a hidden lane (YAZ-4858) opens the first day of its row.
  const [revealed, setRevealed] = useState<string | null>(null)
  const hiddenHome = (current: string | null): string | null => {
    if (current === null) return null
    if (scale !== 'week') {
      for (const [day, list] of dayCards) if (list.findIndex((r) => r.record.path === current) >= (budgets.get(day)?.cards ?? dayCap)) return day
      let hidden: DayKey | null = null
      for (const [w, layout] of layouts.entries())
        for (const bar of layout.bars) {
          if (bar.span.row.record.path !== current) continue
          if (bar.lane < barCap) return null
          hidden ??= weeks[w][bar.col]
        }
      if (hidden !== null) return hidden
    }
    return undated.findIndex((r) => r.record.path === current) >= TRAY_CARDS ? NO_DATE : null
  }
  /** A ‹ › step to a card in a Rolling week not drawn now (YAZ-5648 #2): the window jumps to its week, then the step shows again. */
  const showAfterRoll = useRef(false)
  usePageWindowItems(windowLink, windowOrder, rootRef, (current) => {
    const day = current === null || !rolling || live === null ? undefined : dayOfCard.get(current)
    if (day !== undefined && (day < live!.first || day >= addDays(live!.first, 7 * live!.count))) {
      showAfterRoll.current = true
      rollTo(day)
      return
    }
    setRevealed(hiddenHome(current))
  })
  useEffect(() => {
    if (revealed !== null) windowLink?.show()
  }, [revealed, windowLink])
  useEffect(() => {
    if (!showAfterRoll.current) return
    showAfterRoll.current = false
    windowLink?.show()
  }, [rollFirst, rollCount, windowLink])

  /**
   * Rolling's place rule (YAZ-5588), after each window change and before the paint: a jump scrolls the PAGE so its week
   * is at the top (under the sticky bar and day names); a load at an end puts the held week back where it was, so weeks
   * added above do not move what you look at. The browser's own scroll anchoring is off there (views.css), so only this
   * moves it.
   */
  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!rolling || grid === null || roll === null) return
    const scroller = pageScroller(grid)
    const rowTop = (week: DayKey) => grid.querySelector<HTMLElement>(`[data-week="${week}"]`)?.getBoundingClientRect().top
    if (roll.pin !== null) {
      const at = rowTop(roll.pin)
      if (at !== undefined) {
        const tb = toolbarHeight.current || (rootRef.current === null ? 0 : (toolbarOf(rootRef.current)?.getBoundingClientRect().height ?? 0))
        scroller.scrollTop += at - stuckLine(grid, scroller, tb)
        programmaticScrollTop.current = scroller.scrollTop
      }
      hold.current = null
      return
    }
    const kept = hold.current
    hold.current = null
    const at = kept === null ? undefined : rowTop(kept.week)
    if (kept !== null && at !== undefined) {
      scroller.scrollTop += at - viewOf(scroller).top - kept.at
      programmaticScrollTop.current = scroller.scrollTop
    }
  }, [rolling, roll])
  // Sync Rolling boundary state after jumps, window shifts, or range expansions (only updates React state on boundary crossing).
  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!rolling || grid === null || rollFirst === null) return
    const line = headOf(grid)?.getBoundingClientRect().bottom ?? grid.getBoundingClientRect().top
    const domRows = [...grid.querySelectorAll<HTMLElement>('[data-week]')].map((row) => ({ week: row.dataset.week!, box: row.getBoundingClientRect() }))
    const top = domRows.find((r) => r.box.bottom > line)?.week ?? roll?.pin ?? rollFirst
    const atStart = top <= ends.first
    const atEnd = top >= ends.last
    setRollBounds((prev) => (prev.atStart === atStart && prev.atEnd === atEnd ? prev : { atStart, atEnd }))
  }, [rolling, rollFirst, rollCount, roll, ends.first, ends.last])
  // Rolling listens to the page's scroll (YAZ-5588 round 3): it has no scroller of its own.
  const noDate = dateKey === null
  useEffect(() => {
    const grid = gridRef.current
    if (!rolling || grid === null) return
    const scroller = pageScroller(grid)
    scrollerRef.current = scroller
    const target: EventTarget = isDocument(scroller) ? window : scroller
    const onScroll = () => onScrollRef.current()
    target.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      target.removeEventListener('scroll', onScroll)
      scrollerRef.current = null
    }
  }, [rolling, noDate])
  /**
   * The view's toolbar sticks at the page's top while Rolling shows (YAZ-5609, views.css), so sort, filter and the
   * settings stay in reach deep in it: the month bar sticks under it, at its height (`--cal-top`), and the day names under that.
   */
  const toolbarHeight = useRef(0)
  useEffect(() => {
    const root = rootRef.current
    const bar = root === null ? null : toolbarOf(root)
    if (!rolling || root === null || bar === null) return
    const measure = () => {
      toolbarHeight.current = bar.getBoundingClientRect().height
      root.style.setProperty('--cal-top', `${toolbarHeight.current}px`)
    }
    measure()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(bar)
    return () => {
      watch?.disconnect()
      toolbarHeight.current = 0
      root.style.removeProperty('--cal-top')
    }
  }, [rolling, noDate])
  /**
   * A drag held near the top or the bottom scrolls the page in Rolling (YAZ-5588), the table's drag scroll
   * (`edgeScroller`): the top end is just under the sticky day names, the bottom end the window's; the scroll loads more weeks.
   */
  const rollEdges = useMemo(
    () =>
      edgeScroller(
        () => scrollerRef.current,
        undefined,
        'y',
        () => {
          const grid = gridRef.current
          const scroller = scrollerRef.current
          const head = grid === null ? null : headOf(grid)
          return scroller === null || head === null ? null : { start: head.getBoundingClientRect().bottom, end: viewOf(scroller).bottom }
        },
      ),
    [],
  )
  useEffect(() => () => rollEdges.stop(), [rollEdges])
  /** The latest ‹ › step: a hold over a button calls it, so it reads this render's place. */
  const stepRef = useRef<(by: number) => void>(() => undefined)
  /**
   * A drag or a stretch held over ‹ or › (YAZ-5604 item 13): after `STEP_HOLD_MS` the month or the week turns that way,
   * and again each `STEP_HOLD_MS` while it stays; `hold(null)` (off the button, the drop, the release) stops it.
   */
  const stepHold = useMemo(() => {
    let by: number | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const hold = (next: number | null) => {
      if (next === by) return
      clearTimeout(timer)
      by = next
      if (next === null) return
      const tick = () => {
        stepRef.current(next)
        timer = setTimeout(tick, STEP_HOLD_MS)
      }
      timer = setTimeout(tick, STEP_HOLD_MS)
    }
    return { hold }
  }, [])
  useEffect(() => () => stepHold.hold(null), [stepHold])

  const clear = () => {
    setDrag(null)
    setOver(null)
    rollEdges.stop()
    stepHold.hold(null)
  }
  // Esc cancels a drag, as on the board (`useGroupDrag`). A drag whose card left Rolling's window has no dragend of its
  // own (YAZ-5588): the document's ends it.
  useEffect(() => {
    if (drag === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clear()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('dragend', clear)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('dragend', clear)
    }
  }, [drag])

  const headBase = useFolderHeaderRow()

  if (dateKey === null)
    return (
      <div className="view-cal__hint">
        <p>{unitText('Calendar views place pages on a date. Add a Date column in Properties, or give a page a date such as 2026-12-03.')}</p>
      </div>
    )

  const isWeek = scale === 'week'
  /** Rolling's jump (YAZ-5588): a new window with `day`'s week at the top; the title names `anchorDay` (or that week's 4th day). */
  const rollTo = (day: DayKey, anchorDay?: DayKey) => {
    // Never past its ends (YAZ-5609, YAZ-6751, YAZ-6769): clamp both the pinned week and the header's anchor into Rolling's span.
    const week = weekDays(day, sundayFirst)[0]
    const pin = week < ends.first ? ends.first : week > ends.last ? ends.last : week
    const endDay = addDays(ends.last, 6)
    const validAnchor = anchorDay !== undefined && anchorDay >= ends.first && anchorDay <= endDay ? anchorDay : addDays(pin, 3)
    setAnchor(validAnchor)
    // `ROLL_LEAD` weeks above it drawn too.
    setRoll(fit({ first: addDays(pin, -7 * ROLL_LEAD), count: live?.count ?? ROLL_WEEKS, pin }))
  }
  const canBack = rolling ? !rollBounds.atStart : canStepPeriod(scale, shownAnchor, range.min, range.max, -1, sundayFirst)
  const canOn = rolling ? !rollBounds.atEnd : canStepPeriod(scale, shownAnchor, range.min, range.max, 1, sundayFirst)
  /** Jump cleanly to `day` in Month, Week, or Rolling (also reusable by Jump Picker, YAZ-6751). */
  const jumpTo = (day: DayKey, anchorDay?: DayKey) => {
    userMoved.current = true
    if (rolling) {
      rollTo(day, anchorDay)
      return
    }
    setAnchor(clampDay(anchorDay ?? day, range.min, range.max))
  }
  // Rolling's ‹ › step a week from the week at the top; Month/Week clamp inside [min, max].
  const step = (by: number) => {
    if (by < 0 ? !canBack : !canOn) return
    userMoved.current = true
    if (rolling) {
      rollTo(addDays(topWeek() ?? shownAnchor, 7 * by))
      return
    }
    setAnchor((a) => {
      const base = range.min !== null || range.max !== null ? clampDay(a, range.min, range.max) : a
      const next = isWeek ? addDays(base, 7 * by) : monthStart(base, by)
      return clampDay(next, range.min, range.max)
    })
  }
  const goHome = () => jumpTo(range.home.label === 'Latest' && range.max !== null ? monthStart(range.max, 0) : range.home.day, range.home.day)
  stepRef.current = step
  const unit = isWeek || rolling ? 'week' : 'month'
  // Tell months apart (YAZ-5608): Rolling's shade (On unless the view says Off) and the "Between months" line (Off unless set).
  const monthShade = view.monthShade !== false
  const monthLine = monthLineOf(view) > 0
  const title = isWeek ? weekLabel(weeks[0]) : `${MONTHS[month.m]} ${month.y}`
  // The "No date" tray shows every card by its "+N more", or while the mini window is on a hidden one (13J).
  const trayOpen = trayAll || revealed === NO_DATE
  /** The other date columns, for the message's End date picker (YAZ-4858). */
  const endChoices = dateColumns.filter((k) => canonicalKey(k) !== `note.${dateKey}`)

  /** Rolling's week rows in the DOM and their boxes, top to bottom. */
  const rollRows = (): { week: DayKey; box: DOMRect }[] =>
    [...(gridRef.current?.querySelectorAll<HTMLElement>('[data-week]') ?? [])].map((row) => ({ week: row.dataset.week!, box: row.getBoundingClientRect() }))
  /** The bottom of Rolling's day names in screen px: stuck under the bar, or where they sit while the calendar's top shows. */
  const headLine = (grid: HTMLElement): number => headOf(grid)?.getBoundingClientRect().bottom ?? grid.getBoundingClientRect().top
  /** The first day of the week row at Rolling's top: the first one whose bottom is below the sticky day names. */
  const topWeek = (): DayKey | null => {
    const grid = gridRef.current
    if (grid === null) return null
    const line = headLine(grid)
    return rollRows().find((r) => r.box.bottom > line)?.week ?? null
  }
  /**
   * Rolling's page scroll (YAZ-5588): the title names the month of the week at the top (its 4th day, the month most of
   * it is in). Near an end (its last 2 rows in view) `ROLL_STEP` weeks load there and as many go at the other end, the
   * top week held. Only while the calendar's own edge there is out of view (under the day names, or below the window):
   * once the page shows the calendar's top or bottom, nothing loads, so the title and tabs above and the "No date" tray,
   * Other files and Comments below stay in reach.
   */
  const onRollScroll = () => {
    const grid = gridRef.current
    const scroller = scrollerRef.current
    if (!rolling || grid === null || scroller === null || live === null) return
    const isProgrammatic = programmaticScrollTop.current !== null && Math.abs(scroller.scrollTop - programmaticScrollTop.current) < 1
    programmaticScrollTop.current = null
    if (!isProgrammatic) userMoved.current = true
    const view = viewOf(scroller)
    const line = headLine(grid)
    const rows = rollRows()
    const seen = rows.filter((r) => r.box.bottom > line && r.box.top < view.bottom)
    if (seen.length === 0) return
    const top = seen[0].week
    const atStart = top <= ends.first
    const atEnd = top >= ends.last
    setRollBounds((prev) => (prev.atStart === atStart && prev.atEnd === atEnd ? prev : { atStart, atEnd }))
    // The title names the month that fills most of what shows (YAZ-5608): each shown day counts its row's height on
    // screen. The anchor is that month's first day in view, so Month opens on that month and Week on that week (YAZ-5609).
    const share = new Map<string, number>()
    for (const r of seen) {
      const part = Math.min(r.box.bottom, view.bottom) - Math.max(r.box.top, line)
      for (const d of weekDays(r.week, sundayFirst)) if (!hideWeekends || weekendOf(d) === null) share.set(d.slice(0, 7), (share.get(d.slice(0, 7)) ?? 0) + part)
    }
    let most = ''
    for (const [m, part] of share) if (most === '' || part > share.get(most)!) most = m
    if (most !== shownAnchor.slice(0, 7)) setAnchor(seen.flatMap((r) => weekDays(r.week, sundayFirst)).find((d) => d.startsWith(most))!)
    const firstSeen = rows.indexOf(seen[0])
    const lastSeen = rows.indexOf(seen[seen.length - 1])
    const above = firstSeen <= 1 && rows[0].box.top < line - 0.5
    const below = lastSeen >= rows.length - 2 && rows[rows.length - 1].box.bottom > view.bottom + 0.5
    // Room for every row in view and a step at each end, so a load at one end never shows the other.
    const count = Math.max(live.count, seen.length + 2 * ROLL_STEP)
    const by = above ? -ROLL_STEP : below ? ROLL_STEP : 0
    // At an end (YAZ-5609) nothing more loads: the page scrolls on to the title above or the tray below.
    const next = fit({ first: addDays(live.first, 7 * by), count, pin: null })
    if (next.first === live.first && next.count === live.count) return
    hold.current = { week: seen[0].week, at: seen[0].box.top - view.top }
    setRoll(next)
  }
  onScrollRef.current = onRollScroll

  /** The click rule (YAZ-5582, the Board's too): plain → "Clicking a card opens", ⌘ → a background tab, ⌥ → the right panel, ⇧⌘ → a new window, ⇧ / ⌃ → nothing. */
  const open = (e: ReactMouseEvent, path: string) => {
    if (resized.current) return
    clickCard(e, path, clickOpens, { onOpenFileRight, onOpenFileBackground, onOpenWindow })
  }

  /**
   * A whole-card drop (YAZ-4858): a card with an end moves both its dates by the days from `base` to the drop day, and
   * "No date" clears both; any other card writes the day as before (`onMoveToDay`, D4).
   */
  const moveCard = (d: NonNullable<typeof drag>, day: DayKey | null) => {
    const end = endKey === null || onMoveSpan === undefined ? null : dayOf(d.row.record.properties[endKey])
    if (end === null) return onMoveToDay(d.path, day)
    if (day === null) return onMoveSpan!(d.path, { start: null, end: null })
    const start = dayOf(d.row.record.properties[dateKey])
    const by = daysBetween(d.base ?? day, day)
    onMoveSpan!(d.path, { ...(start === null ? {} : { start: addDays(start, by) }), end: addDays(end, by) })
  }

  const target = (day: DayKey | null) => {
    const id = day ?? NO_DATE
    return {
      onDragOver: (e: ReactDragEvent) => {
        if (drag === null || drag.from === day) return
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        if (over !== id) setOver(id)
      },
      onDragLeave: (e: ReactDragEvent) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        if (over === id) setOver(null)
      },
      onDrop: (e: ReactDragEvent) => {
        e.preventDefault()
        const d = drag
        clear()
        if (d !== null && d.from !== day) moveCard(d, day)
      },
    }
  }

  /** ‹ or › under a card drag (YAZ-5604 item 13): in Month and Week the hold turns the page; Rolling scrolls at its edges instead. Disabled arrows do not step (YAZ-6751). */
  const stepTarget = (by: number, disabled: boolean) =>
    drag === null || rolling || disabled
      ? {}
      : {
          onDragOver: () => stepHold.hold(by),
          onDragLeave: () => stepHold.hold(null),
        }

  /** The shown day at a point (YAZ-4858): a day cell of this calendar, or the part of a bar there. */
  const dayAt = (x: number, y: number, el = document.elementFromPoint(x, y)): DayKey | null => {
    if (el === null || rootRef.current?.contains(el) !== true) return null
    const cell = el.closest<HTMLElement>('[data-day]')
    if (cell !== null) return cell.dataset.day ?? null
    const bar = el.closest<HTMLElement>('[data-bar-days]')
    return bar === null ? null : dayInBar(bar, x)
  }

  /**
   * An edge's press (YAZ-4858): the table's column resize feel (`TableView` `startResize`) — the left button only, the
   * window's moves and release, the resize cursor held — snapped to the day under the pointer. The card shows its new
   * days as it goes; the release writes once; Escape stops and writes nothing. The press never starts the card's own
   * drag. With no End date column, the press shows the message instead.
   */
  const startEdge = (row: Row, edge: 'start' | 'end') => (e: ReactMouseEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const card = e.currentTarget.closest<HTMLElement>('.view-cal__card')
    if (endKey === null || onMoveSpan === undefined) {
      if (card !== null) setEndAsk({ anchor: card, choosing: false })
      return
    }
    const props = row.record.properties
    const span = spanOf(props, dateKey, endKey)
    if (span === null) return
    const path = row.record.path
    let at: DayKey = edge === 'start' ? span.start : span.end
    setResize({ path, edge, ...span, day: at })
    // Where the pointer is: a scroll under a still pointer (Rolling's edge scroll, a wheel) hit-tests there again.
    let point: { x: number; y: number } | null = null
    /** The day under the pointer; over ‹ or › in Month and Week, the hold that turns the month or the week (YAZ-5604 item 13). */
    const track = () => {
      if (point === null) return
      const el = document.elementFromPoint(point.x, point.y)
      stepHold.hold(rolling || el === null || rootRef.current?.contains(el) !== true ? null : stepAt(el))
      const day = dayAt(point.x, point.y, el)
      if (day === null || day === at) return
      at = day
      setResize((r) => (r === null ? r : { ...r, day }))
    }
    const move = (ev: MouseEvent) => {
      point = { x: ev.clientX, y: ev.clientY }
      // Near Rolling's top or bottom the page scrolls, as for a card drag (YAZ-5604 item 4).
      if (rolling) rollEdges.at(ev.clientY)
      track()
    }
    const finish = (write: boolean) => {
      stopResize.current?.()
      setResize(null)
      // The release's click on the card opens nothing (the click comes in this task, before any timer).
      resized.current = true
      setTimeout(() => (resized.current = false), 0)
      if (!write) return
      const next = stretched(span, edge, at)
      const start = dayOf(props[dateKey])
      const end = dayOf(props[endKey])
      // Only the dates that change: a one-day card with no end keeps none.
      const out: { start?: DayKey; end?: DayKey } = {}
      if (next.start !== start) out.start = next.start
      if (next.end !== end && !(next.end === next.start && end === null)) out.end = next.end
      if (out.start !== undefined || out.end !== undefined) onMoveSpan(path, out)
    }
    const up = () => finish(true)
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      finish(false)
    }
    stopResize.current = () => {
      stopResize.current = null
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', track, true)
      rollEdges.stop()
      stepHold.hold(null)
      holdFrames(false)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', track, true)
    holdFrames(true)
  }

  /**
   * One card: a one-day card on `from` (null in the tray), or a bar (`place`, YAZ-4858) over `place.days` of its row.
   * Both have the same lines; a dated card has an edge at each end its row does not cut.
   */
  const card = (row: Row, from: DayKey | null, place?: { bar: BarPlace; days: readonly DayKey[] }) => {
    const path = row.record.path
    // A card nothing here opens (a page's own switch) does not move; a vault-locked one does, and its write asks first (YAZ-5587).
    const locked = itemLock.fixed(path)
    const time = from === null && place === undefined ? null : timeOf(row.record.properties[dateKey])
    // A weekend page on its Friday or Monday (YAZ-4595 S33, YAZ-4635 P3) says its day. A drop on that day moves it there (YAZ-5604 item 2).
    const real = from === null ? null : dayOf(row.record.properties[dateKey]) ?? (endKey === null ? null : dayOf(row.record.properties[endKey]))
    const weekend = real === null || real === from ? null : weekendOf(real)
    // A card is small (YAZ-4857 item 3): an empty value is left out, and so is a line with nothing left on it.
    const shown = lines.flatMap((line) => {
      const items = line.filter((k) => canonicalKey(k) === 'file.name' || !isEmpty(row.values[k]))
      return items.length === 0 ? [] : [items]
    })
    const bar = place?.bar
    const item = (key: string) =>
      canonicalKey(key) === 'file.name' ? (
        // Clip shows the full title on a hover (D23); a wrapped title is all there. A bar's hover is the bar's own: its title and days.
        <span key={key} className="view-cal__card-title" title={wrap || bar !== undefined ? undefined : row.record.title}>
          {/* A subfolder's row (YAZ-4579 D32) wears the folder icon here too, unless the view's "Folder icon" is off (YAZ-4848). */}
          {isFolderRow(row.record) && folderIcons && <FolderIcon size={12} className="view-folder-row__icon" />}
          {/* "Cross out when" (YAZ-4864) strikes the whole card's text (`view-cal__card--crossed`): the icon stays as it is. */}
          <span className="view-cal__card-name"><ItemName mark={itemLock.mark(path)}>{row.record.title}</ItemName></span>
        </span>
      ) : (
        <CardProp key={key} def={def} view={view} row={row} field={key} resolve={resolve} />
      )
    // The edges (YAZ-4858): a dated card's two ends; a bar's ends where its row does not cut it. None on a read-only page.
    const edges = !locked && (from !== null || bar !== undefined)
    // Wrap (D23) wraps a bar's title too (YAZ-5600): its lane is an `auto` row, so it grows and the days' cards move down.
    const className = `view-cal__card${wrap ? ' view-cal__card--wrap' : ''}${bar === undefined ? '' : ` view-cal__bar${bar.cutStart ? ' view-cal__bar--cut-start' : ''}${bar.cutEnd ? ' view-cal__bar--cut-end' : ''}`}${drag?.path === path ? ' view-cal__card--drag' : ''}${resize?.path === path ? ' view-cal__card--resize' : ''}${row.crossed === true ? ' view-cal__card--crossed' : ''}${currentItemClass(windowLink, path)}`
    const inlineCardStyle = cardStyleInline(row.record.properties)
    const props = {
      className,
      tabIndex: 0,
      // The page's `color`, `text_color` and `weight` dress the card (YAZ-4906, YAZ-6750, views.css); a crossed-out card keeps them.
      ...cardStyleAttrs(row.record.properties),
      ...(inlineCardStyle !== undefined ? { style: inlineCardStyle } : {}),
      ...(!locked && {
        draggable: true,
        onDragStart: (e: ReactDragEvent<HTMLElement>) => {
          e.dataTransfer?.setData('text/plain', path)
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
          // A bar's drop shifts by the days from the day it was taken on (YAZ-4858); a card's from its own day. A card
          // leaves its real day, not the day it shows on: a Saturday card on its Friday drops on that Friday (YAZ-5604 item 2).
          const grabbed = place === undefined ? real : dayInBar(e.currentTarget, e.clientX)
          setDrag({ path, row, from: grabbed, base: place === undefined ? real : grabbed })
        },
        onDragEnd: clear,
      }),
      ...hover.itemProps(path),
      onClick: (e: ReactMouseEvent) => open(e, path),
      onContextMenu: (e: ReactMouseEvent) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY, path, title: row.record.title, day: from ?? place?.days[0] ?? null, locked })
      },
      onKeyDown: (e: ReactKeyboardEvent) => {
        if (e.target !== e.currentTarget || e.key !== 'Enter') return
        e.preventDefault()
        // The table's Enter keys (YAZ-4605 D56): this tab, ⌘ a background tab, ⌥ the right panel, ⇧ the mini window.
        openByKey(e, path, { onOpenFile, onOpenFileRight, onOpenFileBackground, onOpenWindow })
      },
    }
    const body = (
      <>
        {edges && bar?.cutStart !== true && <span className="view-cal__edge view-cal__edge--start" aria-hidden onMouseDown={startEdge(row, 'start')} onClick={(e) => e.stopPropagation()} />}
        {shown.map((line) => {
          const head = line.some((k) => canonicalKey(k) === 'file.name')
          return (
            <Fragment key={line[0]}>
              <CardLine
                line={line}
                item={item}
                className={head ? ' view-cal__card-head' : ''}
                lead={
                  head && (
                    <>
                      {time !== null && <span className="view-cal__time">{time}</span>}
                      {weekend !== null && (
                        <span className="view-cal__weekend" title={dayLabel(real!)}>
                          {weekend}
                        </span>
                      )}
                    </>
                  )
                }
              />
              {head && moveError?.path === path && (
                <span className="view-table__chip view-table__chip--error view-drag__error" role="alert" title={moveError.message}>
                  Move failed
                </span>
              )}
            </Fragment>
          )
        })}
        {edges && bar?.cutEnd !== true && <span className="view-cal__edge view-cal__edge--end" aria-hidden onMouseDown={startEdge(row, 'end')} onClick={(e) => e.stopPropagation()} />}
      </>
    )
    if (place === undefined)
      return (
        <li key={path} {...props}>
          {body}
        </li>
      )
    // A bar is a grid item of its week row, over its columns, in its lane (the first rows after the day heads). A drop
    // on it is a drop on the day under the pointer.
    const at = (e: ReactDragEvent<HTMLElement>) => dayInBar(e.currentTarget, e.clientX)
    return (
      <div
        key={`${path}@${place.days[0]}`}
        {...props}
        style={{ ...inlineCardStyle, gridColumn: `${place.bar.col + 1} / span ${place.bar.cols}`, gridRow: place.bar.lane + 2 } as CSSProperties}
        data-bar-days={place.days.join(' ')}
        // Its hover says its days (YAZ-5604 item 8): the whole span on each piece, "Nov 12 – Nov 15 · 4 days".
        title={`${row.record.title} · ${spanDays(place.bar.span.start, place.bar.span.end)}`}
        onDragOver={(e) => target(at(e)).onDragOver(e)}
        onDrop={(e) => target(at(e)).onDrop(e)}
      >
        {body}
      </div>
    )
  }

  /**
   * The card menu's groups: the page items, then "Card style ›" (YAZ-4906) when the pane writes styles and the page is
   * not read-only. The panel's ✓ marks are the card's style NOW (the rows, optimistic), so a strength after a colour
   * keeps that colour.
   */
  const menuItems = (m: NonNullable<typeof menu>) => {
    const items = cardMenuItems(pageDoors, m.path, () => setMenu(null), m.day === null || onNewOnDay === undefined ? undefined : { label: unitText('New page on this day'), run: () => onNewOnDay(m.day!) })
    if (onStyle === undefined || m.locked) return items
    const properties = rows.find((r) => r.record.path === m.path)?.record.properties ?? {}
    return { ...items, extra: [...(items.extra ?? []), <CardStyleFlyout key="style" properties={properties} onPick={(writes) => onStyle(m.path, writes)} />] }
  }
  const shownHead = shownHeaderRow(view, headBase)
  /** ⌘Z / ⇧⌘Z on a card (YAZ-4906): the page's value history, as the table reads them; a field keeps its own keys. */
  const onUndoKey = (e: ReactKeyboardEvent) => {
    if (history === undefined || e.key.toLowerCase() !== 'z' || !e.metaKey || e.altKey || e.ctrlKey) return
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]') !== null) return
    if (e.shiftKey ? history.redo() : history.undo()) e.preventDefault()
  }
  const cardColor = calendarCardColorOf(view)
  return (
    <div
      ref={rootRef}
      className={`view-cal${rolling ? ' view-cal--rolling' : ''}${resize === null ? '' : ' view-cal--resizing'}`}
      data-card-style={calendarCardStyleOf(view)}
      style={cardColor === null ? undefined : (calendarCardColorVars(cardColor) as CSSProperties)}
      onKeyDown={onUndoKey}
    >
      <div className="view-cal__nav">
        {/* The title alone at the left, the controls at the right (YAZ-3746 13M): clickable title opens the Jump Picker (YAZ-6754). */}
        <h3 className="view-cal__month">
          <button
            ref={titleRef}
            type="button"
            className="view-cal__month-btn"
            aria-haspopup="dialog"
            aria-expanded={jumpOpen}
            title="Jump to month"
            onClick={() => setJumpOpen((open) => !open)}
          >
            <span>{title}</span>
            <svg className="view-cal__month-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </h3>
        {jumpOpen && (
          <CalendarJumpPopover
            anchor={titleRef.current}
            currentMonth={shownAnchor.slice(0, 7)}
            minDay={range.min ?? (rolling ? ends.first : null)}
            maxDay={range.max ?? (rolling ? addDays(ends.last, 6) : null)}
            populatedMonths={populatedMonths}
            onPickMonth={(ym) => {
              const lower = range.min ?? (rolling ? ends.first : null)
              const upper = range.max ?? (rolling ? addDays(ends.last, 6) : null)
              const target = clampDay(`${ym}-01`, lower, upper)
              jumpTo(target, target)
            }}
            onClose={() => setJumpOpen(false)}
          />
        )}
        {/* A card held over ‹ or › turns the month or the week (YAZ-5604 item 13); a stretch does too (`startEdge`). */}
        <button
          type="button"
          className="view-toolbar__btn"
          aria-label={`Previous ${unit}`}
          title={stepTooltip('prev', unit, !canBack, range.min, range.mode)}
          disabled={!canBack}
          onClick={() => step(-1)}
          data-cal-step={-1}
          {...stepTarget(-1, !canBack)}
        >
          ‹
        </button>
        <button
          type="button"
          className="view-toolbar__btn"
          aria-label={`Next ${unit}`}
          title={stepTooltip('next', unit, !canOn, range.max, range.mode)}
          disabled={!canOn}
          onClick={() => step(1)}
          data-cal-step={1}
          {...stepTarget(1, !canOn)}
        >
          ›
        </button>
        <button type="button" className="view-toolbar__btn view-cal__today" aria-label={range.home.label} onClick={goHome}>
          {range.home.label}
        </button>
        <div className="view-seg view-cal__scale" role="group" aria-label="Calendar scale">
          {CALENDAR_SCALES.map(([value, text]) => (
            <button key={value} type="button" className="view-seg__opt" data-scale={value} aria-pressed={scale === value} onClick={() => scale !== value && onScale(value)}>
              {text}
            </button>
          ))}
        </div>
      </div>
      <div
        ref={gridRef}
        className={`view-cal__grid${isWeek ? ' view-cal__grid--week' : ''}${rolling ? ' view-cal__grid--rolling' : ''}${hideWeekends ? ' view-cal__grid--weekdays' : ''}`}
        role="grid"
        aria-label={title}
        style={gridLines(view)}
        // A drag near Rolling's ends scrolls the page; a drag that leaves the grid stops that.
        onDragOver={rolling && drag !== null ? (e) => rollEdges.at(e.clientY) : undefined}
        onDragLeave={rolling ? (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && rollEdges.stop() : undefined}
      >
        {/* The day names wear the header row's look (YAZ-4864 round 3): the view's `headerRow` over Settings › Tables, as `data-table-header-*` (`table.css`), as the folder table's; a right-click styles it. */}
        <div
          className="view-cal__week"
          role="row"
          {...headerRowAttrs(shownHead)}
          style={headerRowStyle(shownHead)}
          onContextMenu={
            onHeaderRow === undefined
              ? undefined
              : (e) => {
                  e.preventDefault()
                  setHeadMenu({ x: e.clientX, y: e.clientY })
                }
          }
        >
          {/* Hide weekends drops Sat and Sun whichever day starts the week (YAZ-4595 S33, YAZ-4585). */}
          {(hideWeekends ? WORKDAYS : sundayFirst ? SUNDAY_FIRST : WEEKDAYS).map((d) => (
            <span key={d} className="view-cal__weekday" role="columnheader">
              {d}
            </span>
          ))}
        </div>
        {weeks.map((week, w) => {
          const layout = layouts[w]
          // Week shows every lane; Month at most `barCap`, and every lane while one of its days is open (YAZ-4858).
          const open = week.some((day) => expanded === day || revealed === day)
          const lanes = isWeek || open ? layout.lanes : Math.min(layout.lanes, barCap)
          return (
            <div key={week[0]} className="view-cal__week view-cal__week--days" role="row" data-week={rolling ? allWeeks[w][0] : undefined} style={{ gridTemplateRows: `auto${lanes > 0 ? ` repeat(${lanes}, auto)` : ''} 1fr` }}>
              {week.map((day, c) => {
                const list = dayCards.get(day) ?? []
                // Open by its "+N more", or while the mini window is on one of its hidden cards (13J).
                const all = expanded === day || revealed === day
                const budget = budgets.get(day) ?? { cards: dayCap, hiddenBars: 0 }
                // Week shows every card (D22); Month shows the room the day's bars leave of `dayCap`, and "+N more".
                const shown = isWeek || all ? list : list.slice(0, budget.cards)
                const folded = list.length - Math.min(list.length, budget.cards) + budget.hiddenBars
                const more = all ? 0 : folded - (lanes > barCap ? budget.hiddenBars : 0)
                // Rolling has no other month (YAZ-5588): every day is plain; it shades every other month instead (YAZ-5608).
                const inMonth = isWeek || rolling || Number(day.slice(5, 7)) === month.m + 1
                // A month's first shown day says its month, the month in the accent colour, in every scale (YAZ-5608):
                // the 1st, or with Hide weekends the Monday after a weekend 1st (YAZ-5648 #3).
                const first = firstShownOfMonth(day, hideWeekends)
                // "Between months" (YAZ-5608) in Month and Rolling: a stepped line round each month; Month's first row
                // has no week above it on the grid, so no top line there.
                const edge = monthLine && !isWeek ? monthEdges(day, c > 0 ? week[c - 1] : null) : null
                const edgeClass = `${edge?.top === true && (rolling || w > 0) ? ' view-cal__day--month-top' : ''}${edge?.left === true ? ' view-cal__day--month-left' : ''}`
                const shade = rolling && monthShade && shadedMonth(day)
                return (
                  <div
                    key={day}
                    role="gridcell"
                    data-day={day}
                    aria-current={day === today ? 'date' : undefined}
                    className={`view-cal__day${inMonth ? '' : ' view-cal__day--other'}${shade ? ' view-cal__day--shade' : ''}${edgeClass}${day === today ? ' view-cal__day--today' : ''}${over === day ? ' view-cal__day--drop' : ''}`}
                    style={{ gridColumn: c + 1 }}
                    {...target(day)}
                  >
                    <div className="view-cal__day-head">
                      <span className={`view-cal__date${first ? ' view-cal__date--first' : ''}`}>{first ? <><span className="view-cal__date-month">{MONTHS_SHORT[Number(day.slice(5, 7)) - 1]}</span> {Number(day.slice(8))}</> : Number(day.slice(8))}</span>
                      {onNewOnDay !== undefined && (
                        <button type="button" className="view-cal__add" aria-label={unitText(`New page on ${day}`)} title={unitText('New page on this day')} onClick={() => onNewOnDay(day)}>
                          +
                        </button>
                      )}
                    </div>
                    <div className="view-cal__day-body">
                      {shown.length > 0 && <ul className="view-cal__cards">{shown.map((row) => card(row, day))}</ul>}
                      {!isWeek && (all ? folded > 0 : more > 0) && (
                        <button
                          type="button"
                          className="view-cal__more"
                          onClick={() => {
                            setExpanded(all ? null : day)
                            // "Show less" on a day the mini window opened folds it until the window's next step (13J).
                            if (all) setRevealed(null)
                          }}
                        >
                          {/* A narrow day shows "+3" (YAZ-4544): views.css hides the word. */}
                          {all ? 'Show less' : <>+{more}<span className="view-cal__more-word"> more</span></>}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              {layout.bars.filter((bar) => bar.lane < lanes).map((bar) => card(bar.span.row, null, { bar, days: week.slice(bar.col, bar.col + bar.cols) }))}
            </div>
          )
        })}
      </div>
      <section className={`view-cal__tray${over === NO_DATE ? ' view-cal__tray--drop' : ''}`} aria-label="No date" {...target(null)}>
        <h4 className="view-cal__tray-title">
          No date <span className="view-cal__tray-count">{undated.length}</span>
        </h4>
        {undated.length > 0 && <ul className="view-cal__cards view-cal__tray-cards">{(trayOpen ? undated : undated.slice(0, TRAY_CARDS)).map((row) => card(row, null))}</ul>}
        {undated.length > TRAY_CARDS && (
          <button
            type="button"
            className="view-cal__more"
            onClick={() => {
              setTrayAll(!trayOpen)
              if (trayOpen) setRevealed(null)
            }}
          >
            {trayOpen ? 'Show less' : `+${undated.length - TRAY_CARDS} more`}
          </button>
        )}
      </section>
      {menu !== null && (
        <PageContextMenu
          x={menu.x}
          y={menu.y}
          path={menu.path}
          title={menu.title}
          onOpenRight={onOpenFileRight}
          onOpenBackground={onOpenFileBackground}
          onOpenWindow={onOpenWindow}
          onNotice={onNotice}
          onClose={() => setMenu(null)}
          // A dated card's new page goes on its day (13BO CM2), as the day's "+"; an undated one has none.
          {...menuItems(menu)}
        />
      )}
      {headMenu !== null && onHeaderRow !== undefined && (
        <ContextMenuSurface x={headMenu.x} y={headMenu.y} onClose={() => setHeadMenu(null)}>
          <MenuFlyout.Provider value={headFlyout}>
            <div className="ctx-menu__group" role="group">
              <StyleFlyout
                label="Header row"
                shown={shownHead}
                plainLabel="Plain, like any row"
                plainOn={plainHeaderRow(shownHead)}
                onPlain={() => onHeaderRow((v) => toggleHeaderRowPlain(v, headBase))}
                onPick={(part, value) => onHeaderRow((v) => setHeaderRowPart(v, part, value, headBase))}
              />
            </div>
          </MenuFlyout.Provider>
        </ContextMenuSurface>
      )}
      {endAsk !== null && (
        // No End date column (YAZ-4858 item 4): the message at the card, one way on, and nothing written until it is used.
        <Popover label="Stretch a card over days" anchor={endAsk.anchor} onClose={() => setEndAsk(null)} className="view-cal__end-ask">
          <p className="view-cal__end-ask-text">To stretch a card over days, choose an End date column.</p>
          {endChoices.length > 0 ? (
            endAsk.choosing ? (
              <select
                className="view-select"
                aria-label="End date"
                autoFocus
                value=""
                onChange={(e) => {
                  if (e.target.value === '') return
                  onChooseEnd?.(e.target.value)
                  setEndAsk(null)
                }}
              >
                <option value="">Choose a column…</option>
                {endChoices.map((key) => (
                  <option key={key} value={key}>
                    {propertyLabel(def, key)}
                  </option>
                ))}
              </select>
            ) : (
              <button type="button" className="view-menu__action" onClick={() => setEndAsk({ ...endAsk, choosing: true })}>
                Choose End date
              </button>
            )
          ) : (
            onAddEndColumn !== undefined && (
              <button
                type="button"
                className="view-menu__action"
                onClick={() => {
                  onAddEndColumn()
                  setEndAsk(null)
                }}
              >
                Add a date column
              </button>
            )
          )}
        </Popover>
      )}
    </div>
  )
}

export interface CalendarShowByProps {
  def: ViewSet
  view: ViewDef
  viewIndex: number
  /** The folder's date columns (`dateColumns`), worked out once per records change by `ViewsPane` (YAZ-4544). */
  columns: readonly string[]
  onUpdate: Mutate
}

/** "Start date", once "Show by" (D4, YAZ-4858): every date column of the folder, one per calendar tab; in the View tab's Calendar section (YAZ-3746 13AD). */
export function CalendarShowBy({ def, view, viewIndex, columns, onUpdate }: CalendarShowByProps) {
  const current = calendarStartColumn(view, columns)
  if (current === undefined) return null
  const options = columns.includes(current) ? columns : [current, ...columns]
  return (
    <select
      className="view-select"
      aria-label="Start date"
      value={current}
      onChange={(e) =>
        onUpdate((d) => {
          d.views[viewIndex].dateProperty = e.target.value
        })
      }
    >
      {options.map((key) => (
        <option key={key} value={key}>
          {propertyLabel(def, key)}
        </option>
      ))}
    </select>
  )
}

/** "End date" (YAZ-4858): None, or a date column other than the start; one per calendar tab. None deletes the key. */
export function CalendarEndBy({ def, view, viewIndex, columns, onUpdate }: CalendarShowByProps) {
  const start = calendarStartColumn(view, columns)
  const current = typeof view.endDateProperty === 'string' ? view.endDateProperty : ''
  const others = columns.filter((k) => k !== start)
  const options = current === '' || others.includes(current) ? others : [current, ...others]
  return (
    <select
      className="view-select"
      aria-label="End date"
      value={current}
      onChange={(e) =>
        onUpdate((d) => {
          if (e.target.value === '') delete d.views[viewIndex].endDateProperty
          else d.views[viewIndex].endDateProperty = e.target.value
        })
      }
    >
      <option value="">None</option>
      {options.map((key) => (
        <option key={key} value={key}>
          {propertyLabel(def, key)}
        </option>
      ))}
    </select>
  )
}
