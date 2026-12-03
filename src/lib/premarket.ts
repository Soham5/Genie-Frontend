/** Pure helpers for the Market page's premarket section: payload parsing, labels and tones. */

export type Tone = 'pos' | 'neg' | 'warn' | 'info' | 'muted'
export interface Label { text: string; tone: Tone }

export interface IndexGap { symbol: string; spot: number | null; prevClose: number | null; gapPct: number | null; gapState: string }
export interface WallLevel { strike: number; oi: number }
export interface IndexChain {
  symbol: string
  expiry: string | null
  rows: number
  atmStrike: number | null
  pcr: number | null
  pcrState: string
  maxPain: number | null
  support: WallLevel | null
  resistance: WallLevel | null
}
export interface FieldQuality { name: string; status: string; detail: string | null; rows: number | null }
export interface Cues {
  enabled: boolean
  vixState: string
  vixThreshold: number | null
  breadth: { advances: number | null; declines: number | null; signal: string }
  us: { signal: string; symbols: { symbol: string; changePct: number | null; color: string }[] }
  singapore: { symbol: string | null; changePct: number | null; color: string; isProxy: boolean }
  hmm: { regime: string; highVolProb: number | null } | null
}
export interface Sentiment { label: string; score: number | null; votes: Record<string, number> }
export interface PremarketSnapshot {
  timestamp: string
  fresh: boolean
  ageSeconds: number | null
  regime: string
  hmmRegime: string
  sentiment: Sentiment
  indiaVix: number | null
  vixState: string
  fnoBan: string[]
  cues: Cues
  gaps: IndexGap[]
  chains: IndexChain[]
  quality: { status: string; provider: string; fields: FieldQuality[] }
}
export type PremarketPayload = { available: false } | { available: true; snapshot: PremarketSnapshot }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const obj = (v: unknown): Obj => (isObj(v) ? v : {})
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const s = (v: unknown, fallback = 'unknown'): string => (typeof v === 'string' && v ? v : fallback)

const wall = (v: unknown): WallLevel | null => {
  const first = Array.isArray(v) ? obj(v[0]) : {}
  const strike = n(first.strike)
  return strike == null ? null : { strike, oi: n(first.oi) ?? 0 }
}

/** Reads GET /market/premarket. Returns null when the response isn't recognisable as either shape. */
export function readPremarket(raw: unknown): PremarketPayload | null {
  if (!isObj(raw) || typeof raw.available !== 'boolean') return null
  if (!raw.available) return { available: false }
  if (typeof raw.timestamp !== 'string') return null

  const cues = obj(raw.external_cues)
  const breadth = obj(cues.breadth)
  const us = obj(cues.us_indices)
  const sg = obj(cues.singapore_nifty)
  const hmm = isObj(cues.hmm) ? cues.hmm : null
  const sent = obj(raw.sentiment)
  const dq = obj(raw.data_quality)

  const votes: Record<string, number> = {}
  for (const [k, v] of Object.entries(obj(sent.components))) if (typeof v === 'number') votes[k] = v

  return {
    available: true,
    snapshot: {
      timestamp: raw.timestamp,
      fresh: raw.fresh === true,
      ageSeconds: n(raw.age_seconds),
      regime: s(raw.regime),
      hmmRegime: s(raw.hmm_regime),
      sentiment: { label: s(sent.label), score: n(sent.score), votes },
      indiaVix: n(raw.india_vix),
      vixState: s(raw.vix_state),
      fnoBan: Array.isArray(raw.fno_ban_list) ? raw.fno_ban_list.filter((x): x is string => typeof x === 'string') : [],
      cues: {
        enabled: cues.enabled === true,
        vixState: s(cues.vix_stable_state),
        vixThreshold: n(cues.vix_stable_threshold),
        breadth: { advances: n(breadth.advances), declines: n(breadth.declines), signal: s(breadth.signal) },
        us: {
          signal: s(us.signal),
          symbols: Object.entries(obj(us.symbols)).map(([symbol, row]) => ({ symbol, changePct: n(obj(row).change_pct), color: s(obj(row).color) })),
        },
        singapore: { symbol: typeof sg.symbol === 'string' ? sg.symbol : null, changePct: n(sg.change_pct), color: s(sg.color), isProxy: sg.is_proxy === true },
        hmm: hmm ? { regime: s(hmm.regime), highVolProb: n(hmm.high_vol_prob) } : null,
      },
      gaps: Object.entries(obj(raw.indices)).map(([key, v]) => {
        const o = obj(v)
        return { symbol: s(o.symbol, key), spot: n(o.spot), prevClose: n(o.prev_close), gapPct: n(o.gap_pct), gapState: s(o.gap_state) }
      }),
      chains: Object.entries(obj(raw.option_chains)).map(([key, v]) => {
        const o = obj(v)
        const walls = obj(o.oi_walls)
        return {
          symbol: s(o.symbol, key),
          expiry: typeof o.expiry === 'string' ? o.expiry : null,
          rows: n(o.rows) ?? 0,
          atmStrike: n(o.atm_strike),
          pcr: n(o.pcr),
          pcrState: s(o.pcr_state),
          maxPain: n(o.max_pain),
          support: wall(walls.support),
          resistance: wall(walls.resistance),
        }
      }),
      quality: {
        status: s(dq.status),
        provider: s(dq.provider, ''),
        fields: Object.entries(obj(dq.fields)).map(([name, v]) => {
          const o = obj(v)
          return { name, status: s(o.status), detail: typeof o.detail === 'string' ? o.detail : null, rows: n(o.rows) }
        }),
      },
    },
  }
}

/** The snapshot that was built last, so a manual rebuild isn't overwritten by an older polled one. */
export function newer(a: PremarketPayload | null, b: PremarketPayload | null): PremarketPayload | null {
  if (!a || !a.available) return b ?? a
  if (!b || !b.available) return a
  return Date.parse(b.snapshot.timestamp) > Date.parse(a.snapshot.timestamp) ? b : a
}

// ── Labels ────────────────────────────────────────────────────────

export const sentimentLabel = (label: string): Label => ({ text: label, tone: label === 'Bullish' ? 'pos' : label === 'Bearish' ? 'neg' : 'muted' })

export function gapLabel(state: string): Label {
  if (state === 'gap_up') return { text: 'Gap up', tone: 'pos' }
  if (state === 'gap_down') return { text: 'Gap down', tone: 'neg' }
  if (state === 'flat') return { text: 'Flat', tone: 'muted' }
  return { text: 'Unknown', tone: 'muted' }
}

export function pcrLabel(state: string): Label {
  if (state === 'put_heavy') return { text: 'Put-heavy', tone: 'pos' }
  if (state === 'call_heavy') return { text: 'Call-heavy', tone: 'neg' }
  if (state === 'balanced') return { text: 'Balanced', tone: 'muted' }
  return { text: 'Unknown', tone: 'muted' }
}

export function vixLabel(state: string): Label {
  if (state === 'stressed') return { text: 'Stressed', tone: 'neg' }
  if (state === 'calm') return { text: 'Calm', tone: 'pos' }
  if (state === 'normal') return { text: 'Normal', tone: 'muted' }
  return { text: 'Unknown', tone: 'muted' }
}

export function regimeLabel(regime: string): Label {
  if (regime === 'high_volatility') return { text: 'High volatility', tone: 'neg' }
  if (regime === 'low_volatility') return { text: 'Low volatility', tone: 'pos' }
  if (regime === 'normal') return { text: 'Normal', tone: 'muted' }
  return { text: 'Unknown', tone: 'muted' }
}

export function voteLabel(vote: number | null): Label {
  if (vote == null) return { text: 'No data', tone: 'muted' }
  if (vote > 0) return { text: 'Bullish', tone: 'pos' }
  if (vote < 0) return { text: 'Bearish', tone: 'neg' }
  return { text: 'Neutral', tone: 'muted' }
}

export function qualityLabel(status: string): Label {
  if (status === 'ready') return { text: 'Ready', tone: 'pos' }
  if (status === 'stale' || status === 'degraded') return { text: status === 'stale' ? 'Stale' : 'Degraded', tone: 'warn' }
  if (status === 'untrusted') return { text: 'Untrusted', tone: 'neg' }
  if (status === 'missing') return { text: 'Missing', tone: 'muted' }
  return { text: status, tone: 'muted' }
}

const SEVERITY: Record<string, number> = { untrusted: 4, missing: 3, degraded: 2, stale: 1, ready: 0 }

/** Worst-first so the fields that need attention are at the top. */
export function sortedFields(fields: FieldQuality[]): FieldQuality[] {
  return [...fields].sort((a, b) => (SEVERITY[b.status] ?? 0) - (SEVERITY[a.status] ?? 0) || a.name.localeCompare(b.name))
}

const FIELD_NAMES: Record<string, string> = {
  us_indices: 'US indices',
  singapore_nifty: 'GIFT Nifty',
  breadth: 'Market breadth',
  hmm_regime: 'HMM regime',
  fno_ban: 'F&O ban list',
  vix: 'India VIX',
  option_chain: 'Option chain',
}

export function fieldName(name: string): string {
  const [base, sub] = name.split(':')
  const known = FIELD_NAMES[base]
  const text = known ?? (base.length <= 12 && !base.includes('_') ? base.toUpperCase() : base.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()))
  return sub ? `${text} · ${sub.toUpperCase()}` : text
}

/** "just now", "12 min ago", "3 h ago". */
export function ageText(seconds: number | null): string {
  if (seconds == null || seconds < 0) return ''
  if (seconds < 45) return 'just now'
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`
  return `${Math.round(seconds / 3600)} h ago`
}

// ── Sentiment inputs ──────────────────────────────────────────────

export interface CueRow { key: string; label: string; reading: string; vote: number | null; advisory?: boolean }

const signed = (v: number | null, digits = 2) => (v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`)

/** One row per input the server's sentiment is built from, with that input's reading and vote. */
export function cueRows(snap: PremarketSnapshot): CueRow[] {
  const { cues, sentiment } = snap
  const votes = sentiment.votes
  const rows: CueRow[] = []

  const gapKey = Object.keys(votes).find((k) => k.startsWith('gap:'))
  const gapIndex = gapKey ? snap.gaps.find((g) => g.symbol === gapKey.slice(4)) : snap.gaps.find((g) => g.symbol === 'NIFTY') ?? snap.gaps[0]
  if (gapIndex) {
    rows.push({
      key: `gap:${gapIndex.symbol}`,
      label: `${gapIndex.symbol} gap`,
      reading: gapIndex.gapPct == null ? 'no gap computed' : `${signed(gapIndex.gapPct)} vs previous close · ${gapLabel(gapIndex.gapState).text.toLowerCase()}`,
      vote: votes[`gap:${gapIndex.symbol}`] ?? null,
    })
  }

  if (!cues.enabled) {
    rows.push({ key: 'cues-off', label: 'External cues', reading: 'turned off on the server', vote: null })
    return rows
  }

  const usReading = cues.us.symbols.length ? cues.us.symbols.map((x) => `${x.symbol} ${signed(x.changePct)}`).join(', ') : 'no symbols configured'
  rows.push({ key: 'us_indices', label: 'US indices (1 day)', reading: usReading, vote: votes.us_indices ?? null })

  const sg = cues.singapore
  rows.push({
    key: 'singapore_nifty',
    label: 'GIFT Nifty',
    reading: sg.symbol ? `${sg.symbol} ${signed(sg.changePct)}${sg.isProxy ? ' · proxy' : ''}` : 'no data',
    vote: votes.singapore_nifty ?? null,
  })

  const b = cues.breadth
  rows.push({
    key: 'breadth',
    label: 'Market breadth',
    reading: b.advances == null || b.declines == null ? 'no data' : `${b.advances.toLocaleString('en-IN')} advancing · ${b.declines.toLocaleString('en-IN')} declining`,
    vote: votes.breadth ?? null,
  })

  const thr = cues.vixThreshold
  rows.push({
    key: 'vix',
    label: 'India VIX',
    reading: cues.vixState === 'unknown' ? 'no data' : `${cues.vixState === 'volatile' ? 'above' : 'at or below'} ${thr ?? 'the'} threshold`,
    vote: votes.vix ?? null,
  })

  if (cues.hmm) {
    rows.push({
      key: 'hmm',
      label: 'HMM regime',
      reading: `${cues.hmm.regime.replaceAll('_', ' ')}${cues.hmm.highVolProb == null ? '' : ` · ${Math.round(cues.hmm.highVolProb * 100)}% high-vol probability`}`,
      vote: null,
      advisory: true,
    })
  }
  return rows
}

/** "+0.40 · 4 inputs", or an explanation when nothing had data. */
export function scoreText(sent: Sentiment): string {
  const inputs = Object.keys(sent.votes).length
  if (sent.score == null || inputs === 0) return 'no inputs had data'
  return `score ${sent.score >= 0 ? '+' : ''}${sent.score.toFixed(2)} · ${inputs} input${inputs === 1 ? '' : 's'}`
}
