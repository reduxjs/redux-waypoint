import { expect, test } from 'vitest'

import { serverBuiltins } from './server-builtins'

test('finds built-ins in ESM and bundled CommonJS without matching ordinary strings or packages', () => {
  const code = `
    import 'node:async_hooks'
    import { join } from 'path'
    export { readFile } from 'fs/promises'
    export * from 'node:stream'
    const load = () => import('node:timers/promises')
    const lazy = () => import(\`os\`)
    const util = require('util')
    const crypto = __require('node:crypto')

    import 'some-package'
    import './fs.js'
    const note = "require('http')"
    // import 'node:net'
  `

  expect(serverBuiltins('chunk.js', code)).toEqual(
    new Set([
      'node:async_hooks',
      'path',
      'fs/promises',
      'node:stream',
      'node:timers/promises',
      'os',
      'util',
      'node:crypto',
    ]),
  )
})
