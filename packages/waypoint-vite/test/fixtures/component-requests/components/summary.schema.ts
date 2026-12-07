import * as v from 'valibot'

// Requests check the props against this schema. The browser build must not contain the marker.
export const summaryProps = v.strictObject({
  projectId: v.pipe(v.string(), v.minLength(1, 'waypoint-props-only')),
})
