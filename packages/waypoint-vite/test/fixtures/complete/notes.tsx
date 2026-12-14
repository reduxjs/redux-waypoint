import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Form, response } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'

import { readUpstream } from './upstream'

type Module = typeof import('./notes')

export const actions = {
  save: action({
    preserve: ['note'],
    handler(input: { note: string }) {
      if (typeof input?.note !== 'string' || !input.note) {
        return response({ issues: [{ path: ['note'], message: 'Write a note.' }] }, { status: 422 })
      }
    },
  }),
}

/**
 * Both fields arrive after the page's shell. The tests serve a report long enough that React would move it out of place
 * even if it were ready. React moves the short remark only when it streams in.
 */
export function loader({ request }: LoaderArgs<Module>) {
  return { report: readUpstream(request, '/report'), remark: readUpstream(request, '/remark') }
}

export function select() {
  return {}
}

function Report({ report }: { report: Promise<string> }) {
  return <p id="report">{use(report)}</p>
}

function Remark({ remark }: { remark: Promise<string> }) {
  return <p id="remark">{use(remark)}</p>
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
      <Suspense fallback={<p id="remark-pending">Loading remark</p>}>
        <Remark remark={loaderData.remark} />
      </Suspense>
    </>
  )
}
