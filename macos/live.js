(() => {
  const native = window.webkit.messageHandlers.kanban
  const send = message => native.postMessage(message)
  let bots = []
  let current
  let notice

  function picker() {
    const select = document.createElement('select')
    select.className = 'bot-picker'
    select.setAttribute('aria-label', '本機 Bot')
    for (const bot of bots) select.add(new Option(bot.name, bot.id, false, bot.id === current.id))
    select.onchange = () => send({ action: 'select', id: select.value })
    return select
  }

  async function request(name, input) {
    if (name === 'board.open') {
      return send({ action: 'open', id: current.id, number: input.number ?? null })
    }
    if (name !== 'board.get') return
    try {
      const reply = await send({ action: 'board', id: current.id, range: input.range })
      const result = JSON.parse(reply)
      if (result.issue) throw Error(result.issue)
      notice?.remove()
      return result
    } catch (error) {
      if (document.querySelector('.board') && !notice?.isConnected) {
        notice = document.createElement('button')
        notice.className = 'offline'
        notice.textContent = '未能更新，顯示上次資料。按此重新連線'
        notice.onclick = () => send({ action: 'reload' })
        document.body.append(notice)
      }
      throw error
    }
  }

  window.kfbPicker = picker
  window.orca = {
    document: {
      async get() {
        const { roster, last } = await send({ action: 'bots' })
        const result = JSON.parse(roster)
        bots = result.bots
        current = bots.find(bot => bot.id === result.focused) ||
          bots.find(bot => bot.id === last) || bots[0]
        if (!current) throw Error('Orca 暫時未有本機 Bot。')
        const text = JSON.stringify({
          kind: 'orca-bot-task-board', version: 1, bot: current.name, botId: current.id
        })
        return { content: { kind: 'text', text } }
      },
      onDidChange() {}
    },
    storage: {
      get: key => JSON.parse(sessionStorage.getItem(key)),
      set: (key, value) => sessionStorage.setItem(key, JSON.stringify(value))
    },
    plugin: {
      request,
      on(event, listener) {
        if (event !== 'board.changed') return
        setInterval(() => {
          if (!document.hidden) listener({ botId: current.id, rev: 'poll' })
        }, 30000)
      }
    }
  }
})()
