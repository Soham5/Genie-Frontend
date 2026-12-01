import { useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { ApiError, apiGet } from '@/api/client'
import { useApi } from '@/api/useApi'
import { Badge, Callout, Panel, Skeleton } from '@/components/ui/Panel'
import { Stat } from '@/components/ui/Stat'
import { fmtNum, fmtPct } from '@/lib/format'
import {
  ageText, cueRows, fieldName, gapLabel, newer, pcrLabel, qualityLabel, readPremarket, regimeLabel, scoreText, sentimentLabel,
  sortedFields, voteLabel, vixLabel, type Label, type PremarketPayload, type PremarketSnapshot,
} from '@/lib/premarket'
import { ApiNote, fmtRel, fmtStamp } from '../ops/shared'

const statTone = (l: Label) => (l.tone === 'pos' || l.tone === 'neg' ? l.tone : undefined)
const dash = (v: number | null, digits = 2) => (v == null ? '—' : fmtNum(v, digits))

function Snapshot({ snap }: { snap: PremarketSnapshot }) {
  const sentiment = sentimentLabel(snap.sentiment.label)
  const regime = regimeLabel(snap.regime)
  const vix = vixLabel(snap.vixState)
  const rows = useMemo(() => cueRows(snap), [snap])
  const fields = useMemo(() => sortedFields(snap.quality.fields), [snap.quality.fields])
  const notReady = fields.filter((f) => f.status !== 'ready')

  const symbols = [...new Set([...snap.gaps.map((g) => g.symbol), ...snap.chains.map((c) => c.symbol)])]
  const gapOf = (sym: string) => snap.gaps.find((g) => g.symbol === sym)
  const chainOf = (sym: string) => snap.chains.find((c) => c.symbol === sym)

  return (
    <>
      <div className="grid cols-4">
        <Stat label="Sentiment" value={sentiment.text} tone={statTone(sentiment)} foot={scoreText(snap.sentiment)} help="Advisory only. Each input that has data votes bullish, neutral or bearish; the score is their average. It never blocks trading." />
        <Stat label="Regime" value={regime.text} tone={statTone(regime)} foot={snap.hmmRegime !== 'unknown' ? `HMM: ${snap.hmmRegime.replaceAll('_', ' ')}` : 'from India VIX'} help="A coarse volatility regime taken from India VIX alone." />
        <Stat label="India VIX" value={dash(snap.indiaVix)} tone={statTone(vix)} foot={snap.vixState === 'unknown' ? 'no premarket quote' : vix.text.toLowerCase()} />
        <Stat label="F&O ban" value={snap.fnoBan.length} foot={snap.fnoBan.length ? snap.fnoBan.slice(0, 4).join(', ') + (snap.fnoBan.length > 4 ? ` +${snap.fnoBan.length - 4}` : '') : 'no stocks in ban'} help="Stocks in the F&O ban period: no fresh positions can be taken in them." />
      </div>

      {notReady.length > 0 && (
        <Callout tone="warn" title={`${notReady.length} of ${fields.length} inputs aren't ready.`}>
          {notReady.slice(0, 5).map((f) => fieldName(f.name)).join(', ')}{notReady.length > 5 ? ` and ${notReady.length - 5} more` : ''}. Sentiment only counts inputs that had data.
        </Callout>
      )}

      <Panel flush title="Index gaps and option positioning" sub="Pre-open spot against the previous close, and the nearest expiry's chain.">
        {symbols.length === 0 ? (
          <div style={{ padding: 12 }}><Callout tone="info">No index data in this snapshot.</Callout></div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl tbl--dense">
              <thead>
                <tr>
                  <th>Index</th><th className="r">Spot</th><th className="r">Prev close</th><th className="r">Gap</th>
                  <th>Expiry</th><th className="r">PCR</th><th className="r">Max pain</th><th className="r">Support</th><th className="r">Resistance</th>
                </tr>
              </thead>
              <tbody>
                {symbols.map((sym) => {
                  const g = gapOf(sym)
                  const c = chainOf(sym)
                  const gl = gapLabel(g?.gapState ?? 'unknown')
                  const pl = pcrLabel(c?.pcrState ?? 'unknown')
                  return (
                    <tr key={sym}>
                      <td><strong>{sym}</strong></td>
                      <td className="r num">{dash(g?.spot ?? null)}</td>
                      <td className="r num muted">{dash(g?.prevClose ?? null)}</td>
                      <td className="r">
                        {g?.gapPct == null ? <span className="muted">—</span> : <span className={`num ${gl.tone === 'muted' ? '' : gl.tone}`}>{fmtPct(g.gapPct, 2, true)}</span>}{' '}
                        <Badge tone={gl.tone}>{gl.text}</Badge>
                      </td>
                      <td className="muted">{c?.expiry ?? '—'}</td>
                      <td className="r">{c?.pcr == null ? <span className="muted">—</span> : <><span className="num">{fmtNum(c.pcr)}</span> <Badge tone={pl.tone}>{pl.text}</Badge></>}</td>
                      <td className="r num">{dash(c?.maxPain ?? null, 0)}</td>
                      <td className="r num">{dash(c?.support?.strike ?? null, 0)}</td>
                      <td className="r num">{dash(c?.resistance?.strike ?? null, 0)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid cols-2">
        <Panel flush title="Sentiment inputs" sub="What each input read, and how it voted.">
          <div className="tbl-wrap">
            <table className="tbl tbl--dense">
              <thead><tr><th>Input</th><th>Reading</th><th className="r">Vote</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const v = voteLabel(r.vote)
                  return (
                    <tr key={r.key}>
                      <td>{r.label}</td>
                      <td className="muted">{r.reading}</td>
                      <td className="r">{r.advisory ? <Badge tone="outline" title="Shown for context; not part of the sentiment score.">Advisory</Badge> : <Badge tone={v.tone}>{v.text}</Badge>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel flush title="Data quality" sub={`${snap.quality.provider ? `${snap.quality.provider} · ` : ''}worst status first`} actions={<Badge tone={qualityLabel(snap.quality.status).tone}>{qualityLabel(snap.quality.status).text}</Badge>}>
          {fields.length === 0 ? (
            <div style={{ padding: 12 }}><Callout tone="info">The snapshot reported no per-field quality.</Callout></div>
          ) : (
            <div className="tbl-wrap">
              <table className="tbl tbl--dense">
                <thead><tr><th>Field</th><th>Status</th><th>Detail</th></tr></thead>
                <tbody>
                  {fields.map((f) => {
                    const q = qualityLabel(f.status)
                    return (
                      <tr key={f.name}>
                        <td>{fieldName(f.name)}</td>
                        <td><Badge tone={q.tone}>{q.text}</Badge></td>
                        <td className="muted">{f.detail ?? (f.rows != null ? `${f.rows} rows` : '')}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  )
}

/** The premarket snapshot the Genie API builds around 09:05 IST, shown on the Market page. */
export default function PremarketSection({ enabled }: { enabled: boolean }) {
  const res = useApi<unknown>('/market/premarket', { poll: 120000, enabled })
  const [rebuilt, setRebuilt] = useState<PremarketPayload | null>(null)
  const [building, setBuilding] = useState(false)
  const [buildError, setBuildError] = useState<ApiError | null>(null)
  const [builtEmpty, setBuiltEmpty] = useState(false)

  const polled = useMemo(() => (res.data == null ? null : readPremarket(res.data)), [res.data])
  const payload = newer(polled, rebuilt)

  const rebuild = async () => {
    setBuilding(true)
    setBuildError(null)
    setBuiltEmpty(false)
    try {
      const next = readPremarket(await apiGet<unknown>('/market/premarket', { refresh: true }))
      if (next?.available) setRebuilt(next)
      else setBuiltEmpty(true)
      res.refresh()
    } catch (e) {
      setBuildError(e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : 'Request failed.'))
    } finally {
      setBuilding(false)
    }
  }

  const snap = payload?.available ? payload.snapshot : null
  const sub = snap
    ? `Built ${fmtStamp(snap.timestamp)} IST${fmtRel(snap.timestamp) ? ` (${fmtRel(snap.timestamp)})` : ageText(snap.ageSeconds) ? ` (${ageText(snap.ageSeconds)})` : ''}. The server builds one around 09:05 IST.`
    : 'The server builds a snapshot around 09:05 IST, before the market opens.'

  return (
    <Panel
      title="Premarket"
      sub={sub}
      actions={
        <>
          {snap && <Badge tone={snap.fresh ? 'pos' : 'warn'} dot>{snap.fresh ? 'Fresh' : 'Stale'}</Badge>}
          <button type="button" className="btn btn--sm" onClick={() => void rebuild()} disabled={building || !enabled} aria-label="Rebuild premarket snapshot now" title="Collect a new snapshot now instead of waiting for the next scheduled one.">
            <RefreshCw size={13} /> {building ? 'Building…' : 'Rebuild'}
          </button>
        </>
      }
    >
      <div className="stack">
        {buildError && <ApiNote error={buildError} what="a new premarket snapshot" />}
        {builtEmpty && <Callout tone="warn" title="Nothing was built.">The server returned no snapshot. Premarket collection may be turned off on the server.</Callout>}
        {res.error && !res.data && !rebuilt ? (
          <ApiNote error={res.error} what="the premarket snapshot" />
        ) : res.loading && !res.data && !rebuilt ? (
          <Skeleton height={120} />
        ) : payload == null && res.data == null ? (
          <Skeleton height={120} />
        ) : payload == null ? (
          <Callout tone="warn" title="Unexpected response.">The premarket endpoint returned something this page doesn&apos;t recognise.</Callout>
        ) : !payload.available ? (
          <Callout tone="info" title="No premarket snapshot yet.">Rebuild to collect one now. If that returns nothing, premarket collection may be turned off on the server.</Callout>
        ) : (
          <Snapshot snap={payload.snapshot} />
        )}
      </div>
    </Panel>
  )
}
