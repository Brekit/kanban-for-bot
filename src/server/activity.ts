// What an agent is doing or said is free text that may hold commands, paths and replies. The
// overview keeps its states and counts; this takes the text out for the places that must not send it.
import type { OverviewContent } from '../core/overview'

/** The overview without agents' `tool`, `said` and `asked`. Everything else stays: states, titles,
 *  questions waiting for an answer, counts. The input is not changed (it is shared by all viewers). */
export function withoutActivityText(content: OverviewContent): OverviewContent {
  return {
    ...content,
    bots: content.bots.map((bot) => ({
      ...bot,
      agents: bot.agents.map((row) => {
        const agent = { ...row }
        delete agent.tool
        delete agent.said
        delete agent.asked
        return agent
      }),
    })),
  }
}
