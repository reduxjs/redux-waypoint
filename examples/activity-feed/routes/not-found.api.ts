import { response } from '@reduxjs/waypoint'

export function loader() {
  return response({ message: 'Not found' }, { status: 'not_found' })
}
