/**
 * No-secret evidence helpers: a text reference index and the checks-job CLI.
 * The index is data. Nothing in it is executed.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { diffIamStatements } from './lib/openai-review/iam-diff.mjs'

const EXPORT_RE =
  /export\s+(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g

function regexSymbols(root, files) {
  /** @type {Record<string, Array<{ file: string, line: number, kind: string }>>} */
  const symbols = {}
  const texts = []
  for (const file of files) {
    const abs = join(root, file)
    if (!existsSync(abs)) continue
    let text = ''
    try {
      text = readFileSync(abs, 'utf8')
    } catch {
      continue
    }
    texts.push({ file, text })
    text.split('\n').forEach((line, index) => {
      for (const match of line.matchAll(EXPORT_RE)) {
        symbols[match[1]] ||= []
        symbols[match[1]].push({ file, line: index + 1, kind: 'export' })
      }
    })
  }
  for (const { file, text } of texts) {
    const lines = text.split('\n')
    for (const name of Object.keys(symbols)) {
      lines.forEach((line, index) => {
        if (!new RegExp(`\\b${name}\\b`).test(line)) return
        if (symbols[name].some((hit) => hit.file === file && hit.line === index + 1)) return
        symbols[name].push({ file, line: index + 1, kind: 'use' })
      })
    }
  }
  return symbols
}

function loadTypescript(root) {
  const require = createRequire(join(root, 'package.json'))
  for (const spec of ['typescript', './web/node_modules/typescript', './backend/node_modules/typescript']) {
    try {
      return spec.startsWith('.') ? require(join(root, spec)) : require(spec)
    } catch {
      /* try the next location */
    }
  }
  return null
}

function typescriptSymbols(root, files) {
  const ts = loadTypescript(root)
  if (!ts?.createLanguageService) return null
  const names = files.filter((file) => existsSync(join(root, file)))
  if (!names.length) return null
  const options = { allowJs: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  const servicesHost = {
    getScriptFileNames: () => names.map((file) => join(root, file)),
    getScriptVersion: () => '0',
    getScriptSnapshot: (fileName) => {
      if (!existsSync(fileName)) return undefined
      return ts.ScriptSnapshot.fromString(readFileSync(fileName, 'utf8'))
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: (opts) => ts.getDefaultLibFilePath(opts),
    fileExists: existsSync,
    readFile: (fileName) => readFileSync(fileName, 'utf8'),
  }
  const service = ts.createLanguageService(servicesHost, ts.createDocumentRegistry())
  /** @type {Record<string, Array<{ file: string, line: number, kind: string }>>} */
  const symbols = {}
  for (const file of names) {
    const abs = join(root, file)
    const source = service.getProgram()?.getSourceFile(abs)
    if (!source) continue
    const text = source.getFullText()
    for (const match of text.matchAll(EXPORT_RE)) {
      const pos = match.index + match[0].lastIndexOf(match[1])
      const refs = service.findReferences(abs, pos) || []
      symbols[match[1]] = refs.flatMap((entry) =>
        entry.references.map((ref) => {
          const refSource = service.getProgram()?.getSourceFile(ref.fileName)
          const line = refSource
            ? ts.getLineAndCharacterOfPosition(refSource, ref.textSpan.start).line + 1
            : 1
          const refFile = ref.fileName.startsWith(root) ? ref.fileName.slice(root.length + 1) : ref.fileName
          return { file: refFile, line, kind: ref.isDefinition ? 'export' : 'use' }
        }),
      )
    }
  }
  return symbols
}

export function buildReferenceIndex(root, files) {
  try {
    const symbols = typescriptSymbols(root, files)
    if (symbols && Object.keys(symbols).length) return { method: 'typescript', symbols }
  } catch {
    /* regex fallback */
  }
  return { method: 'text', symbols: regexSymbols(root, files) }
}

const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/
const SKIP_DIR = new Set(['node_modules', 'dist', 'coverage', '.git', 'cdk.out', 'results'])
const SOURCE_ROOTS = ['web/src', 'backend/src', 'backend/lib', 'shared/src', 'scripts']
const MAX_REFERENCE_FILES = 1500

/** Source files a changed export's callers can live in, not only the diff. */
export function listRepoSources(root) {
  const out = []
  const walk = (rel) => {
    const abs = join(root, rel)
    if (!existsSync(abs)) return
    let entries = []
    try {
      entries = readdirSync(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (SKIP_DIR.has(entry.name)) continue
      const child = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(child)
      else if (SOURCE_EXT.test(entry.name)) out.push(child)
    }
  }
  for (const dir of SOURCE_ROOTS) walk(dir)
  return out.sort()
}

function writeIndex(root, files) {
  const outDir = process.env.CHECKS_OUT_DIR || join(root, '.ai-review-checks')
  mkdirSync(outDir, { recursive: true })
  const capped = files.slice(0, MAX_REFERENCE_FILES)
  const index = buildReferenceIndex(root, capped)
  writeFileSync(join(outDir, 'references.json'), JSON.stringify(index))
  const omitted = files.length - capped.length
  console.log(
    `references method=${index.method} symbols=${Object.keys(index.symbols).length} files=${capped.length}${
      omitted > 0 ? ` omitted=${omitted}` : ''
    }`,
  )
}

function runBudget(root) {
  const build = spawnSync('npm', ['run', 'build', '-w', '@movenest/web'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 4 * 60_000,
  })
  if (build.status !== 0) {
    console.log(build.stdout || '')
    console.error(build.stderr || build.error?.message || 'web build failed')
    process.exit(build.status || 1)
  }
  const budget = spawnSync('npm', ['run', 'budget'], { cwd: root, encoding: 'utf8', timeout: 60_000 })
  console.log(budget.stdout || '')
  console.error(budget.stderr || '')
  process.exit(budget.status || 0)
}

function runIam() {
  const beforeFile = process.env.IAM_BEFORE_FILE
  const afterFile = process.env.IAM_AFTER_FILE
  if (!beforeFile || !afterFile || !existsSync(beforeFile) || !existsSync(afterFile)) {
    console.log('AI_REVIEW_CHECK_STATUS=skipped')
    console.log('skipped: no synthesized IAM templates in this job')
    process.exit(0)
  }
  const before = JSON.parse(readFileSync(beforeFile, 'utf8'))
  const after = JSON.parse(readFileSync(afterFile, 'utf8'))
  const diff = diffIamStatements(before, after)
  console.log(JSON.stringify(diff, null, 2))
  process.exit(diff.widened.length ? 1 : 0)
}

function main() {
  const [mode, ...files] = process.argv.slice(2)
  const root = process.env.REPO_ROOT || process.cwd()
  if (mode === 'references') {
    const names = files.includes('--repo') || files.length === 0 ? listRepoSources(root) : files
    writeIndex(root, names.filter((file) => file !== '--repo'))
    return
  }
  if (mode === 'budget') {
    runBudget(root)
    return
  }
  if (mode === 'iam') {
    runIam()
    return
  }
  console.error(`unknown evidence mode ${mode}`)
  process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
