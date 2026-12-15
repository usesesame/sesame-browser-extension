export const FILLED = 'Filled!'

export function fillMatchExplanation(value: unknown): string | null {
  if (value === 'exact') return FILLED
  if (value === 'wwwAlias') return 'Filled using a www match.'
  if (value === 'site') return 'Filled using the whole site rule.'
  return null
}
