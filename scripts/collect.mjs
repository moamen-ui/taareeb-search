// Collects the Arabic docs sites: every public repository of the owner that carries the topic and the small file.
// A broken file keeps the last good entry and is reported; a failed listing changes nothing.
import {appendFile, readFile, writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {clean, isBlocked} from '../site/search.js'

const OWNER = 'moamen-ui'
const TOPIC = 'taareeb-docs'
const FILE = 'taareeb.json'
const LIST = new URL('../site/sites.json', import.meta.url)
const DAY = 86400000

export async function collect(previous, get) {
  const repos = await publicRepos(get)
  const sites = [], problems = [], notices = []
  const take = async name => {
    try {
      const site = {repo: name, ...check(JSON.parse(await get(`/repos/${OWNER}/${name}/contents/${FILE}`)))}
      if (!isBlocked(site.url)) sites.push(site)
    } catch (error) {
      const last = previous.find(site => site.repo === name)
      if (last) sites.push(last)
      problems.push(`${name}: ${error.message} (${last ? 'the last good entry stays' : 'not listed yet'})`)
    }
  }
  const listed = repos.filter(repo => repo.topics.includes(TOPIC) && !isBlocked(repo.name)).map(repo => repo.name)
  for (const name of listed) await take(name)
  // A site that vanished from the listing: ask for that repository itself, so an incomplete answer cannot drop it silently.
  for (const {repo: name} of previous.filter(site => !listed.includes(site.repo) && !isBlocked(site.repo))) {
    let found
    try { found = JSON.parse(await get(`/repos/${OWNER}/${name}`)) } catch (error) {
      if (/ 404$/.test(error.message)) { notices.push(`${name}: the repository is gone, so it is no longer listed`); continue }
      problems.push(`${name}: ${error.message} (the last good entry stays)`)
      sites.push(previous.find(site => site.repo === name))
      continue
    }
    if (found.private === false && found.topics?.includes(TOPIC)) {
      problems.push(`${name}: the listing did not show it, but the repository has the topic`)
      await take(name)
    } else notices.push(`${name}: it no longer carries the topic or is no longer public, so it is no longer listed`)
  }
  return {sites: sites.sort((a, b) => a.repo < b.repo ? -1 : 1), problems, notices}
}

// The full listing, not the search API: a search may answer with incomplete results, and a site would disappear.
async function publicRepos(get) {
  const all = []
  for (let page = 1; ; page++) {
    const repos = JSON.parse(await get(`/users/${OWNER}/repos?type=owner&sort=full_name&per_page=100&page=${page}`))
    all.push(...repos)
    if (repos.length < 100) break
  }
  if (!all.length) throw new Error('the list of repositories came back empty')
  return all.filter(repo => repo.private === false)
}

export function check(file) {
  const text = (key, value) => {
    if (typeof value !== 'string' || !clean(value) || value.length > 60 || /[\u0000-\u001f\u007f<>]/.test(value)) throw new Error(`"${key}" is missing or wrong`)
    return value.trim()
  }
  if (!Array.isArray(file?.aliases)) throw new Error('"aliases" must be a list')
  const site = {
    name: text('name', file.name),
    ar: text('ar', file.ar),
    aliases: file.aliases.map(alias => text('aliases', alias)),
    url: String(file.url),
    date: String(file.date),
  }
  if (file.source !== undefined) site.source = text('source', file.source)
  if (!URL.canParse(site.url) || new URL(site.url).protocol !== 'https:') throw new Error('"url" must be an https address')
  site.url = new URL(site.url).href
  const day = new Date(site.date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(site.date) || isNaN(day) || day.toISOString().slice(0, 10) !== site.date) throw new Error('"date" must be a real date, YYYY-MM-DD')
  return site
}

// GitHub stops a schedule after 60 days without activity. A commit is activity, so a quiet list is still saved every 25 days.
export const mustSave = (old, sites, today) =>
  JSON.stringify(old.sites) !== JSON.stringify(sites) || !(new Date(today) - new Date(old.checked) < 25 * DAY)

async function github(path) {
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch('https://api.github.com' + path, {
      headers: {
        Accept: 'application/vnd.github.raw+json',
        ...(process.env.GITHUB_TOKEN && {Authorization: `Bearer ${process.env.GITHUB_TOKEN}`}),
      },
      signal: AbortSignal.timeout(20000),
    }).catch(error => ({ok: false, status: error.message}))
    if (answer.ok) return answer.text()
    if (answer.status === 404 || attempt === 3) throw new Error(`GitHub answered ${answer.status}`)
    await new Promise(done => setTimeout(done, attempt * 2000))
  }
}

async function main() {
  const old = JSON.parse(await readFile(LIST, 'utf8'))
  const today = new Date().toISOString().slice(0, 10)
  let {sites} = old, problems, notices = []
  try {
    ({sites, problems, notices} = await collect(old.sites, github))
  } catch (error) {
    problems = [`Nothing was collected, the list stays as it was: ${error.message}`]
  }
  if (mustSave(old, sites, today)) await writeFile(LIST, JSON.stringify({checked: today, sites}, null, 2) + '\n')
  console.log(`${sites.length} sites: ${sites.map(site => site.name).join(', ').replace(/\s+/g, ' ')}`)
  for (const notice of notices) console.log(`::notice::${notice.replace(/\s+/g, ' ')}`)
  for (const problem of problems) console.log(`::error::${problem.replace(/\s+/g, ' ')}`)
  // Not an exit code: the other sites are published first, then the last job of the workflow fails.
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `problems=${problems.length > 0}\n`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
