/**
 * Game setup screen: buy-in settings and the initial list of players.
 */
import { useState } from 'react'
import type { CreateGameInput } from '../domain/engine'
import { errorText } from '../domain/errors'
import { parseChipsPerBuyIn, parseMoney } from '../domain/money'
import { formatChips, formatMoney } from '../ui/format'
import { QuotePreview } from '../components/QuotePreview'

/**
 * Temporary form row used before the player is submitted to the domain engine.
 */
interface DraftPlayer {
  key: string
  name: string
  amount: string
}

/**
 * Builds a readable conversion-rate preview, or null while the rate inputs are invalid.
 */
function rateLine(price: string, chips: string): string | null {
  try {
    return `${formatMoney(parseMoney(price, 'מחיר הכניסה'))} = כניסה אחת = ${formatChips(parseChipsPerBuyIn(chips))}`
  } catch {
    return null
  }
}

/**
 * Collects game rates and initial players, then submits validated raw form values.
 */
export function CreateGameScreen({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean
  onCancel: () => void
  onSubmit: (input: CreateGameInput) => Promise<void>
}) {
  // Raw price text entered for one full buy-in.
  const [buyInPrice, setBuyInPrice] = useState('')
  // Raw chip count assigned to one full buy-in.
  const [chipsPerBuyIn, setChipsPerBuyIn] = useState('')
  // Editable initial-player rows; values are validated when the form is submitted.
  const [rows, setRows] = useState<DraftPlayer[]>([{ key: 'p1', name: '', amount: '' }])
  // Validation or save error displayed below the setup fields.
  const [error, setError] = useState<string | null>(null)
  // Human-readable conversion preview derived from the current rate inputs.
  const rate = rateLine(buyInPrice, chipsPerBuyIn)

  /** Applies a partial edit to the matching initial-player form row. */
  function updateRow(key: string, patch: Partial<DraftPlayer>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  /** Filters empty draft rows and submits the remaining setup values. */
  async function submit() {
    setError(null)
    const players = rows
      .map((row) => ({ name: row.name, amount: row.amount }))
      .filter((row) => row.name.trim() || row.amount.trim())
    try {
      await onSubmit({ buyInPrice, chipsPerBuyIn, players })
    } catch (caught) {
      setError(errorText(caught, 'השמירה נכשלה. המשחק לא נפתח.'))
    }
  }

  return (
    <main className="screen form-screen">
      <header className="form-head">
        <button type="button" className="ghost" onClick={onCancel}>חזרה</button>
        <h1>משחק חדש</h1>
      </header>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <section className="card-block">
          <h2>הגדרות כניסה</h2>
          <label>
            מחיר כניסה אחת בשקלים
            <input value={buyInPrice} onChange={(event) => setBuyInPrice(event.target.value)} inputMode="decimal" autoComplete="off" placeholder="50" />
          </label>
          <label>
            צ'יפים לכניסה אחת
            <input value={chipsPerBuyIn} onChange={(event) => setChipsPerBuyIn(event.target.value)} inputMode="decimal" autoComplete="off" placeholder="10000" />
          </label>
          {rate ? <p className="rate">{rate}</p> : <p className="quote-empty">50 ₪ לדוגמה שווים לכניסה אחת וכמות הצ'יפים שתגדירו.</p>}
        </section>
        <section className="card-block">
          <h2>שחקנים ראשונים</h2>
          {rows.map((row, index) => (
            <div className="player-draft" key={row.key}>
              <div className="draft-head">
                <strong>שחקן {index + 1}</strong>
                {rows.length > 1 ? (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                  >
                    הסרה
                  </button>
                ) : null}
              </div>
              <label>
                שם
                <input value={row.name} onChange={(event) => updateRow(row.key, { name: event.target.value })} autoComplete="off" maxLength={30} />
              </label>
              <label>
                סכום קנייה
                <input value={row.amount} onChange={(event) => updateRow(row.key, { amount: event.target.value })} inputMode="decimal" autoComplete="off" />
              </label>
              <QuotePreview amount={row.amount} buyInPrice={buyInPrice} chipsPerBuyIn={chipsPerBuyIn} />
            </div>
          ))}
          <button
            type="button"
            className="ghost"
            disabled={rows.length >= 9}
            onClick={() => setRows((current) => [...current, { key: crypto.randomUUID(), name: '', amount: '' }])}
          >
            {rows.length >= 9 ? '9 שחקנים לכל היותר' : 'הוספת שחקן'}
          </button>
        </section>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <button type="submit" className="primary xl" data-testid="start-game" disabled={busy}>
          {busy ? 'שומר...' : 'פתיחת השולחן'}
        </button>
      </form>
    </main>
  )
}
