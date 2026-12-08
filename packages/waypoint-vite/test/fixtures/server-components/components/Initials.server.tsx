/** A Server Component that other Server Components render. */
export function Initials({ name }: { name: string }) {
  return <abbr title={name}>{name.slice(0, 2).toUpperCase()}</abbr>
}
