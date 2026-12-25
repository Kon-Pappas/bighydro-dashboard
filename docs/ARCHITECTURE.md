# Architecture

How the repository turns public ADMIE/IPTO and ENTSO-E data into the page. What each field means is in
[DATA_DICTIONARY.md](DATA_DICTIONARY.md); how the numbers are calculated is in [METHODS.md](METHODS.md); why things
are as they are is in [DECISIONS.md](DECISIONS.md) (D-numbers below point there); open problems are in
[KNOWN_ISSUES.md](KNOWN_ISSUES.md) (K-numbers).

## 1. The picture in one diagram

```
cron-job.org (07:15, 09:15, 10:15, 13:30 Athens)
   │  workflow_dispatch
   ▼
fetch_data.yml ── one job, concurrency group "bighydro-fetch" ─────────────────────────────────────────────┐
   │                                                                                                      │
   │ 1 update_hydro.py ◄── ADMIE file API: ReservoirFillingRate · SystemRealizationSCADA · ISP2ISPResults · RESMV
   │                   ◄── ENTSO-E A44 day-ahead price (MCP)
   │      └─► data/days/YYYY-MM-DD.json  →  index.json · reservoir_history.json · pump_daily.json · monthly/
   │ 2 fetch_entsoe_reservoir.py ◄── ENTSO-E 16.1.D weekly stored energy   └─► entsoe_reservoir.json
   │ 3 build_water_balance.py      └─► water_balance.json
   │ 4 build_psh.py                └─► psh_daily.json
   │ 5 build_unit_status.py        └─► unit_daily.json
   │ 6 build_climatology.py        └─► climatology.json        (+ entsoe_history.json)
   │ 7 build_inflow.py             └─► inflow_climatology.json (+ history/admie_YEAR.json)
   │ 8 build_energy_climatology.py └─► energy_climatology.json (+ history/, energy_factors.json)
   │ 9 write_meta.py               └─► meta.json
   │10 git commit + push of data/ ─────────────────────────────────────────────────────────────────────────┘
   ▼
GitHub Pages ──► index.html (one file: reads the JSON files, computes the day-dependent figures, draws)

by hand: calibrate_energy.py → energy_factors.json · backfill workflows → entsoe_history.json, history/
```

- **No server and no database.** The data are plain JSON files in the repository; every update is a git commit by
  "GitHub Action Fetcher". GitHub Pages serves the page and the files together.
- **Python computes, the page shows, with one declared exception** (D107): the figures that depend on the day the
  visitor picks (stored energy, days of cover, unit availability, inflow scenarios) are computed in the page from the
  stored files.
- **Times:** every hourly series is stored in **Greek local time**, `H01` = 00:00–01:00 (section 7). Sources on
  market time (CET/CEST) are shifted on the way in.

## 2. Scheduling

All runs are started by **cron-job.org** through `workflow_dispatch`; no workflow has a `schedule:` block (D104):
GitHub's cron runs in UTC and is late, so after a clock change it would fire an hour early in Greece.

| When (Athens) | Workflow | Why that time |
|---|---|---|
| 07:15 | `fetch_data.yml` | ISP of today (≈ 00:25) and SCADA of yesterday (≈ 06:05 the next day) are out |
| 09:15 | `fetch_data.yml` | reservoir levels of today (≈ 08:35) |
| 10:15 | `fetch_data.yml` | RESMV of yesterday (≈ 10:05 the next day; only ≈ 10 minutes of margin) |
| 13:30 | `fetch_data.yml` | safety run for anything published late, mostly RESMV |
| on every push that touches code | `tests.yml` | pipeline and page tests (section 4) |

Each run re-reads **the last four days** (today−3 … today), so a file published late is picked up by a later run;
after four days only a manual run fetches it. The run times are written in one place, `UPDATE_TIMES_ATHENS` in
`scripts/write_meta.py`, from which `data/meta.json` gets the time of the next run (D105). **If a job is changed in
cron-job.org, change that constant and the header comment of `fetch_data.yml`**: `tests/test_workflows.py` checks
that the two agree.

## 3. Scripts and the files they write

**One writer per file**: every data file is written by exactly one script, atomically (temporary file + rename). A day
file is rewritten only when its content changes; the files of the build scripts and of `fetch_entsoe_reservoir.py` only when something other than their
top-level `Generated` / `Updated` changes (`jsonio.py`, D98); the files rebuilt by `update_hydro.py` carry no run time,
so they come out byte-identical. A run with nothing new therefore commits only `meta.json`.

| Script | Reads | Writes (only it) |
|---|---|---|
| `update_hydro.py` | ADMIE file API (`getOperationMarketFile`, wide-window `getOperationMarketFilewRange` for clock-change days, K26): `ReservoirFillingRate`, `SystemRealizationSCADA`, `ISP2ISPResults`, `RESMV`; ENTSO-E A44 (zone `10YGR-HTSO-----Y`) | `data/days/`, and rebuilt from all day files at the end of every run: `data/index.json`, `data/reservoir_history.json`, `data/pump_daily.json`, `data/monthly/` |
| `fetch_entsoe_reservoir.py` | ENTSO-E 16.1.D (A72/A16), from 4 weeks before the last stored week to today | `data/entsoe_reservoir.json`; with `--history` (manual workflow) `data/entsoe_history.json` |
| `build_water_balance.py` | `days/`, `reservoirs.json`, `plant_heads.json` | `data/water_balance.json` |
| `build_psh.py` | `days/`, `plant_heads.json`, `pump_daily.json` | `data/psh_daily.json` |
| `build_unit_status.py` | `days/`, `reservoirs.json` | `data/unit_daily.json` |
| `build_climatology.py` | `entsoe_history.json`, `entsoe_reservoir.json` | `data/climatology.json` |
| `build_inflow.py` | `history/admie_*.json`, `days/`, `reservoirs.json`, `plant_heads.json` | `data/inflow_climatology.json` |
| `build_energy_climatology.py` | `history/admie_*.json`, `days/`, `reservoirs.json`, `energy_factors.json`, `pump_daily.json`, `psh_daily.json` | `data/energy_climatology.json` |
| `write_meta.py` | the clock | `data/meta.json` (every run, not in diagnose runs) |
| `calibrate_energy.py` | `days/`, `entsoe_reservoir.json`, `reservoirs.json` | `data/energy_factors.json` — **by hand only**, needs `scipy` (section 4) |
| `backfill_admie_history.py` | ADMIE file API, whole years | `data/history/admie_YEAR.json` (manual workflow) |
| `clock_change.py` | — | nothing: the pure functions for days of 23 and 25 hours (D96), used by `update_hydro.py` and four build scripts |
| `jsonio.py` | — | nothing: `write_json_if_changed`, the atomic write on a change of content used by the build scripts and `fetch_entsoe_reservoir.py` (D98) |
| `diagnose_admie_*.py` | ADMIE file API | nothing: read-only checks for the manual diagnose workflows |

The static files `data/reservoirs.json` (cascades, capacities, units) and `data/plant_heads.json` (heads and
efficiencies) are edited by hand. Dependencies: `requirements.txt` (`pandas>=3,<4` because pandas 4 drops the xlrd
engine that reads ADMIE's `.xls` files, D123; `scipy` only for the calibration).

## 4. Manual workflows

All are started from *Actions → the workflow → Run workflow*. The ones that write share the concurrency group
`bighydro-fetch` with the daily job, so they wait for each other; the diagnose workflows have
`permissions: contents: read` and write nothing (the answer is in the log).

| Workflow | Use it when | Inputs | Writes |
|---|---|---|---|
| *Daily BigHydro Fetcher* (`fetch_data.yml`) by hand | a day older than four days is missing or wrong; ADMIE republished a file | `start_date`, `end_date` (empty = last 4 days), `only` (`reservoir, scada, isp, resmv, mcp`), `diagnose` | `data/days/` and everything after it |
| *Backfill ENTSO-E history* (`backfill_entsoe.yml`) | the previous-years baseline needs more years | `start_year`, `end_year`, `diagnose` | `data/entsoe_history.json` |
| *Backfill ADMIE history* (`backfill_admie_history.yml`) | the inflow and generation baselines need more years | `start_year`, `end_year`, optional `from_date`/`to_date`, `only`, `refresh` | `data/history/admie_YEAR.json` (resumes where it stopped) |
| *Diagnose ADMIE history* (`diagnose_admie_history.yml`) | what ADMIE has for past years and which address/window works | `first_year`, `last_year` | nothing |
| *Diagnose ADMIE formats* (`diagnose_admie_formats.yml`) | labels of old files, days with more than one file | `dates` | nothing |
| *Diagnose ADMIE clock-change days* (`diagnose_admie_dst.yml`) | columns and quarter-hours of 23/25-hour files (K04, K05) | `dates` | nothing |
| *Shadow run of the clock-change fix* (`diagnose_admie_dst_fix.yml`) | old and new reading of a clock-change day side by side | `dates` | nothing |
| *Diagnose ADMIE RESMV on clock-change days* (`diagnose_admie_resmv.yml`) | RESMV of a clock-change day is `missing` (K26) | `dates` | nothing |
| *Tests* (`tests.yml`) by hand | to re-run the tests without a push | — | nothing |

A manual run of the daily job should stay at about **120 requests or fewer**: about 4 per day for `scada,isp`, 2 per
day for one ADMIE source, 1 per day for `mcp`. **Stored-energy recalibration** (`calibrate_energy.py`) has no
workflow: it is run on a local copy (`pip install -r requirements.txt`, then `python scripts/calibrate_energy.py`)
when the rule of METHODS §2.1 is met (two consecutive out-of-sample weeks above 10 GWh, or in December), and only
`data/energy_factors.json` is uploaded.

## 5. When a source fails

- **Empty instead of wrong.** A missing value is `null`, never 0. A new `null` never overwrites a stored value; a new
  non-null value always does, so a wrong day is fixed by re-running it.
- **Status per source and day** (`Meta.Status`): `ok` (all hours), `partial`, `missing`. The page shows *Partial data*
  and names the missing sources (reservoir, SCADA, ISP, RESMV).
- **ADMIE rejects requests sent back to back** (K32): every request waits `ADMIE_PAUSE` = 1 s, and a 429, a 5xx or a
  network error is retried after 3, 6 and 10 s (Retry-After honoured up to 30 s; D131). The log says
  « (HTTP xxx) » or « (χωρίς απάντηση) » for each failed try.
- **The one-day file list hides a file** (clock-change days, K26): a wide window D−3 … D+3 is listed instead.
- **RESMV collapses** (values fall to a few MWh from some hour on, K31): those hours become `null` (D129), and the
  hydro card shows « ≥ » as a lower bound (D109).
- **Corrupt day file:** the run stops and leaves it untouched.
- **`update_hydro.py` fails:** the job stops and nothing is committed. **Any later step fails:** it is
  `continue-on-error`, the previous version of its file stays, and the page shows the last good data.
- **ENTSO-E weekly series:** the last four stored weeks are requested again on every run, so a late week (ENTSO-E has
  been up to ten days late) is picked up by itself; « no data » for a manual window shorter than 14 days is normal and
  ends green (D131). A week that never comes is listed as missing, never filled (K20).
- **Push:** one `git pull --rebase` before the push; a failure leaves the data for the next run.
- **The page:** without one of its four required files (`index.json`, `reservoirs.json`, `energy_factors.json`,
  `reservoir_history.json`) the loading overlay stays with « Τα δεδομένα δεν φορτώθηκαν… » (D113); without one of the
  ten optional files only its section is hidden.

## 6. If something looks wrong

| Symptom | Look at |
|---|---|
| *Last Update* is old | Actions tab: was a run started (cron-job.org), is it queued, did it fail; `data/meta.json` `fetched` |
| A day shows *Partial data* | `data/days/<day>.json` → `Meta.Status`; ADMIE's publication times (section 2); after four days re-run it with `only` |
| « HTTP 429 » or « χωρίς απάντηση » lines in the log | K32: a few per run are retried; many in a row mean ADMIE changed its limit |
| Hydro generation shows « ≥ » | RESMV partial or collapsed: hourly `SCADA_SmallHydro` of that day, K31 |
| A clock-change day looks odd | `Meta.ClockChange` of that day; DOMAIN_NOTES §9; K04, K05, K26 |
| No new ENTSO-E week | `data/entsoe_reservoir.json` → last `IsoWeek`; ENTSO-E publishes late; the step's log |
| Out-of-sample difference above 10 GWh two weeks in a row | recalibrate (section 4, METHODS §2.1, D122) |
| A unit is flagged as not generating | `data/unit_daily.json` → its `Mwh[]`; METHODS §7 |
| A section of a tab vanished | its optional file is missing or invalid: the step's log in Actions, then the file |
| A test fails after an upload | `tests.yml` log; tests never block the daily data update |

## 7. Clock conventions

All hourly series are stored on **Greek local time** (Europe/Athens): `H01` = 00:00–01:00 local.

| Source | Published on | Handling |
|---|---|---|
| SCADA, RESMV | Greek local time | stored as is |
| ISP (96 quarter-hours) | market time (CET/CEST) | averaged per hour and shifted **+1 h**; `H01` therefore needs the **previous day's** ISP file (its last market hour) |
| MCP (ENTSO-E, PT15M, curve type A03 = compressed) | market time | requested with an Athens midnight-to-midnight window, quarter-hours averaged per hour, forward-filled where compressed |
| Reservoir levels | a reading at 00:00 of day D | `ΔV` for day D = reading(D+1) − reading(D) |

Days of 23 and 25 hours keep 24 clock-hour rows; the energy the rows cannot hold is in `Meta.ClockChange` (D96,
DATA_DICTIONARY). Verified over 288 days: the median SCADA–ISP correlation at lag 0 is 0.984.

**Publication times** (Athens, observed 11 Oct 2026): ISP2 for day D ≈ 00:25 on D · reservoir levels for D ≈ 08:35
on D · SCADA for D ≈ 06:05 on D+1 · RESMV for D ≈ 10:05 on D+1.

**Pipeline rules of `update_hydro.py`.** `--only` (or env `ONLY`) fetches only the listed sources and keeps the rest
of the file; `--diagnose` prints the structure of the files, the unit matching and every row label, and writes
nothing. Reconciliation: `TotalHydro − (16 units + Stratos II + Makrochori + Louros + Gkiona)` must be ≈ 0 (tolerance
3 MW); in 2026 it is exactly 0.

## 8. The page (`index.html`)

- **One self-contained file:** HTML, CSS and vanilla JavaScript, **no external library** (declared exception to the
  hub's Tailwind and Chart.js, D107; H11 does not apply). It `fetch()`es the JSON files with relative paths and
  `cache: 'no-cache'` (D106), so it must be served over http(s). The only external script is the GoatCounter visit
  counter (D118).
- **Data:** `boot()` reads the 14 JSON files (4 required, 10 optional); `load(date)` reads `days/<date>.json` and draws
  the tabs one at a time behind the loading overlay (D113). `dayList()` offers only days with reservoir levels.
- **Tabs:** *Rivers*, *Stored energy*, *Pumping*, *Water balance*. *Kastraki* is built but hidden while
  `SHOW_KAST=false` (D127; it returns when Amfilochia operates). *Stored energy* and *Pumping* are split into parts
  with a switch on every screen (D119, D130).
- **Charts:** our own SVG engine, `chart()`; each chart is redrawn at its real width by `chFit()` so its text stays
  12 px as in the rest of the hub (D133). Colours: one colour, one meaning (D108): `--c1` sky = measured, `--c2`
  orange = plan or model, `--c3` pink = recycled water; the accent `--acc` (violet) is decoration only.
- **Language:** Greek and English through `t(key)`; the GR | EN choice is stored under the hub's key `kp_lang`.
- **Methodology window:** Short / Detailed, one section per tab (D114); some figures are read from the data files
  (`methP()`, `mfill`), so the text follows every recalibration.
- **Mobile** (below 768 px): tables become cards (D111), long notes fold behind « Περισσότερα » (D119, D128).
- **Fresh data on return** (H09, D136): when the tab becomes visible again, returns from the bfcache, or every 15 minutes while visible, `refreshIfNewer()` reads `meta.json`; if `fetched` is newer the files are read again and the page is redrawn in place (same day, tab and language).
- **Tests:** `window.__bh` exposes the state and helpers to `tests/dashboard/run.js` (jsdom); `window.__BH_FAST`
  removes the overlay pauses.
