import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const mode = process.argv[2]
if (mode !== 'check' && mode !== 'sync') {
  console.error('Usage: node scripts/version-contract.mjs check|sync')
  process.exit(2)
}

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const semverPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

async function readJson(path, label) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`, { cause: error })
  }
}

function requireVersion(value, label) {
  if (typeof value !== 'string' || !semverPattern.test(value)) {
    throw new Error(`${label} must contain a SemVer version.`)
  }
  return value
}

async function main() {
  const pkg = await readJson(join(root, 'package.json'), 'package.json')
  const version = requireVersion(pkg.version, 'package.json')
  const files = ['package-lock.json', 'manifests/chrome.json', 'manifests/edge.json', 'manifests/firefox.json']
  const changes = []
  for (const label of files) {
    const path = join(root, label)
    const data = await readJson(path, label)
    const entries = label === 'package-lock.json' ? [data, data.packages?.['']] : [data]
    const stale = entries.filter((entry) => requireVersion(entry?.version, label) !== version)
    if (!stale.length) continue
    for (const entry of stale) entry.version = version
    changes.push({ label, path, data })
  }
  if (mode === 'check' && changes.length) {
    throw new Error(`Extension version ${version} differs in ${changes.map(({ label }) => label).join(', ')}. Run npm run version:sync.`)
  }
  for (const { path, data } of changes) {
    await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  }
  console.log(`Extension package, lockfile and manifests use ${version}.`)
}

main().catch((error) => {
  console.error(`Extension version contract failed: ${error.message}`)
  process.exitCode = 1
})
