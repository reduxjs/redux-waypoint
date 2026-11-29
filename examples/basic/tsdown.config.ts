import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: { server: 'app.ts' },
  platform: 'node',
  format: 'esm',
  fixedExtension: true,
})
