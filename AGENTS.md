# Redux Waypoint 🧭

- Publishable packages live in `packages/*`. The primary package is
  `packages/waypoint`. Reserve `examples/*` for runnable applications.
- Keep shared tool settings at the root. Pin shared dependency versions in the
  pnpm workspace catalog and use `workspace:` for local package dependencies.
- Extend `tsconfig.base.json` for package source. Keep browser and Node globals
  scoped to the compilation environment that uses them.
- Use explicit type imports, single quotes, no semicolons, and 80-column
  formatting. Run `pnpm format` after editing.
- Write runtime tests in `packages/<name>/test/*.test.ts` and type assertions
  in sibling `*.test-d.ts` files. Import Vitest helpers explicitly.
- Run `pnpm check` before submitting changes. For distribution changes, also
  run `pnpm pack:check` and inspect the tarball in the package's `.artifacts/`
  directory. Each public entry point needs ESM JavaScript and declarations.
