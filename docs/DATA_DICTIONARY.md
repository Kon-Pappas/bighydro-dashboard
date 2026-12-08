# Data dictionary

Units: MW per hour = MWh in that hour · volumes in hm³ (million m³) · energy factors in MWh per hm³ · prices in €/MWh.
All hourly data are on Greek local time (see ARCHITECTURE.md). JSON is UTF-8.

## data/days/YYYY-MM-DD.json  (written by update_hydro.py)
| Key | Meaning |
|---|---|
| `Date` | day (local) |
| `Reservoir` | fill level % (ADMIE) at 00:00 for 14 reservoirs: `KREMASTA KASTRAKI STRATOS ILARIONAS POLYFYTO SFIKIA ASOMATA THESAVROS PLATANOVRYSI P_AOOU POYRNARI1 POYRNARI2 PLASTIRAS LADONAS` |
| `ReservoirTotalRate` | official ADMIE total fill %, volume-weighted |
| `ReservoirTotal` | simple mean of the 14 levels (kept for legacy comparisons) |
| `Meta.Status` | `reservoir, scada, isp, resmv, mcp` ∈ `ok / partial / missing` |
| `Meta.Updated`, `Meta.Schema` | time of last content change (Athens), schema version (3) |
| `Meta.ClockChange` | **only on days of 23 or 25 hours**: `{Hours, Hour: "H04", Kind: "missing"\|"repeated", ExtraHourMWh: {field: MWh}}` — see "Days of 23 and 25 hours" below |
| `Hourly` | 24 rows, see below. Absent for days with no hourly source |

**Timestamps of derived files.** `Generated` (`water_balance`, `psh_daily`, `unit_daily`, `climatology`) and `Updated` (`entsoe_reservoir`) at the top level mean the time of the last **content** change: these files are rewritten only when their content changes (`scripts/jsonio.py`, D98), so a run with nothing new leaves them byte-for-byte unchanged.

**Days of 23 and 25 hours** (the last Sunday of March and of October; `Meta.ClockChange`). The rows are always the 24 **clock hours** `H01…H24`:
* **23-hour day:** the clock hour 03:00–04:00 does not exist, so **`H04` is `null` in every field — that is not a missing value**. `Meta.Status` ignores it (a complete day stays `ok`) and every sum of a day (`clock_change.energy`, the page, the water balance, the pumped-storage and unit-status files) ignores it and requires the other 23 rows.
* **25-hour day:** the clock hour 03:00–04:00 occurs twice; **`H04` is the mean of the two physical hours** (MW), and the rest of the day follows in clock hours (`H24` is 23:00–24:00). The energy that the 24 rows cannot hold — the second half of the repeated hour — is in `Meta.ClockChange.ExtraHourMWh[field]`; **the energy of the day is Σ rows + that value**, and `day_summary`, `pump_split`, the page and the consumers add it.
* On these days the new rows **replace** the old ones (on ordinary days a new `null` does not erase an existing value).
* The source files use three different packings (SCADA: chronological, 25th hour explicit in column 26 since July 2026; ISP: chronological quarter-hours in market time; RESMV: clock rows with the repeated hour summed since 2025) — DOMAIN_NOTES §9.

**Hourly row** (`Hour` = `H01…H24`)
| Field | Source | Notes |
|---|---|---|
| `SCADA_<unit>` | SCADA | actual MW, units `Kremasta Kastraki Stratos1 Ilarionas Polyfyto Sfikia Asomata Thesavros Platanovrysi PAoou Pournari1 Pournari2 Agras Edessaios Ladonas Plastiras` |
| `SCADA_Stratos2, _Makrochori, _Louros, _Gkiona` | SCADA | four PPC small hydro plants in the same block; `SCADA_OtherHydro` = their sum |
| `SCADA_TotalHydro` | SCADA | hydro block total = 16 units + the four above (exact) |
| `SCADA_ResSmallHydro` | SCADA | rows ending in `(ΜΥΗΣ)` in the renewables block (currently `ΑΥΛΑΚΙ (ΜΥΗΣ)`); **not** part of TotalHydro |
| `SCADA_Pump` | SCADA | total pumping (positive). No per-plant split exists in SCADA or ENTSO-E |
| `ISP_<unit>` | ISP | scheduled MW for the same 16 units (no Stratos II, Makrochori, Louros, Gkiona) |
| `ISP_Pump`, `ISP_PumpSfikia`, `ISP_PumpThesavros` | ISP | pumping schedule (positive); Thesavros = sum of its three units |
| `SCADA_SmallHydro` | RESMV | MV-connected small hydro ("ΜΥΗΣ ΕΝΕΡΓΕΙΑ KWh" ÷ 1000). Uncertified measurement |
| `MCP_GR` | ENTSO-E | day-ahead price, €/MWh |

## Derived files (rebuilt by update_hydro.py each run)
| File | Content |
|---|---|
| `data/index.json` | `Days[]` newest first: `{Date, Status{…}, Updated}`; `Count, First, Last, Clock` |
| `data/reservoir_history.json` | ascending list of `{Date, ReservoirTotalRate, ReservoirTotal, Reservoir{…}}` |
| `data/pump_daily.json` | per day: `ScadaMWh, IspMWh, IspSfikiaMWh, IspThesavrosMWh, EstSfikiaMWh, EstThesavrosMWh, ByHourlyShareMWh, ByDayShareMWh, UnallocatedMWh, UnscheduledMWh, NotRealizedMWh` (see METHODS §3) |
| `data/monthly/YYYY-MM.json` | daily/monthly MWh aggregates. **Not used by the page** (candidate for removal) |

## Other data files
| File | Written by | Content |
|---|---|---|
| `data/reservoirs.json` | by hand | cascade order per river, pump direction, capacity (hm³) per reservoir, unit names, non-reservoir plants |
| `data/plant_heads.json` | by hand | gross head (m), efficiency range, net head for four plants; source and caveats |
| `data/entsoe_reservoir.json` | fetch_entsoe_reservoir.py | `Weeks[]`: `{Start, End (UTC), StartLocal, IsoWeek, MWh}` — Monday 00:00 Greek time to Monday 00:00 |
| `data/climatology.json` | build_climatology.py | `BaselineYears`, `ExcludedPartialYears`, `CurrentYear`, `Weeks[]` (`Wk`, `N`, `Min`, `MinYear`, `P25`, `Median`, `P75`, `Max`, `MaxYear`, GWh), `Current[]` (`Wk`, `StartLocal`, `GWh`, `Rank`, `Of`, `DeltaMedian`, `DeltaMedianPct`), `Peaks`, `MissingWeeks` |
| `data/meta.json` | write_meta.py | `fetched` (UTC, end of the run) and `next_update` (UTC, the first of the cron-job.org run times after it, computed in Athens time so it is right across the clock changes). **Rewritten on every run** (exception to D98, D105); never written by diagnose runs |
| `data/energy_climatology.json` | build_energy_climatology.py | `CurrentYear`, `LastDate`, `Baseline`, `Rule`, `Units` (the stock units and a note: generation is gross), `Generation.Total` and `Generation.Rivers{id}`: `Weeks[]` (`Wk`, `N`, `Min`, `P25`, `Median`, `P75`, `Max`, `MinYear`, `MaxYear`, GWh a week), `Current[]` (`Start`, `Wk`, `GWh`, `Interp`, `Rank` 1 = highest, `Of`, `DeltaMedian`); `Total.YearToDate` (`Through`, `Years{year: {GWh, MissingDays}}`, `CurrentGWh`, `N`, `Rank`, `Of`, `Median`, `P25`, `P75`, `DeltaMedian`, `DeltaMedianPct`); per river `Last4` (`Weeks`, `LastWeek`, `GWh`, `Median`, `P25`, `P75`, `N`, `Rank`, `Of`) or null, `Units`, `Name`; `EquivalentInflow.Weeks[]` (`Wk`, `N`, `P25`, `Median`, `P75`, `GenMedian`, GWh a day) and `Current[]` (`Start`, `Wk`, `GWhPerDay`, `GenGWhPerDay`, `Interp`). Written only when the content changes (D98) |
| `data/inflow_climatology.json` | build_inflow.py | `CurrentYear`, `LastDate`, `Baseline` (`Years` 2018–2025, `Extended` 2016–2025), `Rule`, and per river `Rivers{id}`: `Weeks[]` (`Wk`, `N`, `Min`, `P25`, `Median`, `P75`, `Max`, `MinYear`, `MaxYear`, hm³), `Extended[]` (`Wk`, `N`, `P25`, `Median`, `P75`), `Current[]` (`Start`, `Wk`, `Mm3`, `Interp`, `Rank` 1 = highest, `Of`, `DeltaMedian`), `Regime` (`Weeks`, `LastWeek`, `Mm3`, `Median`, `P25`, `P75`, `N`, `Rank`, `Of`, `Regime` = `dry`/`transitional`/`wet`, `Interp`, `Extended`) or null with `RegimeUnavailable` (`stale`/`gap`/`few_years`/`no_current`), `Sensitivity` (Aliakmon: result with Ilarionas 305 hm³), `LowConfidence` (Arachthos: `El`/`En` text), `Quality`. Written only when the content changes (D98) |
| `data/history/admie_YEAR.json` | backfill_admie_history.py (manual workflow) | one file per year: `Dates[]`; `FillTotal[]` and `Fill{14 reservoirs}[]` (% as published, ADMIE's own reference; may exceed 100 for Kastraki); `Gen{20 units}[]`, `TotalHydro[]`, `Pump[]` (MWh a day = sum of 24 hourly MW; **null = missing, never zero**); `Quality`: `NoReservoirData`, `NoScadaData`, `Failed` (retried on the next run), `Conflicts` (different versions of one day's file: files, chosen, diff), `Relabelled` (label mappings applied), `ReservoirFirstDay`, `DstDays` (23- or 25-hour days), `WarningsLastRun`. Not read by the page yet |
| `data/entsoe_history.json` | fetch_entsoe_reservoir.py `--history` (manual workflow) | same shape as `entsoe_reservoir.json` (`Weeks[]` with `Start`, `End`, `StartLocal`, `IsoWeek`, `MWh`) for past years, plus `Kind: "history"` and `Coverage` (weeks per year, years without data). Present since 17 Oct 2026: 432 weeks, 25 Sep 2017 – 29 Dec 2025 (2015–2016 empty, 2017 partial). Read by `build_climatology.py`, **not** by the calibration |
| `data/energy_factors.json` | calibrate_energy.py (manual) | `Schema` 2, `Model` « cascade+head », `Factors{dam: EnergyMWhPerHm3 (constant term), HeadTermMWhPerHm3 (head term: energy = V·(EnergyMWhPerHm3 + HeadTermMWhPerHm3·V/CapacityHm3)), AtLatestMWhPerHm3, P5, P95 (of the value at the latest fill), Identifiable, CapacityHm3}`, `Fit`, `Weeks` used, `Latest` (total and per-river energy with a Min/Max over model variants) |
| `data/unit_daily.json` | build_unit_status.py | `Dates[]` (days with complete SCADA) and `Units{unit: {Dam, Name, Mwh[]}}` — daily MWh per unit aligned with `Dates`, `null` = the unit is missing that day |
| `data/psh_daily.json` (schema 2) | build_psh.py | per plant (`SFIKIA`, `THESAVROS`): `LowerDam`, `UpperSource` (`POLYFYTO` for Sfikia, `null` for Thesavros), factors (`KGenNet`, `KLowerNet`, `KUpperNet`, `KPump`, `CycleFactor`), `Assumptions` (pump head × 1.02, efficiency 0.87) and `Daily[]`: `Date, Eg` (generation MWh), `Ep` (pumping estimate MWh), `Ei` (ISP pumping MWh), `Q` (hm³ turbined), `P` (hm³ pumped), `Ql` (hm³ turbined by the lower plant: Asomata / Platanovrysi), `Qu` (hm³ turbined by Polyfyto; Sfikia only) |
| `data/water_balance.json` | build_water_balance.py | per river (`acheloos, aliakmonas, nestos, arachthos, plastiras, ladonas`): `Groups`, `KNet`, `KGross`, and `Daily[]`: `dV, E, Qn, Inn, Rivern, Qg, Ing, Riverg, V` (per group, hm³/day; `n` = net-head factors, `g` = gross-head) |

## Status of a day (how to read it)
`RSIRM` in our shorthand = reservoir, SCADA, ISP, RESMV, MCP all ok. Days before June have no MCP (price) by choice; the page lists absent sources in a banner.
