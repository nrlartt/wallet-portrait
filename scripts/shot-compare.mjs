/**
 * Headless film frames for side-by-side review.
 * Uses the installed Chrome with SwiftShader so WebGL runs without a GPU.
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'

const OUT = process.env.OUT || '/tmp/film-shots'
const ADDR = process.env.ADDR || '9PXS54A6NyZga5J8YLCVMpH31svs79a4Uw7qdxtbGpdV'
const BASE = process.env.BASE || 'http://localhost:3000'
fs.mkdirSync(OUT, { recursive: true })

const SCENES = [
  ['report', 0, 12],
  ['tower', 12, 16],
  ['boat', 28, 14],
  ['surface', 42, 12],
  ['deep', 54, 9],
  ['gauge', 63, 12],
  ['gears', 75, 11],
  ['swarm', 86, 10],
  ['signature', 96, 16],
]

const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
  ],
})
const page = await browser.newPage({ viewport: { width: 1936, height: 1096 } })
const logs = []
page.on('console', msg => {
  if (msg.type() === 'error') logs.push(`error: ${msg.text().slice(0, 400)}`)
})
page.on('pageerror', err => logs.push(`pageerror: ${err.message.slice(0, 400)}`))
page.on('response', res => {
  if (res.status() >= 400) logs.push(`http ${res.status()} ${res.url().slice(0, 180)}`)
})

await page.addInitScript(() => {
  try {
    localStorage.setItem('wp_gpu_tier_v1', 'high')
    localStorage.setItem('wp_quality_v1', 'high')
  } catch {
    /* ignore */
  }
})

await page.goto(`${BASE}/w/${ADDR}`, { waitUntil: 'domcontentloaded', timeout: 120000 })
await page.waitForFunction(() => window.__WP_DEBUG__, null, { timeout: 120000 })
await page.evaluate(() => {
  window.__WP_DEBUG__.setChromeVisible(false)
  window.__WP_DEBUG__.pause()
})
await page.waitForTimeout(1500)

for (const [id, start, dur] of SCENES) {
  const t = start + dur * 0.5
  await page.evaluate(time => {
    window.__WP_DEBUG__.seek(time)
    window.__WP_DEBUG__.setChromeVisible(false)
  }, t)
  await page.waitForTimeout(1800)
  const stage = page.locator('[data-testid="film-stage"]')
  await stage.screenshot({ path: `${OUT}/${id}_mid.png` })
  console.log('shot', id, t.toFixed(1))
}

// Replay the same film and open a second fixture address to catch remount errors.
await page.evaluate(() => {
  window.__WP_DEBUG__.seek(0)
  window.__WP_DEBUG__.play()
})
await page.waitForTimeout(1200)
await page.evaluate(() => window.__WP_DEBUG__.seek(35))
await page.waitForTimeout(600)

fs.writeFileSync(`${OUT}/console.txt`, logs.join('\n') || '(no console errors)')
console.log('--- console ---')
console.log(logs.slice(0, 30).join('\n') || '(no console errors)')
await browser.close()
