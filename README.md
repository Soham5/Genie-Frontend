# Genie Frontend

Broker-style console for the [Genie](../Genie) algo-trading system. A static React + TypeScript SPA that ships to **GitHub Pages** and talks to the Genie app **only through its REST API** — it never reads logs or exported files. It never sends orders, starts the runner or flips the kill switch; the only things it POSTs are the **Strategy Backtest** in Backtest Lab (a dry run unless you tick **Save this run**) and **Walk-Forward** (which always saves its runs).

## Pages and the endpoints they use

All paths are under `/api/v1`.

| Page | Endpoints |
| --- | --- |
| Dashboard | `/risk/session`, `/risk/limits`, `/kill/status`, `/papertrade/runner`, `/health`, `/papertrade/pnl`, `/console/trades` |
| Orders | `/console/trades` (executed), `/papertrade/pnl` (open), `/live/orders` (broker book), `/approvals` |
| Positions | `/papertrade/pnl` (live legs and MTM), `/console/trades` (closed) |
| P&L | `/console/trades` |
| Strategies | `/console/trades`, `/papertrade/pnl` |
| Market | `/market/index-quote/{name}`, `/market/option-chain/{index}`, `/market/premarket` |
| Risk | `/risk/session`, `/risk/limits`, `/risk/status`, `/papertrade/risk-config`, `/papertrade/risk-stack`, `/recon/status`, `/recon/discrepancies` |
| System | `/health`, `/health/websocket`, `/health/scheduler`, `/papertrade/runner`, `/live/runner` |
| Backtest Lab · Strategy Backtest tab | `/strategies` (picker), `POST /backtest/strategy-backtest` (a dry run; saves only with **Save this run**) |
| Backtest Lab · Walk-Forward tab | `/strategies` (picker), `POST /backtest/walkforward` (always saves the runs it makes) |
| Backtest Lab · Stored Results tab | `/backtest/results`, `/backtest/results/{id}` (read-only) |
| Settings | API URL and key |

`Ctrl K` opens the command palette. The selected session is kept in the URL (`?d=YYYY-MM-DD`).

### Backtest Lab

Backtest Lab (under **More**) has three tabs. **Strategy Backtest** is the default, **Walk-Forward** checks whether a strategy holds up on data it wasn't measured on, and **Stored Results** shows the runs the Genie API has saved, including the ones you save from the other two tabs (it reloads by itself after a save). All three stay mounted while you switch, so a form, a finished result or a run in flight is still there when you come back; a pulsing dot on the Strategy Backtest or Walk-Forward tab shows that a run is in progress. The two run tabs share one strategy list, which reloads after a save because a promotion changes statuses.

#### Strategy Backtest tab

Modelled on the Algorooms strategy-backtest page. Pick up to 10 strategies (each shows its status, and searching "pending" finds the ones awaiting approval), a range (1 / 3 / 6 months, 1 / 2 years or a custom range), a slippage assumption (the engine's default, none, % of price or points per fill) and an optional initial capital per strategy, then **Run Backtest**. The result is the headline P&L and max drawdown over an equity curve, summary cards, a per-strategy table with the approval gate (click a row for the engine metrics, the Monte Carlo reshuffles and the risk controls' summary), the best and worst days (Top 10 / 20 / 30 / All), a day-by-day calendar, and every simulated trade grouped by the day it closed. Each day expands into the exact positions taken, one row per contract (for example SELL `NIFTY2660224450PE` and BUY its hedge) with quantity, entry and exit price and time, P&L, BUY/SELL and the exit type (`SHORT_SL`, `TARGET_1`, `SQUAREOFF`, …). The **Download Trades** menu exports all trades or the daily P&L as CSV, and **Download CSV** in the transaction list exports the trades, one row per contract; **Download PDF** opens the browser's print dialog, where you choose "Save as PDF". The *Backtest this strategy* button in a strategy's detail drawer opens Backtest Lab with that strategy selected.

**Save Run** is off by default, so a run changes nothing and the gate column reads "would pass" or "would fail". Tick **Save this run to Stored Results** and the same run is stored (with an initial capital, its trades and KPIs too); a *pending* strategy that passes the approval gate is promoted to *approved* and shows "approved · promoted", while every other status is left alone. A saved run always uses the default slippage, so the option is disabled while another slippage is chosen. This is the only backtest flow: there is no separate "run" or "run all" call.

#### Walk-Forward tab

Checks whether a strategy holds up on data it wasn't measured on. Pick one strategy, a range (3 / 6 months, 1 / 2 years or a custom range of at least 60 days), the number of windows (1 to 10) and the share of each window used for training (50 to 90%), plus an optional initial capital (with the risk controls) and optional symbols, then **Run Walk-Forward**. The form previews the plan before you run, for example "3 windows of 121 days: 84 to train, then 37 to test". The range is cut into consecutive windows; in each one the strategy runs over a train period and then over the period right after it, the test. The strategy is not re-fitted between them, so this measures how stable it is across time, not how well parameters were tuned.

The result is a PASS or FAIL verdict, the test-period totals checked against the pass rule (average Sharpe at least 0.8, average win/loss at least 1.5, worst drawdown under 20%, at least 10 test trades), a train-versus-test chart (Sharpe or net P&L) and a card per window with both periods' figures and the change between them (left blank where a period took no trades). A warning appears above the verdict when its numbers deserve care: no test trades at all, or a test period with no losing trades, whose unbounded win/loss ratio (shown as ∞) the API averages in anyway.

- **It always saves.** `/backtest/walkforward` has no dry-run option: every train and test period is stored as an ordinary run (2 × windows of them), so they appear under Stored Results, the last test run becomes the strategy's latest run, and a passing run promotes a *pending* strategy to *approved* exactly as a saved backtest does. The form says so before you run. The walk-forward verdict itself isn't stored, so it can't be reopened later.
- **Symbols.** When it is sent none, the API tests the NIFTY 50 stocks whatever the strategy trades. So the page sends the strategy's own `params.symbols`, or the tickers you type, and says so when a strategy lists none.
- **Refusals arrive as HTTP 200.** A range that is too short, or windows that can't be built, come back as `{ "error": … }` with status 200, before anything runs. The page shows the message and says that nothing was run or saved.

## Connect it to your Genie API

1. Open **Settings** (or the connect screen on first load), enter the API base URL and a **read-only** API key (`X-API-Key`) or JWT, then **Connect**.
2. The key lives in `sessionStorage`, or `localStorage` if you tick "remember".
3. Optionally preset the URL at build time with `VITE_API_BASE` (the deploy workflow reads the repository variable `GENIE_API_BASE`).

Requirements on the Genie side:

- **HTTPS.** GitHub Pages is HTTPS, so a plain `http://` API is blocked as mixed content.
- **CORS.** `CORS_ALLOW_ORIGINS` must include the origin the site is served from.
- **A read-only key is enough to browse.** The console never sends orders, starts the runner or flips the kill switch. The `/recon/*` endpoints, `POST /backtest/strategy-backtest` and `POST /backtest/walkforward` need the trader role: without it the Risk page shows "Not permitted" for that panel, and the Strategy Backtest and Walk-Forward tabs report that the key can't run backtests. The writes the console can make are a saved backtest and a walk-forward, which store results and can promote a pending strategy to approved. A trader-role key can also start and stop trading, so use one only on a device you trust.
- **`GET /api/v1/console/trades`** (added to Genie in `app/api/routes/console.py`). Query: `from_date`, `to_date`, `strategy_id`, `deployment_mode`, `limit`. Returns closed trades, newest first. F&O combos carry one `legs` entry per contract (`symbol`, `expiry`, `strike`, `option_type`, `action`, `qty`, `lot_size`, `entry_price`, `exit_price`, `gross_pnl`, `charges`, `net_pnl`). Positions shows them as Avg., Exit and P&L; Orders expands each multi-leg order into its contracts.
- **`POST /api/v1/backtest/strategy-backtest`** (in Genie's `app/api/routes/backtest.py`; trader role) — the single backtest endpoint, which replaced the old `/backtest/run` and `/backtest/run-all`. Body: `strategy_ids` (1–10) or `all_pending: true` (every pending strategy; send one, not both), `period` (`1M`, `3M`, `6M`, `1Y`, `2Y` or `custom` with `start_date` / `end_date`; dates alone mean `custom`), `slippage` (`{ mode: default | none | percent | points, value }`), `initial_capital` (per strategy; `0` turns off capital-aware sizing and the risk stack), `risk_stack_enabled`, optional `symbols` and `persist` (default `false`). It is a dry run unless `persist` is `true`: nothing is saved and no strategy changes status. With `persist: true` each result (and, when `initial_capital > 0`, its trades and KPIs) is saved and a `pending` strategy that passes the approval gate becomes `approved`; every other status is left alone, and a saved run must use the default slippage (otherwise `422`). Returns `request`, `strategies[]` (metrics, approval gate, `monte_carlo`, `risk_gate`, `result_id`, `promoted` and a per-strategy `error`), `summary`, `daily[]`, `monthly[]`, `trades[]`, `warnings[]` and `elapsed_seconds`. Each `trades[]` row has an `exit_type` and `legs[]`, one object per contract (`symbol`, `underlying`, `instrument`, `expiry`, `strike`, `option_type`, `action`, `role`, `quantity`, entry and exit time and price, `gross_pnl`, `slippage_cost`, `brokerage_cost`, `net_pnl`, `exit_type`); the legs add up to the trade. Win and loss are judged on net P&L, after slippage and brokerage.
- **`POST /api/v1/backtest/walkforward`** (same router; trader role) — Body: `strategy_id`, `start_date` and `end_date` (`YYYY-MM-DD`), optional `symbols` (default: the NIFTY 50 stocks), `initial_capital` (default `100000`), `n_windows` (default `3`), `train_pct` (a fraction, default `0.70`) and `risk_stack_enabled`. The API does not validate these, so the page does: at least 60 days, 1 to 10 windows, 50 to 90% train. Every train and test period is saved as a run, and a passing one promotes a `pending` strategy. Returns `windows[]` (each with `train_period`, `test_period`, `in_sample` and `out_of_sample` metrics, and `degradation_pct`), `aggregate_oos` (`total_trades`, `total_pnl`, `avg_sharpe`, `avg_win_loss_ratio`, `worst_drawdown_pct`), `is_robust` and `verdict`. A date range under 60 days, or windows that can't be built, return `{ "error": … }` with HTTP 200 before anything runs.

## Known limits

- **Older closed trades lack detail.** Genie now stores side, legs, charges, exit time and stop/target on every closed trade. Trades closed before that change only carry net P&L, so the UI shows `n/a` for gross and costs rather than zeros, and shows no legs. Trades closed after legs were stored but before per-contract exit prices were, and any contract that had no quote at close, show the entry price only: Exit and P&L stay `—` and the position's own P&L is unaffected.
- **Contract P&L is a mark, not a fill.** A contract's exit price is the last price the engine had for it when the position closed, and its P&L is net of its share of costs. A position that exits at its stop or target price can therefore differ slightly from the sum of its contracts; the Positions page says so when it does.
- **No API, no widget.** The API has no source for event/log feeds, rejected orders, risk-block lists, error feeds, scan-cycle history or VIX history, so those views are not built.
- **The Stored Results tab** only shows what the read endpoints return. A walk-forward's train and test periods are stored as ordinary runs and appear there, but its verdict and per-window comparison are not stored at all, and the read endpoints don't return a stored run's Monte Carlo output, so none of that can be reopened after you reload the page.
- **Walk-forward saves every run.** There is no dry-run option, so each run adds 2 × windows rows to Stored Results and can promote a pending strategy; the form says so beforehand. Like the backtest, it is synchronous: **Cancel** only stops waiting and the server may carry on and save the remaining runs, and an error or timeout part-way through can leave some runs saved.
- **Walk-forward figures to treat with care.** The strategy is not re-fitted between train and test, so a PASS means it was stable across time, not that parameters were validated. The API's drawdown is read from a field that backtests don't emit, so it is always 0; the page then shows drawdown as not reported, and the verdict's drawdown clause can't fail. The API averages Sharpe and win/loss over windows where they are non-zero only, and reports a win/loss ratio of 9999.999 for a period with no losing trades, which inflates the average; the page shows that as ∞ and warns above the verdict.
- **Strategy Backtest runs are synchronous.** The request stays open until every strategy has been simulated (the client waits up to 10 minutes), so long ranges with many strategies can take minutes. **Cancel** only stops waiting; the server may still finish the run, and for a saved run that includes saving it and promoting a strategy. There is no backtest-credit meter and no queue. Strategies with partial candle coverage or no data are listed in the result's warnings.
- **`all_pending` is API-only.** The picker takes up to 10 strategies at a time; search "pending" to find the ones awaiting approval.
- **Strategy Backtest contract prices are modelled.** There is no historical option chain, so each contract's entry and exit price is modelled around the trade's simulated net premium, not taken from real quotes; the contracts add up to the trade's P&L. The panel says so whenever a result contains options. Expiry weekdays before September 2025, stock strike steps and holiday roll-backs are approximations, and slippage and brokerage are split across a trade's contracts by entry notional.
- **PDF export is the browser's print dialog** ("Save as PDF"), not a server-rendered file.

## Develop

```powershell
npm install
npm run dev        # http://localhost:5173/
npm test
npm run build
```

## Deploy to GitHub Pages

1. Push to `main`. The site is served from the custom domain in [public/CNAME](public/CNAME), so assets use base `/`.
2. Repo **Settings → Pages → Source: GitHub Actions**, and enable Enforce HTTPS once the certificate is issued.
3. [.github/workflows/deploy.yml](.github/workflows/deploy.yml) tests, builds and publishes. Routing uses `HashRouter`, so deep links need no 404 rewrites.

To deploy under `https://<user>.github.io/<repo>/` instead, remove `public/CNAME` and build with `$env:VITE_BASE="/<repo>/"`.

## Security notes

- The bundle contains no trading data; everything is fetched at runtime with your key.
- Anyone with access to the browser profile can read a remembered key. Prefer a read-only key (a trader-role key can start and stop trading), and rotate it if a device is lost.
