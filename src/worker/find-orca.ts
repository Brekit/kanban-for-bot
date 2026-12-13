// Where the `orca` command line tool may be on a computer. A terminal may name it in full, by a bare
// name, or not at all, and an Orca update may move it: so a name is looked up, never taken as a path.
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, delimiter, isAbsolute, join } from 'node:path'

/** The terminal's `PATH`, then the folder Orca names for its CLI, then the usual places. */
export function searchDirs(env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME || homedir()
  const config = env.XDG_CONFIG_HOME || join(home, '.config')
  const dirs = [
    ...(env.PATH ?? '').split(delimiter),
    env.ORCA_CLI_BIN_DIR ?? '',
    '/Applications/Orca.app/Contents/Resources/bin',
    join(home, 'Applications/Orca.app/Contents/Resources/bin'),
    env.ORCA_USER_DATA_PATH ? join(env.ORCA_USER_DATA_PATH, 'cli/bin') : '',
    join(config, 'orca/cli/bin'),
    join(config, 'orca/linux-orca-cli-shim'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
  return [...new Set(dirs.filter((dir) => isAbsolute(dir)))]
}

export async function isExecutable(path: string): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) return false
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** A path is taken as written; anything else is a name. */
export const isPath = (wanted: string) => isAbsolute(wanted) || wanted.includes('/')

/** The names to search for: the one asked for first, then the usual ones. */
export function orcaNames(wanted: string): string[] {
  return [...new Set(wanted ? [basename(wanted), 'orca'] : ['orca', 'orca-ide'])]
}

/** Executables that `wanted` may mean, best first; `last` is tried when nothing else is there. */
export async function orcaCandidates(wanted: string, dirs: string[], last = ''): Promise<string[]> {
  const paths = [
    ...(isAbsolute(wanted) ? [wanted] : []),
    ...orcaNames(wanted).flatMap((name) => dirs.map((dir) => join(dir, name))),
    ...(isAbsolute(last) ? [last] : []),
  ]
  const found: string[] = []
  for (const path of new Set(paths)) if (await isExecutable(path)) found.push(path)
  return found
}
