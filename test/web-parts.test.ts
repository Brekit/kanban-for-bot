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
