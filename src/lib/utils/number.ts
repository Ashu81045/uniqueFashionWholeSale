/** Blanks a zero-value numeric field so it doesn't render a "0" the user has to delete first. */
export function numberInputValue(n: number): string {
  if (n === 0 || isNaN(n)) return ''
  return String(n)
}

/** Inverse of numberInputValue — an emptied field is treated as 0. Strips any illegal non-numeric characters. */
export function parseNumberInput(raw: string, isInteger = false): number {
  if (!raw || raw.trim() === '') return 0
  const cleaned = isInteger ? raw.replace(/[^\d]/g, '') : raw.replace(/[^\d.]/g, '')
  const num = Number(cleaned)
  return isNaN(num) ? 0 : num
}
