import { checkExamples } from './compiler.ts'
import { readExamples } from './examples.ts'

try {
  const examples = readExamples(process.argv[2] ?? 'docs')
  checkExamples(examples)

  if (examples.length) {
    console.log(`Checked ${examples.length} documentation example${examples.length === 1 ? '' : 's'}.`)
  } else {
    console.log('No TypeScript examples found.')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
