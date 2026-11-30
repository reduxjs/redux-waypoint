import { loader as loadRaw } from './raw'
import { structural } from './structural'

/** Only the emitted declaration is consumed. No transport or runtime conversion is implied. */
export function loader() {
  return structural(loadRaw())
}
