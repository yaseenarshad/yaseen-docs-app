import { readComments } from '@shared/comments'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GITHUB_FILE_LIMIT_BYTES } from '@shared/types'
import { makeTwoMachines, REAL_GIT_TIMEOUT_MS, requireGit, type Machine } from './gitFixture'
import { BEFORE_MERGE_REF, BOARD_MERGE_RULES, withLines } from './resolve'
import { syncPass } from './sync'

/**
 * YAZ-1897 (Draw) as ported by YAZ-3039, against REAL git: two machines and a bare-repo "GitHub",
 * driven through the real `syncPass`. Every scenario ends the same way — both machines sync until
 * they agree, and then they must hold byte-identical vaults — plus the scenario's own outcome (the
 * S-numbers are the catalogue on YAZ-1897). The Docs half (YAZ-3028 D4): a PAGE conflict still
 * stops with today's words, and leaves both vaults exactly as they were.
 */

type El = Record<string, unknown> & { id: string }
const shape = (id: string, over: Partial<El> = {}): El => ({ id, type: 'rectangle', x: 0, index: `a${id}`, version: 1, versionNonce: 1, updated: 1000, isDeleted: false, boundElements: null, ...over })
const board = (elements: El[]): string => `${JSON.stringify({ type: 'excalidraw', version: 2, source: 'test', elements, appState: { gridSize: 20 }, files: {} }, null, 2)}\n`
/** A plain draw.io file, one cell per label, each on its own lines — the shape a line merge would love. */
const diagram = (...labels: string[]): string =>
  `<mxfile>\n  <diagram id="p" name="Page-1">\n    <mxGraphModel>\n      <root>\n        <mxCell id="0" />\n        <mxCell id="1" parent="0" />\n${labels
    .map((label, i) => `\n\n\n        <mxCell id="c${i}" value="${label}" vertex="1" parent="1">\n          <mxGeometry x="${i * 200}" y="0" width="120" height="60" as="geometry" />\n        </mxCell>\n`)
    .join('')}      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`
const shapesOf = (text: string): El[] => (JSON.parse(text) as { elements: El[] }).elements

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c()
})

async function twoMachines(files: Record<string, string>): Promise<{ a: Machine; b: Machine }> {
  const pair = await makeTwoMachines(files)
  cleanups.push(pair.cleanup)
  return pair
}

/** Every file's bytes, `.git` excluded. */
function vault(root: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git') continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else out[path.relative(root, p).split(path.sep).join('/')] = readFileSync(p, 'utf8')
    }
  }
  walk(root)
  return out
}

/** B has pushed first; A's pass is the one that meets the conflict. Then B pulls, and both must agree. */
async function meet(a: Machine, b: Machine) {
  expect((await syncPass(b.root)).state).toBe('synced')
  const status = await syncPass(a.root)
  expect((await syncPass(b.root)).state).toBe('synced')
  expect(vault(b.root)).toEqual(vault(a.root))
  expect(await a.git('status', '--porcelain')).toBe('')
  return status
}

const r1 = shape('1')
const r2 = shape('2')

describe('resolveRebase via syncPass', { timeout: REAL_GIT_TIMEOUT_MS }, () => {
  it('D2: writes the board rules to .git/info/attributes once, never to the vault', async () => {
    const { a } = await twoMachines({ 'b.excalidraw': board([r1]) })
    await syncPass(a.root)
    await syncPass(a.root)
    const lines = readFileSync(path.join(a.root, '.git', 'info', 'attributes'), 'utf8').split('\n')
    for (const rule of BOARD_MERGE_RULES) expect(lines.filter((l) => l === rule), rule).toHaveLength(1)
    expect(existsSync(path.join(a.root, '.gitattributes'))).toBe(false)
  })

  it('🔒 YAZ-1802 D8/D17: the rules match a board in ANY case even with core.ignorecase off, and never a picture of a diagram', async () => {
    const { a } = await twoMachines({ 'b.excalidraw': board([r1]) })
    await syncPass(a.root)
    await a.git('config', 'core.ignorecase', 'false')
    expect(await a.git('check-attr', 'merge', '--', 'lo.drawio', 'UP.DRAWIO', 'Mixed.DrawIO', 'E.EXCALIDRAW', 'x.drawio.svg', 'pages.md')).toBe(
      ['lo.drawio: merge: unset', 'UP.DRAWIO: merge: unset', 'Mixed.DrawIO: merge: unset', 'E.EXCALIDRAW: merge: unset', 'x.drawio.svg: merge: unspecified', 'pages.md: merge: unspecified'].join('\n'),
    )
  })

  it('🔒 YAZ-1802 D17: a vault that already carries the old `*.excalidraw -merge` line keeps it and gains the new rules once', async () => {
    const { a } = await twoMachines({ 'b.excalidraw': board([r1]) })
    const file = path.join(a.root, '.git', 'info', 'attributes')
    await writeFile(file, '*.excalidraw -merge\n')
    await syncPass(a.root)
    await syncPass(a.root)
    expect(readFileSync(file, 'utf8')).toBe(`*.excalidraw -merge\n${BOARD_MERGE_RULES.join('\n')}\n`)
  })

  it('🔒 YAZ-1802 D8: a diagram changed on both machines keeps both — even edits git could line-merge', async () => {
    // Two edits on lines far apart: without `-merge` git would splice them "cleanly".
    const { a, b } = await twoMachines({ 'Flow.drawio': diagram('start', 'middle', 'end') })
    await b.write('Flow.drawio', diagram('START by Sam', 'middle', 'end'))
    await a.write('Flow.drawio', diagram('start', 'middle', 'END by me'))
    const status = await meet(a, b)
    const copy = status.merged?.[0]?.copy ?? ''
    expect(copy).toMatch(/^Flow \(conflict, .+\)\.drawio$/)
    expect(a.read('Flow.drawio')).toBe(diagram('START by Sam', 'middle', 'end'))
    expect(a.read(copy)).toBe(diagram('start', 'middle', 'END by me'))
  })

  it('🔒 YAZ-1802 D17: an UPPERCASE .DRAWIO keeps both too, and the copy keeps the extension as spelled', async () => {
    const { a, b } = await twoMachines({ 'Plan.DRAWIO': diagram('start', 'middle', 'end') })
    for (const m of [a, b]) await m.git('config', 'core.ignorecase', 'false')
    await b.write('Plan.DRAWIO', diagram('START by Sam', 'middle', 'end'))
    await a.write('Plan.DRAWIO', diagram('start', 'middle', 'END by me'))
    const status = await meet(a, b)
    const copy = status.merged?.[0]?.copy ?? ''
    expect(copy).toMatch(/^Plan \(conflict, .+\)\.DRAWIO$/)
    expect(a.read('Plan.DRAWIO')).toBe(diagram('START by Sam', 'middle', 'end'))
    expect(a.read(copy)).toBe(diagram('start', 'middle', 'END by me'))
  })

  it('🔒 YAZ-1802 D17: an UPPERCASE .EXCALIDRAW is merged shape by shape like any drawing', async () => {
    const { a, b } = await twoMachines({ 'B.EXCALIDRAW': board([r1, r2]) })
    await b.write('B.EXCALIDRAW', board([{ ...r1, x: 7, version: 2, updated: 2000 }, r2]))
    await a.write('B.EXCALIDRAW', board([r1, { ...r2, x: 13, version: 2, updated: 2000 }]))
    const status = await meet(a, b)
    expect(status.merged).toEqual([{ path: 'B.EXCALIDRAW', author: 'Sam', clashes: 0 }])
    expect(shapesOf(a.read('B.EXCALIDRAW')).map((e) => e.x)).toEqual([7, 13])
  })

  it('S1: different shapes edited on each machine — both kept, no clash', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1, r2]) })
    await b.write('b.excalidraw', board([{ ...r1, x: 7, version: 2, updated: 2000 }, r2]))
    await a.write('b.excalidraw', board([r1, { ...r2, x: 13, version: 2, updated: 2000 }]))
    const status = await meet(a, b)
    expect(status.merged).toEqual([{ path: 'b.excalidraw', author: 'Sam', clashes: 0 }])
    expect(shapesOf(a.read('b.excalidraw')).map((e) => e.x)).toEqual([7, 13])
  })

  it('S2: both machines add a shape — the case that used to jam the vault — both kept', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1]) })
    await b.write('b.excalidraw', board([r1, shape('sam', { index: 'a9' })]))
    await a.write('b.excalidraw', board([r1, shape('me', { index: 'a9' })]))
    const status = await meet(a, b)
    expect(status.state).toBe('synced')
    expect(shapesOf(a.read('b.excalidraw')).map((e) => e.id)).toEqual(['1', 'me', 'sam'])
  })

  it('S3 + D4: the same shape on both — newest kept, clash counted, trailer and before-merge ref written', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1, r2]) })
    await b.write('b.excalidraw', board([{ ...r1, x: 7, version: 2, updated: 3000 }, r2]))
    await a.write('b.excalidraw', board([{ ...r1, x: 13, version: 2, updated: 2000 }, { ...r2, x: 5, version: 2, updated: 2000 }]))
    await syncPass(b.root)
    const status = await syncPass(a.root)
    expect(status.merged).toEqual([{ path: 'b.excalidraw', author: 'Sam', clashes: 1 }])
    await meet(a, b)
    expect(shapesOf(a.read('b.excalidraw')).map((e) => e.x)).toEqual([7, 5])
    expect(await a.git('log', '-1', '--format=%B')).toContain('Merged-with: Sam')
    const before = await a.git('show', `${BEFORE_MERGE_REF}:b.excalidraw`)
    expect(shapesOf(before).map((e) => e.x)).toEqual([13, 5])
  })

  it('S4: a shape deleted on one machine and moved on the other survives', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1]) })
    await b.write('b.excalidraw', board([{ ...r1, isDeleted: true, version: 2, updated: 9000 }]))
    await a.write('b.excalidraw', board([{ ...r1, x: 13, version: 2, updated: 2000 }]))
    await meet(a, b)
    expect(shapesOf(a.read('b.excalidraw'))[0]).toMatchObject({ x: 13, isDeleted: false })
  })

  it('S10: the same NEW board created on both machines keeps both — two drawings are never blended', async () => {
    const { a, b } = await twoMachines({ 'keep.md': 'x\n' })
    await b.write('Untitled.excalidraw', board([shape('sam')]))
    await a.write('Untitled.excalidraw', board([shape('me')]))
    const status = await meet(a, b)
    const copy = status.merged?.[0]?.copy ?? ''
    expect(copy).toMatch(/^Untitled \(conflict, .+\)\.excalidraw$/)
    expect(shapesOf(a.read('Untitled.excalidraw'))[0]?.id).toBe('sam')
    expect(shapesOf(a.read(copy))[0]?.id).toBe('me')
  })

  it('S11: a board deleted on one machine and edited on the other comes back with the edit, both ways round', async () => {
    const { a, b } = await twoMachines({ 'x.excalidraw': board([r1]), 'y.excalidraw': board([r2]) })
    await b.remove('x.excalidraw')
    await b.write('y.excalidraw', board([{ ...r2, x: 5, version: 2, updated: 2000 }]))
    await a.write('x.excalidraw', board([{ ...r1, x: 13, version: 2, updated: 2000 }]))
    await a.remove('y.excalidraw')
    await meet(a, b)
    expect(shapesOf(a.read('x.excalidraw'))[0]?.x).toBe(13)
    expect(shapesOf(a.read('y.excalidraw'))[0]?.x).toBe(5)
  })

  it('S12: a board renamed on one machine and edited on the other ends up renamed WITH the edit', async () => {
    const { a, b } = await twoMachines({ 'old.excalidraw': board([r1, r2]) })
    await b.git('mv', 'old.excalidraw', 'new.excalidraw')
    await a.write('old.excalidraw', board([{ ...r1, x: 13, version: 2, updated: 2000 }, r2]))
    await meet(a, b)
    expect(existsSync(`${a.root}/old.excalidraw`)).toBe(false)
    expect(shapesOf(a.read('new.excalidraw'))[0]?.x).toBe(13)
  })

  it('S14: the same picture added on both machines is one file, never a conflict', async () => {
    const { a, b } = await twoMachines({ 'keep.md': 'x\n' })
    await b.write('assets/abc123.png', 'same-bytes')
    await a.write('assets/abc123.png', 'same-bytes')
    const status = await meet(a, b)
    expect(status.merged).toBeUndefined()
    expect(a.read('assets/abc123.png')).toBe('same-bytes')
  })

  it('S13: shares.json and favorites.json merge per entry, silently', async () => {
    const share = (id: string, updatedAt: number) => ({ id, allowDownload: true, sharedAt: 1, updatedAt })
    const shares = (m: Record<string, unknown>) => `${JSON.stringify({ version: 1, shares: m }, null, 2)}\n`
    const favs = (list: string[]) => `${JSON.stringify({ version: 1, favorites: list }, null, 2)}\n`
    const { a, b } = await twoMachines({
      '.yaseendocs/shares.json': shares({ 'old.excalidraw': share('o', 1) }),
      '.yaseendocs/favorites.json': favs(['a.excalidraw', 'b.md']),
    })
    await b.write('.yaseendocs/shares.json', shares({ 'old.excalidraw': share('o', 1), 'sam.excalidraw': share('s', 5) }))
    await b.write('.yaseendocs/favorites.json', favs(['a.excalidraw', 'sam.md']))
    await a.write('.yaseendocs/shares.json', shares({ 'old.excalidraw': share('o', 1), 'me.excalidraw': share('m', 6) }))
    await a.write('.yaseendocs/favorites.json', favs(['b.md', 'a.excalidraw', 'me.md']))
    const status = await meet(a, b)
    expect(status.merged).toBeUndefined()
    expect(Object.keys(JSON.parse(a.read('.yaseendocs/shares.json')).shares).sort()).toEqual(['me.excalidraw', 'old.excalidraw', 'sam.excalidraw'])
    expect(JSON.parse(a.read('.yaseendocs/favorites.json')).favorites).toEqual(['a.excalidraw', 'sam.md', 'me.md'])
  })

  it('YAZ-4450 D1: favorites-workspace.json merges per entry by the favorites.json rule, silently', async () => {
    const favs = (list: string[]) => `${JSON.stringify({ version: 1, favorites: list }, null, 2)}\n`
    const { a, b } = await twoMachines({ '.yaseendocs/favorites-workspace.json': favs(['a.md', 'b.md']) })
    await b.write('.yaseendocs/favorites-workspace.json', favs(['a.md', 'sam.md']))
    await a.write('.yaseendocs/favorites-workspace.json', favs(['b.md', 'a.md', 'me.md']))
    const status = await meet(a, b)
    expect(status.merged).toBeUndefined()
    expect(JSON.parse(a.read('.yaseendocs/favorites-workspace.json')).favorites).toEqual(['a.md', 'sam.md', 'me.md'])
  })

  it('S15: a board that will not parse on one side keeps both copies instead of writing a broken merge', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1]) })
    await b.write('b.excalidraw', '{ not a scene')
    await a.write('b.excalidraw', board([{ ...r1, x: 13, version: 2, updated: 2000 }]))
    const status = await meet(a, b)
    expect(status.merged?.[0]?.copy).toMatch(/conflict/)
    expect(a.read('b.excalidraw')).toBe('{ not a scene')
  })

  it('S16: several local commits replay one by one, each merged, and the result holds every edit', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1, r2]) })
    await b.write('b.excalidraw', board([r1, r2, shape('sam', { index: 'a8' })]))
    await syncPass(b.root)
    // Two local commits that the pass has to replay onto Sam's.
    await a.write('b.excalidraw', board([{ ...r1, x: 1, version: 2, updated: 2000 }, r2]))
    await a.git('commit', '-am', 'one')
    await a.write('b.excalidraw', board([{ ...r1, x: 1, version: 2, updated: 2000 }, { ...r2, x: 2, version: 2, updated: 2000 }]))
    await a.git('commit', '-am', 'two')
    const status = await meet(a, b)
    expect(status.merged?.[0]?.path).toBe('b.excalidraw')
    expect(shapesOf(a.read('b.excalidraw')).map((e) => [e.id, e.x])).toEqual([
      ['1', 1],
      ['2', 2],
      ['sam', 0],
    ])
  })

  it('S17: a held-back too-large file stays parked and untouched while a board conflict is merged', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1]), 'huge.bin': 'small\n' })
    await b.write('b.excalidraw', board([r1, shape('sam', { index: 'a9' })]))
    await writeFile(path.join(a.root, 'huge.bin'), Buffer.alloc(GITHUB_FILE_LIMIT_BYTES, 1))
    await a.write('b.excalidraw', board([r1, shape('me', { index: 'a9' })]))
    await syncPass(b.root)
    const status = await syncPass(a.root)
    expect(status.state).toBe('attention')
    expect(status.attention).toBe('too-large')
    expect(status.merged?.[0]?.path).toBe('b.excalidraw')
    expect((await readFile(path.join(a.root, 'huge.bin'))).length).toBe(GITHUB_FILE_LIMIT_BYTES)
    expect(shapesOf(a.read('b.excalidraw')).map((e) => e.id)).toEqual(['1', 'me', 'sam'])
  })

  it('a merge that equals the remote is skipped, not a stuck rebase', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1]) })
    // Both deleted the same shape, at different times: the tombstones differ, the merge is the remote's.
    await b.write('b.excalidraw', board([{ ...r1, isDeleted: true, version: 2, updated: 3000 }]))
    await a.write('b.excalidraw', board([{ ...r1, isDeleted: true, version: 2, updated: 2000 }]))
    const status = await meet(a, b)
    expect(status.state).toBe('synced')
    expect(shapesOf(a.read('b.excalidraw'))[0]?.updated).toBe(3000)
  })

  // ---------- the Docs half (YAZ-3028 D4, D12): a page conflict never merges ----------

  const STOP = 'the same lines changed on two machines — nothing was lost, but this needs a human'

  /** B pushed a change A did not see; A's pass must stop and change nothing — not the vault, not HEAD, not the attributes' effect. */
  async function stopsUntouched(a: Machine, b: Machine) {
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.git('add', '-A')
    await a.git('commit', '-m', 'local work')
    const [before, head] = [vault(a.root), await a.git('rev-parse', 'HEAD')]
    const status = await syncPass(a.root)
    expect(status).toMatchObject({ state: 'attention', attention: 'conflict', message: STOP })
    expect(status.merged).toBeUndefined()
    expect(vault(a.root)).toEqual(before)
    expect(await a.git('rev-parse', 'HEAD')).toBe(head)
    expect(await a.git('status')).not.toMatch(/rebase in progress/i)
    expect((await a.git('rev-parse', '--verify', '-q', BEFORE_MERGE_REF)) === '').toBe(true)
  }

  // YAZ-4615 D4, D9 (reversing YAZ-3028 D4/D12 for pages): a page no longer stops the vault's sync.
  const PAGE = (comments: string) => `---\ntitle: Plan\n${comments === '' ? '' : `comments:\n${comments}`}---\nline one\nline two\n`
  const entry = (id: string, n: number, at: string, body: string, by?: string) =>
    `  - id: ${id}\n    n: ${n}\n    at: ${at}\n${by === undefined ? '' : `    by: ${by}\n`}    body: ${body}\n`

  it('YAZ-4615 D4: two people comment on one page between syncs — both comments stay, and my clashing #2 becomes #3', async () => {
    const one = entry('aaaa0001', 1, '2026-11-01T10:00:00Z', 'First')
    const { a, b } = await twoMachines({ 'plan.md': PAGE(one) })
    await b.write('plan.md', PAGE(one + entry('bbbb0002', 2, '2026-11-02T10:00:00Z', 'From Sam', 'sam')))
    await a.write('plan.md', PAGE(one + entry('cccc0003', 2, '2026-11-02T11:00:00Z', 'From me', 'yaseen')))
    const status = await meet(a, b)
    expect(status.merged).toEqual([{ path: 'plan.md', author: 'Sam', clashes: 0, kind: 'page', title: 'Plan', renumbered: [{ from: '#2', to: '#3' }] }])
    const list = readComments(a.read('plan.md'))
    expect(list.map((c) => [c.id, c.n, c.body])).toEqual([
      ['aaaa0001', 1, 'First'],
      ['bbbb0002', 2, 'From Sam'],
      ['cccc0003', 3, 'From me'],
    ])
    expect(a.read('plan.md')).toContain('---\nline one\nline two\n')
  })

  it('YAZ-4615 D4: a resolve on one machine and a reply on the other merge key by key; an edit beats a delete', async () => {
    const one = entry('aaaa0001', 1, '2026-11-01T10:00:00Z', 'First')
    const two = entry('dddd0004', 2, '2026-11-01T11:00:00Z', 'Second')
    const { a, b } = await twoMachines({ 'plan.md': PAGE(one + two) })
    // Sam resolves #1 and deletes #2; I reply to #1 and edit #2.
    await b.write('plan.md', PAGE(one.replace('    body: First', '    resolved: 2026-11-02T09:00:00Z\n    resolved_by: sam\n    body: First')))
    await a.write('plan.md', PAGE(one + two.replace('body: Second', 'body: Second, edited') + `  - id: eeee0005\n    n: 1\n    at: 2026-11-02T10:00:00Z\n    reply_to: aaaa0001\n    body: Reply\n`))
    await meet(a, b)
    const list = readComments(a.read('plan.md'))
    expect(list.find((c) => c.id === 'aaaa0001')).toMatchObject({ resolved: '2026-11-02T09:00:00Z', resolved_by: 'sam' })
    expect(list.find((c) => c.id === 'dddd0004')?.body).toBe('Second, edited')
    expect(list.find((c) => c.id === 'eeee0005')?.reply_to).toBe('aaaa0001')
  })

  it('YAZ-4615 D9: a page whose text changed on both machines keeps both — theirs at the path with every comment, mine beside it with none — and sync goes on', async () => {
    const one = entry('aaaa0001', 1, '2026-11-01T10:00:00Z', 'First')
    const { a, b } = await twoMachines({ 'plan.md': PAGE(one) })
    await b.write('plan.md', PAGE(one).replace('line one', 'line one CHANGED ON B'))
    await a.write('plan.md', PAGE(one + entry('cccc0003', 2, '2026-11-02T11:00:00Z', 'Mine')).replace('line one', 'line one CHANGED ON A'))
    const status = await meet(a, b)
    const copy = status.merged?.[0]?.copy ?? ''
    expect(copy).toMatch(/^plan \(conflict, .+\)\.md$/)
    expect(status.merged?.[0]).toMatchObject({ path: 'plan.md', kind: 'page' })
    expect(a.read('plan.md')).toContain('line one CHANGED ON B')
    expect(readComments(a.read('plan.md')).map((c) => c.id)).toEqual(['aaaa0001', 'cccc0003'])
    expect(a.read(copy)).toBe('---\ntitle: Plan\n---\nline one CHANGED ON A\nline two\n')
    // The next pass on each side has nothing left to settle.
    expect((await syncPass(a.root)).state).toBe('synced')
  })

  it('YAZ-4615 D9: a page conflict and a drawing conflict in one pass are both settled', async () => {
    const { a, b } = await twoMachines({ 'page.md': 'x\n', 'b.excalidraw': board([r1, r2]) })
    await b.write('page.md', 'sam\n')
    await b.write('b.excalidraw', board([{ ...r1, x: 7, version: 2, updated: 2000 }, r2]))
    await a.write('page.md', 'me\n')
    await a.write('b.excalidraw', board([r1, { ...r2, x: 13, version: 2, updated: 2000 }]))
    const status = await meet(a, b)
    expect(shapesOf(a.read('b.excalidraw')).map((e) => e.x)).toEqual([7, 13])
    expect(a.read('page.md')).toBe('sam\n')
    expect(a.read(status.merged?.find((m) => m.kind === 'page')?.copy ?? '')).toBe('me\n')
  })

  it('YAZ-4615 D9: a page deleted on one machine and edited on the other keeps the edit', async () => {
    const { a, b } = await twoMachines({ 'page.md': 'x\n' })
    await b.remove('page.md')
    await a.write('page.md', 'edited\n')
    await meet(a, b)
    expect(a.read('page.md')).toBe('edited\n')
  })

  it('YAZ-4615 D9 (audit 8): a page whose `comments` is a value of the user\'s own keeps both whole files, and sync goes on', async () => {
    const { a, b } = await twoMachines({ 'odd.md': '---\ncomments: "my own"\n---\nx\n' })
    await b.write('odd.md', '---\ncomments: "sam"\n---\nx\n')
    await a.write('odd.md', '---\ncomments: "me"\n---\nx\n')
    const status = await meet(a, b)
    const copy = status.merged?.[0]?.copy ?? ''
    expect(a.read('odd.md')).toBe('---\ncomments: "sam"\n---\nx\n')
    expect(a.read(copy)).toBe('---\ncomments: "me"\n---\nx\n')
  })

  it('YAZ-4615 D9 (audit 9): a folder\'s hidden `.folder.md` gets a copy the sidebar shows', async () => {
    const { a, b } = await twoMachines({ 'f/.folder.md': '---\ntitle: F\n---\nbase\n' })
    await b.write('f/.folder.md', '---\ntitle: F\n---\nsam\n')
    await a.write('f/.folder.md', '---\ntitle: F\n---\nme\n')
    const status = await meet(a, b)
    expect(status.merged?.[0]?.copy).toMatch(/^f\/folder \(conflict, .+\)\.md$/)
  })

  it('YAZ-4615 D1: the people file merges card by card — the newer card wins', async () => {
    const card = (name: string, updated: string) => ({ name, picture: null, updated })
    const file = (people: Record<string, unknown>) => `${JSON.stringify({ version: 1, people }, null, 2)}\n`
    const { a, b } = await twoMachines({ '.yaseendocs/people.json': file({ sam: card('Sam', '2026-11-01T00:00:00Z') }) })
    await b.write('.yaseendocs/people.json', file({ sam: card('Sam B', '2026-11-03T00:00:00Z') }))
    await a.write('.yaseendocs/people.json', file({ sam: card('Sam A', '2026-11-02T00:00:00Z'), yaseen: card('Yaseen', '2026-11-02T00:00:00Z') }))
    await meet(a, b)
    expect(JSON.parse(a.read('.yaseendocs/people.json')).people).toEqual({ sam: card('Sam B', '2026-11-03T00:00:00Z'), yaseen: card('Yaseen', '2026-11-02T00:00:00Z') })
  })

  it('D12: another .yaseendocs/ config file changed on both stops, rather than silently keeping one side', async () => {
    const { a, b } = await twoMachines({ '.yaseendocs/properties.json': '{"x": 0}\n' })
    await b.write('.yaseendocs/properties.json', '{"x": 1}\n')
    await a.write('.yaseendocs/properties.json', '{"x": 2}\n')
    await stopsUntouched(a, b)
  })

  describe('YAZ-5483: a settings file in .yaseendocs/ merges key by key and never stops sync', () => {
    const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
    const SF = '.yaseendocs/show-ids.json'

    it('both sides change different keys: both changes are kept', async () => {
      const { a, b } = await twoMachines({ [SF]: json({ search: 'always', title: true, files: 'off' }) })
      await b.write(SF, json({ search: 'match', title: true, files: 'off' }))
      await a.write(SF, json({ search: 'always', title: false, files: 'off' }))
      expect((await meet(a, b)).state).toBe('synced')
      expect(JSON.parse(a.read(SF))).toEqual({ search: 'match', title: false, files: 'off' })
    })

    it("both sides change the same key: the remote's value wins, and the other keys still merge", async () => {
      const { a, b } = await twoMachines({ [SF]: json({ search: 'always', title: true, files: 'off' }) })
      await b.write(SF, json({ search: 'always', title: true, files: 'full' }))
      await a.write(SF, json({ search: 'match', title: true, files: 'number' }))
      expect((await meet(a, b)).state).toBe('synced')
      expect(JSON.parse(a.read(SF))).toEqual({ search: 'match', title: true, files: 'full' })
    })

    it('one side deletes a key (back to the default), the other changes another: the delete stays', async () => {
      const F = '.yaseendocs/text-formatting.json'
      const { a, b } = await twoMachines({ [F]: json({ version: 1, h1: { size: 30 }, h2: { bold: true } }) })
      await b.write(F, json({ version: 1, h2: { bold: true } }))
      await a.write(F, json({ version: 1, h1: { size: 30 }, h2: { bold: true, underline: true } }))
      expect((await meet(a, b)).state).toBe('synced')
      expect(JSON.parse(a.read(F))).toEqual({ version: 1, h2: { bold: true, underline: true } })
    })

    it('malformed JSON on one side does not stop sync, and the valid side is kept', async () => {
      const F = '.yaseendocs/review.json'
      const { a, b } = await twoMachines({ [F]: json({ enabled: true, buttons: 2 }) })
      await b.write(F, '{"enabled": true, "buttons": 4,\n')
      await a.write(F, json({ enabled: false, buttons: 2 }))
      expect((await meet(a, b)).state).toBe('synced')
      expect(JSON.parse(a.read(F))).toEqual({ enabled: false, buttons: 2 })
    })

    it('a file both Macs made at once (the first-run seed) merges, and a file of a later build is covered by the rule', async () => {
      const F = '.yaseendocs/daily-pages.json'
      const { a, b } = await twoMachines({ 'x.md': 'x\n' })
      await b.write(F, json({ folder: 'Daily', format: 'YYYY-MM-DD' }))
      await a.write(F, json({ folder: 'Journal', template: 'T.md' }))
      expect((await meet(a, b)).state).toBe('synced')
      expect(JSON.parse(a.read(F))).toEqual({ folder: 'Daily', format: 'YYYY-MM-DD', template: 'T.md' })
    })
  })

  it('lossless: a drawing merge that cannot be committed aborts to a byte-identical tree, and keeps a save made mid-rebase', async () => {
    const { a, b } = await twoMachines({ 'b.excalidraw': board([r1, r2]), 'other.md': 'x\n' })
    await b.write('b.excalidraw', board([{ ...r1, x: 7, version: 2, updated: 2000 }, r2]))
    await a.write('b.excalidraw', board([r1, { ...r2, x: 13, version: 2, updated: 2000 }]))
    await a.write('other.md', 'saved before\n')
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.git('add', '-A')
    await a.git('commit', '-m', 'local work')
    // A user hook that refuses any commit made while a rebase is stopped — and, standing in for the
    // app's autosave, writes a page exactly then. The merge cannot be committed, so the pass aborts.
    await writeFile(path.join(a.root, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\nif [ -d "$(git rev-parse --git-dir)/rebase-merge" ]; then echo "saved mid-rebase" > other.md; exit 1; fi\n`, { mode: 0o755 })
    const before = vault(a.root)
    const status = await syncPass(a.root)
    expect(status).toMatchObject({ state: 'attention', attention: 'conflict' })
    expect(vault(a.root)).toEqual({ ...before, 'other.md': 'saved mid-rebase\n' })
    expect(await a.git('status')).not.toMatch(/rebase in progress/i)
    // A merge that never landed does not move "your version before the merge" (Version history).
    expect(await a.git('rev-parse', '--verify', '-q', BEFORE_MERGE_REF)).toBe('')
  })

  it('YAZ-3044 A1: a page autosaved between the commit and the rebase is never touched — the pass says pending, and the next one syncs it', async () => {
    const { a, b } = await twoMachines({ 'page.md': 'one\n', 'other.md': 'x\n' })
    await b.write('other.md', 'from sam\n')
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.write('page.md', 'typed\n')
    // A git that stands in for the app's autosave: just before `rebase @{u}` runs, the page is saved
    // again — after the pass's commit, so git refuses to start the rebase. A hard link outside the
    // vault pins the saved file's inode: any rewrite (a checkout, a copy put back) would break it.
    const real = await requireGit()
    const dir = await mkdtemp(path.join(tmpdir(), 'mdapp-autosave-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const probe = path.join(dir, 'probe')
    const wrapper = path.join(dir, 'git')
    await writeFile(
      wrapper,
      `#!/bin/sh\nif [ "$1" = rebase ] && [ "$2" = '@{u}' ]; then printf 'autosaved\\n' > page.md; ln -f page.md '${probe}'; fi\nexec '${real}' "$@"\n`,
      { mode: 0o755 },
    )

    const status = await syncPass(a.root, { candidates: [wrapper] })

    expect(a.read('page.md')).toBe('autosaved\n')
    expect(statSync(path.join(a.root, 'page.md')).ino).toBe(statSync(probe).ino)
    expect(statSync(path.join(a.root, 'page.md')).nlink).toBe(2)
    expect(status.state).toBe('pending')
    expect(status.message).toMatch(/cannot rebase/i)
    expect(await a.git('status')).not.toMatch(/rebase in progress/i)
    // The retry: the save is committed, the rebase runs, and both machines agree.
    expect((await syncPass(a.root)).state).toBe('synced')
    expect((await syncPass(b.root)).state).toBe('synced')
    expect(vault(b.root)).toEqual(vault(a.root))
    expect(a.read('page.md')).toBe('autosaved\n')
    expect(a.read('other.md')).toBe('from sam\n')
  })
})

describe('withLines (the append-only rule for `.git/info/attributes`)', () => {
  it('creates, appends without rewriting a line, adds a missing newline, and is a no-op when every entry is there', () => {
    expect(withLines(null, ['*.drawio -merge'])).toBe('*.drawio -merge\n')
    expect(withLines('', ['*.drawio -merge'])).toBe('*.drawio -merge\n')
    expect(withLines('*.md text\n', ['*.drawio -merge'])).toBe('*.md text\n*.drawio -merge\n')
    expect(withLines('*.md text', ['*.drawio -merge'])).toBe('*.md text\n*.drawio -merge\n')
    expect(withLines('  *.drawio -merge  \n', ['*.drawio -merge'])).toBeNull()
    expect(withLines('a\n', ['a', 'b'])).toBe('a\nb\n')
  })
})

describe('YAZ-6828 W1 & W3: once-marker settlement and frontmatter page-id auto-merge', () => {
  it('W1: auto-settles conflicting `.yaseendocs/once/*.json` timestamps without aborting sync', async () => {
    const { a, b } = await twoMachines({ 'note.md': 'hello\n' })
    await b.write('.yaseendocs/once/card-titles.json', '{"moved":"2026-12-07T10:00:00.000Z"}\n')
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.write('.yaseendocs/once/card-titles.json', '{"moved":"2026-12-07T10:00:05.000Z"}\n')

    const status = await syncPass(a.root)
    expect(status.state).toBe('synced')
    expect(a.read('.yaseendocs/once/card-titles.json')).toBe('{"moved":"2026-12-07T10:00:00.000Z"}\n')
    expect(status.merged).toBeUndefined()
  })

  it('W3: auto-merges conflicting frontmatter `id:` lines when base had no vault ID and no other file links to mine', async () => {
    const { a, b } = await twoMachines({
      '.yaseendocs/ids.json': '{"enabled":true,"letters":"YAZ"}\n',
      'agent.md': '# Spec\n\nLine 1\nLine 2\nLine 3\n',
    })
    await b.write('agent.md', '---\nid: YAZ-10\n---\n# Spec\n\nLine 1 remote\nLine 2\nLine 3\n')
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.write('agent.md', '---\nid: YAZ-11\n---\n# Spec\n\nLine 1\nLine 2\nLine 3 local\n')

    const status = await syncPass(a.root)
    expect(status.state).toBe('synced')
    expect(Object.keys(vault(a.root)).filter((k) => k.includes('conflict'))).toEqual([])
    expect(a.read('agent.md')).toBe('---\nid: YAZ-10\n---\n# Spec\n\nLine 1 remote\nLine 2\nLine 3 local\n')
  })

  it('W3: refuses auto-merge and falls back to keep-both when another local file references mine’s dropped ID', async () => {
    const { a, b } = await twoMachines({
      '.yaseendocs/ids.json': '{"enabled":true,"letters":"YAZ"}\n',
      'agent.md': '# Spec\n\nBody\n',
    })
    await b.write('agent.md', '---\nid: YAZ-10\n---\n# Spec\n\nBody\n')
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.write('agent.md', '---\nid: YAZ-11\n---\n# Spec\n\nBody\n')
    await a.write('index.md', '---\nid: YAZ-12\n---\nSee [[YAZ-11]].\n')

    const status = await syncPass(a.root)
    expect(status.state).toBe('synced')
    const copies = Object.keys(vault(a.root)).filter((k) => k.includes('conflict'))
    expect(copies).toHaveLength(1)
    expect(a.read('agent.md')).toContain('id: YAZ-10')
    expect(a.read(copies[0]!)).toContain('id: YAZ-11')
  })

  it('W3 (YAZ-6840): refuses auto-merge when a LATER un-replayed offline commit references mine’s dropped ID', async () => {
    const { a, b } = await twoMachines({
      '.yaseendocs/ids.json': '{"enabled":true,"letters":"YAZ"}\n',
      'agent.md': '# Spec\n\nBody\n',
    })
    await b.write('agent.md', '---\nid: YAZ-10\n---\n# Spec\n\nBody\n')
    expect((await syncPass(b.root)).state).toBe('synced')

    // Offline Commit 1 stamps YAZ-11 on agent.md; Offline Commit 2 creates ref.md linking to [[YAZ-11]].
    await a.write('agent.md', '---\nid: YAZ-11\n---\n# Spec\n\nBody\n')
    await a.git('add', '-A')
    await a.git('commit', '-m', 'offline stamp')
    await a.write('ref.md', '---\nid: YAZ-12\n---\nSee [[YAZ-11]].\n')
    await a.git('add', '-A')
    await a.git('commit', '-m', 'offline link')

    const status = await syncPass(a.root)
    expect(status.state).toBe('synced')
    const copies = Object.keys(vault(a.root)).filter((k) => k.includes('conflict'))
    expect(copies).toHaveLength(1)
    expect(a.read('agent.md')).toContain('id: YAZ-10')
    expect(a.read(copies[0]!)).toContain('id: YAZ-11')
    expect(a.read('ref.md')).toContain('[[YAZ-11]]')
  })

  it('W3 (YAZ-6840): skips auto-merge for a file owned by a nested vault with its own ids.json', async () => {
    const { a, b } = await twoMachines({
      '.yaseendocs/ids.json': '{"enabled":true,"letters":"YAZ"}\n',
      'nested/.yaseendocs/ids.json': '{"enabled":false}\n',
      'nested/page.md': '# Nested\n\nBody\n',
    })
    await b.write('nested/page.md', '---\nid: YAZ-10\n---\n# Nested\n\nBody\n')
    expect((await syncPass(b.root)).state).toBe('synced')
    await a.write('nested/page.md', '---\nid: YAZ-11\n---\n# Nested\n\nBody\n')

    const status = await syncPass(a.root)
    expect(status.state).toBe('synced')
    const copies = Object.keys(vault(a.root)).filter((k) => k.includes('conflict'))
    expect(copies).toHaveLength(1)
    expect(a.read('nested/page.md')).toContain('id: YAZ-10')
    expect(a.read(copies[0]!)).toContain('id: YAZ-11')
  })
})
