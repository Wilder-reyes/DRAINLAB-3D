import "./maplibreSetup";
import { useEffect, useMemo, useRef, useState } from "react";
import Map, { NavigationControl, ScaleControl, useControl, type MapRef, type ViewState } from "react-map-gl/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { GridCellLayer, IconLayer, LineLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import type { Layer, PickingInfo } from "@deck.gl/core";
import { useApp } from "@/lib/store";
import { useHidrograma, useSectores, useSumideros } from "@/lib/queries";
import { CELDA_M, CENTRO, mallaDe, profundidadesPorSector, UMBRAL_VISIBLE, type Celda } from "@/lib/flood";
import { colorProfundidad, ESCALA, claseProfundidad } from "@/theme/risk";
import { PIURA, REGION, isMockMode } from "@/lib/config";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { fmt } from "@/lib/utils";
import type { Accion, SumideroProps } from "@/lib/types";
import { estiloSatelital } from "./mapStyle";
import { iconoExistente, iconoPropuesto } from "./icons";
import { clamp01, easeOut, easeOutBounce, useReloj } from "./anim";
import { centroide } from "./geo";
import { COLECTORES, puntoMasCercano } from "./colectores";

function DeckOverlay(props: { layers: Layer[]; getTooltip?: (i: PickingInfo) => unknown; onClick?: (i: PickingInfo) => void }) {
  const overlay = useControl<MapboxOverlay>(() => new MapboxOverlay({ interleaved: false }));
  overlay.setProps(props as never);
  return null;
}

const RIO_PIURA: [number, number] = [-80.6213, -5.2025];

export interface MapCanvasProps {
  /** escenario que define la mancha */
  escenarioId: string | null;
  /** si se da, la mancha transita de escenarioId → hacia este (modo "después") */
  hacia?: string | null;
  transicionTs?: number;
  /** pines propuestos: desde la recomendación o desde los sumideros del escenario */
  propuestos?: "rec" | "escenario" | "ninguno";
  conexiones?: boolean;
  caidaTs?: number;
  florecerTs?: number;
  entrada?: boolean;
  onEntradaFin?: () => void;
  escucharFly?: boolean;
  viewState?: ViewState;
  onMove?: (v: ViewState) => void;
  etiquetas?: boolean;
  usarTormenta?: boolean;
  interactivo?: boolean;
  controles?: boolean;
  children?: React.ReactNode;
}

const DUR_FLORECER = 1500;
const DIST_MAX = 5200;

export function MapCanvas({
  escenarioId,
  hacia,
  transicionTs = 0,
  propuestos = "ninguno",
  conexiones = false,
  caidaTs = 0,
  florecerTs = 0,
  entrada = false,
  onEntradaFin,
  escucharFly = false,
  viewState,
  onMove,
  etiquetas = true,
  usarTormenta = false,
  interactivo = true,
  controles = true,
  children,
}: MapCanvasProps) {
  const mapRef = useRef<MapRef>(null);
  const reduced = usePrefersReducedMotion();
  const modoLigero = useApp((s) => s.modoLigero);
  const mapa3D = useApp((s) => s.mapa3D);
  const fly = useApp((s) => s.fly);
  const rec = useApp((s) => s.rec);
  const rebote = useApp((s) => s.rebote);
  const horaTormenta = useApp((s) => s.horaTormenta);
  const { data: geoA } = useSectores(escenarioId);
  const { data: geoB } = useSectores(hacia ?? null);
  const { data: sums } = useSumideros(hacia ?? escenarioId);
  const { data: hidro } = useHidrograma(usarTormenta ? escenarioId : null);
  const estilo = useMemo(estiloSatelital, []);
  const [cargado, setCargado] = useState(false);

  /* reloj de animaciones */
  const anim = !reduced && !modoLigero;
  const hasta = Math.max(
    florecerTs + DUR_FLORECER + 200,
    transicionTs + 1400,
    caidaTs + 2600,
    (rebote?.ts ?? 0) + 1000,
  );
  const now = useReloj(hasta, anim);

  /* malla y profundidades */
  const malla = useMemo(() => (geoA ? mallaDe(geoA) : []), [geoA]);
  const profA = useMemo(() => profundidadesPorSector(geoA), [geoA]);
  const profB = useMemo(() => profundidadesPorSector(geoB), [geoB]);

  const factorTormenta = useMemo(() => {
    if (!isMockMode() || !usarTormenta || horaTormenta === null || !hidro?.length) return 1;
    const max = Math.max(...hidro.map((h) => h.caudal_m3s)) || 1;
    const i = Math.min(hidro.length - 1, Math.round(horaTormenta / 0.25));
    return Math.min(1, (hidro[i].caudal_m3s / max) * 1.05);
  }, [usarTormenta, horaTormenta, hidro]);

  const mezcla = hacia && geoB ? (anim ? easeOut(clamp01((now - transicionTs) / 1200)) : 1) : 0;
  const datos = useMemo(() => {
    return malla.filter((c) => {
      const a = (profA.get(c.sec) ?? 0) * c.s;
      const b = hacia && geoB ? (profB.get(c.sec) ?? 0) * c.s : 0;
      return Math.max(a, b) >= UMBRAL_VISIBLE;
    });
  }, [malla, profA, profB, hacia, geoB]);

  const tFlor = anim && florecerTs ? clamp01((now - florecerTs) / DUR_FLORECER) : 1;
  const frente = tFlor * DIST_MAX;

  const prof = (c: Celda) => {
    const a = (profA.get(c.sec) ?? 0) * c.s;
    const d = hacia && geoB ? a + ((profB.get(c.sec) ?? 0) * c.s - a) * mezcla : a;
    return d * factorTormenta;
  };

  /* pines */
  const existentes = useMemo(() => (sums?.features ?? []).filter((f) => f.properties.estado !== "PROPUESTO"), [sums]);
  const pinesPropuestos = useMemo(() => {
    if (propuestos === "escenario") return (sums?.features ?? []).filter((f) => f.properties.estado === "PROPUESTO").map((f) => ({ id: f.properties.id, p: f.geometry.coordinates as [number, number], accionId: f.properties.id.split("-")[1] }));
    if (propuestos === "rec" && rec)
      return rec.acciones
        .filter((a: Accion) => a.tipo === "CONSTRUIR")
        .flatMap((a) =>
          Array.from({ length: a.cantidad ?? 1 }, (_, i) => ({
            id: `${a.id}-${i}`,
            accionId: a.id,
            p: [a.ubicacion[0] + (i - ((a.cantidad ?? 1) - 1) / 2) * 0.00045, a.ubicacion[1] + (i % 2) * 0.0003] as [number, number],
          })),
        );
    return [];
  }, [propuestos, sums, rec]);

  const offsetRebote = (id: string): [number, number] => {
    if (!rebote || !anim || (rebote.id !== id && !id.startsWith(`${rebote.id}-`))) return [0, 0];
    const t = clamp01((now - rebote.ts) / 900);
    return [0, -Math.abs(Math.sin(t * Math.PI * 3)) * 22 * (1 - t)];
  };
  const caida = (i: number) => (anim && caidaTs ? clamp01((now - caidaTs - 250 - i * 110) / 650) : 1);

  /* entrada: región → Piura */
  useEffect(() => {
    if (!cargado || !entrada) return;
    const m = mapRef.current;
    if (!m) return;
    const t = setTimeout(
      () => {
        if (reduced) m.jumpTo({ center: [PIURA.lon, PIURA.lat], zoom: PIURA.zoom });
        else m.flyTo({ center: [PIURA.lon, PIURA.lat], zoom: PIURA.zoom, duration: 2000, essential: true, curve: 1.3 });
        setTimeout(() => onEntradaFin?.(), reduced ? 0 : 2050);
      },
      reduced ? 0 : 250,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargado]);

  /* 2D / 3D */
  useEffect(() => {
    const m = mapRef.current?.getMap();
    if (!m || !cargado) return;
    if (m.getLayer("edificios")) m.setLayoutProperty("edificios", "visibility", mapa3D ? "visible" : "none");
    if (!viewState) m.easeTo({ pitch: mapa3D ? 55 : 0, bearing: mapa3D ? -12 : 0, duration: reduced ? 0 : 900 });
  }, [mapa3D, cargado, reduced, viewState]);

  /* vuelos solicitados */
  useEffect(() => {
    if (!escucharFly || !fly || !mapRef.current) return;
    mapRef.current.flyTo({ center: [fly.lon, fly.lat], zoom: fly.zoom ?? 16, duration: reduced ? 0 : 1300, essential: true });
  }, [fly, escucharFly, reduced]);

  /* capas */
  const layers: Layer[] = [];
  if (datos.length) {
    layers.push(
      new GridCellLayer<Celda>({
        id: "mancha",
        data: datos,
        cellSize: isMockMode() ? CELDA_M : 30,
        coverage: 0.96,
        extruded: mapa3D,
        getPosition: (c) => c.p,
        getElevation: (c) => prof(c) * 45,
        getFillColor: (c) => {
          const d = prof(c);
          if (d < UMBRAL_VISIBLE) return [0, 0, 0, 0];
          const lp = tFlor >= 1 ? 1 : clamp01((frente - c.dist) / 650);
          if (lp <= 0) return [0, 0, 0, 0];
          const col = colorProfundidad(d * (0.25 + 0.75 * lp));
          const alpha = d < 0.05 ? 90 : 191; // gris translúcido para < 0,05 m · 0,75 resto
          return [col[0], col[1], col[2], Math.round(alpha * Math.min(1, lp * 2.5))];
        },
        updateTriggers: { getFillColor: [now, mezcla, factorTormenta, tFlor, profA, profB], getElevation: [mezcla, factorTormenta, profA, profB] },
        material: { ambient: 0.6, diffuse: 0.5, shininess: 20 },
        pickable: interactivo,
      }) as unknown as Layer,
    );
  }

  if (conexiones && isMockMode()) {
    layers.push(
      new PathLayer({
        id: "colectores",
        data: COLECTORES,
        getPath: (d: { path: [number, number][] }) => d.path,
        getColor: [30, 64, 175, 200],
        getWidth: 5,
        widthUnits: "pixels",
        capRounded: true,
        jointRounded: true,
      }) as unknown as Layer,
      new LineLayer({
        id: "conexiones",
        data: pinesPropuestos.map((p, i) => ({ ...p, i, q: puntoMasCercano(p.p) })),
        getSourcePosition: (d: { p: [number, number] }) => d.p,
        getTargetPosition: (d: { q: [number, number] }) => d.q,
        getColor: (d: { i: number }) => [22, 163, 74, Math.round(230 * caida(d.i))],
        getWidth: 3,
        updateTriggers: { getColor: [now] },
      }) as unknown as Layer,
    );
  }

  if (florecerTs && anim && tFlor < 1) {
    layers.push(
      new ScatterplotLayer({
        id: "onda",
        data: [CENTRO],
        getPosition: (d: [number, number]) => d,
        getRadius: frente * 1.08,
        radiusUnits: "meters",
        stroked: true,
        filled: true,
        getFillColor: [37, 99, 235, Math.round(46 * (1 - tFlor))],
        getLineColor: [6, 182, 212, Math.round(220 * (1 - tFlor))],
        getLineWidth: 3,
        lineWidthUnits: "pixels",
        updateTriggers: { getRadius: [now], getFillColor: [now], getLineColor: [now] },
      }) as unknown as Layer,
    );
  }

  if (etiquetas) {
    const labels: { t: string; p: [number, number]; rio?: boolean }[] = (geoA?.features ?? []).filter(f=>!f.properties.id.startsWith("CELL-")).map((f) => ({ t: f.properties.nombre, p: centroide(f.geometry.coordinates[0]) }));
    labels.push({ t: "Río Piura", p: RIO_PIURA, rio: true });
    layers.push(
      new TextLayer({
        id: "etiquetas",
        data: labels,
        getPosition: (d: { p: [number, number] }) => d.p,
        getText: (d: { t: string }) => d.t,
        getSize: (d: { rio?: boolean }) => (d.rio ? 13 : 11),
        getColor: (d: { rio?: boolean }) => (d.rio ? [29, 78, 216, 255] : [11, 18, 32, 235]),
        fontFamily: "Inter Variable, Inter, sans-serif",
        fontWeight: 600,
        background: true,
        getBackgroundColor: [255, 255, 255, 215],
        backgroundPadding: [6, 3, 6, 3],
        getPixelOffset: [0, -18],
        characterSet: "auto",
        sizeMinPixels: 10,
      }) as unknown as Layer,
    );
  }

  layers.push(
    new IconLayer({
      id: "existentes",
      data: existentes,
      getPosition: (f: { geometry: { coordinates: number[] } }) => f.geometry.coordinates as [number, number],
      getIcon: (f: { properties: SumideroProps }) => iconoExistente(f.properties.obstruccion),
      getSize: 26,
      getPixelOffset: (f: { properties: SumideroProps }) => offsetRebote(f.properties.id),
      updateTriggers: { getPixelOffset: [now, rebote?.ts] },
      pickable: interactivo,
    }) as unknown as Layer,
    new IconLayer({
      id: "propuestos",
      data: pinesPropuestos.map((p, i) => ({ ...p, i })),
      getPosition: (d: { p: [number, number] }) => d.p,
      getIcon: () => iconoPropuesto(),
      getSize: 40,
      getColor: (d: { i: number }) => [255, 255, 255, caida(d.i) > 0 ? 255 : 0],
      getPixelOffset: (d: { i: number; accionId: string; id: string }) => {
        const k = caida(d.i);
        const r = offsetRebote(d.accionId);
        return [0, -(1 - easeOutBounce(k)) * 80 + r[1]];
      },
      updateTriggers: { getPixelOffset: [now, rebote?.ts], getColor: [now] },
      pickable: interactivo,
    }) as unknown as Layer,
  );

  const getTooltip = ({ object, layer }: PickingInfo) => {
    if (!object || !layer) return null;
    const box = (html: string) => ({
      html,
      style: { background: "rgba(255,255,255,.96)", color: "#0B1220", borderRadius: "10px", padding: "8px 10px", fontSize: "12px", fontFamily: "Inter Variable, sans-serif", boxShadow: "0 12px 32px -8px rgba(16,24,40,.25)", border: "1px solid #E5E9F2" },
    });
    if (layer.id === "mancha") {
      const d = prof(object as Celda);
      const e = ESCALA[claseProfundidad(d)];
      return box(`<b>${fmt(d, 2)} m</b> · <span style="color:${e.hex === "#FDE047" ? "#854D0E" : e.hex}">${e.label}</span>`);
    }
    if (layer.id === "existentes") {
      const p = (object as { properties: SumideroProps }).properties;
      return box(`<b>${p.id}</b> · ${p.tipo}<br/>Obstrucción ${Math.round(p.obstruccion * 100)} % · ${fmt(p.capacidadEfectiva_m3s * 1000, 0)} de ${fmt(p.capacidadTeorica_m3s * 1000, 0)} L/s`);
    }
    if (layer.id === "propuestos") return box(`<b>Sumidero propuesto</b><br/>Rejilla de calzada · nuevo`);
    return null;
  };

  return (
    <Map
      ref={mapRef}
      mapStyle={estilo}
      initialViewState={viewState ? undefined : entrada ? { longitude: REGION.lon, latitude: REGION.lat, zoom: REGION.zoom } : { longitude: PIURA.lon, latitude: PIURA.lat, zoom: PIURA.zoom, pitch: mapa3D ? 55 : 0 }}
      {...(viewState ? { ...viewState, onMove: (e: { viewState: ViewState }) => onMove?.(e.viewState) } : {})}
      onLoad={() => setCargado(true)}
      attributionControl={{ compact: true }}
      maxPitch={70}
      style={{ position: "absolute", inset: 0 }}
      interactive={interactivo}
    >
      <DeckOverlay layers={layers} getTooltip={getTooltip as never} />
      {controles && (
        <>
          <NavigationControl position="top-right" visualizePitch />
          <ScaleControl position="bottom-right" unit="metric" maxWidth={110} />
        </>
      )}
      {children}
    </Map>
  );
}
