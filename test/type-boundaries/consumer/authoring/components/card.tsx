export interface Inputs {
  productId: string
  error?: number
}

export async function loader({ props }: Component.LoaderArgs) {
  return { product: Promise.resolve(props.productId) }
}

export function select(_state: unknown, { props, loaderData, read }: Component.SelectArgs) {
  return { label: props.productId + read(loaderData.product) }
}

export function Pending({ productId, error }: Component.PendingProps) {
  return (
    <p>
      {productId} {error?.toFixed()}
    </p>
  )
}

export function ErrorBoundary({ productId, error }: Component.ErrorBoundaryProps) {
  return (
    <p>
      {productId} {error.message}
    </p>
  )
}

export default function Card({ data, productId }: Component.Props) {
  return <span title={productId}>{data.label.toUpperCase()}</span>
}
