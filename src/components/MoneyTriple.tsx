/**
 * Compact display of a money amount, equivalent buy-ins, and equivalent chips.
 */
import type { Qty } from '../domain/money'
import { formatBuyIns, formatChips, formatMoney } from '../ui/format'

/**
 * Displays one value in money, buy-in, and chip units.
 */
export function MoneyTriple({ amount, buyIns, chips }: { amount: Qty; buyIns: Qty; chips: Qty }) {
  return (
    <span className="triple">
      <span>{formatMoney(amount)}</span>
      <span>{formatBuyIns(buyIns)}</span>
      <span>{formatChips(chips)}</span>
    </span>
  )
}
