import handleRequest from '../app/dist/server.mjs'

// Waypoint accepts one Request. Keep the Worker's bindings and execution context out of the route handler.
export default {
  fetch(request: Request) {
    return handleRequest(request)
  },
}
