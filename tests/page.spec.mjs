// The page from outside: its files are served from this folder under its real address, every other request is
// caught here, and nothing reaches GoatCounter or the internet. Numbers are the acceptance criteria.
import {test as base, expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'

const PAGE = 'https://moamen-ui.github.io/taareeb-search/'
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'}
const technologies = JSON.parse(await readFile(new URL('../site/technologies.json', import.meta.url)))
const site = (name, ar, aliases, more) => ({repo: name.toLowerCase() + '-ar', name, ar, aliases, url: `https://moamen-ui.github.io/${name.toLowerCase()}-ar/`, source: name.toLowerCase() + '.dev', date: '2026-12-24', ...more})
const SITES = [
  site('Angular', 'أنجولار', ['انجيولار', 'ng']),
  site('React', 'رياكت', ['reactjs']),
  site('Next.js', 'نكست', ['next'], {url: 'https://moamen-ui.github.io/nextjs-ar/', date: '2026-12-28'}),
  site('NgRx', 'إن جي آر إكس', []),
]

const test = base.extend({
  net: async ({context, page}, use) => {
    const net = {sites: SITES, down: false, counter: 'ok', widget: 'ok', pinsay: [], events: [], all: [], errors: [], base: PAGE}
    page.on('pageerror', error => net.errors.push(error.message))
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      net.all.push(decodeURIComponent(url.href) + ' ' + (await route.request().headerValue('referer') ?? ''))
      if (url.hostname === 'taareeb.goatcounter.com') {
        net.events.push(url.searchParams.get('p'))
        return net.counter === 'ok' ? route.fulfill({status: 200, contentType: 'image/gif', body: ''}) : route.abort()
      }
      if (url.hostname === 'app.pinsay.dev') {
        net.pinsay.push(url.pathname)
        return net.widget === 'ok' ? route.fulfill({contentType: 'text/javascript', body: ''}) : route.abort()
      }
      if (!url.href.startsWith(net.base)) return route.fulfill({contentType: 'text/html', body: 'another site'})
      const file = url.pathname.slice(new URL(net.base).pathname.length) || 'index.html'
      if (net.down && file.endsWith('.json')) return route.abort()
      if (file === 'sites.json') return route.fulfill({json: {checked: '2026-12-30', sites: net.sites}})
      const body = await readFile(new URL('../site/' + file, import.meta.url)).catch(() => null)
      return body ? route.fulfill({contentType: TYPES[extname(file)], body}) : route.fulfill({status: 404, body: ''})
    })
    await use(net)
    expect(net.errors).toEqual([])
  },
})

const box = page => page.getByRole('searchbox', {name: 'اسم التقنية'})
const mic = page => page.locator('#mic')
const out = page => page.locator('#out')
const wantButton = page => page.getByRole('button', {name: 'أحتاج إليها'})
const NOT_FOUND = 'غير متوفرة لدينا بعد'
async function finish(page, text) {
  await box(page).fill(text)
  await box(page).press('Enter')
}
// Time for an event that should not be there.
const quiet = page => page.waitForTimeout(150)

// A voice service that hears what the test says. `available` is what the browser answers about Arabic.
const voice = (page, options) => page.addInitScript(({heard, error, available, silentEnd, none}) => {
  window.started = 0
  class Fake {
    start() {
      window.started++
      window.rec = this
      setTimeout(() => {
        this.onstart?.()
        if (error) this.onerror?.({error})
        else if (heard) this.onresult?.({results: [heard.map(transcript => ({transcript}))]})
        if (heard || error || silentEnd) this.onend?.()
      }, 50)
    }
    stop() { setTimeout(() => this.onend?.(), 10) }
    abort() {}
  }
  if (available) Fake.available = async ({processLocally}) => available[processLocally ? 'local' : 'any']
  Fake.install = () => { window.installed = true }
  window.SpeechRecognition = window.webkitSpeechRecognition = none ? undefined : Fake
}, options)
async function speak(page) {
  await mic(page).click()
  await page.getByRole('button', {name: 'ابدأ التحدث'}).click()
}

test('1: only the name, the box, the microphone and one line', async ({page, net}) => {
  await page.goto(PAGE)
  await expect(page.getByRole('heading', {name: 'تعريب'})).toBeVisible()
  await expect(box(page)).toBeFocused()
  await expect(page.locator('body')).toHaveText(/^\s*تعريب\s*(تحتاج هذه الصفحة إلى JavaScript)?\s*ترجمات غير رسمية · نسجّل كلمة البحث، ولا نسجّل من بحث عنها\s*$/)
  await expect(page.locator('button:visible, a:visible, img:visible')).toHaveCount(1)
  await quiet(page)
  expect(net.events).toEqual([])
})

test('2: every spelling finds its site, with the version date', async ({page, net}) => {
  await page.goto(PAGE)
  for (const text of ['انجيولار', 'أنجولار', 'angular', 'ANGULAR']) {
    await finish(page, text)
    await expect(out(page).getByRole('link')).toHaveText(['Angular بالعربية'])
    await expect(out(page).getByRole('link')).toHaveAttribute('href', 'https://moamen-ui.github.io/angular-ar/')
    await expect(out(page)).toContainText('حسب نسخة 24 ديسمبر 2026 من angular.dev')
  }
  for (const {name, ar, url} of SITES) for (const text of [name, ar]) {
    await finish(page, text)
    await expect(out(page).getByRole('link')).toHaveAttribute('href', url)
  }
  expect(new Set(net.events)).toEqual(new Set(SITES.map(({name}) => 'found: ' + name)))
})

test('2: the real list', async ({page, net}) => {
  net.sites = JSON.parse(await readFile(new URL('../site/sites.json', import.meta.url))).sites
  await page.goto(PAGE)
  for (const {name, ar, aliases, url} of net.sites) for (const text of [name, ar, ...aliases]) {
    await finish(page, text)
    await expect(out(page).locator(`a[href="${url}"]`)).toHaveCount(1)
  }
})

test('3: a shared beginning lists all of them, one event', async ({page, net}) => {
  await page.goto(PAGE)
  await finish(page, 'ng')
  await expect(out(page).getByRole('link')).toHaveText(['Angular بالعربية', 'NgRx بالعربية'])
  await expect.poll(() => net.events).toEqual(['found: ng'])
})

test('4: typing shows matches, never "not found", and sends nothing', async ({page, net}) => {
  await page.goto(PAGE)
  await box(page).pressSequentially('ان')
  await expect(page.locator('#suggest a')).toHaveText([/Angular/, /NgRx/])
  await expect(page.getByRole('status')).toHaveText('النتائج المطابقة: 2')
  await box(page).pressSequentially('ززز')
  await expect(page.locator('#suggest li')).toHaveText(['ابحث عن «انززز»'])
  await expect(page.locator('body')).not.toContainText(NOT_FOUND)
  await quiet(page)
  expect(net.events).toEqual([])
})

test('opening a suggestion and the last row are finished searches', async ({page, net}) => {
  await page.goto(PAGE)
  await box(page).fill('htmxx')
  await page.locator('#suggest button').click()
  await expect(out(page)).toContainText(NOT_FOUND)
  await box(page).fill('ang')
  await page.locator('#suggest a').click()
  await expect(page).toHaveURL('https://moamen-ui.github.io/angular-ar/')
  await expect.poll(() => net.events).toEqual(['missing: htmxx', 'found: Angular'])
})

for (const text of ['.net', 'dotnet', 'دوت نت']) test(`5, 7: ${text} is not found, wanted once`, async ({page, net}) => {
  await page.goto(PAGE)
  await finish(page, text)
  await expect(out(page)).toContainText(`«${text}» ${NOT_FOUND}`)
  await expect.poll(() => net.events).toEqual(['missing: .NET'])
  await wantButton(page).click()
  await expect(wantButton(page)).toHaveCount(0)
  await expect(out(page)).toContainText('شكرًا')
  await quiet(page)
  expect(net.events).toEqual(['missing: .NET', 'want: .NET'])
})

test('6: C, C++ and C# are three', async ({page, net}) => {
  await page.goto(PAGE)
  for (const text of ['C', 'C++', 'C#']) { await finish(page, text); await expect(out(page)).toContainText(`«${text}»`) }
  await expect.poll(() => net.events).toEqual(['missing: C', 'missing: C++', 'missing: C#'])
})

test('8: personal text is in no request, nor the previous page or the parameters', async ({page, net}) => {
  await page.goto(PAGE + '?secret=1', {referer: 'https://previous.example/'})
  net.all.length = 0
  const texts = ['mona@example.com', 'https://private.example/page', 'private.example', '010 1234 5678', 'سر طويل جدا عن حياتي الشخصية']
  for (const text of texts) {
    await finish(page, text)
    await expect(out(page)).toContainText(NOT_FOUND)
    await wantButton(page).click()
  }
  await expect.poll(() => net.events).toEqual(['missing: (other)', 'want: (other)'])
  for (const request of net.all) expect(request).not.toMatch(/mona|private|1234|5678|شخصيه|شخصية|secret|previous/)
  for (const request of net.all.filter(url => url.includes('goatcounter'))) expect(request).not.toContain('moamen-ui')
})

test('9: the note comes first, and listening only after a yes', async ({page, net}) => {
  await voice(page, {heard: ['انجيولار']})
  await page.goto(PAGE)
  await mic(page).click()
  await expect(out(page)).toContainText('قد يرسله متصفحك')
  expect(await page.evaluate(() => window.started)).toBe(0)
  await page.getByRole('button', {name: 'أفضّل الكتابة'}).click()
  await expect(box(page)).toBeFocused()
  expect(await page.evaluate(() => window.started)).toBe(0)
  await speak(page)
  await expect(box(page)).toHaveValue('انجيولار')
  await expect(out(page).getByRole('link')).toHaveText(['Angular بالعربية'])
  await expect.poll(() => net.events).toEqual(['found: Angular'])
  await mic(page).click() // the second time there is no note
  await expect(out(page)).toContainText('نستمع إليك')
})

test('10: voice prefers an alternative that is found; not found is silent until Enter', async ({page, net}) => {
  await voice(page, {heard: ['انجل', 'رياكت']})
  await page.goto(PAGE)
  await speak(page)
  await expect(box(page)).toHaveValue('رياكت')
  await page.evaluate(() => { window.SpeechRecognition.prototype.start = function () { setTimeout(() => this.onresult({results: [[{transcript: 'دوت نت'}]]}), 20) } })
  await mic(page).click()
  await expect(out(page)).toContainText(`«دوت نت» ${NOT_FOUND}`)
  await quiet(page)
  expect(net.events).toEqual(['found: React'])
  await expect(box(page)).toBeFocused()
  await box(page).press('Enter')
  await expect.poll(() => net.events).toEqual(['found: React', 'missing: .NET'])
})

for (const [name, options, text] of [
  ['refused', {error: 'not-allowed'}, 'لا يمكن استخدام الميكروفون'],
  ['nothing heard', {error: 'no-speech'}, 'لم نسمع شيئًا'],
  ['an end without a word', {silentEnd: true}, 'لم نسمع شيئًا'],
  ['language not supported', {error: 'language-not-supported'}, 'غير متاح في هذا المتصفح'],
]) test(`11: ${name}, and typing still works`, async ({page, net}) => {
  await voice(page, options)
  await page.goto(PAGE)
  await speak(page)
  await expect(out(page)).toContainText(text)
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'false')
  await finish(page, 'react')
  await expect(out(page).getByRole('link')).toHaveText(['React بالعربية'])
  await expect.poll(() => net.events).toEqual(['found: React'])
})

test('11: no voice in this browser', async ({page, net}) => {
  await voice(page, {none: true})
  await page.goto(PAGE)
  await mic(page).click()
  await expect(out(page)).toContainText('غير متاح في هذا المتصفح')
})

test('pressing the microphone again, or typing, stops listening', async ({page, net}) => {
  await voice(page, {})
  await page.goto(PAGE)
  await speak(page)
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(mic(page)).toBeFocused()
  await mic(page).click()
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(out(page)).toBeEmpty()
  await mic(page).click()
  await box(page).fill('react')
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'false')
  await page.evaluate(() => window.rec.onresult({results: [[{transcript: 'late'}]]}))
  await expect(box(page)).toHaveValue('react')
})

for (const [local, works] of [['downloadable', false], ['unavailable', false], ['available', true]])
  test(`12: like Firefox, Arabic on the device is ${local}`, async ({page, net}) => {
    await voice(page, {heard: ['react'], available: {any: 'unavailable', local}})
    await page.goto(PAGE)
    await mic(page).click()
    if (works) {
      await page.getByRole('button', {name: 'ابدأ التحدث'}).click()
      await expect(box(page)).toHaveValue('react')
      expect(await page.evaluate(() => window.rec.processLocally)).toBe(true)
    } else {
      await expect(out(page)).toContainText('غير متاح في هذا المتصفح')
      expect(await page.evaluate(() => window.started)).toBe(0)
    }
    expect(await page.evaluate(() => window.installed)).toBeUndefined()
  })

test('13: the list does not load, then it does', async ({page, net}) => {
  net.down = true
  await page.goto(PAGE)
  await finish(page, 'رياكت')
  await expect(out(page)).toContainText('تعذّر تحميل قائمة التقنيات')
  await expect(box(page)).toHaveValue('رياكت')
  await expect(page.locator('body')).not.toContainText(NOT_FOUND)
  await quiet(page)
  expect(net.events).toEqual([])
  net.down = false
  await page.getByRole('button', {name: 'حاول مرة أخرى'}).click()
  await expect(out(page).getByRole('link')).toHaveText(['React بالعربية'])
  await expect.poll(() => net.events).toEqual(['found: React'])
})

test('14: GoatCounter is blocked', async ({page, net}) => {
  net.counter = 'blocked'
  await page.goto(PAGE)
  await finish(page, 'angular')
  await expect(out(page).getByRole('link')).toBeVisible()
  await finish(page, 'dotnet')
  await wantButton(page).click()
  await expect(out(page)).toContainText('شكرًا')
})

test('17: laravel has no link, even if the list carries it', async ({page, net}) => {
  net.sites = [...SITES, site('Laravel', 'لارافيل', [], {repo: 'php-docs-ar', url: 'https://moamen-ui.github.io/php-docs-ar/'})]
  await page.goto(PAGE)
  for (const text of ['laravel', 'لارافيل']) {
    await finish(page, text)
    await expect(out(page)).toContainText(NOT_FOUND)
    await expect(page.locator('a')).toHaveCount(0)
  }
  await expect.poll(() => net.events).toEqual(['missing: Laravel'])
})

const STATES = {
  empty: async () => {},
  typing: page => box(page).fill('ان'),
  found: page => finish(page, 'انجيولار'),
  several: page => finish(page, 'ng'),
  missing: page => finish(page, '.net'),
  plus: page => finish(page, 'C++'),
  long: page => finish(page, 'W'.repeat(60)),
  note: page => mic(page).click(),
}
for (const scheme of ['light', 'dark']) test(`18, 19: nothing overflows and the contrast is enough (${scheme})`, async ({page, net}, info) => {
  test.setTimeout(120000)
  await voice(page, {})
  await page.emulateMedia({colorScheme: scheme, reducedMotion: 'reduce'})
  for (const width of [320, 390, 768, 1280, 1920]) {
    await page.setViewportSize({width, height: 800})
    for (const [name, open] of Object.entries(STATES)) {
      await page.goto(PAGE)
      await open(page)
      await page.evaluate(() => document.fonts.ready)
      if (name !== 'empty') await expect(page.locator('#out > *, #suggest:visible').first()).toBeVisible()
      const bad = await page.evaluate(measure)
      expect(bad, `${name} at ${width}`).toEqual([])
      if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${info.project.name}-${scheme}-${width}-${name}.png`})
    }
  }
})

// Runs in the page: what sticks out sideways, and text under 4.5:1 against its background.
function measure() {
  const bad = []
  if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways')
  const rgb = color => color.match(/[\d.]+/g).map(Number)
  const light = ([r, g, b]) => [r, g, b].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
  const behind = e => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] !== 0) return c } }
  for (const e of document.querySelectorAll('body *')) {
    if (!e.checkVisibility() || e.closest('.sr-only, svg')) continue
    const box = e.getBoundingClientRect()
    if (box.left < -1 || box.right > innerWidth + 1) bad.push(`${e.tagName} sticks out`)
    const placeholder = e.id === 'q'
    if (!placeholder && ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue
    const colors = [getComputedStyle(e).color, ...(placeholder ? [getComputedStyle(e, '::placeholder').color] : [])]
    for (const color of colors) {
      const [a, b] = [light(rgb(color)), light(behind(e))].sort((x, y) => y - x)
      if ((a + .05) / (b + .05) < 4.5) bad.push(`${e.tagName} ${e.className}: contrast ${((a + .05) / (b + .05)).toFixed(2)}`)
    }
  }
  return bad
}

test('18: .net, C++ and the result line are drawn in the right order', async ({page, net}) => {
  await page.goto(PAGE)
  // The left edge of one character inside an element.
  const left = (selector, index) => page.locator(selector).evaluate((e, i) => {
    const range = document.createRange()
    range.setStart(e.firstChild, i); range.setEnd(e.firstChild, i + 1)
    return range.getBoundingClientRect().left
  }, index)
  await finish(page, '.net')
  expect(await left('#out bdi', 0)).toBeLessThan(await left('#out bdi', 1))
  await expect(box(page)).toHaveCSS('direction', 'ltr')
  await finish(page, 'C++')
  expect(await left('#out bdi', 0)).toBeLessThan(await left('#out bdi', 2))
  await finish(page, 'أنجولار')
  await expect(box(page)).toHaveCSS('direction', 'rtl')
  const [name, line] = await Promise.all([page.locator('#out a bdi').boundingBox(), page.locator('#out a').boundingBox()])
  expect(name.x + name.width).toBeCloseTo(line.x + line.width, 0) // the name is first from the right
})

test('the font of the page is really loaded', async ({page, net}) => {
  await page.goto(PAGE)
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter(f => f.status === 'loaded').map(f => f.weight).sort().join())).toMatch(/^400,(500,)?700$/)
  await expect(box(page)).toHaveCSS('font-family', /^"?Thmanyah Sans/)
})

test('19: keyboard only', async ({page, net, browserName}) => {
  await page.goto(PAGE)
  await expect(out(page)).toHaveAttribute('aria-live', 'polite')
  await page.keyboard.type('ang')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('#suggest a')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(box(page)).toBeFocused()
  await expect(page.locator('#suggest')).toBeHidden()
  await finish(page, '.net')
  if (browserName !== 'webkit') { // Safari moves to buttons with Tab only when the person turns that on
    await page.keyboard.press('Tab')
    await expect(mic(page)).toBeFocused()
    await page.keyboard.press('Tab')
  } else await wantButton(page).focus()
  await expect(wantButton(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('شكرًا')).toBeFocused()
})

test('20: works the same on a domain of its own', async ({page, net}) => {
  net.base = 'https://search.example/'
  await page.goto(net.base)
  await finish(page, 'react')
  await expect(out(page).getByRole('link')).toHaveAttribute('href', 'https://moamen-ui.github.io/react-ar/')
  expect(net.all.filter(url => url.includes('/taareeb-search/'))).toEqual([])
})
