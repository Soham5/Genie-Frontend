/**
 * Types and pure helpers behind the Walk-Forward tab: building and validating the request, previewing the
 * engine's window arithmetic, and reading a response that reports some failures as HTTP 200 with an `error` key.
 * No React, no network.
 */
import { RANGE_OPTIONS, fmtIsoDay, parseAmount, type RangePreset } from './strategyBacktest'

/** The API refuses shorter ranges ("need ≥60 days"). */
export const MIN_SPAN_DAYS = 60
/** Not an API rule (any count is accepted): more windows over the shortest range leave test slices of a couple of days. */
export const MAX_WINDOWS = 10
export const TRAIN_PCT_MIN = 50
export const TRAIN_PCT_MAX = 90

export type WfPreset = Exclude<RangePreset, '1M' | 'custom'>
export type WfRange = WfPreset | 'custom'

/** One month is under the 60-day minimum, so the presets start at three. */
export const WF_RANGE_OPTIONS = RANGE_OPTIONS.filter((o): o is { value: WfRange; label: string } => o.value !== '1M')

const PRESET_MONTHS: Record<WfPreset, number> = { '3M': 3, '6M': 6, '1Y': 12, '2Y': 24 }

export interface WalkForwardForm {
  strategyId: string
  range: WfRange
  /** `YYYY-MM-DD`, used only when `range` is `custom`. */
  startDate: string
  endDate: string
  /** The numeric fields hold raw input text so they can be cleared and retyped. */
  windows: string
  /** Percent, e.g. `70`. */
  trainPct: string
  /** Empty means 0: the engine's fixed-size simulation, without risk controls. */
  initialCapital: string
  riskStack: boolean
  /** Optional override, comma- or space-separated. Empty means the strategy's own symbols. */
  symbols: string
}

export const DEFAULT_WF_FORM: WalkForwardForm = {
  strategyId: '',
  range: '1Y',
  startDate: '',
  endDate: '',
  windows: '3',
  trainPct: '70',
  initialCapital: '100000',
  riskStack: true,
  symbols: '',
}

export interface WalkForwardRequest {
  strategy_id: string
  symbols: string[]
  start_date: string
  end_date: string
  initial_capital: number
  n_windows: number
  /** A fraction, e.g. `0.7`. */
  train_pct: number
  risk_stack_enabled: boolean
}

// ── Dates ───────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000

function utcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Whole days from `from` to `to` (both `YYYY-MM-DD`), the way the API counts a range's length. */
export const daysBetween = (from: string, to: string): number => Math.round((utcMs(to) - utcMs(from)) / DAY_MS)

/**
 * The span a preset covers, resolved the way the API resolves them for backtests: ending yesterday and
 * starting that many calendar months earlier. The walk-forward endpoint takes dates only, so the page does this itself.
 */
export function presetRange(preset: WfPreset, today: string): { start: string; end: string } {
  const end = new Date(utcMs(today) - DAY_MS)
  const first = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - PRESET_MONTHS[preset], 1))
  // A 31st has no counterpart in a shorter month, so clamp instead of rolling into the next one.
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(end.getUTCDate(), lastDay))
  return { start: isoOf(first.getTime()), end: isoOf(end.getTime()) }
}

export type RangeResult = { ok: true; start: string; end: string; days: number } | { ok: false; error: string }

export function resolveRange(form: Pick<WalkForwardForm, 'range' | 'startDate' | 'endDate'>, today: string): RangeResult {
  let start: string
  let end: string
  if (form.range === 'custom') {
    if (!form.startDate || !form.endDate) return { ok: false, error: 'Pick both a start and an end date.' }
    if (form.startDate > form.endDate) return { ok: false, error: 'The start date must be on or before the end date.' }
    if (form.endDate > today) return { ok: false, error: 'The end date cannot be in the future.' }
    start = form.startDate
    end = form.endDate
  } else {
    ;({ start, end } = presetRange(form.range, today))
  }
  const days = daysBetween(start, end)
  if (days < MIN_SPAN_DAYS) return { ok: false, error: `That range covers ${days} days; walk-forward needs at least ${MIN_SPAN_DAYS}.` }
  return { ok: true, start, end, days }
}

/** Dates for switching to "Custom Range": the span the current preset covers, so nothing changes until a date is edited. */
export function customSeed(range: WfRange, today: string): { startDate: string; endDate: string } {
  const { start, end } = presetRange(range === 'custom' ? '1Y' : range, today)
  return { startDate: start, endDate: end }
}

// ── Window plan ─────────────────────────────────────────────────────────

export interface WindowPlan {
  windows: number
  /** Days from one window's start to the next. */
  stepDays: number
  windowDays: number
  trainDays: number
  testDays: number
}

/** The engine's own arithmetic, so the form can say what a run will do before it is sent. */
export function planWindows(totalDays: number, windows: number, trainFraction: number): WindowPlan | null {
  if (totalDays < MIN_SPAN_DAYS || !Number.isInteger(windows) || windows < 1) return null
  const windowDays = Math.floor(totalDays / windows)
  const stepDays = windows > 1 ? Math.floor((totalDays - windowDays) / (windows - 1)) : windowDays
  const trainDays = Math.floor(windowDays * trainFraction)
  const testDays = windowDays - trainDays
  return testDays > 0 ? { windows, stepDays, windowDays, trainDays, testDays } : null
}

export function parseWindows(text: string): number | null {
  const n = parseAmount(text)
  return n != null && Number.isInteger(n) && n >= 1 && n <= MAX_WINDOWS ? n : null
}

/** Percent between the bounds, or null. */
export function parseTrainPct(text: string): number | null {
  const n = parseAmount(text)
  return n != null && n >= TRAIN_PCT_MIN && n <= TRAIN_PCT_MAX ? n : null
}

/** What the current form would run, for a live summary; the plan is null while any input is invalid. */
export function previewPlan(form: WalkForwardForm, today: string): { range: RangeResult; plan: WindowPlan | null } {
  const range = resolveRange(form, today)
  const windows = parseWindows(form.windows)
  const train = parseTrainPct(form.trainPct)
  return { range, plan: range.ok && windows != null && train != null ? planWindows(range.days, windows, train / 100) : null }
}

// ── Symbols ─────────────────────────────────────────────────────────────

/** Upper-cased, de-duplicated tickers from typed text or a strategy's `params.symbols`; anything else yields none. */
export function parseSymbols(input: unknown): string[] {
  const parts = typeof input === 'string' ? input.split(/[\s,;]+/) : Array.isArray(input) ? input.filter((s): s is string => typeof s === 'string') : []
  return [...new Set(parts.map((s) => s.trim().toUpperCase()).filter(Boolean))]
}

// ── Request ─────────────────────────────────────────────────────────────

export type BuildResult = { ok: true; request: WalkForwardRequest; plan: WindowPlan } | { ok: false; errors: string[] }

/**
 * Validates the form (mirroring the API's rules so mistakes surface before a long run) and builds the request body.
 * The API tests the NIFTY 50 stocks when `symbols` is empty, whatever the strategy trades, so a strategy's own
 * symbols (`ownSymbols`) are sent unless the form overrides them.
 */
export function buildWalkForwardRequest(form: WalkForwardForm, today: string, ownSymbols: readonly string[] = []): BuildResult {
  const errors: string[] = []
  if (!form.strategyId) errors.push('Select a strategy.')

  const range = resolveRange(form, today)
  if (!range.ok) errors.push(range.error)

  const windows = parseWindows(form.windows)
  if (windows == null) errors.push(`Windows must be a whole number from 1 to ${MAX_WINDOWS}.`)

  const train = parseTrainPct(form.trainPct)
  if (train == null) errors.push(`Train share must be between ${TRAIN_PCT_MIN}% and ${TRAIN_PCT_MAX}%.`)

  let capital = 0
  if (form.initialCapital.trim()) {
    const v = parseAmount(form.initialCapital)
    if (v == null || v < 0) errors.push('Initial capital must be a number of 0 or more.')
    else capital = v
  }

  if (errors.length || !range.ok || windows == null || train == null) return { ok: false, errors }
  const plan = planWindows(range.days, windows, train / 100)
  if (!plan) return { ok: false, errors: ['These settings leave no test period in each window. Use fewer windows or a smaller train share.'] }

  const typed = parseSymbols(form.symbols)
  return {
    ok: true,
    plan,
    request: {
      strategy_id: form.strategyId,
      symbols: typed.length ? typed : [...ownSymbols],
      start_date: range.start,
      end_date: range.end,
      initial_capital: capital,
      n_windows: windows,
      train_pct: train / 100,
      risk_stack_enabled: form.riskStack,
    },
  }
}

/** Server details are sometimes bare fragments; this keeps them readable when more text follows. */
export const sentence = (text: string) => {
  const t = text.trim()
  return /[.!?…]$/.test(t) ? t : `${t}.`
}

export function describeFailure(status: number, message: string): { tone: 'warn' | 'neg'; title: string; body: string } {
  switch (status) {
    case 401:
      return { tone: 'warn', title: 'The API rejected the key.', body: sentence(message) }
    case 403:
      return { tone: 'warn', title: 'This key can’t run walk-forward.', body: `Walk-forward needs an API key with the trader role. ${sentence(message)}` }
    case 404:
      return { tone: 'warn', title: 'That strategy no longer exists.', body: message }
    case 422:
      return { tone: 'warn', title: 'The API rejected the request.', body: message }
    case 429:
      return { tone: 'warn', title: 'Too many requests.', body: `Wait a moment before running again. ${sentence(message)}` }
    default:
      // The server saves each period as it goes, so a dropped connection or a crash part-way can leave some runs stored.
      return {
        tone: 'neg',
        title: status === 0 ? 'Couldn’t get a result.' : 'Walk-forward failed.',
        body: `${sentence(message)} Some runs may still have been saved; check Stored Results.`,
      }
  }
}

// ── Response ────────────────────────────────────────────────────────────

/** Metrics of one train or test slice. A slice without trades reports zeros, not a missing value. */
export interface WfSlice {
  total_trades: number
  win_loss_ratio: number
  sharpe_ratio: number
  profit_factor: number
  net_pnl: number
  max_drawdown_pct: number
}

/** Percent change from the train slice to the test slice; the API sends 0 when the train value is 0. */
export interface WfDegradation {
  win_loss_ratio: number
  sharpe_ratio: number
  profit_factor: number
  net_pnl: number
}

export interface WfWindow {
  /** 1-based. */
  window: number
  /** `YYYY-MM-DD → YYYY-MM-DD`. */
  train_period: string
  test_period: string
  in_sample: WfSlice
  out_of_sample: WfSlice
  degradation_pct: WfDegradation
}

export interface WfAggregate {
  total_trades: number
  total_pnl: number
  avg_sharpe: number
  avg_win_loss_ratio: number
  worst_drawdown_pct: number
}

export interface WalkForwardReport {
  strategy_id: string
  type: 'walk_forward'
  n_windows: number
  /** A fraction, e.g. `0.7`. */
  train_pct: number
  period: string
  windows: WfWindow[]
  aggregate_oos: WfAggregate
  is_robust: boolean
  verdict: string
}

/** `refused`: the API answered with its own `error` body, which it only does before running anything. */
export type ReadResult = { ok: true; report: WalkForwardReport } | { ok: false; refused: boolean; message: string }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The API answers HTTP 200 with `{ error }` when it can't build windows, so a successful request still needs checking. */
export function readResponse(raw: unknown): ReadResult {
  if (isObject(raw) && typeof raw.error === 'string') return { ok: false, refused: true, message: raw.error }
  if (
    isObject(raw) &&
    Array.isArray(raw.windows) &&
    raw.windows.length > 0 &&
    raw.windows.every((w) => isObject(w) && isObject(w.in_sample) && isObject(w.out_of_sample)) &&
    isObject(raw.aggregate_oos) &&
    typeof raw.is_robust === 'boolean'
  ) {
    return { ok: true, report: raw as unknown as WalkForwardReport }
  }
  return { ok: false, refused: false, message: 'The API answered with something this page doesn’t recognise.' }
}

const PERIOD = /^(\d{4}-\d{2}-\d{2})\s*→\s*(\d{4}-\d{2}-\d{2})$/

/** Splits `2025-01-01 → 2025-05-02`; read off the text so no timezone can shift a date. */
export function splitPeriod(text: string): { from: string; to: string } | null {
  const m = PERIOD.exec(text.trim())
  return m ? { from: m[1], to: m[2] } : null
}

/** "01 Jan 2025 → 02 May 2025", or the text as sent when it isn't in the expected shape. */
export function periodLabel(text: string): string {
  const p = splitPeriod(text)
  return p ? `${fmtIsoDay(p.from)} → ${fmtIsoDay(p.to)}` : text
}

export function periodDays(text: string): number | null {
  const p = splitPeriod(text)
  return p ? daysBetween(p.from, p.to) : null
}

type Compared = keyof WfDegradation

/** The engine reports 9999.999 for a win/loss ratio or profit factor when a slice has no losing trades. */
const UNBOUNDED_FROM = 9999
export const isUnbounded = (v: number | null | undefined): boolean => v != null && v >= UNBOUNDED_FROM

const RATIOS: readonly Compared[] = ['win_loss_ratio', 'profit_factor']

/** The API's change figure, or null where there is nothing to compare against (it sends 0 for a zero train value). */
export function changePct(w: WfWindow, key: Compared): number | null {
  const base = w.in_sample[key]
  const change = w.degradation_pct?.[key]
  if (!base || change == null || !Number.isFinite(change)) return null
  // A period with no trades reports zeros, so the API's change is measured against nothing.
  if (w.in_sample.total_trades === 0 || w.out_of_sample.total_trades === 0) return null
  // A change measured against the unbounded stand-in value means nothing.
  if (RATIOS.includes(key) && (isUnbounded(base) || isUnbounded(w.out_of_sample[key]))) return null
  return change
}

/** Windows whose test period has an unbounded win/loss ratio; the API averages that stand-in value into `avg_win_loss_ratio`. */
export const unboundedTestWindows = (windows: WfWindow[]): number[] => windows.filter((w) => isUnbounded(w.out_of_sample.win_loss_ratio)).map((w) => w.window)

/**
 * Drawdown is only worth showing when the API measured it: it reads a `max_drawdown_pct` key the metrics don't carry,
 * so every slice can come back as 0. A real 0% across all slices is indistinguishable, and shows as not measured too.
 */
export function drawdownMeasured(report: WalkForwardReport): boolean {
  return report.aggregate_oos.worst_drawdown_pct > 0 || report.windows.some((w) => w.in_sample.max_drawdown_pct > 0 || w.out_of_sample.max_drawdown_pct > 0)
}

// ── Verdict ─────────────────────────────────────────────────────────────

/** The engine's pass rule, repeated here only to explain a verdict; `is_robust` stays authoritative. */
export const ROBUST_RULE = { sharpe: 0.8, winLoss: 1.5, drawdownPct: 20, trades: 10 } as const

export interface Criterion {
  key: 'trades' | 'sharpe' | 'winLoss' | 'drawdown'
  /** What the rule demands, e.g. `≥ 0.8`. */
  need: string
  met: boolean
  /** False for drawdown when the API didn't measure it, so a pass there says nothing. */
  measured: boolean
}

export function criteria(agg: WfAggregate, measured: boolean): Record<Criterion['key'], Criterion> {
  return {
    trades: { key: 'trades', need: `≥ ${ROBUST_RULE.trades}`, met: agg.total_trades >= ROBUST_RULE.trades, measured: true },
    sharpe: { key: 'sharpe', need: `≥ ${ROBUST_RULE.sharpe}`, met: agg.avg_sharpe >= ROBUST_RULE.sharpe, measured: true },
    winLoss: { key: 'winLoss', need: `≥ ${ROBUST_RULE.winLoss}`, met: agg.avg_win_loss_ratio >= ROBUST_RULE.winLoss, measured: true },
    drawdown: { key: 'drawdown', need: `< ${ROBUST_RULE.drawdownPct}%`, met: agg.worst_drawdown_pct < ROBUST_RULE.drawdownPct, measured },
  }
}

/** True when the rule above reproduces the API's verdict, i.e. it is safe to show per-criterion pass marks. */
export const ruleMatches = (report: Pick<WalkForwardReport, 'aggregate_oos' | 'is_robust'>, measured: boolean): boolean =>
  Object.values(criteria(report.aggregate_oos, measured)).every((c) => c.met) === report.is_robust

/** The verdict without its leading "PASS —" / "FAIL —", which the badge already says, as a sentence. */
export function verdictText(verdict: string | undefined): string {
  const raw = typeof verdict === 'string' ? verdict : ''
  const text = raw.replace(/^\s*(PASS|FAIL)\s*[—–-]\s*/i, '').trim() || raw.trim()
  return text ? text[0].toUpperCase() + text.slice(1) : text
}

/** Reasons the headline numbers are less trustworthy than they look, for a warning above the verdict. */
export function caveats(report: WalkForwardReport): string[] {
  const out: string[] = []
  if (report.aggregate_oos.total_trades === 0) {
    out.push('No trades were taken in any test period, so there is nothing to judge; the verdict only reflects that.')
  }
  const unbounded = unboundedTestWindows(report.windows)
  if (unbounded.length > 0) {
    const one = unbounded.length === 1
    out.push(
      `${one ? `Window ${unbounded[0]} has` : `Windows ${unbounded.join(', ')} have`} no losing trades in the test period, so ${one ? 'its' : 'their'} win/loss ratio has no upper bound (shown as ∞). ` +
        `The API still averages ${one ? 'it' : 'them'} into Avg Win/Loss, which inflates that figure and can flatter the verdict.`,
    )
  }
  return out
}

// ── Chart ───────────────────────────────────────────────────────────────

export type WfMetric = 'sharpe_ratio' | 'net_pnl'

export interface WfBar {
  /** Axis label, short enough for ten windows side by side. */
  name: string
  title: string
  inSample: number
  outOfSample: number
}

export const chartRows = (windows: WfWindow[], metric: WfMetric): WfBar[] =>
  windows.map((w) => ({ name: `W${w.window}`, title: `Window ${w.window}`, inSample: w.in_sample[metric] ?? 0, outOfSample: w.out_of_sample[metric] ?? 0 }))
