/**
 * The fields of a submitted form, as an action's schema receives them. A field sent once has its string. A field sent
 * more than once, such as a group of checkboxes, has an array of its strings in order. A field the browser left out,
 * such as an unchecked checkbox, is absent.
 */
export type FormFields = { readonly [name: string]: string | readonly string[] }

/**
 * A Form names its action in the name of an empty hidden field, as React names the field of a server action that a
 * form submits natively. Waypoint removes the field before the schema sees the fields.
 */
const actionFieldPrefix = '$waypoint-action:'

export function actionFieldName(identity: string) {
  return actionFieldPrefix + identity
}

/** The action identity a field names, if it's the field that names the action. */
export function readActionField(name: string) {
  return name.startsWith(actionFieldPrefix) ? name.slice(actionFieldPrefix.length) : undefined
}

/**
 * A browser encodes each line break in a native submission as CRLF, but a FormData that React passes to a form action
 * keeps a textarea's LF. Use LF, as a textarea's value does, so the schema sees the same text from both.
 */
function normalizeLineBreaks(text: string) {
  return text.replace(/\r\n?/g, '\n')
}

/**
 * Convert form fields to an action's input. Empty strings stay empty, and nothing is coerced or nested, so the schema
 * decides what a field means. `Object.fromEntries` defines each name as an own property, so a field named `__proto__`
 * can't change the object's prototype.
 */
export function readFormFields(entries: Iterable<readonly [string, string]>): FormFields {
  const fields = new Map<string, string | string[]>()

  for (const [rawName, rawValue] of entries) {
    if (readActionField(rawName) !== undefined) continue

    const name = normalizeLineBreaks(rawName)
    const value = normalizeLineBreaks(rawValue)

    const previous = fields.get(name)
    if (previous === undefined) fields.set(name, value)
    else if (typeof previous === 'string') fields.set(name, [previous, value])
    else previous.push(value)
  }

  return Object.fromEntries(fields)
}

/**
 * Keep only the named fields that were sent. An invalid submission's page shows these fields again, and no other
 * submitted value reaches it.
 */
export function preservedFields(fields: FormFields, names: readonly string[]): FormFields {
  return Object.fromEntries(names.flatMap((name) => (Object.hasOwn(fields, name) ? [[name, fields[name]!]] : [])))
}
