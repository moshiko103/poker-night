/**
 * Completed-game summary and final exit action.
 */
import { useState } from 'react'
import type { GameSummary } from '../domain/engine'
import {
  planMoneyTransfers,
  type ImbalanceAdjustment,
  type TransferBlockReason,
  type TransferPlan,
} from '../domain/transfers'
import { formatBuyIns, formatChips, formatMoney, formatProfit } from '../ui/format'
import { Modal } from '../components/Modal'

/**
 * Displays final game totals and player results, then allows the user to finish and leave.
 */
export function SummaryScreen({
  summary,
  busy,
  onFinish,
}: {
  summary: GameSummary
  busy: boolean
  onFinish: () => Promise<void>
}) {
  // Controls the final confirmation modal before deleting the active game from storage.
  const [confirming, setConfirming] = useState(false)
  // Opens the who-pays-whom dialog. The settlement itself is calculated only while it is open.
  const [transfersOpen, setTransfersOpen] = useState(false)
  // Displays an error if finishing/clearing the game fails.
  const [error, setError] = useState<string | null>(null)

  /** Requests final cleanup and preserves an error message if cleanup fails. */
  async function finish() {
    setError(null)
    try {
      await onFinish()
    } catch {
      setError('המחיקה נכשלה. הסיכום נשאר שמור במכשיר.')
    }
  }

  return (
    <main className="screen summary-screen">
      <header className="form-head">
        <h1>סיכום המשחק</h1>
      </header>
      <section className={summary.balanced ? 'balance ok' : 'balance bad'} data-testid="balance">
      <h2>
  {summary.balanced? 'המשחק מאוזן ✅' : 'המשחק אינו מאוזן ❌'} </h2>
        <p className="difference">הפרש: {formatMoney(summary.difference)}</p>
        <dl>
          <div><dt>סך השקעות</dt><dd>{formatMoney(summary.totalInvested)}</dd></div>
          <div><dt>יציאות באמצע</dt><dd>{formatMoney(summary.totalCashOuts)}</dd></div>
          <div><dt>שווי בסיום</dt><dd>{formatMoney(summary.totalFinalCashValue)}</dd></div>
        </dl>
        {summary.balanced ? null : <p>ההפרש הוא סך הכסף שהושקע פחות כל הכסף שיצא או נשאר בסיום.</p>}
      </section>
      <div className="results">
        {summary.players.map((player) => {
          const profit = formatProfit(player.profitLoss)
          return (
            <article className="result-card" key={player.playerId}>
              <header>
                <h3>{player.name}</h3>
                {player.leftMidGame ? <span className="tag">יצא במהלך המשחק</span> : <span className="tag">נשאר עד הסוף</span>}
              </header>
              <dl>
                <div><dt>השקעה</dt><dd>{formatMoney(player.totalInvested)}</dd></div>
                <div><dt>כניסות</dt><dd>{formatBuyIns(player.totalBuyIns)}</dd></div>
                <div><dt>{player.leftMidGame ? 'צ\'יפים ביציאה' : 'צ\'יפים בסיום'}</dt><dd>{formatChips(player.finalChips)}</dd></div>
                <div><dt>שווי כספי</dt><dd>{formatMoney(player.finalCash)}</dd></div>
                <div><dt>רווח / הפסד</dt><dd className={profit.tone}>{profit.text}</dd></div>
              </dl>
            </article>
          )
        })}
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <button type="button" className="primary xl transfers-btn" onClick={() => setTransfersOpen(true)}>
        הצג מי מעביר למי
      </button>
      <button type="button" className="danger xl" data-testid="finish-leave" disabled={busy} onClick={() => setConfirming(true)}>
        סיום ויציאה
      </button>
      {transfersOpen ? (
        <Modal title="מי מעביר למי?" onClose={() => setTransfersOpen(false)}>
          <TransferPlanView plan={planMoneyTransfers(summary.players, summary.difference)} />
        </Modal>
      ) : null}
      {confirming ? (
        <Modal title="סיום ויציאה" onClose={() => setConfirming(false)}>
          <div className="stack">
            <p>הסיכום יימחק מהמכשיר ותחזרו למסך הראשי. לא נשמר עותק של המשחק.</p>
            <div className="row-actions">
              <button type="button" className="ghost" onClick={() => setConfirming(false)}>חזרה לסיכום</button>
              <button type="button" className="danger" disabled={busy} onClick={() => void finish()}>
                {busy ? 'מוחק...' : 'סיום ויציאה'}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </main>
  )
}

/**
 * Explains why the difference could not be turned into a safe payment list.
 */
function blockedMessage(reason: TransferBlockReason): string {
  if (reason === 'no-profitable-players') {
    return 'לא ניתן לחשב העברות: המשחק אינו מאוזן ואין שחקנים עם רווח חיובי שאפשר לחלק ביניהם את ההפרש.'
  }
  if (reason === 'too-many-players') {
    return 'לא ניתן לחשב העברות: יש יותר מדי שחקנים עם יתרה שונה מאפס לחישוב מדויק של מספר ההעברות המינימלי.'
  }
  return 'לא ניתן לחשב העברות: ההפרש גדול מהרווחים של השחקנים המורווחים, או שחלוקה שווה הייתה הופכת רווח של שחקן לשלילי.'
}

/**
 * Warning shown when the difference was shared by the profitable players before settlement.
 * An even split names the amount each player absorbed. An uneven split says the leftover agorot were spread as evenly as possible.
 */
function adjustmentWarning(adjustment: ImbalanceAdjustment): string {
  const difference = formatMoney(adjustment.difference.abs())
  const count = adjustment.profitableCount
  if (!adjustment.even) {
    return `שים לב: המשחק אינו מאוזן. ההפרש בסך ${difference} חולק בין ${count} השחקנים המורווחים. לא ניתן היה לחלק את ההפרש שווה בשווה ליחידת המטבע הקטנה, ולכן השארית חולקה באופן שווה ככל האפשר. ההעברות חושבו בהתאם.`
  }
  const each = formatMoney(adjustment.shares[0].abs())
  if (adjustment.shares[0].isNegative()) {
    return `שים לב: המשחק אינו מאוזן. ההפרש בסך ${difference} חולק בין ${count} השחקנים המורווחים (${each} לכל שחקן), וההעברות חושבו בהתאם.`
  }
  return `שים לב: המשחק אינו מאוזן. ההפרש בסך ${difference} חולק בין ${count} השחקנים המורווחים (${each} לכל שחקן נוסף לרווח), וההעברות חושבו בהתאם.`
}

/**
 * Shows the payment list, or the reason no list could be calculated.
 */
function TransferPlanView({ plan }: { plan: TransferPlan }) {
  if (plan.status === 'blocked') {
    return <p className="form-error" role="alert">{blockedMessage(plan.reason)}</p>
  }
  const warning = plan.adjustment ? adjustmentWarning(plan.adjustment) : null
  return (
    <div className="stack">
      {warning ? <p className="form-error" role="status">{warning}</p> : null}
      {plan.transfers.length === 0 ? (
        <p className="transfer-empty">אין צורך בהעברות כספים – כל השחקנים מאוזנים.</p>
      ) : (
        <ul className="transfer-list">
          {plan.transfers.map((transfer) => (
            <li
              className="transfer-row"
              key={`${transfer.fromPlayerId}-${transfer.toPlayerId}-${transfer.amount.toCanonical()}`}
              aria-label={`${transfer.fromName} מעביר ל${transfer.toName} ${formatMoney(transfer.amount)}`}
            >
              <span className="transfer-name">{transfer.fromName}</span>
              <span className="transfer-arrow" aria-hidden="true">←</span>
              <span className="transfer-name">{transfer.toName}</span>
              <span className="transfer-amount">{formatMoney(transfer.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="transfer-totals">
        <span>מספר העברות: {plan.transfers.length}</span>
        <span>סך הכסף שהועבר: {formatMoney(plan.totalAmount)}</span>
      </p>
    </div>
  )
}
