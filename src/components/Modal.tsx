/**
 * Reusable modal dialog shell with close behavior.
 */
import { useEffect, type ReactNode } from 'react'

/**
 * Reusable accessible dialog frame; renders the supplied title/content and close control.
 */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    /** Closes the modal when Escape is pressed while it is open. */
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="סגירה">
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}
