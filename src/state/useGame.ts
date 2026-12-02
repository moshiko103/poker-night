/**
 * React state controller: loads, updates, saves, and clears the active game while preventing overlapping writes.
 */
import { useEffect, useRef, useState } from 'react'
import { createIndexedDbRepository } from '../data/indexeddb'
import { createGame, type CreateGameInput } from '../domain/engine'
import { DomainError, errorText } from '../domain/errors'
import type { GameDocument } from '../domain/types'

/**
 * Shared browser-storage adapter used by the game state hook.
 */
const repository = createIndexedDbRepository()
/**
 * Generic message shown when a persistence operation fails unexpectedly.
 */
const SAVE_FAILED = 'השמירה נכשלה. הפעולה האחרונה לא נשמרה. נסו שוב.'

/**
 * Owns the active game state, initial load, serialized updates, and persistence actions.
 */
export function useGame() {
  // Current persisted game; null means the app is at the home/setup screen.
  const [game, setGame] = useState<GameDocument | null>(null)
  // Keeps the UI in its loading state until the initial IndexedDB read settles.
  const [loading, setLoading] = useState(true)
  // Error from the initial read; distinct from errors while saving later changes.
  const [loadError, setLoadError] = useState<string | null>(null)
  // User-visible persistence error banner for failed writes.
  const [saveError, setSaveError] = useState<string | null>(null)
  // Disables conflicting UI actions while a write operation is in progress.
  const [busy, setBusy] = useState(false)
  // Synchronous latest-game reference used by queued mutations without stale React state.
  const gameRef = useRef<GameDocument | null>(null)
  // Prevents two write operations from running at the same time.
  const lock = useRef(false)

  useEffect(() => {
    let active = true
    repository
      .loadActive()
      .then((stored) => {
        if (!active) return
        gameRef.current = stored
        setGame(stored)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(errorText(error, 'לא הצלחנו לקרוא את המשחק השמור בדפדפן.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  /** Runs one persistence task at a time and centralizes busy/error handling. */
  async function exclusive<T>(task: () => Promise<T>): Promise<T> {
    if (lock.current) throw new DomainError('הפעולה הקודמת עדיין מתבצעת.')
    lock.current = true
    setBusy(true)
    try {
      return await task()
    } catch (error) {
      if (!(error instanceof DomainError)) setSaveError(SAVE_FAILED)
      throw error
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  /** Saves a new document, then synchronizes the ref and React state. */
  async function persist(next: GameDocument): Promise<GameDocument> {
    await repository.saveActive(next)
    gameRef.current = next
    setGame(next)
    setSaveError(null)
    return next
  }

  return {
    game,
    loading,
    loadError,
    saveError,
    busy,
    /** Clears the save-error banner after the user dismisses it. */
    dismissSaveError() {
      setSaveError(null)
    },
    /** Creates a fresh game and persists it as the active game. */
    create(input: CreateGameInput) {
      return exclusive(async () => {
        const next = createGame(input)
        await persist(next)
      })
    },
    /** Applies a domain mutation to the latest game and persists the result. */
    update(mutator: (current: GameDocument) => GameDocument) {
      return exclusive(async () => {
        const current = gameRef.current
        if (!current) throw new DomainError('אין משחק פעיל.')
        return persist(mutator(current))
      })
    },
    /** Clears the completed game and returns the application to its home state. */
    finishAndLeave() {
      return exclusive(async () => {
        await repository.clearActive()
        gameRef.current = null
        setGame(null)
        setSaveError(null)
      })
    },
    /** Clears stored game data and resets load/save error state. */
    clearStored() {
      return exclusive(async () => {
        await repository.clearActive()
        gameRef.current = null
        setGame(null)
        setLoadError(null)
        setSaveError(null)
      })
    },
  }
}
