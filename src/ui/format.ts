/**
 * Presentation-only formatting helpers for quantities and timestamps.
 */
import { formatQty, Qty } from '../domain/money'

/**
 * Formats a Qty as a shekel amount for the interface.
 */
export function formatMoney(value: Qty): string {
  return `${formatQty(value, 2)} ₪`
}

/**
 * Formats a Qty as a buy-in count.
 */
export function formatBuyIns(value: Qty): string {
  return `${formatQty(value, 6)} ${value.eq(Qty.of(1n)) ? 'כניסה' : 'כניסות'}`
}

/**
 * Formats a Qty as a chip count.
 */
export function formatChips(value: Qty): string {
  return `${formatQty(value, 4)} צ'יפים`
}

/**
 * Formats a Qty for placing back into an editable numeric input.
 */
export function formatInput(value: Qty): string {
  return formatQty(value, 2, false)
}

/**
 * Formats profit/loss and returns the semantic CSS tone for positive, negative, or zero.
 */
export function formatProfit(value: Qty): { text: string; tone: 'up' | 'down' | 'flat' } {
  if (value.isZero()) return { text: '0 ₪', tone: 'flat' }
  if (value.isPositive()) return { text: `+${formatMoney(value)}`, tone: 'up' }
  return { text: formatMoney(value), tone: 'down' }
}

/**
 * Formats an ISO timestamp for display in the local date/time format.
 */
export function formatWhen(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}
