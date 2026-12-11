import { componentHeader } from '@reduxjs/waypoint/internal/selection'

/** Navigation asks for Flight with this Accept value. The server uses it as the response Content-Type. */
export const flightType = 'text/x-component'

/** A navigation that refreshes the page it shows sends this header with the value `1`. */
export const revalidateHeader = 'X-Waypoint-Revalidate'

/** Caches must distinguish documents, page Flight requests, and component fetches at the same URL. */
export const flightVary = `Accept, ${componentHeader}, ${revalidateHeader}`

/** Only page GETs negotiate a navigable Flight representation. Component requests have their own endpoint. */
export function pageFlightKind(request: Request) {
  if (
    request.method !== 'GET' ||
    request.headers.get('Accept') !== flightType ||
    request.headers.has(componentHeader)
  ) {
    return
  }

  return request.headers.get(revalidateHeader) === '1' ? 'revalidation' : 'navigation'
}

/** Check the representation before passing its body to the Flight decoder. */
export function hasFlightBody(response: Response) {
  return response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() === flightType
}
