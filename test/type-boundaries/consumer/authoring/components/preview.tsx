export type { Inputs } from './shared.js'

export function loader({ props }: Component.LoaderArgs) {
  return { title: props.productId.toUpperCase() }
}

export function select(_state: unknown, { props, loaderData }: Component.SelectArgs) {
  return { label: props.productId + loaderData.title }
}

export default function Preview({ productId, data }: Component.Props) {
  return <span title={productId}>{data.label}</span>
}
