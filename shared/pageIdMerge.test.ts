import { describe, expect, it } from 'vitest'
import { planPageIdMerge } from './pageIdMerge'

describe('planPageIdMerge (YAZ-6828 W3)', () => {
  const letters = ['YAZ', 'OLD']

  it('adopts theirs id on mine when base had no vault id and both sides stamped different vault ids', () => {
    const base = '# Notes\n\nHello\n'
    const theirs = '---\nid: YAZ-10\n---\n# Notes\n\nHello\n'
    const mine = '---\nid: YAZ-11\n---\n# Notes\n\nHello\n'
    const plan = planPageIdMerge(base, theirs, mine, letters)
    expect(plan).not.toBeNull()
    expect(plan!.droppedId).toBe('YAZ-11')
    expect(plan!.mine).toBe(theirs)
  })

  it('preserves non-overlapping body edits when uniting ids', () => {
    const base = '---\ntitle: Spec\n---\nline 1\nline 2\nline 3\n'
    const theirs = '---\ntitle: Spec\nid: YAZ-10\n---\nline 1 remote\nline 2\nline 3\n'
    const mine = '---\ntitle: Spec\nid: YAZ-11\n---\nline 1\nline 2\nline 3 local\n'
    const plan = planPageIdMerge(base, theirs, mine, letters)
    expect(plan).not.toBeNull()
    expect(plan!.droppedId).toBe('YAZ-11')
    expect(plan!.mine).toContain('id: YAZ-10')
    expect(plan!.mine).toContain('line 3 local')
  })

  it('handles add/add (base === null) when bodies and non-id properties match', () => {
    const theirs = '---\nid: YAZ-10\ntitle: Same\n---\nBody\n'
    const mine = '---\nid: YAZ-11\ntitle: Same\n---\nBody\n'
    const plan = planPageIdMerge(null, theirs, mine, letters)
    expect(plan).not.toBeNull()
    expect(plan!.droppedId).toBe('YAZ-11')
    expect(plan!.mine).toBe(theirs)
  })

  it('returns null for add/add (base === null) when bodies differ', () => {
    const theirs = '---\nid: YAZ-10\n---\nBody A\n'
    const mine = '---\nid: YAZ-11\n---\nBody B\n'
    expect(planPageIdMerge(null, theirs, mine, letters)).toBeNull()
  })

  it('returns null when base already had a vault id', () => {
    const base = '---\nid: YAZ-9\n---\nBody\n'
    const theirs = '---\nid: YAZ-10\n---\nBody\n'
    const mine = '---\nid: YAZ-11\n---\nBody\n'
    expect(planPageIdMerge(base, theirs, mine, letters)).toBeNull()
  })

  it('returns null when both sides already hold the same vault id or invalid frontmatter', () => {
    expect(planPageIdMerge('Body\n', '---\nid: YAZ-10\n---\nBody\n', '---\nid: yaz-10\n---\nBody\n', letters)).toBeNull()
    expect(planPageIdMerge('Body\n', '---\nid: [broken\n---\nBody\n', '---\nid: YAZ-11\n---\nBody\n', letters)).toBeNull()
  })
})
