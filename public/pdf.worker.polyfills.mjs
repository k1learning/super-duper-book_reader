// Runs inside the PDF.js Web Worker before PDF.js itself.
//
// PDF.js 4.x calls Promise.withResolvers, which only shipped in Chrome/Edge
// 119, Firefox 121 and Safari 17.4. app/polyfill.js adds it to the page, but a
// Web Worker is a separate JavaScript world and doesn't see the page's
// polyfills. Without this, every PDF fails to open on an older browser.
if (typeof Promise.withResolvers !== 'function') {
  Promise.withResolvers = function withResolvers() {
    let resolve
    let reject
    const promise = new Promise((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }
}
