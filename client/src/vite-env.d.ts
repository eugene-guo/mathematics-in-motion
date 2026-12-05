/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'recorded' builds the keyless copy: no server, the coach plays recorded Gemini Live answers. */
  readonly VITE_COACH_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
