// One-time tickets and the sessions they are traded for, for the plugin's loopback door.
//
// A ticket is 32 random bytes in base64url, good for 60 seconds and for one trade. A session token
// is 32 more. Only SHA-256 digests are kept, in memory, and they are compared as digests with
// `timingSafeEqual`; no secret is ever written to a file, a log or an answer.
import type { WindowBoard } from '../protocol'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const TICKET_MS = 60_000
export const MAX_SESSIONS = 8
/** A used ticket is remembered this long, so a copied link that is tried again is told so. */
const USED_MS = 10 * 60_000

export type Scope = 'read' | 'answer'
export interface Session {
  /** Once a page has been used for a demo, only a new ticket may open live data. */
  demo?: boolean
  board?: WindowBoard
  scopes: Scope[]
  /** When the right to answer ends (a read-only session does not end by itself). */
  expiresAt: number | null
  /** The first 8 hex characters of the token's hash: what the journal says, never the token. */
  id: string
  /** Whether the page is the floating window's: its texts then say how to bring the board back to it. */
  holder: Holder
}
export type Trade =
  | { ok: true; token: string; session: Session; bot?: string }
  | { ok: false; reason: 'bad_ticket' | 'ticket_used'; ended?: boolean }
/** Who a ticket is for: a page in an Orca tab or a browser, or the floating window. A press for a tab never
 *  takes the window's session away. */
export type Holder = 'tab' | 'window'

const digest = (secret: string) => createHash('sha256').update(secret).digest()
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b)
const secret = () => randomBytes(32).toString('base64url')

interface Entry {
  hash: Buffer
  demo?: boolean
  board?: WindowBoard
  expires: number
  used: boolean
  bot?: string
  scopes: Scope[]
  /** How long the right to answer lasts, when the ticket carries it. */
  hours: number
  holder: Holder
}
interface Live {
  hash: Buffer
  session: Session
  holder: Holder
  /** The id of the ticket this session was traded for. */
  from: string
  /** A counter that moves each time the session is asked for, so the one used longest ago goes first. */
  used: number
}

export function tickets(now: () => number = Date.now) {
  let issued: Entry[] = []
  let sessions: Live[] = []
  // A panel is an Orca tab, not a poll. Remember revoked and expired panels as read-only.
  const panels = new Map<string, number | null>()
  const demoPanels = new Map<string, boolean>()
  let demo = false
  const panelUntil = (id: string) => {
    const until = panels.get(id)
    return until && until > now() ? until : null
  }
  let tick = 0
  const watchers = new Set<() => void>()

  const prune = () => {
    const at = now()
    issued = issued.filter((t) => (t.used ? t.expires + USED_MS > at : t.expires > at))
    sessions = sessions.filter((s) => s.session.expiresAt === null || s.session.expiresAt > at)
  }

  return {
    panelUntil,
    panelDemo(id: string, requested = false) {
      const made = requested || demo || demoPanels.get(id) === true
      demoPanels.set(id, made)
      if (made) panels.set(id, null)
      return made
    },
    setDemo(enabled: boolean) {
      demo = enabled
      if (!enabled) return
      this.dropAnswers()
      for (const id of demoPanels.keys()) demoPanels.set(id, true)
      for (const entry of [...issued, ...sessions.map((s) => s.session)]) {
        entry.demo = true
        delete entry.board
      }
    },
    startPanel(id: string, enabled: boolean, hours: number) {
      if (!panels.has(id)) panels.set(id, enabled ? now() + hours * 3_600_000 : null)
    },
    /** Makes a ticket. `id` names it without revealing it, to ask whether it was traded. */
    issue(
      bot?: string,
      scopes: Scope[] = ['read'],
      hours = 12,
      holder: Holder = 'tab',
      board?: WindowBoard,
    ): { ticket: string; id: string; expires: number } {
      prune()
      const ticket = secret()
      const hash = digest(ticket)
      const expires = now() + TICKET_MS
      issued.push({
        hash, expires, used: false, scopes: demo ? ['read'] : scopes, hours, holder, demo,
        ...(!demo && board ? { board } : {}), ...(!demo && bot ? { bot } : {}),
      })
      return { ticket, id: hash.toString('hex').slice(0, 16), expires }
    },
    /** Trades a ticket for a session. A ticket works once. */
    trade(ticket: string): Trade {
      prune()
      const hash = digest(ticket)
      const found = issued.find((t) => same(t.hash, hash))
      if (!found) return { ok: false, reason: 'bad_ticket' }
      if (found.used) {
        // A link that is tried a second time was seen by someone else: the session it made ends too.
        const id = found.hash.toString('hex').slice(0, 16)
        const before = sessions.length
        sessions = sessions.filter((s) => s.from !== id)
        return { ok: false, reason: 'ticket_used', ended: sessions.length < before }
      }
      if (found.expires <= now()) return { ok: false, reason: 'bad_ticket' }
      found.used = true
      const token = secret()
      const hash2 = digest(token)
      const session: Session = {
        ...(found.demo ? { demo: true } : {}),
        ...(found.board ? { board: found.board } : {}),
        scopes: found.scopes,
        expiresAt: found.scopes.includes('answer') ? now() + found.hours * 3_600_000 : null,
        id: hash2.toString('hex').slice(0, 8),
        holder: found.holder,
      }
      // One floating window at a time: a new one replaces the last.
      if (found.holder === 'window') sessions = sessions.filter((s) => s.holder !== 'window')
      const live: Live = {
        hash: hash2,
        session,
        holder: found.holder,
        from: found.hash.toString('hex').slice(0, 16),
        used: ++tick,
      }
      sessions.push(live)
      // At most eight at once: the one used longest ago goes, and a press for a tab never takes the
      // window's session while another tab's session can go instead.
      while (sessions.length > MAX_SESSIONS) {
        const pool = sessions.filter((s) => s !== live && (found.holder === 'window' || s.holder === 'tab'))
        const from = pool.length ? pool : sessions.filter((s) => s !== live)
        const out = from.reduce((a, b) => (b.used < a.used ? b : a))
        sessions = sessions.filter((s) => s !== out)
      }
      for (const watcher of [...watchers]) watcher()
      return { ok: true, token, session, ...(found.bot ? { bot: found.bot } : {}) }
    },
    /** Whether the ticket with this id has been traded. */
    traded: (id: string) => issued.some((t) => t.used && t.hash.toString('hex').startsWith(id)),
    /** Resolves true once the ticket is traded, false after `ms`. */
    wait(id: string, ms: number): Promise<boolean> {
      return new Promise((resolve) => {
        const check = () => {
          if (!issued.some((t) => t.used && t.hash.toString('hex').startsWith(id))) return
          done(true)
        }
        const done = (value: boolean) => {
          clearTimeout(timer)
          watchers.delete(check)
          resolve(value)
        }
        const timer = setTimeout(() => done(false), ms)
        watchers.add(check)
        check()
      })
    },
    /** The live session for an `Authorization` header, if any. */
    session(header: string | undefined): Session | null {
      prune()
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? '')
      if (!match) return null
      const hash = digest(match[1]!)
      const live = sessions.find((s) => same(s.hash, hash))
      if (live) live.used = ++tick
      return live?.session ?? null
    },
    /** Ends the session made from a ticket: its page is gone (the tab was closed or replaced). */
    endFrom(id: string) {
      sessions = sessions.filter((s) => s.from !== id)
    },
    /** Whether a live session came of the ticket. */
    hasSession: (id: string) => sessions.some((s) => s.from === id),
    end(header: string | undefined) {
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? '')
      if (!match) return
      const hash = digest(match[1]!)
      sessions = sessions.filter((s) => !same(s.hash, hash))
    },
    /** Locally demote one session. */
    block(header: string | undefined) {
      const live = this.session(header)
      if (live) {
        live.scopes = live.scopes.filter((x) => x !== 'answer')
        live.expiresAt = null
      }
    },
    /** Every session loses the right to answer (the setting was switched off). */
    dropAnswers() {
      for (const id of panels.keys()) panels.set(id, null)
      for (const t of issued) t.scopes = t.scopes.filter((x) => x !== 'answer')
      for (const s of sessions) {
        s.session.scopes = s.session.scopes.filter((x) => x !== 'answer')
        s.session.expiresAt = null
      }
    },
    /** Ends every session and forgets every ticket (the board is stopped, or the plugin is). */
    clear() {
      this.dropAnswers()
      issued = []
      sessions = []
    },
    size: () => ({ tickets: issued.length, sessions: sessions.length }),
  }
}
export type Tickets = ReturnType<typeof tickets>
