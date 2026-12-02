# DRAINLAB 3D — prototipo integrado de investigación

Predicción geoespacial de inundaciones pluviales y cribado de alternativas de captación en Piura, Perú. No requiere planos. No es un sistema de alerta, ni un diseño constructivo, ni un gemelo digital calibrado.

## Ejecutar localmente (Python 3.11–3.13)

Windows PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Linux/macOS: usa `python3 -m venv .venv`, y sustituye `.\.venv\Scripts\python.exe` por `.venv/bin/python`.

Abre http://127.0.0.1:8000. La API documentada está en /docs. El laboratorio de escenarios opera sin red ni datos de Piura: introduce explícitamente una capacidad hipotética de descarga y compara alternativas. Los valores iniciales son hipótesis, no mediciones. No se muestra mapa de riesgo ficticio.

## Obtener elevación de Piura

En el mismo entorno virtual ejecuta `python data_pipeline.py acquire`. Descarga una tesela pública GLO-30 de Copernicus, registra hashes y procedencia, y reproyecta a UTM 17S (30 m), recortando el ámbito -80.72,-5.26,-80.57,-5.12. La extensión es rectangular de estudio, no el límite administrativo. El producto es DSM, no DTM de detalle.

También se admite un GeoTIFF autorizado: `python data_pipeline.py import-dem ruta.tif --source 'URL o fuente' --license 'licencia y atribución'`. No usar datos de origen desconocido. Reinicia la aplicación si cambias archivos mientras la estás ejecutando.

## Entrenar con inundaciones observadas

Requiere al menos tres eventos pluviales independientes con huella observada y polígonos de agua, meteorología compatible y permisos verificados. La aplicación se niega a predecir si no existe un modelo compatible. No se ha entregado un modelo entrenado con datos reales.

Consulta `docs/DATA_CONTRACT.md` para el formato. Crea un manifiesto `events.json` y ejecuta `python data_pipeline.py train ruta/events.json`. Se comparan regresión logística, Random Forest y XGBoost; se selecciona por PR-AUC de validación y se evalúa en test cronológicamente posterior, contra climatología. La salida es una puntuación no calibrada. Se registra el informe y el hash de los modelos. No cargar modelos joblib de terceros: la deserialización puede ejecutar código.

## Componentes

- `data_pipeline.py`: adquisición DSM, importación, auditoría de origen e integridad, rasterización de huellas observadas, entrenamiento y evaluación.
- `engine.py`: depresiones por priority flood, acumulación D8 sobre descensos estrictos, escenarios de balance volumétrico, capacidad hipotética de captación y selección Pareto de alternativas.
- `app.py`: API FastAPI, pronóstico Open-Meteo de uso no comercial, capas de terreno y predicción, evaluación de alternativas y validaciones de entrada.
- `static/`: interfaz sin dependencias CDN; raster 2D y relieve axonométrico conceptual basado en DSM cuando está disponible, candidatos de depresión y comparación de curvas de almacenamiento.
- `tests/`: pruebas de unidades e integración con fixtures sintéticos temporales; no evidencia territorial.

## Alcance y límites

El balance de agua es de un único volumen de control con lluvia y capacidades constantes; no simula flujo 2D, remanso, red SWMM, interacciones de múltiples cuencas ni evacuación real. Los tipos de sumidero tienen aberturas y costos relativos supuestos para comparar configuraciones; no son rendimientos certificados por tipo. Las ubicaciones candidatas son depresiones del DSM, no puntos exactos de instalación. La evaluación de alternativas no está conectada a una cuenca delineada automáticamente: área tributaria y descarga deben proporcionarse como hipótesis. No hay datos suficientes para predecir bloqueos reales. No se implementó mapa base satelital, acoplamiento SWMM, calibración, inferencia a futuro validada, actualización meteorológica automática ni costos de obra reales. El pronóstico se consulta manualmente y requiere conexión. No se ha desplegado públicamente.

Ver `docs/REVIEW.md` para evidencia y bloqueos.

## Laboratorio territorial con topografía real

Tras importar un DSM, visita http://127.0.0.1:8000/territorio. Selecciona una depresión del raster y compara las configuraciones de sumideros bajo una capacidad receptora explícitamente hipotética. Exporta la geometría en GeoJSON o el escenario en JSON. El balance calcula almacenamiento y rebose, no flujo 2D. Consulta `docs/TERRITORY_REPORT.md` para los resultados reales del procesamiento de Piura y límites científicos. No se incluye el original ni se publican automáticamente datos/modelos en GitHub.

## Evidencia histórica (2017–2023)

`/historia` muestra las inundaciones cartografiadas, las áreas no observadas/excluidas y las series de lluvia diaria. Para reproducir los resultados consulta `docs/HISTORICAL_REPORT.md`. Los resultados de transferencia de los tres modelos son insuficientes; el sistema no los utiliza como predicción pluvial. Los datos originales y productos derivados se mantienen fuera de Git.
