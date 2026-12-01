import { useEffect, useState, type ReactNode } from 'react'
import { LoaderCircle, Square } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** A long request in flight: what it is doing, how long it has taken, and a way to stop waiting. */
export function RunningPanel({ title, headline, detail, note, onCancel }: {
  title: string
  headline: ReactNode
  detail: ReactNode
  note: ReactNode
  onCancel: () => void
}) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const started = Date.now()
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500)
    return () => window.clearInterval(id)
  }, [])

  return (
    <Panel className="sb-scroll-target" title={title}>
      <div className="sb-running" role="status" aria-live="polite">
        <LoaderCircle size={26} className="sb-spin" />
        <div className="grow">
          <strong>{headline}</strong>
          <p className="muted">{detail}</p>
        </div>
        <span className="num muted" aria-label="Elapsed time">{clock(seconds)}</span>
        <button type="button" className="btn" onClick={onCancel}>
          <Square size={13} /> Cancel
        </button>
      </div>
      <p className="sb-note">{note}</p>
    </Panel>
  )
}
