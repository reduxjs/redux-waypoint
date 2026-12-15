import type { ActionArgs, ActionIssue, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { ContactDetails } from '../contacts.server'

import { action, Form, Link, response } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'
import { z } from 'zod'

import { findContact, updateContact } from '../contacts.server'

type Module = typeof import('./contact')

export function loader({ params }: LoaderArgs) {
  const contact = params.contactId && findContact(params.contactId)
  if (!contact) return response({ contact: null }, { status: 'not_found' })

  return { contact }
}

// An empty phone field sends an empty string, which the pattern accepts.
const contactDetails = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.'),
  email: z.email('Enter a valid email address.'),
  phone: z
    .string()
    .trim()
    .regex(/^[\d +()-]*$/, 'Use only digits, spaces and + ( ) -.'),
})

export const actions = {
  save: action({
    // After an invalid submission, the form shows these fields again so the visitor can correct them.
    preserve: ['name', 'email', 'phone'],
    handler(input: ContactDetails, { params }: ActionArgs) {
      const parsed = contactDetails.safeParse(input)
      if (!parsed.success) {
        const issues: ActionIssue[] = parsed.error.issues.map(({ message, path }) => ({
          message,
          path: path.filter((key) => typeof key !== 'symbol'),
        }))
        return response({ issues }, { status: 'unprocessable_content' })
      }

      const changed = params.contactId && updateContact(params.contactId, parsed.data)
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
          const name = result?.field('name')
          const email = result?.field('email')
          const phone = result?.field('phone')

          return (
            <>
              <label>
                Name
                <input
                  name="name"
                  defaultValue={name?.value ?? contact.name}
                  aria-invalid={!!name?.error}
                  aria-describedby={name?.error ? 'name-error' : undefined}
                />
              </label>
              {name?.error && (
                <p id="name-error" role="alert">
                  {name.error}
                </p>
              )}

              <label>
                Email
                <input
                  name="email"
                  defaultValue={email?.value ?? contact.email}
                  aria-invalid={!!email?.error}
                  aria-describedby={email?.error ? 'email-error' : undefined}
                />
              </label>
              {email?.error && (
                <p id="email-error" role="alert">
                  {email.error}
                </p>
              )}

              <label>
                Phone (optional)
                <input
                  name="phone"
                  defaultValue={phone?.value ?? contact.phone}
                  aria-invalid={!!phone?.error}
                  aria-describedby={phone?.error ? 'phone-error' : undefined}
                />
              </label>
              {phone?.error && (
                <p id="phone-error" role="alert">
                  {phone.error}
                </p>
              )}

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
