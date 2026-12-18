# Preparing a Redux Waypoint release

Start with a clean checkout at the latest commit on upstream `main`, a full Git history,
and an authenticated GitHub CLI (`gh auth login`). A detached worktree at that commit
works too. For forks, set `upstream` to the project repository or let the CLI use the
fork's parent. Release branches are pushed to `origin`.

Run `pnpm release` to see the current version, previous tag and change count, then
choose an increment or enter a version. To skip the prompt, use one of these commands.

| Command                      | Result                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `pnpm release 0.9.0`         | Prepare the first public release from `0.0.0`.                               |
| `pnpm release patch`         | Increment the patch version and generate a short announcement.               |
| `pnpm release patch --notes` | Increment the patch version and start an editorial draft.                    |
| `pnpm release minor`         | Increment the minor version, such as `0.9.0` to `0.10.0`, and start a draft. |
| `pnpm release major`         | Increment the major version and start a draft.                               |
| `pnpm release 1.2.3`         | Choose an exact, higher `X.Y.Z` version.                                     |

Add `--dry-run` to preview the files, changelog and announcement without writing
anything. Previews use the history through upstream `main` and the files in your checkout.
Add `--local` to create the release branch and prepare the files for editing
without committing, pushing or opening a PR.

The default command creates `release/vX.Y.Z`, updates all five packages together,
checks the files and lockfile, signs the commit with `git commit -S`, pushes and
opens a `Release vX.Y.Z` PR against `main`. Configure a Git signing key before
running it. Review and edit the generated files on that branch before merging.

## Changelog and release notes

The first release has a short introduction. After that, the [changelog](../../CHANGELOG.md)
lists merged PRs and direct commits since the previous version tag. PRs keep their
titles. The first matching category below wins. Use `skip-changelog` to omit a PR.
Contributors don't need to label PRs or write release entries.

| Category         | Labels                                           |
| ---------------- | ------------------------------------------------ |
| Breaking Changes | `breaking`, `breaking change`, `breaking-change` |
| Features         | `feature`, `enhancement`                         |
| Bug Fixes        | `bug`, `fix`                                     |
| Performance      | `performance`, `perf`                            |
| Documentation    | `documentation`, `docs`                          |
| Internal         | `dependencies`, `internal`, `ci`                 |
| Other Changes    | Unmatched or missing labels and direct commits   |

Routine patches use a summary of the categories in the changelog. For an editorial
announcement, edit `.github/releases/X.Y.Z.md`. Explain the highlights and any migration
steps, use whatever headings fit, and remove all authoring comments and unused
sections. Existing notes are preserved. The renderer adds the links automatically.

On the release branch, run `pnpm --silent release:body X.Y.Z` with the chosen version
to check the package versions and preview the final GitHub Release body. It rejects
unfinished drafts. Commit any edits to the PR.

## If main advances before merging

Each changelog entry records the last commit it covers in a hidden `Changes through`
comment. On the release branch, check it against the current tip of `main`. In a
fork, substitute `upstream` for `origin`.

```sh
git fetch origin main
pnpm --silent release:body X.Y.Z --base "$(git rev-parse FETCH_HEAD)"
```

If the changelog is stale, commit your edits to the release branch first. Preview
the same version from the updated `main` commit, then switch back to the PR.

```sh
git switch --detach FETCH_HEAD
pnpm release X.Y.Z --dry-run
git switch -
```

Update only that version's section in `CHANGELOG.md` from the preview. Keep any
manual edits, include the new entries and copy the updated comment. Leave
`.github/releases/X.Y.Z.md` in place. Repeat the check, then sign and push the
changelog update to the existing PR. Merging `main` alone won't refresh the list.

When validating a merged release, pass the SHA of `main` immediately **before**
the release landed to `--base`. For a push containing just the release PR, use
the push event's `before` SHA. This also works when GitHub rebases multiple commits.

## Resuming an interrupted release

Check `git status` and look for the release branch and PR before starting again.
If no branch was created, fix the reported problem and retry. Otherwise, continue
on the existing branch. For a remote-only branch, use
`git switch --track origin/release/vX.Y.Z`. Only `--dry-run` can preview a version
whose branch or PR already exists.

If signing fails, Git leaves the files staged and the CLI stops before pushing.
Fix the signing issue and retry with `git commit -S -m "Release vX.Y.Z"`.

Review the diff and finish any missing edits. After a failed check, run
`pnpm install --lockfile-only --frozen-lockfile --ignore-scripts` and preview the
release body again. As with `--local`, sign the release commit with the subject
`Release vX.Y.Z` and run `git push -u origin release/vX.Y.Z`. If the PR is missing,
open it against `main` with that title and links to the changelog and any editorial
notes on the branch.
