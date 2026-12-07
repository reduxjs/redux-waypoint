import Stamp from './components/Stamp'

/** Two stamps have equivalent props, so they share one loader read in a response. The third reads on its own. */
export default function Stamps() {
  return (
    <section id="stamps">
      <Stamp topic="alpha" />
      <Stamp topic="alpha" />
      <Stamp topic="beta" />
    </section>
  )
}
