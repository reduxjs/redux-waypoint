import type { AriaAttributes, HTMLAttributes } from 'react'

/** Scalar HTML attributes that apply to the document shell. React owns its content and event handling. */
const globalAttributes = [
  'id',
  'lang',
  'dir',
  'className',
  'title',
  'role',
  'hidden',
  'inert',
  'tabIndex',
  'translate',
  'accessKey',
  'autoCapitalize',
  'contentEditable',
  'draggable',
  'spellCheck',
  'inputMode',
  'itemID',
  'itemProp',
  'itemRef',
  'itemScope',
  'itemType',
  'slot',
] as const satisfies readonly (keyof HTMLAttributes<never>)[]

type GlobalAttribute = (typeof globalAttributes)[number]
type AllowedAttribute = GlobalAttribute | keyof AriaAttributes
type ShellAttributes = Pick<HTMLAttributes<never>, AllowedAttribute> & {
  [Name in Exclude<keyof HTMLAttributes<never>, AllowedAttribute> | 'ref' | 'key']?: never
} & {
  [name: `data-${string}`]: string | number | boolean | undefined
}

/** Attributes for the framework's document elements, shared by SSR and hydration. */
export interface DocumentAttributes {
  html?: ShellAttributes
  head?: ShellAttributes
  body?: ShellAttributes
}

const allowed = new Set<string>(globalAttributes)

/** Copy only scalar attributes into Flight. JavaScript callers can supply props that the type excludes. */
export function copyDocumentAttributes(attributes: DocumentAttributes): DocumentAttributes {
  const result: DocumentAttributes = {}

  for (const element of ['html', 'head', 'body'] as const) {
    const props = attributes[element]
    if (props === undefined) continue

    const entries = Object.entries(props)
    for (const [name, value] of entries) {
      if (!allowed.has(name) && !name.startsWith('aria-') && !name.startsWith('data-')) {
        throw new TypeError(`Unsupported document attribute "${name}" on <${element}>.`)
      }

      if (value !== undefined && !['string', 'boolean', 'number'].includes(typeof value)) {
        throw new TypeError(`Document attribute "${name}" on <${element}> must have a scalar value.`)
      }
    }

    result[element] = Object.fromEntries(entries)
  }

  return result
}
