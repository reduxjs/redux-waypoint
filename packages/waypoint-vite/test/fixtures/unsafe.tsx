import { loadIndex } from './database.server'

export const loader = loadIndex

export default function Unsafe() {
  return loader().name
}
