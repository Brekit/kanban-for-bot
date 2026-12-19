// No test binds a port the plugin or the board use for real, or lets the worker touch the account's own home.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const files = readdirSync(new URL('.', import.meta.url)).filter(
  (f) => f.endsWith('.ts') && f !== 'no-real-ports.test.ts',
)
const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')

describe('what the tests bind and sweep', () => {
  it('bind only free ports: no literal port number reaches listen, start or a server setting', () => {
    const fixed = /\b(?:listen|start)\(\s*4\d{4}\b|\bport:\s*4\d{4}\b|\bport\s*=\s*4\d{4}\b|\blocalPort:\s*4\d{4}\b/
    for (const file of files) expect(fixed.test(read(file)), file).toBe(false)
  })

  it('start the worker only through test/activate.ts: a free door port and a temporary home', () => {
    for (const file of files) {
      if (file === 'activate.ts') continue
      expect(/import\(['"]\.\.\/src\/worker\/index['"]\)/.test(read(file)), file).toBe(false)
    }
  })

  it('bind all interfaces only where the test is about a port the server finds taken, and then on a free one', () => {
    for (const file of files.filter((f) => f !== 'web.test.ts'))
      expect(read(file).includes("'0.0.0.0'"), file).toBe(false)
    expect(read('web.test.ts')).toMatch(/blocker\.listen\(base, '0\.0\.0\.0'/)
  })
})
