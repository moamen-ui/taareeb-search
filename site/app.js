import {isBlocked, search, startingWith} from './search.js'

const $ = id => document.getElementById(id)
const q = $('q'), mic = $('mic'), out = $('out'), suggest = $('suggest'), mark = $('mark'), status = $('status')
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition

let sites = [], technologies = []
let loaded = false
let job = 0 // grows with every typing or search: an older answer that arrives late is dropped
let told = false, mode = null // mode: 'yes', 'local' or 'no', kept for the visit
let rec = null, stopped = false, giveUp, wave

const sent = new Set()
// Our own sender: GoatCounter's script would also send the previous page and the address parameters.
function count(kind, name) {
  const path = kind + ': ' + name
  // Once per visit is enough (GoatCounter counts a repeat once in 8 hours), and a held Enter key cannot flood it.
  if (sent.has(path) || /^(localhost|127\..*|\[::1\]|)$/.test(location.hostname)) return
  try { if (localStorage.getItem('skipgc') === 't') return } catch {}
  sent.add(path)
  const data = new URLSearchParams({p: path, e: 'true', s: screen.width, rnd: Math.random().toString(36).slice(2, 7)})
  if (navigator.webdriver) data.set('b', '153')
  fetch('https://taareeb.goatcounter.com/count?' + data, {mode: 'no-cors', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer'}).catch(() => {})
}

// ---- data

async function get(url) {
  const res = await fetch(url, {cache: 'no-cache', signal: AbortSignal.timeout(10000)})
  if (!res.ok) throw new Error(url)
  return res.json()
}
async function load() {
  try {
    const [list, known] = await Promise.all([get('./sites.json'), get('./technologies.json')])
    if (!Array.isArray(list.sites) || !Array.isArray(known)) throw new Error('shape')
    sites = list.sites.filter(site => !isBlocked(site.repo) && !isBlocked(site.url))
    technologies = known
    return loaded = true
  } catch { return false }
}
let loading = load()
// Someone who typed before the list arrived gets the suggestions now.
loading.then(() => { if (!suggest.hidden) render() })
// Waits for the load; if it failed, tries once more.
async function ready() {
  if (await loading) return true
  loading = load()
  return loading
}

// ---- small helpers

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const isLatin = s => /^[^\p{L}]*\p{Script=Latin}/u.test(s)
const bdi = s => el('bdi', {dir: isLatin(s) ? 'ltr' : 'rtl'}, s)
const lead = (...kids) => el('p', {className: 'lead'}, ...kids)
const btn = (label, fn, quiet) => el('button', {type: 'button', className: 'act' + (quiet ? ' quiet' : ''), onclick: fn}, label)
const direction = () => { q.dir = isLatin(q.value) ? 'ltr' : 'rtl' }
const closeSuggest = () => {
  // Not on a phone: the keyboard would cover the result.
  if (suggest.contains(document.activeElement) && !matchMedia('(pointer: coarse)').matches) q.focus()
  suggest.hidden = true
}
function show(...kids) { closeSuggest(); out.replaceChildren(...kids) }
// Only the month's name from the browser: Safari puts a comma in the whole date, the strip on the docs sites has none.
const month = new Intl.DateTimeFormat('ar-EG', {month: 'long', timeZone: 'UTC'})
const arabicDate = iso => { const d = new Date(iso); return `${d.getUTCDate()} ${month.format(d)} ${d.getUTCFullYear()}` }

// ---- typing: sends nothing

function typing() {
  job++
  cancelVoice()
  direction()
  out.replaceChildren()
  render()
}

// The status and the suggestions for what is in the box; keeps the focus on the same thing (the button, or the link with the same address) when the list is redrawn.
function render() {
  const text = q.value.trim()
  if (!text) { status.textContent = ''; return closeSuggest() }
  const held = suggest.contains(document.activeElement) ? document.activeElement.getAttribute('href') : undefined
  const matches = startingWith(text, sites)
  status.textContent = matches.length ? 'النتائج المطابقة: ' + matches.length : ''
  suggest.replaceChildren(
    ...matches.map(site => el('li', {}, el('a', {href: site.url, onclick: () => count('found', site.name), onauxclick: e => { if (e.button === 1) count('found', site.name) }}, el('b', {}, bdi(site.name)), el('small', {}, site.ar)))),
    el('li', {}, el('button', {type: 'button', onclick: () => finish(q.value)}, el('span', {}, 'ابحث عن «', bdi(text), '»'))))
  suggest.hidden = false
  if (held !== undefined) (held && [...suggest.querySelectorAll('a')].find(a => a.getAttribute('href') === held) || suggest.querySelector('button')).focus()
}

// ---- a finished search

// `alternatives` (voice only): the words heard; the first one that finds a site wins.
async function finish(text, {voice = false, alternatives} = {}) {
  const id = ++job
  cancelVoice()
  text = text.trim()
  if (!alternatives && !text) { status.textContent = ''; return show() }
  if (!loaded) show(el('p', {}, 'يجري تحميل القائمة…'))
  const ok = await ready()
  if (id !== job) return
  if (alternatives) {
    text = alternatives.find(words => search(words, sites, technologies)?.found.length) || alternatives[0]
    q.value = text
    direction()
  }
  if (!ok) return offline(() => finish(text, {voice}))
  const result = search(text, sites, technologies)
  if (!result) return show()
  if (result.found.length) {
    count('found', result.record)
    return show(el('ul', {}, ...result.found.map(foundItem)))
  }
  if (!voice) count('missing', result.record)
  const want = btn('أحتاج إليها', () => {
    count('want', result.record)
    const thanks = el('p', {tabIndex: -1}, 'شكرًا لك، يساعدنا طلبك في اختيار ما نترجمه لاحقًا.')
    want.replaceWith(thanks)
    thanks.focus()
  })
  show(lead('«', bdi(text), '» غير متوفرة لدينا بعد'), want)
  if (voice) q.focus()
}

function foundItem(site) {
  const meta = Number.isFinite(new Date(site.date).getTime()) ? ['حسب نسخة ' + arabicDate(site.date)] : []
  if (site.source) meta.push(meta.length ? ' من ' : 'من ', bdi(site.source))
  return el('li', {},
    el('a', {href: site.url, className: 'name'}, bdi(site.name), ' بالعربية'),
    el('span', {className: 'meta'}, ...meta))
}

const offline = retry => show(lead('تعذّر تحميل قائمة التقنيات'), el('p', {}, 'تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.'), btn('حاول مرة أخرى', () => { out.focus(); retry() }))

// ---- voice

async function probe() {
  if (!Speech) return 'no'
  if (typeof Speech.available !== 'function') return 'yes'
  // Never call Speech.install: Firefox would start a download of 785 MB.
  try {
    if (await Speech.available({langs: ['ar-EG'], processLocally: false}) === 'available') return 'yes'
    if (await Speech.available({langs: ['ar-EG'], processLocally: true}) === 'available') return 'local'
  } catch {}
  return 'no'
}

function voiceUi(on) {
  clearTimeout(giveUp); clearInterval(wave)
  mark.textContent = 'تعريب'
  mic.setAttribute('aria-pressed', String(on))
  mic.setAttribute('aria-label', on ? 'أوقف الاستماع' : 'ابحث بالصوت')
}

// Stops listening and ignores everything this object still sends.
function cancelVoice() {
  const old = rec
  rec = null
  voiceUi(false)
  if (old) try { old.abort() } catch {}
}

async function micClick() {
  if (rec) {
    const r = rec
    stopped = true
    r.stop()
    // Some browsers send no end when nothing had started yet.
    clearTimeout(giveUp)
    giveUp = setTimeout(() => { if (rec === r) { cancelVoice(); show(); q.focus() } }, 3000)
    return
  }
  const id = ++job
  const known = mode ?? await probe()
  if (id !== job) return
  mode = known
  if (mode === 'no') return notSupported()
  if (told) return listen()
  show(el('p', {}, 'لتحويل صوتك إلى نص، قد يرسله متصفحك إلى خوادم الشركة المطوّرة له، مثل Google أو Apple. نحن لا نسمع صوتك ولا نحفظه.'),
    el('div', {className: 'acts'},
      // start() must run inside the click itself (Safari), so no await before listen().
      btn('ابدأ التحدث', () => { told = true; listen() }),
      btn('أفضّل الكتابة', () => { show(); q.focus() }, true)))
}

function listen() {
  cancelVoice()
  const r = new Speech()
  r.lang = 'ar-EG'; r.maxAlternatives = 5; r.interimResults = false; r.continuous = false
  if (mode === 'local') r.processLocally = true
  rec = r; stopped = false
  const end = () => { if (rec !== r) return false; rec = null; voiceUi(false); return true }
  r.onresult = e => {
    if (!end()) return
    const alternatives = Array.from(e.results[0] || [], a => a.transcript.trim()).filter(Boolean)
    if (!alternatives.length) return silent()
    finish('', {voice: true, alternatives})
  }
  r.onerror = e => {
    if (!end()) return
    if (e.error === 'not-allowed' || e.error === 'audio-capture') refused()
    else if (e.error === 'service-not-allowed' || e.error === 'language-not-supported') notSupported()
    else if (e.error !== 'aborted') silent()
  }
  r.onend = () => {
    if (!end()) return
    if (stopped) { show(); q.focus() } else silent()
  }
  // Counted from the start event, so that the time to answer the browser's question about the microphone is free.
  r.onstart = () => {
    if (rec === r && !stopped) giveUp = setTimeout(() => { if (rec === r) { cancelVoice(); silent() } }, 15000)
  }
  q.value = ''; direction(); status.textContent = ''
  try { r.start() } catch { rec = null; return notSupported() }
  voiceUi(true)
  mic.focus()
  show(lead('نستمع إليك، قل اسم التقنية'))
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let i = 0
    const steps = [1, 3, 2, 5, 3, 6, 4, 2]
    wave = setInterval(() => { mark.textContent = 'تع' + 'ـ'.repeat(steps[i++ % steps.length]) + 'ريب' }, 170)
  }
}

const notSupported = () => { show(lead('البحث بالصوت غير متاح في هذا المتصفح'), el('p', {}, 'اكتب اسم التقنية في المربع.')); q.focus() }
const refused = () => { show(lead('لا يمكن استخدام الميكروفون في هذه الصفحة'), el('p', {}, 'اكتب اسم التقنية، أو اسمح باستخدام الميكروفون من إعدادات المتصفح ثم حاول مرة أخرى.')); q.focus() }
const silent = () => show(lead('لم نسمع شيئًا'), el('div', {className: 'acts'}, btn('حاول مرة أخرى', listen)))

// ---- theme: the system's setting until the first click; then the choice is kept in this browser only

const themeButton = $('theme')
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : systemDark.matches }
function themeUi() {
  const to = isDark() ? 'light' : 'dark'
  themeButton.dataset.to = to
  themeButton.setAttribute('aria-label', to === 'dark' ? 'تفعيل الوضع الداكن' : 'تفعيل الوضع الفاتح')
}
themeButton.addEventListener('click', () => {
  const to = isDark() ? 'light' : 'dark'
  document.documentElement.dataset.theme = to
  try { localStorage.setItem('taareeb-theme', to) } catch {}
  themeUi()
})
systemDark.addEventListener('change', themeUi)
themeUi()
themeButton.hidden = false

// ---- a typing demonstration: the placeholder only, never the value; the written placeholder is the end of it

const hint = q.placeholder
let demo = null
function stopDemo() {
  if (!demo) return
  clearTimeout(demo)
  demo = null
  q.placeholder = hint
}
function startDemo() {
  const spell = text => { const letters = Array.from(text); return letters.map((_, i) => letters.slice(0, i + 1).join('')) }
  const erase = text => spell(text).reverse().slice(1).concat('')
  // [text shown, ms before the next one]
  const frames = [
    ...spell('أنجولار').map(t => [t, 120]), ['أنجولار', 700], ...erase('أنجولار').map(t => [t, 60]),
    ...spell('Angular').map(t => [t, 120]), ['Angular', 700], ...erase('Angular').map(t => [t, 60]),
    ...spell(hint).map(t => [t, 80]),
  ]
  let i = 0
  const next = () => {
    if (i === frames.length) { demo = null; return }
    const [text, wait] = frames[i++]
    q.placeholder = text
    demo = setTimeout(next, wait)
  }
  demo = setTimeout(next, 500)
}
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  if (document.hidden) document.addEventListener('visibilitychange', startDemo, {once: true})
  else startDemo()
}
// Anything the visitor does with the box or the microphone ends it at once.
for (const [target, type] of [[q, 'keydown'], [q, 'paste'], [q, 'input'], [mic, 'pointerdown'], [mic, 'click']]) target.addEventListener(type, stopDemo)

// ---- wiring

q.addEventListener('input', typing)
$('form').addEventListener('submit', e => {
  e.preventDefault()
  if (matchMedia('(pointer: coarse)').matches) q.blur() // closes the phone's keyboard, which covers the result
  finish(q.value)
})
mic.addEventListener('click', micClick)
$('form').addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (rec) { stopped = true; rec.stop() } closeSuggest(); q.focus(); return }
  if (suggest.hidden || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
  e.preventDefault()
  const stops = [q, ...suggest.querySelectorAll('a,button')]
  stops[(stops.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + stops.length) % stops.length].focus()
})
// Focus leaving the form (Tab) closes the list (a null target is a click Safari does not focus: keep it); only hides it, so focus is not pulled back to the box.
$('form').addEventListener('focusout', e => { if (e.relatedTarget && !$('form').contains(e.relatedTarget)) suggest.hidden = true })
document.addEventListener('click', e => { if (!$('form').contains(e.target)) closeSuggest() })
