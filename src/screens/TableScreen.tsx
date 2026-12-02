/**
 * Main live-table screen and coordinator for player, history, and end-game dialogs.
 */
import { useEffect, useRef, useState } from 'react'
import { HistoryList } from '../components/HistoryList'
import { Modal } from '../components/Modal'
import { MoneyTriple } from '../components/MoneyTriple'
import { AddPlayerDialog, BuyInDialog, EndGameDialog, ExitDialog } from '../components/dialogs'
import {
  addBuyIn,
  addPlayer,
  cancelBuyIn,
  correctBuyIn,
  endGame,
  exitPlayer,
  personalHistory,
  type DerivedView,
} from '../domain/engine'
import { errorText } from '../domain/errors'
import type { GameDocument } from '../domain/types'
import { formatBuyIns, formatChips, formatInput, formatMoney } from '../ui/format'

/**
 * Maps seat numbers to CSS positioning classes for the nine table positions.
 */
const SEAT_CLASS = ['', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']

type Panel =
  | { type: 'add' }
  | { type: 'actions'; playerId: string }
  | { type: 'buyin'; playerId: string }
  | { type: 'personal'; playerId: string }
  | { type: 'exit'; playerId: string }
  | { type: 'history' }
  | { type: 'end' }

type Editor = { type: 'edit'; buyInEventId: string } | { type: 'cancel'; buyInEventId: string }

/**
 * Renders the live poker table and coordinates all player, history, and game-end dialogs.
 */
export function TableScreen({
  game,
  view,
  busy,
  commit,
}: {
  game: GameDocument
  view: DerivedView
  busy: boolean
  commit: (mutator: (current: GameDocument) => GameDocument) => Promise<GameDocument>
}) {
  // Identifies the currently open table panel/dialog and its associated player, if any.
  const [panel, setPanel] = useState<Panel | null>(null)
  // Tracks whether the history flow is editing or cancelling a specific buy-in.
  const [editor, setEditor] = useState<Editor | null>(null)
  // Player ID temporarily highlighted after a successful table update.
  const [flashId, setFlashId] = useState<string | null>(null)
  // Error message shown inside the current cancellation workflow.
  const [error, setError] = useState<string | null>(null)
  // Timer handle for clearing the temporary player highlight.
  const flashTimer = useRef<number | null>(null)

  useEffect(() => () => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
  }, [])

  /** Temporarily highlights a player card after a successful table action. */
  function flash(playerId: string) {
    setFlashId(playerId)
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => {
      setFlashId((current) => (current === playerId ? null : current))
    }, 700)
  }

  // Resolves the player associated with the currently open player-action panel.
  const actionPlayer = panel && 'playerId' in panel ? view.players.find((player) => player.id === panel.playerId) : undefined
  // Resolves the buy-in record currently selected for editing/cancellation.
  const editedBuyIn = editor ? view.buyIns.find((buyIn) => buyIn.id === editor.buyInEventId) : undefined

  return (
    <main className="screen table-screen">
      <header className="app-header">
        <button type="button" className="ghost" data-testid="history" onClick={() => setPanel({ type: 'history' })}>
          היסטוריה
        </button>
        <h1>פוקר נייט</h1>
        <button type="button" className="end-btn" data-testid="end-game" onClick={() => setPanel({ type: 'end' })}>
          סיום משחק
        </button>
      </header>
      <div className="table-wrap">
        <div className="table-grid">
          {view.seats.map(({ seat, player }) => (
            <div className={`seat ${SEAT_CLASS[seat]}`} key={seat}>
              {player ? (
                <button
                  type="button"
                  className={flashId === player.id ? 'player-card flash' : 'player-card'}
                  data-testid={`player-${player.id}`}
                  onClick={() => setPanel({ type: 'actions', playerId: player.id })}
                >
                  <span className="seat-no">{seat}</span>
                  <strong>{player.name}</strong>
                  <span>{formatMoney(player.totalInvested)}</span>
                  <span>{formatBuyIns(player.totalBuyIns)}</span>
                  <span>{formatChips(player.chipsReceived)}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="seat-add"
                  data-testid={`seat-${seat}`}
                  aria-label={`הוספת שחקן למקום ${seat}`}
                  onClick={() => setPanel({ type: 'add' })}
                >
                  +
                </button>
              )}
            </div>
          ))}
          <div className="felt">
            <p className="felt-kicker">כרגע בשולחן</p>
            <p className="felt-money" data-testid="table-money">{formatMoney(view.tableMoney)}</p>
            <p className="felt-chips" data-testid="table-chips">{formatChips(view.tableChips)}</p>
            <p className="felt-rate">{formatMoney(view.buyInPrice)} = {formatChips(view.chipsPerBuyIn)}</p>
          </div>
        </div>
      </div>

      {panel?.type === 'add' ? (
        <AddPlayerDialog
          buyInPrice={game.buyInPrice}
          chipsPerBuyIn={game.chipsPerBuyIn}
          busy={busy}
          onClose={() => setPanel(null)}
          onSubmit={async (name, amount) => {
            const before = new Set(game.players.map((player) => player.id))
            const next = await commit((current) => addPlayer(current, name, amount))
            const added = next.players.find((player) => !before.has(player.id))
            if (added) flash(added.id)
            setPanel(null)
          }}
        />
      ) : null}

      {panel?.type === 'actions' && actionPlayer ? (
        <Modal title={actionPlayer.name} onClose={() => setPanel(null)}>
          <div className="action-list">
            <button type="button" className="primary" onClick={() => setPanel({ type: 'buyin', playerId: actionPlayer.id })}>קנייה נוספת</button>
            <button type="button" className="primary" onClick={() => setPanel({ type: 'personal', playerId: actionPlayer.id })}>היסטוריית קניות אישית</button>
            <button type="button" className="danger" onClick={() => setPanel({ type: 'exit', playerId: actionPlayer.id })}>יציאה מהמשחק</button>
          </div>
        </Modal>
      ) : null}

      {panel?.type === 'buyin' && actionPlayer ? (
        <BuyInDialog
          title={`קנייה נוספת · ${actionPlayer.name}`}
          submitLabel="אישור"
          requireConfirm={false}
          buyInPrice={game.buyInPrice}
          chipsPerBuyIn={game.chipsPerBuyIn}
          busy={busy}
          onClose={() => setPanel(null)}
          onSubmit={async (amount) => {
            await commit((current) => addBuyIn(current, actionPlayer.id, amount))
            flash(actionPlayer.id)
            setPanel(null)
          }}
        />
      ) : null}

      {panel?.type === 'personal' && actionPlayer ? (
        <Modal title={`היסטוריה · ${actionPlayer.name}`} onClose={() => setPanel(null)}>
          <HistoryList
            entries={personalHistory(view, game, actionPlayer.id)}
            buyIns={view.buyIns}
            editable={false}
            busy={busy}
          />
        </Modal>
      ) : null}

      {panel?.type === 'exit' ? (
        <ExitDialog
          game={game}
          playerId={panel.playerId}
          busy={busy}
          onClose={() => setPanel(null)}
          onConfirm={async (chips) => {
            await commit((current) => exitPlayer(current, panel.playerId, chips))
            setPanel(null)
          }}
        />
      ) : null}

      {panel?.type === 'history' ? (
        <Modal title="היסטוריית המשחק" onClose={() => setPanel(null)}>
          <HistoryList
            entries={view.history}
            buyIns={view.buyIns}
            editable
            busy={busy}
            onEdit={(buyInEventId) => setEditor({ type: 'edit', buyInEventId })}
            onCancel={(buyInEventId) => setEditor({ type: 'cancel', buyInEventId })}
          />
        </Modal>
      ) : null}

      {panel?.type === 'end' ? (
        <EndGameDialog
          game={game}
          busy={busy}
          onClose={() => setPanel(null)}
          onConfirm={async (stacks) => {
            await commit((current) => endGame(current, stacks))
            setPanel(null)
          }}
        />
      ) : null}

      {editor?.type === 'edit' && editedBuyIn ? (
        <BuyInDialog
          title="עריכת קנייה"
          submitLabel="אישור התיקון"
          initialAmount={formatInput(editedBuyIn.amount)}
          requireConfirm
          buyInPrice={game.buyInPrice}
          chipsPerBuyIn={game.chipsPerBuyIn}
          busy={busy}
          onClose={() => setEditor(null)}
          onSubmit={async (amount) => {
            await commit((current) => correctBuyIn(current, editedBuyIn.id, amount))
            flash(editedBuyIn.playerId)
            setEditor(null)
          }}
        />
      ) : null}

      {editor?.type === 'cancel' && editedBuyIn ? (
        <Modal title="ביטול קנייה" onClose={() => setEditor(null)}>
          <div className="stack">
            <p>לבטל את הקנייה הזו? הפעולה המקורית תישאר בהיסטוריה.</p>
            <MoneyTriple amount={editedBuyIn.amount} buyIns={editedBuyIn.buyIns} chips={editedBuyIn.chips} />
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <div className="row-actions">
              <button type="button" className="ghost" onClick={() => setEditor(null)}>חזרה</button>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => {
                  setError(null)
                  void commit((current) => cancelBuyIn(current, editedBuyIn.id))
                    .then(() => setEditor(null))
                    .catch((caught: unknown) => setError(errorText(caught, 'השמירה נכשלה. הביטול לא נרשם.')))
                }}
              >
                {busy ? 'שומר...' : 'אישור הביטול'}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </main>
  )
}
