# Kingdom Odyssey

A medieval-themed private chat platform built with React, Vite, TypeScript, and Supabase.

## Local development

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
5. Run `npm run dev`.

## Deployment

Vercel should use the repository root and the default Vite build settings:

- Build command: `npm run build`
- Output directory: `dist`

Add the two Vite environment variables in Vercel for Production, Preview, and Development.

Only use the Supabase publishable key in the browser. Never expose a Supabase secret or service-role key.

## Project structure

- `src/App.tsx` — authentication, room list, and live chat experience
- `src/lib/supabase.ts` — Supabase client
- `src/styles.css` — Kingdom Odyssey visual theme
- `public/battlefield.png` — chat background artwork (add the selected battlefield image)
- `public/knights-icon.png` — favicon artwork (add the selected knights image)