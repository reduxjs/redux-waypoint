export const routeId = 'product'

export function loader() {
  return { price: 10 }
}

export function select(_state: unknown, { loaderData }: Route.SelectArgs) {
  return { label: loaderData.price.toFixed(2) }
}

export default function Product({ data }: Route.Props) {
  return <span>{data.label}</span>
}
