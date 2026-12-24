# Nested project workspace

The [project layout](./routes/project.tsx) exports `routeId = 'project'`. The overview calls
`useRouteData('project')` to display the layout's selection. The task list calls `routeData('project')`
in its selector to combine the project's loader result with its own tasks. Starring the project
updates both views through Redux.
