# Waypoint declaration contract

`waypoint.d.ts` is the output of `waypoint typegen` for this application project. The top-level
type imports make the file an external module. Each relative `declare module` augments an
existing source module. Its namespace shadows the application preset's global namespace in
that file. Include all aliases for that kind of module. Aliases omitted from the local
namespace won't fall back individually.

The generated aliases accept the fallback type arguments so existing annotations still
compile. Always use the discovered module and its exported `Inputs` for inference. A view
annotated with `Route.Props<typeof loader>` must see the selector's result once the
module exports `select`. Keep explicit store arguments since the module doesn't supply them.

Use the same relative specifier in the augmentation, its `typeof import(...)` and any
`NamedRouteModules` entry. Keep the discovered extension. For example, `./routes/product.js`
resolves to the helper `product.ts` before the view `product.tsx`. The same applies to the
managed component `preview.tsx`. Bundler and NodeNext both accept the exact filenames in
type-only references without `allowImportingTsExtensions`. Keep these declarations in the
application project. TypeScript doesn't copy augmentations into a route's emitted declaration.

Each managed component references its own exported `Inputs` type directly. The fixture
covers a type alias, an interface, a re-export from a shared module and a component
without inputs. No list of loader fields, actions or caller inputs needs to be generated.

The fallback project excludes `waypoint.d.ts` and checks explicit annotations. The full
project includes the same files, the augmented modules and an unlisted file. Both use
the packed application preset. The editor tests change source fields in memory without
rewriting the declarations.
