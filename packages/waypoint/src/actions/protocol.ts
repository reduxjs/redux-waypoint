/** The browser names the action to run as `<route node ID>:<URI-encoded action name>`. */
export const actionHeader = 'X-Waypoint-Action'

/** A fetch can't read the Location of a redirect it doesn't follow, so action answers name it here instead. */
export const redirectHeader = 'X-Waypoint-Redirect'

/** The input failed the action's schema. The body has the issues. */
export const invalidStatus = 422

/** Waypoint reads an action's whole body before middleware runs, so it caps the body's size. */
export const maxBodyBytes = 1024 * 1024

/** Action requests and Waypoint's action answers send JSON. */
export function isJsonType(contentType: string | null) {
  return contentType?.split(';')[0]?.trim().toLowerCase() === 'application/json'
}

export function actionIdentity(route: number, name: string) {
  return `${route}:${encodeURIComponent(name)}`
}

export function readActionIdentity(header: string | null) {
  const match = header && /^(0|[1-9]\d{0,8}):(.+)$/.exec(header)
  if (!match) return undefined

  try {
    return { route: Number(match[1]), name: decodeURIComponent(match[2]!) }
  } catch {
    return undefined
  }
}
