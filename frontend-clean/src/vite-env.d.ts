/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_MAPTILER_KEY?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_USE_MOCKS?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
