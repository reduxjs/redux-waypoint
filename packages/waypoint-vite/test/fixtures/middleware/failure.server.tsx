/** Fail inside the Flight renderer, after Waypoint has started the loader and selected the view. */
export default function Failure() {
  throw new Error('private Flight render failure')
}
