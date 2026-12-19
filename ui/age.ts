// How long ago, as the page's short words ("6 min", "2 hr"); the content carries absolute times,
// so the clock moving never changes what the server sends.
export function age(at: number | null, now: number, locale: string): string {
  if (!at) return ''
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  const unit = (n: number, name: string) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(n)
  if (seconds < 60) return unit(seconds, 'second')
  if (seconds < 3600) return unit(Math.round(seconds / 60), 'minute')
  if (seconds < 86400) return unit(Math.round(seconds / 3600), 'hour')
  return unit(Math.round(seconds / 86400), 'day')
}
export const clock = (at: number, locale: string) =>
  new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
