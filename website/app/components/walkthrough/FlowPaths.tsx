import { useId } from 'react'

/** The diagram supplies a path and a moving point for each named connection. */
export default function FlowPaths({ routes }: { routes: string[] }) {
  const marker = useId()

  return (
    <>
      <svg className="routes" aria-hidden="true">
        <defs>
          <marker id={marker} viewBox="0 0 10 10" markerWidth="6" markerHeight="6" refX="5" refY="5">
            <circle cx="5" cy="5" r="4" />
          </marker>
        </defs>
        {routes.map((route) => (
          <path key={route} data-route={route} markerStart={`url(#${marker})`} markerEnd={`url(#${marker})`} />
        ))}
      </svg>
      {routes.map((route) => (
        <span className="pulse" aria-hidden="true" key={route} data-route={route} />
      ))}
    </>
  )
}
