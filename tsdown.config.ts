import { defineConfig } from 'tsdown'

export default defineConfig({
  cwd: process.cwd(),
  entry: ['src/index.ts'],
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  tsconfig: './tsconfig.json',
  deps: { neverBundle: true },
  dts: { sourcemap: true },
  sourcemap: true,
  fixedExtension: true,
})
