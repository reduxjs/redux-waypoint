import { createFromReadableStream as decodeFlight } from '@vitejs/plugin-rsc/browser'

import { createDeliveryDecoder } from './flight-delivery'

export { decodeFlight }

export const decodeDelivery = createDeliveryDecoder(decodeFlight)
