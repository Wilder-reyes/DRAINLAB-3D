# Contrato de datos

## DEM

GeoTIFF con CRS y cobertura válida. Preferencia por Copernicus GLO-30: https://registry.opendata.aws/copernicus-dem/ . La adquisición intenta descargar la tesela S06 W081 (URL exacta construida en data_pipeline.py). El script registra resolución fuente y resolución de análisis; remuestrear no mejora precisión. El producto GLO-30 representa superficie, puede contener edificios y árboles. Verificar atribución y licencia antes de redistribuir.

## Eventos

Un array JSON de eventos. Campos requeridos: `event_id` (único), `kind` (pluvial_observed), `reviewed` (true solo tras revisión real), `source`, `license`, `start_utc`, `end_utc` (ISO 8601 con zona horaria), `split` (train, validation o test), `rain_mm_h`, `duration_h`, `antecedent_mm`, `flood_geojson`, `observed_geojson` (rutas relativas al manifiesto). Cada GeoJSON debe ser una FeatureCollection WGS84 con Polygon/MultiPolygon. El primero contiene solo inundación pluvial observada; el segundo contiene la huella realmente interpretable. Nubes, sombra radar, agua permanente o información desconocida deben excluirse de la huella cuando corresponda. No tratar zonas sin datos como negativas. Las huellas de inundación deben estar dentro de huellas observadas. Los intervalos de los splits deben ser estrictamente cronológicos y cada split contener ambas clases. Tres eventos es un mínimo de software, no evidencia suficiente de generalización. Los datos de precipitación deben corresponder al intervalo y proceder de registros verificables. No introducir información posterior a la hora de emisión en un futuro modelo de pronóstico.

Fuentes candidatas, no adquiridas: Copernicus EMSR199 (https://mapping.emergency.copernicus.eu/activations/EMSR199/), INDECI (https://geosinpad.indeci.gob.pe/indeci/rest/services/SIRAIM), SENAMHI ARES (https://www.senamhi.gob.pe/ares/). Los datos 2017 pueden incluir desborde fluvial y NO pueden etiquetarse automáticamente como pluviales. Se necesita revisión de licencias, tipo de inundación, huellas y fecha real de cada evento. Sentinel-1/2 y GPM IMERG son candidatos no integrados en este prototipo. No se garantiza que los recursos contengan suficientes eventos aptos para entrenamiento.

## Simulación

Área tributaria (m²), lluvia (mm/h), duración (h), fracción de escorrentía, capacidad receptora (L/s), capacidad existente (L/s), carga de abertura (m) y pérdida efectiva de captación (fracción). Todos los valores son hipótesis hasta ser contrastados. El algoritmo compara 4 tipos × 6 cantidades por defecto, con un caso adverso de 25 puntos porcentuales adicionales de pérdida. Calcula un frente Pareto por almacenamiento máximo, almacenamiento adverso y costo relativo. No se interpreta el costo relativo como soles. Las ecuaciones y parámetros del catálogo son aproximaciones de orificio, no certificación hidráulica. No seleccionar infraestructura real basándose en este resultado.
