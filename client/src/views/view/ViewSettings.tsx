import type { ReactNode } from 'react'
import { useUnit } from '../../vault/unitWord'
import { GROUP_INDENTS, type Mutate, type ViewDef, type ViewSet, groupIndentOf, showsFolderRows, shownGroupLevels } from '../viewSchema'
import { TextField } from './TextField'
import { cardWidth } from './cardWidth'
import { type ColorStrengthValue, calLine, writeColorStrength } from '@shared/types'
import { CALENDAR_CARD_STYLES, CALENDAR_RANGES, CALENDAR_SCALES, calLineColor, calendarCardColorOf, calendarCardStyleOf, calendarRangeModeOf, calendarScaleOf, dayOf, hideWeekendsDefault, hidesWeekends, monthLineColorOf, monthLineOf, monthShadeColorOf } from '../calendar'
import { CalLineControls, CalendarCardColorPicker, MonthShadeColorPicker } from './CalendarLineControls'
import { markerStyleOf } from './ListView'
import { SubfoldersSwitch } from './SubfoldersSwitch'
import { GroupGuideSettings, HeaderRowStyleRow, TableLookSettings } from './TableLookSettings'
import { FromSettings, chooseOwn, useViewDefaults } from '../viewDefaults'
import { ChoiceSeg, RowLabel } from './settingRow'
import { CalendarEndBy, CalendarShowBy } from './CalendarView'

export interface ViewSettingsProps {
  def: ViewSet
  /** The view with Settings filled in (`withDefaults`), what the controls show. */
  view: ViewDef
  /** The view as written: whether a value is its own or from Settings (YAZ-4585). */
  own: ViewDef
  viewIndex: number
  onUpdate: Mutate
  /** A calendar's date columns for "Show by" (`dateColumns`, once in `ViewsPane`, YAZ-4544). */
  dateColumns: readonly string[]
  /** A calendar's "Cross out when" rows (YAZ-4864): the Filter menu's editor on `crossOut`, which `PropertiesMenu` holds the doors for. */
  crossOut?: ReactNode
}

/** Board's width editor accepts finite numbers, then rounds and clamps only its lower bound. */
export const normalizeBoardWidth = (draft: string): string | null => {
  if (draft.trim() === '') return null
  const width = Number(draft)
  return Number.isFinite(width) ? String(Math.max(180, Math.round(width))) : null
}

/** Small / Medium / Large (YAZ-4532 D10), in View › Groups since YAZ-4607 D60. */
const INDENT_STEPS = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']] as const

/**
 * The View tab of the Properties popover (YAZ-4607, D59): how THIS view looks, by section, and only the sections its
 * type reads. Rows (a table's look and Row numbers, then Subfolders — moved here from the ⇅ popover by D60), Groups
 * (Group indent, D60, where the view indents its groups; Show empty groups), then the type's own sections ("Default
 * view" is the folder's, in its ⚙ since YAZ-4909). YAZ-4864 (Yaseen: "sections of the view settings bc there are starting to become a lot of them"): one
 * tab, small headings with a little room above each, the same words in every type — a Board's and a List's own rows
 * are Layout; a calendar's are Dates (Start date, End date), Layout (Opens in, Card titles, Hide weekends, Fold long days), Lines
 * (YAZ-4878) and Cross out (its rules); a Table's are Rows (Row height, Text in cells, Row numbers, Subfolders) and
 * Header row (Column type icons and the row's look, YAZ-4908). Frozen columns and rows live only on the header and row right-clicks, and a
 * calendar's Start date and End date only here, first in Dates (YAZ-3746 13AD: off the toolbar, over C3 and D11). Each row: an icon and label, then a segmented choice, a switch or a quiet select; a Settings ›
 * Folder pages default shows the ↺ reset only once this view has its own value (D34). Page-level settings stay in the
 * page cog (D35).
 */
export function ViewSettings({ def, view, own, viewIndex, onUpdate, dateColumns, crossOut }: ViewSettingsProps) {
  const unit = useUnit()
  const defaults = useViewDefaults()
  const table = view.type === 'table'
  // A calendar's days are its groups (YAZ-4540 D4) and a Board does not indent its groups (YAZ-4544): Table, List
  // and Cards read the indent, once the view is grouped.
  const indents = view.type !== 'calendar' && view.type !== 'board' && shownGroupLevels(view).length > 0
  const emptyGroups = table || view.type === 'board'
  return (
    <div className="view-settings">
      <p className="view-menu__label">Rows</p>
      {table && (
        <>
          <TableLookSettings view={view} own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
          <label className="view-settings-row">
            <RowLabel icon="rowNumbers">Row numbers</RowLabel>
            <input
              type="checkbox"
              aria-label="Row numbers"
              checked={view.rowNumbers !== false}
              onChange={(e) =>
                onUpdate((d) => {
                  // Settings' choice leaves no key behind (YAZ-1513: shown, unless Settings › Folder pages says hidden, YAZ-4585).
                  chooseOwn(d.views[viewIndex], 'rowNumbers', e.target.checked, defaults)
                })
              }
            />
            <FromSettings own={own} viewKey="rowNumbers" viewIndex={viewIndex} onUpdate={onUpdate} />
          </label>
        </>
      )}
      {/* A Table lists its pages or its cards from the day it is made: "+" › Card table (YAZ-5793 D1), not a switch here. */}
      {/* Every view type (YAZ-4579 D30): the one Subfolders switch, in View › Rows since D60. */}
      <SubfoldersSwitch view={view} own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
      {/* YAZ-4848: what a subfolder's row shows beside its title, in every view that shows folder rows. A calendar shows no count. */}
      {showsFolderRows(view) && (
        <>
          <label className="view-settings-row">
            <RowLabel icon="folderIcons">Folder icon</RowLabel>
            <input type="checkbox" role="switch" aria-label="Folder icon" checked={view.folderIcons !== false} onChange={(e) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'folderIcons', e.target.checked, defaults))} />
            <FromSettings own={own} viewKey="folderIcons" viewIndex={viewIndex} onUpdate={onUpdate} />
          </label>
          {view.type !== 'calendar' && (
            <label className="view-settings-row">
              <RowLabel icon="folderCounts">{unit('Pages inside count')}</RowLabel>
              <input type="checkbox" role="switch" aria-label={unit('Pages inside count')} checked={view.folderCounts !== false} onChange={(e) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'folderCounts', e.target.checked, defaults))} />
              <FromSettings own={own} viewKey="folderCounts" viewIndex={viewIndex} onUpdate={onUpdate} />
            </label>
          )}
        </>
      )}
      {/* YAZ-4908: the Table's "Header row" section — the type icons (YAZ-4779) and the row's look (YAZ-4774) as one "Style [Aa ▾]" row (YAZ-4864 round 3). */}
      {table && (
        <>
          <p className="view-menu__label">Header row</p>
          <label className="view-settings-row">
            <RowLabel icon="columnTypeIcons">Column type icons</RowLabel>
            <input
              type="checkbox"
              aria-label="Column type icons"
              checked={view.columnTypeIcons === true}
              onChange={(e) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'columnTypeIcons', e.target.checked, defaults))}
            />
            <FromSettings own={own} viewKey="columnTypeIcons" viewIndex={viewIndex} onUpdate={onUpdate} />
          </label>
          <HeaderRowStyleRow label="Style" own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
        </>
      )}
      {(indents || emptyGroups) && <p className="view-menu__label">Groups</p>}
      {indents && (
        <div className="view-settings-row">
          <RowLabel icon="groupIndent">Group indent</RowLabel>
          <div className="view-seg" role="group" aria-label="Group indent">
            {INDENT_STEPS.map(([step, text]) => (
              <button key={step} type="button" className="view-seg__opt" data-indent={step} aria-pressed={GROUP_INDENTS[step] === groupIndentOf(view)}
                onClick={() => onUpdate((d) => {
                  // Settings' indent removes the key (YAZ-4532 D10, YAZ-4585): Medium unless Settings › Folder pages says otherwise.
                  chooseOwn(d.views[viewIndex], 'groupIndent', step, defaults)
                })}>
                {text}
              </button>
            ))}
          </div>
          <FromSettings own={own} viewKey="groupIndent" viewIndex={viewIndex} onUpdate={onUpdate} />
        </div>
      )}
      {/* YAZ-4798: a grouped table's sticky group headers and group lines; an ungrouped table draws neither. */}
      {table && indents && <GroupGuideSettings view={view} own={own} viewIndex={viewIndex} onUpdate={onUpdate} />}
      {/* A Table shows its empty option groups too (YAZ-3940 S11), under the name "Show empty groups". */}
      {emptyGroups && <div className="property-board-setting">
        <label className="view-settings-row"><RowLabel icon="emptyGroups">{view.type === 'board' ? 'Show empty columns' : 'Show empty groups'}</RowLabel><input type="checkbox" role="switch" checked={view.showEmptyColumns === true} onChange={e => onUpdate(d => chooseOwn(d.views[viewIndex], 'showEmptyColumns', e.target.checked, defaults))} /><FromSettings own={own} viewKey="showEmptyColumns" viewIndex={viewIndex} onUpdate={onUpdate} /></label>
        <small>Include unused options from the grouping property.</small>
      </div>}
      {view.type === 'board' && (
        <>
          <p className="view-menu__label">Layout</p>
          <label className="view-settings-row">
            <RowLabel icon="columnWidth">Column width</RowLabel>
            <span className="view-width-setting">
              <TextField
                className="view-input"
                aria-label="Column width in pixels"
                type="number"
                inputMode="decimal"
                min={180}
                step={1}
                value={String(cardWidth(view.cardSize))}
                normalize={normalizeBoardWidth}
                onCommit={(next) =>
                  onUpdate((d) => {
                    const active = d.views[viewIndex]
                    if (Number(next) === 280) delete active.cardSize
                    else active.cardSize = Number(next)
                  })
                }
              />
              <span>px</span>
            </span>
          </label>
          <CardClickRow own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
        </>
      )}
      {view.type === 'calendar' && (
        <>
          {/* Start date, once Show by (YAZ-3746 13AD, YAZ-4858): the date column the calendar places pages on; only here, not on the toolbar. */}
          {(dateColumns.length > 0 || typeof view.dateProperty === 'string') && (
            <>
              <p className="view-menu__label">Dates</p>
              <label className="view-settings-row">
                <RowLabel icon="showBy">Start date</RowLabel>
                <CalendarShowBy def={def} view={view} viewIndex={viewIndex} columns={dateColumns} onUpdate={onUpdate} />
              </label>
              {/* End date (YAZ-4858): None, or another date column; a card that ends later is a bar over its days. */}
              <label className="view-settings-row">
                <RowLabel icon="endDate">End date</RowLabel>
                <CalendarEndBy def={def} view={view} viewIndex={viewIndex} columns={dateColumns} onUpdate={onUpdate} />
              </label>
              {/* Range (YAZ-6751): Open (default, absent in YAML), Card dates (dynamic [min, max]), or Custom (From / To). */}
              <div className="view-settings-row">
                <RowLabel icon="columnWidth">Range</RowLabel>
                <ChoiceSeg
                  label="Range"
                  value={calendarRangeModeOf(view)}
                  options={CALENDAR_RANGES}
                  onChange={(next) =>
                    onUpdate((d) => {
                      const active = d.views[viewIndex]
                      if (next === 'open') {
                        delete active.calendarRange
                        delete active.calendarFrom
                        delete active.calendarTo
                      } else if (next === 'cards') {
                        active.calendarRange = 'cards'
                        delete active.calendarFrom
                        delete active.calendarTo
                      } else {
                        active.calendarRange = 'custom'
                      }
                    })
                  }
                />
              </div>
              {calendarRangeModeOf(view) === 'custom' && (
                <>
                  <label className="view-settings-row">
                    <RowLabel icon="showBy">From</RowLabel>
                    <input
                      type="date"
                      className="view-input"
                      aria-label="From"
                      value={dayOf(view.calendarFrom) ?? ''}
                      onChange={(e) =>
                        onUpdate((d) => {
                          const v = e.target.value.trim()
                          if (v === '') delete d.views[viewIndex].calendarFrom
                          else if (dayOf(v) !== null) d.views[viewIndex].calendarFrom = v
                        })
                      }
                    />
                  </label>
                  <label className="view-settings-row">
                    <RowLabel icon="endDate">To</RowLabel>
                    <input
                      type="date"
                      className="view-input"
                      aria-label="To"
                      value={dayOf(view.calendarTo) ?? ''}
                      onChange={(e) =>
                        onUpdate((d) => {
                          const v = e.target.value.trim()
                          if (v === '') delete d.views[viewIndex].calendarTo
                          else if (dayOf(v) !== null) d.views[viewIndex].calendarTo = v
                        })
                      }
                    />
                  </label>
                </>
              )}
            </>
          )}
          <p className="view-menu__label">Layout</p>
          {/* The toolbar's Month / Week / Rolling switch as a setting (D59): the same write as `ViewsPane`'s `onScale`. */}
          <div className="view-settings-row">
            <RowLabel icon="opensIn">Opens in</RowLabel>
            <ChoiceSeg
              label="Opens in"
              value={calendarScaleOf(view)}
              options={CALENDAR_SCALES}
              // Settings' scale removes the key (YAZ-4558 D22, YAZ-4585): Month, unless Settings › Folder pages says Week.
              onChange={(next) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'calendarScale', next, defaults))}
            />
            <FromSettings own={own} viewKey="calendarScale" viewIndex={viewIndex} onUpdate={onUpdate} />
          </div>
          <div className="view-settings-row">
            <RowLabel icon="cardTitles">Card titles</RowLabel>
            <ChoiceSeg
              label="Card titles"
              value={view.cardTitles === 'wrap' ? 'wrap' : 'clip'}
              options={[['clip', 'Clip'], ['wrap', 'Wrap']] as const}
              // Settings' choice removes the key (YAZ-4558 D23: Clip, unless Settings › Folder pages says Wrap, YAZ-4585).
              onChange={(next) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'cardTitles', next, defaults))}
            />
            <FromSettings own={own} viewKey="cardTitles" viewIndex={viewIndex} onUpdate={onUpdate} />
          </div>
          {/* Calendar default card (pill) style (YAZ-6331, YAZ-6344): Soft Accent, Soft Slate, White + Bar, White, plus colour + strength for Soft Accent and White + Bar. */}
          <div className="view-settings-row">
            <RowLabel icon="cardStyle">Card style</RowLabel>
            <ChoiceSeg
              label="Card style"
              value={calendarCardStyleOf(view)}
              options={CALENDAR_CARD_STYLES}
              onChange={(next) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'calendarCardStyle', next, defaults))}
            />
            <FromSettings own={own} viewKey="calendarCardStyle" also="calendarCardColor" viewIndex={viewIndex} onUpdate={onUpdate} />
          </div>
          {(calendarCardStyleOf(view) === 'accent' || calendarCardStyleOf(view) === 'bar') && (
            <div className="view-settings-row">
              <RowLabel icon="cardStyle">Card colour</RowLabel>
              <CalendarCardColorPicker
                label="Card style"
                color={calendarCardColorOf(view)}
                onColor={(next) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'calendarCardColor', next === null ? '' : writeColorStrength(next), defaults))}
              />
              <FromSettings own={own} viewKey="calendarCardColor" viewIndex={viewIndex} onUpdate={onUpdate} />
            </div>
          )}
          <label className="view-settings-row">
            <RowLabel icon="hideWeekends">Hide weekends</RowLabel>
            <input
              type="checkbox"
              aria-label="Hide weekends"
              checked={hidesWeekends(view, hideWeekendsDefault(defaults))}
              onChange={(e) =>
                onUpdate((d) => {
                  // The Settings › Folder pages default leaves no key (YAZ-4595 S33, YAZ-4585): only a choice that differs from it is written.
                  chooseOwn(d.views[viewIndex], 'hideWeekends', e.target.checked, defaults)
                })
              }
            />
            <FromSettings own={own} viewKey="hideWeekends" viewIndex={viewIndex} onUpdate={onUpdate} />
          </label>
          {/* Fold long days (YAZ-5586): On folds a busy Month day to "+N more"; Off writes `foldDays: false` and the day shows everything. */}
          <div className="view-settings-row">
            <RowLabel icon="foldDays">Fold long days</RowLabel>
            <ChoiceSeg
              label="Fold long days"
              value={view.foldDays === false ? 'off' : 'on'}
              options={[['on', 'On'], ['off', 'Off']] as const}
              onChange={(next) =>
                onUpdate((d) => {
                  if (next === 'off') d.views[viewIndex].foldDays = false
                  else delete d.views[viewIndex].foldDays
                })
              }
            />
          </div>
          <CardClickRow own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
          {/* The day names' look (YAZ-4864 round 3): the Table view's header row, the same keys and Settings default. */}
          <HeaderRowStyleRow label="Header row" own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
          {/* The grid's lines (YAZ-4878): each a width (1–4 px, or a custom whole number up to 12) and a colour with a strength. */}
          <p className="view-menu__label">Lines</p>
          <CalendarLineRow label="Between weeks" widthKey="weekLine" colorKey="weekLineColor" view={view} own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
          <CalendarLineRow label="Between days" widthKey="dayLine" colorKey="dayLineColor" view={view} own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
          {/* Tell months apart (YAZ-5608, YAZ-6331): Rolling shades every other month (On by default, with colour + strength), and a stepped line can go round each month. */}
          <div className="view-settings-row">
            <RowLabel icon="monthShade">Shade every other month</RowLabel>
            <span className="cal-line">
              <ChoiceSeg
                label="Shade every other month"
                value={view.monthShade === false ? 'off' : 'on'}
                options={[['on', 'On'], ['off', 'Off']] as const}
                onChange={(next) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'monthShade', next === 'on', defaults))}
              />
              {view.monthShade !== false && (
                <MonthShadeColorPicker
                  label="Shade every other month"
                  color={monthShadeColorOf(view)}
                  onColor={(next) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'monthShadeColor', writeColorStrength(next), defaults))}
                />
              )}
            </span>
            <FromSettings own={own} viewKey="monthShade" also="monthShadeColor" viewIndex={viewIndex} onUpdate={onUpdate} />
          </div>
          <MonthLineRow view={view} own={own} viewIndex={viewIndex} onUpdate={onUpdate} />
          {/* Cross out when (YAZ-4864): a card whose page matches these rows is crossed out whole. */}
          {crossOut !== undefined && (
            <>
              <p className="view-menu__label">Cross out</p>
              <div className="view-settings__cross-out" role="group" aria-label="Cross out when">
                <RowLabel icon="crossOut">Cross out when</RowLabel>
                {crossOut}
              </div>
            </>
          )}
        </>
      )}
      {view.type === 'list' && (
        <>
          <p className="view-menu__label">Layout</p>
          <div className="view-settings-row">
            <RowLabel icon="markerStyle">Marker style</RowLabel>
            <ChoiceSeg
              label="Marker style"
              value={markerStyleOf(view) as 'bullet' | 'number' | 'none'}
              options={[['bullet', 'Bullet'], ['number', 'Number'], ['none', 'None']] as const}
              onChange={(next) =>
                onUpdate((d) => {
                  if (next === 'bullet') delete d.views[viewIndex].markerStyle
                  else d.views[viewIndex].markerStyle = next
                })
              }
            />
          </div>
          <label className="view-settings-row">
            <RowLabel icon="indentProperties">Indent properties</RowLabel>
            <input
              type="checkbox"
              aria-label="Indent properties"
              checked={view.indentProperties === true}
              onChange={(e) =>
                onUpdate((d) => {
                  if (e.target.checked) d.views[viewIndex].indentProperties = true
                  else delete d.views[viewIndex].indentProperties
                })
              }
            />
          </label>
          <label className="view-settings-row">
            <RowLabel icon="separator">Property separator</RowLabel>
            <TextField
              className="view-input view-settings-row__text"
              aria-label="Property separator"
              placeholder=", "
              value={typeof view.propertySeparator === 'string' ? view.propertySeparator : ''}
              onCommit={(sep) =>
                onUpdate((d) => {
                  if (sep === '' || sep === ', ') delete d.views[viewIndex].propertySeparator
                  else d.views[viewIndex].propertySeparator = sep
                })
              }
            />
          </label>
        </>
      )}
      {/* The folder-level "Default view" (YAZ-1104) is in the folder page's ⚙ since YAZ-4909: this tab holds the view's own settings only. */}
      <p className="view-settings__foot">Defaults come from Settings › Folder pages. A ↺ marks a value changed for this view.</p>
    </div>
  )
}

/**
 * One calendar line row (YAZ-4878): its thickness and its colour (`CalLineControls`), each a Settings › Folder pages
 * default with the view's own choice; the one ↺ hands both back to Settings. `view` has Settings filled in; `own` is as
 * written. A view's old `weekLine: 3` reads as before; its 1 px of before is now "the same as Settings".
 */
function CalendarLineRow({ label, widthKey, colorKey, view, own, viewIndex, onUpdate }: { label: string; widthKey: 'weekLine' | 'dayLine'; colorKey: 'weekLineColor' | 'dayLineColor'; view: ViewDef; own: ViewDef; viewIndex: number; onUpdate: Mutate }) {
  const defaults = useViewDefaults()
  return (
    <div className="view-settings-row">
      <RowLabel icon="lineWidth">{label}</RowLabel>
      <CalLineControls
        label={label}
        width={calLine(view[widthKey])}
        color={calLineColor(view[colorKey])}
        onWidth={(px) => onUpdate((d) => chooseOwn(d.views[viewIndex], widthKey, px, defaults))}
        onColor={(next: ColorStrengthValue) => onUpdate((d) => chooseOwn(d.views[viewIndex], colorKey, writeColorStrength(next), defaults))}
      />
      <FromSettings own={own} viewKey={widthKey} also={colorKey} viewIndex={viewIndex} onUpdate={onUpdate} />
    </div>
  )
}

/**
 * "Between months" (YAZ-5608, YAZ-6331): Off (0), or a width and a colour with the "Between weeks" controls, defaulting
 * to Settings › Folder pages with a single ↺ reset for both keys.
 */
function MonthLineRow({ view, own, viewIndex, onUpdate }: { view: ViewDef; own: ViewDef; viewIndex: number; onUpdate: Mutate }) {
  const defaults = useViewDefaults()
  return (
    <div className="view-settings-row">
      <RowLabel icon="lineWidth">Between months</RowLabel>
      <CalLineControls
        label="Between months"
        offable
        width={monthLineOf(view)}
        color={monthLineColorOf(view)}
        onWidth={(px) =>
          onUpdate((d) => {
            chooseOwn(d.views[viewIndex], 'monthLine', px, defaults)
            if (px === 0) delete d.views[viewIndex].monthLineColor
          })
        }
        onColor={(next: ColorStrengthValue) => onUpdate((d) => chooseOwn(d.views[viewIndex], 'monthLineColor', writeColorStrength(next), defaults))}
      />
      <FromSettings own={own} viewKey="monthLine" also="monthLineColor" viewIndex={viewIndex} onUpdate={onUpdate} />
    </div>
  )
}

/** YAZ-5582: "Clicking a card opens" on a Calendar or a Board. Same as Settings writes no key; the other two are the view's own. */
const CARD_CLICK_CHOICES = [['settings', 'Same as Settings'], ['window', 'Mini window'], ['background', 'Background tab']] as const

/**
 * A Calendar's or Board's "Clicking a card opens" (YAZ-5582): Same as Settings (no `clickOpens` key: Settings › Folder
 * pages decides), Mini window or Background tab, saved with the view. Its own three choices say where it comes from,
 * so the slot after it stays empty (no ↺).
 */
function CardClickRow({ own, viewIndex, onUpdate }: { own: ViewDef; viewIndex: number; onUpdate: Mutate }) {
  const value = own.clickOpens === 'window' || own.clickOpens === 'background' ? own.clickOpens : 'settings'
  return (
    <div className="view-settings-row">
      <RowLabel icon="clickOpens">Clicking a card opens</RowLabel>
      <ChoiceSeg
        label="Clicking a card opens"
        value={value}
        options={CARD_CLICK_CHOICES}
        onChange={(next) =>
          onUpdate((d) => {
            if (next === 'settings') delete d.views[viewIndex].clickOpens
            else d.views[viewIndex].clickOpens = next
          })
        }
      />
      <span className="view-from-settings" aria-hidden="true" />
    </div>
  )
}
