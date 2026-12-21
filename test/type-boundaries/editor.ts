import type { Readable } from 'node:stream'

import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

type Reply = {
  id?: number | string
  method?: string
  params?: { items: unknown[] }
  result?: unknown
  error?: { message: string }
}

/** LSP messages have byte-counted bodies. One stdout chunk can contain part of a message or several messages. */
async function* replies(stdout: Readable) {
  let buffer = Buffer.alloc(0)

  for await (const chunk of stdout) {
    buffer = Buffer.concat([buffer, chunk])
    let separator: number

    while ((separator = buffer.indexOf('\r\n\r\n')) !== -1) {
      const header = buffer.toString('ascii', 0, separator)
      const length = header.match(/Content-Length: (\d+)/i)?.[1]
      assert.ok(length, 'Missing LSP Content-Length')

      const end = separator + 4 + Number(length)
      if (buffer.length < end) break

      const message: Reply = JSON.parse(buffer.toString('utf8', separator + 4, end))
      buffer = buffer.subarray(end)

      if (message.id !== undefined) yield message
    }
  }
}

/** Send one editor request at a time to the installed native language server. */
async function startEditor(root: string, tsc: string) {
  const child = spawn(process.execPath, [tsc, '--lsp', '--stdio'], {
    cwd: root,
    stdio: 'pipe',
  })

  await once(child, 'spawn')
  const closed = once(child, 'close')

  // Give each request its own deadline. One session can run several expensive diagnostics.
  const deadline = setTimeout(() => {
    child.stdin.end()
    child.kill()
  }, 30_000)

  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
  })

  const responses = replies(child.stdout)
  let sequence = 0

  function write(message: object) {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })

    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }

  function send(method: string, params: unknown) {
    write({ method, params })
  }

  async function request<Result>(method: string, params: unknown) {
    deadline.refresh()
    write({ method, params, id: ++sequence })

    for (;;) {
      const { value, done } = await responses.next()
      assert.ok(!done, `Language server ${child.killed ? 'timed out' : 'closed'} during ${method}: ${stderr}`)

      if (value.method) {
        // Acknowledge registrations, including file watchers, and use the server's default workspace settings.
        const result = value.method === 'workspace/configuration' ? value.params?.items.map(() => null) : null
        write({ id: value.id, result })
        continue
      }

      assert.equal(value.id, sequence)
      if (value.error) throw new Error(`${method}: ${value.error.message}`)

      return value.result as Result
    }
  }

  async function close() {
    try {
      if (child.killed || child.exitCode !== null || child.signalCode !== null) return

      await request('shutdown', undefined)
      send('exit', undefined)
      deadline.refresh()
    } finally {
      child.stdin.end()
      await responses.return(undefined)
      await closed
      clearTimeout(deadline)
    }

    assert.ok(!child.killed, `Language server timed out after exit notification: ${stderr}`)
  }

  return { request, send, close }
}

type DiagnosticReport = { items: { code: number; message: string }[] }
type Mode = 'live' | 'declarations missing' | 'declarations built'

const expectedDiagnostics: Record<Mode, number[]> = {
  live: [],
  'declarations missing': [2591, 2591, 6305],
  'declarations built': [2591, 2591],
}

/** Check the suggestions inside the string literal, before the developer has typed a destination. */
async function checkRouteCompletions(
  editor: Awaited<ReturnType<typeof startEditor>>,
  file: string,
  prefixes: string[],
  example = '/projects/:projectId',
  expected = ['/about', '/projects/:projectId/files/*'],
) {
  const textDocument = { uri: pathToFileURL(file).href }
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n')

  editor.send('textDocument/didOpen', {
    textDocument: { ...textDocument, languageId: 'typescriptreact', version: 1, text },
  })

  for (const prefix of prefixes) {
    const line = lines.findIndex((source) => source.includes(prefix + example))
    assert.ok(line >= 0, `Missing completion probe for ${prefix}`)

    const position = { line, character: lines[line]!.indexOf(prefix) + prefix.length }
    const result = await editor.request<{ items: { label: string }[] }>('textDocument/completion', {
      textDocument,
      position,
    })
    const labels = result.items.map(({ label }) => label)

    for (const route of expected) assert.ok(labels.includes(route), `Missing ${route} for ${prefix}: ${labels}`)
  }
}

/** Exercise the application project before any declarations have been emitted. */
async function checkAuthoring(editor: Awaited<ReturnType<typeof startEditor>>, root: string) {
  for (const { file, access, declaration, hover } of [
    {
      file: 'routes/todos.tsx',
      access: 'loaderData.count',
      declaration: 'count: Promise.resolve(3)',
      hover: 'count: Promise<number>',
    },
    {
      file: 'components/card.tsx',
      access: 'props.productId',
      declaration: 'productId: string',
      hover: 'productId: string',
    },
    { file: 'unlisted.tsx', access: 'params.id', hover: 'string | undefined' },
  ]) {
    const path = join(root, 'authoring', file)
    const textDocument = { uri: pathToFileURL(path).href }
    const text = readFileSync(path, 'utf8')
    const lines = text.split('\n')

    function positionAt(search: string, offset: string) {
      const line = lines.findIndex((source) => source.includes(search))
      assert.ok(line >= 0, `Missing ${search} in ${file}`)
      return { line, character: lines[line]!.indexOf(search) + offset.length }
    }

    editor.send('textDocument/didOpen', {
      textDocument: { ...textDocument, languageId: 'typescriptreact', version: 1, text },
    })

    const diagnostics = async () =>
      (await editor.request<DiagnosticReport>('textDocument/diagnostic', { textDocument })).items
    assert.deepEqual(await diagnostics(), [])

    const [receiver, field] = access.split('.')
    assert.ok(field)
    const position = positionAt(access, receiver + '.')
    const info = await editor.request<{ contents: { value: string } }>('textDocument/hover', { textDocument, position })
    assert.ok(info.contents.value.includes(hover), info.contents.value)

    if (!declaration) {
      // Remove the suppression comments in the editor to check the advice on unbound field accesses.
      editor.send('textDocument/didChange', {
        textDocument: { ...textDocument, version: 2 },
        contentChanges: [{ text: text.replaceAll('@ts-expect-error', '') }],
      })
      const messages = (await diagnostics()).map(({ message }) => message).join('\n')
      assert.match(messages, /heading.*pass typeof loader/)
      assert.match(messages, /setDone.*Route.Props/)
      assert.match(messages, /amount.*Pass Inputs to Component.LoaderArgs/)
      continue
    }

    const locations = await editor.request<{ uri: string; range: { start: { line: number } } }[]>(
      'textDocument/definition',
      { textDocument, position },
    )

    // The server can encode the drive colon and lowercase the drive letter on Windows.
    const declarationLine = positionAt(declaration, '').line
    assert.ok(
      locations.some(
        ({ uri, range }) => relative(fileURLToPath(uri), path) === '' && range.start.line === declarationLine,
      ),
      JSON.stringify(locations),
    )

    if (file === 'routes/todos.tsx') {
      const result = await editor.request<{ items: { label: string }[] }>('textDocument/completion', {
        textDocument,
        position: positionAt("Route.Action<'setDone'>", "Route.Action<'"),
      })
      assert.ok(result.items.some(({ label }) => label === 'setDone'))
    }

    editor.send('textDocument/didChange', {
      textDocument: { ...textDocument, version: 2 },
      contentChanges: [{ text: text.replace(declaration, declaration.replace(field, 'renamed')) }],
    })
    const updated = await diagnostics()
    assert.ok(
      updated.some(({ code, message }) => code === 2339 && message.includes(field)),
      JSON.stringify(updated),
    )
  }
}

async function inspect(root: string, tsc: string, mode: Mode) {
  const rootUri = pathToFileURL(root).href
  const browser = join(root, 'browser', 'project.tsx')
  const server = join(root, 'server', 'project.tsx')
  const textDocument = { uri: pathToFileURL(browser).href }
  const serverUri = pathToFileURL(server).href

  // Open real application source with two additional, unsaved browser-global lookups.
  const browserText = readFileSync(browser, 'utf8') + '\nvoid process.pid\nvoid Buffer.byteLength\n'
  const serverText = readFileSync(server, 'utf8')
  const lines = browserText.split('\n')
  const line = lines.findIndex((text) => text.includes('loaderData.revision'))
  assert.ok(line >= 0, 'Missing browser field probe')

  const position = { line, character: lines[line]!.indexOf('loaderData.revision') + 'loaderData.'.length }

  const editor = await startEditor(root, tsc)

  try {
    await editor.request('initialize', {
      processId: process.pid,
      rootUri,
      workspaceFolders: [{ name: 'consumer', uri: rootUri }],
      capabilities: {
        textDocument: { diagnostic: {}, hover: { contentFormat: ['markdown'] }, completion: {} },
        // Watch files for the server, as editors do. Without this, TypeScript 7.0 starts its own watcher on Windows and
        // macOS, and closing it during shutdown can hang or panic. Nothing on disk changes while a session is open.
        workspace: { didChangeWatchedFiles: { dynamicRegistration: true } },
      },
    })

    editor.send('initialized', {})
    editor.send('textDocument/didOpen', {
      textDocument: { ...textDocument, languageId: 'typescriptreact', version: 1, text: browserText },
    })

    const diagnostics = async () =>
      (await editor.request<DiagnosticReport>('textDocument/diagnostic', { textDocument })).items

    const initial = await diagnostics()
    const missing = mode === 'declarations missing'
    const codes = initial.map(({ code }) => code).sort((a, b) => a - b)

    assert.deepEqual(codes, expectedDiagnostics[mode], JSON.stringify(initial))

    const hover = await editor.request<{ contents: { value: string } }>('textDocument/hover', {
      textDocument,
      position,
    })
    const locations = await editor.request<{ uri: string }[]>('textDocument/definition', { textDocument, position })

    if (missing) {
      assert.match(hover.contents.value, /\bany\b/)
      assert.deepEqual(locations, [])
      return
    }

    assert.match(hover.contents.value, /revision: number/)

    if (mode === 'live') {
      await checkRouteCompletions(
        editor,
        join(root, 'authoring', 'named.tsx'),
        ["routeData('", "useRouteData('"],
        'todos',
        ['todos', 'report'],
      )
      await checkAuthoring(editor, root)
      await checkRouteCompletions(editor, join(root, 'registered', 'links.tsx'), [
        '<Link to="',
        "navigate('",
        "routeData<Project>('",
        "useRouteData<Project>('",
      ])
      await checkRouteCompletions(editor, join(root, 'registered', 'redirect.tsx'), ["redirect('"])
    }

    // Source redirects on a clean checkout and declaration maps after a build both navigate to the loader.
    assert.ok(
      locations.some(({ uri }) => relative(fileURLToPath(uri), server) === ''),
      JSON.stringify(locations),
    )

    const edited = serverText.replace('revision: 1', 'version: 1')
    assert.notEqual(edited, serverText)

    editor.send('textDocument/didOpen', {
      textDocument: { uri: serverUri, languageId: 'typescriptreact', version: 1, text: serverText },
    })
    editor.send('textDocument/didChange', {
      textDocument: { uri: serverUri, version: 2 },
      contentChanges: [{ text: edited }],
    })

    const updated = await diagnostics()
    assert.equal(
      updated.some(({ code, message }) => code === 2339 && message.includes("'revision'")),
      mode === 'live',
      JSON.stringify(updated),
    )
  } finally {
    await editor.close()
  }
}

/** Compare a clean editor with a declaration-backed editor in the disposable consumer. */
export async function checkEditor(root: string, tsc: string) {
  assert.ok(!existsSync(join(root, 'dist', 'server', 'project.d.ts')), 'Expected a fresh consumer')

  const browserConfig = join(root, 'browser', 'tsconfig.json')
  const original = readFileSync(browserConfig, 'utf8')

  await inspect(root, tsc, 'live')

  try {
    const config = JSON.parse(original)
    config.compilerOptions.disableSourceOfProjectReferenceRedirect = true
    writeFileSync(browserConfig, JSON.stringify(config))
    await inspect(root, tsc, 'declarations missing')

    execFileSync(process.execPath, [tsc, '-b'], { cwd: root, stdio: 'inherit' })
    await inspect(root, tsc, 'declarations built')
    checkBrowserLint(root)
  } finally {
    writeFileSync(browserConfig, original)
  }
}

/** Replay the same unqualified, qualified, and locally shadowed names on either side of the file boundary. */
function checkBrowserLint(root: string) {
  const code = [
    'export const bare = [process.pid, Buffer.byteLength]',
    'export const qualified = [globalThis.process.pid, globalThis.Buffer.byteLength]',
    'export const local = (process: string, Buffer: number) => [process, Buffer]',
  ].join('\n')
  const files = ['browser/lint-control.tsx', 'server/lint-control.tsx']
  for (const file of files) writeFileSync(join(root, file), code)

  copyFileSync(new URL('./editor-oxlint.json', import.meta.url), join(root, 'editor-oxlint.json'))

  const oxlint = join(dirname(fileURLToPath(import.meta.resolve('oxlint/package.json'))), 'bin/oxlint')
  const run = spawnSync(process.execPath, [oxlint, '-c', 'editor-oxlint.json', '-f', 'json', ...files], {
    cwd: root,
    encoding: 'utf8',
  })

  if (run.error) throw run.error
  assert.equal(run.status, 1, run.stderr || run.stdout)

  const { diagnostics }: { diagnostics: { code: string; filename: string; labels: { span: { line: number } }[] }[] } =
    JSON.parse(run.stdout)

  for (const entry of diagnostics) {
    assert.equal(entry.code, 'eslint(no-restricted-globals)')
    assert.equal(relative(resolve(root, entry.filename), join(root, files[0]!)), '')
  }

  assert.deepEqual(diagnostics.map((entry) => entry.labels[0]?.span.line).sort(), [1, 1, 2, 2])
}
