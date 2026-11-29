# Basic document rendering

From the repository root, run:

```sh
pnpm install
pnpm --filter waypoint-example-basic start
```

Open [the example](http://127.0.0.1:3000) and follow the links to
`/projects/42` or `/projects/caf%C3%A9`. Each request renders a complete HTML
document. The projects layout stays in the route chain, and its child receives
the decoded project ID. Set `PORT` to use another port.
