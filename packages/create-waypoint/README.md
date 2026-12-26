# 🧭 Create Redux Waypoint

Create a React and TypeScript app with Vite and the Waypoint production server. Choose **Minimal** for a single
page, or **Start from an example** to explore a working app.

```sh
pnpm create @reduxjs/waypoint@latest my-app
cd my-app
pnpm dev
```

Or use npm.

```sh
npm create @reduxjs/waypoint@latest my-app
cd my-app
npm run dev
```

Omit the directory to choose it interactively, or use `.` for the current directory. Start with an empty directory.
An existing `.git` is fine.

## Start from an example

Pass an [example directory name](https://github.com/reduxjs/redux-waypoint/tree/main/examples) to
`--template` (`-t`) to skip the picker. With npm, put CLI options after `--`.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template managed-components
```

```sh
npm create @reduxjs/waypoint@latest my-app -- --template forms
```

The CLI bundles the examples. Run `pnpm create @reduxjs/waypoint@latest --help` to list the templates
in that version.

## Skip the prompts

```sh
pnpm create @reduxjs/waypoint@latest my-app --yes --no-git
```

`--yes` (`-y`) accepts the defaults for any remaining questions. The CLI defaults to Minimal, installs dependencies
and initializes Git unless you're already in a repository. Use `--no-install` to install later or `--no-git` to skip Git.
