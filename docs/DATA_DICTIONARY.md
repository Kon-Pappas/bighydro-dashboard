# Data dictionary

Every file under `data/`, field by field, checked against the real files of 16 Dec 2026. Who writes each file and
when is in [ARCHITECTURE.md](ARCHITECTURE.md); how the derived values are calculated is in [METHODS.md](METHODS.md).

## Conventions (all files)

- **Units:** hourly power in **MW** (an hourly MW value = the MWh of that hour); day and week totals in MWh, GWh in
  the climatology files; volumes in **hm³** (million m³; `Mm3` in field names); energy factors in **MWh per hm³**;
  prices in **€/MWh**; fill levels in **%** as ADMIE publishes them (Kastraki may exceed 100, METHODS §1).
- **Hours:** `H01…H24` in **Greek local time**, `H01` = 00:00–01:00. Days of 23 and 25 hours keep 24 clock-hour rows
  (section 1). Market-time sources (ISP, MCP) are shifted on the way in (ARCHITECTURE §7).
- **Dates:** `YYYY-MM-DD` (Greek calendar day) in file names and `Date` fields. Weeks run **Monday to Sunday**;
  `Wk` is the ISO week (1–53), `StartLocal` / `Start` its Monday. ENTSO-E's `Start` / `End` are UTC instants.
- **`null` = no value** (not published, not yet available, rejected as implausible, or a unit absent that day).
  **`0` = a real zero.** A missing value is never written as 0 and no file contains `NaN`.
- **Names:** reservoirs in capitals as ADMIE spells them (`KREMASTA`, `POYRNARI1`, `P_AOOU`); units in the SCADA
  spelling (`Kremasta`, `Stratos1`, `PAoou`); rivers by id (`acheloos`, `aliakmonas`, `nestos`, `arachthos`,
  `plastiras`, `ladonas`).
- **Timestamps:** `Updated` (day files, ENTSO-E files) and `Generated` (build scripts) mean the **last change of
  content**, with offset (D98); `meta.json` holds UTC times. Most files carry `Schema` and a Greek `Method` / `Note`
  text describing themselves.

---

## 1. `data/days/YYYY-MM-DD.json` — one day (writer: `update_hydro.py`)

| Key | Meaning |
|---|---|
| `Date` | the day |
| `Reservoir` | fill level % at 00:00 for the 14 reservoirs: `KREMASTA KASTRAKI STRATOS ILARIONAS POLYFYTO SFIKIA ASOMATA THESAVROS PLATANOVRYSI P_AOOU POYRNARI1 POYRNARI2 PLASTIRAS LADONAS` |
| `ReservoirTotalRate` | ADMIE's official total fill %, volume-weighted |
| `ReservoirTotal` | simple mean of the 14 levels (kept for old comparisons) |
| `Hourly[]` | 24 rows (below); absent when no hourly source has data |
| `Meta.Status` | per source `reservoir, scada, isp, resmv, mcp` → `ok` (all hours) / `partial` / `missing` |
| `Meta.Updated`, `Meta.Schema` | last change of content (Athens time), schema version (3) |
| `Meta.ClockChange` | **only on days of 23 or 25 hours**: `{Hours, Hour: "H04", Kind: "missing"\|"repeated", ExtraHourMWh: {field: MWh}}` |

**Hourly row** (`Hour` = `H01…H24`)

| Field | Source | Meaning |
|---|---|---|
| `SCADA_<unit>` | SCADA | actual MW of the 16 units `Kremasta Kastraki Stratos1 Ilarionas Polyfyto Sfikia Asomata Thesavros Platanovrysi PAoou Pournari1 Pournari2 Agras Edessaios Ladonas Plastiras` |
| `SCADA_Stratos2`, `_Makrochori`, `_Louros`, `_Gkiona` | SCADA | four PPC small hydro plants of the same block; `SCADA_OtherHydro` = their sum |
| `SCADA_TotalHydro` | SCADA | hydro block total = the 16 units + the four above (exact) |
| `SCADA_ResSmallHydro` | SCADA | rows ending in `(ΜΥΗΣ)` in the renewables block (today `ΑΥΛΑΚΙ (ΜΥΗΣ)`); **not** in `SCADA_TotalHydro` |
| `SCADA_Pump` | SCADA | total pumping, positive. No per-plant split exists in SCADA or ENTSO-E |
| `ISP_<unit>` | ISP | scheduled MW of the same 16 units (ISP has no Stratos II, Makrochori, Louros, Gkiona) |
| `ISP_Pump`, `ISP_PumpSfikia`, `ISP_PumpThesavros` | ISP | scheduled pumping, positive; Thesavros = its three pump units |
| `SCADA_SmallHydro` | RESMV | medium-voltage small hydro (« ΜΥΗΣ ΕΝΕΡΓΕΙΑ KWh » ÷ 1000); uncertified; hours after a collapse are `null` (D129) |
| `MCP_GR` | ENTSO-E A44 | day-ahead price, €/MWh (none before June 2026 by choice) |

**Days of 23 and 25 hours** (last Sunday of March and of October, D96):
- **23 hours:** the clock hour 03:00–04:00 does not exist, so **`H04` is `null` in every field — not a missing value**.
  `Meta.Status` ignores it and every day sum requires the other 23 rows.
- **25 hours:** 03:00–04:00 occurs twice; **`H04` is the mean of the two hours** (MW) and the rest follows in clock
  hours. The second half of the repeated hour is in `Meta.ClockChange.ExtraHourMWh[field]`: **energy of the day =
  Σ rows + that value**, and every consumer adds it (`clock_change.energy`).
- On these days new rows replace the old ones (on ordinary days a new `null` never erases a value).
- The sources pack these days in three different ways (DOMAIN_NOTES §9).

## 2. Files rebuilt by `update_hydro.py` on every run

| File | Fields |
|---|---|
| `data/index.json` | `Schema`, `Clock` (the time convention in words), `Count`, `First`, `Last`, `Days[]` newest first: `{Date, Status{reservoir, scada, isp, resmv, mcp}, Updated}` |
| `data/reservoir_history.json` | list, oldest first: `{Date, ReservoirTotalRate, ReservoirTotal, Reservoir{14 levels}}` |
| `data/pump_daily.json` | list, one entry per day: `Date, ScadaMWh, IspMWh, IspSfikiaMWh, IspThesavrosMWh, EstSfikiaMWh, EstThesavrosMWh, ByHourlyShareMWh, ByDayShareMWh, UnallocatedMWh, UnscheduledMWh, NotRealizedMWh` (METHODS §3); the estimates are `null` without SCADA |
| `data/monthly/YYYY-MM.json` | `Schema`, `Month`, `Clock`, `DaysCount`, `Totals` (`SCADA_MWh{unit}`, `ISP_MWh{unit}`, `SCADA_OtherHydro_MWh`, `SCADA_TotalHydro_MWh`, `SmallHydro_MWh`, `Pump_MWh{SCADA, ISP}`) and `Days[]` (the same per day plus `MCP`, `Reservoir`, `Status`). **Not read by the page** (D98 keeps it) |

## 3. Static files (edited by hand)

| File | Fields |
|---|---|
| `data/reservoirs.json` | `Rivers[]`: `{Id, Name, Order[]` (dams from top to bottom)`, Pump}` (`Pump` = the pumping direction or `null`); `Reservoirs{dam}`: `NameEl, CapacityHm3, Units[]`, and where needed `AllowsOver100`, `FutureRole` (Kastraki: lower reservoir of Amfilochia), `CapacityNote` (Ilarionas, K09); `WithoutReservoir[]` (Agras, Edessaios), `OtherHydro[]` (Makrochori, Louros, Gkiona); `Notes[]` |
| `data/plant_heads.json` | `Formula`, `Source`, `Notes[]`, `GrossToNetRatio` (1.1254, frozen; with `GrossToNetRatioNote`) and `Plants{dam}`: `GrossHeadM`, `EtaMin`, `EtaMax`, `Check`, and where documented `NetHeadMinM`, `NetHeadMaxM`, `Source`, `CountedByEntsoe` (`false` for Pigai Aoou) |

Capacities come from the 2020 presentation of κύριο καθηγητή Στεφανάκο (slide 17); heads from unofficial documents
(DOMAIN_NOTES §5).

## 4. ENTSO-E weekly stored energy

| File | Writer | Fields |
|---|---|---|
| `data/entsoe_reservoir.json` | `fetch_entsoe_reservoir.py` | `Source`, `Domain`, `Unit` (MWh), `Updated`, `Note`, `Weeks[]`: `{Start, End` (UTC, Monday 00:00 Greek time to the next Monday)`, StartLocal, IsoWeek` (`2026-W50`)`, MWh}` |
| `data/entsoe_history.json` | `fetch_entsoe_reservoir.py --history` (manual) | the same, plus `Kind: "history"` and `Coverage{WeeksPerYear, FailedOrEmptyYears}`: 432 weeks, 25 Sep 2017 – 29 Dec 2025 (2015–2016 empty, 2017 partial). Read by `build_climatology.py`, **not** by the calibration |

## 5. `data/energy_factors.json` — stored-energy model (writer: `calibrate_energy.py`, by hand)

| Field | Meaning |
|---|---|
| `Schema` (2), `Model` (`cascade+head`), `Method`, `WeekConvention` | the model in words (D132) and the week convention (METHODS §2.1) |
| `Weeks{Used, From, To}` | ENTSO-E weeks of the fit (47, 5 Jan – 30 Nov 2026 at the last calibration) |
| `Fit` | `RmsGWh`, `LeaveOneOutRmsGWh`, `LeaveOneOutPercentOfMean`, `TrainBeforeTestAfter{Split, RmsGWh}`, `SingleFactor{MWhPerHm3, LeaveOneOutRmsGWh}` |
| `Factors{dam}` | `EnergyMWhPerHm3` (constant term), `HeadTermMWhPerHm3` (head term), `CapacityHm3`; energy of a dam = V·(constant + head·V/capacity). `AtLatestMWhPerHm3` = value of a hm³ at the fill of `Latest.Date`, with bootstrap `P5`, `P95`; `Identifiable` = `ok` / `weak` |
| `Latest` | `Date`, `VolumeHm3`, `TotalGWh` (+ `TotalGWhP5`, `TotalGWhP95`), `TotalGWhAcrossModels{Min, Max, Models[]}`, `ByRiver{river: GWh, Min, Max, SpreadPercent, Reliability}` (`fair` / `poor`) |
| `Sanitized[]` | level readings treated as invalid in the fit (`{Dam, From, To, Days, Action}`) |
| `Limitations[]` | what the model cannot tell (Greek text) |

The page computes the stored energy of any day from this file and `reservoir_history.json`; it does not use `Latest`
for that (METHODS §2.1).

## 6. Files of the build scripts

| File | Writer | Fields |
|---|---|---|
| `data/water_balance.json` (schema 2) | `build_water_balance.py` | `Method`, `Caveats[]`, `Rivers{river}`: `Name`, `Groups[]` (`Dams[]`, `OutDam`, `OutUnit`, `LabelEl`, `LabelEn`), `KNet{dam}`, `KGross{dam}` (MWh/hm³ of each exit plant), `NetHeadEstimatedFor[]`, `GrossToNetRatio`, `Sanitized[]`, `Daily[]`: `Date, dV[], E[], Qn[], Inn[], Rivern, Qg[], Ing[], Riverg, V[]` (one value per group, hm³ a day; `n` = net-head factors, `g` = gross-head; `E` in MWh, `V` the group's volume in hm³) |
| `data/psh_daily.json` (schema 2) | `build_psh.py` | `Method`, `Assumptions{PumpHeadFactor` 1.02`, PumpEfficiency` 0.87`, Note}`, `Plants{SFIKIA, THESAVROS}`: `Unit`, `LowerDam`, `UpperSource` (`POLYFYTO` for Sfikia, `null` for Thesavros), `KGenNet`, `KLowerNet`, `KUpperNet`, `KPump`, `CycleFactor`, `NetHeadEstimatedFor[]`, `Daily[]`: `Date, Eg` (generation MWh)`, Ep` (pumping estimate MWh)`, Ei` (ISP pumping MWh)`, Q` (hm³ turbined)`, P` (hm³ pumped)`, Ql` (hm³ turbined by the lower plant)`, Qu` (hm³ turbined by Polyfyto, Sfikia only) |
| `data/unit_daily.json` | `build_unit_status.py` | `Method`, `Dates[]` (days with complete SCADA), `Units{unit}`: `Dam` (or `null`), `Name` (for plants without a reservoir), `Mwh[]` aligned with `Dates` (`null` = unit absent that day) |
| `data/climatology.json` | `build_climatology.py` | `Unit` (GWh), `Method`, `BaselineYears[]`, `ExcludedPartialYears{year: weeks}`, `CurrentYear`, `Weeks[]` (`Wk, N, Min, MinYear, P25, Median, P75, Max, MaxYear`), `Current[]` (`Wk, StartLocal, GWh, Rank` 1 = highest`, Of, DeltaMedian, DeltaMedianPct`), `Peaks{Baseline{year: GWh}, Current{GWh, Wk, Rank, Of}}`, `MissingWeeks[]` |
| `data/inflow_climatology.json` | `build_inflow.py` | `CurrentYear`, `LastDate`, `Baseline{Years, Extended, Default}`, `Rule{Weeks, Extreme, MinYears, MaxGapDays}`, `Method`, `Note`, `Rivers{river}`: `Name`, `ExitUnit`, `KNet`, `Dams[]`, `Weeks[]` (`Wk, N, Min, P25, Median, P75, Max, MinYear, MaxYear`, hm³ a week), `Extended[]` (2016–2025: `Wk, N, P25, Median, P75`), `Current[]` (`Start, Wk, Mm3, Interp, Rank, Of, DeltaMedian`), `Regime` (`Weeks[], LastWeek, Wk, Mm3, Median, P25, P75, N, Rank, Of, Regime` = `dry` / `transitional` / `wet`, `Interp, Extended{Rank, Of, Regime, N}`) or `null` with `RegimeUnavailable` (`stale` / `gap` / `few_years` / `no_current`), `Sensitivity` (Aliakmon only: `{IlarionasHm3` 305`, Used, Mm3, Rank, Of, Regime}`), `LowConfidence` (Arachthos only: `{El, En}` text), `Quality{BaselineWeeksWithValue, BaselineWeeksInterpolated, BaselineWeeksPossible, CurrentWeeksWithValue, CurrentWeeksInterpolated}` |
| `data/energy_climatology.json` | `build_energy_climatology.py` | `CurrentYear`, `LastDate`, `Baseline{Years, Extended}`, `Rule{MaxGapDays, Weeks, MinYears}`, `Units{Stock[]` (the units of all 14 reservoirs, PAoou included since D135)`, Note}`; `Generation.Total`: `Weeks[]` (`Wk, N, Min, P25, Median, P75, Max, MinYear, MaxYear`, GWh a week), `Current[]` (`Start, Wk, GWh, Interp, Rank, Of, DeltaMedian`), `YearToDate{Through` (`MM-DD`)`, Years{year: {GWh, MissingDays}}, CurrentGWh, N, Rank, Of, Median, P25, P75, DeltaMedian, DeltaMedianPct}`; `Generation.Rivers{river}`: `Name`, `Units[]`, `Weeks[]`, `Current[]`, `Last4{Weeks[], LastWeek, GWh, Median, P25, P75, N, Rank, Of}` or `null`; `EquivalentInflow`: `Weeks[]` (`Wk, N, P25, Median, P75, GenMedian`, GWh a day), `Current[]` (`Start, Wk, GWhPerDay, GenGWhPerDay, Interp`) |
| `data/history/admie_YEAR.json` | `backfill_admie_history.py` (manual) | `Year`, `Source`, `Units` (text), `Dates[]`, `FillTotal[]`, `Fill{14 reservoirs}[]` (% as published), `Gen{20 units}[]`, `TotalHydro[]`, `Pump[]` (MWh a day = sum of 24 hourly MW), `Quality{NoReservoirData, NoScadaData, Failed, InvalidFiles, ZeroGlitches, Conflicts, Relabelled, ReservoirFirstDay, …}`. Read by `build_inflow.py` and `build_energy_climatology.py`, not by the page |
| `data/meta.json` | `write_meta.py` | `fetched` (UTC, end of the run) and `next_update` (UTC, the next cron-job.org time, computed in Athens time). Rewritten on every run (D105) |

## 7. Status of a day

`Meta.Status` of the day file decides the *Complete / Partial data* pill of the page, which looks at **reservoir,
SCADA, ISP and RESMV** only. Days before June 2026 have no `mcp` by choice. A day file exists as soon as one source has
data; `index.json` lists every day file, but the page offers only days with reservoir levels (`dayList()`).

## 8. Derived quantities, one line each

| Quantity | Definition (details in METHODS) |
|---|---|
| volume of a reservoir (hm³) | fill % × `CapacityHm3` (`reservoirs.json`) |
| visible hydro generation of a day (MWh) | Σ hours `SCADA_TotalHydro` + `SCADA_SmallHydro` + `SCADA_ResSmallHydro` (+ `ExtraHourMWh` on 25-hour days); « ≥ » when RESMV is partial or missing (D109) |
| ENTSO-E-equivalent stored energy (GWh) | Σ over the 14 dams of `Factors` V·(`EnergyMWhPerHm3` + `HeadTermMWhPerHm3`·V/`CapacityHm3`) / 1000 (§2.1, D132; Pigai Aoou included, D135) |
| physical stored energy (GWh) | Σ dams V × Σ downstream 2.725·H_gross·η_mid / 1000, Pigai Aoou included (§2.2, D135) |
| ENTSO-E-equivalent week | mean of the daily stock of the files dated Monday+1 … Monday+7 (§2.1) |
| out-of-sample difference (GWh) | model week − ENTSO-E week, for weeks after `Weeks.To`; warning above `RECAL_GWH` = 10 two weeks in a row (D122) |
| pumping per plant (MWh) | SCADA pumping × ISP share of the hour, else of the day (§3) |
| apparent inflow (hm³) | ΔV + water leaving through the exit plant (E / k) − water arriving from upstream (§4) |
| recycled share | Σ pumped water / Σ turbined water of a pumped-storage plant (§5) |
| zero-generation day of a unit | below 1 MWh in the day (§7) |
| days of cover | stock ÷ generation rate of a scenario (§9) |
| regime of a river | rank of the last 4 weeks' inflow among the baseline years: 2 highest = wet, 2 lowest = dry (§10) |
| equivalent inflow (GWh a day) | [Δstock + Σ(generation − energy put back by pumping)] / 7 (§11) |
