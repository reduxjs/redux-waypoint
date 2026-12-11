import { expect, test } from 'vitest'
import { z } from 'zod'

import { defineRoutes, layout, route } from '../../src'
import { bindModules } from '../../src/server/module-binding'

const routes = defineRoutes([layout('projects', [route(':id', 'project')])])
const projectProps = z.object({ projectId: z.string() })

test('binds a route module that exports no props as it is', () => {
  const project = { params: z.object({ id: z.string() }), loader: () => ({}), default: () => null }
  const bindings = bindModules(routes, { projects: { default: () => null }, project })

  expect(bindings.get('project')).toBe(project)
})

test.each([
  ['a props schema', projectProps],
  // A forward of a missing binding still declares the export.
  ['an undefined props export', undefined],
])('rejects a route module that exports %s, since only managed components receive caller props', (_, props) => {
  const modules = { projects: { default: () => null }, project: { props, loader: () => ({}), default: () => null } }

  expect(() => bindModules(routes, modules)).toThrow(
    'Route module "project" cannot export props; only managed components receive caller props.',
  )
})

test('rejects a layout that exports props as well as a page', () => {
  const modules = { projects: { props: projectProps, default: () => null }, project: { default: () => null } }

  expect(() => bindModules(routes, modules)).toThrow('Route module "projects" cannot export props')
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
