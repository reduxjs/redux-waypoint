export default function StoreDiagram() {
  return (
    <figure className="store" aria-label="Waypoint and application state share one Redux store">
      <strong>Redux store</strong>
      <div>
        <h3>Waypoint</h3>
        <p>Navigation</p>
        <p>Route data</p>
      </div>
      <div>
        <h3>Application</h3>
        <p>Recently viewed</p>
        <p>RTK Query cache</p>
      </div>
    </figure>
  )
}
