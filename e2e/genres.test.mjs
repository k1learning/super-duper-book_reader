// Unit checks for the subject → shelf section mapping (app/lib/genres.js).
// Subject lists are trimmed from real Open Library results.
import assert from 'node:assert/strict'
import { cleanGenres, genresFromSubjects, searchableAuthor, searchableTitle } from '../app/lib/genres.js'

const cases = [
  ['Our Mutual Friend', ['Social life and customs', 'Classic Literature', 'Social classes', 'Fiction', 'English literature', 'London (england), fiction', 'Fiction, historical, general', 'Fiction, classics'], ['Fiction']],
  ['The Alchemist', ['Fables', 'Christian pilgrims and pilgrimages', 'Fiction', 'Alchemists'], ['Fiction']],
  ['Meditations', ['Philosophy', 'Nonfiction', 'Self-Help', 'Ethics', 'Conduct of life', 'Ancient Philosophy', 'Stoics', 'Stoicism'], ['Philosophy']],
  ['Zero to One', ['New business enterprises', 'Entrepreneurship', 'BUSINESS & ECONOMICS / Entrepreneurship', 'Small business'], ['Business']],
  ['Thinking, Fast and Slow', ['Intuition', 'Decision making', 'Cognitive psychology', 'Psychology', 'New York Times bestseller'], ['Psychology']],
  ['Steve Jobs', ['TECHNOLOGY & ENGINEERING / General', 'BIOGRAPHY & AUTOBIOGRAPHY / Business', 'Computer engineers', 'Biography', 'Biographies', 'Computer industry'], ['Biography & memoir', 'Technology']],
  ['The Republic', ['Political science', 'Early works to 1800', 'Philosophy', 'Utopias', 'Political science'], ['Politics & society', 'Philosophy']],
  ['Unknown', ['Accessible book', 'Protected DAISY', 'In library'], []],
]
for (const [title, subjects, want] of cases) {
  assert.deepEqual(genresFromSubjects(subjects), want, title)
}
assert.equal(searchableAuthor('Dickens, Charles, 1812-1870'), 'Charles Dickens')
assert.equal(searchableAuthor('Paulo Coelho & Alan R. Clarke'), 'Paulo Coelho')
assert.equal(searchableTitle('Atomic Habits: An Easy & Proven Way (z-lib.org)'), 'Atomic Habits')
assert.deepEqual(cleanGenres(['Science', 'Nope', 'Fiction', 'Fiction']), ['Fiction', 'Science'])
console.log(`genres: ${cases.length + 4} checks passed`)
