// Small readers every parser shares: they never throw on a missing optional field.
export type Row = Record<string, unknown>
export function obj(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an object')
  return value as Row
}
export const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((v): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)) : []
export const opt = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
export const time = (v: unknown) =>
  num(v) ?? (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null)
export const nested = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
export function str(row: Row, key: string) {
  const v = row[key]
  if (typeof v !== 'string') throw Error('Missing string: ' + key)
  return v
}
