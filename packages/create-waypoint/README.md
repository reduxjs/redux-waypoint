# 🧭 Create Redux Waypoint

Create a React and TypeScript app with a single route, Vite, and the Waypoint production server.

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

The CLI installs dependencies and initializes Git by default, skipping Git inside an existing repository.
Use `--yes` to accept the defaults, `--no-install` to install later, or `--no-git` to skip Git.
With npm, put CLI options after `--`.

```sh
pnpm create @reduxjs/waypoint@latest my-app --yes --no-git
npm create @reduxjs/waypoint@latest my-app -- --yes --no-git
```

Run `create-waypoint --help` for all options.
