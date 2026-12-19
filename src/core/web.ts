// What the web board's server, its page and the plugin agree on.
import type { Snapshot } from './model'
import { obj, rows } from './parse'

export const DEFAULT_PORT = 47615
/** The plugin's own loopback door. */
export const LOCAL_PORT = 47616
export const LIVE_SECONDS = { default: 5, min: 2, max: 60 }
/** The setting, kept to its range. */
export const liveSeconds = (value: unknown) =>
  Math.min(LIVE_SECONDS.max, Math.max(LIVE_SECONDS.min, Math.round(Number(value)) || LIVE_SECONDS.default))
/** How many ports from the preferred one the server tries when it is taken. */
export const PORT_TRIES = 20

export interface WebBot {
  id: string
  name: string
  /** Only the local door disambiguates names shared across computers. */
  hostLabel?: string
}
export interface BotsReply {
  bots: WebBot[]
}
export interface SnapshotReply {
  rev: string
  snapshot: Snapshot
}

/** One request to the `ensure` step, which runs on the computer the bot lives on. */
export interface EnsureRequest {
  /** `serve`: have a board server running; `file`: only write the board file; `stop`: end the server. */
  action: 'serve' | 'file' | 'stop'
  /** Version and content hash of the server bundle; a running server of another one is replaced. */
  version: string
  port: number
  /** The server's name as the person's computer knows it, shown on the page. */
  label: string
  /** Names the person's computer may use to reach that machine, accepted in the Host header. */
  hosts: string[]
  /** Also serve requests from public internet addresses. */
  allowPublic: boolean
  /** Seconds between the page's asks (the "webLiveSeconds" setting). */
  liveSeconds?: number
  /** Whether agents' activity text (tool input, last words, asked text) goes to the page; the
   *  "webActivityText" setting. Absent means on. Never sent on public addresses either way. */
  activityText?: boolean
  /** RSA public key (SPKI, base64) the access key is sealed with, so it is never printed in clear. */
  publicKey: string
  /** Create this board file if it is missing. */
  file?: { path: string; content: string }
}

export type EnsureReply =
  | { ok: false; error: string }
  | {
      ok: true
      /** Set for `serve`. */
      server?: {
        port: number
        instance: string
        /** The access key, sealed with the request's public key. */
        sealedKey: string
        /** The machine's network addresses, to try from the person's computer. */
        addresses: string[]
        started: boolean
      }
    }

/** The reply is printed between these, base64-encoded, so it survives a terminal's line wrapping
 *  and is not mistaken for the command that asked for it. */
export const REPLY_OPEN = 'KFB['
export const REPLY_CLOSE = ']BFK'

/** The last complete reply in a terminal's text, decoded; null while there is none. */
export function findReply(text: string): string | null {
  const end = text.lastIndexOf(REPLY_CLOSE)
  const start = text.lastIndexOf(REPLY_OPEN, end)
  if (start < 0 || end < 0) return null
  return text.slice(start + REPLY_OPEN.length, end).replace(/[^A-Za-z0-9+/=]/g, '')
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)

/** The host name Orca itself uses to reach a paired server, from `orca environment list`.
 *  `selector` is the environment's id or name, as given to `--environment`. */
export function environmentEndpoint(value: unknown, selector: string): string | null {
  const env = rows(obj(value).environments).find((e) => e.id === selector || e.name === selector)
  if (!env) return null
  const endpoints = rows(env.endpoints)
  const endpoint = text((endpoints.find((e) => e.id === env.preferredEndpointId) ?? endpoints[0])?.endpoint)
  if (!endpoint) return null
  try {
    return new URL(endpoint).hostname.replace(/^\[|\]$/g, '') || null
  } catch {
    return null
  }
}
