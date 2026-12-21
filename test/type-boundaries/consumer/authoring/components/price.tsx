export type Inputs = { amount: number }

export function loader({ props }: Component.LoaderArgs<Inputs>) {
  return { price: Promise.resolve(props.amount.toFixed(2)) }
}

export type LocalSelection = Component.SelectArgs<typeof loader>

export default function Price({ data, amount }: Component.Props<typeof loader>) {
  return <span title={String(amount)}>{data.price}</span>
}
