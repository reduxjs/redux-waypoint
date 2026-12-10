import type { ErrorBoundaryProps, useNavigation, useRevalidate } from '@reduxjs/waypoint'

/** Validate application callbacks against the declarations installed from the tarball. */
export function refresh(
  revalidate: ReturnType<typeof useRevalidate>,
  navigation: ReturnType<typeof useNavigation>,
  error?: ErrorBoundaryProps,
) {
  if (navigation.action === 'revalidate') return
  const retry: (() => void) | undefined = error?.retry
  return (retry ?? revalidate)()
}

// @ts-expect-error Browser resolution must reject the internal document handler.
export type ServerHandler = typeof import('@reduxjs/waypoint/internal/server').createRequestHandler

// @ts-expect-error The shipped hydration sources must not bring Node globals into the browser project.
export type NodeProcess = typeof process
