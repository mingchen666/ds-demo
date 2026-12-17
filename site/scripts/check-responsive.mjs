import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const siteDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDirectory = path.join(siteDirectory, 'public')
const repositoryDirectory = path.resolve(siteDirectory, '..')
const requiredFiles = [
  'index.html',
  'download/index.html',
  'changelog/index.html',
  'docs/index.html',
  'update.json',
  'styles.css',
  'docs.css',
  '_headers',
]

const fail = (message) => {
  throw new Error('[site check] ' + message)
}

const readText = async (file) => {
  try {
    return await readFile(file, 'utf8')
  } catch {
    fail('Required static file is missing: ' + path.relative(publicDirectory, file))
  }
}

for (const relativeFile of requiredFiles) {
  await readText(path.join(publicDirectory, relativeFile))
}

const release = JSON.parse(await readText(path.join(publicDirectory, 'update.json')))
const packageJson = JSON.parse(await readFile(path.join(repositoryDirectory, 'package.json'), 'utf8'))
const capacitorConfig = JSON.parse(
  await readFile(path.join(repositoryDirectory, 'capacitor.config.json'), 'utf8')
)
const androidBuild = await readFile(
  path.join(repositoryDirectory, 'android/app/build.gradle'),
  'utf8'
)
const androidApplicationId = androidBuild.match(/^\s*applicationId\s+"([^"]+)"/m)?.[1]
const androidVersionCode = androidBuild.match(/^\s*versionCode\s+(\d+)/m)?.[1]
const androidVersionName = androidBuild.match(/^\s*versionName\s+"([^"]+)"/m)?.[1]

if (
  release.schemaVersion !== 1 ||
  release.platform !== 'android' ||
  release.appId !== capacitorConfig.appId ||
  release.appId !== androidApplicationId ||
  release.versionName !== packageJson.version ||
  release.versionName !== androidVersionName ||
  release.versionCode !== Number(androidVersionCode) ||
  !Array.isArray(release.changelog) ||
  !release.download ||
  (release.download.shareUrl !== null &&
    (typeof release.download.shareUrl !== 'string' ||
      new URL(release.download.shareUrl).protocol !== 'https:')) ||
  (release.download.extractionCode !== null && typeof release.download.extractionCode !== 'string')
) {
  fail('update.json must match Android release metadata and contain only verified HTTPS download URLs.')
}

const headerRules = await readText(path.join(publicDirectory, '_headers'))
if (
  !headerRules.includes('/update.json') ||
  !headerRules.includes('Cache-Control: no-cache') ||
  !headerRules.includes('Access-Control-Allow-Origin: *')
) {
  fail('The update.json response needs public CORS access and fresh cache validation.')
}

const htmlFiles = requiredFiles.filter((file) => file.endsWith('.html'))
const documents = await Promise.all(
  htmlFiles.map(async (file) => ({ file, html: await readText(path.join(publicDirectory, file)) }))
)
const localLinks = []
const localImages = []

for (const { file, html } of documents) {
  if (!html.includes('name="viewport"') || !html.includes('<main')) {
    fail(file + ' needs a viewport declaration and a main content landmark.')
  }

  for (const match of html.matchAll(/<a\b[^>]*?href="([^"]+)"/gi)) {
    localLinks.push({ file, href: match[1] })
  }

  for (const match of html.matchAll(/<img\b([^>]*?)>/gi)) {
    if (!/\balt="/i.test(match[1])) {
      fail(file + ' contains an image without alternative text.')
    }
    const source = match[1].match(/\bsrc="([^"]+)"/i)?.[1]
    if (source) localImages.push({ file, source })
  }
}

const resolveLocalFile = async (pathname) => {
  const decodedPath = decodeURIComponent(pathname)
  const relativePath = decodedPath.replace(/^\/+/, '')
  const candidates = decodedPath.endsWith('/')
    ? [path.join(publicDirectory, relativePath, 'index.html')]
    : [path.join(publicDirectory, relativePath), path.join(publicDirectory, relativePath, 'index.html')]

  for (const candidate of candidates) {
    try {
      await readFile(candidate)
      return candidate
    } catch {
      continue
    }
  }
  return null
}

for (const { file, href } of localLinks) {
  if (/^(?:[a-z]+:|\/\/)/i.test(href)) continue
  const target = new URL(href, 'https://pages.local/' + file)
  if (target.origin !== 'https://pages.local') continue
  const targetFile = await resolveLocalFile(target.pathname)
  if (!targetFile) {
    fail('Local link in ' + file + ' does not resolve: ' + href)
  }

  if (target.hash) {
    const targetHtml = await readText(targetFile)
    const targetAnchors = [...targetHtml.matchAll(/\bid=(['"])(.*?)\1/gi)].map((match) => match[2])
    if (!targetAnchors.includes(decodeURIComponent(target.hash.slice(1)))) {
      fail('Local link in ' + file + ' points to a missing anchor: ' + href)
    }
  }
}

for (const { file, source } of localImages) {
  if (/^(?:[a-z]+:|\/\/|data:)/i.test(source)) continue
  const target = new URL(source, 'https://pages.local/' + file)
  if (target.origin !== 'https://pages.local') continue
  if (!(await resolveLocalFile(target.pathname))) {
    fail('Image in ' + file + ' does not resolve: ' + source)
  }
}

const styles = await readText(path.join(publicDirectory, 'styles.css'))
const responsiveStyles = styles.replace(/\s+/g, '')
for (const breakpoint of ['900px', '760px', '520px']) {
  if (!responsiveStyles.includes(breakpoint)) {
    fail('The website styles are missing the ' + breakpoint + ' responsive breakpoint.')
  }
}

if (!responsiveStyles.includes('min-width:320px') || !responsiveStyles.includes('prefers-reduced-motion:reduce')) {
  fail('The website needs a 320px minimum layout width and reduced-motion styles.')
}

console.log('Checked ' + htmlFiles.length + ' HTML pages, navigation anchors, screenshots, and update metadata.')
console.log('Responsive CSS breakpoints are present for 320px to wide desktop layouts.')
