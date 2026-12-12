import { expect, test } from 'vitest'
import { z } from 'zod'

import { defineRoutes, layout, route } from '../../src'
import { bindModules } from '../../src/server/module-binding'

const routes = defineRoutes([layout('projects', [route(':id', 'project')])])

test('binds a route module without actions or middleware as it is', () => {
  const project = { params: z.object({ id: z.string() }), loader: () => ({}), default: () => null }
  const bindings = bindModules(routes, { projects: { default: () => null }, project })

  expect(bindings.get('project')).toBe(project)
})

test.each(['params', 'search'] as const)('rejects a malformed %s export when binding the route', (name) => {
  for (const schema of [
    null,
    {},
    { '~standard': null },
    { '~standard': { version: 2, validate() {} } },
    { '~standard': { version: 1, validate: true } },
  ]) {
    const project = { default: () => null, [name]: schema }

    expect(() => bindModules(routes, { projects: { default: () => null }, project })).toThrow(
      `Route module "project" must export ${name} as a Standard Schema V1 validator`,
    )
  }
})
