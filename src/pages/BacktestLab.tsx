import { useCallback, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApiState } from '@/api/ApiProvider'
import { useApi } from '@/api/useApi'
import { Callout, PageHead } from '@/components/ui/Panel'
import { TabPanel, Tabs } from '@/components/ui/Tabs'
import StoredBacktests from './Backtests'
import StrategyBacktest, { type StrategiesPayload } from './StrategyBacktest'
import WalkForward from './WalkForward'

type Tab = 'run' | 'walk' | 'stored'

export default function BacktestLab() {
  const api = useApiState()
  const id = useId()
  const [tab, setTab] = useState<Tab>('run')
  // Tabs stay mounted once opened so a form, a result or a run in flight survives switching; the others load on first visit.
  const [walkOpened, setWalkOpened] = useState(false)
  const [storedOpened, setStoredOpened] = useState(false)
  const [runningBacktest, setRunningBacktest] = useState(false)
  const [runningWalk, setRunningWalk] = useState(false)
  // Bumped when runs are saved, so the Stored Results tab reloads even though it stays mounted.
  const [saves, setSaves] = useState(0)

  // One strategy list for both run tabs. A saved run can promote a pending strategy, so it is reloaded after each.
  const strategies = useApi<StrategiesPayload>('/strategies', { enabled: api.status !== 'unconfigured' })
  const refreshStrategies = strategies.refresh
  const onSaved = useCallback(() => {
    setSaves((n) => n + 1)
    refreshStrategies()
  }, [refreshStrategies])

  const select = (next: Tab) => {
    setTab(next)
    if (next === 'walk') setWalkOpened(true)
    if (next === 'stored') setStoredOpened(true)
  }

  const head = <PageHead title="Backtest Lab" sub="Replay strategies over history with realistic costs, check that they hold up on unseen data, or review the runs stored by the Genie API." />

  if (api.status === 'unconfigured') {
    return (
      <>
        {head}
        <Callout tone="info" title="Not connected.">
          Set the API URL and key in <Link className="link-btn" to="/settings">Settings</Link> to run backtests and load stored results.
        </Callout>
      </>
    )
  }

  return (
    <>
      {head}
      <Tabs
        id={id}
        label="Backtest Lab sections"
        value={tab}
        onChange={select}
        tabs={[
          { value: 'run', label: 'Strategy Backtest', busy: runningBacktest },
          { value: 'walk', label: 'Walk-Forward', busy: runningWalk },
          { value: 'stored', label: 'Stored Results' },
        ]}
      />
      <TabPanel id={id} value="run" active={tab === 'run'}>
        <StrategyBacktest strategies={strategies} onRunningChange={setRunningBacktest} onSaved={onSaved} />
      </TabPanel>
      {walkOpened && (
        <TabPanel id={id} value="walk" active={tab === 'walk'}>
          <WalkForward
            strategies={strategies}
            onRunningChange={setRunningWalk}
            onSaved={onSaved}
            onViewStored={() => {
              select('stored')
              // The link sits far down a long result; without this the shorter Stored Results page opens scrolled to its end.
              window.scrollTo({ top: 0 })
            }}
          />
        </TabPanel>
      )}
      {storedOpened && (
        <TabPanel id={id} value="stored" active={tab === 'stored'}>
          <StoredBacktests reloadKey={saves} />
        </TabPanel>
      )}
    </>
  )
}
