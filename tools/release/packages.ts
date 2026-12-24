import { createHash } from 'node:crypto'

export const publishingRepository = 'reduxjs/redux-waypoint'

export const packageNames = new Set([
  '@reduxjs/create-waypoint',
  '@reduxjs/waypoint',
  '@reduxjs/waypoint-cloudflare',
  '@reduxjs/waypoint-node',
  '@reduxjs/waypoint-server',
  '@reduxjs/waypoint-vite',
])

export interface Artifact {
  name: string
  version: string
  path: string
  integrity: string
}

export function tarballName(pkg: Artifact) {
  return pkg.name.slice('@reduxjs/'.length) + '.tgz'
}

export function tarballIntegrity(contents: Uint8Array) {
  return 'sha512-' + createHash('sha512').update(contents).digest('base64')
}
