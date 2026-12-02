# Poker Night — Project Guide

This guide describes the current React + TypeScript implementation. The inline English comments in `src/` explain the purpose of modules, exported types, functions, important constants, and meaningful React state variables.

## 1. Application architecture

The project is separated into five main layers:

| Layer | Folder | Responsibility |
|---|---|---|
| Screens | `src/screens/` | Full-page views: home, game setup, live table, and final summary. |
| Components | `src/components/` | Reusable UI elements and modal workflows. |
| State | `src/state/` | React state, loading, saving, and coordination of game mutations. |
| Domain | `src/domain/` | Poker rules, validation, exact arithmetic, event history, and derived results. |
| Data | `src/data/` | Persistence interface and the browser IndexedDB implementation. |

`src/App.tsx` connects these layers. It reads the active game through `useGame`, asks the domain engine to derive the current view, and chooses which screen to render.

## 2. Important data flow

1. A screen collects raw text input from the user.
2. The screen calls an action exposed by `useGame`.
3. `useGame` runs the domain operation and serializes writes so two saves cannot overlap.
4. The domain engine validates the action and returns a new `GameDocument` with the relevant event appended.
5. The repository saves the new document in IndexedDB.
6. React state is updated, `App` calls `derive`, and the screens receive a fresh `DerivedView`.

The domain engine does not depend on React or IndexedDB. This separation keeps poker rules testable and allows the storage implementation to be replaced later without rewriting the calculations.

## 3. Domain model and event history

`GameDocument` is the persisted source of truth. It contains game settings, player records, the event list, and completion metadata.

The event list is append-oriented. Important event types are:

- `player_joined` — records a player joining and links their initial buy-in.
- `buy_in` — records an initial or additional investment.
- `buy_in_corrected` — records a correction linked to the original buy-in; it does not erase the earlier event.
- `buy_in_cancelled` — marks a buy-in as cancelled without deleting the original event.
- `player_exited` — records a player leaving and the chips they retained.
- `game_ended` — records final chip stacks and completes the game.

`foldBuyIns` replays buy-in-related events to determine the effective state of each buy-in. `buildHistory` converts events into UI-ready history rows. `derive` combines these calculations into the live table view. When the game is completed, `buildSummary` calculates the final results.

## 4. Exact money and chip arithmetic

Use `Qty` from `src/domain/money.ts` for domain calculations. It stores a rational value as a numerator and denominator using `bigint`, avoiding JavaScript floating-point rounding errors.

Stored quantities are canonical strings (integer, decimal, or fraction). Parse user input with `parseMoney`, `parseChips`, or `parseChipsPerBuyIn`; do not use `parseFloat` for poker calculations.

Core conversions:

- Buy-in count = money amount ÷ price of one buy-in.
- Chips received = money amount × chips per buy-in ÷ buy-in price.
- Cash-out value = remaining chips × buy-in price ÷ chips per buy-in.
- Profit/loss = cash-out value − total invested.

Formatting functions in `src/ui/format.ts` are for display only. Keep formatting separate from domain calculations.

## 5. Persistence

`GameRepository` in `src/data/repository.ts` defines three operations: load the active game, save it, and clear it.

`createIndexedDbRepository` implements that contract using the browser's IndexedDB database. The current database stores one active game under a stable key. The storage is local to the browser/device; it is not automatically synchronized between phones or computers.

`isGameDocument` performs a basic runtime shape check on data loaded from storage. Domain validation and consistency checks are handled by the engine.

## 6. Main source files

### Application and state

- `src/main.tsx` — React entry point and global stylesheet loading.
- `src/App.tsx` — top-level loading/error/game-screen routing.
- `src/state/useGame.ts` — active-game state, initial load, write lock, save/clear actions.

### Domain

- `src/domain/types.ts` — persisted game and event types.
- `src/domain/errors.ts` — expected domain errors and safe UI messages.
- `src/domain/money.ts` — exact rational arithmetic, validation, conversions, and quantity formatting.
- `src/domain/engine.ts` — game actions, event interpretation, history, derived table view, and final summary.
- `src/domain/transfers.ts` — minimum payments that settle final profit/loss, including an even split of an unbalanced difference.
- `src/domain/engine.test.ts` — automated tests for arithmetic and game behavior.

### Data and UI

- `src/data/repository.ts` — storage abstraction.
- `src/data/indexeddb.ts` — IndexedDB adapter.
- `src/ui/format.ts` — UI-specific display formatting.
- `src/screens/` — full-screen flows.
- `src/components/` — reusable display components and dialogs.

## 7. Safe change guidelines

- Keep poker rules and calculations in `src/domain/`, not inside screen components.
- Keep browser persistence in `src/data/`; screens should use the `useGame` API instead of accessing IndexedDB directly.
- Add a new event type when an action must remain auditable in history. Avoid silently rewriting or deleting old events.
- Use `Qty` for all monetary and chip arithmetic.
- Keep UI labels and formatting changes in screens/components/CSS; they should not alter domain calculations.
- After changing code, run the available checks from the project folder: `npm test` and `npm run build`.

## 8. Documentation convention

The source comments are written in English and use JSDoc-style blocks above important declarations. Document exported APIs, domain types, reusable components, non-obvious helpers, constants, and meaningful state variables. Short-lived local variables whose purpose is already obvious from the expression are intentionally not annotated individually, to keep the implementation readable.
