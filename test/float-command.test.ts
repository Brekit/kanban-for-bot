// What the window's callers get: the owner's words when it cannot start, one sentence when it is not installed.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as float from '../src/worker/float'
import { NOT_INSTALLED } from '../src/worker/float'
import { floatCommands } from '../src/worker/float-command'
import { openWhere } from '../src/worker/browser-tab'

let home = ''
beforeEach(() => void (home = mkdtempSync(join(tmpdir(), 'kfb-fc-'))))
afterEach(() => rmSync(home, { recursive: true, force: true }))

const make = (platform: string) =>
  floatCommands({
    settings: () => ({ floatAppPath: join(home, 'none.app') }),
    door: () => null,
    notify: () => undefined,
    log: () => undefined,
    platform,
    home,
    plistValue: async () => null,
  })

describe('the floating window for pages and settings', () => {
  it('leaves notification of a timeout to the caller of tried, and keeps the selected bot on its host', async () => {
    const hand = vi.spyOn(float, 'handOver').mockResolvedValue({ ok: false, text: 'Not shown yet.' })
    try {
      const current = make('darwin')
      const blocked = () => false
      await current.tried({ botId: 'second', hostKey: 'remote' }, blocked)
      expect(hand.mock.calls[0]![0]).toMatchObject({ bot: 'second', hostKey: 'remote', allowed: blocked })
      expect(hand.mock.calls[0]![0].notify).toBeUndefined()
      await current.open()
      expect(hand.mock.calls[1]![0].notify).toBeTypeOf('function')
      expect(hand.mock.calls[1]![0].bot).toBeUndefined()
    } finally {
      hand.mockRestore()
    }
  })

  it('knows the value `float` of the setting', () => {
    expect(openWhere('float')).toBe('float')
    expect(openWhere('nonsense')).toBe('orca')
  })

  it('is for macOS only, and says so', async () => {
    const f = make('linux')
    expect(f.mac).toBe(false)
    expect(await f.tried()).toEqual({ ok: false, text: 'The floating window is only available on macOS.' })
  })

  it('says in one sentence that the app is not installed, where the command says it in full', async () => {
    const f = make('darwin')
    expect(f.mac).toBe(true)
    const tried = await f.tried()
    expect(tried).toEqual({ ok: false, text: NOT_INSTALLED })
    expect(tried.text.match(/\./g)?.length).toBe(1)
    await expect(f.open()).rejects.toThrow(float.INSTALL_HELP)
  })
})
