import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { tsc, withConsumer } from './stage.ts'

type Mode = 'raw' | 'structural'
type Sample = { ms: number; instantiations: number }
type Measurement = { mode: Mode; directory: string; cold: Sample[]; edit: Sample[] }

function median(times: number[]) {
  return Math.round(times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!)
}

function summarize(samples: Sample[]) {
  const ms = median(samples.map((sample) => sample.ms))
  const instantiations = median(samples.map((sample) => sample.instantiations))

  return `${ms} ms (${instantiations} type instantiations)`
}

function loaderSource(route: number, mode: Mode, field = 'title') {
  const record = `{
    project: Promise.resolve({ id, ${field}: 'Project ${route}', updated: new Date(), bytes: new Uint8Array(8) }),
    activity: { entries: Promise.resolve([{ pathname: store.getState().waypoint.pathname }]) },
  }`

  return `import type { LoaderArgs } from '@reduxjs/waypoint'
${mode === 'structural' ? "import { structural } from './structural'" : ''}
type Module = typeof import('./route-${route}')

export function loader({ params, store }: LoaderArgs<Module>) {
  const id = params.id ?? '${route}'
  return ${mode === 'structural' ? `structural(${record})` : record}
}
`
}

function componentSource(route: number) {
  return `import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'
type Module = typeof import('../server/route-${route}') & { select: typeof select }
type State = ReturnType<LoaderArgs<Module>['store']['getState']>

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  return {
    project: loaderData.project,
    count: read(loaderData.activity.entries).length,
    pathname: state.waypoint.pathname,
  }
}

export default function Project({ data }: RouteProps<Module>) {
  return <p>{data.project.title}: {data.project.updated.toISOString()} ({data.count})</p>
}
`
}

function writeProjects(consumer: string, directory: string, count: number, mode: Mode) {
  for (const side of ['server', 'browser']) {
    mkdirSync(join(directory, side), { recursive: true })
    const config = {
      extends: `../../${side}/tsconfig.json`,
      compilerOptions: { rootDir: '.', outDir: `../dist/${side}`, tsBuildInfoFile: `../dist/${side}.tsbuildinfo` },
      include: ['*.ts', '*.tsx'],
      references: side === 'browser' ? [{ path: '../server' }] : [],
    }

    writeFileSync(join(directory, side, 'tsconfig.json'), JSON.stringify(config))
  }

  const solution = { files: [], references: [{ path: 'server' }, { path: 'browser' }] }
  writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify(solution))
  copyFileSync(join(consumer, 'server/structural.ts'), join(directory, 'server/structural.ts'))

  for (let route = 0; route < count; route++) {
    writeFileSync(join(directory, `server/route-${route}.ts`), loaderSource(route, mode))
    writeFileSync(join(directory, `browser/route-${route}.tsx`), componentSource(route))
  }
}

function measureBuild(directory: string, edited: boolean): Sample {
  const start = performance.now()
  const build = spawnSync(process.execPath, [tsc, '-b', '--pretty', 'false', '--extendedDiagnostics'], {
    cwd: directory,
    encoding: 'utf8',
  })
  const ms = performance.now() - start

  if (build.error) throw build.error

  const output = build.stdout + build.stderr

  if (edited) {
    assert.ok(build.status, 'Editing the loader should invalidate the dependent component')
    assert.match(output, /browser[/\\]route-0\.tsx\(\d+,\d+\): error TS2339: Property 'title'/)
    assert.equal(output.match(/error TS\d+:/g)?.length, 1, output)
  } else {
    assert.equal(build.status, 0, output)
  }

  const count = output.match(/^Aggregate Instantiations:\s+(\d+)/m)
  assert.ok(count, output)

  return { ms, instantiations: Number(count[1]) }
}

/** Use portable records in both variants to isolate the cost of structural projection.
 * Cold builds start with empty compiler outputs on a warm filesystem. Timings include startup and both projects.
 */
function benchmark(consumer: string) {
  for (const count of [100, 500]) {
    const modes: Mode[] = ['raw', 'structural']
    const projects: Measurement[] = modes.map((mode) => ({
      mode,
      directory: join(consumer, `bench-${count}-${mode}`),
      cold: [],
      edit: [],
    }))

    for (const { directory, mode } of projects) writeProjects(consumer, directory, count, mode)
    for (let run = 0; run < 6; run++) {
      // Alternate which projection runs first. Discard the first pair to warm the machine.
      for (const { directory, mode, cold, edit } of run % 2 === 0 ? projects : [...projects].reverse()) {
        const loader = join(directory, 'server/route-0.ts')

        rmSync(join(directory, 'dist'), { recursive: true, force: true })
        writeFileSync(loader, loaderSource(0, mode))
        const initial = measureBuild(directory, false)

        writeFileSync(loader, loaderSource(0, mode, 'editedTitle'))
        const incremental = measureBuild(directory, true)

        if (run > 0) {
          cold.push(initial)
          edit.push(incremental)
        }
      }
    }

    for (const { mode, cold, edit } of projects) {
      console.log(`${count} routes, ${mode}: cold ${summarize(cold)}, loader edit ${summarize(edit)} (median of 5)`)
    }
  }
}

// Run after pnpm pack:check with node test/type-boundaries/bench.ts.
await withConsumer(benchmark)
