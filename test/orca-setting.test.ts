// The plugin's own "Orca executable path" setting.
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { orcaPath } from '../src/worker/cli'

describe.skipIf(process.platform === 'win32')('the Orca executable path setting', () => {
  const PATH = process.env.PATH
  let dir = ''
  afterEach(async () => {
    process.env.PATH = PATH
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('takes a bare name as a name to search for, and notices when it is gone', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kfb setting '))
    await writeFile(join(dir, 'orca-nightly'), '#!/bin/sh\n')
    await chmod(join(dir, 'orca-nightly'), 0o755)
    process.env.PATH = `${dir}:${PATH}`
    expect(await orcaPath('orca-nightly')).toBe(join(dir, 'orca-nightly'))
    await rm(join(dir, 'orca-nightly'))
    await expect(orcaPath('orca-nightly')).rejects.toThrow(/Cannot find .*Orca executable path.*[^.]$/)
  })

  it('takes a full path as written', async () => {
    await expect(orcaPath('/nowhere/bin/orca')).rejects.toThrow('looked in /nowhere/bin/orca')
  })
})
