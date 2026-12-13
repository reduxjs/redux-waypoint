import type { Equal, Expect } from '../assert'

import { redirect } from '@reduxjs/waypoint'

// The same public declaration works with DOM types here and with Node types in the server project.
export type ServerAnswer = Expect<Equal<ReturnType<typeof import('../server/redirect').loader>, Response>>
export type BrowserAnswer = Expect<Equal<ReturnType<typeof redirect>, Response>>

export function redirects(projectId: string, path: string, headers: HeadersInit) {
  redirect('/projects/:projectId', { params: { projectId }, headers })
  redirect('/projects/:projectId/files/*?tab=one#top', { params: { projectId, '*': 'notes' } })
  redirect('/plugins/:name', { params: { name: 'demo' } })
  redirect('/elsewhere/42?next=/:id#/*')
  redirect(path, { params: { projectId } })

  const destination = projectId ? '/projects/:projectId' : '/plugins/:name'
  redirect(destination, { params: { projectId, name: 'demo' } })
  // @ts-expect-error The plugin route also needs a name.
  redirect(destination, { params: { projectId } })

  // @ts-expect-error A query and fragment cannot hide a misspelled template.
  redirect('/projets/:projectId?tab=one#top', { params: { projectId } })
  // @ts-expect-error A registered pattern includes the parameter name.
  redirect('/projects/:id', { params: { id: projectId } })
  // @ts-expect-error The splat is required alongside the parent's parameter.
  redirect('/projects/:projectId/files/*', { params: { projectId } })
  // @ts-expect-error Redirects are internal even when route registration is enabled.
  redirect('//example.com')
}
