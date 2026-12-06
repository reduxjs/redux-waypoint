import * as index from './index'

export { projectParams as params } from './database.server'
export { actions, default, loader, middleware, select } from './project'

const filters = index.search
export const search = filters
