# BigHydro — Greek hydro, pumped storage and reservoir analytics

**Live:** https://kon-pappas.github.io/bighydro-dashboard/  ·  **Hub:** https://kon-pappas.github.io/

Daily-updated analytics for the Greek hydro system, built from public ADMIE/IPTO and ENTSO-E data:
reservoir levels, hydro generation by river and cascade, pumped-storage (pumping) behaviour, a stored-energy
estimate that reproduces the ENTSO-E weekly figure, and a water balance per river.

*Ελληνικά, σύντομα:* καθημερινή ανάλυση του ελληνικού υδροηλεκτρικού συστήματος από δημόσια δεδομένα ΑΔΜΗΕ και ENTSO-E:
στάθμες ταμιευτήρων, παραγωγή ανά ποταμό και καταρράκτη, άντληση (ISP έναντι SCADA), ισοδύναμο αποθηκευμένης ενέργειας
βαθμονομημένο στο εβδομαδιαίο ENTSO-E, και ισοζύγιο νερού. Όλη η τεκμηρίωση είναι στον φάκελο `docs/`.

## What the page shows
| Tab | Content |
|---|---|
| Rivers | Summary cards (visible hydro, pumping, fill level, stored energy), one card per river with its inflow against normal, the river window (dams from top to bottom: fill, generation, pumping, hourly profile, generation against previous years), and **unit availability** (units with zero generation on at least half of the last 90 days) |
| Stored energy | Four parts: **Stock** (« ENTSO-E equivalent » and physical estimate, against previous years 2018–2025), **Generation** (against previous years), **Days of cover** (named rate and inflow scenarios, never one number), **Model check** (weekly ENTSO-E against the model, per-river table) |
| Pumping | Two parts: **Pumping** (SCADA against ISP, estimate per plant, monthly table) and **Pumped storage** (Sfikia or Thesavros: how much of the turbined water had been pumped up first) |
| Water balance | Apparent inflow (storage change + turbined water) for each of the six rivers and « All rivers » |
| Kastraki | Level history of the Kastraki lake: **hidden** until the Amfilochia pumped storage operates (`SHOW_KAST=false`, D127) |

## How it works (one paragraph)
An external scheduler (cron-job.org) starts the workflow `fetch_data.yml` four times a day. `scripts/update_hydro.py` fetches the ADMIE
files (reservoir levels, SCADA, ISP, RESMV) and ENTSO-E day-ahead prices, puts every hourly series on **Greek local time** and writes one
JSON file per day in `data/days/`. Seven more scripts then build the weekly ENTSO-E stored energy, the water balance, the pumped-storage
data, the unit availability, the stock, inflow and generation against previous years, and `meta.json`; the stored-energy factors
(`calibrate_energy.py`) are re-estimated by hand. The page is a single `index.html` with no libraries that reads those JSON files.
Details, with a diagram and a table of which script writes which file: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Repository map
```
index.html                          the whole page (HTML + CSS + JS, own SVG charts, no external libraries)
requirements.txt                    Python dependencies (pandas pinned below 4, D123)
scripts/update_hydro.py             daily pipeline (ADMIE + ENTSO-E prices) → data/days, index, reservoir_history, pump_daily, monthly
scripts/fetch_entsoe_reservoir.py   weekly ENTSO-E 16.1.D stored energy   → data/entsoe_reservoir.json (--history: entsoe_history.json)
scripts/build_water_balance.py      apparent inflow per river             → data/water_balance.json
scripts/build_psh.py                recycled vs river water               → data/psh_daily.json
scripts/build_unit_status.py        daily generation per unit             → data/unit_daily.json
scripts/build_climatology.py        stock vs previous years               → data/climatology.json
scripts/build_inflow.py             inflow vs normal, regime              → data/inflow_climatology.json
scripts/build_energy_climatology.py generation vs previous years, equivalent inflow → data/energy_climatology.json
scripts/write_meta.py               last and next run                     → data/meta.json
scripts/calibrate_energy.py         BY HAND: stored-energy factors        → data/energy_factors.json (needs scipy)
scripts/backfill_admie_history.py   historical ADMIE levels + generation  → data/history/admie_YEAR.json (manual workflow)
scripts/clock_change.py             days of 23 and 25 hours (pure functions, used by the pipeline, D96)
scripts/jsonio.py                   atomic write only when the content changes (D98)
scripts/diagnose_admie_*.py         five read-only checks of ADMIE's files (manual workflows)
data/days/YYYY-MM-DD.json           one file per day (hourly rows + reservoir levels + status)
data/history/                       ADMIE history 2016–2025, one file per year
data/*.json                         derived and static files (see docs/DATA_DICTIONARY.md)
docs/                               architecture, data dictionary, methods, decisions, known issues, roadmap, domain notes, sources
tests/                              Python pipeline tests + jsdom page tests (run in CI)
.github/workflows/                  fetch_data.yml (daily), tests.yml, two backfills, five read-only diagnoses (docs/ARCHITECTURE.md §4)
```

## Daily schedule
The update is started **only** by an external scheduler (cron-job.org) that calls the `Daily BigHydro Fetcher` workflow through the GitHub API at
**07:15, 09:15, 10:15 and 13:30 Athens time** (D104; the workflow has no `schedule:` of its own). The times follow ADMIE's publication times
(observed 11/10/2026): ISP for day D ≈ 00:25 on D · reservoir levels for D ≈ 08:35 on D · SCADA for D ≈ 06:05 on D+1 · RESMV for D ≈ 10:05 on D+1.
Each run re-reads the last 4 days, so a late file is picked up by the next run. After every run `data/meta.json` (written by `scripts/write_meta.py`)
holds the **time of the run and the time of the next one**, and the page shows them as *Last Update* / *Next Update* (D105). **If a job is changed in
cron-job.org, change `UPDATE_TIMES_ATHENS` in `scripts/write_meta.py` and the header comment of `fetch_data.yml`**: a test checks that the two agree.

## Manual runs and backfills
Actions → *Daily BigHydro Fetcher* → *Run workflow*. Inputs: `start_date`, `end_date` (empty = last 4 days), `only` (comma list of
`reservoir, scada, isp, resmv, mcp`; empty = all) and `diagnose` (prints file structure and all labels, writes nothing).
Keep a run to roughly **120 requests or fewer**: about 4 per day for `scada,isp`, 2 per day for a single ADMIE source, 1 per day for `mcp`.
A re-run overwrites old values with new non-null values; a missing value never erases an existing one.

## Tests
`python tests/run_all.py` (pipeline, 590 checks) and `node tests/dashboard/run.js` after `npm install --prefix tests/dashboard`
(page, ~451 checks, uses the real data in `data/`). Both run automatically on pushes that touch code. See [tests/README.md](tests/README.md).
A failing test never blocks the daily data update.

## Read this before trusting a number
* **RESMV** (medium-voltage small hydro) is published by ADMIE as *uncertified* measurements.
* **"ENTSO-E equivalent" energy** is a calibrated estimate (total leave-one-out error ≈ 0.1 %; per river much less certain, see the reliability per river); it is not an official figure.
* **Heads and efficiencies** (`data/plant_heads.json`) come from unofficial documents and are approximate.
* **Water balance** shows *apparent* inflow: natural inflow minus whatever is not measured (irrigation, evaporation, spills).
* Several days have known data gaps or clock offsets: [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md).

## Documentation index
[ARCHITECTURE](docs/ARCHITECTURE.md) · [DATA_DICTIONARY](docs/DATA_DICTIONARY.md) · [METHODS](docs/METHODS.md) ·
[DOMAIN_NOTES](docs/DOMAIN_NOTES.md) · [SOURCES](docs/SOURCES.md) · [QUESTIONS](docs/QUESTIONS.md) · [DECISIONS](docs/DECISIONS.md) · [KNOWN_ISSUES](docs/KNOWN_ISSUES.md) · [ROADMAP](docs/ROADMAP.md)

*Independent analysis, not affiliated with ADMIE/IPTO, PPC or ENTSO-E. No investment or operational advice.*
