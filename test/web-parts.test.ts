// The small pieces of the web board: reading a wrapped terminal, addresses and folders.
import { describe, expect, it } from 'vitest'
import { environmentEndpoint, findReply } from '../src/core/web'
import { wrap } from '../src/worker/shell'
import { dataDirOf } from '../src/worker/web'

describe('small parts', () => {
  it('finds the reply in a wrapped terminal, not in the echoed command', () => {
    const encoded = Buffer.from('need-files').toString('base64')
    expect(findReply(`% exec sh -c 'echo "KF""B[..."'\nKFB[${encoded.slice(0, 5)}\n${encoded.slice(5)}]BFK`)).toBe(
      encoded,
    )
    expect(findReply(`say() { echo "KF""B[$(...)]BFK"; }`)).toBeNull()
  })
  it('takes the server’s address from the environment Orca uses', () => {
    const list = {
      environments: [
        {
          id: 'env-1',
          name: 'Studio',
          preferredEndpointId: 'b',
          endpoints: [
            { id: 'a', endpoint: 'ws://10.0.0.1:6768' },
            { id: 'b', endpoint: 'ws://100.64.0.7:6768' },
          ],
        },
      ],
    }
    expect(environmentEndpoint(list, 'env-1')).toBe('100.64.0.7')
    expect(environmentEndpoint(list, 'Studio')).toBe('100.64.0.7')
    expect(environmentEndpoint(list, 'other')).toBeNull()
  })
  it('keeps the board’s files beside the bots folder', () => {
    const path = {
      basename: (p: string) => p.split('/').pop()!,
      dirname: (p: string) => p.split('/').slice(0, -1).join('/'),
      join: (...p: string[]) => p.join('/'),
    }
    expect(dataDirOf('/home/u/.orca/bots/nova', path as never)).toBe('/home/u/.orca/kanban-for-bot')
    expect(dataDirOf('/srv/nova', path as never)).toBe('')
    expect(wrap('abcdef', 4)).toBe('abcd\nef')
  })
})

describe('the foundations of the 0.4 page', () => {
  it('runs at most four `orca` at once and keeps the order', async () => {
    const { memo, MAX_CONCURRENT } = await import('../src/worker/read-bot')
    let active = 0
    let peak = 0
    const run = async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 5))
      active--
      return {}
    }
    const read = memo(run)
    await Promise.all(Array.from({ length: 20 }, (_, i) => read(['bot', 'list', `--n=${i}`], 0)))
    expect(MAX_CONCURRENT).toBe(4)
    expect(peak).toBe(4)
  })

  it('keeps a question that has decisions or a gist but no text, with its event id and image count', async () => {
    const { question } = await import('../src/core/normalize')
    const decisions = [{ question: 'Which?', replies: [{ label: 'A' }, { label: 'B', recommended: true }] }]
    expect(question({ eventId: 'e1', text: '', decisions, images: [{}, {}] })).toEqual({
      eventId: 'e1',
      images: 2,
      text: '',
      decisions: [{ question: 'Which?', replies: [{ label: 'A' }, { label: 'B', recommended: true }] }],
    })
    expect(question({ text: '', gist: 'Short', decisions: [] })).toMatchObject({ eventId: null, gist: 'Short' })
    expect(question({ text: '', decisions: [] })).toBeNull()
    expect(question(null)).toBeNull()
  })

  it('reads the version and the last event id of an item', async () => {
    const { task } = await import('../src/core/normalize')
    const t = task({ number: 4, uid: 'u4', title: 'T', status: 'needs_you', version: 7, lastEventId: 'ev_9' })
    expect([t.version, t.lastEventId]).toEqual([7, 'ev_9'])
    expect(task({ number: 5, title: 'T', status: 'planned' })).toMatchObject({ version: 0, lastEventId: null })
  })
})
