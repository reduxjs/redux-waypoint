/**
 * The browser asks the page's URL for one managed component by naming it in this header, with the URI-encoded filename
 * the build gives the component. The server answers only for a component that declares a `props` schema.
 */
export const componentHeader = 'X-Waypoint-Component'

/** The caller's props for a component request, URI-encoded as `serializeComponentInputs` writes them. */
export const componentPropsHeader = 'X-Waypoint-Component-Props'

/**
 * A refresh names the components the page shows, so the server renders them before the refresh commits. The value is a
 * URI-encoded JSON array of `[filename, props]` pairs, with props as `serializeComponentInputs` writes them.
 */
export const refreshComponentsHeader = 'X-Waypoint-Refresh-Components'

/** Each of these headers stays well under the header limits of common servers and proxies. */
export const maxComponentHeaderLength = 4096

/** The caller's props failed the component's `props` schema. Loading the same props again would fail the same way. */
export class InvalidComponentProps extends Error {}
