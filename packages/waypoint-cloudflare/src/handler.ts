/**
 * Dispatch an application request to Waypoint. The adapter links this import to the finished server build.
 * Passing the request alone keeps Cloudflare bindings and the execution context out of Waypoint's options.
 */
export default function handleRequest(_request: Request): Promise<Response> {
  throw new Error(
    'Import @reduxjs/waypoint-cloudflare/handler only from a Worker built with cloudflare({ entrypoint }).',
  )
}
