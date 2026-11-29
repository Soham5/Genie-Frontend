import { useEffect, useId, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, Download, Printer } from 'lucide-react'
import { Empty, Panel, Seg } from '@/components/ui/Panel'
import { SideChip } from '@/components/ui/bits'
import { downloadText } from '@/lib/download'
import { fmtINR, fmtNum, pnlTone, prettyStrategy } from '@/lib/format'
import { clsx } from '@/lib/clsx'
import { csvFilename, dayTotals, fmtIsoDay, fmtLegTime, groupTrades, legsOf, roleLabel, tradesToCsv, type DayGroup, type LegRow, type StrategyBacktestResponse, type TradeRow } from '@/lib/strategyBacktest'

const PAGE = 50
type Order = 'asc' | 'desc'

const inr = (n: number, sign = false) => fmtINR(n, { sign, decimals: true })

/** "NIFTY 22500 CE · expires 03 Nov 2026" for an option contract. */
function contractTitle(l: LegRow): string | undefined {
  if (l.instrument !== 'OPTION' || !l.expiry) return undefined
  const strike = l.strike == null ? '' : ` ${fmtNum(l.strike, Number.isInteger(l.strike) ? 0 : 2)}`
  return `${l.underlying}${strike} ${l.option_type ?? ''} · expires ${fmtIsoDay(l.expiry)}`.replace(/\s+/g, ' ')
}

function LegRowView({ trade, leg, day }: { trade: TradeRow; leg: LegRow; day: string }) {
  const role = roleLabel(leg.role)
  return (
    <tr>
      <td className="sb-sym">
        <span className="num sb-sym__name" title={contractTitle(leg)}>{leg.symbol}</span>
        <span className="muted sb-sym__sub" title={trade.strategy_id}>
          {prettyStrategy(trade.strategy_id)}
          {role && ` · ${role}`}
        </span>
      </td>
      <td className="r num">{fmtNum(leg.quantity, 0)}</td>
      <td className="sb-px">
        <span><span className="muted">Price:</span> <span className="num">{fmtNum(leg.entry_price)}</span></span>
        <span><span className="muted">Time:</span> <span className="num">{fmtLegTime(leg.entry_time, day)}</span></span>
      </td>
      <td className="sb-px">
        <span><span className="muted">Price:</span> <span className="num">{fmtNum(leg.exit_price)}</span></span>
        <span><span className="muted">Time:</span> <span className="num">{fmtLegTime(leg.exit_time, day)}</span></span>
      </td>
      <td
        className={clsx('r num', pnlTone(leg.net_pnl))}
        title={`Gross ${inr(leg.gross_pnl)} · Slippage ${inr(leg.slippage_cost)} · Brokerage ${inr(leg.brokerage_cost)}`}
      >
        <strong>{inr(leg.net_pnl, true)}</strong>
        <span className="muted sb-sym__sub">Gross {inr(leg.gross_pnl, true)}</span>
      </td>
      <td><SideChip side={leg.action} /></td>
      <td><span className="sb-exit">{leg.exit_type || '—'}</span></td>
    </tr>
  )
}

function TradeTable({ trades, day }: { trades: TradeRow[]; day: string }) {
  if (!trades.length) return <p className="sb-note" style={{ padding: '8px 14px' }}>No trade details for this day.</p>
  const totals = dayTotals(trades)
  return (
    <>
      <div className="tbl-wrap">
        <table className="tbl tbl--dense sb-legs">
          <thead>
            <tr>
              <th>Symbol</th>
              <th className="r">Quantity</th>
              <th>Entry</th>
              <th>Exit</th>
              <th className="r">Profit/Loss</th>
              <th>Transaction</th>
              <th>Exit Type</th>
            </tr>
          </thead>
          {trades.map((t, i) => {
            const legs = legsOf(t)
            return (
              // One <tbody> per trade: the legs of a spread or strangle stay together.
              <tbody key={`${t.strategy_id}-${t.symbol}-${t.entry_time}-${t.exit_time}-${i}`} className={clsx(legs.length > 1 && 'sb-legs__multi')}>
                {legs.map((l, j) => (
                  <LegRowView key={`${l.symbol}-${l.role}-${j}`} trade={t} leg={l} day={day} />
                ))}
              </tbody>
            )
          })}
        </table>
      </div>
      <p className="sb-txn__foot">
        <span>
          {totals.positions} {totals.positions === 1 ? 'position' : 'positions'}
        </span>
        <span title={`Slippage ${inr(totals.slippage)} · Brokerage ${inr(totals.brokerage)}`}>
          Gross <strong className={clsx('num', pnlTone(totals.gross))}>{inr(totals.gross, true)}</strong>
          {' − '}Costs <strong className="num">{inr(totals.slippage + totals.brokerage)}</strong>
          {' = '}Net <strong className={clsx('num', pnlTone(totals.net))}>{inr(totals.net, true)}</strong>
        </span>
      </p>
    </>
  )
}

function TxnDay({ group, open, onToggle, forceOpen }: { group: DayGroup; open: boolean; onToggle: () => void; forceOpen: boolean }) {
  const id = useId()
  const tone = pnlTone(group.pnl)
  const shown = open || forceOpen
  return (
    <div className="sb-txn">
      <button type="button" className="sb-txn__head" aria-expanded={shown} aria-controls={id} onClick={onToggle}>
        <span className="num sb-txn__date">{fmtIsoDay(group.date)}</span>
        <span className="muted sb-txn__count">
          {group.trades.length} {group.trades.length === 1 ? 'trade' : 'trades'}
        </span>
        <span className="sb-txn__spacer" />
        <span className="muted">{tone === 'pos' ? 'Profit' : tone === 'neg' ? 'Loss' : 'Breakeven'}</span>
        <span className={clsx('sb-pill', tone === 'pos' && 'sb-pill--pos', tone === 'neg' && 'sb-pill--neg')}>{fmtINR(group.pnl, { sign: true, decimals: true })}</span>
        <ChevronDown size={16} className="sb-txn__chev" aria-hidden />
      </button>
      {shown && (
        <div id={id} className="sb-txn__body">
          <TradeTable trades={group.trades} day={group.date} />
        </div>
      )}
    </div>
  )
}

export function TransactionsPanel({ report }: { report: StrategyBacktestResponse }) {
  const { daily, trades, request, summary } = report
  const [order, setOrder] = useState<Order>('asc')
  const [visible, setVisible] = useState(PAGE)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [printing, setPrinting] = useState(false)

  const groups = useMemo(() => {
    const g = groupTrades(daily, trades)
    return order === 'asc' ? g : g.reverse()
  }, [daily, trades, order])
  const rows = printing ? groups : groups.slice(0, visible)
  const hasOptions = useMemo(() => trades.some((t) => legsOf(t).some((l) => l.instrument === 'OPTION')), [trades])

  useEffect(() => {
    const done = () => {
      document.body.classList.remove('sb-printing')
      setPrinting(false)
    }
    window.addEventListener('afterprint', done)
    return () => {
      window.removeEventListener('afterprint', done)
      document.body.classList.remove('sb-printing')
    }
  }, [])

  const toggle = (date: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(date)) next.add(date)
      return next
    })

  const printPdf = () => {
    // Everything has to be in the DOM before the browser lays out the page for printing.
    flushSync(() => setPrinting(true))
    document.body.classList.add('sb-printing')
    window.print()
  }

  const allOpen = groups.length > 0 && open.size >= groups.length

  return (
    <Panel
      className="sb-transactions"
      title="Transaction Details"
      sub={`${trades.length} ${trades.length === 1 ? 'trade' : 'trades'} across ${daily.length} trading ${daily.length === 1 ? 'day' : 'days'}, grouped by the day they closed. Each trade lists the contracts it was made of.`}
      actions={
        <>
          <button type="button" className="btn" disabled={!trades.length} onClick={() => downloadText(csvFilename('trades', request), tradesToCsv(trades))}>
            <Download size={14} /> Download CSV
          </button>
          <button type="button" className="btn" disabled={!trades.length} onClick={printPdf} title="Opens the print dialog; choose “Save as PDF”.">
            <Printer size={14} /> Download PDF
          </button>
        </>
      }
    >
      <div className="sb-print-head">
        <h2>Strategy Backtest · Transaction Details</h2>
        <p>
          {fmtIsoDay(request.start_date)} → {fmtIsoDay(request.end_date)} · {report.strategies.map((s) => prettyStrategy(s.strategy_id)).join(', ')}
        </p>
        <p>
          Net P&amp;L {fmtINR(summary.net_pnl, { decimals: true })} · {summary.total_trades} trades · {summary.trading_days} trading days
        </p>
      </div>

      {hasOptions && (
        <p className="sb-note sb-txn__model">
          Contract prices are modelled around each trade’s simulated net premium; they are not historical option quotes.
        </p>
      )}

      {groups.length === 0 ? (
        <Empty title="No transactions">No trades closed in this range.</Empty>
      ) : (
        <>
          <div className="sb-txn-bar">
            <Seg
              label="Order"
              value={order}
              onChange={setOrder}
              options={[
                { value: 'asc', label: 'Oldest first' },
                { value: 'desc', label: 'Latest first' },
              ]}
            />
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.date)))}>
              {allOpen ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
          <div className="sb-txns">
            {rows.map((g) => (
              <TxnDay key={g.date} group={g} open={open.has(g.date)} forceOpen={printing} onToggle={() => toggle(g.date)} />
            ))}
          </div>
          {rows.length < groups.length && (
            <div className="sb-more">
              <span className="muted">
                Showing {rows.length} of {groups.length} days
              </span>
              <button type="button" className="btn btn--sm" onClick={() => setVisible((v) => v + 100)}>
                Show 100 more
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}
