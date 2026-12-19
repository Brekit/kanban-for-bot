// The sender terminal when Orca does not answer (stopped, slow): that says nothing about the terminal,
// so no second terminal is made and the send itself is what ends unknown or refused.
import { describe, expect, it } from 'vitest'
import { sender, type Exec, type SenderHost } from '../src/worker/answer-send'

const host: SenderHost = { focused: async () => 'id:w1', local: async () => ['id:w1'] }
const handle = 'term_1'

describe('the sender terminal while Orca gives no clear answer', () => {
  it('keeps using the remembered terminal when listing times out', async () => {
    const calls: string[][] = []
    let listed = 0
    const exec: Exec = async (args) => {
      calls.push(args)
      if (args[1] === 'create') return { kind: 'ok', json: { result: { terminal: { handle } } } }
      return ++listed === 1 ? { kind: 'ok', json: { result: { terminals: [] } } } : { kind: 'unknown', orcaRequestId: null }
    }
    const from = sender(exec, host, () => undefined)
    expect(await from.ensure()).toBe(handle)
    expect(await from.ensure()).toBe(handle)
    expect(calls.filter((c) => c[1] === 'create')).toHaveLength(1)
  })
  it('does not create a terminal when the first listing gives no clear answer', async () => {
    const calls: string[][] = []
    const exec: Exec = async (args) => {
      calls.push(args)
      return { kind: 'unknown', orcaRequestId: null }
    }
    await expect(sender(exec, host, () => undefined).ensure()).rejects.toMatchObject({ code: 'not_sent' })
    expect(calls.some((c) => c[1] === 'create')).toBe(false)
  })
  it('still finds a live terminal by title when Orca answers', async () => {
    const exec: Exec = async () => ({
      kind: 'ok',
      json: { result: { terminals: [{ verdict: 'live', handle, title: 'Kanban for Bot: answers go out from here (nothing is typed here)' }] } },
    })
    expect(await sender(exec, host, () => undefined).ensure()).toBe(handle)
  })
})

describe('the sender terminal when no workspace can be asked about', () => {
  it('says "not sent" when Orca does not answer about workspaces, and "no workspace" when it says there is none', async () => {
    const exec: Exec = async () => ({ kind: 'ok', json: { result: { terminals: [] } } })
    const silent: SenderHost = { focused: () => Promise.reject(Error('late')), local: () => Promise.reject(Error('late')) }
    await expect(sender(exec, silent, () => undefined).ensure()).rejects.toMatchObject({ code: 'not_sent' })
    const none: SenderHost = { focused: async () => null, local: async () => [] }
    await expect(sender(exec, none, () => undefined).ensure()).rejects.toMatchObject({ code: 'no_workspace' })
  })
})

describe('which workspace the sender terminal is made in first', () => {
  it('knows a workspace of this computer by its id, however Orca writes it, and not one of a server', async () => {
    const { isLocalId } = await import('../src/worker/answers')
    expect(isLocalId('folder:abc', ['abc', 'def'])).toBe(true)
    expect(isLocalId('id:repo::/work/a', ['repo::/work/a'])).toBe(true)
    expect(isLocalId('folder:zzz', ['abc', 'def'])).toBe(false)
    expect(isLocalId('folder:abc', [])).toBe(false)
  })
})
