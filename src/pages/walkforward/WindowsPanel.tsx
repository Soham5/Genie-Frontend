import { useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, COLORS, ChartTooltip, GRID, Legend } from '@/components/charts/chartKit'
import { Badge, Panel, Seg } from '@/components/ui/Panel'
import { clsx } from '@/lib/clsx'
import { fmtCount, fmtINR, fmtNum, fmtPct, pnlTone } from '@/lib/format'
import { changePct, chartRows, drawdownMeasured, isUnbounded, periodDays, periodLabel, type WalkForwardReport, type WfDegradation, type WfMetric, type WfSlice, type WfWindow } from '@/lib/walkForward'

const METRICS: { value: WfMetric; label: string }[] = [
  { value: 'sharpe_ratio', label: 'Sharpe' },
  { value: 'net_pnl', label: 'Net P&L' },
]

const LEGEND = [
  { label: 'Train (in-sample)', color: COLORS.info },
  { label: 'Test (out-of-sample)', color: COLORS.accent },
]

export function WindowsChart({ windows }: { windows: WfWindow[] }) {
  const [metric, setMetric] = useState<WfMetric>('sharpe_ratio')
  const rows = useMemo(() => chartRows(windows, metric), [windows, metric])
  const isMoney = metric === 'net_pnl'
  const label = METRICS.find((m) => m.value === metric)?.label ?? ''

  return (
    <Panel
      title="Train vs Test"
      sub="How each window’s test period compares with the train period before it. A strategy that holds up has test bars close to its train bars."
      actions={
        <>
          <Legend items={LEGEND} />
          <Seg label="Metric to chart" value={metric} onChange={setMetric} options={METRICS} />
        </>
      }
    >
      <div className="chart wf-chart" role="img" aria-label={`Train and test ${label} for each of ${windows.length} ${windows.length === 1 ? 'window' : 'windows'}; every figure is also listed in the window details below`}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 14, right: 12, left: 0, bottom: 0 }} barGap={4}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="name" {...AXIS} />
            <YAxis {...AXIS} width={64} tickFormatter={(v: number) => (isMoney ? fmtINR(v, { compact: true }) : fmtNum(v, 1))} />
            <ReferenceLine y={0} stroke="var(--border-strong)" />
            <Tooltip
              cursor={{ fill: 'var(--surface-2)' }}
              content={<ChartTooltip format={(v) => (isMoney ? fmtINR(v, { sign: true, decimals: true }) : fmtNum(v, 2))} title={(axisLabel, payload) => String(payload[0]?.payload?.title ?? axisLabel ?? '')} />}
            />
            <Bar dataKey="inSample" name="Train" fill={COLORS.info} maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="outOfSample" name="Test" fill={COLORS.accent} maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  )
}

const dash = <span className="wf-na">—</span>

/** A win/loss ratio or profit factor; with no trades there is nothing to show, and with no losing trades it has no upper bound. */
function ratio(value: number, trades: number): ReactNode {
  if (trades === 0) return dash
  if (!isUnbounded(value)) return fmtNum(value, 2)
  return (
    <span title="No losing trades">
      ∞<span className="sr-only"> (no losing trades)</span>
    </span>
  )
}

const pnl = (value: number) => <span className={clsx(pnlTone(value))}>{fmtINR(value, { sign: true })}</span>

function Change({ window: w, of }: { window: WfWindow; of: keyof WfDegradation }) {
  const v = changePct(w, of)
  return v == null ? dash : <span className={clsx(pnlTone(v))}>{fmtPct(v, 1, true)}</span>
}

interface MetricRow {
  label: string
  show: (s: WfSlice) => ReactNode
  /** Where the API reports a change from train to test. */
  change?: keyof WfDegradation
}

function metricRows(measured: boolean): MetricRow[] {
  return [
    { label: 'Trades', show: (s) => fmtCount(s.total_trades) },
    { label: 'Net P&L', show: (s) => pnl(s.net_pnl), change: 'net_pnl' },
    { label: 'Sharpe', show: (s) => (s.total_trades === 0 ? dash : fmtNum(s.sharpe_ratio, 2)), change: 'sharpe_ratio' },
    { label: 'Win/loss', show: (s) => ratio(s.win_loss_ratio, s.total_trades), change: 'win_loss_ratio' },
    { label: 'Profit factor', show: (s) => ratio(s.profit_factor, s.total_trades), change: 'profit_factor' },
    ...(measured ? [{ label: 'Max drawdown', show: (s: WfSlice) => (s.total_trades === 0 ? dash : fmtPct(s.max_drawdown_pct, 1)) }] : []),
  ]
}

function WindowCard({ w, rows }: { w: WfWindow; rows: MetricRow[] }) {
  const length = (period: string) => {
    const days = periodDays(period)
    return days == null ? '' : ` · ${days} days`
  }

  return (
    <section className="sb-card" aria-label={`Window ${w.window}`}>
      <div className="wf-window__head">
        <h4 className="wf-window__title">Window {w.window}</h4>
        {(w.in_sample.total_trades === 0 || w.out_of_sample.total_trades === 0) && (
          <span className="row">
            {w.in_sample.total_trades === 0 && <Badge tone="warn">No train trades</Badge>}
            {w.out_of_sample.total_trades === 0 && <Badge tone="warn">No test trades</Badge>}
          </span>
        )}
      </div>

      <dl className="wf-periods">
        <dt>Train</dt>
        <dd className="num">
          {periodLabel(w.train_period)}
          {length(w.train_period)}
        </dd>
        <dt>Test</dt>
        <dd className="num">
          {periodLabel(w.test_period)}
          {length(w.test_period)}
        </dd>
      </dl>

      <div className="wf-metrics-wrap">
        <table className="wf-metrics">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Train</th>
              <th scope="col">Test</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.show(w.in_sample)}</td>
                <td className="num">{r.show(w.out_of_sample)}</td>
                <td className="num">{r.change ? <Change window={w} of={r.change} /> : dash}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function WindowCards({ report }: { report: WalkForwardReport }) {
  const rows = useMemo(() => metricRows(drawdownMeasured(report)), [report])

  return (
    <Panel title="Window Details" sub="Each window’s train and test results side by side.">
      <div className="wf-windows">
        {report.windows.map((w) => (
          <WindowCard key={w.window} w={w} rows={rows} />
        ))}
      </div>
      <p className="sb-note wf-foot">
        Each window runs the strategy unchanged over its train period and then over the period right after it; nothing is re-fitted between them. Change is the test figure against the train figure, as a share of the train figure. It is left blank where a period took no trades or the train figure is 0.
        ∞ means a period had no losing trades; a change measured against it is left blank too.
      </p>
    </Panel>
  )
}
