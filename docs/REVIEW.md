# Revisión de ingeniería y resultados

Estado: prototipo integrado local, aprobado para pruebas de software; no aprobado como producto territorial validado.

## Evidencia ejecutada

- `pytest -q`: 17 pruebas aprobadas, ninguna fallida, incluidas conservación de masa, capacidad receptora nula, obstrucción total, geometría de depresiones, restricciones API y entrenamiento/inferencia con fixture sintético temporal. El fixture no es parte del dataset ni del modelo entregado.
- `node --check static/app.js`: correcto.
- Chromium + Playwright: la navegación HTTP local fue bloqueada por el administrador del entorno. Se comprobó de manera offline el HTML/CSS/JS real mediante un puente a FastAPI TestClient: rechazo explícito cuando faltan datos, generación de alternativas, exportación habilitada, ausencia de desbordamiento horizontal móvil y errores JS. No equivale a una prueba E2E de red. Captura externa `drainlab_local_QA.png` muestra el modo experimental, no un mapa validado.
- Adquisición DEM ejecutada: fallo DNS; no se descargó el archivo. Intento de descarga auxiliar no disponible. No se entrenó con observaciones reales ni se obtuvieron métricas territoriales.
- GitHub: lectura autorizada del repositorio SHEILAJPM/DUO-BINARIO, vacío, rama main sin commits. Primer intento de crear README.md: 403 Resource not accessible by integration. La instalación visible corresponde a Wilder-reyes, no a SHEILAJPM. No se realizaron cambios remotos.

## GSTACK

Se consultaron las instrucciones iniciales originales de plan-eng-review (f6922f9445fdb0b778e1e28485da9250931dd68b), eval-plan (bc1cda270b3cc8cc2739545c925e67d04a9b28c5), review (6525a28e66fdd562a7eed7640b1268cfc5a1069f), qa (ade13deb0807191a91b6b8ebf3d1c4a73b09cc89) y test-audit (348b8627170cb5d0c19bf143fe0cc0a9c41f3a08). Se aplicó su enfoque metodológico de arquitectura, experimentación con costo cero, revisión, invariantes, QA y trazabilidad. No se instaló ni ejecutó GSTACK, no se activó telemetría, no se hizo revisión externa ni se afirma el cumplimiento de sus contratos ejecutables.

## Decisiones y riesgos

- Monolito FastAPI y HTML/CSS/JS sin CDN, evitando instalaciones frontend innecesarias. No se implementó el stack React/MapLibre propuesto anteriormente: es una decisión temporal para el prototipo local.
- Búsqueda exhaustiva de 24 configuraciones por defecto, en vez de NSGA-II, para establecer un benchmark exacto en un espacio pequeño.
- Candidatos derivados de DSM no implican ubicación constructiva. No se inventa un colector ni se calcula beneficio si la capacidad receptora es desconocida.
- La validación física es algebraica de balance de masa; falta verificación contra observaciones independientes y simuladores hidráulicos.
- El módulo de ML solo se valida funcionalmente. No se ha demostrado superioridad sobre benchmarks con datos reales. No hay calibración ni evaluación espacial independiente. La prueba cronológica no demuestra predicción operacional de horas futuras.
- Falta integración de datos satelitales multifuente, delimitación de cuencas, acoplamiento hidráulico 1D/2D, red receptora, medición de obstrucciones, ubicación de calles, topografía de detalle, análisis económico y validación territorial.
- No se autorizó ni efectuó despliegue público, contratación ni gasto adicional. No se ejecutó análisis completo de dependencias, pruebas de carga ni pentest.

## Criterio de liberación

No declarar eficacia hidráulica o pronóstica, ni usar como alerta, hasta que existan datos pluviales observados, pruebas espaciales/temporales, calibración, contraste con un motor hidráulico y revisión profesional. El paquete actual es código reproducible con guardas de datos, no la versión final validada.
