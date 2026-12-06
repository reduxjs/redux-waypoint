import type { RouteProps } from '@reduxjs/waypoint'

import { action, Form } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'
import * as v from 'valibot'

type Module = typeof import('./complete-document')

export const actions = {
  save: action({
    input: v.object({ note: v.pipe(v.string(), v.minLength(1, 'Write a note.')) }),
    preserve: ['note'],
    handler: () => {},
  }),
}

/**
 * Both fields arrive after the page's shell. The report is long enough that React would move it out of place even if
 * it were ready. React moves the short stamp only when it streams in.
 */
export function loader() {
  const report = new Promise<string>((resolve) => setTimeout(resolve, 20, 'Deferred report. '.repeat(2_000)))
  const stamp = new Promise<string>((resolve) => setTimeout(resolve, 500, 'Stamped'))

  return { report, stamp }
}

export function select() {
  return {}
}

function Report({ report }: { report: Promise<string> }) {
  return <p id="report">{use(report)}</p>
}

function Stamp({ stamp }: { stamp: Promise<string> }) {
  return <p id="stamp">{use(stamp)}</p>
}

export default function Page({ loaderData, actions }: RouteProps<Module>) {
  return (
    <>
      <Form action={actions.save}>
        {(result) => (
          <>
            <input name="note" />
            <output>{result?.status === 'invalid' ? result.issues.map((issue) => issue.message).join(' ') : ''}</output>
          </>
        )}
      </Form>
      <Suspense fallback={<p id="report-pending">Loading report</p>}>
        <Report report={loaderData.report} />
      </Suspense>
      <Suspense fallback={<p id="stamp-pending">Stamping</p>}>
        <Stamp stamp={loaderData.stamp} />
      </Suspense>
    </>
  )
}
