import { describe, expect, it } from 'vitest'
import { call, cleanup, up } from './answer-door-fixtures'
import { REQ } from './answer-fixtures'

cleanup()

describe('Demo data on the loopback door', () => {
  it('pins windows, tabs and outstanding tickets to demo until the owner opens a fresh page', async () => {
    const a = await up()
    const tab = await a.session()
    const ticket = a.tickets.issue(undefined, ['read', 'answer'], 12, 'window', { botId: 'live-bot', hostKey: 'env-b' })
    a.tickets.setDemo(true)
    const sample = await a.session()
    expect(sample.reply.json).toMatchObject({ demo: true, scopes: ['read'] })
    a.tickets.setDemo(false)
    const win = await a.post('/api/session', { ticket: ticket.ticket })
    expect(win.json).toMatchObject({ demo: true, window: true, scopes: ['read'] })
    expect(win.json).not.toHaveProperty('bot')
    for (const auth of [tab.auth, sample.auth, { authorization: 'Bearer ' + String(win.json.token) }]) {
      const get = (path: string) => call(a.d.port, 'GET', path, {
        headers: a.here({ ...auth, origin: undefined, 'content-type': undefined }),
      })
      expect((await get('/api/bots')).json).toMatchObject({ demo: true })
      expect((await get('/api/board?bot=live-bot')).json.code).toBe('demo')
      expect((await get('/api/overview')).json.answers).toEqual({ mode: 'off', why: 'demo' })
      for (const path of ['/api/answer', '/api/open', '/api/float']) {
        const reply = await a.post(path, path === '/api/answer' ? REQ() : {}, auth)
        expect([reply.status, reply.json.code]).toEqual([403, 'demo'])
      }
    }
    expect(a.w.sends()).toHaveLength(0)
    expect((await a.session()).reply.json).toMatchObject({ demo: false, scopes: ['read', 'answer'] })
  })

  it('does not release a pending read even if the setting changes twice before it resolves', async () => {
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => (entered = resolve))
    const gate = new Promise<void>((resolve) => (release = resolve))
    const a = await up({ bots: async () => {
      entered()
      await gate
      return [{ id: 'live-bot', name: 'Control title' }]
    } })
    const { auth } = await a.session()
    const request = call(a.d.port, 'GET', '/api/bots', {
      headers: a.here({ ...auth, origin: undefined, 'content-type': undefined }),
    })
    await started
    a.tickets.setDemo(true)
    a.tickets.setDemo(false)
    release()
    const reply = await request
    expect(reply.json).toMatchObject({ demo: true, code: 'demo' })
    expect(reply.text).not.toMatch(/Control title|live-bot/)
  })
})
