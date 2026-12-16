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
export const LAYOUTS = ['split', 'focus']
export const DEFAULT_THEME = 'classic'
export const DEFAULT_LAYOUT = 'split'

export const THEME_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search),s=localStorage,d=document.documentElement,T=${JSON.stringify(
  THEMES.map((t) => t.id)
)},L=${JSON.stringify(LAYOUTS)},t=q.get('theme'),l=q.get('layout');if(T.indexOf(t)>-1)s.setItem('bookwise-theme',t);if(L.indexOf(l)>-1)s.setItem('bookwise-layout',l);t=s.getItem('bookwise-theme');l=s.getItem('bookwise-layout');d.dataset.theme=T.indexOf(t)>-1?t:'${DEFAULT_THEME}';d.dataset.layout=L.indexOf(l)>-1?l:'${DEFAULT_LAYOUT}'}catch(e){}})()`

export function getTheme() {
  if (typeof document === 'undefined') return DEFAULT_THEME
  return document.documentElement.dataset.theme || DEFAULT_THEME
}

export function setTheme(id) {
  if (!THEMES.some((t) => t.id === id)) return
  document.documentElement.dataset.theme = id
  try {
    localStorage.setItem('bookwise-theme', id)
  } catch {}
}
