import { Link } from '@reduxjs/waypoint'

import { listContacts } from '../contacts.server'

export function loader() {
  return { contacts: listContacts() }
}

export default function Contacts({ data }: Route.Props) {
  return (
    <ul>
      {data.contacts.map((contact) => (
        <li key={contact.id}>
          <Link to="/contacts/:contactId" params={{ contactId: contact.id }}>
            {contact.name}
          </Link>{' '}
          {contact.email}
        </li>
      ))}
    </ul>
  )
}
