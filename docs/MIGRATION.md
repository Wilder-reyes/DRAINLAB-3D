# Migración al repositorio DRAINLAB-3D

- Se recuperaron los 16 archivos del prototipo local y se verificó igualdad de los 16 SHA de blobs Git con los originales antes de crear el commit 51ea7c997b5b765196a0a2fcdb002ec735f7f593.
- Se repitió `python -m pytest -q`: 17 passed in 2.29s; `node --check static/app.js`: correcto. Pruebas locales sobre código idéntico al commit, no ejecución de CI remota. El entrenamiento de prueba usa datos sintéticos solo para verificar el software.
- Nuevo intento de `python data_pipeline.py acquire`: error DNS en copernicus-dem-30m.s3.amazonaws.com. Descarga auxiliar tampoco disponible. No se obtuvo DEM real ni se entrenó el modelo territorial.
- Fuente del DSM: https://registry.opendata.aws/copernicus-dem/ (superficie, no terreno desnudo). No se distribuyeron datos ni modelos de terceros.
- Se conserva main con el commit inicial y se trabaja en develop. No se ha desplegado una aplicación pública ni se han contratado servicios.

Pendientes de validación: DEM real; huellas pluviales observadas y datos meteorológicos concordantes de eventos independientes; calibración y validación espacial; simulación hidráulica 1D/2D y capacidad de descarga verificada. Las estimaciones del laboratorio siguen siendo escenarios condicionados, no recomendaciones constructivas.
