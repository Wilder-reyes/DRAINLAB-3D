import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [{ find: "@", replacement: path.resolve(import.meta.dirname, "src") }],
  },
  optimizeDeps: {
    // precarga para que la primera visita a la vista 3D no dispare una reoptimización
    include: ["three", "@react-three/fiber", "@react-three/drei", "maplibre-gl", "react-map-gl/maplibre", "@deck.gl/core", "@deck.gl/layers", "@deck.gl/mapbox", "recharts", "katex"],
  },
  build: { chunkSizeWarningLimit: 2500 },
});
