import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tickets as makeTickets, TICKET_MS } from '../src/worker/tickets'

describe('tickets and sessions', () => {
  it('trades a ticket once; the same ticket again is "used", an unknown one "bad"', () => {
    const t = makeTickets()
    const { ticket } = t.issue()
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const first = t.trade(ticket)
    expect(first.ok).toBe(true)
    expect(t.trade(ticket)).toMatchObject({ ok: false, reason: 'ticket_used' })
    expect(t.trade('x'.repeat(43))).toEqual({ ok: false, reason: 'bad_ticket' })
  })

  it('lets a ticket live 60 seconds', () => {
    let now = 1_000
    const t = makeTickets(() => now)
    const { ticket } = t.issue()
    now += TICKET_MS - 1
    expect(t.trade(ticket).ok).toBe(true)
    const late = t.issue()
    now += TICKET_MS
    expect(t.trade(late.ticket)).toEqual({ ok: false, reason: 'bad_ticket' })
    expect(TICKET_MS).toBe(60_000)
  })

  it('knows a session token only from the Authorization header form, and ends it', () => {
    const t = makeTickets()
    const trade = t.trade(t.issue().ticket)
    if (!trade.ok) throw Error('no session')
    expect(t.session(`Bearer ${trade.token}`)?.scopes).toEqual(['read'])
    expect(t.session(trade.token)).toBeNull()
    expect(t.session(`Bearer ${trade.token.slice(1)}a`)).toBeNull()
    t.end(`Bearer ${trade.token}`)
    expect(t.session(`Bearer ${trade.token}`)).toBeNull()
  })

  it('drops the session used longest ago, not the one made first', () => {
    const t = makeTickets()
    const tokens = Array.from({ length: 8 }, () => {
      const r = t.trade(t.issue().ticket)
      if (!r.ok) throw Error('no session')
      return r.token
    })
    expect(t.session(`Bearer ${tokens[0]}`)).not.toBeNull()
    const r = t.trade(t.issue().ticket)
    expect(r.ok).toBe(true)
    expect(t.size().sessions).toBe(8)
    expect(t.session(`Bearer ${tokens[0]}`)).not.toBeNull()
    expect(t.session(`Bearer ${tokens[1]}`)).toBeNull()
  })

  it('never lets presses for tabs take the window’s session, and keeps one window', () => {
    const t = makeTickets()
    const win = t.trade(t.issue(undefined, ['read'], 12, 'window').ticket)
    if (!win.ok) throw Error('no session')
    for (let i = 0; i < 20; i++) expect(t.trade(t.issue().ticket).ok).toBe(true)
    expect(t.size().sessions).toBe(8)
    expect(t.session(`Bearer ${win.token}`)).not.toBeNull()
    // A new window replaces the old one.
    const next = t.trade(t.issue(undefined, ['read'], 12, 'window').ticket)
    if (!next.ok) throw Error('no session')
    expect(t.session(`Bearer ${win.token}`)).toBeNull()
    expect(t.session(`Bearer ${next.token}`)).not.toBeNull()
  })

  it('ends the session born of a ticket when its page goes away', () => {
    const t = makeTickets()
    const issued = t.issue()
    const r = t.trade(issued.ticket)
    if (!r.ok) throw Error('no session')
    expect(t.hasSession(issued.id)).toBe(true)
    t.endFrom(issued.id)
    expect(t.hasSession(issued.id)).toBe(false)
    expect(t.session(`Bearer ${r.token}`)).toBeNull()
  })

  it('keeps at most 8 sessions, dropping the oldest', () => {
    const t = makeTickets()
    const tokens = Array.from({ length: 9 }, () => {
      const r = t.trade(t.issue().ticket)
      if (!r.ok) throw Error('no session')
      return r.token
    })
    expect(t.size().sessions).toBe(8)
    expect(t.session(`Bearer ${tokens[0]}`)).toBeNull()
    expect(t.session(`Bearer ${tokens[8]}`)).not.toBeNull()
    t.clear()
    expect(t.session(`Bearer ${tokens[8]}`)).toBeNull()
  })

  it('says when a ticket was traded, by an id that is not the ticket', async () => {
    const t = makeTickets()
    const { ticket, id } = t.issue()
    expect(ticket).not.toContain(id)
    const waiting = t.wait(id, 2_000)
    expect(t.traded(id)).toBe(false)
    t.trade(ticket)
    expect(await waiting).toBe(true)
    expect(await makeTickets().wait('0'.repeat(16), 30)).toBe(false)
  })

  it('stores digests only: the source keeps no field for a ticket or a token', () => {
    const source = readFileSync(new URL('../src/worker/tickets.ts', import.meta.url), 'utf8')
    expect(source).toMatch(/interface Entry \{\s*hash: Buffer/)
    expect(source).toMatch(/interface Live \{\s*hash: Buffer/)
    expect(source).not.toMatch(/localStorage|writeFile|appendFile/)
  })
})
