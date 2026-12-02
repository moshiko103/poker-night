/**
 * Storage contract separating game logic from the persistence implementation.
 */
import type { GameDocument } from '../domain/types'

/**
 * Persistence boundary for the active game.
 * A future cloud store (for example Supabase) can implement this same contract
 * without changing the domain engine or the screens.
 */
/**
 * Persistence API used by application state; storage can be replaced without changing domain logic.
 */
export interface GameRepository {
  loadActive(): Promise<GameDocument | null>
  saveActive(game: GameDocument): Promise<void>
  clearActive(): Promise<void>
}
