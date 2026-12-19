// The launcher for the Mac window: the ticket file (name, modes, content), the command line, and
// what the owner is told when the app is missing or does not open. The folder is always a temp one.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CONTRACT_KEY,
  cleanFloat,
  findApp,
  FLOAT_BUNDLE_ID,
  FloatError,
  INSTALL_HELP,
  openFloat,
  type FloatOptions,
} from '../src/worker/float'

const ORIGIN = 'http://127.0.0.1:47616'
const TICKET = 'Q'.repeat(43)
let home = ''

const PING_KEY = 'f'.repeat(64)
/** A bundle whose Info.plist holds the identifier and, unless `contract` is null, the contract version. */
const bundle = (parent: string, id: string, contract: number | null = 2, name = 'Kanban Float.app') => {
  const app = join(parent, name)
  mkdirSync(join(app, 'Contents'), { recursive: true })
  writeFileSync(
    join(app, 'Contents', 'Info.plist'),
    `<plist><dict><key>CFBundleIdentifier</key><string>${id}</string>` +
      (contract === null ? '' : `<key>${CONTRACT_KEY}</key><integer>${contract}</integer>`) +
      '</dict></plist>',
  )
  return app
}
const valueOf = async (plist: string, key: string) =>
  new RegExp(`<key>${key}</key><(?:string|integer)>([^<]*)<`).exec(readFileSync(plist, 'utf8'))?.[1] ?? null
const folderOf = () => join(home, '.orca', 'kanban-for-bot', 'float')

const holders: string[] = []
function options(extra: Partial<FloatOptions> = {}) {
  const opened: string[][] = []
  const logs: string[] = []
  const o: FloatOptions = {
    platform: 'darwin',
    home,
    configured: '',
    door: () => ({
      origin: ORIGIN,
      pingKey: PING_KEY,
      issue: (holder?: string) => (holders.push(String(holder)), { ticket: TICKET, id: 'id' }),
      exchanged: async () => true,
    }),
    plistValue: valueOf,
    open: async (args) => void opened.push(args),
    log: (l) => logs.push(l),
    ...extra,
  }
  return { o, opened, logs }
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'kfb-float-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('finding the app', () => {
  it('takes the setting first, then ~/Applications, and only a bundle with the right id', async () => {
    const mine = bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    expect(await findApp({ configured: '', home, plistValue: valueOf })).toBe(mine)
    const wrong = bundle(join(home, 'Elsewhere'), 'com.example.other', 2)
    expect(await findApp({ configured: wrong, home, plistValue: valueOf })).toBe(mine)
    const chosen = bundle(join(home, 'Chosen'), FLOAT_BUNDLE_ID)
    expect(await findApp({ configured: chosen, home, plistValue: valueOf })).toBe(chosen)
    rmSync(mine, { recursive: true })
    expect(await findApp({ configured: wrong, home, plistValue: valueOf })).toBeNull()
  })

  it.runIf(process.platform === 'darwin')('reads a real Info.plist with plutil', async () => {
    const app = bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    expect(await findApp({ configured: '', home })).toBe(app)
  })
})

describe('the ticket file and the command', () => {
  it('writes <32 hex>.json with mode 0600 in a 0700 folder, and links it by that name only', async () => {
    const app = bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    const { o, opened, logs } = options()
    const before = Date.now()
    expect(await openFloat(o)).toBe('Opened the Kanban page in the floating window.')
    const files = readdirSync(folderOf())
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^[0-9a-f]{32}\.json$/)
    const file = join(folderOf(), files[0]!)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(folderOf()).mode & 0o777).toBe(0o700)
    const content = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(Object.keys(content).sort()).toEqual(['expires', 'origin', 'pingKey', 'ticket', 'v'])
    expect(content).toMatchObject({ v: 1, origin: ORIGIN, ticket: TICKET, pingKey: PING_KEY })
    expect(content.expires as number).toBeGreaterThanOrEqual(before + 59_000)
    expect(content.expires as number).toBeLessThanOrEqual(Date.now() + 60_000)
    expect(opened).toEqual([['-a', app, `kanbanfloat://open?v=1&f=${files[0]!.slice(0, 32)}`]])
    const everything = [...logs, ...opened.flat()].join('\n')
    expect(everything).not.toContain(TICKET)
    expect(everything).not.toContain(ORIGIN)
  })

  it('writes the file whole: a temp name that is not <32 hex>.json, renamed, and nothing else is left', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    const seen: string[][] = []
    const { o } = options({ open: async () => void seen.push(readdirSync(folderOf())) })
    await openFloat(o)
    expect(seen[0]).toHaveLength(1)
    expect(seen[0]![0]).toMatch(/^[0-9a-f]{32}\.json$/)
    const tmp = join(folderOf(), 'd'.repeat(32) + '.json.tmp')
    writeFileSync(tmp, '{}')
    utimesSync(tmp, 1, 1)
    await cleanFloat(home)
    expect(existsSync(tmp)).toBe(false)
  })

  it('writes the bot when there is one, and drops a bot id that does not fit the contract', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    await openFloat(options({ bot: 'bot-1.x_y' }).o)
    const [name] = readdirSync(folderOf())
    expect(JSON.parse(readFileSync(join(folderOf(), name!), 'utf8')).bot).toBe('bot-1.x_y')
    rmSync(folderOf(), { recursive: true })
    await openFloat(options({ bot: 'bad id;' }).o)
    expect(JSON.parse(readFileSync(join(folderOf(), readdirSync(folderOf())[0]!), 'utf8'))).not.toHaveProperty('bot')
  })

  it('removes ticket files that nobody took, but not young ones, other names, or what a link points to', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    await openFloat(options().o)
    const dir = folderOf()
    const old = join(dir, 'a'.repeat(32) + '.json')
    const young = join(dir, 'b'.repeat(32) + '.json')
    const other = join(dir, 'notes.txt')
    const target = join(home, 'precious')
    writeFileSync(old, '{}')
    writeFileSync(young, '{}')
    writeFileSync(other, 'x')
    writeFileSync(target, 'keep')
    symlinkSync(target, join(dir, 'c'.repeat(32) + '.json'))
    const long = (Date.now() - 120_000) / 1000
    utimesSync(old, long, long)
    expect(await cleanFloat(home)).toBe(2)
    expect(existsSync(old)).toBe(false)
    expect(existsSync(young)).toBe(true)
    expect(existsSync(other)).toBe(true)
    expect(readFileSync(target, 'utf8')).toBe('keep')
    expect(lstatSync(join(dir, 'c'.repeat(32) + '.json'), { throwIfNoEntry: false })).toBeUndefined()
  })

  it('is refused for a ticket folder that is a link', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    mkdirSync(join(home, '.orca', 'kanban-for-bot'), { recursive: true })
    mkdirSync(join(home, 'elsewhere'))
    symlinkSync(join(home, 'elsewhere'), folderOf())
    await expect(openFloat(options().o)).rejects.toThrow('not a plain folder')
    expect(readdirSync(join(home, 'elsewhere'))).toEqual([])
  })
})

describe('what the owner is told', () => {
  it('says what Kanban Float is and how to build it when it is not installed, and writes nothing', async () => {
    const error = await openFloat(options().o).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(FloatError)
    expect((error as Error).message).toBe(INSTALL_HELP)
    expect(INSTALL_HELP).toContain(
      'https://github.com/Brekit/kanban-for-bot/releases/download/v0.4.0/KanbanFloat-86d1436-source.zip',
    )
    expect(INSTALL_HELP).toContain('cd KanbanFloat-86d1436 && ./build.sh')
    expect(INSTALL_HELP).toContain('build/Kanban Float.app')
    expect(INSTALL_HELP).not.toContain('--install')
    expect(existsSync(join(home, '.orca'))).toBe(false)
  })

  it('says the window is for macOS only', async () => {
    await expect(openFloat(options({ platform: 'linux' }).o)).rejects.toThrow('only available on macOS')
  })

  it('says to open the app once from Finder when `open` fails, and removes the file, without the link', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    const { o, logs } = options({
      open: async (args) => {
        throw Error(`failed ${args.join(' ')}`)
      },
    })
    const error = (await openFloat(o).catch((e: unknown) => e)) as Error
    expect(error.message).toContain('Open the app once from Finder')
    expect(error.message).not.toContain('kanbanfloat')
    expect(logs.join('\n')).not.toContain('kanbanfloat')
    expect(readdirSync(folderOf())).toEqual([])
  })

  it('needs the plugin’s door', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    await expect(openFloat(options({ door: () => null }).o)).rejects.toThrow('page server is not running')
  })

  it('refuses an app that speaks an older contract, or none, and writes nothing', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID, 1)
    await expect(openFloat(options().o)).rejects.toThrow('Update Kanban Float')
    rmSync(join(home, 'Applications'), { recursive: true })
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID, null)
    await expect(openFloat(options().o)).rejects.toThrow('Update Kanban Float')
    expect(existsSync(join(home, '.orca'))).toBe(false)
  })

  it('accepts only the contract this plugin speaks, not a newer one, and says which side to update', async () => {
    for (const spoken of [3, 99]) {
      rmSync(join(home, 'Applications'), { recursive: true, force: true })
      bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID, spoken)
      const base = options()
      await expect(openFloat(base.o)).rejects.toThrow('Update the Kanban for Bot plugin')
      expect(base.opened).toEqual([])
    }
    expect(existsSync(join(home, '.orca'))).toBe(false)
  })

  it('asks for a session of the window’s kind, so presses for tabs never take it away', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    holders.length = 0
    await openFloat(options().o)
    expect(holders).toEqual(['window'])
  })

  it('tells the owner, with no link in it, when the ticket is not traded in 10 seconds, in words true if it appears later', async () => {
    bundle(join(home, 'Applications'), FLOAT_BUNDLE_ID)
    const told: string[] = []
    let waited = 0
    const base = options()
    const door = base.o.door()!
    const text = await openFloat({
      ...base.o,
      door: () => ({ ...door, exchanged: async (_id, ms) => ((waited = ms), false) }),
      notify: (t) => told.push(t),
    })
    expect(waited).toBe(10_000)
    expect(told).toEqual([text])
    expect(text).toContain('may still appear')
    expect(text).toContain('open the app once from Finder')
    expect(text).not.toMatch(/kanbanfloat|127\.0\.0\.1|within 10 seconds|nothing came of it/)
    // The ticket file stays, for the app that is still trying; the sweep takes it once it is dead.
    expect(readdirSync(folderOf())).toHaveLength(1)
  })
})

describe('where the folder is', () => {
  it('is the account’s home from the system, never $HOME', () => {
    const source = readFileSync(new URL('../src/worker/float.ts', import.meta.url), 'utf8')
    expect(source).toContain('userInfo().homedir')
    expect(source).not.toMatch(/process\.env\.HOME|\bhomedir\(\)/)
  })
})
