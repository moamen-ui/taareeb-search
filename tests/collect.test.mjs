import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {check, collect, mustSave} from '../scripts/collect.mjs'

const file = (name, more) => ({name, ar: 'اسم', aliases: [], url: `https://moamen-ui.github.io/${name.toLowerCase()}/`, date: '2026-12-01', ...more})
const repo = (name, more) => ({name, topics: ['taareeb-docs'], private: false, ...more})

// A small GitHub: the repositories, and what each one's file holds (text, or an object, or nothing).
const github = (repos, files = {}) => async path => {
  const page = path.match(/^\/users\/moamen-ui\/repos\?.*&page=(\d+)$/)?.[1]
  if (page) return JSON.stringify(repos.slice((page - 1) * 100, page * 100))
  const one = path.match(/^\/repos\/moamen-ui\/([^/]+)$/)?.[1]
  if (one) {
    const found = repos.find(repo => repo.name === one)
    if (!found) throw new Error('GitHub answered 404')
    return JSON.stringify(found)
  }
  const content = files[path.match(/^\/repos\/moamen-ui\/(.+)\/contents\/taareeb\.json$/)[1]]
  if (content === undefined) throw new Error('GitHub answered 404')
  return typeof content === 'string' ? content : JSON.stringify(content)
}
const names = ({sites}) => sites.map(site => site.name)

test('a repository with the topic and a correct file is listed, on any page of the listing', async () => {
  const others = Array.from({length: 150}, (_, i) => repo('other-' + i, {topics: []}))
  const result = await collect([], github([...others, repo('vite-ar')], {'vite-ar': file('Vite')}))
  assert.deepEqual(result, {sites: [{repo: 'vite-ar', ...file('Vite')}], problems: [], notices: []})
})

test('without the topic, or private, it is not listed', async () => {
  const before = [{repo: 'a', ...file('A')}]
  const repos = [repo('a', {topics: []}), repo('b', {private: true}), repo('c')]
  assert.deepEqual(names(await collect(before, github(repos, {a: file('A'), b: file('B'), c: file('C')}))), ['C'])
})

for (const [what, broken] of Object.entries({
  'not JSON': '{"name":',
  'no file': undefined,
  'null': 'null',
  'no Arabic name': file('A', {ar: ''}),
  'no list of spellings': file('A', {aliases: 'a'}),
  'an unsafe address': file('A', {url: 'javascript:alert(1)'}),
  'a date that does not exist': file('A', {date: '2026-02-30'}),
})) test(`a broken file (${what}) keeps the last good entry and is reported`, async () => {
  const before = [{repo: 'a', ...file('A')}]
  const result = await collect(before, github([repo('a'), repo('b')], {a: broken, b: file('B')}))
  assert.deepEqual(names(result), ['A', 'B'])
  assert.deepEqual(result.sites[0], before[0])
  assert.equal(result.problems.length, 1)
  assert.match(result.problems[0], /^a: /)
})

test('a new repository with a broken file is reported and holds nobody back', async () => {
  const result = await collect([], github([repo('a'), repo('b')], {a: '?', b: file('B')}))
  assert.deepEqual(names(result), ['B'])
  assert.equal(result.problems.length, 1)
})

test('php-docs-ar is never listed, by its name or by its address', async () => {
  const laravel = file('Laravel', {url: 'https://moamen-ui.github.io/php-docs-ar/'})
  const result = await collect([{repo: 'php-docs-ar', ...laravel}],
    github([repo('php-docs-ar'), repo('PHP-Docs-ar'), repo('x')], {'php-docs-ar': laravel, 'PHP-Docs-ar': laravel, x: laravel}))
  assert.deepEqual(result, {sites: [], problems: [], notices: []})
})

// A repository the listing no longer shows is asked for itself, one request each.
test('a vanished repository: gone or without the topic is dropped with a notice, not silently', async () => {
  const before = [{repo: 'a-ar', ...file('A')}, {repo: 'b-ar', ...file('B')}, {repo: 'c-ar', ...file('C')}]
  const result = await collect(before, github([repo('b-ar', {topics: []}), repo('c-ar', {private: true}), repo('x', {topics: []})]))
  assert.deepEqual(result.sites, [])
  assert.deepEqual(result.problems, [])
  assert.equal(result.notices.length, 3)
  assert.match(result.notices[0], /^a-ar: /)
})

test('a vanished repository that still has the topic: the listing was incomplete, so it is collected and the run is red', async () => {
  const before = [{repo: 'a-ar', ...file('A')}, {repo: 'b-ar', ...file('B')}]
  const asked = []
  const api = github([repo('a-ar'), repo('b-ar')], {'a-ar': file('A'), 'b-ar': file('B', {date: '2026-12-02'})})
  const result = await collect(before, async path => {
    if (path.includes('/repos?')) return JSON.stringify([repo('a-ar')]) // the listing leaves b-ar out
    asked.push(path)
    return api(path)
  })
  assert.deepEqual(names(result), ['A', 'B'])
  assert.equal(result.sites[1].date, '2026-12-02')
  assert.equal(result.problems.length, 1)
  assert.match(result.problems[0], /^b-ar: /)
  assert.deepEqual(asked.filter(path => !path.includes('/contents/')), ['/repos/moamen-ui/b-ar']) // one request, only for the vanished one
})

test('a vanished repository whose own lookup fails keeps its last entry and is reported', async () => {
  const before = [{repo: 'b-ar', ...file('B')}]
  const result = await collect(before, async path => {
    if (path.includes('/repos?')) return JSON.stringify([repo('a', {topics: []})])
    throw new Error('GitHub answered 500')
  })
  assert.deepEqual(names(result), ['B'])
  assert.equal(result.problems.length, 1)
})

test('control characters, markup and loose dates are refused; the address is normalised', () => {
  for (const name of ['React\n::stop-commands::zz', 'a\u0007b', '<img src=x onerror=alert(1)>', 'a>b']) assert.throws(() => check(file(name)), /"name"/, name)
  assert.throws(() => check(file('A', {source: 'x\ry'})), /"source"/)
  assert.throws(() => check(file('A', {date: '2026-1-5'})), /"date"/)
  assert.equal(check(file('A', {url: 'https://a.co/<b onclick=x> y'})).url, 'https://a.co/%3Cb%20onclick=x%3E%20y')
})

test('a listing that fails or is empty throws, so that the old list stays', async () => {
  await assert.rejects(collect([], async () => { throw new Error('GitHub answered 500') }))
  await assert.rejects(collect([], github([])))
})

test('the list is saved when it changed, and every 25 days when it did not', () => {
  const old = {checked: '2026-12-01', sites: [file('A')]}
  assert.equal(mustSave(old, [file('A')], '2026-12-25'), false)
  assert.equal(mustSave(old, [file('A')], '2026-12-26'), true)
  assert.equal(mustSave(old, [], '2026-12-02'), true)
  assert.equal(mustSave({sites: []}, [], '2026-12-02'), true)
})

test('the saved list is correct', () => {
  const {sites} = JSON.parse(readFileSync(new URL('../site/sites.json', import.meta.url)))
  for (const {repo, ...site} of sites) assert.deepEqual(check(site), site, repo)
})
