# Writing for the Redux Waypoint blog

Add one Markdown file directly to this directory. Its filename sets the URL. For example,
`blog/reading-route-data.md` appears at `/blog/reading-route-data`. Use lowercase words separated
by hyphens and keep the filename stable after publishing. The site skips this README.

```markdown
---
title: Reading route data
description: How a loader supplies data to a route component.
publishedAt: 2026-12-18T10:00:00-05:00
author: Tim Dorr
---

Write the opening paragraph here.

## A section heading

Continue the article here.
```

- **`title`** is required. The page uses it as the main heading, so start sections with `##`.
- **`publishedAt`** is required. Include the date, time with seconds, and either a UTC offset or
  `Z`. The example above and `2026-12-18T15:00:00Z` represent the same instant. Readers see
  the calendar date you wrote.
- **`description`** is optional. It appears under the title on the blog index and in social
  previews. Without it, previews use the title.
- **`author`** is optional. It appears alongside the date.

Use Markdown for links, images, tables, and blockquotes. Raw HTML appears as text. Add a language
like `tsx` to fenced code blocks for syntax highlighting. For local images, place files in
[`website/shared/public/`](../website/shared/public/) and link from the site root, for example
`![Compass](/redux-waypoint-compass.svg)`.

## Preview a post

After [setting up the workspace](../CONTRIBUTING.md), run `pnpm website:dev` from the repository root.
Open <http://localhost:5173/blog> and follow the title to your post. Check both themes using the
menu in the header. Run `pnpm website:build` to validate all posts, including scheduled ones.

Local and branch previews follow the same schedule as production. To read a scheduled post locally,
temporarily set `publishedAt` to a past time and restore the intended timestamp before committing.

## Publish or schedule

Open a pull request with the Markdown file and merge it into `main`. The
[website deployment](../website/README.md#deploy-waypointreduxjsorg) includes the post automatically.
A past timestamp publishes the post as soon as the deployment goes live.

To schedule a post, merge it ahead of its publication time. Until then, the index omits it and its URL
returns a 404. The first request at or after that time can read it without another deployment.
The Markdown is public on GitHub as soon as you push it.

Publishing a post is independent of npm packages, changelogs, and GitHub Releases.
