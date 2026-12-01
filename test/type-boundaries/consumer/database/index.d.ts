/// <reference types="node" />

/** Like a Node database driver, the package names a row type and uses Node-specific fields. */
export interface ProjectRow {
  id: string
  name: string
  createdAt: Date
  bytes: Buffer
}

export declare function findProject(id: string): ProjectRow
