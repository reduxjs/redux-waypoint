import { createFromReadableStream as decodeFlight, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'

import { createDeliveryDecoder } from './flight-delivery'

export { decodeFlight, getClientEntryUrl }

export const decodeDelivery = createDeliveryDecoder(decodeFlight)
