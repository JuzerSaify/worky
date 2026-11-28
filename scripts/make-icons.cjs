// Renders build/icon.svg to PNG with Chromium (Playwright) and packs a multi-size .ico with ImageMagick.
// Usage: node scripts/make-icons.cjs   (needs `playwright` and ImageMagick's `convert`)
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

;(async () => {
  const root = join(__dirname, '..')
  const svg = readFileSync(join(root, 'build/icon.svg'), 'utf8')
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
  await page.locator('svg').screenshot({ path: join(root, 'build/icon.png'), omitBackground: true })
  await browser.close()
  execFileSync('convert', [join(root, 'build/icon.png'), '-define', 'icon:auto-resize=256,128,64,48,32,24,16', join(root, 'build/icon.ico')])
  console.log('icons written')
})()
