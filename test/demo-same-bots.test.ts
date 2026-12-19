import { describe, expect, it } from 'vitest'
import { demoBoard, demoOverview } from '../src/core/demo-overview'

describe('the demo overview and the demo boards', () => {
  const now = 1_800_000_000_000
  const bots = demoOverview(now).bots

  it('names every bot of the overview on its board, with the same id and name', () => {
    for (const bot of bots) {
      const board = demoBoard(bot.id, bot.name, now)
      expect(board.bot.id).toBe(bot.id)
      expect(board.bot.name).toBe(bot.name)
      expect(board.demo).toBe(true)
    }
  })

  it('has every item number the overview shows on the board of the same bot, so "Agent now" finds it', () => {
    for (const bot of bots) {
      const onBoard = new Set(demoBoard(bot.id, bot.name, now).tasks.map((t) => t.number))
      const shown = [...bot.needs.map((n) => n.number), ...bot.agents.flatMap((a) => (a.item ? [a.item.number] : []))]
      expect(shown.length, bot.name).toBeGreaterThan(0)
      for (const number of shown) expect(onBoard.has(number), `${bot.name} #${number}`).toBe(true)
    }
  })

  it('has the same questions on the board as on the overview', () => {
    for (const bot of bots) {
      const board = demoBoard(bot.id, bot.name, now)
      for (const need of bot.needs) {
        const task = board.tasks.find((t) => t.number === need.number)
        expect(task?.status, `${bot.name} #${need.number}`).toBe('needs_you')
        expect(task?.question?.eventId).toBe(need.question?.eventId)
      }
    }
  })

  it('still answers for an unknown bot with the full demo board under its name', () => {
    expect(demoBoard('demo-other', 'Other', now).bot.name).toBe('Other')
  })
})
