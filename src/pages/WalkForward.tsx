import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, apiPost } from '@/api/client'
import type { ApiResult } from '@/api/useApi'
import { ApiErrorNote } from '@/components/ui/ApiErrorNote'
import { Callout, Empty, Panel } from '@/components/ui/Panel'
import { prettyStrategy } from '@/lib/format'
import { localIsoDate } from '@/lib/strategyBacktest'
import { DEFAULT_WF_FORM, buildWalkForwardRequest, describeFailure, parseSymbols, readResponse, sentence, type WalkForwardForm, type WalkForwardReport, type WalkForwardRequest } from '@/lib/walkForward'
import { RunningPanel } from './backtest/RunningPanel'
import type { StrategiesPayload } from './StrategyBacktest'
import type { StrategyCfg } from './StrategyDrawer'
import { ConfigPanel, type SelectedStrategy, type StrategyChoice } from './walkforward/ConfigPanel'
import { Caveats, VerdictPanel, VerdictStats } from './walkforward/VerdictPanel'
import { WindowCards, WindowsChart } from './walkforward/WindowsPanel'
import './StrategyBacktest.css'
import './WalkForward.css'

type RunState =
  | { kind: 'idle' }
  | { kind: 'running'; windows: number }
  | { kind: 'error'; error: ApiError }
  /** The API answered 200 with an `error` text of its own, which it only does before running anything. */
  | { kind: 'rejected'; message: string }
  /** `wasPending`: the strategy's status when the run started, since a passing run can promote a pending one. */
  | { kind: 'done'; report: WalkForwardReport; request: WalkForwardRequest; wasPending: boolean; seconds: number }

const hintOf = (cfg: StrategyCfg) => [cfg.segment, cfg.timeframe, cfg.status].filter(Boolean).join(' · ')

export default function WalkForward({ strategies, onRunningChange, onSaved, onViewStored }: {
  /** The strategy list, loaded once by Backtest Lab and shared with the Strategy Backtest tab. */
  strategies: ApiResult<StrategiesPayload>
  onRunningChange?: (running: boolean) => void
  /** Called once the server may have saved runs; the owner refreshes the strategy list (a promotion changes statuses) and Stored Results. */
  onSaved?: () => void
  onViewStored?: () => void
}) {
  const [form, setForm] = useState<WalkForwardForm>(DEFAULT_WF_FORM)
  const [errors, setErrors] = useState<string[]>([])
  const [run, setRun] = useState<RunState>({ kind: 'idle' })
  const inflight = useRef<AbortController | null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  useEffect(() => () => inflight.current?.abort(), [])

  const running = run.kind === 'running'
  useEffect(() => {
    onRunningChange?.(running)
  }, [running, onRunningChange])

  // A run takes minutes, so the page has usually been scrolled away from where the outcome appears.
  useEffect(() => {
    if (run.kind === 'done' || run.kind === 'rejected' || run.kind === 'error') resultsRef.current?.scrollIntoView({ block: 'start' })
  }, [run])

  const byId = strategies.data?.strategies

  const choices = useMemo<StrategyChoice[]>(
    () =>
      Object.entries(byId ?? {})
        .map(([id, cfg]) => {
          const name = prettyStrategy(id)
          const hint = hintOf(cfg)
          return { id, name, label: hint ? `${name} — ${hint}` : name }
        })
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ id, label }) => ({ id, label })),
    [byId],
  )

  const selected = useMemo<SelectedStrategy | null>(() => {
    const cfg = byId?.[form.strategyId]
    return cfg ? { hint: hintOf(cfg), status: cfg.status, symbols: parseSymbols(cfg.params?.symbols) } : null
  }, [byId, form.strategyId])

  const patch = useCallback((p: Partial<WalkForwardForm>) => {
    setForm((f) => ({ ...f, ...p }))
    setErrors([])
  }, [])

  const start = useCallback(async () => {
    if (inflight.current) return
    const built = buildWalkForwardRequest(form, localIsoDate(), selected?.symbols ?? [])
    if (!built.ok) {
      setErrors(built.errors)
      return
    }
    setErrors([])
    const ctl = new AbortController()
    inflight.current = ctl
    const startedAt = Date.now()
    const wasPending = selected?.status === 'pending'
    setRun({ kind: 'running', windows: built.request.n_windows })
    try {
      const raw = await apiPost<unknown>('/backtest/walkforward', built.request, { signal: ctl.signal })
      if (inflight.current !== ctl) return
      inflight.current = null
      const read = readResponse(raw)
      if (read.ok) {
        setRun({ kind: 'done', report: read.report, request: built.request, wasPending, seconds: Math.round((Date.now() - startedAt) / 1000) })
        onSaved?.()
      } else if (read.refused) {
        setRun({ kind: 'rejected', message: read.message })
      } else {
        // The run happened and was saved; only its answer was unreadable.
        setRun({ kind: 'error', error: new ApiError(0, read.message) })
        onSaved?.()
      }
    } catch (e) {
      if (inflight.current !== ctl) return
      inflight.current = null
      const error = e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : 'The request failed.')
      setRun({ kind: 'error', error })
      // The server saves each period as it goes, so a dropped connection or a crash part-way can leave runs behind.
      if (error.status === 0 || error.status >= 500) onSaved?.()
    }
  }, [form, selected, onSaved])

  const cancel = useCallback(() => {
    inflight.current?.abort()
    inflight.current = null
    setRun({ kind: 'idle' })
  }, [])

  const failure = run.kind === 'error' ? describeFailure(run.error.status, run.error.message) : null

  return (
    <div className="stack wf-root">
      {strategies.error && <ApiErrorNote error={strategies.error} what="the strategy list" />}

      <ConfigPanel
        form={form}
        onChange={patch}
        choices={choices}
        choicesLoading={strategies.loading}
        choicesFailed={Boolean(strategies.error)}
        selected={selected}
        running={running}
        onRun={() => void start()}
        errors={errors}
      />

      {run.kind === 'idle' && (
        <Panel title="Walk-Forward Results">
          <Empty title="Click Run Walk-Forward to view results">The verdict, a train-versus-test chart and every window’s numbers will appear here.</Empty>
        </Panel>
      )}

      {run.kind === 'running' && (
        <RunningPanel
          title="Running walk-forward"
          headline={`Running ${run.windows} ${run.windows === 1 ? 'window' : 'windows'}: ${run.windows * 2} backtests…`}
          detail="Every train and test period is replayed bar by bar, so a long range can take a few minutes."
          note="Cancelling only stops waiting for the answer; the server may still finish, save the runs and promote a pending strategy."
          onCancel={cancel}
        />
      )}

      {run.kind === 'rejected' && (
        <div className="sb-scroll-target" ref={resultsRef}>
          <Callout tone="warn" title="Walk-forward couldn’t start.">
            {sentence(run.message)} Nothing was run or saved.
          </Callout>
        </div>
      )}

      {failure && (
        <div className="sb-scroll-target" ref={resultsRef}>
          <Callout tone={failure.tone} title={failure.title}>
            {failure.body}{' '}
            {run.kind === 'error' && (run.error.status === 401 || run.error.status === 403) && (
              <>
                Update the key in <Link className="link-btn" to="/settings">Settings</Link>.
              </>
            )}
          </Callout>
        </div>
      )}

      {run.kind === 'done' && (
        <div className="stack sb-results sb-scroll-target" ref={resultsRef}>
          <Callout tone="info" title={`${run.report.windows.length * 2} runs saved.`}>
            Every train and test period is stored under Stored Results
            {onViewStored && (
              <>
                {' '}
                (<button type="button" className="link-btn" onClick={onViewStored}>open Stored Results</button>)
              </>
            )}
            , and the last test run now shows as this strategy’s latest.
            {run.wasPending && ' The strategy was pending, so a passing run may have promoted it; its status is shown in the form above.'}
          </Callout>
          <Caveats report={run.report} />
          <VerdictPanel report={run.report} request={run.request} seconds={run.seconds} />
          <VerdictStats report={run.report} />
          <WindowsChart windows={run.report.windows} />
          <WindowCards report={run.report} />
        </div>
      )}
    </div>
  )
}
