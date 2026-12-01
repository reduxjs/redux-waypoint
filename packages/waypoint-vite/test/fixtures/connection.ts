import { lookup } from './database.server'

// This module deliberately lacks a .server suffix. A loader-only import must disappear
// before Vite resolves its transitive database dependency, even with tree shaking disabled.
export function connect(prefix: string) {
  return (id: string) => lookup(prefix + id)
}
