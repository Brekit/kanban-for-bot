// When the page asks again. Every `seconds` while the owner is here; every 15 s after two minutes
// without a touch; not at all while the page is hidden, and at once when it comes back. After a
// failure it waits longer each time, up to a minute.
const IDLE_MS = 2 * 60_000
const IDLE_SECONDS = 15
const GIVE_UP_SECONDS = 60
// A request that has run this long does not block a press of Refresh.
const HUNG_MS = 20_000

export interface LiveReport {
  ok: boolean
  /** Seconds until the next try. */
  next: number
}

export function startLive(
  once: () => Promise<void>,
  seconds: () => number,
  report: (state: LiveReport) => void,
  active: () => boolean = () => true,
) {
  let touched = Date.now()
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let startedAt = 0
  let epoch = 0
  const touch = () => (touched = Date.now())
  const touches = ['pointerdown', 'keydown', 'touchstart', 'focusin', 'wheel']
  for (const name of touches) document.addEventListener(name, touch, { passive: true })
  let stopped = false

  const delay = () => {
    const base = Date.now() - touched > IDLE_MS ? Math.max(IDLE_SECONDS, seconds()) : seconds()
    return Math.min(GIVE_UP_SECONDS, base * 2 ** Math.min(failures, 5))
  }
  const schedule = () => {
    clearTimeout(timer)
    if (stopped || document.hidden || !active()) return
    const next = delay()
    report({ ok: failures === 0, next })
    timer = setTimeout(() => void run(), next * 1000)
  }
  async function run() {
    if (stopped || document.hidden || !active()) return
    if (running && Date.now() - startedAt < HUNG_MS) return
    const mine = ++epoch
    running = true
    startedAt = Date.now()
    try {
      await once()
      if (mine === epoch) failures = 0
    } catch {
      if (mine === epoch) failures++
    } finally {
      if (mine === epoch) {
        running = false
        schedule()
      }
    }
  }
  const visibility = () => {
    if (document.hidden) clearTimeout(timer)
    else void run()
  }
  document.addEventListener('visibilitychange', visibility)
  return {
    now: () => void run(),
    delay,
    schedule,
    stop: () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
      for (const name of touches) document.removeEventListener(name, touch)
    },
  }
}
