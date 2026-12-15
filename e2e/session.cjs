function b64url(s) { return Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
const exp = Math.floor(Date.now() / 1000) + 3600 * 24
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'reader@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' }, created_at: new Date().toISOString() }
const jwt = [b64url('{"alg":"HS256","typ":"JWT"}'), b64url(JSON.stringify({ sub: user.id, exp, role: 'authenticated', aud: 'authenticated', email: user.email })), 'sig'].join('.')
const session = { access_token: jwt, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'refresh', user }
module.exports.cookie = { name: 'sb-127-auth-token', value: 'base64-' + b64url(JSON.stringify(session)), domain: 'localhost', path: '/' }
