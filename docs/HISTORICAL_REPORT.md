# Historical evidence: Piura, 2017 and 2023

## Reproduction and result

Run `python historical.py --copernicus <folder of EMSR199 Piura ZIPs> --unosat <UNOSAT 3542 SHP ZIP> --daily <PISCOp_d_Piura.nc> --monthly <PISCOp_m.nc>` after importing the verified DEM. The local private `data/historical_report.json` records source hashes, masks, precipitation and metrics. `data/historical_layers.json` contains the grid-aligned evidence. Neither raw sources nor derived maps are published in the public repository. Open `/historia` after starting the application; original `/territorio` and prediction gate remain unchanged.

PISCOp daily: 16,436 days, 12 grid cells, 6 intersect the area; 6,480 monthly/cell comparisons, correlation 0.99998195, MAE 0.53778 mm, max absolute difference 6.63256 mm. The documented 1981–2025 order agrees strongly with the monthly product, but daily boundary/time convention is not independently verified. March–April regional means summed: 527.379 mm (2017) and 600.973 mm (2023). No hourly intensities were inferred. PISCOp is a gridded estimate, not an independent gauge or street measurement.

Copernicus EMSR199: union of 10 PIURA monitoring, 12 PIURANORTH monitoring, 15 PIURAEAST grading and 16 PIURAWEST grading, selecting only `interpret=Flooded Area`, not `grading=Not Affected`. Dates span 23, 26, 30 March and 2 April 2017. AOI is not verified clear observation coverage. UNOSAT 3542: March 22 2023 attributes agree for analysis extent, cloud obstruction and flood extent. April data quarantined (analysis/cloud date 1 April, flood date 3 April, water layer name and attribute disagree). The 2017 permanent-water map and 300 m river buffer are excluded from both domains, not proof of a pluvial mechanism. Cells outside mapped/clear domains remain unknown. Geometry clipped before repair to avoid processing entire regional polygons.

| Dataset | Domain cells | Mapped-positive cells |
|---|---:|---:|
| 2017 composite | 271383 | 5593 |
| 2023 March 22 | 218454 | 907 |

Fixed model specifications, 2017 fit, 2023 retrospective comparison. Labels are mapped positive vs not mapped; the latter is NOT verified dry. Models use only terrain elevation, slope, depression, log upstream area and distance to mapped river. PISCOp is contextual, not fitted as predictor (insufficient independent dated events). No hyperparameter selection on 2023 and no operational model artifact.

| Method | Average precision | ROC-AUC | F1 at 0.5 |
|---|---:|---:|---:|
| 2017 constant | 0.004152 | 0.5000 | 0 |
| Logistic | 0.005149 | 0.4746 | 0 |
| Random forest | 0.007952 | 0.4634 | 0 |
| XGBoost | 0.007579 | 0.4361 | 0 |
| Depression depth | 0.004445 | 0.5602 | N/A |

Decision: reject all three models for operational use. Weak transfer and severe imbalance; different sensors, incomplete negatives, composite dates, unknown flood mechanisms, shared geography. This does not prove terrain is universally uninformative. Do not tune on this transfer result and call it independent. Need additional independent pluvial observations with valid footprints/dates, verified daily meteorological convention and subdaily forcing (IMERG or gauges), urban cover and river/terrain covariates, independent geographic/event validation. No claimed flood-probability accuracy or construction-ready recommendation. Original model gate remains active. Sources: Copernicus EMSR199, UNOSAT 3542, SENAMHI PISCOp v3.0 (Figshare 32411886), Copernicus GLO-30. Review licenses before redistribution. GSTACK principles consulted; no executable installation, telemetry, paid service or external review.
