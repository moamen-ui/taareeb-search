import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync} from 'node:fs'
import {clean, search} from '../site/search.js'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const technologies = read('../site/technologies.json')
const spellings = tech => [tech.name, tech.ar, ...tech.aliases].map(clean)

test('every entry is complete and the list is long enough', () => {
  assert.ok(technologies.length >= 140)
  for (const tech of technologies) {
    assert.ok(tech.name && tech.ar, `${tech.name}: name and ar`)
    assert.ok(Array.isArray(tech.aliases), `${tech.name}: aliases`)
    assert.ok(spellings(tech).every(Boolean), `${tech.name}: empty spelling`)
  }
})

test('sorted by name', () => {
  const names = technologies.map(t => t.name.toLowerCase())
  assert.deepEqual(names, [...names].sort())
})

test('no spelling twice, inside one entry or across entries', () => {
  const owner = new Map()
  for (const tech of technologies) {
    const own = spellings(tech)
    assert.equal(new Set(own).size, own.length, `${tech.name}: a spelling twice`)
    for (const key of own) {
      assert.ok(!owner.has(key), `"${key}" in ${tech.name} and ${owner.get(key)}`)
      owner.set(key, tech.name)
    }
  }
})

test('none belongs to a site we have', () => {
  if (!existsSync(new URL('../site/sites.json', import.meta.url))) return
  const sites = read('../site/sites.json')
  const ours = new Set(sites.flatMap(site => [site.name, site.ar, ...(site.aliases || [])].filter(Boolean).map(clean)))
  for (const tech of technologies) {
    for (const key of spellings(tech)) assert.ok(!ours.has(key), `"${key}" in ${tech.name} is one of our sites`)
  }
})

test('search finds the one name', () => {
  const name = text => search(text, [], technologies).record
  for (const text of ['.net', 'dotnet', 'دوت نت']) assert.equal(name(text), '.NET')
  assert.equal(name('C'), 'C')
  assert.equal(name('C++'), 'C++')
  assert.equal(name('C#'), 'C#')
  assert.equal(name('سي'), 'C')
  assert.equal(name('سي بلس بلس'), 'C++')
  assert.equal(name('سي شارب'), 'C#')
  assert.equal(name('لارافيل'), 'Laravel')
})
