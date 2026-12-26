function authorize({ request }: Route.MiddlewareArgs) {
  if (!request.headers.has('Authorization')) return new Response(null, { status: 401 })
}

export const middleware: Route.Middleware[] = [authorize]

export function loader({ params, search }: Route.LoaderArgs) {
  return [{ project: params.project, page: Number(search.page ?? 0) }]
}
