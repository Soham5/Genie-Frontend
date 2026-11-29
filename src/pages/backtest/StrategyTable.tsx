import { useMemo } from 'react'
import { Badge, Panel } from '@/components/ui/Panel'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { fmtCount, fmtINR, fmtNum, fmtPct, pnlTone, prettyStrategy } from '@/lib/format'
import { clsx } from '@/lib/clsx'
import { gateBadge, strategyRows, type StrategyBacktestResponse, type StrategyRow } from '@/lib/strategyBacktest'

const metric = (row: StrategyRow, key: string) => row.run.metrics[key] ?? null

function Detail({ row, saved, capital }: { row: StrategyRow; saved: boolean; capital: number }) {
  const { run } = row
  const cell = (label: string, value: string) => (
    <div>
      <div className="metric__label">{label}</div>
      <div className="metric__value num">{value}</div>
    </div>
  )
  const mc = run.monte_carlo?.n_simulations ? run.monte_carlo : null
  const gate = run.risk_gate ?? null
  const blocked = Object.entries(gate?.block_reasons ?? {}).sort((a, b) => b[1] - a[1])
  return (
    <div className="stack sb-detail-box" style={{ gap: 10 }}>
      {run.error && <p className="neg" role="alert"><strong>Backtest failed.</strong> {run.error}</p>}
      {run.reason && (
        <p className="sb-note" style={{ fontSize: 12.5 }}>
          <strong>Approval gate:</strong> {run.reason}
        </p>
      )}
      {saved && run.result_id && (
        <p className="sb-note" style={{ fontSize: 12.5 }}>
          <strong>Saved</strong> as stored result <span className="mono">{run.result_id.slice(0, 8)}</span>. {run.promoted ? 'Promoted from pending to approved.' : 'Status unchanged.'}
        </p>
      )}
      <div className="sb-detail">
        {cell('Profit factor', fmtNum(metric(row, 'profit_factor')))}
        {cell('Avg P&L / trade', fmtINR(metric(row, 'avg_pnl_per_trade'), { decimals: true }))}
        {cell('ROI', fmtPct(metric(row, 'roi_pct'), 2))}
        {cell('Engine win rate (gross)', fmtPct(metric(row, 'win_rate'), 1))}
        {cell('Slippage', fmtINR(metric(row, 'total_slippage'), { decimals: true }))}
        {cell('Brokerage', fmtINR(metric(row, 'total_brokerage'), { decimals: true }))}
        {cell('Data coverage', fmtPct(metric(row, 'min_data_coverage_pct'), 0))}
        {cell('Symbols', `${run.symbols_with_data} of ${run.symbols.length} with data`)}
      </div>
      {mc && (
        <>
          <div className="sb-detail__head">Monte Carlo · {fmtCount(mc.n_simulations)} reshuffles of this strategy’s trades</div>
          <div className="sb-detail">
            {cell('Net P&L · bad case (P5)', fmtINR(mc.net_pnl_p5, { sign: true }))}
            {cell('Net P&L · median', fmtINR(mc.net_pnl_p50, { sign: true }))}
            {cell('Net P&L · good case (P95)', fmtINR(mc.net_pnl_p95, { sign: true }))}
            {/* Without capital the drawdown is a share of peak profit and ruin is undefined, so neither says much. */}
            {capital > 0 && cell('Max drawdown · median', fmtPct(mc.max_drawdown_pct_p50, 1))}
            {capital > 0 && cell('Max drawdown · bad case (P95)', fmtPct(mc.max_drawdown_pct_p95, 1))}
            {capital > 0 && cell('Ruin probability', fmtPct((mc.ruin_probability ?? 0) * 100, 1))}
          </div>
          <p className="sb-note">
            Reshuffling shows how much the result owed to the order of trades. Bad and good case are the 5th and 95th percentiles{capital > 0 ? '; ruin is losing more than half the starting capital' : ''}.
          </p>
        </>
      )}
      {gate && (
        <>
          <div className="sb-detail__head">Risk controls</div>
          <div className="sb-detail">
            {cell('Entries blocked', fmtCount(gate.signals_blocked))}
            {cell('Circuit breaker at end', gate.final_circuit_state ?? '—')}
            {cell('Final capital', fmtINR(gate.final_capital))}
          </div>
          {blocked.length > 0 && (
            <p className="sb-note">Blocked by: {blocked.map(([reason, n]) => `${reason.replace(/_/g, ' ')} ×${n}`).join(' · ')}.</p>
          )}
        </>
      )}
    </div>
  )
}

export function StrategyTable({ report }: { report: StrategyBacktestResponse }) {
  const rows = useMemo(() => strategyRows(report.strategies, report.trades), [report.strategies, report.trades])
  const saved = report.request.persist === true
  const capital = report.request.initial_capital

  const columns: Column<StrategyRow>[] = [
    {
      key: 'name',
      header: 'Strategy',
      sort: (r) => prettyStrategy(r.id),
      cell: (r) => (
        <div>
          <strong>{prettyStrategy(r.id)}</strong>
          <div className="mono muted" style={{ fontSize: 11 }}>
            {[r.run.class_name, r.run.segment, r.run.timeframe].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    { key: 'trades', header: 'Trades', align: 'r', sort: (r) => r.trades, cell: (r) => <span className="num">{r.trades}</span> },
    { key: 'win', header: 'Win %', align: 'r', sort: (r) => r.winPct, cell: (r) => <span className="num">{fmtPct(r.winPct, 1)}</span> },
    { key: 'net', header: 'Net P&L', align: 'r', sort: (r) => r.net, cell: (r) => <strong className={clsx('num', pnlTone(r.net))}>{fmtINR(r.net, { sign: true, decimals: true })}</strong> },
    { key: 'sharpe', header: 'Sharpe', align: 'r', sort: (r) => metric(r, 'sharpe_ratio'), cell: (r) => <span className="num">{fmtNum(metric(r, 'sharpe_ratio'))}</span> },
    { key: 'dd', header: 'Max DD', align: 'r', sort: (r) => metric(r, 'max_drawdown_abs'), cell: (r) => <span className="num">{fmtINR(metric(r, 'max_drawdown_abs'))}</span> },
    {
      key: 'gate',
      header: 'Approval gate',
      sort: (r) => (r.run.approved == null ? null : r.run.approved ? 1 : 0),
      cell: (r) => {
        if (r.run.error) return <Badge tone="neg" dot>failed</Badge>
        if (r.run.symbols_with_data === 0) return <Badge tone="warn" dot>no data</Badge>
        const verdict = gateBadge(r.run, saved)
        return verdict ? <Badge tone={verdict.tone} dot title={verdict.title}>{verdict.label}</Badge> : <span className="muted">—</span>
      },
    },
  ]

  return (
    <Panel title="Strategies" sub="Each strategy’s own contribution. Click a row for its engine metrics." flush>
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} dense expand={(r) => <Detail row={r} saved={saved} capital={capital} />} emptyTitle="No strategies" />
      <p className="sb-note sb-table-note">
        Win % counts trades that made money after slippage and brokerage. Max DD is each strategy’s own peak-to-trough fall.{' '}
        {saved
          ? 'Approval gate is the outcome of this saved run: a pending strategy that passed is now approved, and any other status is unchanged. The results are listed under Stored Results.'
          : 'Approval gate shows whether the run would pass the engine’s check; nothing is saved, so no strategy status changes.'}
      </p>
    </Panel>
  )
}
