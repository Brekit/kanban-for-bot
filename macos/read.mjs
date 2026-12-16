import { boardData } from '../src/server/data'
import { runner } from '../src/worker/cli'
import { botOfWorkspace } from '../src/core/normalize'

const cli = runner(() => process.env.ORCA_CLI_COMMAND || '')
const local = args => cli([...args, '--environment', 'local'])
const data = boardData(local, () => '本機', () => {})

async function read() {
  const [action, id, range] = process.argv.slice(2)
  if (action === 'bots') {
    const bots = await data.bots()
    const owner = id ? botOfWorkspace(await local(['worktree', 'ps']).catch(() => ({})), id) : null
    return { bots, focused: bots.find(bot => bot.name === owner?.bot)?.id }
  }
  if (action === 'board' && ['today', 'week', 'all'].includes(range)) {
    const snapshot = await data.snapshot(id, range, true)
    return { snapshot, rev: String(snapshot.fetchedAt) }
  }
  throw Error('Invalid board request')
}

read().then(result => process.stdout.write(JSON.stringify(result))).catch(error => {
  const reason = error.cause ?? error
  const issue = reason.message.includes('inside a bot session') ? '請直接從 Finder 開啟 Kanban Float。'
    : '無法讀取本機看板，請確認 Orca 已啟動。'
  process.stdout.write(JSON.stringify({ issue, code: reason.code ?? 'read' }))
})
