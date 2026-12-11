import * as v from 'valibot'

// Requests check the props against this schema. The browser build must not contain the marker.
export const summaryProps = v.strictObject({
  projectId: v.pipe(v.string(), v.minLength(1, 'waypoint-props-only')),
})

// A schema can be callable. Waypoint uses its Standard Schema validator for independent requests.
export const callableSummaryProps = Object.assign((input: unknown) => v.parse(summaryProps, input), {
  '~standard': summaryProps['~standard'],
})
