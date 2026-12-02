# Redux Waypoint 🧭

- Publishable packages live in `packages/*`. The primary package is `packages/waypoint`. Reserve `examples/*` for runnable applications.
- Keep shared tool settings at the root. Pin shared dependency versions in the pnpm workspace catalog and use `workspace:` for local package dependencies.
- Extend `tsconfig.base.json` for package source. Keep browser and Node globals scoped to the compilation environment that uses them.
- Use explicit type imports, single quotes, no semicolons, and 120-column formatting. Run `pnpm format` after editing.
- Write runtime tests in `packages/<name>/test/**/*.test.ts` and type assertions in sibling `*.test-d.ts` files. Import Vitest helpers explicitly.
- Run `pnpm check` before submitting changes. For distribution changes, also run `pnpm pack:check` and inspect the tarball in the package's `.artifacts/` directory. Each public entry point needs ESM JavaScript and declarations.

## Engineering principles

Redux Waypoint is a public-facing open source library. Write code for the people who will read, maintain, and contribute to it, not just for the compiler.

- Prioritize readability, clarity, and maintainability. Prefer descriptive names, straightforward control flow, and understandable implementations over clever or compact code.
- Be deliberate about formatting, whitespace, and the visual organization of code. Automated formatting is a baseline, not a substitute for readability.
- Include meaningful JSDoc comments for public APIs and non-obvious internal functions and types. Explain intent, constraints, invariants, and the reasoning behind implementation decisions.
- Break complex TypeScript types into understandable, named pieces. Document how they work together when the implementation is not immediately apparent.
- Apply the same standards to tests. Tests should serve as readable examples of the library's intended behavior.

## Architecture and implementation

- Keep Waypoint source and examples free of hand-authored RSC directives, including `use client`, `use server`, and `use cache`. Classify framework boundaries in the Vite build integration.
- Implement features incrementally while maintaining a broader understanding of the library's architecture and direction.
- Establish clear separation of concerns, cohesive modules, and well-defined responsibilities. Consider how subsequent features will build upon the code being written.
- Design for extensibility without speculative abstractions, unnecessary indirection, or prematurely implementing future features.
- Keep the public API surface intentional. Prefer internal implementation details until there is a demonstrated need to expose them.
- Prefer existing platform and ecosystem capabilities over introducing new abstractions or dependencies.
- Keep changes focused on the assigned feature. Identify broader architectural concerns separately rather than expanding the scope of implementation.

## TypeScript conventions

- Use extensionless relative imports and exports between TypeScript source files.
- Preserve strong type inference and strict type checking. Avoid unnecessary assertions, `any`, or workarounds that weaken the type system.
- Keep type-level and runtime behavior consistent. Include type tests alongside runtime tests where appropriate.
- Ensure published JavaScript and declaration files remain compatible with standard ESM consumers, including those using NodeNext module resolution.
