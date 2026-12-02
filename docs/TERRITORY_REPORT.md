# DRAINLAB 3D · Incorporación de topografía real de Piura

Fecha local de trabajo: 1 de diciembre de 2026 (Perú). El archivo original fue aportado por el usuario. No se comparó contra la descarga remota por bloqueo DNS. La estructura de GeoTIFF, cuadrícula y extensión es compatible con Copernicus GLO-30. No se identifica la edición exacta del producto a partir de las etiquetas embebidas.

## Datos verificados

- Original: `Copernicus_DSM_COG_10_S06_00_W081_00_DEM.tif`, 3600 × 3600, float32, EPSG:4326, espaciado de 1 segundo de arco. SHA-256 `f7908aef130a8064ddd6cc2e97e97ca82f45fe83944f2bee7066e9bea2ab1533`.
- Recorte: -80.72, -5.26, -80.57, -5.12 WGS84, EPSG:32717, 30 m, 555 × 517 celdas, cobertura válida 100%, 258.2415 km². SHA-256 `afcca06fcaa961550a9aa77a3a0cb0a50a3bf5e586efbd0200590a290e6e54a4`.
- Elevación del DSM: 18.2457–70.8785 m; no es DTM urbano detallado.
- 5,406 componentes geométricos a umbral de relleno de 0.10 m (59,125 celdas; 53.2125 km²). 222.3504 km² asignados por la aproximación D8 a algún componente. Los componentes incluyen artefactos potenciales, cauces y áreas rurales; no son un inventario oficial de cuencas ciegas. El umbral de 0.10 m es exploratorio y no representa precisión vertical. El producto declara precisión vertical absoluta inferior a 4 m (90% error lineal) y relativa inferior a 2 m para pendientes de hasta 20%, no una garantía local.

Fuente y licencia: https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM

Atribución: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

## Implementación

`territory.py`: agrupación de depresiones, asignación D8 descendente a la primera depresión, balance de un volumen de control con límite geométrico de almacenamiento y rebose explícito, comparación de 24 configuraciones en frente de Pareto. Los planos no son un requisito. El área contribuyente es una aproximación, no una cuenca hidráulica calibrada. No se simula el destino del rebose. La selección del tipo y número de sumideros se basa en un catálogo hipotético, sin costos de obra reales ni selección definitiva de instalación.

`/territorio`: mapa raster georreferenciado basado en los datos reales, zoom, selección de sectores, lluvia, pérdida de captación y capacidad receptora hipotética, alternativas antes/después, exportación de GeoJSON y JSON. No se dibuja una red subterránea ni una imagen satelital RGB inexistente. El mapa no es una predicción IA entrenada.

## Validación ejecutada localmente

- 23 pruebas automatizadas aprobadas: 17 anteriores y 6 nuevas (asignación D8, rebose y conservación, descarga nula con 3 grados de pérdida, lluvia cero). Los fixtures no son datos de Piura.
- API con DSM real: `GET /api/v1/territory` 200; 286935 celdas, 5406 componentes; `GET /api/v1/territory/{id}/geojson` 200, sector inexistente 404; `POST /api/v1/territory/{id}/compare` 200, 24 alternativas evaluadas; inferencia IA sin modelo rechazada con 409.
- Escenario ilustrativo del componente 889 (área aportante aproximada 3,744,900 m²): lluvia uniforme hipotética 80 mm/h, 2 h, coeficiente 0.75, pérdida 30%, receptor hipotético 300 L/s, capacidad existente 0 L/s, carga 0.10 m. Residual sin captación 449,388 m³, alternativa de menor residual 447,228 m³; residual de masa del caso base 0 m³. Diferencia calculada bajo hipótesis, no beneficio real. El sector fue seleccionado por almacenamiento geométrico máximo y no por evidencia urbana.
- Chromium: prueba local del HTML/CSS/JS mediante puente a FastAPI TestClient; selección, comparación, habilitación de exportación, zoom y reset, ancho móvil y sin errores JS. La navegación HTTP está bloqueada por el entorno. No constituye prueba de servidor desplegado.

## Limitaciones y siguientes insumos

Los datos históricos de inundación pluvial observada y lluvia coincidente no se descargaron (DNS). No se entrenó modelo real, no hay métricas de eficacia territorial ni calibración hidráulica. Se necesitan máscaras válidas de observación, polígonos de inundación y series meteorológicas con fecha y procedencia; no usar negativos fuera de huella ni inundación fluvial como pluvial. Fuentes candidatas: INDECI https://geosinpad.indeci.gob.pe/indeci/rest/services/SIRAIM/SDE_areasInundadasPiura2017/MapServer ; Copernicus EMSR199 https://mapping.emergency.copernicus.eu/activations/EMSR199/ ; UNOSAT https://unosat.org/products/3542 y https://unosat.org/products/3559 ; SENAMHI https://www.senamhi.gob.pe/main.php?dp=piura&p=datos-historicos. Verificar condiciones de uso, cobertura, independencia y clasificación de eventos antes del entrenamiento. También faltan cartografía urbana y topografía de detalle, descarga, datos de mantenimiento y simulación acoplada 1D/2D. No usar para decisiones de construcción o emergencias.

GSTACK: se mantienen los principios de revisión, pruebas, experimentación y QA consultados en la migración; no se ejecutaron skills instaladas ni telemetría, ni revisión externa. No se ha efectuado despliegue público ni gasto.
