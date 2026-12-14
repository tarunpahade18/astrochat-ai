import { neon } from '@neondatabase/serverless';
import { astrologySystemPrompt, cleanAstrologyReply } from '../shared/astrologyPrompt.mjs';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
});
const error = (message, status) => json({ error: message }, status);
const authUrl = env => env.NEON_AUTH_BASE_URL.replace(/\/$/, '');
const openRouterUrl = 'https://openrouter.ai/api/v1';
const audioTypes = { m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm' };
const encodeCookie = cookie => btoa(cookie).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decodeCookie = token => atob(token.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - token.length % 4) % 4));
const database = env => neon(env.DATABASE_URL);

async function body(request) {
  if (Number(request.headers.get('content-length') || 0) > 12000000) throw new Error('Request is too large');
  return request.json();
}
async function session(request, env) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!token || token.length > 5000) return null;
  let cookie;
  try { cookie = decodeCookie(token); } catch { return null; }
  if (!cookie.startsWith('__Secure-neon-auth.session_token=') && !cookie.startsWith('neon-auth.session_token=')) return null;
  const response = await fetch(authUrl(env) + '/get-session', { headers: { Cookie: cookie } });
  if (!response.ok) return null;
  const data = await response.json();
  return data?.user?.id ? { userId: data.user.id, name: data.user.name, email: data.user.email, cookie } : null;
}
async function provider(env, path, data) {
  if (!env.OPENROUTER_SECRET) throw new Error('OpenRouter API key is missing from the Worker');
  const response = await fetch(openRouterUrl + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENROUTER_SECRET}`, 'Content-Type': 'application/json', 'HTTP-Referer': env.APP_URL || 'https://astrochat-api.tarunpahade55.workers.dev', 'X-Title': 'Astrovaani' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`AI provider returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
async function groq(env, path, data, contentType) {
  if (!env.GROQ_API) throw new Error('Groq API key is missing from the Worker');
  const response = await fetch(`https://api.groq.com/openai/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GROQ_API}`, ...(contentType ? { 'Content-Type': contentType } : {}) },
    body: data,
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Groq returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
async function deepgram(env, path, data, contentType) {
  if (!env.DEEPGRAM_API) throw new Error('Deepgram API key is missing from the Worker');
  const response = await fetch(`https://api.deepgram.com/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Token ${env.DEEPGRAM_API}`, 'Content-Type': contentType },
    body: data,
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Deepgram returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
function decodeAudio(data) {
  const raw = atob(data);
  return Uint8Array.from(raw, char => char.charCodeAt(0));
}
async function signInOrUp(request, env, mode) {
  const input = await body(request);
  const email = String(input.email || '').trim().toLowerCase();
  const name = String(input.name || '').trim();
  const password = String(input.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email) || (mode === 'signup' && !name) || password.length < 8) return error('Enter a valid email and password of at least 8 characters.', 400);
  const response = await fetch(authUrl(env) + (mode === 'signup' ? '/sign-up/email' : '/sign-in/email'), {
    method: 'POST', headers: { 'content-type': 'application/json', Origin: env.APP_URL || 'http://localhost:8081' },
    body: JSON.stringify(mode === 'signup' ? { email, password, name: name.slice(0, 80) } : { email, password }),
  });
  const data = await response.json();
  if (!response.ok) return error(data.message || 'Authentication failed', response.status < 500 ? response.status : 502);
  const cookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || ''];
  const cookie = cookies.map(item => item.split(';')[0]).find(item => item.includes('session_token='));
  if (!cookie) return error('Neon Auth did not return a session. Check email verification settings.', 502);
  return json({ user: data.user, token: encodeCookie(cookie) }, mode === 'signup' ? 201 : 200);
}
async function signInWithApple(request, env) {
  const input = await body(request);
  const identityToken = typeof input.identityToken === 'string' ? input.identityToken : '';
  if (!identityToken || identityToken.length > 10000) return error('Apple identity token is missing.', 400);
  const response = await fetch(authUrl(env) + '/sign-in/social', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: env.APP_URL || 'http://localhost:8081' },
    body: JSON.stringify({ provider: 'apple', idToken: { token: identityToken } }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return error(data.message || 'Apple sign-in failed. Check the Apple provider in Neon Auth.', response.status < 500 ? response.status : 502);
  const cookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || ''];
  const cookie = cookies.map(item => item.split(';')[0]).find(item => item.includes('session_token='));
  if (!cookie) return error('Neon Auth did not return an Apple session.', 502);
  return json({ user: data.user, token: encodeCookie(cookie) });
}
async function handle(request, env) {
  const { pathname } = new URL(request.url);
  const sql = database(env);
  if (pathname === '/api/health' && request.method === 'GET') {
    await sql`SELECT 1`;
    return json({ ok: true });
  }
  if (pathname === '/api/auth/signup' && request.method === 'POST') return signInOrUp(request, env, 'signup');
  if (pathname === '/api/auth/signin' && request.method === 'POST') return signInOrUp(request, env, 'signin');
  if (pathname === '/api/auth/apple' && request.method === 'POST') return signInWithApple(request, env);
  if (!pathname.startsWith('/api/')) return error('Not found', 404);
  const identity = await session(request, env);
  if (!identity) return error('Please sign in again.', 401);
  if (pathname === '/api/profile' && request.method === 'GET') return json({ name: identity.name || '', email: identity.email || '' });
  if (pathname === '/api/auth/signout' && request.method === 'POST') {
    await fetch(authUrl(env) + '/sign-out', { method: 'POST', headers: { Cookie: identity.cookie, Origin: env.APP_URL || 'http://localhost:8081' } });
    return json({ ok: true });
  }
  if (pathname === '/api/auth/delete-account' && request.method === 'POST') {
    const sql = database(env);
    await sql.query('DELETE FROM astro_messages WHERE user_id=$1', [identity.userId]);
    const response = await fetch(authUrl(env) + '/delete-user', {
      method: 'POST',
      headers: { Cookie: identity.cookie, Origin: env.APP_URL || 'http://localhost:8081', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return error(result.message || 'Could not delete the account. Sign in again and retry.', response.status < 500 ? response.status : 502);
    return json({ ok: true });
  }
  if (pathname === '/api/messages' && request.method === 'GET') {
    const messages = await sql.query('SELECT id,role,content,created_at FROM astro_messages WHERE user_id=$1 ORDER BY created_at ASC LIMIT 100', [identity.userId]);
    return json({ messages });
  }
  if (pathname === '/api/chat' && request.method === 'POST') {
    const input = await body(request);
    const message = String(input.message || '').trim();
    if (!message || message.length > 4000) return error('Message must be 1 to 4000 characters.', 400);
    const history = await sql.query('SELECT role,content FROM astro_messages WHERE user_id=$1 ORDER BY created_at DESC LIMIT 16', [identity.userId]);
    const messages = [{ role: 'system', content: astrologySystemPrompt }, ...history.reverse().map(row => ({ role: row.role, content: row.content })), { role: 'user', content: message }];
    const response = await provider(env, '/chat/completions', { model: env.CHAT_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b:free', messages, temperature: 0.8, max_tokens: 260 });
    const data = await response.json();
    const rawReply = data.choices?.[0]?.message?.content;
    if (typeof rawReply !== 'string') throw new Error('AI returned an empty response');
    const reply = cleanAstrologyReply(rawReply);
    if (!reply) throw new Error('AI returned an empty response');
    await sql.query('INSERT INTO astro_messages(user_id,role,content) VALUES($1,$2,$3),($1,$4,$5)', [identity.userId, 'user', message, 'assistant', reply]);
    return json({ reply });
  }
  if (pathname === '/api/transcribe' && request.method === 'POST') {
    const input = await body(request);
    if (typeof input.data !== 'string' || input.data.length > 11000000 || !['m4a', 'mp4', 'wav', 'webm'].includes(input.format)) return error('Unsupported or oversized audio.', 400);
    let response;
    if (env.AUDIO_PROVIDER === 'openrouter') response = await provider(env, '/audio/transcriptions', { model: env.STT_MODEL || 'fish-audio/transcribe-2-pro:free', input_audio: { data: input.data, format: input.format } });
    else if (env.AUDIO_PROVIDER === 'groq') {
      const form = new FormData();
      form.append('model', env.GROQ_STT_MODEL || 'whisper-large-v3-turbo');
      form.append('file', new Blob([decodeAudio(input.data)], { type: audioTypes[input.format] }), `recording.${input.format}`);
      response = await groq(env, 'audio/transcriptions', form);
    } else response = await deepgram(env, `listen?model=${encodeURIComponent(env.DEEPGRAM_STT_MODEL || 'nova-3')}&smart_format=true`, decodeAudio(input.data), audioTypes[input.format]);
    const result = await response.json();
    return json({ text: result.text || result.results?.channels?.[0]?.alternatives?.[0]?.transcript || '' });
  }
  if (pathname === '/api/speech' && request.method === 'POST') {
    const input = await body(request);
    const text = String(input.text || '').trim();
    if (!text || text.length > 2000) return error('Speech text must be 1 to 2000 characters.', 400);
    const response = env.AUDIO_PROVIDER === 'openrouter'
      ? await provider(env, '/audio/speech', { model: env.TTS_MODEL || 'fish-audio/s3-pro:free', input: text, response_format: 'mp3' })
      : env.AUDIO_PROVIDER === 'groq'
        ? await groq(env, 'audio/speech', JSON.stringify({ model: env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english', voice: env.GROQ_TTS_VOICE || 'hannah', input: text, response_format: 'mp3' }), 'application/json')
        : await deepgram(env, `speak?model=${encodeURIComponent(env.DEEPGRAM_TTS_MODEL || 'aura-2-luna-en')}&encoding=mp3`, JSON.stringify({ text }), 'application/json');
    const bytes = new Uint8Array(await response.arrayBuffer());
    let encoded = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) encoded += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return json({ audio: btoa(encoded), mimeType: 'audio/mpeg' });
  }
  return error('Not found', 404);
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = origin && (env.CORS_ORIGIN || '').split(',').includes(origin);
    const cors = allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    try {
      const response = await handle(request, env);
      for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
      return response;
    } catch (cause) {
      console.error(cause);
      return json({ error: cause instanceof Error ? cause.message : 'Request failed' }, cause instanceof SyntaxError ? 400 : 502, cors);
    }
  },
};
