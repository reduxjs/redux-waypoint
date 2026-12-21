# Waypoint declaration contract

`waypoint.d.ts` is the hand-written output for one application project. The top-level
type imports make the file an external module. Each relative `declare module` augments an
existing source module. Its namespace shadows the application preset's global namespace in
that file. Include all aliases for that kind of module. Aliases omitted from the local
namespace won't fall back individually.

The generated aliases accept the fallback type arguments so existing annotations still
compile. Always use the discovered module and its exported `Inputs` for inference. A view
annotated with `Route.Props<typeof loader>` must see the selector's result once the
module exports `select`. Keep explicit store arguments since the module doesn't supply them.

Use the same relative specifier in the augmentation, its `typeof import(...)` and any
`NamedRouteModules` entry. The `.js` suffix resolves to these `.tsx` sources under both
Bundler and NodeNext. Keep these declarations in the application project. TypeScript
doesn't copy the augmentations into a route's emitted declaration.

A directly exported `type Inputs` or `interface Inputs` wins over the declaration file's
empty default. To use a shared type, declare `export type Inputs = SharedInputs` locally.
A re-export through `export type { Inputs }` doesn't participate in this lookup. No list
of loader fields, actions or caller inputs needs to be generated.

The fixture compiles twice. The fallback project excludes `waypoint.d.ts` and checks
explicit annotations. The full project includes the same files, the augmented modules
and an unlisted file. Both use the packed application preset. The editor tests change
source fields in memory without rewriting the declarations.
