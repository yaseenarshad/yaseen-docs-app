import { describe, expect, it } from 'vitest'
import { indexRecord } from './indexRecord'
import { isSyncConflictCopy, originalCandidatesOfSyncConflictCopy, originalOfSyncConflictCopy, plainConflictRecord } from './syncConflict'

describe('syncConflict helpers (YAZ-5056, YAZ-6828)', () => {
  it('recognizes AutoSync, Docs-sync, numbered, hidden, board, and parenthesized-hostname conflict copies', () => {
    expect(isSyncConflictCopy('/v/Note (conflict Yasins-BIG-Macbook-Pro, 2026-12-07).md')).toBe(true)
    expect(isSyncConflictCopy('/v/Note (conflict Mac-B, 2026-11-13 2).md')).toBe(true)
    expect(isSyncConflictCopy('/v/Note (conflict, 2026-11-13).md')).toBe(true)
    expect(isSyncConflictCopy('/v/Note (conflict MacBook Pro (2), 2026-12-07).md')).toBe(true)
    expect(isSyncConflictCopy('/v/.folder (conflict Yasins-BIG-Macbook-Pro, 2026-12-07).md')).toBe(true)
    expect(isSyncConflictCopy('/v/Board (conflict, 2026-09-23).excalidraw')).toBe(true)
    expect(isSyncConflictCopy('/v/Note.md')).toBe(false)
    expect(isSyncConflictCopy('/v/Note (draft, 2026-12-07).md')).toBe(false)
    expect(isSyncConflictCopy('/v/Note (conflict).md')).toBe(false)
    expect(isSyncConflictCopy('/v/Note (conflict , 2026-12-07).md')).toBe(false)
    expect(isSyncConflictCopy('/v/Note (conflict (2), 2026-12-07).md')).toBe(true)
  })

  it('runs in linear time on non-matching filenames containing "(conflict " (YAZ-6838 ReDoS regression)', () => {
    const start = performance.now()
    expect(isSyncConflictCopy('/v/Meeting Notes (conflict resolution and negotiation strategy).md')).toBe(false)
    expect(isSyncConflictCopy(`/v/Note (conflict ${'a'.repeat(500)}.md`)).toBe(false)
    expect(isSyncConflictCopy(`/v/Note (conflict ${'(a)'.repeat(200)}.md`)).toBe(false)
    expect(performance.now() - start).toBeLessThan(100)
  })

  it('derives the original sibling path and hidden-dot candidate', () => {
    expect(originalOfSyncConflictCopy('/v/sub/Note (conflict MacBook Pro (2), 2026-12-07).md')).toBe('/v/sub/Note.md')
    expect(originalOfSyncConflictCopy('/v/sub/.folder (conflict Pro, 2026-12-07).md')).toBe('/v/sub/.folder.md')
    expect(originalOfSyncConflictCopy('/v/sub/Note.md')).toBeNull()

    expect(originalCandidatesOfSyncConflictCopy('/v/sub/folder (conflict, 2026-12-07).md')).toEqual([
      '/v/sub/folder.md',
      '/v/sub/.folder.md',
    ])
    expect(originalCandidatesOfSyncConflictCopy('/v/sub/.folder (conflict Pro, 2026-12-07).md')).toEqual([
      '/v/sub/.folder.md',
    ])
    expect(originalCandidatesOfSyncConflictCopy('/v/sub/Note.md')).toEqual([])
  })

  it('plainConflictRecord strips id, cards, kind, inlineDrawings, aliases, links, and embeds while keeping filename title', () => {
    const raw = indexRecord(
      {
        path: '/v/Note (conflict Pro, 2026-12-07).md',
        name: 'Note (conflict Pro, 2026-12-07).md',
        basename: 'Note (conflict Pro, 2026-12-07)',
        folder: '',
        ext: 'md',
        size: 200,
        ctime: 1000,
        mtime: 2000,
      },
      '---\nid: YAZ-12\ntitle: Original Title\nkind: card\naliases: [AliasA]\nalso_in: [YAZ-99]\n---\nSee [[YAZ-1]] and ![[YAZ-2]].\n\n```card\nFront\n---\nBack\n```\n<!-- card: YAZ-13 -->\n',
    )
    expect(raw.id).toBe('YAZ-12')
    expect(raw.kind).toBe('card')
    expect(raw.cards).toHaveLength(1)
    expect(raw.aliases).toEqual(['AliasA'])
    expect(raw.properties.also_in).toEqual(['YAZ-99'])
    expect(raw.links).toContain('YAZ-1')
    expect(raw.embeds).toContain('YAZ-2')

    const plain = plainConflictRecord(raw)
    expect(plain.id).toBeUndefined()
    expect(plain.cards).toBeUndefined()
    expect(plain.kind).toBeUndefined()
    expect(plain.inlineDrawings).toBeUndefined()
    expect(plain.properties.also_in).toBeUndefined()
    expect(plain.aliases).toEqual([])
    expect(plain.links).toEqual([])
    expect(plain.embeds).toEqual([])
    expect(plain.title).toBe('Note (conflict Pro, 2026-12-07)')
    expect(plain.path).toBe(raw.path)
  })
})
