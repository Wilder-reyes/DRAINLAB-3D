/* Ilustraciones isométricas propias (SVG dibujado a mano para DRAINLAB). */

const Calzada = () => (
  <>
    <path d="M8 46 L48 26 L88 46 L48 66 Z" fill="#CBD5E1" />
    <path d="M8 46 L48 66 L48 71 L8 51 Z" fill="#94A3B8" />
    <path d="M88 46 L48 66 L48 71 L88 51 Z" fill="#A8B4C6" />
    <path d="M22 39 L62 59" stroke="#fff" strokeWidth="1.2" strokeDasharray="4 4" opacity=".7" />
  </>
);

export function IsoRejilla({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 80" className={className} aria-hidden>
      <Calzada />
      <path d="M38 41 L54 33 L66 39 L50 47 Z" fill="#334155" />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${41 + i * 3.2} ${42.5 - i * 1.6} L${53 + i * 3.2} ${48.5 - i * 1.6}`} stroke="#E2E8F0" strokeWidth="1.3" />
      ))}
      <path d="M30 30 q4 -6 8 0 q-4 4 -8 0z" fill="#3B82F6" opacity=".85" />
      <path d="M34 36 L44 41" stroke="#06B6D4" strokeWidth="2" strokeLinecap="round" markerEnd="url(#f)" />
    </svg>
  );
}

export function IsoLateral({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 80" className={className} aria-hidden>
      <Calzada />
      <path d="M48 26 L88 46 L88 40 L48 20 Z" fill="#FACC15" />
      <path d="M48 20 L88 40 L92 38 L52 18 Z" fill="#FDE68A" />
      <path d="M62 33 L76 40 L76 44 L62 37 Z" fill="#1E293B" />
      <path d="M60 46 L70 41" stroke="#06B6D4" strokeWidth="2" strokeLinecap="round" />
      <path d="M52 50 L62 45" stroke="#06B6D4" strokeWidth="2" strokeLinecap="round" opacity=".6" />
    </svg>
  );
}

export function IsoMixto({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 80" className={className} aria-hidden>
      <Calzada />
      <path d="M48 26 L88 46 L88 40 L48 20 Z" fill="#FACC15" />
      <path d="M48 20 L88 40 L92 38 L52 18 Z" fill="#FDE68A" />
      <path d="M64 34 L74 39 L74 43 L64 38 Z" fill="#1E293B" />
      <path d="M56 41 L68 35 L76 39 L64 45 Z" fill="#334155" />
      {[0, 1, 2].map((i) => (
        <path key={i} d={`M${59 + i * 3} ${41 - i * 1.5} L${67 + i * 3} ${45 - i * 1.5}`} stroke="#E2E8F0" strokeWidth="1.2" />
      ))}
      <path d="M44 50 L56 44" stroke="#06B6D4" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Silueta estilizada de la región Piura (trazo simplificado propio, no cartográfico). */
export function SiluetaPiura({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 90" className={className} aria-hidden>
      <defs>
        <linearGradient id="sp" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563EB" stopOpacity=".22" />
          <stop offset="1" stopColor="#06B6D4" stopOpacity=".12" />
        </linearGradient>
      </defs>
      <path
        d="M14 22 L30 12 L46 16 L60 8 L78 14 L92 10 L104 24 L100 38 L108 52 L96 64 L88 80 L70 82 L58 74 L42 78 L32 68 L20 66 L10 52 L16 40 Z"
        fill="url(#sp)"
        stroke="#2563EB"
        strokeOpacity=".5"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="40" cy="48" r="3.5" fill="#2563EB" />
      <circle cx="40" cy="48" r="8" fill="#2563EB" opacity=".15" />
    </svg>
  );
}
