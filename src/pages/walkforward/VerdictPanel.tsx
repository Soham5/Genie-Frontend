import { Check, Minus, X } from 'lucide-react'
import { Badge, Callout, Panel } from '@/components/ui/Panel'
import { Stat } from '@/components/ui/Stat'
import { fmtCount, fmtINR, fmtNum, fmtPct, pnlTone, prettyStrategy } from '@/lib/format'
import { caveats, criteria, drawdownMeasured, periodLabel, ruleMatches, verdictText, type Criterion, type WalkForwardReport, type WalkForwardRequest } from '@/lib/walkForward'

const took = (s: number) => (s < 1 ? 'under 1s' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`)

function symbolsLabel(symbols: string[]): string {
  if (symbols.length === 0) return 'NIFTY 50 stocks'
  return symbols.length <= 3 ? symbols.join(', ') : `${symbols.length} symbols`
}

/** Warns when a figure on this page is less trustworthy than it looks; renders nothing for an ordinary report. */
export function Caveats({ report }: { report: WalkForwardReport }) {
  const items = caveats(report)
  if (items.length === 0) return null
  return (
    <Callout tone="warn" title="Read this verdict with care.">
      <ul className="sb-warnings">
        {items.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </Callout>
  )
}

export function VerdictPanel({ report, request, seconds }: { report: WalkForwardReport; request: WalkForwardRequest; seconds: number }) {
  const pass = report.is_robust
  const windows = report.windows.length
  const trainShare = Number.isFinite(report.train_pct) ? report.train_pct : request.train_pct
  const train = Math.round(trainShare * 100)
  const period = typeof report.period === 'string' ? report.period : `${request.start_date} → ${request.end_date}`
  const capital = request.initial_capital > 0 ? `${fmtINR(request.initial_capital)}, risk controls ${request.risk_stack_enabled ? 'on' : 'off'}` : 'fixed-size trades'

  const echo = [
    prettyStrategy(report.strategy_id ?? request.strategy_id),
    periodLabel(period),
    `${windows} ${windows === 1 ? 'window' : 'windows'}`,
    `${train}% train, ${100 - train}% test`,
    symbolsLabel(request.symbols),
    capital,
    `took ${took(seconds)}`,
  ]

  return (
    <Panel title="Verdict" sub={echo.join(' · ')} actions={<Badge tone={pass ? 'pos' : 'neg'}>{pass ? 'PASS' : 'FAIL'}</Badge>}>
      <p className="wf-verdict">{verdictText(report.verdict) || (pass ? 'Held up on the test periods.' : 'Did not hold up on the test periods.')}</p>
    </Panel>
  )
}

/** What the rule asks of a figure, with a mark for whether it was met; the icon is backed by text so colour isn't the only signal. */
function Need({ c }: { c: Criterion }) {
  if (!c.measured) {
    return (
      <span className="wf-need">
        <Minus size={12} aria-hidden /> need {c.need}
      </span>
    )
  }
  const Icon = c.met ? Check : X
  return (
    <span className="wf-need">
      <Icon size={12} className={c.met ? 'pos' : 'neg'} aria-hidden />
      <span className="sr-only">{c.met ? 'Met: ' : 'Not met: '}</span>
      need {c.need}
    </span>
  )
}

const AVERAGED = 'A test period whose value is 0 is left out of the average'

export function VerdictStats({ report }: { report: WalkForwardReport }) {
  const agg = report.aggregate_oos
  const measured = drawdownMeasured(report)
  const rule = criteria(agg, measured)
  // The marks restate the API's own rule, so they are only shown while that rule reproduces its verdict.
  const marks = ruleMatches(report, measured)
  const accent = (c: Criterion) => (marks && c.measured ? (c.met ? 'pos' : 'neg') : undefined)
  const foot = (c: Criterion) => (marks ? <Need c={c} /> : undefined)
  const n = report.windows.length

  return (
    <div className="wf-stats">
      <Stat
        label="Test P&L"
        value={fmtINR(agg.total_pnl, { sign: true })}
        tone={pnlTone(agg.total_pnl)}
        foot={`${n} ${n === 1 ? 'window' : 'windows'}`}
        help="Net P&L over the test periods only, added up across windows. It is not part of the pass rule."
      />
      <Stat label="Test Trades" value={fmtCount(agg.total_trades)} accent={accent(rule.trades)} foot={foot(rule.trades)} help="Trades taken across all the test periods. Too few and the other figures say little." />
      <Stat
        label="Avg Sharpe"
        value={fmtNum(agg.avg_sharpe)}
        accent={accent(rule.sharpe)}
        foot={foot(rule.sharpe)}
        help={`Average of the test periods’ Sharpe ratios. ${AVERAGED}, as happens when it didn’t trade.`}
      />
      <Stat
        label="Avg Win/Loss"
        value={fmtNum(agg.avg_win_loss_ratio)}
        accent={accent(rule.winLoss)}
        foot={foot(rule.winLoss)}
        help={`Average winning trade divided by average losing trade, averaged over the test periods. ${AVERAGED}, as happens when it had no trades or no winners.`}
      />
      <Stat
        label="Worst Drawdown"
        value={measured ? fmtPct(agg.worst_drawdown_pct, 1) : '—'}
        accent={accent(rule.drawdown)}
        foot={measured ? foot(rule.drawdown) : 'not reported by the API'}
        help={
          measured
            ? 'The deepest peak-to-trough fall in any single test period.'
            : 'The API sent 0% for every period, which looks like drawdown was not measured, so this part of the pass rule says nothing here.'
        }
      />
    </div>
  )
}
