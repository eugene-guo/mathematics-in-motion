/**
 * Build switch for the keyless copy on eugeneguo.com.
 *
 *   VITE_COACH_MODE=recorded VITE_BASE=/builds/mathematics-in-motion/app/ npm run build
 *
 * In that build nothing calls a server or a model: the coach plays answers
 * recorded once from Gemini Live, and the app asks for the camera or the
 * microphone only when a stage needs it.
 */
export const RECORDED_COACH = import.meta.env.VITE_COACH_MODE === 'recorded';

/** Always ends with '/'. '/' for the full version. */
export const ASSET_BASE = import.meta.env.BASE_URL;
