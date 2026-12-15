# Login setup (email + Google)

The app now requires sign-in. Do these steps once, in this order.

## 1. Run the database migration

Supabase → SQL Editor → New query → paste `supabase/migrations/001_per_user_auth.sql` → Run.
Then do the same with `supabase/migrations/002_local_first_and_reading_sessions.sql` (reading sessions, file fingerprints, "Set aside" status). Run 002 **before** deploying the app code that ships with it.
Do this right before deploying the new code.

## 2. Set the redirect URLs

Supabase → Authentication → URL Configuration:

- **Site URL:** your production URL (e.g. `https://<your-app>.vercel.app`)
- **Redirect URLs:** add
  - `https://<your-app>.vercel.app/auth/callback`
  - `http://localhost:3000/auth/callback`
  - optionally `https://*-<your-vercel-team>.vercel.app/auth/callback` for preview deploys

## 3. Email sign-up

Supabase → Authentication → Sign In / Providers → **Email**: enabled (default).
Keep **Confirm email** on. Supabase's built-in mailer only sends a few emails per hour;
for real users, add your own SMTP under Authentication → Emails → SMTP Settings.

## 4. Google sign-in

1. Go to Google Cloud Console → APIs & Services → **OAuth consent screen**. Choose *External*, fill in
   app name (Bookwise), support email, and developer email. Add scopes `email`, `profile`, `openid`.
   While in *Testing*, add your testers' Gmail addresses; publish it when ready for anyone.
2. APIs & Services → **Credentials** → Create credentials → **OAuth client ID** → *Web application*.
   - **Authorized JavaScript origins:** `https://<your-app>.vercel.app` and `http://localhost:3000`
   - **Authorized redirect URIs:** `https://xikgwbkqcvhrfnkcxsnr.supabase.co/auth/v1/callback`
     (the exact value is shown in Supabase on the Google provider page)
3. Copy the **Client ID** and **Client secret**.
4. Supabase → Authentication → Sign In / Providers → **Google** → enable, paste both, Save.

## 5. Claim your existing books

Sign up once in the app, copy your user id from Supabase → Authentication → Users, then run:

```sql
update public.books set user_id = '<your-user-id>' where user_id is null;
```
