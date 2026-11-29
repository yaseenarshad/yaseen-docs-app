/**
 * YAZ-6751: Contextual Calendar Range (`Open`, `Card dates`, `Custom`) and Month/Year Jump Picker
 * against the real hidden Electron app (`YASEEN_DOCS_E2E_HIDDEN=1`).
 */
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { appWindow, contents, launchApp, openFolder, quitApp, seededState } from './helpers'

let tmpDir: string
let userData: string
let vault: string
let app: ElectronApplication
let win: Page

async function buildFixture(): Promise<void> {
  const archiveDir = path.join(vault, 'Archive 2021')
  await mkdir(archiveDir, { recursive: true })
  await writeFile(
    path.join(archiveDir, '.folder.md'),
    `---
title: Archive 2021
folder_settings:
  columns:
    Start Date:
      kind: date
    End Date:
      kind: date
  views:
    - type: calendar
      name: Calendar
      dateProperty: note.Start Date
      endDateProperty: note.End Date
      calendarScale: month
      calendarRange: cards
    - type: calendar
      name: Rolling
      dateProperty: note.Start Date
      endDateProperty: note.End Date
      calendarScale: rolling
      calendarRange: cards
---
`,
  )
  await writeFile(path.join(archiveDir, 'Kickoff.md'), '---\ntitle: Kickoff\nStart Date: 2021-01-05\n---\n')
  await writeFile(path.join(archiveDir, 'Wrap.md'), '---\ntitle: Wrap\nStart Date: 2021-12-28\n---\n')
  await writeFile(path.join(vault, 'Start.md'), '# Start\n')
}

test.describe('Calendar contextual range & Jump Picker (YAZ-6751)', () => {
  test.beforeAll(async () => {
    tmpDir = await realpath(await mkdtemp(path.join(tmpdir(), 'yaz-6751-e2e-')))
    userData = path.join(tmpDir, 'profile')
    vault = path.join(tmpDir, 'CalendarRangeVault')
    await mkdir(userData, { recursive: true })
    await mkdir(vault, { recursive: true })
    await buildFixture()
    app = await launchApp({ userData, seedState: seededState(vault, path.join(vault, 'Start.md')) })
    win = await appWindow(app, 'w1')
  })

  test.afterAll(async () => {
    await quitApp(app).catch(() => {})
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  })

  test('opens 2021 Card dates archive on December 2021 with Latest button, bounded arrows, Jump Picker, and View Settings Range toggle', async () => {
    await openFolder(win, path.join(vault, 'Archive 2021'))
    const scope = contents(win)

    await expect(scope.locator('.view-cal__month')).toHaveText('December 2021')
    await expect(scope.locator('.view-cal__today')).toHaveText('Latest')
    await expect(scope.locator('[aria-label="Next month"]')).toBeDisabled()
    await expect(scope.locator('[aria-label="Previous month"]')).toBeEnabled()

    // Open Jump Picker from title, verify dots on Jan/Dec and empty Aug clickable, jump to Jan 2021.
    await scope.locator('.view-cal__month-btn').click()
    const jump = win.locator('.view-cal__jump')
    await expect(jump).toBeVisible()
    await expect(jump.locator('[data-jump-month="2021-01"]')).toHaveAttribute('data-populated', 'true')
    await expect(jump.locator('[data-jump-month="2021-08"]')).not.toHaveAttribute('data-populated', 'true')
    await jump.locator('[data-jump-month="2021-01"]').click()
    await expect(jump).toBeHidden()
    await expect(scope.locator('.view-cal__month')).toHaveText('January 2021')
    await expect(scope.locator('[aria-label="Previous month"]')).toBeDisabled()

    // Latest button jumps straight back to December 2021.
    await scope.locator('.view-cal__today').click()
    await expect(scope.locator('.view-cal__month')).toHaveText('December 2021')

    // Switch Range in View Settings to Open -> keeps current month, labels button Today, and unlocks Next month.
    await scope.locator('.view-toolbar [aria-label="Columns and view"]').click()
    await scope.locator('.view-popover--properties .view-menu__tab[data-tab="view"]').click()
    await scope.locator('.view-popover--properties [role="group"][aria-label="Range"] button', { hasText: 'Open' }).click()
    await win.keyboard.press('Escape')
    await expect(scope.locator('.view-cal__today')).toHaveText('Today')
    await expect(scope.locator('[aria-label="Next month"]')).toBeEnabled()
  })
})
