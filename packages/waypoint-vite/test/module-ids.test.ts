import { expect, test } from 'vitest'

import { clientViewSpecifier, componentDataSpecifier, parseModuleId } from '../src/module-ids'

test('module IDs keep their exact file identity and recognize Waypoint parts alongside other parameters', () => {
  const file = '/app/components/Order [id].tsx'
  expect(parseModuleId(clientViewSpecifier(file) + '&t=123')).toEqual({
    file,
    isClientView: true,
    isMiddleware: false,
    isComponentData: false,
    isAsset: false,
  })
  expect(parseModuleId(componentDataSpecifier(file))).toMatchObject({ file, isComponentData: true })
  expect(parseModuleId('\0virtual:waypoint/entry-rsc').file).toBe('\0virtual:waypoint/entry-rsc')

  const query = parseModuleId(file + '?label=waypoint-view&next=a?b&waypoint-component-data')
  expect(query).toMatchObject({ file, isClientView: false, isComponentData: true })
})

test('asset queries are independent of Waypoint parts and match literal flags', () => {
  const view = clientViewSpecifier('/app/View.tsx')
  for (const flag of ['url', 'raw', 'inline', 'worker', 'sharedworker']) {
    expect(parseModuleId(view + '&' + flag)).toMatchObject({ isAsset: true, isClientView: true })
  }

  expect(parseModuleId(view + '&label=raw&workerName=test').isAsset).toBe(false)
  expect(parseModuleId(view + '&%72aw').isAsset).toBe(false)
})
