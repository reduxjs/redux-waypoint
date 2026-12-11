import type { SourceMapInput } from '@jridgewell/trace-mapping'

import { originalPositionFor, sourceContentFor, TraceMap } from '@jridgewell/trace-mapping'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

import { parseModuleId } from './module-ids'

/** Parser offsets and source map columns count UTF-16 code units. Lines in Vite diagnostics start at one. */
function positionAt(code: string, start: number) {
  const lines = code.slice(0, start).split('\n')

  return { line: lines.length, column: lines.at(-1)!.length }
}

function codeFrame(source: string, line: number, column: number) {
  const text = source.split(/\r?\n/)[line - 1] ?? ''
  const indent = text.slice(0, column).replace(/[^\t]/g, ' ')

  return `${line} | ${text}\n${' '.repeat(String(line).length)} | ${indent}^`
}

/** Trace only on failure. The splitter operates on JavaScript, but its diagnostics should point into the author's TSX. */
export function moduleDiagnostic(message: string, file: string, code: string, start: number, map?: SourceMapInput) {
  const generated = positionAt(code, start)

  if (map) {
    const trace = new TraceMap(map)
    const original = originalPositionFor(trace, generated)
    if (original.source !== null) {
      const source = parseModuleId(original.source).file
      const sourceFile = normalizePath(
        source.startsWith('file:') ? fileURLToPath(source) : resolve(dirname(file), source),
      )
      const loc = { file: sourceFile, line: original.line, column: original.column }

      let content = sourceContentFor(trace, original.source)
      if (content === null && sourceFile === file) {
        try {
          content = readFileSync(file, 'utf8')
        } catch {
          // A virtual module or a file removed during a rebuild may only have generated source.
        }
      }

      const frame =
        content === null
          ? `Transformed JavaScript\n${codeFrame(code, generated.line, generated.column)}`
          : codeFrame(content, loc.line, loc.column)

      return { message, loc, generated, frame }
    }
  }

  return { message, loc: { file, ...generated }, generated, frame: codeFrame(code, generated.line, generated.column) }
}
