/**
 * Renders the event history and the associated amounts, chips, and available corrections.
 */
import { useEffect, useRef } from 'react'
import type { EffectiveBuyIn, HistoryEntry } from '../domain/engine'
import { formatBuyIns, formatChips, formatMoney, formatProfit, formatWhen } from '../ui/format'
import { MoneyTriple } from './MoneyTriple'

/**
 * Renders chronological history entries and exposes edit/cancel actions when allowed.
 */
export function HistoryList({
  entries,
  buyIns,
  editable,
  busy,
  onEdit,
  onCancel,
}: {
  entries: HistoryEntry[]
  buyIns: EffectiveBuyIn[]
  editable: boolean
  busy: boolean
  onEdit?: (buyInEventId: string) => void
  onCancel?: (buyInEventId: string) => void
}) {
  // Scroll container; the history view moves to the newest entry when entries change.
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = scroller.current
    if (node) node.scrollTop = node.scrollHeight
  }, [entries])

  if (entries.length === 0) return <p className="empty">אין פעולות להצגה.</p>

  return (
    <div className="history" ref={scroller}>
      {entries.map((entry) => {
        // Latest effective version of this buy-in, including any later correction/cancellation.
        const effective = entry.buyInEventId ? buyIns.find((item) => item.id === entry.buyInEventId) : undefined
        // True when the displayed original buy-in has a later effective corrected amount.
        const updated =
          entry.kind === 'buy_in' &&
          !!effective &&
          !entry.voided &&
          !!entry.amount &&
          !effective.amount.eq(entry.amount)
        // Preformatted profit/loss details for event types that include a cash result.
        const profit = entry.profitLoss ? formatProfit(entry.profitLoss) : null
        return (
          <article key={entry.id} className={entry.voided ? 'history-item voided' : 'history-item'}>
            <header>
              <strong>{entry.title}</strong>
              <time dateTime={entry.at}>{formatWhen(entry.at)}</time>
            </header>
            {entry.playerName ? <p className="history-name">{entry.playerName}</p> : null}
            {entry.note ? <p className="history-note">{entry.note}</p> : null}
            {entry.voided ? <span className="tag">בוטל</span> : null}
            {updated ? <span className="tag">עודכן</span> : null}
            <HistoryFigures entry={entry} profit={profit} />
            {editable && entry.canEdit && entry.buyInEventId ? (
              <div className="row-actions">
                <button type="button" disabled={busy} onClick={() => onEdit?.(entry.buyInEventId!)}>
                  עריכת קנייה
                </button>
                <button type="button" className="danger" disabled={busy} onClick={() => onCancel?.(entry.buyInEventId!)}>
                  ביטול קנייה
                </button>
              </div>
            ) : null}
          </article>
        )
      })}
    </div>
  )
}

/**
 * Chooses the appropriate visual breakdown for corrections, exits, and ordinary buy-ins.
 */
function HistoryFigures({
  entry,
  profit,
}: {
  entry: HistoryEntry
  profit: { text: string; tone: 'up' | 'down' | 'flat' } | null
}) {
  if (
    entry.kind === 'buy_in_corrected' &&
    entry.previousAmount &&
    entry.previousBuyIns &&
    entry.previousChips &&
    entry.amount &&
    entry.buyIns &&
    entry.chips
  ) {
    return (
      <div className="history-change">
        <div>
          <span>לפני</span>
          <MoneyTriple amount={entry.previousAmount} buyIns={entry.previousBuyIns} chips={entry.previousChips} />
        </div>
        <div>
          <span>אחרי</span>
          <MoneyTriple amount={entry.amount} buyIns={entry.buyIns} chips={entry.chips} />
        </div>
      </div>
    )
  }

  if (entry.kind === 'player_exited' && entry.invested && entry.buyIns && entry.chips && entry.amount && profit) {
    return (
      <ul className="history-facts">
        <li>השקעה: {formatMoney(entry.invested)} · {formatBuyIns(entry.buyIns)}</li>
        <li>צ'יפים ביציאה: {formatChips(entry.chips)}</li>
        <li>שווי: {formatMoney(entry.amount)}</li>
        <li className={profit.tone}>רווח / הפסד: {profit.text}</li>
      </ul>
    )
  }

  if (entry.amount && entry.buyIns && entry.chips) {
    return <MoneyTriple amount={entry.amount} buyIns={entry.buyIns} chips={entry.chips} />
  }

  if (entry.chips && entry.amount) {
    return (
      <p className="history-note">
        {formatChips(entry.chips)} · שווי {formatMoney(entry.amount)}
      </p>
    )
  }

  return null
}
