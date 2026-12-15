// Makes a Playwright browser context behave like a browser without
// Promise.withResolvers (Safari < 17.4, Chrome/Edge < 119, Firefox < 121).
// PDF.js 4 needs it, and a web worker doesn't see the page's polyfills, so
// both the page and the PDF worker lose it.
async function simulateOlderBrowser(context) {
  await context.addInitScript(() => {
    delete Promise.withResolvers
  })
  // A module's imports run before its own code, so the removal goes in a tiny
  // module imported first by whichever worker file is loaded first.
  await context.route('**/__e2e/old-browser.mjs', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'delete Promise.withResolvers;\n' })
  )
  let workerEntrySeen = false
  await context.route(/\/pdf\.worker[^/]*\.m?js(\?.*)?$/, async (route) => {
    const res = await route.fetch()
    let body = await res.text()
    if (!workerEntrySeen) {
      workerEntrySeen = true
      body = "import '/__e2e/old-browser.mjs';\n" + body
    }
    await route.fulfill({ response: res, body })
  })
}

module.exports = { simulateOlderBrowser }
