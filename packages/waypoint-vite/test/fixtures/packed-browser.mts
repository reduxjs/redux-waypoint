// @ts-expect-error Browser resolution must reject the internal document handler.
export type ServerHandler = typeof import('@reduxjs/waypoint/internal/server').createRequestHandler

// @ts-expect-error The shipped hydration sources must not bring Node globals into the browser project.
export type NodeProcess = typeof process
