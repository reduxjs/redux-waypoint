# Contributing to Redux Waypoint 🧭

From the repository root, with mise activated in your shell, run:

```sh
mise trust
mise install
pnpm install
```

If you manage your own tools, install the Node.js and pnpm versions listed in
`mise.toml` and run `pnpm install`. When changing pnpm, update both `mise.toml`
and the root `packageManager` field and regenerate the lockfile.

| Command                             | Purpose                                                           |
| ----------------------------------- | ----------------------------------------------------------------- |
| `pnpm check`                        | Check formatting, lint, types, and tests without editing source   |
| `pnpm test` / `pnpm test:watch`     | Run runtime and compile-time tests once or in watch mode          |
| `pnpm test:browser`                 | Run the framework Chrome suites after `pnpm build`                |
| `pnpm test:examples`                | Smoke-test each example through the server CLI after `pnpm build` |
| `pnpm typegen`                      | Generate example and website declarations                         |
| `pnpm typegen:check`                | Check committed declarations without writing to them              |
| `pnpm typecheck`                    | Build packages and type-check the workspace                       |
| `pnpm lint`                         | Run oxlint                                                        |
| `pnpm format` / `pnpm format:check` | Apply or check oxfmt formatting                                   |
| `pnpm build`                        | Build ESM packages, declarations, and the examples                |
| `pnpm pack:check`                   | Build, pack, and validate the actual npm tarballs                 |
| `pnpm clean`                        | Remove ignored files inside workspace packages                    |

To work on the homepage, see the [website guide](website/README.md).
For documentation changes, follow the [authoring guide](docs/contributing.md) and the
[site development instructions](website/docs/README.md).

The example applications in `examples/` are introduced in `examples/README.md`.
Each example and the website have their own `waypoint.d.ts`. Commit any changes the
dev server makes to that file. If you're working without a dev server, `pnpm typegen`
at the workspace root updates all of them. CI runs `pnpm typegen:check` before `pnpm check`.

The canonical README is `packages/waypoint/README.md`. GitHub displays it
through the relative symlink at `.github/README.md`. Edit the package copy.
On Windows, enable Git symlink support and Windows Developer Mode when
recreating the link. Its Git index mode must be `120000`.
