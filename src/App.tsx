/**
 * Application shell: loads the active game, derives its display model, and selects the current screen.
 */
import { useMemo, useState } from 'react'
import { derive } from './domain/engine'
import { DomainError } from './domain/errors'
import { CreateGameScreen } from './screens/CreateGameScreen'
import { HomeScreen } from './screens/HomeScreen'
import { SummaryScreen } from './screens/SummaryScreen'
import { TableScreen } from './screens/TableScreen'
import { useGame } from './state/useGame'

/** Coordinates application loading, error recovery, and screen selection. */
export default function App() {
  // Central game-state API returned by the useGame hook.
  const api = useGame()
  // Toggles the new-game setup screen while no game is active.
  const [creating, setCreating] = useState(false)
  // Memoized read model; domain errors are captured for the recovery screen.
  const derived = useMemo(() => {
    if (!api.game) return { view: null, error: null as string | null }
    try {
      return { view: derive(api.game), error: null as string | null }
    } catch (error) {
      return {
        view: null,
        error: error instanceof DomainError ? error.message : 'נתוני המשחק פגומים.',
      }
    }
  }, [api.game])

  // Screen selected from loading/error/game lifecycle state.
  let screen
  if (api.loading) {
    screen = <main className="screen center-screen"><p>טוען את המשחק...</p></main>
  } else if (api.loadError || derived.error) {
    screen = (
      <main className="screen center-screen">
        <h1>לא ניתן לטעון את המשחק</h1>
        <p>{api.loadError ?? derived.error}</p>
        <button type="button" className="danger xl" onClick={() => void api.clearStored()}>
          מחיקת הנתונים השמורים
        </button>
      </main>
    )
  } else if (!api.game || !derived.view) {
    screen = creating
      ? <CreateGameScreen busy={api.busy} onCancel={() => setCreating(false)} onSubmit={api.create} />
      : <HomeScreen onCreate={() => setCreating(true)} />
  } else if (derived.view.status === 'completed' && derived.view.summary) {
    screen = (
      <SummaryScreen
        summary={derived.view.summary}
        busy={api.busy}
        onFinish={api.finishAndLeave}
      />
    )
  } else {
    screen = <TableScreen game={api.game} view={derived.view} busy={api.busy} commit={api.update} />
  }

  return (
    <>
      {api.saveError ? (
        <div className="banner" role="alert">
          <span>{api.saveError}</span>
          <button type="button" onClick={api.dismissSaveError}>סגירה</button>
        </div>
      ) : null}
      {screen}
    </>
  )
}
