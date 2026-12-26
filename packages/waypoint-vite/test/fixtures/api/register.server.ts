import { guards, initialization } from './state.server'

initialization.push('register')
guards.push(async ({ request }, next) => {
  if (request.headers.has('X-Deny')) return new Response('Denied', { status: 403 })

  const response = await next()
  response.headers.set('X-Initialization', initialization.join(', '))
})
