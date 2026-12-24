import { defineConfig } from 'tsdown'

import shared from '../../tsdown.config.ts'
import { buildTemplate } from './build-template.ts'

export default defineConfig({
  ...shared,
  entry: ['src/cli.ts'],
  dts: false,
  hooks: { 'build:done': buildTemplate },
})
