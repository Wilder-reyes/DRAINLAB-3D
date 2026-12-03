/* MapLibre 6 carga su worker desde un archivo aparte; Vite debe emitirlo y registrarlo. */
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);
