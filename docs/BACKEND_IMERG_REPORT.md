# IMERG and temporal sector screening — experiment report

## Reproduce (original inputs are private)

`python imerg.py <IMERG_2017.zip> <IMERG_2023.zip>` validates every NetCDF member and writes a half-hour CSV and JSON manifest. `python sector_model.py <ESA WorldCover 2021 GeoTIFF>` builds catchment features and runs the grouped emulator pilot. Requires the previous verified DEM and manifest. `python -m pytest -q` checks regression and new functions. Static frontend unchanged.

IMERG Final V07B, DOI 10.5067/GPM/IMERG/3B-HH/07. Six native 0.1-degree cells, full spatial AOI coverage. 2,890/2,928 intervals in March–April 2017 and 5,760/5,760 in January–April 2023. Last 38 intervals April 30 2017 missing, no imputation. 51,900 valid cell values. CSV retains native cell rates and area-weighted mean, interval totals and antecedent accumulations; no downscaling or forecast claim. Compared with PISCOp, complete matching UTC calendar days in March–April: 2017 60 days, IMERG 613.10 mm versus PISCOp 527.38 mm, daily Pearson r=0.417, MAE 8.35 mm/day; 2023 61 days, IMERG 399.38 mm versus PISCOp 600.98 mm, r=0.149, MAE 9.80 mm/day. PISCOp day boundary not independently verified; products differ in processing/estimation, neither is field truth. Do not silently reconcile them. NASA source https://gpm.nasa.gov/data/imerg; WorldCover https://esa-worldcover.org/en/data-access.

5,406 geometric depression components; 1,668 screening candidates after experimental thresholds (built fraction >=20%, water/wetland <20%, assigned contributing area >=3,600 m2). Total assigned contributing area among candidates 66.8601 km2; not observed inundated area. WorldCover 2021 class 50 fractional coverage by resampling binary class at the target grid, then area aggregation; not measured imperviousness. DSM 30 m and strict D8 only, no flat routing. CENEPRED exposure and local study polygons not yet integrated into this API; prior evidence stays intact.

## ML pilot

100 synthetic rainfall profiles sampled with Latin hypercube (uniform/triangle/rising), 80 western sectors, 8,000 simulated labels. Test: 30 double-peak profiles in 40 eastern sectors, 1,200 samples; 120 complete 2023 IMERG days in those held-out sectors, 4,800 samples. All target spill volumes are simulated, normalized by contributing area. Randomized hypothetical outflow, runoff and initial storage. No measured depth or network; independent reservoirs, no routing. Hyperparameters fixed for pilot: HistGradientBoostingRegressor max_iter=80, max_leaf_nodes=15, l2_regularization=1, seed=42. No operational artifact saved.

| Test | ML MAE mm | Aggregate lower bound MAE mm | Exact recurrence MAE mm |
|---|---:|---:|---:|
| Synthetic held-out | 4.03508 | 8.14991 | ~0 |
| Historical rainfall forcing | 0.61714 | 0.01073 | ~0 |

Maximum relative mass residual 4.5922e-15. Exact recurrence is the simulator that generates targets; it is not real-world validation. It was faster in this pilot; emulator rejected. Physical model is only a screening method. More complex routing or a learned correction requires independent observations; GPU not the limiting factor here.

## New read-only FastAPI endpoints

- `/api/v1/meteorology/imerg-audit`: manifest and hash validation.
- `/api/v1/capture-candidates?limit=100`: geometric candidate sectors, no construction readiness, no verified outlet.
- `/api/v1/preventive-screening?limit=100`: automatically fetches 24 full hourly forecast totals from Open-Meteo (preceding-hour convention), cache 15 minutes. Two hypothetical sector scenarios; no validated alert or probability, no verified drainage. Returns `data_unavailable` and empty alerts on failure, never falls back to old IMERG. Live request from local environment returned `data_unavailable`; provider integration tested with mock response. Not a scheduled monitoring service. Open-Meteo docs https://open-meteo.com/en/docs.
- `/api/v1/model/emulator-evaluation`: pilot report only.

No public deployment, no frontend modifications, no publication of third-party raw data or derived raster. GSTACK original plan-eng-review consulted as methodology; no executable installation, telemetry or external review. Next: independent pluvial event labels, observed/historical issued forecasts, CENEPRED and local study integration, downstream routing and physical reference validation, persistent scheduled alerts only after verified operational criteria.
