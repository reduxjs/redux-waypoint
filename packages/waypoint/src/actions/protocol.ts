/** The browser sends `<ownerId>:<URI-encoded action name>`. The ID identifies the declaring route occurrence. */
export const actionHeader = 'X-Waypoint-Action'

/** Identifies Waypoint's success and invalid JSON envelopes, or a successful native answer from the handler. */
export const actionResultHeader = 'X-Waypoint-Action-Result'

/** A fetch can't read the Location of a redirect it doesn't follow, so action answers name it here instead. */
export const redirectHeader = 'X-Waypoint-Redirect'

/**
 * A successful answer has `none` here when its action declares that the page doesn't need a refresh. The browser
 * refreshes after any other success, including one with a value it doesn't recognize.
 */
export const actionRevalidateHeader = 'X-Waypoint-Action-Revalidate'

/** The input failed the action's schema. The body has the issues. */
export const invalidStatus = 422

/** Waypoint reads an action's whole body before route middleware runs, so it caps the body's size. */
export const maxBodyBytes = 1024 * 1024

export function mediaType(contentType: string | null) {
  return contentType?.split(';')[0]?.trim().toLowerCase()
}

export const jsonType = 'application/json'

/** Action requests and Waypoint's action answers send JSON. */
export function isJsonType(contentType: string | null) {
  return mediaType(contentType) === jsonType
}

/** A native form submission sends its fields URL-encoded. */
export function isFormType(contentType: string | null) {
  return mediaType(contentType) === 'application/x-www-form-urlencoded'
}

export function actionIdentity(ownerId: string, name: string) {
  return `${ownerId}:${encodeURIComponent(name)}`
}

export function readActionIdentity(header: string | null) {
  const match = header && /^([0-9a-f]{32}):(.+)$/.exec(header)
  if (!match) return undefined

  try {
    return { ownerId: match[1]!, name: decodeURIComponent(match[2]!) }
  } catch {
    return undefined
  }
}
