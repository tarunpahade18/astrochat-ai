# Astrochat

Expo voice chat app with a Cloudflare Worker API, Neon Postgres, Neon-managed Better Auth, and OpenRouter through Cloudflare AI Gateway. The original Express server remains available for local development.

The production API is at https://astrochat-api.tarunpahade55.workers.dev. The app uses this URL by default.

OpenRouter uses NVIDIA Nemotron 3.5 Lightning for chat and Nemotron 3.5 Transcribe for speech input. Spoken replies use Gemini 2.5 Flash TTS because OpenRouter does not list a Nemotron speech generation model.

## Run locally

1. Copy `.env.example` to `.env`. Set `DATABASE_URL` and `NEON_AUTH_BASE_URL`. The local `.env` is ignored by Git.
2. Run `npx expo start`. Its API URL comes from `EXPO_PUBLIC_API_URL` or the hosted default.
3. To use the local Express API, run `npm run server` and set `EXPO_PUBLIC_API_URL` to your computer's LAN URL, such as `http://192.168.1.10:3001`.

Neon Auth manages its user and session tables in the `neon_auth` schema. The Worker has `DATABASE_URL` and `NEON_AUTH_BASE_URL` as secret bindings. The app receives only the public API URL.

## API

- `POST /api/auth/signup`, `POST /api/auth/signin`, `POST /api/auth/signout`
- `GET /api/messages`
- `POST /api/chat` with a `message` field
- `POST /api/transcribe` with base64 audio in `data` and its `format`
- `POST /api/speech` with a `text` field
- `GET /api/health`

Authenticated requests use the token returned by sign in or sign up in the `Authorization` header. The server checks each session with Neon Auth.

The Cloudflare Worker source is in `worker/index.js`. Run `npm run worker:build` to create its bundled module. After changes, redeploy the bundle and preserve the Worker secret bindings. The hosted Worker uses Cloudflare AI Gateway `default`. Add `OPENROUTER_API_KEY` and `CF_AIG_TOKEN` Worker secrets to enable AI chat, transcription, and speech. The authenticated gateway requires `cf-aig-authorization` for provider-native requests. Native builds that use Expo audio or secure storage need a development or production build after adding those modules.

## Checks

Run `npx expo lint` and `npx tsc --noEmit` for the app. Run `node --check server/index.js` and `npm run worker:build` for the backend.
