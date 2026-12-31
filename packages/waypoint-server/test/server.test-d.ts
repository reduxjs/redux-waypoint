import type { Server as HttpServer } from 'node:http'

import type { Server } from '../src'

import { expectTypeOf, test } from 'vitest'

test('startup receives the listening server and a cancellation signal and can return async cleanup', () => {
  const startup: Server.Startup = async ({ signal, server }) => {
    expectTypeOf(signal).toEqualTypeOf<AbortSignal>()
    expectTypeOf(server).toEqualTypeOf<HttpServer>()
    return async () => {}
  }

  expectTypeOf(startup).toMatchTypeOf<Server.Startup>()
  expectTypeOf<() => void>().toMatchTypeOf<Server.Startup>()
  expectTypeOf<() => () => void>().toMatchTypeOf<Server.Startup>()
  expectTypeOf<() => Promise<number>>().not.toMatchTypeOf<Server.Startup>()
})
