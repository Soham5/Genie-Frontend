import { describe, expect, it } from 'vitest'
import {
  buildWalkForwardRequest,
  caveats,
  changePct,
  chartRows,
  criteria,
  customSeed,
  DEFAULT_WF_FORM,
  describeFailure,
  drawdownMeasured,
  isUnbounded,
  parseSymbols,
  parseTrainPct,
  parseWindows,
  periodDays,
  periodLabel,
  planWindows,
  presetRange,
  previewPlan,
  readResponse,
  resolveRange,
  ruleMatches,
  unboundedTestWindows,
  verdictText,
  WF_RANGE_OPTIONS,
  type WalkForwardForm,
  type WalkForwardReport,
  type WfSlice,
  type WfWindow,
} from './walkForward'

const TODAY = '2025-06-15'
const form = (patch: Partial<WalkForwardForm> = {}): WalkForwardForm => ({ ...DEFAULT_WF_FORM, strategyId: 'alpha', ...patch })

const slice = (patch: Partial<WfSlice> = {}): WfSlice => ({ total_trades: 5, win_loss_ratio: 1.2, sharpe_ratio: 1, profit_factor: 1.3, net_pnl: 1000, max_drawdown_pct: 0, ...patch })

const win = (n: number, patch: Partial<WfWindow> = {}): WfWindow => ({
  window: n,
  train_period: '2025-01-01 → 2025-03-26',
  test_period: '2025-03-26 → 2025-05-02',
  in_sample: slice(),
  out_of_sample: slice({ sharpe_ratio: 0.5 }),
  degradation_pct: { win_loss_ratio: 0, sharpe_ratio: -50, profit_factor: 0, net_pnl: 0 },
  ...patch,
})

const report = (patch: Partial<WalkForwardReport> = {}): WalkForwardReport => ({
  strategy_id: 'alpha',
  type: 'walk_forward',
  n_windows: 1,
  train_pct: 0.7,
  period: '2025-01-01 → 2025-05-02',
  windows: [win(1)],
  aggregate_oos: { total_trades: 12, total_pnl: 2000, avg_sharpe: 1, avg_win_loss_ratio: 1.6, worst_drawdown_pct: 0 },
  is_robust: false,
  verdict: 'FAIL — strategy may be overfit to training data',
  ...patch,
})

describe('presetRange', () => {
  it('ends yesterday and starts that many calendar months earlier', () => {
    expect(presetRange('3M', TODAY)).toEqual({ start: '2025-03-14', end: '2025-06-14' })
    expect(presetRange('3M', '2026-01-02')).toEqual({ start: '2025-10-01', end: '2026-01-01' })
  })

  it('clamps to the last day of a shorter month instead of rolling over', () => {
    expect(presetRange('3M', '2025-06-01').start).toBe('2025-02-28')
    expect(presetRange('6M', '2025-06-01').start).toBe('2024-11-30')
    expect(presetRange('1Y', '2024-03-01').start).toBe('2023-02-28')
  })

  it('gives every offered preset a range the API accepts', () => {
    for (const { value } of WF_RANGE_OPTIONS) {
      if (value !== 'custom') expect(resolveRange({ range: value, startDate: '', endDate: '' }, TODAY).ok).toBe(true)
    }
  })

  it('seeds a custom range with the span the current preset covers', () => {
    expect(customSeed('6M', TODAY)).toEqual({ startDate: presetRange('6M', TODAY).start, endDate: '2025-06-14' })
    expect(customSeed('custom', TODAY).startDate).toBe(presetRange('1Y', TODAY).start)
  })
})

describe('resolveRange', () => {
  const custom = (startDate: string, endDate: string) => resolveRange({ range: 'custom', startDate, endDate }, TODAY)

  it('counts days the way the API does, without including both ends', () => {
    expect(custom('2024-06-15', '2025-06-14')).toEqual({ ok: true, start: '2024-06-15', end: '2025-06-14', days: 364 })
  })

  it('rejects a span under 60 days and says how long it was', () => {
    expect(custom('2025-05-01', '2025-06-01')).toEqual({ ok: false, error: 'That range covers 31 days; walk-forward needs at least 60.' })
  })

  it('rejects missing, reversed and future dates', () => {
    expect(custom('', '2025-06-01').ok).toBe(false)
    expect(custom('2025-06-01', '2025-01-01').ok).toBe(false)
    expect(custom('2025-01-01', '2025-06-16').ok).toBe(false)
  })
})

describe('planWindows', () => {
  it('mirrors the engine: windows share the range, train takes the floor of its share', () => {
    expect(planWindows(365, 3, 0.7)).toEqual({ windows: 3, windowDays: 121, stepDays: 122, trainDays: 84, testDays: 37 })
    expect(planWindows(95, 1, 0.7)).toEqual({ windows: 1, windowDays: 95, stepDays: 95, trainDays: 66, testDays: 29 })
  })

  it('returns null for a span under the minimum or a bad window count', () => {
    expect(planWindows(59, 3, 0.7)).toBeNull()
    expect(planWindows(100, 0, 0.7)).toBeNull()
    expect(planWindows(100, 2.5, 0.7)).toBeNull()
  })

  it('leaves at least one test day at the strictest allowed settings', () => {
    expect(planWindows(60, 10, 0.9)?.testDays).toBeGreaterThanOrEqual(1)
  })
})

describe('input parsing', () => {
  it('accepts whole windows from 1 to 10 and a train share from 50 to 90', () => {
    expect(parseWindows(' 4 ')).toBe(4)
    expect([parseWindows('0'), parseWindows('11'), parseWindows('3.5'), parseWindows('')]).toEqual([null, null, null, null])
    expect([parseTrainPct('50'), parseTrainPct('90')]).toEqual([50, 90])
    expect([parseTrainPct('49.9'), parseTrainPct('90.1'), parseTrainPct('x')]).toEqual([null, null, null])
  })

  it('reads symbols from text or a list: upper-cased, de-duplicated, junk dropped', () => {
    expect(parseSymbols(' reliance, tcs  infy;RELIANCE\n')).toEqual(['RELIANCE', 'TCS', 'INFY'])
    expect(parseSymbols(['nifty', 7, 'NIFTY', ' '])).toEqual(['NIFTY'])
    expect(parseSymbols(undefined)).toEqual([])
    expect(parseSymbols({ symbols: ['X'] })).toEqual([])
  })
})

describe('previewPlan', () => {
  it('describes what the current form would run', () => {
    const { range, plan } = previewPlan(form(), TODAY)
    expect(range).toMatchObject({ ok: true, days: 365 })
    expect(plan).toMatchObject({ windows: 3, trainDays: 84, testDays: 37 })
  })

  it('keeps the resolved range but has no plan while an input is invalid', () => {
    const { range, plan } = previewPlan(form({ windows: '0' }), TODAY)
    expect(range.ok).toBe(true)
    expect(plan).toBeNull()
  })
})

describe('buildWalkForwardRequest', () => {
  it('builds the body, sending the train share as a fraction and the strategy’s own symbols', () => {
    const built = buildWalkForwardRequest(form(), TODAY, ['NIFTY'])
    expect(built).toMatchObject({
      ok: true,
      request: {
        strategy_id: 'alpha',
        symbols: ['NIFTY'],
        start_date: '2024-06-14',
        end_date: '2025-06-14',
        initial_capital: 100000,
        n_windows: 3,
        train_pct: 0.7,
        risk_stack_enabled: true,
      },
    })
  })

  it('lets typed symbols replace the strategy’s own, and leaves them empty when there are neither', () => {
    const typed = buildWalkForwardRequest(form({ symbols: 'tcs, infy' }), TODAY, ['NIFTY'])
    expect(typed.ok && typed.request.symbols).toEqual(['TCS', 'INFY'])
    const none = buildWalkForwardRequest(form(), TODAY)
    expect(none.ok && none.request.symbols).toEqual([])
  })

  it('treats a blank capital as 0 (fixed size) and honours the risk-controls choice', () => {
    const built = buildWalkForwardRequest(form({ initialCapital: '', riskStack: false }), TODAY)
    expect(built.ok && built.request).toMatchObject({ initial_capital: 0, risk_stack_enabled: false })
  })

  it('reports every problem at once', () => {
    const built = buildWalkForwardRequest(form({ strategyId: '', windows: '0', trainPct: '95', initialCapital: '-5' }), TODAY)
    expect(built.ok).toBe(false)
    if (!built.ok) {
      expect(built.errors).toHaveLength(4)
      expect(built.errors.join(' ')).toMatch(/Select a strategy.*Windows.*Train share.*capital/)
    }
  })

  it('stops a range that is too short before anything is sent', () => {
    const built = buildWalkForwardRequest(form({ range: 'custom', startDate: '2025-05-01', endDate: '2025-06-01' }), TODAY)
    expect(built).toEqual({ ok: false, errors: ['That range covers 31 days; walk-forward needs at least 60.'] })
  })
})

describe('readResponse', () => {
  it('surfaces the HTTP 200 { error } body the API uses when it cannot build windows', () => {
    expect(readResponse({ error: 'Date range too short for walk-forward (need ≥60 days)' })).toEqual({
      ok: false,
      refused: true,
      message: 'Date range too short for walk-forward (need ≥60 days)',
    })
  })

  it('accepts a full report and treats anything else as unrecognised, not refused', () => {
    const r = report()
    expect(readResponse(r)).toEqual({ ok: true, report: r })
    const malformed = [null, 'ok', [], {}, { windows: [] }, { windows: [{}], aggregate_oos: {}, is_robust: true }, { windows: [win(1)], aggregate_oos: {}, is_robust: 'yes' }]
    for (const bad of malformed) {
      expect(readResponse(bad)).toMatchObject({ ok: false, refused: false, message: expect.stringContaining('doesn’t recognise') })
    }
  })
})

describe('period text', () => {
  it('formats and measures a period read off the string', () => {
    expect(periodLabel('2025-01-01 → 2025-05-02')).toBe('01 Jan 2025 → 02 May 2025')
    expect(periodDays('2025-01-01 → 2025-05-02')).toBe(121)
  })

  it('falls back to the text as sent when the shape is unexpected', () => {
    expect(periodLabel('Q1 2025')).toBe('Q1 2025')
    expect(periodDays('Q1 2025')).toBeNull()
  })
})

describe('changePct', () => {
  it('uses the API’s change, except where the train slice gives nothing to compare against', () => {
    expect(changePct(win(1), 'sharpe_ratio')).toBe(-50)
    expect(changePct(win(1, { in_sample: slice({ sharpe_ratio: 0 }) }), 'sharpe_ratio')).toBeNull()
    expect(changePct(win(1, { degradation_pct: { win_loss_ratio: 0, sharpe_ratio: Number.NaN, profit_factor: 0, net_pnl: 0 } }), 'sharpe_ratio')).toBeNull()
  })

  it('blanks the change when either period took no trades, since the API then compares against zeros', () => {
    const idle = win(1, {
      out_of_sample: slice({ total_trades: 0, net_pnl: 0, sharpe_ratio: 0, win_loss_ratio: 0, profit_factor: 0 }),
      degradation_pct: { win_loss_ratio: -100, sharpe_ratio: -100, profit_factor: -100, net_pnl: -100 },
    })
    expect(changePct(idle, 'net_pnl')).toBeNull()
    expect(changePct(idle, 'sharpe_ratio')).toBeNull()
    expect(changePct({ ...idle, in_sample: slice({ total_trades: 0 }), out_of_sample: slice() }, 'net_pnl')).toBeNull()
  })

  it('blanks a ratio compared against the engine’s unbounded stand-in, but not a large P&L', () => {
    const noLosses = win(1, { out_of_sample: slice({ win_loss_ratio: 9999.999, profit_factor: 9999.999 }), degradation_pct: { win_loss_ratio: 499900, sharpe_ratio: 0, profit_factor: 499900, net_pnl: 12 } })
    expect(changePct(noLosses, 'win_loss_ratio')).toBeNull()
    expect(changePct(noLosses, 'profit_factor')).toBeNull()
    expect(changePct({ ...noLosses, in_sample: slice({ win_loss_ratio: 9999.999 }), out_of_sample: slice() }, 'win_loss_ratio')).toBeNull()
    expect(changePct(win(1, { in_sample: slice({ net_pnl: 25000 }), degradation_pct: { win_loss_ratio: 0, sharpe_ratio: 0, profit_factor: 0, net_pnl: 12 } }), 'net_pnl')).toBe(12)
  })
})

describe('unbounded ratios', () => {
  it('recognises only the engine’s stand-in value', () => {
    expect([9999.999, 9999, 4000, 1.5, 0, null, undefined].map(isUnbounded)).toEqual([true, true, false, false, false, false, false])
  })

  it('lists the windows whose test period has no losing trades', () => {
    const windows = [win(1), win(2, { out_of_sample: slice({ win_loss_ratio: 9999.999 }) }), win(3, { in_sample: slice({ win_loss_ratio: 9999.999 }) })]
    expect(unboundedTestWindows(windows)).toEqual([2])
  })
})

describe('caveats', () => {
  it('stays quiet for an ordinary report', () => {
    expect(caveats(report())).toEqual([])
  })

  it('flags a report whose test periods never traded', () => {
    const none = report({ aggregate_oos: { ...report().aggregate_oos, total_trades: 0 } })
    expect(caveats(none)).toEqual([expect.stringContaining('No trades were taken in any test period')])
  })

  it('explains an inflated win/loss average, in the singular and the plural', () => {
    const unbounded = (n: number) => win(n, { out_of_sample: slice({ win_loss_ratio: 9999.999 }) })
    const [one] = caveats(report({ windows: [win(1), unbounded(2)] }))
    expect(one).toContain('Window 2 has no losing trades')
    expect(one).toContain('its win/loss ratio')
    const [many] = caveats(report({ windows: [unbounded(1), win(2), unbounded(3)] }))
    expect(many).toContain('Windows 1, 3 have no losing trades')
    expect(many).toContain('their win/loss ratio')
    expect(many).toContain('Avg Win/Loss')
  })
})

describe('drawdown', () => {
  it('counts as measured only when some slice reports more than zero', () => {
    expect(drawdownMeasured(report())).toBe(false)
    expect(drawdownMeasured(report({ aggregate_oos: { ...report().aggregate_oos, worst_drawdown_pct: 12.5 } }))).toBe(true)
    expect(drawdownMeasured(report({ windows: [win(1, { out_of_sample: slice({ max_drawdown_pct: 3 }) })] }))).toBe(true)
  })
})

describe('verdict rule', () => {
  const agg = report().aggregate_oos

  it('checks each criterion against the numbers and flags drawdown that was not measured', () => {
    const rows = criteria({ ...agg, avg_sharpe: 0.5 }, false)
    expect(Object.values(rows).map((c) => [c.key, c.met, c.measured])).toEqual([
      ['trades', true, true],
      ['sharpe', false, true],
      ['winLoss', true, true],
      ['drawdown', true, false],
    ])
    const strict = criteria({ ...agg, total_trades: 9, worst_drawdown_pct: 20 }, true)
    expect(Object.values(strict).filter((c) => !c.met).map((c) => c.key)).toEqual(['trades', 'drawdown'])
    expect(strict.drawdown.need).toBe('< 20%')
  })

  it('only trusts the checklist while it reproduces the API’s own verdict', () => {
    expect(ruleMatches(report({ is_robust: true }), true)).toBe(true)
    expect(ruleMatches(report({ is_robust: false }), true)).toBe(false)
    expect(ruleMatches(report({ aggregate_oos: { ...agg, avg_sharpe: 0.5 }, is_robust: false }), true)).toBe(true)
  })

  it('drops the PASS/FAIL prefix that the badge already shows', () => {
    expect(verdictText('PASS — strategy generalizes to unseen data')).toBe('Strategy generalizes to unseen data')
    expect(verdictText('FAIL — strategy may be overfit to training data')).toBe('Strategy may be overfit to training data')
    expect(verdictText('Inconclusive')).toBe('Inconclusive')
    expect(verdictText('')).toBe('')
  })
})

describe('chartRows', () => {
  it('pairs each window’s in-sample and out-of-sample value for the chosen metric', () => {
    expect(chartRows([win(1), win(2, { out_of_sample: slice({ net_pnl: -40 }) })], 'net_pnl')).toEqual([
      { name: 'W1', title: 'Window 1', inSample: 1000, outOfSample: 1000 },
      { name: 'W2', title: 'Window 2', inSample: 1000, outOfSample: -40 },
    ])
  })
})

describe('describeFailure', () => {
  it('says what a 403 needs, and keeps unexpected failures prominent', () => {
    const forbidden = describeFailure(403, 'Insufficient role')
    expect(forbidden).toMatchObject({ tone: 'warn', title: expect.stringContaining('walk-forward') })
    expect(forbidden.body).toBe('Walk-forward needs an API key with the trader role. Insufficient role.')
    expect(describeFailure(404, 'Strategy not found')).toMatchObject({ tone: 'warn', body: 'Strategy not found' })
    expect(describeFailure(0, 'Failed to fetch')).toMatchObject({ tone: 'neg', title: 'Couldn’t get a result.' })
    expect(describeFailure(500, 'boom')).toMatchObject({ tone: 'neg', title: 'Walk-forward failed.' })
  })

  it('warns that runs may be saved only when the failure could have happened mid-run', () => {
    expect(describeFailure(0, 'Failed to fetch').body).toBe('Failed to fetch. Some runs may still have been saved; check Stored Results.')
    expect(describeFailure(500, 'boom.').body).toContain('Stored Results')
    for (const status of [401, 403, 404, 422, 429]) expect(describeFailure(status, 'x').body).not.toContain('Stored Results')
  })
})
