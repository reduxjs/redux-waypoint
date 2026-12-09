import type { ActionArgs, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Form, Link, response } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'
import { z } from 'zod'

import { findContact, updateContact } from '../contacts.server'

type Module = typeof import('./contact')

export const params = z.object({ contactId: z.string() })

export function loader({ params }: LoaderArgs<Module>) {
  const contact = findContact(params.contactId)
  if (!contact) return response({ contact: null }, { status: 404 })

  return { contact }
}

export const actions = {
  save: action({
    // A form sends every field as a string. An empty phone field sends '', which the pattern accepts.
    input: z.object({
      name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.'),
      email: z.email('Enter a valid email address.'),
      phone: z
        .string()
        .trim()
        .regex(/^[\d +()-]*$/, 'Use only digits, spaces and + ( ) -.'),
    }),
    // After an invalid submission, the form shows these fields again so the visitor can correct them.
    preserve: ['name', 'email', 'phone'],
    handler(details, { params }: ActionArgs<Module>) {
      const changed = updateContact(params.contactId, details)
      if (!changed) throw new Response('There is no contact here.', { status: 404 })

      // The browser receives this as the result's typed `data`.
      return { changed }
    },
  }),
}

/** `useFormStatus` reads the enclosing form, so the button needs to be a component of its own inside the Form. */
function SaveButton() {
  const { pending } = useFormStatus()

  return <button disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
}

export default function ContactPage({ data, actions }: RouteProps<Module>) {
  const { contact } = data

  if (!contact) {
    return (
      <>
        <p>There's no contact here.</p>
        <Link to="/">Back to the list</Link>
      </>
    )
  }

  return (
    <>
      <h2>{contact.name}</h2>

      {/* The Form posts to this page before the app hydrates or without JavaScript, and calls the action after. */}
      <Form action={actions.save}>
        {(result) => {
          // After an invalid submission, show what the visitor sent. Otherwise, show the saved contact.
          const values = result?.status === 'invalid' ? result.values : contact
          const issues = result?.status === 'invalid' ? result.issues : []
          const problem = (field: string) => issues.find((issue) => issue.path?.[0] === field)?.message

          return (
            <>
              <label>
                Name
                <input name="name" defaultValue={String(values.name ?? '')} aria-invalid={!!problem('name')} />
              </label>
              {problem('name') && <p role="alert">{problem('name')}</p>}

              <label>
                Email
                <input name="email" defaultValue={String(values.email ?? '')} aria-invalid={!!problem('email')} />
              </label>
              {problem('email') && <p role="alert">{problem('email')}</p>}

              <label>
                Phone (optional)
                <input name="phone" defaultValue={String(values.phone ?? '')} aria-invalid={!!problem('phone')} />
              </label>
              {problem('phone') && <p role="alert">{problem('phone')}</p>}

              <SaveButton />
              {result?.status === 'success' && (
                <p role="status">
                  {result.data.changed.length > 0 ? `Saved ${result.data.changed.join(', ')}.` : 'Nothing changed.'}
                </p>
              )}
            </>
          )
        }}
      </Form>

      <p>
        <Link to="/">Back to the list</Link>
      </p>
    </>
  )
}
