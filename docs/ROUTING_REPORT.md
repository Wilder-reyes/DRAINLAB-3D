# Connected terrain screening and CENEPRED context

Reproduce: `python routed.py`, `python exposure.py <extracted archives root>`, `python route_eval.py`, `python -m pytest -q`. The input root contains `10_shape/Shape/` and the three `SIGRID_ambito_del_documento_<id>/` shapefiles. Previous verified DEM, WorldCover sector features and IMERG series are required. No original third-party data is committed.

Priority-Flood predecessor forest with deterministic tie breaking, component threshold 0.10 m, first-settled component cell selects one outlet. All routes follow decreasing entry rank, including filled flats. The same 5,406 depression IDs are retained. 5,263 route to another component and 143 to the open boundary. Assigned area 251.541 km2, direct boundary area 6.7005 km2, total 258.2415 km2. Storage proxy 49,393,056 m3; this is a geometric DSM quantity, not surveyed storage. Instantaneous spill transfer, no travel time, backwater, 2D dynamics or verified network. The global filled surface may overestimate actual storage or obscure nested spill thresholds. Candidate built fractions still refer to the earlier strict-D8 catchment, not the new catchment. All boundary flows are computational exits, not known receptors.

CENEPRED study 17791: susceptibility and district risk intersect every DEM cell. 13,750 medium, 189,944 high, 83,241 very high. SIGRID footprints 4023: 12,575 cells; 4094: 42,985; 21231: 21. Exposure totals remain district-level, not inferred for sectors. The susceptibility product is not an independent observation of the historical events. Source https://sigrid.cenepred.gob.pe/sigridv3/documento/17791. Context derived from user-provided shapefiles; source component hashes stored in context. Network and context validated by hashes.

15 deterministic experiments (5 storms x 3 hypothetical runoff coefficients), comparing independent reservoirs to connected reservoirs with the same new catchment areas and capacity. Dry initial condition, no credited drainage, uniform regional precipitation. Historical peak complete UTC days selected retrospectively; not an operational forecast.

| Forcing | Total mm | Runoff | Independent final storage m3 | Connected final storage m3 | Connected boundary outflow m3 |
|---|---:|---:|---:|---:|---:|
| 2017-03-26 IMERG | 85.145 | 0.65 | 9,808,491 | 12,515,428 | 1,776,783 |
| 2023-04-06 IMERG | 37.213 | 0.65 | 4,962,484 | 5,967,642 | 278,868 |
| Synthetic 120 mm | 120 | 0.65 | 12,769,493 | 16,176,405 | 3,966,431 |

Maximum relative mass residual 1.98e-15 across 15 cases. Same accumulated rainfall gives same final storage in the two no-drain 120 mm scenarios; timing sensitivity requires explicit finite transport and/or drainage. Internal cumulative spill is not additive boundary discharge. Numerical conservation is not field accuracy. This is not a validated training label generator for operational temporal prediction. No new ML fit attempted. Previous rejected models remain rejected.

New API: `/api/v1/routing/summary`, `/api/v1/routing/sectors/{sector_id}`, `/api/v1/routing/evaluation`, `/api/v1/routing/screening`. The screening endpoint fetches the regional forecast with 15-minute request cache; if unavailable returns no alert. Returns low/high runoff scenarios, contextual susceptibility, and no flood probabilities. No scheduled service, no verified live alert, no frontend changes. 50 local tests passed (40 regression plus 10 new). GSTACK review consulted as methodology only; no installation, external reviewer or telemetry. Further work: finite travel times, spatial forcing, independent reference hydraulic verification, additional observed pluvial events and actual issued forecasts.
