# Astrochat

Expo voice chat app with an Express API, Neon Postgres, Neon-managed Better Auth, and OpenRouter through Cloudflare AI Gateway.

## Run locally

1. Copy `.env.example` to `.env`. Set `DATABASE_URL` and `NEON_AUTH_BASE_URL`. The local `.env` is ignored by Git.
2. Set `OPENROUTER_API_KEY`, `CF_ACCOUNT_ID`, and `CF_AI_GATEWAY_ID` in `.env` to enable AI chat, transcription, and speech. Create an AI Gateway in Cloudflare and use its gateway name for `CF_AI_GATEWAY_ID`.
3. Run `npm run server` in one terminal and `npx expo start` in another.
4. On a physical phone, set `EXPO_PUBLIC_API_URL` to your computer's LAN URL, such as `http://192.168.1.10:3001`. The app also tries to infer the Expo development server host.

The API creates the `astro_messages` table on startup. Neon Auth manages its user and session tables in the `neon_auth` schema. The server keeps all provider and database credentials. Only the server URL is sent to the app.

## API

- `POST /api/auth/signup`, `POST /api/auth/signin`, `POST /api/auth/signout`
- `GET /api/messages`
- `POST /api/chat` with a `message` field
- `POST /api/transcribe` with base64 audio in `data` and its `format`
- `POST /api/speech` with a `text` field
- `GET /api/health`

Authenticated requests use the token returned by sign in or sign up in the `Authorization` header. The server checks each session with Neon Auth.

For deployment, serve the Express API over HTTPS, set `EXPO_PUBLIC_API_URL` to its public URL, and restrict `CORS_ORIGIN` to your web app origin. Native builds that use Expo audio or secure storage need a development or production build after adding those modules.

## Checks

Run `npx expo lint` and `npx tsc --noEmit` for the app. Run `node --check server/index.js` to check server syntax.
