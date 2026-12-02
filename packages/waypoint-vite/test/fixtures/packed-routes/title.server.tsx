import path from 'node:path'

export function readTitle() {
  return path.posix.basename('/packed-loader-only/Packed application')
}
