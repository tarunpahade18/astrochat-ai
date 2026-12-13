# Astrovaani

The app is named Astrovaani on devices, with iOS and Android application ID `com.astrovaaniai.app`. The existing Expo project slug remains `astrochat` because its EAS project ID is linked to that slug; the existing API address remains available to installed clients.

Expo voice chat app with a Cloudflare Worker API, Neon Postgres, Neon-managed Better Auth, and OpenRouter through Cloudflare AI Gateway. The original Express server remains available for local development.

The production API is at https://astrochat-api.tarunpahade55.workers.dev. The app uses this URL by default.

The deployed Worker uses OpenRouter's NVIDIA Nemotron 3 Ultra for chat and Cloudflare Workers AI Aura 2 English for spoken replies. The mobile app uses device speech recognition to end a spoken turn automatically. Cloudflare Whisper remains available at `/api/transcribe` for uploaded recordings.

## Run locally

### Continue with Apple

The iOS sign-in screen uses Apple's native sign-in sheet. Enable Apple as a social provider in Neon Auth and configure its native app audience as `com.astrovaaniai.app`; Apple must also have Sign in with Apple enabled for that App ID. The Worker forwards the Apple identity token to Neon Auth's `/sign-in/social` endpoint and stores the returned session in the app. Create a new iOS development or production build after enabling the `expo-apple-authentication` plugin and `ios.usesAppleSignIn` capability. Apple sign-in is shown only on supported iOS devices.

1. Copy `.env.example` to `.env`. Set `DATABASE_URL` and `NEON_AUTH_BASE_URL`. The local `.env` is ignored by Git.
2. Run `npx expo start`. Its API URL comes from `EXPO_PUBLIC_API_URL` or the hosted default.
3. To use the local Express API, run `npm run server` and set `EXPO_PUBLIC_API_URL` to your computer's LAN URL, such as `http://192.168.1.10:3001`.

Neon Auth manages its user and session tables in the `neon_auth` schema. The Worker has `DATABASE_URL` and `NEON_AUTH_BASE_URL` as secret bindings. The app receives only the public API URL.

## API

- `POST /api/auth/signup`, `POST /api/auth/signin`, `POST /api/auth/signout`
- `GET /api/messages`
- `GET /api/profile`
- `POST /api/chat` with a `message` field
- `POST /api/transcribe` with base64 audio in `data` and its `format`
- `POST /api/speech` with a `text` field
- `GET /api/health`

Authenticated requests use the token returned by sign in or sign up in the `Authorization` header. The server checks each session with Neon Auth.

The Cloudflare Worker source is in `worker/index.js`, with deployment settings in `wrangler.jsonc`. Run `npm run worker:build` and `wrangler deploy` to publish it. The deployed Worker needs `DATABASE_URL`, `NEON_AUTH_BASE_URL`, and `OPENROUTER_SECRET` as secret bindings; `AI` is configured in `wrangler.jsonc`. Keep provider keys out of Expo public variables and plain text Worker variables.

After sign-in, the orb greets the user with an astrology question and starts listening when playback finishes. In a development or production native build, speech recognition supplies interim captions, automatically ends each spoken turn, and microphone volume drives the orb animation. In Expo Go, the app records when the orb or voice pill is touched and transcribes after a second touch; Expo Go does not contain `expo-speech-recognition`. Each AI reply is split into short speech parts, with the next parts prepared while the first plays. The reply appears one page at a time below the orb, with no more than three lines visible; the full conversation remains in History. A cylindrical Talk Now voice control sits above the smaller Type instead action and changes to listening, finish, or a red interrupt action as needed. The profile icon opens account details and sign-out. The shared chat prompt keeps spoken replies brief, focused on astrology, and free of emojis and bold markers.

## Checks

Run `npx expo lint` and `npx tsc --noEmit` for the app. Run `node --check server/index.js` and `npm run worker:build` for the backend.
