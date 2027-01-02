import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const source = join(root, 'design', 'tokens.css')
const target = join(root, 'src', 'content', 'overlay-tokens.ts')
const pageTarget = join(root, 'src', 'shared', 'dark-tokens.css')
const DESKTOP_TOKENS_COMMIT = '3fb7e10b0a109851eb0b5fa6d7926889fa58332a'
const DESKTOP_TOKENS_SHA256 = 'ce22fdf2e3845482c3dc672a29af66dabc4a1a363616ba22e62ae522a0e1f752'
const OVERLAY_TOKENS = [
  'type-2',
  'type-3',
  'weight-medium',
  'weight-bold',
  'surface',
  'text',
  'text-2',
  'text-muted',
  'control-active',
  'accent-link',
  'soft',
  'soft-hover',
  'soft-press',
  'off',
  'off-ink',
  'gold',
  'gold-hover',
  'gold-press',
  'gold-ink',
  'stage',
  'stage-ink',
  'focus-ring',
  'shadow-pop',
  'ease-out',
  'glide',
  't-press',
  't-fast',
  't-mid',
]

function declarations(block) {
  const found = new Map()
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    found.set(match[1], match[2].trim())
  }
  return found
}

function block(css, pattern) {
  const start = css.search(pattern)
  if (start < 0) throw new Error(`design/tokens.css has no block matching ${pattern}`)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    else if (css[index] === '}') {
      depth -= 1
      if (depth === 0) return css.slice(open + 1, index)
    }
  }
  throw new Error(`unterminated block matching ${pattern}`)
}

function sourceFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    if (['node_modules', 'dist', 'test-results'].includes(name)) return []
    const full = join(directory, name)
    if (statSync(full).isDirectory()) return sourceFiles(full)
    return /\.(css|svelte)$/.test(name) ? [full] : []
  })
}

function pixels(value) {
  return value.replace(/(-?[\d.]+)rem\b/g, (_, size) => `${Number(size) * 16}px`)
}

function collect() {
  const css = readFileSync(source, 'utf8')
  const light = declarations(block(css, /^:root \{/m))
  const dark = declarations(block(css, /^:root\[data-theme="dark"\] \{/m))
  const missing = OVERLAY_TOKENS.filter((name) => !light.has(name))
  if (missing.length > 0) {
    throw new Error(`design/tokens.css is missing overlay tokens: ${missing.join(', ')}`)
  }
  const pick = (map, fallback) => OVERLAY_TOKENS
    .map((name) => `    '${name}': '${pixels(map.get(name) ?? fallback.get(name))}',`)
    .join('\n')
  return { light: pick(light, light), dark: pick(dark, light) }
}

function render({ light, dark }) {
  return `// GENERATED FILE. Do not edit.
//
// Written from design/tokens.css. Run \`npm run design:tokens:sync\`;
// \`npm run design:tokens:check\` fails when stale. The prompt writes these
// values into its style sheet, because a page can change custom properties.

export const OVERLAY_TOKENS: Record<'light' | 'dark', Record<string, string>> = {
  light: {
${light}
  },
  dark: {
${dark}
  },
}
`
}

function renderPages() {
  const dark = block(readFileSync(source, 'utf8'), /^:root\[data-theme="dark"\] \{/m)
  const lines = dark.trim().split('\n').map((line) => line.trim() ? `    ${line.trim()}` : '').join('\n')
  return `/* GENERATED FILE. Do not edit. Written from design/tokens.css by npm run design:tokens:sync. */

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
${lines}
  }
}
`
}

const mode = process.argv[2]
const outputs = [
  ['src/content/overlay-tokens.ts', target, render(collect())],
  ['src/shared/dark-tokens.css', pageTarget, renderPages()],
]
if (mode === 'sync') {
  for (const [name, file, expected] of outputs) {
    writeFileSync(file, expected)
    console.log(`design tokens: wrote ${name}`)
  }
} else if (mode === 'check') {
  const digest = createHash('sha256').update(readFileSync(source)).digest('hex')
  if (digest !== DESKTOP_TOKENS_SHA256) {
    console.error(
      `design tokens: design/tokens.css no longer matches the desktop copy.\n` +
      `  desktop commit ${DESKTOP_TOKENS_COMMIT}\n` +
      `  expected sha256 ${DESKTOP_TOKENS_SHA256}\n` +
      `  actual sha256   ${digest}\n` +
      `Copy src-lattice/ui/design/tokens.css from the desktop repository again and update both constants in scripts/design-tokens.mjs.`,
    )
    process.exit(1)
  }

  for (const [name, file, expected] of outputs) {
    let actual
    try {
      actual = readFileSync(file, 'utf8')
    } catch {
      console.error(`design tokens: ${name} is missing. Run npm run design:tokens:sync.`)
      process.exit(1)
    }
    if (actual !== expected) {
      console.error(`design tokens: ${name} does not match design/tokens.css. Run npm run design:tokens:sync.`)
      process.exit(1)
    }
  }

  for (const retired of ['--border-input-focus', '--focus-glow', '--field-border-focus']) {
    if (readFileSync(source, 'utf8').includes(`${retired}:`)) {
      console.error(`design tokens: ${retired} is declared again. Focus is --field-ring alone; hover is --field-border-hover.`)
      process.exit(1)
    }
  }

  const overlay = readFileSync(join(root, 'src', 'content', 'overlay.ts'), 'utf8')
  const used = new Set([...overlay.matchAll(/var\(--([a-z0-9-]+)\)/g)].map((match) => match[1]))
  const unknown = [...used].filter((name) => !OVERLAY_TOKENS.includes(name))
  const unused = OVERLAY_TOKENS.filter((name) => !used.has(name))
  if (unknown.length > 0 || unused.length > 0) {
    if (unknown.length > 0) console.error(`design tokens: overlay.ts uses tokens its copy does not have: ${unknown.join(', ')}. Add them to OVERLAY_TOKENS.`)
    if (unused.length > 0) console.error(`design tokens: overlay.ts no longer uses: ${unused.join(', ')}. Remove them from OVERLAY_TOKENS.`)
    process.exit(1)
  }
  const hardcoded = overlay.match(/#[0-9a-fA-F]{6}/g)
  if (hardcoded) {
    console.error(`design tokens: overlay.ts hardcodes ${hardcoded.join(', ')}. Add the token to design/tokens.css and run npm run design:tokens:sync.`)
    process.exit(1)
  }

  const files = sourceFiles(join(root, 'src'))
  const local = declarations(readFileSync(source, 'utf8'))
  for (const file of files) for (const name of declarations(readFileSync(file, 'utf8')).keys()) local.set(name, '')

  const undefinedTokens = []
  const whiteOnTheme = []
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/var\(\s*--([a-z0-9-]+)\s*\)/g)) {
      if (!local.has(match[1])) undefinedTokens.push(`${relative(root, file)} uses --${match[1]}`)
    }
    for (const line of text.split('\n')) {
      if (!/color:\s*(#fff\b|#ffffff\b|white\b)/i.test(line)) continue
      if (!/background(-color)?:\s*var\(--/.test(line)) continue
      whiteOnTheme.push(`${relative(root, file)}: ${line.trim().slice(0, 90)}`)
    }
  }
  if (undefinedTokens.length) {
    console.error(`design tokens: the extension references custom properties nothing defines, so those declarations silently do not apply:\n  ${undefinedTokens.join('\n  ')}`)
    process.exit(1)
  }
  if (whiteOnTheme.length) {
    console.error(`design tokens: hardcoded white over a themed background:\n  ${whiteOnTheme.join('\n  ')}`)
    process.exit(1)
  }

  console.log('design tokens: both generated files match the desktop snapshot and the overlay uses its copy')
} else {
  console.error('Usage: node scripts/design-tokens.mjs sync|check')
  process.exit(2)
}
