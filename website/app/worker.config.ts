/** Shared by Vite and Cloudflare type generation. */
export const worker = {
  name: 'redux-waypoint',
  compatibilityDate: '2026-12-08',
  exports: { CursorRoom: { type: 'durable-object', storage: 'sqlite' } },
} as const
