/**
 * IndexedDB adapter: persists the active game document in the browser on the current device.
 */
import { DomainError } from '../domain/errors'
import { isGameDocument, type GameDocument } from '../domain/types'
import type { GameRepository } from './repository'

/**
 * IndexedDB database name used by this application.
 */
const DB_NAME = 'poker-night'
/**
 * IndexedDB schema version; increment only when the database schema changes.
 */
const DB_VERSION = 1
/**
 * Object store containing the active game record.
 */
const STORE = 'activeGame'
/**
 * Stable key under which the current game document is stored.
 */
const KEY = 'current'

/**
 * Opens the app database and creates the object store during first-time setup.
 */
function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new DomainError('הדפדפן לא מאפשר שמירה מקומית.'))
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'))
  })
}

/**
 * Runs one IndexedDB request inside a transaction and closes the database when finished.
 */
function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let settled = false
        const finish = (callback: () => void) => {
          if (settled) return
          settled = true
          db.close()
          callback()
        }
        try {
          const transaction = db.transaction(STORE, mode)
          const request = action(transaction.objectStore(STORE))
          let result: T
          request.onsuccess = () => {
            result = request.result
          }
          transaction.oncomplete = () => finish(() => resolve(result))
          transaction.onabort = () => finish(() => reject(transaction.error ?? new Error('IndexedDB transaction aborted')))
          transaction.onerror = () => finish(() => reject(transaction.error ?? new Error('IndexedDB transaction failed')))
        } catch (error) {
          finish(() => reject(error))
        }
      }),
  )
}

/**
 * Creates the repository adapter implementing load, save, and clear operations.
 */
export function createIndexedDbRepository(): GameRepository {
  return {
    async loadActive() {
      const value = await run<GameDocument | undefined>('readonly', (store) => store.get(KEY))
      if (value == null) return null
      if (!isGameDocument(value)) throw new DomainError('נתוני המשחק השמורים אינם תקינים.')
      return value
    },
    async saveActive(game) {
      await run('readwrite', (store) => store.put(game, KEY))
    },
    async clearActive() {
      await run('readwrite', (store) => store.delete(KEY))
    },
  }
}
