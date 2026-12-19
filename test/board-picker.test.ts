import { describe, expect, it } from 'vitest'
import { boardData } from '../src/server/data'
import { doorData } from '../src/worker/door-data'
import { discovery, type FoundBot } from '../src/worker/discovery'
import { FOUND } from './answer-fixtures'

const first = { ...FOUND, host: { key: 'local', label: 'Host-A', args: [] } }
const second = {
  bot: { ...FOUND.bot, id: 'two' },
  host: { key: 'env-b', label: 'Host-B', args: ['--environment=env-b'] },
}

function local(bots: FoundBot[]) {
  const reads: string[][] = []
  const data = doorData({
    discovery: { ...discovery(async () => ({})), all: async () => bots },
    read: async (args) => {
      reads.push(args)
      return { chats: [], items: [], worktrees: [] }
    },
    overviews: async () => ({ bots: [], others: 0 }),
    log: () => undefined,
    jump: async () => undefined,
  })
  return { data, reads }
}

describe('the Board picker', () => {
  it('labels only same-name bots on different computers and still reads by ID after a reorder', async () => {
    const roster = [first, second, { ...second, bot: { ...second.bot, id: 'three', name: 'Tern' } }]
    const { data, reads } = local(roster)
    const expected = [
      { id: first.bot.id, name: 'Nova', hostLabel: 'Host-A' },
      { id: 'two', name: 'Nova', hostLabel: 'Host-B' },
      { id: 'three', name: 'Tern' },
    ]
    expect(await data.bots()).toEqual(expected)
    roster.reverse()
    expect(await data.bots()).toEqual(expected.reverse())
    expect((await data.snapshot('two', 'today', false)).bot).toMatchObject({ id: 'two', hostKey: 'env-b' })
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.every((args) => args.includes('--environment=env-b'))).toBe(true)
    reads.length = 0
    expect((await data.snapshot(first.bot.id, 'today', false)).bot.hostKey).toBe('local')
    expect(reads.some((args) => args.includes('--environment=env-b'))).toBe(false)
  })

  it('keeps mirrored IDs, paths and routing keys out of the display labels', async () => {
    const mirror = { ...second, bot: first.bot }
    expect(await local([first, mirror]).data.bots()).toEqual([{ id: first.bot.id, name: 'Nova' }])
    for (const label of ['folder/file', second.host.key]) {
      const { data } = local([first, { ...second, host: { ...second.host, label } }])
      expect((await data.bots())[1]).toEqual({ id: 'two', name: 'Nova' })
    }
  })

  it('keeps the network server roster limited to id and name', async () => {
    const server = boardData(
      async () => ({ bots: [{ id: 'one', name: 'Nova', hostLabel: 'Host-A', hostKey: 'env-a' }] }),
      () => 'Host-A',
      () => undefined,
    )
    expect(await server.bots()).toEqual([{ id: 'one', name: 'Nova' }])
  })
})
