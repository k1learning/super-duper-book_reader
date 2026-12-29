// Finding Book and chapter headings in page text. node e2e/outline.test.mjs
import assert from 'node:assert/strict'
import { createHeadingCollector, headingsOnPage, linesFromItems, marksFromBookmarks } from '../app/lib/outline.mjs'

const titles = (lines) => headingsOnPage(lines).map((h) => `${h.kind}|${h.title}`)

assert.deepEqual(titles(['BOOK THE FIRST.', 'THE CUP AND THE LIP.', 'CHAPTER I.', 'ON THE LOOK OUT.', 'In these times of ours, though']), [
  'book|Book The First: The Cup And The Lip',
  'chapter|Chapter I: On The Look Out',
])
assert.deepEqual(titles(['Chapter 12: The Long Way Home']), ['chapter|Chapter 12: The Long Way Home'])
assert.deepEqual(titles(['C H A P T E R  I V', 'It was late.']), ['chapter|Chapter IV'])
assert.deepEqual(titles(['PART TWO']), ['book|Part Two'])
assert.deepEqual(titles(['CHAPTER ONE']), ['chapter|Chapter One'])

// Sentences, not headings.
assert.deepEqual(titles(['Chapter 5 shows that the plan', 'part one of the story', 'Book ideas for later', 'Part of the reason', 'Chapter 3, which we']), [])
// A printed contents page.
assert.deepEqual(titles(['CONTENTS', 'Chapter 1 Start', 'Chapter 2 Middle', 'Chapter 3 End']), [])

// Running headers count once; chapter numbers restart in a new Book.
const c = createHeadingCollector()
c.add(1, ['BOOK THE FIRST', 'CHAPTER I'])
c.add(2, ['CHAPTER I', 'text'])
c.add(9, ['BOOK THE SECOND', 'CHAPTER I'])
c.add(10, ['BOOK THE SECOND', 'text'])
assert.deepEqual(c.marks.map((m) => `${m.page}:${m.title}`), ['1:Book The First', '1:Chapter I', '9:Book The Second', '9:Chapter I'])

const item = (str, x, y, width) => ({ str, width, transform: [12, 0, 0, 12, x, y] })
assert.deepEqual(linesFromItems([item('IV', 80, 700, 12), item('CHAPTER', 10, 700, 60), item('body', 10, 600, 30)]), ['CHAPTER IV', 'body'])

const pdf = {
  getOutline: async () => [
    { title: 'Book One', dest: [0], items: [{ title: 'Arrival', dest: 'a', items: [] }] },
    { title: 'Broken', dest: null, items: [] },
  ],
  getDestination: async () => [{ num: 7 }],
  getPageIndex: async () => 4,
}
assert.deepEqual(await marksFromBookmarks(pdf), [
  { kind: 'book', title: 'Book One', page: 1 },
  { kind: 'chapter', title: 'Arrival', page: 5 },
])
console.log('Outline checks passed')
