/**
 * Modal workflows for adding players, recording buy-ins, player exits, and game completion.
 */
import { useState } from 'react'
import { derive, previewExit, previewSummary } from '../domain/engine'
import { Qty, parseChips } from '../domain/money'
import { errorText } from '../domain/errors'
import type { GameDocument } from '../domain/types'
import { formatBuyIns, formatChips, formatMoney, formatProfit } from '../ui/format'
import { Modal } from './Modal'
import { QuotePreview } from './QuotePreview'

/**
 * Dialog for entering a player name and their initial buy-in.
 */
export function AddPlayerDialog({
  buyInPrice,
  chipsPerBuyIn,
  busy,
  onClose,
  onSubmit,
}: {
  buyInPrice: string
  chipsPerBuyIn: string
  busy: boolean
  onClose: () => void
  onSubmit: (name: string, amount: string) => Promise<void>
}) {
  // Name currently entered for the new player.
  const [name, setName] = useState('')
  // Money amount currently entered for the player’s initial/additional buy-in.
  const [amount, setAmount] = useState('')
  // Validation or persistence error displayed by this dialog.
  const [error, setError] = useState<string | null>(null)

  /** Validates the dialog input through the parent action and reports failures. */
  async function submit() {
    setError(null)
    try {
      await onSubmit(name, amount)
    } catch (caught) {
      setError(errorText(caught, 'השמירה נכשלה. השחקן לא נוסף.'))
    }
  }

  return (
    <Modal title="הוספת שחקן" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label>
          שם השחקן
          <input value={name} onChange={(event) => setName(event.target.value)} autoFocus autoComplete="off" maxLength={30} />
        </label>
        <label>
          סכום קנייה ראשונית
          <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" autoComplete="off" />
        </label>
        <QuotePreview amount={amount} buyInPrice={buyInPrice} chipsPerBuyIn={chipsPerBuyIn} />
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="row-actions">
          <button type="button" className="ghost" onClick={onClose}>ביטול</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'שומר...' : 'הוספה לשולחן'}</button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * Shared dialog for entering or correcting a buy-in, with optional confirmation.
 */
export function BuyInDialog({
  title,
  submitLabel,
  initialAmount = '',
  requireConfirm,
  buyInPrice,
  chipsPerBuyIn,
  busy,
  onClose,
  onSubmit,
}: {
  title: string
  submitLabel: string
  initialAmount?: string
  requireConfirm: boolean
  buyInPrice: string
  chipsPerBuyIn: string
  busy: boolean
  onClose: () => void
  onSubmit: (amount: string) => Promise<void>
}) {
  // Money amount currently entered for the player’s initial/additional buy-in.
  const [amount, setAmount] = useState(initialAmount)
  // Whether the user has advanced to the explicit confirmation step.
  const [confirming, setConfirming] = useState(false)
  // Validation or persistence error displayed by this dialog.
  const [error, setError] = useState<string | null>(null)

  /** Validates the dialog input through the parent action and reports failures. */
  async function submit() {
    setError(null)
    if (requireConfirm && !confirming) {
      if (!amount.trim()) {
        setError('יש להזין סכום.')
        return
      }
      setConfirming(true)
      return
    }
    try {
      await onSubmit(amount)
    } catch (caught) {
      setError(errorText(caught, 'השמירה נכשלה. הקנייה לא עודכנה.'))
    }
  }

  return (
    <Modal title={confirming ? 'אישור תיקון' : title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {confirming ? <p>לעדכן את הקנייה לסכום הזה? הפעולה המקורית תישאר בהיסטוריה.</p> : null}
        {confirming ? null : (
          <label>
            סכום בשקלים
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" autoFocus autoComplete="off" />
          </label>
        )}
        <QuotePreview amount={amount} buyInPrice={buyInPrice} chipsPerBuyIn={chipsPerBuyIn} />
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="row-actions">
          <button type="button" className="ghost" onClick={confirming ? () => setConfirming(false) : onClose}>
            {confirming ? 'חזרה' : 'ביטול'}
          </button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'שומר...' : submitLabel}</button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * Dialog for entering remaining chips and reviewing the player’s cash-out value.
 */
export function ExitDialog({
  game,
  playerId,
  busy,
  onClose,
  onConfirm,
}: {
  game: GameDocument
  playerId: string
  busy: boolean
  onClose: () => void
  onConfirm: (chips: string) => Promise<void>
}) {
  const player = game.players.find((item) => item.id === playerId)
  // Current stage of the exit/end-game dialog workflow.
  const [step, setStep] = useState<'ask' | 'chips' | 'review'>('ask')
  // Chip counts entered by the user for the relevant player or players.
  const [chips, setChips] = useState('')
  // Calculated exit preview shown before the player is removed from the table.
  const [preview, setPreview] = useState<ReturnType<typeof previewExit> | null>(null)
  // Validation or persistence error displayed by this dialog.
  const [error, setError] = useState<string | null>(null)
  if (!player) return null

  /** Sends the reviewed values to the parent action and handles any error. */
  async function confirm() {
    setError(null)
    try {
      await onConfirm(chips)
    } catch (caught) {
      setError(errorText(caught, 'השמירה נכשלה. היציאה לא נרשמה.'))
    }
  }

  return (
    <Modal title={`יציאה · ${player.name}`} onClose={onClose}>
      {step === 'ask' ? (
        <div className="stack">
          <p>האם אתה בטוח שברצונך להוציא את השחקן מהמשחק?</p>
          <div className="row-actions">
            <button type="button" className="ghost" onClick={onClose}>ביטול</button>
            <button type="button" className="danger" onClick={() => setStep('chips')}>כן, להמשיך</button>
          </div>
        </div>
      ) : null}
      {step === 'chips' ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            try {
              setPreview(previewExit(game, playerId, chips))
              setError(null)
              setStep('review')
            } catch (caught) {
              setError(errorText(caught, 'כמות הצ\'יפים אינה תקינה.'))
            }
          }}
        >
          <label>
            כמות הצ'יפים שנשארה ל{player.name}
            <input value={chips} onChange={(event) => setChips(event.target.value)} inputMode="decimal" autoFocus autoComplete="off" />
          </label>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <div className="row-actions">
            <button type="button" className="ghost" onClick={() => setStep('ask')}>חזרה</button>
            <button type="submit" className="primary">המשך לסיכום</button>
          </div>
        </form>
      ) : null}
      {step === 'review' && preview ? (
        <div className="stack">
          <ul className="history-facts">
            <li>השקעה: {formatMoney(preview.invested)}</li>
            <li>כניסות: {formatBuyIns(preview.buyIns)}</li>
            <li>צ'יפים ביציאה: {formatChips(preview.remainingChips)}</li>
            <li>שווי ביציאה: {formatMoney(preview.cashOut)}</li>
            <li className={formatProfit(preview.profitLoss).tone}>רווח / הפסד: {formatProfit(preview.profitLoss).text}</li>
          </ul>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <div className="row-actions">
            <button type="button" className="ghost" onClick={() => setStep('chips')}>חזרה</button>
            <button type="button" className="danger" disabled={busy} onClick={() => void confirm()}>
              {busy ? 'שומר...' : 'אישור יציאה'}
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  )
}


/**
 * Dialog for entering final chip stacks and reviewing whether the game balances.
 */
export function EndGameDialog({
  game,
  busy,
  onClose,
  onConfirm,
}: {
  game: GameDocument
  busy: boolean
  onClose: () => void
  onConfirm: (stacks: { playerId: string; chips: string }[]) => Promise<void>
}) {
  // Only players still seated at the table need a final chip count.
  const active = game.players.filter((player) => player.status === 'active')
  // Chip counts entered by the user for the relevant player or players.
  const [chips, setChips] = useState<Record<string, string>>({})
  // Current stage of the exit/end-game dialog workflow.
  const [step, setStep] = useState<'entry' | 'confirm'>('entry')
  // Validation or persistence error displayed by this dialog.
  const [error, setError] = useState<string | null>(null)

  /** Converts the per-player chip input map into the payload expected by the engine. */
  function stacks() {
    return active.map((player) => ({
      playerId: player.id,
      chips: chips[player.id] ?? '',
    }))
  }

  /** Sends the reviewed values to the parent action and handles any error. */
  async function confirm() {
    setError(null)
    try {
      await onConfirm(stacks())
    } catch (caught) {
      setError(errorText(caught, 'השמירה נכשלה. המשחק לא הסתיים.'))
    }
  }

  // Calculate confirmation values using the current game's settings.
  // Preview of the final summary based on the currently entered stacks.
  const confirmationSummary =
    step === 'confirm' ? previewSummary(game, stacks()) : null

  // Chip total expected to remain on the table before final stacks are entered.
  const expectedTableChips =
    step === 'confirm' ? derive(game).tableChips : null

  // Sum of all final chip counts currently entered by the user.
  const enteredTableChips =
    step === 'confirm'
      ? stacks().reduce(
          (total, stack) => total.add(parseChips(stack.chips)),
          Qty.zero(),
        )
      : null

  // Indicates whether entered final chips differ from the expected table total.
  const chipsMismatch =
    enteredTableChips !== null &&
    expectedTableChips !== null &&
    !enteredTableChips.eq(expectedTableChips)

  return (
    <Modal title="סיום משחק" onClose={onClose}>
      {step === 'entry' ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            try {
              previewSummary(game, stacks())
              setError(null)
              setStep('confirm')
            } catch (caught) {
              setError(errorText(caught, 'יש להזין כמות צ\'יפים תקינה.'))
            }
          }}
        >
          {active.length === 0 ? (
            <p>
              אין שחקנים פעילים בשולחן. אפשר לסיים לפי נתוני היציאה שכבר נשמרו.
            </p>
          ) : (
            <p>הזינו את הצ'יפים שנשארו לכל שחקן שעדיין בשולחן.</p>
          )}

          {active.map((player) => (
            <label key={player.id}>
              {player.name}
              <input
                value={chips[player.id] ?? ''}
                onChange={(event) =>
                  setChips((current) => ({
                    ...current,
                    [player.id]: event.target.value,
                  }))
                }
                inputMode="decimal"
                autoComplete="off"
              />
            </label>
          ))}

          {error ? (
            <p className="form-error" role="alert">{error}</p>
          ) : null}

          <div className="row-actions">
            <button type="button" className="ghost" onClick={onClose}>
              ביטול
            </button>
            <button type="submit" className="primary">
              המשך לאישור
            </button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <p>לאשר את כמויות הצ'יפים ולחשב את הסיכום?</p>

          {active.length === 0 ? (
            <p>לא נשארו שחקנים פעילים.</p>
          ) : null}

          <ul className="history-facts">
            {active.map((player) => {
              const playerSummary = confirmationSummary?.players.find(
                (result) => result.playerId === player.id,
              )

              return (
                <li key={player.id}>
                  {player.name}: {formatChips(playerSummary!.finalChips)}
                  {' · '}
                  {formatMoney(playerSummary!.finalCash)}
                </li>
              )
            })}
          </ul>

          {chipsMismatch ? (
            <p className="form-error" role="alert">
              שימו לב! סך הצ'יפים שהוזנו אינו תואם לכמות הצ'יפים הצפויה בשולחן.
              <br />
              הוזנו: {formatChips(enteredTableChips!)}
              <br />
              צפוי בשולחן: {formatChips(expectedTableChips!)}
            </p>
          ) : null}

          {error ? (
            <p className="form-error" role="alert">{error}</p>
          ) : null}

          <div className="row-actions">
            <button
              type="button"
              className="ghost"
              onClick={() => setStep('entry')}
            >
              חזרה
            </button>

            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? 'מחשב...' : 'המשך לסיכום'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
