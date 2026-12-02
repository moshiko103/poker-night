/**
 * Live preview of the buy-in and chip values for an amount being entered.
 */
import { tryQuote } from '../domain/money'
import { MoneyTriple } from './MoneyTriple'

/**
 * Shows the live conversion preview for the current amount and game rates.
 */
export function QuotePreview({
  amount,
  buyInPrice,
  chipsPerBuyIn,
}: {
  amount: string
  buyInPrice: string
  chipsPerBuyIn: string
}) {
  const quote = tryQuote(amount, buyInPrice, chipsPerBuyIn)
  if (!quote) return <p className="quote quote-empty">הזינו סכום כדי לראות כניסה וצ'יפים</p>
  return (
    <p className="quote">
      <MoneyTriple amount={quote.amount} buyIns={quote.buyIns} chips={quote.chips} />
    </p>
  )
}
