/**
 * Landing screen shown when there is no active game.
 */
/**
 * Landing screen displayed when no active game is loaded.
 */
export function HomeScreen({ onCreate }: { onCreate: () => void }) {
  return (
    <main className="screen start-screen">
      <div className="hero-felt" aria-hidden="true">
        <span />
      </div>
      <p className="eyebrow">פוקר עם החברים</p>
      <h1>פוקר נייט</h1>
      <p className="lede">נמאס מדף ועט?  <br /> ניהול משחק הפוקר שלכם בצורה הכי נוחה שיש! </p>
      <button type="button" className="primary xl" data-testid="new-game" onClick={onCreate}>
        משחק חדש
      </button>
      <footer className="copyright">© created by Moshiko Frastai</footer>
    </main>
  )
}
