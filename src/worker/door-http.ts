// The small parts of the door's HTTP handling: what a request target is, a refusal with its code, and
// reading a bounded JSON body.
import type { IncomingMessage } from 'node:http'

export const MAX_BODY = 16_384
const BODY_MS = 5_000

/** The request target as a URL, or null when it is not one. */
export const targetOf = (request: IncomingMessage): URL | null => {
  try {
    return new URL(request.url ?? '/', 'http://door')
  } catch {
    return null
  }
}
export const pathOf = (request: IncomingMessage) => targetOf(request)?.pathname ?? '/'

export class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    text: string,
    readonly extra: Record<string, string> = {},
  ) {
    super(text)
  }
}

/** Reads the JSON object of a request: bounded in size and time, and refused in fixed words otherwise. */
export function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    const timer = setTimeout(() => (request.destroy(), reject(new Refusal(408, 'timeout', 'Too slow.'))), BODY_MS)
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) return void reject(new Refusal(413, 'too_big', 'That is too much.'))
      parts.push(chunk)
    })
    request.on('end', () => {
      clearTimeout(timer)
      try {
        const value: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'))
        if (value && typeof value === 'object' && !Array.isArray(value))
          return resolve(value as Record<string, unknown>)
      } catch {
        // Falls through.
      }
      reject(new Refusal(400, 'bad_request', 'The request is not valid.'))
    })
    request.on(
      'error',
      () => (clearTimeout(timer), reject(new Refusal(400, 'bad_request', 'The request is not valid.'))),
    )
  })
}
export const strict = (value: Record<string, unknown>, keys: string[]) => {
  if (Object.keys(value).some((k) => !keys.includes(k)))
    throw new Refusal(400, 'bad_request', 'The request is not valid.')
}
