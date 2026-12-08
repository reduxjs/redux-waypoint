import Panel from '../components/Panel'

/** A managed component inside another one's children receives only the children passed to it. */
export default function Pinned() {
  return (
    <Panel title="Pinned">
      <p id="pinned">Pinned by the server</p>
    </Panel>
  )
}
