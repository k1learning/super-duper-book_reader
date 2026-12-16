// The fixed list of shelf sections, and the rules that turn library subject
// headings (Open Library subjects, Google Books categories) into them.
// Pure functions only: used by the server classifier and by the UI.

export const GENRES = [
  'Fiction',
  'Philosophy',
  'Business',
  'Economics',
  'Self-help',
  'Psychology',
  'History',
  'Biography & memoir',
  'Science',
  'Technology',
  'Politics & society',
  'Religion & spirituality',
  'Health',
  'Poetry',
  'Art & design',
  'Writing & language',
]

export const MAX_GENRES_PER_BOOK = 3

// Each rule: [genre, regex]. Tested against one lower-cased subject string.
const RULES = [
  ['Poetry', /\bpoe(try|ms?|tic)\b|\bverse\b|\bsonnets?\b/],
  ['Fiction', /\bfiction\b|\bnovels?\b|\bnovella\b|\bshort stories\b|\bfantasy\b|\bthrillers?\b|\bdetective\b|\bmystery\b|\bromance\b|\bfables?\b|\bfairy tales?\b|\bliterature\b|\bdomestic fiction\b|\bbildungsroman\b|\bdrama\b/],
  ['Philosophy', /\bphilosoph|\bstoic|\bethics\b|\bmetaphysic|\bepistemolog|\bexistentialis|\blogic\b|\bmorals?\b/],
  ['Business', /\bbusiness\b|\bmanagement\b|\bleadership\b|\bentrepreneur|\bmarketing\b|\bstartups?\b|\bsales\b|\bnegotiat|\bstrateg(y|ic)\b|\bcareer|\borganizational\b|\binvest(ing|ment)s?\b|\bpersonal finance\b/],
  ['Economics', /\beconomic|\bfinance\b|\bmoney\b|\bcapitalism\b|\bmarkets?\b/],
  ['Self-help', /\bself[- ]help\b|\bself[- ]actualization\b|\bself[- ]improvement\b|\bpersonal growth\b|\bsuccess\b|\bhabits?\b|\bmotivation|\bproductivity\b|\bconduct of life\b|\bhappiness\b|\bmindfulness\b|\bpublic speaking\b|\bstorytelling\b|\bcommunication\b/],
  ['Psychology', /\bpsycholog|\bcognitive\b|\bbehavio(u)?r|\bmind\b|\bemotions?\b|\bneuroscience\b|\bdecision making\b/],
  ['History', /\bhistory\b|\bhistorical\b|\bwars?\b|\bancient\b|\bmedieval\b|\bcivilization|\bempires?\b|\bcentury\b/],
  ['Biography & memoir', /\bbiograph|\bautobiograph|\bmemoirs?\b|\bdiaries\b|\bcorrespondence\b|\bpersonal narratives?\b/],
  ['Science', /(?<!political |social )\bsciences?\b|\bphysics\b|\bchemistry\b|\bbiology\b|\bevolution\b|\bastronom|\bmathematic|\bcosmology\b|\bnature\b|\bgenetics\b|\becology\b/],
  ['Technology', /\btechnolog|\bcomputers?\b|\bcomputing\b|\bprogramming\b|\bsoftware\b|\bartificial intelligence\b|\bmachine learning\b|\binternet\b|\bengineering\b|\bdata\b/],
  ['Politics & society', /\bpolitic|\bsociety\b|\bsocial\b|\bsociology\b|\bgovernment\b|\bdemocracy\b|\blaw\b|\bjustice\b|\bculture\b|\banthropolog/],
  ['Religion & spirituality', /\breligio|\bspiritual|\bgod\b|\bchristian|\bbible\b|\bbuddhis|\bhindu|\bislam|\bjudaism|\btheolog|\bmysticism\b|\bmeditation\b|\byoga\b|\bzen\b|\bgita\b|\bupanishad/],
  ['Health', /\bhealth\b|\bmedic(al|ine)\b|\bnutrition\b|\bdiet\b|\bfitness\b|\bexercise\b|\bsleep\b|\bwellness\b/],
  ['Art & design', /\bart\b|\barts\b|\bdesign\b|\barchitecture\b|\bphotograph|\bmusic\b|\bpainting\b|\bfilm\b|\bcreativity\b/],
  ['Writing & language', /\bwriting\b|\bauthorship\b|\blanguage\b|\bgrammar\b|\brhetoric\b|\bcreative writing\b|\bnarration\b|\bliterary criticism\b|\blinguistics\b/],
]

// Subject headings that say nothing about the kind of book.
const NOISE = /^(accessible book|protected daisy|in library|lending library|large type books|open library|staff picks|nyt:|reading level|overdrive|new york times|award|translations? into|english language|textbooks|juvenile works|internet archive|long now|readers?$|general$)/

function cleanSubject(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

// Turns a list of subject strings into ranked shelf sections.
// Subjects are noisy: Open Library lists dozens per work. Each subject
// votes once per section it matches; the first few subjects (usually the
// most specific ones) count double.
export function genresFromSubjects(subjects, { max = 2 } = {}) {
  const scores = new Map()
  const list = (subjects || []).map(cleanSubject).filter((s) => s && !NOISE.test(s))
  list.forEach((subject, i) => {
    const weight = i < 8 ? 2 : 1
    for (const [genre, re] of RULES) {
      if (re.test(subject)) scores.set(genre, (scores.get(genre) || 0) + weight)
    }
  })
  if (scores.size === 0) return []

  // "Fiction" subjects also often mention history, society etc. (the
  // setting of a novel). When fiction clearly dominates, it's a novel.
  const fiction = scores.get('Fiction') || 0
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1])
  const top = ranked[0][1]
  if (fiction >= 4 && fiction >= top * 0.6) {
    const rest = ranked.filter(([g, s]) => g !== 'Fiction' && (g === 'Poetry' || g === 'Philosophy') && s >= fiction)
    return ['Fiction', ...rest.map(([g]) => g)].slice(0, max)
  }
  // A biography is filed as one first, next to what its subject is known for.
  const bio = scores.get('Biography & memoir') || 0
  if (bio >= 4 && bio >= top * 0.4) {
    const next = ranked.find(([g]) => g !== 'Biography & memoir')
    return ['Biography & memoir', ...(next && next[1] >= Math.max(2, top * 0.5) ? [next[0]] : [])].slice(0, max)
  }
  // Keep sections that score close to the best one.
  return ranked
    .filter(([, s]) => s >= Math.max(2, top * 0.5))
    .map(([g]) => g)
    .slice(0, max)
}

// Keeps only known sections, in list order, no duplicates.
export function cleanGenres(genres) {
  const wanted = new Set((Array.isArray(genres) ? genres : []).map(String))
  return GENRES.filter((g) => wanted.has(g)).slice(0, MAX_GENRES_PER_BOOK)
}

// "Dickens, Charles, 1812-1870" → "Charles Dickens"; "A & B" → "A".
export function searchableAuthor(author) {
  let a = String(author || '').split(/\s*(?:&|;| and )\s*/i)[0]
  a = a.replace(/,?\s*\d{3,4}\s*-\s*(\d{3,4})?\.?/g, '').trim()
  const parts = a.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length === 2 && !/\s/.test(parts[0])) a = `${parts[1]} ${parts[0]}`
  return a.replace(/\s+/g, ' ').trim()
}

// Strips edition noise from a title so a library search can find it.
export function searchableTitle(title) {
  return String(title || '')
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\((?:[^)]*(?:edition|ebook|z-lib|libgen|pdf)[^)]*)\)/gi, ' ')
    .replace(/\s*[:–—-]\s.*$/, '') // drop subtitles
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}
