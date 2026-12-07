/**
 * The contacts live in this server's memory, so they reset when the server restarts. A real application would use a
 * database here. The `.server` suffix keeps this module out of the browser.
 */
export type Contact = { id: string; name: string; email: string; phone: string }

/** The fields the edit form changes. */
export type ContactDetails = Omit<Contact, 'id'>

const contacts: Contact[] = [
  { id: '1', name: 'Ada Lovelace', email: 'ada@example.com', phone: '+44 20 7946 0001' },
  { id: '2', name: 'Grace Hopper', email: 'grace@example.com', phone: '' },
  { id: '3', name: 'Katherine Johnson', email: 'katherine@example.com', phone: '(757) 555-0147' },
]

export function listContacts(): Contact[] {
  return structuredClone(contacts)
}

export function findContact(id: string): Contact | null {
  const contact = contacts.find((contact) => contact.id === id)
  return contact ? structuredClone(contact) : null
}

/** Save new details for a contact. Returns the names of the fields that changed, or null if there's no such contact. */
export function updateContact(id: string, details: ContactDetails): (keyof ContactDetails)[] | null {
  const contact = contacts.find((contact) => contact.id === id)
  if (!contact) return null

  const changed = (['name', 'email', 'phone'] as const).filter((field) => contact[field] !== details[field])
  Object.assign(contact, details)

  return changed
}
