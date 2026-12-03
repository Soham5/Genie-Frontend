import { describe, expect, it } from 'vitest'
import { ageText, cueRows, fieldName, newer, readPremarket, scoreText, sortedFields, type PremarketPayload, type PremarketSnapshot } from './premarket'

const RAW = {
  available: true,
  fresh: true,
  age_seconds: 30,
  timestamp: '2026-12-02T03:35:00+00:00',
  regime: 'normal',
  hmm_regime: 'unknown',
  sentiment: { label: 'Bullish', score: 0.5, components: { 'gap:NIFTY': 1, us_indices: 1, breadth: 0, vix: 0 } },
  india_vix: 12.4,
  vix_state: 'normal',
  fno_ban_list: ['RBLBANK'],
  external_cues: {
    enabled: true,
    vix_stable_state: 'stable',
    vix_stable_threshold: 15,
    breadth: { advances: 1200, declines: 800, signal: 'bullish' },
    us_indices: { signal: 'green', symbols: { NASDAQ: { change_pct: 0.4, color: 'green' }, DOW: { change_pct: 0.2, color: 'green' } } },
    singapore_nifty: { symbol: null, change_pct: null, color: 'unknown' },
  },
  indices: { NIFTY: { symbol: 'NIFTY', spot: 25900, prev_close: 25780, gap_pct: 0.465, gap_state: 'gap_up' } },
  option_chains: {
    NIFTY: { symbol: 'NIFTY', expiry: '02-Dec-2026', rows: 50, atm_strike: 25900, pcr: 1.1, pcr_state: 'balanced', max_pain: 26000, oi_walls: { resistance: [{ strike: 26000, oi: 5 }], support: [{ strike: 25800, oi: 7 }] } },
  },
  data_quality: { status: 'degraded', provider: 'nse', fields: { singapore_nifty: { status: 'missing' }, vix: { status: 'ready' }, 'option_chain:nifty': { status: 'ready', rows: 50 } } },
}

function snap(over: Record<string, unknown> = {}): PremarketSnapshot {
  const p = readPremarket({ ...RAW, ...over })
  if (!p || !p.available) throw new Error('expected a snapshot')
  return p.snapshot
}

describe('readPremarket', () => {
  it('reads an available snapshot', () => {
    const s = snap()
    expect(s.sentiment).toEqual({ label: 'Bullish', score: 0.5, votes: { 'gap:NIFTY': 1, us_indices: 1, breadth: 0, vix: 0 } })
    expect(s.chains[0]).toMatchObject({ symbol: 'NIFTY', pcr: 1.1, support: { strike: 25800, oi: 7 }, resistance: { strike: 26000, oi: 5 } })
    expect(s.gaps[0]).toMatchObject({ symbol: 'NIFTY', gapPct: 0.465, prevClose: 25780 })
    expect(s.cues.singapore.symbol).toBeNull()
    expect(s.cues.hmm).toBeNull()
  })

  it('reads the "nothing built yet" shape', () => {
    expect(readPremarket({ available: false, snapshot: null })).toEqual({ available: false })
  })

  it('rejects anything else, and survives missing nested parts', () => {
    expect(readPremarket({ hello: 'world' })).toBeNull()
    expect(readPremarket(null)).toBeNull()
    expect(readPremarket({ available: true })).toBeNull()
    const bare = readPremarket({ available: true, timestamp: '2026-12-02T03:35:00+00:00' })
    expect(bare && bare.available && bare.snapshot.chains).toEqual([])
    expect(bare && bare.available && bare.snapshot.sentiment.label).toBe('unknown')
  })
})

describe('newer', () => {
  const at = (t: string): PremarketPayload => ({ available: true, snapshot: snap({ timestamp: t }) })
  it('prefers the later snapshot, and any snapshot over none', () => {
    const a = at('2026-12-02T03:35:00+00:00')
    const b = at('2026-12-02T03:50:00+00:00')
    expect(newer(a, b)).toBe(b)
    expect(newer(b, a)).toBe(b)
    expect(newer({ available: false }, a)).toBe(a)
    expect(newer(a, { available: false })).toBe(a)
    expect(newer(null, null)).toBeNull()
  })
})

describe('cueRows', () => {
  it('pairs every input with its reading and vote', () => {
    const rows = cueRows(snap())
    expect(rows.map((r) => [r.key, r.vote])).toEqual([['gap:NIFTY', 1], ['us_indices', 1], ['singapore_nifty', null], ['breadth', 0], ['vix', 0]])
    expect(rows[0].reading).toBe('+0.47% vs previous close · gap up')
    expect(rows[1].reading).toBe('NASDAQ +0.40%, DOW +0.20%')
    expect(rows[2].reading).toBe('no data')
    expect(rows[4].reading).toBe('at or below 15 threshold')
  })

  it('labels the US cue as daily and flags a proxy GIFT Nifty quote', () => {
    const rows = cueRows(snap({ external_cues: { ...RAW.external_cues, singapore_nifty: { symbol: 'GIFTNIFTY 29-Dec-2026', change_pct: 0.82, color: 'green', is_proxy: false } } }))
    expect(rows[1].label).toBe('US indices (1 day)')
    expect(rows[2].reading).toBe('GIFTNIFTY 29-Dec-2026 +0.82%')
    const proxy = cueRows(snap({ external_cues: { ...RAW.external_cues, singapore_nifty: { symbol: 'NIFTY29DEC26FUT', change_pct: -0.5, color: 'red', is_proxy: true } } }))
    expect(proxy[2].reading).toBe('NIFTY29DEC26FUT -0.50% · proxy')
  })

  it('says so when external cues are off, and marks HMM as advisory', () => {
    const off = cueRows(snap({ external_cues: { enabled: false } }))
    expect(off.map((r) => r.key)).toEqual(['gap:NIFTY', 'cues-off'])
    const hmm = cueRows(snap({ external_cues: { ...RAW.external_cues, hmm: { regime: 'high_vol', high_vol_prob: 0.72 } } })).at(-1)
    expect(hmm).toMatchObject({ key: 'hmm', vote: null, advisory: true })
    expect(hmm?.reading).toContain('72% high-vol probability')
  })
})

describe('helpers', () => {
  it('scoreText explains an empty sentiment', () => {
    expect(scoreText({ label: 'Bullish', score: 0.5, votes: { a: 1, b: 0 } })).toBe('score +0.50 · 2 inputs')
    expect(scoreText({ label: 'Unknown', score: null, votes: {} })).toBe('no inputs had data')
  })

  it('sorts data-quality fields worst first', () => {
    const names = sortedFields([
      { name: 'b', status: 'ready', detail: null, rows: null },
      { name: 'a', status: 'degraded', detail: null, rows: null },
      { name: 'c', status: 'missing', detail: null, rows: null },
    ]).map((f) => f.name)
    expect(names).toEqual(['c', 'a', 'b'])
  })

  it('names fields readably', () => {
    expect(fieldName('option_chain:banknifty')).toBe('Option chain · BANKNIFTY')
    expect(fieldName('us_indices')).toBe('US indices')
    expect(fieldName('nifty')).toBe('NIFTY')
  })

  it('formats age', () => {
    expect(ageText(10)).toBe('just now')
    expect(ageText(600)).toBe('10 min ago')
    expect(ageText(7200)).toBe('2 h ago')
    expect(ageText(null)).toBe('')
  })
})
