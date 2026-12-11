import type { FlightDelivery } from './flight-model'

/**
 * Decode just the envelope with the consumer's Flight decoder. Leave both streams unread so the caller can
 * start receiving Redux updates independently of rendering the content.
 */
export function createDeliveryDecoder(decode: (stream: ReadableStream<Uint8Array>) => Promise<FlightDelivery>) {
  return async function decodeDelivery(stream: ReadableStream<Uint8Array>): Promise<FlightDelivery> {
    const delivery = await decode(stream)
    if (typeof delivery?.content?.getReader !== 'function' || typeof delivery.updates?.getReader !== 'function') {
      throw new Error('Unexpected Waypoint streams.')
    }

    return delivery
  }
}
