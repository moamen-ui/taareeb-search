import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clean, isPrivate, search, startingWith} from '../site/search.js'

const tech = (name, ar, ...aliases) => ({name, ar, aliases})
const sites = [tech('Angular', 'أنجولار', 'انجيولار', 'ng'), tech('NgRx', 'إن جي آر إكس'), tech('React', 'رياكت'), tech('Cypress', 'سايبرس')]
const technologies = [tech('.NET', 'دوت نت', 'dotnet'), tech('C', 'سي'), tech('C++', 'سي بلس بلس'), tech('C#', 'سي شارب'), tech('React Native', 'رياكت نيتف'), tech('Cypress', 'سيبرس')]
const run = text => {
  const result = search(text, sites, technologies)
  return result && [result.found.map(site => site.name).join(), result.record]
}

test('one spelling for all', () => {
  for (const text of ['أنجولار', 'انجولار', 'إنجولار', 'أَنْجولار', 'أنـجولار ', 'أنجولار.']) assert.equal(clean(text), 'انجولار')
  assert.equal(clean('ڤيو'), 'فيو')
  assert.equal(clean('٣٦٥ Foo-Bar'), '365foobar')
})

test('names, spellings and beginnings', () => {
  for (const text of ['انجيولار', 'أنجولار', 'angular', 'ANGULAR', 'ang']) assert.deepEqual(run(text), ['Angular', 'Angular'])
  assert.deepEqual(run('ng'), ['Angular,NgRx', 'ng'])
  assert.deepEqual(run('react'), ['React', 'React'])
  assert.deepEqual(run('React Native'), ['', 'React Native'])
  assert.deepEqual(startingWith('ان', sites).map(site => site.name), ['Angular', 'NgRx'])
  assert.equal(run(' .. '), null)
})

test('what we do not have goes under one name', () => {
  for (const text of ['.net', 'dotnet', 'دوت نت', 'DotNet']) assert.deepEqual(run(text), ['', '.NET'])
  assert.deepEqual(['c', 'C++', 'c#', 'سي'].map(text => run(text)[1]), ['C', 'C++', 'C#', 'C'])
  assert.deepEqual(run('Some-Thing'), ['', 'something'])
})

test('a spelling that only the second list knows finds a site that has joined', () => {
  assert.deepEqual(run('سيبرس'), ['Cypress', 'Cypress'])
})

test('personal text is never recorded', () => {
  for (const text of ['someone@example.com', 'someone＠example', 'https://example.test/a', 'www.example', 'example.com', 'موقع.كوم/صفحة', '010 1234 5678', '+20-10-1234', '٠١٠١٢٣٤٥٦٧٨', '९१२२३३४४५', '০১২৩৪৫৬৭৮', '๐๑๒๓๔๕๖๗๘', 'example。com', 'one two three four five', 'x'.repeat(41)])
    assert.deepEqual(run(text), ['', '(other)'], text)
  for (const text of ['htmx', 'foo.js', '.foo', 'one two three four', 'x'.repeat(40), 'es2026']) assert.equal(isPrivate(text), false, text)
})
