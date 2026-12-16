// Theme and home-layout variants. The choice lives on this device
// (localStorage) and is applied before first paint by the script in
// app/layout.jsx. ?theme=cafe&layout=focus in the URL sets it too, so a
// preview link can show any variant.

export const THEMES = [
  { id: 'classic', label: 'Classic', hint: 'Warm white and coral' },
  { id: 'cafe', label: 'Café', hint: 'Espresso, crema and cream' },
  { id: 'library', label: 'Bookshop', hint: 'Library green, brass and parchment' },
  { id: 'calm', label: 'Calm reading', hint: 'Paper, ink and quiet blue' },
]
// Each theme's web fonts, loaded only when that theme is in use, so the
// classic theme (and anyone not testing a variant) downloads nothing extra.
export const THEME_FONTS = {
  cafe: 'family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Nunito+Sans:wght@400;600;700',
  library: 'family=Libre+Baskerville:wght@400;700&family=Source+Sans+3:wght@400;600;700',
  calm: 'family=Literata:opsz,wght@7..72,400;7..72,500;7..72,600&family=Inter:wght@400;500;600;700',
}
const fontHref = (q) => `https://fonts.googleapis.com/css2?${q}&display=swap`

export const LAYOUTS = ['split', 'focus']
export const DEFAULT_THEME = 'classic'
export const DEFAULT_LAYOUT = 'split'

export const THEME_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search),s=localStorage,d=document.documentElement,T=${JSON.stringify(
  THEMES.map((t) => t.id)
)},L=${JSON.stringify(LAYOUTS)},t=q.get('theme'),l=q.get('layout');if(T.indexOf(t)>-1)s.setItem('bookwise-theme',t);if(L.indexOf(l)>-1)s.setItem('bookwise-layout',l);t=s.getItem('bookwise-theme');l=s.getItem('bookwise-layout');d.dataset.theme=T.indexOf(t)>-1?t:'${DEFAULT_THEME}';d.dataset.layout=L.indexOf(l)>-1?l:'${DEFAULT_LAYOUT}';var F=${JSON.stringify(
  Object.fromEntries(Object.entries(THEME_FONTS).map(([k, v]) => [k, fontHref(v)]))
)};if(F[d.dataset.theme]){var k=document.createElement('link');k.rel='stylesheet';k.href=F[d.dataset.theme];k.id='theme-fonts';document.head.appendChild(k)}}catch(e){}})()`

export function getTheme() {
  if (typeof document === 'undefined') return DEFAULT_THEME
  return document.documentElement.dataset.theme || DEFAULT_THEME
}

export function setTheme(id) {
  if (!THEMES.some((t) => t.id === id)) return
  document.documentElement.dataset.theme = id
  if (THEME_FONTS[id]) {
    let link = document.getElementById('theme-fonts')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'stylesheet'
      link.id = 'theme-fonts'
      document.head.appendChild(link)
    }
    link.href = fontHref(THEME_FONTS[id])
  }
  try {
    localStorage.setItem('bookwise-theme', id)
  } catch {}
}
