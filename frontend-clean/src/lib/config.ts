const env = import.meta.env;

export const API_URL = (env.VITE_API_URL ?? "").replace(/\/$/, "");
export const MAPTILER_KEY = env.VITE_MAPTILER_KEY ?? "";
export const ENV_USE_MOCKS = String(env.VITE_USE_MOCKS ?? "false").toLowerCase() === "true";

const DEMO_KEY = "drainlab:modo-demo";

/** El modo demo puede forzarse en tiempo de ejecución ("Usar modo demo") y persiste. */
export function isMockMode() {
  if (ENV_USE_MOCKS) return true;
  try {
    return localStorage.getItem(DEMO_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMockMode(on: boolean) {
  try {
    if (on) localStorage.setItem(DEMO_KEY, "1");
    else localStorage.removeItem(DEMO_KEY);
  } catch {
    /* almacenamiento no disponible */
  }
}

/** Vista inicial sobre Piura */
export const PIURA = { lon: -80.632, lat: -5.194, zoom: 13.6 };
export const REGION = { lon: -80.35, lat: -5.45, zoom: 7.6 };

export const DISTRITOS: Record<string, { lon: number; lat: number }> = {
  Piura: { lon: -80.6305, lat: -5.1955 },
  Castilla: { lon: -80.612, lat: -5.199 },
  "Veintiséis de Octubre": { lon: -80.662, lat: -5.184 },
};
