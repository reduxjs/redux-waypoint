export function select(state: { count: number }, args: Component.SelectArgs) {
  // @ts-expect-error Components cannot read ancestor routes.
  void args.routeData
  // @ts-expect-error No loader supplies this field.
  void args.loaderData.count
  // @ts-expect-error No Inputs were declared.
  void args.props.productId

  return { count: state.count }
}

export default function Badge({ data }: Component.Props) {
  return <small>{data.count.toFixed()}</small>
}
