# DRAINLAB 3D — frontend nativo

Código consolidado de v0.73, con revisión v0.80. Instalar con `npm ci`; ejecutar `npm test`, `npm run build`. Node 24 o superior. `npm run dev` para desarrollo. Las llamadas a `/api/` se reenvían al backend según `vercel.json`. No se necesita aplicar parches acumulativos. Los archivos históricos y pesos del modelo se preservan en la rama anterior.

## Contratos
- La selección local debe ser un polígono cartográfico o dibujado, no un rectángulo inventado. El dominio numérico y el perímetro evaluado son distintos.
- Máscara binaria del servidor: `uint8_row_major`, misma forma y conteo que las métricas ROI. Los resultados antiguos pueden reconstruir una máscara aproximada y se etiquetan como tal.
- El mapa y los indicadores usan el mismo perímetro por defecto. Mostrar entorno no cambia las métricas de evaluación.
- Prioridad por profundidad máxima de toda la serie; no equivale a una alerta oficial.
- Histórico observado, pronóstico y retrospectivo archivado se distinguen. Métricas del benchmark sintético no son precisión empírica.
- Las pruebas unitarias emplean fixtures explícitos. Las pruebas en navegador consultan el servicio real y guardan evidencia.

## Limitaciones
La disponibilidad y precisión cartográfica dependen de las fuentes externas. La delimitación por ejes viales es aproximada; el distrito se usa como respaldo identificado, no como barrio inventado. La revisión de interfaz no constituye una nueva validación hidrológica ni de IA.

## Catálogo persistente (v0.87)

La copia original de 69 archivos GeoJSON se conserva en `../catalog-snapshot/piura`, con 74 límites administrativos y 2.369 polígonos OSM. `npm run catalog` verifica SHA-256 y tamaños de todos los archivos y construye el índice; `npm run build` lo ejecuta automáticamente. No requiere consulta a Overpass, INDECI ni descarga nacional de Geofabrik para compilar. El cambio de snapshot es una operación explícita y revisable. No confundir un polígono candidato con una simulación aprobada: el servidor prevalida centros de celda y dominio antes de ejecutar. Las capas COFOPRI no se redistribuyen sin licencia confirmada; no incluye catastro completo.
