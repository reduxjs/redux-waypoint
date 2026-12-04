// Ordinary components can use declarations outside the managed-module grammar.
const [element] = ['strong'] as const

export default function Label({ title }: { title: string }) {
  const Element = element

  return <Element>{title}</Element>
}
