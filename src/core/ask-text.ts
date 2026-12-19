// What a chat last asked, as a person should read it. When the last message in a chat is an Orca mail
// (it starts with a "From:" line between rules, then "Subject:") the page must not show the header:
// it carries the computer's name. The mail's body is shown, and a mail the board itself sent as an
// answer is told as such.

const HEAD = /^\s*[─━—-]{2,}\s*From:[\s\S]*?[─━—-]{2,}\s*/
const SUBJECT = /^Subject:\s*/
const PAYLOAD = /\s*\[Payload:[\s\S]*$/
const OWN = /^Answer from your owner on item #\d+\s*/
const TAIL = /\s*This answer came through the board[\s\S]*$/

export interface PlainAsk {
  text: string
  /** The mail is the answer this board sent: the page words it ("You answered from the board: …"). */
  board?: true
}

export function plainAsk(raw: string): PlainAsk {
  if (!HEAD.test(raw)) return { text: raw }
  let rest = raw.replace(HEAD, '').replace(PAYLOAD, '')
  rest = rest.replace(SUBJECT, '')
  if (OWN.test(rest)) {
    const body = rest
      .replace(OWN, '')
      .replace(TAIL, '')
      .replace(/^Your owner answered your question on item #\d+ from the Kanban for Bot board(, in their own words)?[.:]?\s*/, '')
    return { text: body.trim(), board: true }
  }
  return { text: rest.trim() }
}

/** A chat's title, which Orca takes from its first words: when those are an Orca mail's header the title
 *  says nothing a person should see (it carries the computer's name), so a plain word stands in. */
export function plainTitle(raw: string, fallback = 'Chat'): string {
  if (!/^\s*[─━—-]{2,}\s*From:/.test(raw)) return raw
  const body = plainAsk(raw)
  return HEAD.test(raw) && body.text ? body.text : fallback
}
