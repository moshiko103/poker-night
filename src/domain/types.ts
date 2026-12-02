/**
 * Canonical persisted data model: game status, players, events, and game document validation.
 */
/**
 * Lifecycle state of the game document.
 */
export type GameStatus = 'active' | 'completed'
/**
 * Whether a player is still at the table or has exited.
 */
export type PlayerStatus = 'active' | 'exited'
/**
 * Distinguishes a player’s first buy-in from later additional buy-ins.
 */
export type BuyInKind = 'initial' | 'additional'

/**
 * Persisted identity and seating information for one player.
 */
export interface PlayerRecord {
  id: string
  name: string
  seat: number
  status: PlayerStatus
  addedAt: string
  exitChips: string | null
}

/**
 * Final chip count associated with a player when the game ends.
 */
export interface FinalStack {
  playerId: string
  chips: string
}

/**
 * Discriminated event union forming the append-only game history.
 */
export type GameEvent =
  | {
      type: 'player_joined'
      id: string
      at: string
      playerId: string
      name: string
      seat: number
      buyInEventId: string
    }
  | {
      type: 'buy_in'
      id: string
      at: string
      playerId: string
      kind: BuyInKind
      amount: string
    }
  | {
      type: 'buy_in_corrected'
      id: string
      at: string
      playerId: string
      buyInEventId: string
      previousAmount: string
      newAmount: string
    }
  | {
      type: 'buy_in_cancelled'
      id: string
      at: string
      playerId: string
      buyInEventId: string
      amount: string
    }
  | {
      type: 'player_exited'
      id: string
      at: string
      playerId: string
      name: string
      remainingChips: string
    }
  | {
      type: 'game_ended'
      id: string
      at: string
      stacks: FinalStack[]
    }

/**
 * Complete persisted state: game settings, players, event log, and completion metadata.
 */
export interface GameDocument {
  id: string
  createdAt: string
  status: GameStatus
  buyInPrice: string
  chipsPerBuyIn: string
  players: PlayerRecord[]
  events: GameEvent[]
  endedAt: string | null
}

/**
 * Performs a basic runtime shape check before stored data is trusted as a game document.
 */
export function isGameDocument(value: unknown): value is GameDocument {
  if (!value || typeof value !== 'object') return false
  const game = value as Partial<GameDocument>
  return (
    typeof game.id === 'string' &&
    (game.status === 'active' || game.status === 'completed') &&
    typeof game.buyInPrice === 'string' &&
    typeof game.chipsPerBuyIn === 'string' &&
    Array.isArray(game.players) &&
    Array.isArray(game.events)
  )
}
