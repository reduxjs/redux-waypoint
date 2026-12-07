# Contact editor

A small address book whose edit page is one `Form`. It shows how Waypoint forms work with and without JavaScript:

- A **typed action** whose `zod` schema requires a name, checks the email address and accepts an optional phone number.
- **Validation messages** next to each field, read from the issues of an `invalid` result.
- **Field preservation** with the action's `preserve` option, so an invalid submission shows what the visitor typed.
- A **pending** Save button that reads `useFormStatus` while the submission runs.
- Typed success **`data`** from the handler, listing the fields that changed.
- **Progressive enhancement**: before the app hydrates, or with JavaScript turned off, the same form posts to the
  page. A valid submission saves and redirects back to the edit page, and an invalid one renders the page with its
  messages and the values that were sent.

The contacts live in the server's memory, so they reset when the server restarts.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-forms... build
pnpm --filter waypoint-example-forms start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run `pnpm --filter waypoint-example-forms dev`.
To see progressive enhancement, turn off JavaScript in your browser and edit a contact.

## Read these first

1. `routes/contact.tsx` has the `save` action, its schema and `preserve` list, and the `Form` that renders each answer.
2. `contacts.server.ts` keeps the contacts and reports which fields a save changed.
3. `routes.ts` declares the pages: the list at `/` and an edit page at `/contacts/:contactId`.
