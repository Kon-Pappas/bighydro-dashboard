# Architecture

## Data flow
```
ADMIE (getOperationMarketFile)           ENTSO-E Transparency
  ReservoirFillingRate  (levels)           A44 day-ahead price, zone 10YGR-HTSO-----Y   (MCP)
  SystemRealizationSCADA (actual MW)       16.1.D weekly stored energy (A72/A16)
  ISP2ISPResults        (schedule)                       │
  RESMV                 (MV small hydro)                  │
        │                                                  │
        ▼                                                  ▼
 scripts/update_hydro.py  ───────────────►  data/days/YYYY-MM-DD.json   (one file per day)
        │  rebuild_derived()                        │
        ▼                                           ▼
 data/index.json, reservoir_history.json,   scripts/fetch_entsoe_reservoir.py → data/entsoe_reservoir.json
 pump_daily.json, monthly/*.json            scripts/build_water_balance.py   → data/water_balance.json
                                            scripts/calibrate_energy.py (manual) → data/energy_factors.json
        └──────────────────────────────────────────┬──────────────────────────────┘
                                                   ▼
                                  index.html (static page, fetch() of the JSON files)
```

## Workflow (`.github/workflows/fetch_data.yml`)
Steps run in this order, in one job (`concurrency: bighydro-fetch`, runs never overlap):
1. `update_hydro.py` — main fetch. **A failure here stops the job.**
2. `fetch_entsoe_reservoir.py` — weekly ENTSO-E series (`continue-on-error`).
3. `build_water_balance.py` — water balance (`continue-on-error`).
4. `build_psh.py` — pumped-storage data (`continue-on-error`).
5. `build_unit_status.py` — daily generation per unit (`continue-on-error`).
6. `build_climatology.py` — stock vs previous years (`continue-on-error`).
7. `build_inflow.py` — inflow against normal and regime, per river (`continue-on-error`; reads `data/history/` and `data/days/`).
8. `build_energy_climatology.py` — generation against previous years and the equivalent inflow behind the inflow scenarios (`continue-on-error`; reads `data/history/`, `data/days/`, `pump_daily.json`, `psh_daily.json`, `energy_factors.json`).
9. `write_meta.py` — `data/meta.json` (`fetched` and `next_update`, UTC), written on **every** run after the steps above (`continue-on-error`, so a failure there never loses the data of the run; skipped in diagnose runs; D105).
10. Commit and push `data/` if anything changed (`git pull --rebase` first). Derived files are rewritten only when their content changes (`jsonio.py`, D98), **except `meta.json`**, which changes in every run: so every run now commits, at most four a day.

Runs are started **only** by the external cron-job.org (07:15, 09:15, 10:15 and 13:30 Athens; D104): no workflow has a `schedule:`, and all workflows use `checkout@v5`, `setup-python@v6` and `setup-node@v5` (a test, `tests/test_workflows.py`, guards both).

A second, **manual** workflow, `.github/workflows/backfill_entsoe.yml` (*Backfill ENTSO-E history*), shares the same concurrency group. It fetches the weekly stored energy for past years (one request per year) into the **separate** file `data/entsoe_history.json`, which the energy calibration does not read. It has a diagnostic mode that writes nothing.

A third **manual, read-only** workflow, `.github/workflows/diagnose_admie_history.yml` (*Diagnose ADMIE history*, `permissions: contents: read`), runs `scripts/diagnose_admie_history.py`: for both `ReservoirFillingRate` and `SystemRealizationSCADA` it first **measures what the API accepts** (two addresses, `getOperationMarketFile` and `getOperationMarketFilewRange`, with windows of 1, 7, 31, 93 and 366 days ending at a recent date where files are known to exist), then scans each year with the largest window that worked (or samples the 15th of every month if only single days work), listing how many files ADMIE has, their duration (a day? a week?) and the share of days covered, and finally checks whether the pipeline's own parsers read a 15 July sample completely. It writes nothing and always ends green; the answer is in the log. A fourth manual, read-only workflow, `.github/workflows/diagnose_admie_formats.yml` (*Diagnose ADMIE formats*, `scripts/diagnose_admie_formats.py`), prints the row labels of old reservoir and SCADA files (which expected reservoirs are missing and which labels match nothing; how each of the 16 units is matched; every label that looks like a total, pumping or hydro row) and the days with more than one file, so that the parsers of a historical backfill can be written from facts.

A fifth, **manual** workflow, `.github/workflows/backfill_admie_history.yml` (*Backfill ADMIE history*, `scripts/backfill_admie_history.py`), writes the **historical** ADMIE series into **separate yearly files** `data/history/admie_YEAR.json` and never touches `data/days/` or `update_hydro.py`. It reuses the pipeline's own parsers after renaming the labels of old files (STRATOS1 → STRATOS, POURNARI1/2 → POYRNARI1/2; ΣΥΝΟΛΟ ΥΔΡΟΗΛΕΚΤΡΙΚΩΝ → TOTAL HYDRO, ΑΝΤΛΗΣΗ → TOTAL PUMPING), requests a whole year per category with `getOperationMarketFilewRange`, then downloads day by day; every extra version of a day's file is downloaded and compared, the latest is kept and each difference is recorded. It resumes where it stopped, shares the concurrency group of the daily job and can be tried first on a few days (`from_date`, `to_date`).

A sixth, **manual, read-only** workflow, `.github/workflows/diagnose_admie_dst.yml` (*Diagnose ADMIE clock-change days*, `scripts/diagnose_admie_dst.py`), looks at the real SCADA and ISP files of past clock-change days (23 or 25 hours) and of an ordinary day next to each: how many hour columns and quarter-hours the file really has, and how much energy the pipeline would lose by reading only the first 24 columns and 96 quarter-hours (K05, K04).

`scripts/clock_change.py` holds the **fix for K04 and K05 as pure functions** (hours in a day; the 25th SCADA hour from the daily total; ISP intervals without the total column; the last real hour of the previous market day; chronological index → clock hour). **It is called from `update_hydro.py` since `batch31` (D96)**: `parse_scada`, `parse_isp`, `parse_resmv` and `fetch_mcp` take the day and turn the chronological files into clock-hour rows; `fetch_admie_file` falls back to a wide-window list when the one-day list is empty (K26); the energy outside the 24 rows goes to `Meta.ClockChange`; `build_water_balance`, `build_psh` and `build_unit_status` use `clock_change.energy`. A seventh manual, read-only workflow, `.github/workflows/diagnose_admie_dst_fix.yml` (*Shadow run of the clock-change fix*, `scripts/diagnose_admie_dst_fix.py`), applies it to the real files of past clock changes and prints the old and the new reading side by side.

Inputs: `start_date`, `end_date`, `only`, `diagnose`. Secret: `ENTSOE_TOKEN`. Python 3.12; the job installs `pandas numpy requests openpyxl xlrd`.
`calibrate_energy.py` needs `scipy` and is **not** part of the daily job.

## Pipeline rules (update_hydro.py)
* **One file per day.** `data/days/YYYY-MM-DD.json` holds the 00:00 reservoir readings, 24 hourly rows and a `Meta` block with a status per source.
* **Lookback.** With no dates given, a run processes today−3 … today. A file published late is picked up by a later run.
* **`null` ≠ `0`.** A missing value is `null`. A new `null` never overwrites an existing value; a new non-null value always does, so a wrong day is fixed by re-running it.
* **Status per source:** `ok` (all 24 hours), `partial`, `missing`. Missing sources are listed in the page banner.
* **Corrupt day file** → the run stops and leaves it untouched.
* **`--only`** (or env `ONLY`) restricts which sources are fetched; everything else in the file is preserved.
* **`--diagnose`** prints the structure of the ADMIE/ENTSO-E files, unit matching, reconciliation and the full list of row labels; it writes nothing.
* **Reconciliation.** `TotalHydro − (16 units + Stratos II + Makrochori + Louros + Gkiona)` must be ≈ 0 (tolerance 3 MW); in 2026 it is exactly 0.000 MW.
* **Derived files** are rebuilt from all day files at the end of every run: `index.json`, `reservoir_history.json`, `pump_daily.json`, `monthly/*.json`.

## Clock conventions (important)
All hourly series are stored on **Greek local time** (Europe/Athens): `H01` = 00:00–01:00 local.

| Source | Published on | Handling |
|---|---|---|
| SCADA, RESMV | Greek local time | stored as is |
| ISP (96 quarter-hours) | market time (CET/CEST) | averaged per hour and shifted **+1 h**; `H01` therefore needs the **previous day's** ISP file (its last market hour) |
| MCP (ENTSO-E, PT15M, curve type A03 = compressed) | market time | requested with an Athens midnight-to-midnight window, quarter-hours averaged per hour, forward-filled where compressed |
| Reservoir levels | a reading at 00:00 of day D | `ΔV` for day D = reading(D+1) − reading(D) |

Verified over 288 days: the median SCADA–ISP correlation at lag 0 is 0.984. Daylight-saving days are the weak point: see `KNOWN_ISSUES.md` (29–30/3 and 25/10).

## Publication times (Athens, observed Sunday 11/10/2026)
ISP2 for day D ≈ 00:25 on D · Reservoir Filling Rate for D ≈ 08:35 on D · SCADA ("Unit Production and System Facts") for D ≈ 06:05 on D+1 · RESMV for D ≈ 10:05 on D+1.
The 10:15 run has only ~10 minutes of margin for RESMV, hence the recommended 13:30 safety run.

## The page (index.html)
One self-contained file: CSS variables, vanilla JS, hand-written SVG charts (drawn at their real width, 12 px text, D133), no external libraries. It `fetch()`es the JSON files with relative paths,
so it must be served over http(s) (GitHub Pages), not opened as a local file.
* **Look:** dark slate base shared with the other dashboards; the accent colour is the single variable `--acc` (violet); chart colours are `--c1` (sky), `--c2` (amber), `--c3` (emerald).
* **Shell:** breadcrumb to the hub, title, *Last Update* (`fetched` in `data/meta.json`; falls back to the newest `Updated` of the latest days in `index.json` if the file is missing), *Next Update* (`next_update` in `data/meta.json`: the time only today, « (tomorrow) » tomorrow, the date otherwise or when it is already in the past; « - » without the file), a *Complete/Partial Data* badge and banner for the selected day (reservoir, SCADA, ISP, RESMV only), footer with sources and disclaimer.
* **Loading overlay:** `boot()` reads the eight JSON files (progress bar 1), then `load(date, hook)` renders the five tabs one at a time and the hook fills one overlay row per tab; deliberate pauses (`STEP`, `MIN_READ`, `READY_MS`) keep each step visible (about 3.5 s in total) and are zero when `window.__BH_FAST` is set (tests).
* **Modals:** one component (`modalHtml`) builds a fixed header (title, boxed ✕), a scrolling body and a fixed footer (boxed Close); `openModal`/`closeModal` also lock the page scroll, and Escape or a click on the backdrop closes them. The river modal also carries the date navigation (select, previous/next, arrow keys): `gotoDay` reloads the page data and re-renders the open modal in place.
* **Language:** English by default; a two-option switch **GR | EN** with the active option highlighted; the choice is stored in `localStorage` under the shared key `kp_lang` (the legacy key `bh_lang` is still read).
* **Days:** `dayList()` returns only the days in `index.json` that have reservoir levels (all calculations rest on them); the date selectors, the river-modal navigation and the default day use it, and `load()` falls back to the latest available day (with a notice) when asked for another one.
* **Stock vs previous years:** `climSection()` (top of the Stored energy tab) draws the weekly ENTSO-E stock of the current year over the min–max and 25th–75th percentile bands of the previous years (a `band` series type in `chart()`), with three cards (latest week and its rank, difference from the median, peak of the year). A missing file hides the section.
* **Days of cover:** `coverSection()` (Stored energy tab, after the previous-years panel) sums the daily generation of the stock's units from `unit_daily.json` up to the selected date, builds four rate scenarios, divides the model's stock (and, if `climatology.json` exists, the median of the same ISO week) by each, and adds a 7-day trend line from the model's daily stock. A missing `unit_daily.json` hides it.
* **Unit availability:** `renderAvail()` (Rivers tab) computes, for the selected date, the zero-generation counts (30/90/180 days), the flag, the last normal day and the short runs from `unit_daily.json`; it draws the daily-generation chart for the chosen unit, and the river modal marks flagged units. A missing file simply hides the section.
* **Water balance tab:** `renderWB()` offers an "All rivers" overview (`wbAll()`: cards, stacked monthly bars, total line, table) and one view per river, built from the `Groups` of `water_balance.json` (single-block rivers hide the by-block chart). Stacked bars are a chart option (`stack`, per-series `color`, a `hidden` series that only feeds the tooltip total); colours are inline styles.
* **Tooltips:** every chart registers its scales and series; a delegated pointer handler finds the nearest point and shows a tooltip plus a crosshair (works with touch; `touch-action: pan-y` keeps vertical scrolling).
Energy for any day is computed **in the browser** from `energy_factors.json` and `reservoir_history.json` (`damE`: V·(constant + head·V/capacity), D132), so new days appear without re-running the calibration.
For testing, the page exposes `window.__bh` (state and helpers).
