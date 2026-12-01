import { LoaderCircle, Play } from 'lucide-react'
import { Callout, Panel, Seg } from '@/components/ui/Panel'
import { clsx } from '@/lib/clsx'
import { fmtIsoDay, localIsoDate, parseAmount } from '@/lib/strategyBacktest'
import { MAX_WINDOWS, TRAIN_PCT_MAX, TRAIN_PCT_MIN, WF_RANGE_OPTIONS, customSeed, parseSymbols, previewPlan, type WalkForwardForm } from '@/lib/walkForward'
import { Field } from '../backtest/ConfigPanel'

export interface StrategyChoice {
  id: string
  label: string
}

export interface SelectedStrategy {
  /** Segment, timeframe and status, e.g. `NIFTY_FNO · 5m · approved`. */
  hint: string
  status: string
  /** The symbols the strategy lists for itself; they are tested unless the form overrides them. */
  symbols: string[]
}

/** A test period shorter than this seldom trades enough to judge a strategy. */
const SHORT_TEST_DAYS = 10

const listSymbols = (symbols: string[], max = 6) => (symbols.length > max ? `${symbols.slice(0, max).join(', ')} +${symbols.length - max} more` : symbols.join(', '))

export function ConfigPanel({ form, onChange, choices, choicesLoading, choicesFailed, selected, running, onRun, errors }: {
  form: WalkForwardForm
  onChange: (patch: Partial<WalkForwardForm>) => void
  choices: StrategyChoice[]
  choicesLoading: boolean
  choicesFailed: boolean
  selected: SelectedStrategy | null
  running: boolean
  onRun: () => void
  errors: string[]
}) {
  const today = localIsoDate()
  const { range, plan } = previewPlan(form, today)
  const capital = parseAmount(form.initialCapital)
  const typed = parseSymbols(form.symbols)
  const shortTest = plan != null && plan.testDays < SHORT_TEST_DAYS

  const planNote = plan
    ? `${plan.windows} ${plan.windows === 1 ? 'window' : 'windows'} of ${plan.windowDays} days: ${plan.trainDays} to train, then ${plan.testDays} to test.${shortTest ? ' Test periods this short rarely trade enough to judge a strategy.' : ''}`
    : range.ok
      ? `Use 1 to ${MAX_WINDOWS} windows and a train share of ${TRAIN_PCT_MIN} to ${TRAIN_PCT_MAX}%.`
      : 'The plan appears once the time range is valid.'

  const noOwnSymbols = selected != null && selected.symbols.length === 0 && typed.length === 0
  const symbolNote =
    typed.length > 0
      ? `Testing ${listSymbols(typed)}${selected && selected.symbols.length > 0 ? ' instead of the strategy’s own symbols' : ''}.`
      : selected == null
        ? 'Pick a strategy to see which symbols it will be tested on.'
        : selected.symbols.length > 0
          ? `Testing the strategy’s own symbols: ${listSymbols(selected.symbols)}.`
          : 'This strategy lists no symbols of its own, so the API will test it on the NIFTY 50 stocks. Type symbols to use others.'

  const pending = selected?.status === 'pending'
  const emptyOption = choicesLoading ? 'Loading strategies…' : choicesFailed ? 'The strategy list couldn’t be loaded' : choices.length ? 'Select a strategy' : 'No strategies are registered'

  return (
    <Panel
      title="Walk-Forward Validation"
      sub="Splits a date range into windows. In each, the strategy runs over a train period and then over the period right after it, so you can see whether it holds up on data it wasn’t measured on."
      className="sb-config"
    >
      <form
        className="sb-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          onRun()
        }}
      >
        <Field label="Strategy">
          <select className="select wf-select" aria-label="Strategy" value={form.strategyId} disabled={choices.length === 0} onChange={(e) => onChange({ strategyId: e.target.value })}>
            <option value="">{emptyOption}</option>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          {selected && <p className="sb-note">{selected.hint}</p>}
        </Field>

        <Field label="Time Range">
          <Seg
            label="Time range"
            value={form.range}
            options={WF_RANGE_OPTIONS}
            onChange={(next) => {
              const needsDates = next === 'custom' && (!form.startDate || !form.endDate)
              onChange({ range: next, ...(needsDates ? customSeed(form.range, today) : {}) })
            }}
          />
          {form.range === 'custom' && (
            <div className="sb-line">
              <label className="sb-inline">
                From
                <input className="input num" type="date" value={form.startDate} max={form.endDate || today} onChange={(e) => onChange({ startDate: e.target.value })} />
              </label>
              <label className="sb-inline">
                To
                <input className="input num" type="date" value={form.endDate} min={form.startDate || undefined} max={today} onChange={(e) => onChange({ endDate: e.target.value })} />
              </label>
            </div>
          )}
          {range.ok ? (
            <p className="sb-note">
              <span className="num">
                {fmtIsoDay(range.start)} → {fmtIsoDay(range.end)}
              </span>{' '}
              · {range.days} days{form.range === 'custom' ? '.' : '. Ends yesterday, so every day in the range has a full session.'}
            </p>
          ) : (
            <p className="sb-note wf-warn">{range.error}</p>
          )}
        </Field>

        <Field
          label="Windows"
          help="The range is split into this many consecutive windows. Each window is a train period followed by a test period; the train share is the part of the window used for training."
        >
          <div className="sb-line">
            <label className="sb-inline">
              <input
                className="input num wf-num"
                inputMode="numeric"
                aria-label="Number of windows"
                value={form.windows}
                onChange={(e) => onChange({ windows: e.target.value })}
              />
              windows
            </label>
            <label className="sb-inline">
              <input
                className="input num wf-num"
                inputMode="decimal"
                aria-label="Train share in percent"
                value={form.trainPct}
                onChange={(e) => onChange({ trainPct: e.target.value })}
              />
              % train
            </label>
          </div>
          <p className={clsx('sb-note', (shortTest || (!plan && range.ok)) && 'wf-warn')}>{planNote}</p>
        </Field>

        <Field
          label="Initial Capital"
          help="Starting capital for every train and test period. A positive amount turns on capital-aware position sizing; leave it empty for the engine’s fixed-size simulation."
        >
          <div className="sb-line">
            <span className="muted">₹</span>
            <input
              className="input num sb-value sb-value--wide"
              inputMode="decimal"
              aria-label="Initial capital"
              placeholder="0 (fixed size)"
              value={form.initialCapital}
              onChange={(e) => onChange({ initialCapital: e.target.value })}
            />
            {capital != null && capital > 0 && (
              <label className="sb-check">
                <input type="checkbox" checked={form.riskStack} onChange={(e) => onChange({ riskStack: e.target.checked })} />
                Apply risk controls
              </label>
            )}
          </div>
          <p className="sb-note">Every train and test period starts from this amount; they are not chained together.</p>
        </Field>

        <Field label="Symbols" help="Leave empty to test the strategy on the symbols it lists for itself. Type tickers, separated by commas or spaces, to test others.">
          <input
            className="input num wf-symbols"
            aria-label="Symbols"
            placeholder={selected && selected.symbols.length > 0 ? listSymbols(selected.symbols) : 'Optional, e.g. NIFTY, BANKNIFTY'}
            value={form.symbols}
            onChange={(e) => onChange({ symbols: e.target.value })}
          />
          <p className={clsx('sb-note', noOwnSymbols && 'wf-warn')}>{symbolNote}</p>
        </Field>

        {errors.length > 0 && (
          <Callout tone="warn" title="Check the form.">
            {errors.join(' ')}
          </Callout>
        )}

        {selected && (
          <Callout tone={pending ? 'warn' : 'info'} title={pending ? 'Saves runs and can promote this strategy.' : 'Every run is saved.'}>
            Walk-forward has no dry-run option: each train and test period is stored under Stored Results as its own run, and the last test run then shows as the strategy’s latest.{' '}
            {pending ? 'This strategy is pending, so a run that passes the approval gate promotes it to approved.' : `Its status (${selected.status}) won’t change.`}
          </Callout>
        )}

        <div className="sb-actions">
          <div className="sb-actions__note">{plan ? `Runs ${plan.windows * 2} backtests: one for each train and test period.` : 'Runs one backtest for each train and test period.'}</div>
          <button type="submit" className="btn btn--primary" disabled={running || !form.strategyId}>
            {running ? <LoaderCircle size={14} className="sb-spin" /> : <Play size={14} />}
            {running ? 'Running…' : 'Run Walk-Forward'}
          </button>
        </div>
      </form>
    </Panel>
  )
}
