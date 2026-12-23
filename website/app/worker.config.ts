/** Both Vite builds use the same Worker name, runtime and Durable Object exports. */
export const worker = {
  name: 'redux-waypoint',
  compatibilityDate: '2026-12-08',
  exports: { CursorRoom: { type: 'durable-object', storage: 'sqlite' } },
} as const
