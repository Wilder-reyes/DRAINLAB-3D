import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";

export interface ParamsSumidero {
  tipo: "Rejilla de calzada" | "Sumidero de ventana";
  ancho: number; // m (en x, perpendicular al sardinel)
  largo: number; // m (en z, a lo largo del sardinel)
  profundidad: number; // m de la cámara
  diametro: number; // m de la tubería
  pendiente: number; // m/m
  capacidad_Ls: number;
}

type V3 = [number, number, number];
const COL = { asfalto: "#3F4652", base: "#6B7280", vereda: "#E5E7EB", sardinel: "#FACC15", concreto: "#B8B5AE", suelo: "#D6C7A8", suelo2: "#C9B48D", rejilla: "#1F2937", agua: "#3B82F6" };

/** Caja definida por sus extremos [x0,x1]×[y0,y1]×[z0,z1]. */
function Bloque({ x, y, z, color, opacity = 1 }: { x: [number, number]; y: [number, number]; z: [number, number]; color: string; opacity?: number }) {
  const size: V3 = [x[1] - x[0], y[1] - y[0], z[1] - z[0]];
  if (size.some((s) => s <= 0.0001)) return null;
  const pos: V3 = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2];
  return (
    <mesh position={pos}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.85} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  );
}

/* ── lluvia fina ──────────────────────────────────────────────── */
function Lluvia({ n = 700 }: { n?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const gotas = useMemo(() => Array.from({ length: n }, () => ({ x: -4 + Math.random() * 8, y: Math.random() * 5, z: -3 + Math.random() * 3.4, v: 5 + Math.random() * 3 })), [n]);
  const m = useMemo(() => new THREE.Matrix4(), []);
  useFrame((_, dt) => {
    if (!ref.current) return;
    for (let i = 0; i < gotas.length; i++) {
      const g = gotas[i];
      g.y -= g.v * Math.min(dt, 0.05);
      if (g.y < 0.05) g.y = 4.5 + Math.random();
      m.makeTranslation(g.x, g.y, g.z);
      ref.current.setMatrixAt(i, m);
    }
    ref.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, n]}>
      <boxGeometry args={[0.008, 0.16, 0.008]} />
      <meshBasicMaterial color="#93C5FD" transparent opacity={0.7} />
    </instancedMesh>
  );
}

/* ── flechas de flujo a lo largo de una polilínea ─────────────── */
function Flujo({ puntos, n, vel, color = COL.agua, escala = 1, animar }: { puntos: V3[]; n: number; vel: number; color?: string; escala?: number; animar: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { segs, total } = useMemo(() => {
    const segs = puntos.slice(1).map((p, i) => {
      const a = new THREE.Vector3(...puntos[i]);
      const b = new THREE.Vector3(...p);
      return { a, b, len: a.distanceTo(b), dir: b.clone().sub(a).normalize() };
    });
    return { segs, total: segs.reduce((s, x) => s + x.len, 0) };
  }, [puntos]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(escala, escala, escala), up: new THREE.Vector3(0, 1, 0) }), [escala]);
  const fase = useRef(0);
  useFrame((_, dt) => {
    if (!ref.current) return;
    if (animar) fase.current = (fase.current + dt * vel) % total;
    for (let i = 0; i < n; i++) {
      let d = (fase.current + (i / n) * total) % total;
      let k = 0;
      while (k < segs.length - 1 && d > segs[k].len) d -= segs[k++].len;
      const s = segs[k];
      tmp.p.copy(s.a).addScaledVector(s.dir, Math.min(d, s.len));
      tmp.q.setFromUnitVectors(tmp.up, s.dir);
      tmp.m.compose(tmp.p, tmp.q, tmp.s);
      ref.current.setMatrixAt(i, tmp.m);
    }
    ref.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, n]}>
      <coneGeometry args={[0.05, 0.14, 10]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} />
    </instancedMesh>
  );
}

function Etiqueta({ position, titulo, valor }: { position: V3; titulo: string; valor: string }) {
  return (
    <Html position={position} center distanceFactor={5.5} zIndexRange={[10, 0]}>
      <div className="pointer-events-none whitespace-nowrap rounded-[10px] border border-white/80 bg-white/90 px-2.5 py-1.5 text-center shadow-[0_8px_24px_-6px_rgba(16,24,40,.25)] backdrop-blur">
        <p className="text-[10px] font-medium uppercase tracking-wider text-[#5B6478]">{titulo}</p>
        <p className="font-display text-[13px] font-bold text-[#0B1220]">{valor}</p>
      </div>
    </Html>
  );
}

function Modelo({ p, animar, lluvia }: { p: ParamsSumidero; animar: boolean; lluvia: boolean }) {
  const rejilla = p.tipo === "Rejilla de calzada";
  const SX = 2.0; // cara del sardinel
  const W = 0.12; // espesor de muros
  const cx = rejilla ? SX - 0.05 - p.ancho / 2 : SX + 0.15 + p.ancho / 2 + 0.05;
  const x0 = cx - p.ancho / 2;
  const x1 = cx + p.ancho / 2;
  const z0 = -p.largo;
  const yTop = -0.25;
  const yFondo = yTop - p.profundidad;
  const yTubo = yFondo + p.diametro / 2 + 0.05;
  const xCol = -3.2;
  const XS = -2.6; // límite del corte de terreno (deja ver el colector)
  const zt = 0.06; // la tubería corre pegada a la cara de corte
  const caida = (x0 - W - xCol) * p.pendiente;
  const largoTubo = x0 - W - xCol;
  const angTubo = Math.atan(p.pendiente);
  const barras = rejilla ? Math.round(p.largo / 0.09) : 0;

  return (
    <group>
      {/* suelo en corte (rodea la cámara) */}
      <Bloque x={[XS, x0 - W]} y={[-2.6, yTop]} z={[-3, 0]} color={COL.suelo} />
      <Bloque x={[x1 + W, 4]} y={[-2.6, rejilla ? yTop : -0.25]} z={[-3, 0]} color={COL.suelo} />
      <Bloque x={[x0 - W, x1 + W]} y={[-2.6, yFondo - W]} z={[-3, 0]} color={COL.suelo2} />
      <Bloque x={[x0 - W, x1 + W]} y={[yFondo - W, yTop]} z={[-3, z0 - W]} color={COL.suelo} />

      {/* cámara de concreto (sin muro frontal: corte) */}
      <Bloque x={[x0 - W, x0]} y={[yFondo - W, yTop]} z={[z0 - W, 0]} color={COL.concreto} />
      <Bloque x={[x1, x1 + W]} y={[yFondo - W, yTop]} z={[z0 - W, 0]} color={COL.concreto} />
      <Bloque x={[x0, x1]} y={[yFondo - W, yFondo]} z={[z0 - W, 0]} color={COL.concreto} />
      <Bloque x={[x0, x1]} y={[yFondo, yTop]} z={[z0 - W, z0]} color={COL.concreto} />
      {/* lámina de agua en el fondo */}
      <Bloque x={[x0, x1]} y={[yFondo, yFondo + 0.08]} z={[z0, 0]} color={COL.agua} opacity={0.55} />

      {/* calzada (con hueco para la rejilla) */}
      {rejilla ? (
        <>
          <Bloque x={[XS, x0]} y={[yTop, 0]} z={[-3, 0]} color={COL.asfalto} />
          <Bloque x={[x1, SX]} y={[yTop, 0]} z={[-3, 0]} color={COL.asfalto} />
          <Bloque x={[x0, x1]} y={[yTop, 0]} z={[-3, z0]} color={COL.asfalto} />
          {/* rejilla */}
          <Bloque x={[x0, x1]} y={[-0.03, -0.01]} z={[z0, 0]} color={COL.rejilla} opacity={0.35} />
          {Array.from({ length: barras }, (_, i) => (
            <Bloque key={i} x={[x0, x1]} y={[-0.04, 0]} z={[z0 + (i + 0.3) * (p.largo / barras), z0 + (i + 0.65) * (p.largo / barras)]} color={COL.rejilla} />
          ))}
        </>
      ) : (
        <Bloque x={[XS, SX]} y={[yTop, 0]} z={[-3, 0]} color={COL.asfalto} />
      )}
      {/* línea de borde de calzada */}
      <Bloque x={[-1.2, -1.05]} y={[0, 0.005]} z={[-3, 0]} color="#F8FAFC" />

      {/* sardinel amarillo y vereda */}
      <Bloque x={[SX, SX + 0.15]} y={[yTop, 0.18]} z={[-3, rejilla ? 0 : z0]} color={COL.sardinel} />
      {!rejilla && (
        <>
          <Bloque x={[SX, SX + 0.15]} y={[0.13, 0.18]} z={[z0, 0]} color={COL.sardinel} />
          <Bloque x={[SX + 0.02, SX + 0.15]} y={[yTop, 0.13]} z={[z0, 0]} color="#111827" opacity={0.85} />
        </>
      )}
      <Bloque x={[SX + 0.15, 4]} y={[yTop, 0.15]} z={[-3, rejilla ? 0 : z0 - W]} color={COL.vereda} />
      {!rejilla && <Bloque x={[x1 + W, 4]} y={[yTop, 0.15]} z={[z0 - W, 0]} color={COL.vereda} />}
      {!rejilla && <Bloque x={[SX + 0.15, x1 + W]} y={[yTop + 0.25, 0.15]} z={[z0 - W, 0]} color={COL.vereda} opacity={0.35} />}

      {/* tubería de conexión (vidrio) */}
      <mesh position={[(x0 - W + xCol) / 2, yTubo - caida / 2, zt]} rotation={[0, 0, Math.PI / 2 - angTubo]}>
        <cylinderGeometry args={[p.diametro / 2, p.diametro / 2, largoTubo, 28, 1, true]} />
        <meshStandardMaterial color="#94A3B8" transparent opacity={0.45} side={THREE.DoubleSide} />
      </mesh>
      {/* colector (zanja abierta) */}
      <mesh position={[xCol, yTubo - caida - 0.2, -1.4]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.5, 0.5, 3.2, 36, 1, true]} />
        <meshStandardMaterial color="#9CA3AF" side={THREE.DoubleSide} transparent opacity={0.4} />
      </mesh>
      <Bloque x={[xCol - 0.7, XS]} y={[-2.6, yTubo - caida - 0.72]} z={[-3, 0]} color={COL.suelo2} />

      {/* agua */}
      <Flujo animar={animar} n={8} vel={0.9} escala={0.9} puntos={[[XS + 0.2, 0.03, -p.largo / 2], [x0 - 0.05, 0.03, -p.largo / 2]]} />
      <Flujo animar={animar} n={6} vel={0.8} escala={0.9} puntos={[[-2.5, 0.03, -2.4], [rejilla ? x0 : SX - 0.1, 0.03, -p.largo / 2 - 0.3]]} />
      <Flujo animar={animar} n={5} vel={0.7} puntos={[[cx, -0.05, -p.largo / 2], [cx, yFondo + 0.15, -p.largo / 2], [x0, yTubo, zt]]} />
      <Flujo animar={animar} n={10} vel={0.9} puntos={[[x0 - W, yTubo, zt], [xCol + 0.3, yTubo - caida, zt]]} />
      <Flujo animar={animar} n={7} vel={0.6} puntos={[[xCol, yTubo - caida - 0.2, 0.1], [xCol, yTubo - caida - 0.2, -2.9]]} />
      {lluvia && <Lluvia />}

      <Etiqueta position={[cx, 0.75, -p.largo / 2]} titulo="Tipo" valor={`${p.tipo} · ${rejilla ? `${fmtM(p.largo)} × ${fmtM(p.ancho)} m` : `L ${fmtM(p.largo)} m`}`} />
      <Etiqueta position={[cx + 0.95, yFondo + 0.1, 0.3]} titulo="Capacidad" valor={`${p.capacidad_Ls} L/s`} />
      <Etiqueta position={[x0 - 0.9, yTubo + 0.42, 0.3]} titulo="Tubería" valor={`Ø ${Math.round(p.diametro * 1000)} mm`} />
      <Etiqueta position={[x0 - 2.3, yTubo - caida - 0.5, 0.3]} titulo="Pendiente" valor={`${(p.pendiente * 100).toFixed(1).replace(".", ",")} %`} />
      <Etiqueta position={[xCol - 0.2, yTubo - caida - 0.35, 0.55]} titulo="Colector" valor="Ø 1 000 mm" />
    </group>
  );
}

const fmtM = (n: number) => n.toFixed(2).replace(".", ",");

export default function Escena({ params, animar, lluvia }: { params: ParamsSumidero; animar: boolean; lluvia: boolean }) {
  return (
    <Canvas camera={{ position: [4.6, 3.3, 7.6], fov: 40 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }} frameloop={animar ? "always" : "demand"}>
      <hemisphereLight args={["#ffffff", "#CBD5E1", 0.9]} />
      <directionalLight position={[4, 8, 5]} intensity={1.3} />
      <directionalLight position={[-5, 3, 4]} intensity={0.35} />
      <group position={[0.3, 0.5, 1.2]}>
        <Modelo p={params} animar={animar} lluvia={lluvia} />
      </group>
      <OrbitControls enableDamping autoRotate={animar} autoRotateSpeed={0.35} minPolarAngle={0.25} maxPolarAngle={1.45} minDistance={3.5} maxDistance={13} target={[-0.4, -0.3, 0]} />
    </Canvas>
  );
}
