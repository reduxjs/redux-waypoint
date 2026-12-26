import type { RequestMiddleware } from '@reduxjs/waypoint'

const guards: RequestMiddleware[] = []

function configure(view: string) {
  guards.push(async ({ request }, next) => {
    if (!request.headers.has('Authorization')) return new Response('Sign in required', { status: 401 })

    const response = await next()
    response.headers.append('X-Guard', view)
  })

  return () => <h1 data-guards={guards.length}>{view}</h1>
}

export default configure('Reports')

export const Pending = configure('Pending')

export const middleware = [...guards]
