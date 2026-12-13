import { expect, test } from 'vitest'

import { defineRoutes, layout, route } from '../../src'
import { bindModules } from '../../src/server/module-binding'

const routes = defineRoutes([layout('projects', [route(':id', 'project')])])

test('binds a route module without interpreting named params or search exports', () => {
  const project = { params: 42, search: null, loader: () => ({}), default: () => null }
  const bindings = bindModules(routes, { projects: { default: () => null }, project })

  expect(bindings.get('project')).toBe(project)
})
