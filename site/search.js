// The search rules, without the page, so that they can be tested alone and reused by the collection.

// Repositories that are never listed, whatever they carry.
const BLOCKED = ['php-docs-ar']
export const isBlocked = text => BLOCKED.some(name => String(text).toLowerCase().includes(name))

const westernDigits = s => s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0)

// One spelling for all: capitals, hamza, taa marbuta, alef maqsura, Persian letters, tashkeel, tatweel, digits,
// spaces, dots and dashes. + and # stay, because C, C++ and C# are three languages.
export const clean = text => westernDigits(text.normalize('NFKC').toLowerCase())
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك')
  .replace(/ڤ/g, 'ف').replace(/پ/g, 'ب').replace(/چ/g, 'ج')
  .replace(/[^\p{L}\p{N}+#]/gu, '')

const keys = tech => [tech.name, tech.ar, ...tech.aliases].map(clean)

export const startingWith = (text, sites) => {
  const word = clean(text)
  return word ? sites.filter(site => keys(site).some(key => key.startsWith(word))) : []
}

// A finished search. Returns the sites found (perhaps none) and the one name to record it under.
export function search(text, sites, technologies) {
  const word = clean(text)
  if (!word) return null
  const exact = sites.filter(site => keys(site).includes(word))
  // Two letters such as "ng" are more often a beginning than a name.
  if (exact.length && word.length > 2) return {found: exact, record: exact.length === 1 ? exact[0].name : word}
  const known = technologies.find(tech => keys(tech).includes(word))
  // A technology that has joined since: a spelling only this list knows still finds its site.
  const joined = known ? sites.filter(site => keys(site).includes(clean(known.name))) : []
  if (joined.length) return {found: joined, record: joined[0].name}
  if (known && !exact.length) return {found: [], record: known.name}
  const found = startingWith(text, sites)
  if (found.length) return {found, record: found.length === 1 ? found[0].name : word}
  return {found: [], record: isPrivate(text) ? '(other)' : word}
}

// Text that may hold something personal: only counted, its words are never sent.
export function isPrivate(text) {
  const plain = westernDigits(text.normalize('NFKC')).replace(/\u3002/g, '.').trim()
  return plain.length > 40
    || plain.split(/\s+/).length > 4
    || plain.includes('@')
    || /:\/\/|www\./i.test(plain)
    || /[\p{L}\p{N}-]\.(?!(js|ts)(?![\p{L}\p{N}]))\p{L}{2,}/iu.test(plain)
    || /\p{Nd}{6}/u.test(plain.replace(/[^\p{L}\p{N}]/gu, ''))
}
