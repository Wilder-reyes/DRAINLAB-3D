import type { StyleSpecification } from "maplibre-gl";
import { MAPTILER_KEY } from "@/lib/config";

/** Estilo satelital + edificios vectoriales (OpenFreeMap, sin clave) para la vista 3D. */
export function estiloSatelital(): StyleSpecification {
  const sat = MAPTILER_KEY
    ? {
        tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`],
        attribution: '<a href="https://www.maptiler.com/copyright/" target="_blank">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>',
        maxzoom: 18,
      }
    : {
        tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
        attribution: "Imágenes © Esri, Maxar, Earthstar Geographics",
        maxzoom: 18,
      };
  return {
    version: 8,
    sources: {
      sat: { type: "raster", tileSize: 256, ...sat },
      omt: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: "© OpenFreeMap © OpenMapTiles © OpenStreetMap" },
    },
    layers: [
      { id: "fondo", type: "background", paint: { "background-color": "#E8EDF5" } },
      { id: "satelite", type: "raster", source: "sat", paint: { "raster-saturation": -0.25, "raster-contrast": -0.05, "raster-brightness-min": 0.08 } },
      {
        id: "edificios",
        type: "fill-extrusion",
        source: "omt",
        "source-layer": "building",
        minzoom: 13,
        layout: { visibility: "none" },
        paint: {
          "fill-extrusion-color": ["interpolate",["linear"],["coalesce",["to-number",["get","render_height"]],6],3,"#d9d4c7",10,"#e8e5dc",35,"#c6d2d9",80,"#a7bbc7"],
          "fill-extrusion-height": ["max",2,["min",250,["case",[">",["to-number",["get","render_height"],0],0],["to-number",["get","render_height"],6],[">",["to-number",["get","height"],0],0],["to-number",["get","height"],6],[">",["to-number",["get","building:levels"],0],0],["*",3,["to-number",["get","building:levels"],2]],6]]],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 1, "fill-extrusion-vertical-gradient": true,
        },
      },
    ],
  };
}
