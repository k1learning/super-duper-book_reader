// The reader's name: what they asked us to call them during onboarding.
// Stored in Supabase user_metadata.display_name. An empty string means they
// chose to skip; undefined means we haven't asked yet.

export function firstWord(s) {
  return String(s || '').trim().split(/\s+/)[0] || ''
}

// Suggest a first name from the sign-in provider (Google fills full_name).
export function suggestedName(meta = {}) {
  return firstWord(meta.full_name || meta.name || '')
}

export function cleanName(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40)
}

// "Good morning" / "Good afternoon" / "Good evening", from the reader's own clock.
export function timeGreeting(date = new Date()) {
  const h = date.getHours()
  if (h >= 5 && h < 12) return 'Good morning'
  if (h >= 12 && h < 17) return 'Good afternoon'
  return 'Good evening'
}

export function withName(phrase, name) {
  return name ? `${phrase}, ${name}` : phrase
}
