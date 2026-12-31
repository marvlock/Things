// Builds public/registry from app/components/ui, so installs always match the source.
// `--check` changes nothing and fails if the files are out of date.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"

const BASE_URL = process.env.REGISTRY_URL ?? "https://things.marvlock.com/registry"
const UI_DIR = "app/components/ui"
const OUT_DIR = "public/registry"
const checkOnly = process.argv.includes("--check")

// Every project already has these, or they are part of the framework.
const PROVIDED = new Set(["react", "react-dom", "next"])

function buildComponent(name) {
  const content = readFileSync(`${UI_DIR}/${name}.tsx`, "utf8")
  const imports = [...content.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1])

  // clsx and tailwind-merge are what `cn` in lib/utils needs.
  const dependencies = new Set(["clsx", "tailwind-merge"])
  const registryDependencies = new Set()
  for (const path of imports) {
    if (path.startsWith("./")) registryDependencies.add(`${BASE_URL}/ui/${path.slice(2)}.json`)
    else if (!path.startsWith("@/") && !PROVIDED.has(path.split("/")[0])) dependencies.add(path)
  }

  return {
    $schema: "https://ui.shadcn.com/schema/registry-item.json",
    name,
    type: "registry:ui",
    dependencies: [...dependencies].sort(),
    ...(registryDependencies.size > 0 && { registryDependencies: [...registryDependencies].sort() }),
    files: [
      { path: `ui/${name}.tsx`, content, type: "registry:ui", target: `components/ui/${name}.tsx` },
    ],
  }
}

/** The colours, read from the site's own stylesheet. */
function buildTheme() {
  const css = readFileSync("app/globals.css", "utf8")
  const readVariables = (selector) => {
    const block = css.match(new RegExp(`\\n\\s*${selector}\\s*\\{([^}]*)\\}`))
    if (!block) throw new Error(`No ${selector} block in app/globals.css`)
    return Object.fromEntries(
      [...block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value.trim()]),
    )
  }

  return {
    $schema: "https://ui.shadcn.com/schema/registry-item.json",
    name: "theme",
    type: "registry:theme",
    cssVars: { light: readVariables(":root"), dark: readVariables("\\.dark") },
  }
}

const components = readdirSync(UI_DIR)
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => buildComponent(file.replace(".tsx", "")))
const theme = buildTheme()

const index = {
  $schema: "https://ui.shadcn.com/schema/registry.json",
  name: "things",
  homepage: "https://things.marvlock.com",
  items: [theme, ...components].map((item) => ({
    ...item,
    $schema: undefined,
    // The index lists the files. Their content is in each item's own file.
    files: item.files?.map((file) => ({ ...file, content: undefined })),
  })),
}

const outputs = new Map([
  [`${OUT_DIR}/index.json`, index],
  [`${OUT_DIR}/theme.json`, theme],
  ...components.map((item) => [`${OUT_DIR}/ui/${item.name}.json`, item]),
])

const outdated = []
mkdirSync(`${OUT_DIR}/ui`, { recursive: true })
for (const [path, value] of outputs) {
  const text = `${JSON.stringify(value, null, 2)}\n`
  let current = ""
  try {
    current = readFileSync(path, "utf8")
  } catch {
    // The file does not exist yet.
  }
  if (current === text) continue
  outdated.push(path)
  if (!checkOnly) writeFileSync(path, text)
}

if (checkOnly && outdated.length > 0) {
  console.error(`Out of date:\n${outdated.join("\n")}\n\nRun npm run registry:build.`)
  process.exit(1)
}
console.log(checkOnly ? "The registry is up to date." : `Updated ${outdated.length} registry files.`)
