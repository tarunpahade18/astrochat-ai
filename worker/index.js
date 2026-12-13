import { neon } from '@neondatabase/serverless';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
});
const error = (message, status) => json({ error: message }, status);
const authUrl = env => env.NEON_AUTH_BASE_URL.replace(/\/$/, '');
const gatewayUrl = env => `https://gateway.ai.cloudflare.com/v1/${encodeURIComponent(env.CF_ACCOUNT_ID)}/${encodeURIComponent(env.CF_AI_GATEWAY_ID)}/openrouter/v1`;
const elevenlabsUrl = env => `https://gateway.ai.cloudflare.com/v1/${encodeURIComponent(env.CF_ACCOUNT_ID)}/${encodeURIComponent(env.CF_AI_GATEWAY_ID)}/elevenlabs`;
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
  return data?.user?.id ? { userId: data.user.id, cookie } : null;
}
async function provider(env, path, data) {
  if (!env.OPENROUTER_API_KEY || !env.CF_AIG_TOKEN || !env.CF_ACCOUNT_ID || !env.CF_AI_GATEWAY_ID) throw new Error('AI provider is not configured');
  const response = await fetch(gatewayUrl(env) + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, 'cf-aig-authorization': `Bearer ${env.CF_AIG_TOKEN}`, 'Content-Type': 'application/json', 'HTTP-Referer': env.APP_URL || 'https://astrochat.app', 'X-Title': 'Astrochat' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`AI provider returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
async function elevenlabsProvider(env, path, init = {}) {
  if (!env.ELEVENLABS_API_KEY || !env.CF_AIG_TOKEN || !env.CF_ACCOUNT_ID || !env.CF_AI_GATEWAY_ID) throw new Error('ElevenLabs speech provider is not configured');
  const headers = new Headers(init.headers || {});
  headers.set('xi-api-key', env.ELEVENLABS_API_KEY);
  headers.set('cf-aig-authorization', `Bearer ${env.CF_AIG_TOKEN}`);
  const response = await fetch(elevenlabsUrl(env) + path, { ...init, headers, signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`ElevenLabs returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
function decodeAudio(data) {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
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
async function handle(request, env) {
  const { pathname } = new URL(request.url);
  const sql = database(env);
  if (pathname === '/api/health' && request.method === 'GET') {
    await sql`SELECT 1`;
    return json({ ok: true });
  }
  if (pathname === '/api/auth/signup' && request.method === 'POST') return signInOrUp(request, env, 'signup');
  if (pathname === '/api/auth/signin' && request.method === 'POST') return signInOrUp(request, env, 'signin');
  if (!pathname.startsWith('/api/')) return error('Not found', 404);
  const identity = await session(request, env);
  if (!identity) return error('Please sign in again.', 401);
  if (pathname === '/api/auth/signout' && request.method === 'POST') {
    await fetch(authUrl(env) + '/sign-out', { method: 'POST', headers: { Cookie: identity.cookie, Origin: env.APP_URL || 'http://localhost:8081' } });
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
    const messages = [{ role: 'system', content: 'You are Astrochat, a warm and grounded astrology companion. Offer reflective, concise guidance. Astrology is for self-reflection, not certainty. Never claim to know a birth chart without birth details. Avoid definitive medical, legal, or financial advice.' }, ...history.reverse().map(row => ({ role: row.role, content: row.content })), { role: 'user', content: message }];
    const response = await provider(env, '/chat/completions', { model: env.CHAT_MODEL || 'nvidia/nemotron-3.5-lightning:free', messages, temperature: 0.8, max_tokens: 350 });
    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) throw new Error('AI returned an empty response');
    await sql.query('INSERT INTO astro_messages(user_id,role,content) VALUES($1,$2,$3),($1,$4,$5)', [identity.userId, 'user', message, 'assistant', reply]);
    return json({ reply });
  }
  if (pathname === '/api/transcribe' && request.method === 'POST') {
    const input = await body(request);
    if (typeof input.data !== 'string' || input.data.length > 11000000 || !['m4a', 'mp4', 'wav', 'webm'].includes(input.format)) return error('Unsupported or oversized audio.', 400);
    const form = new FormData();
    form.append('file', new File([decodeAudio(input.data)], `astrochat.${input.format}`, { type: input.mimeType || `audio/${input.format}` }));
    form.append('model_id', env.ELEVENLABS_STT_MODEL_ID || 'scribe_v3');
    const response = await elevenlabsProvider(env, '/v1/speech-to-text', { method: 'POST', body: form });
    const result = await response.json();
    return json({ text: result.text || result.transcription || '' });
  }
  if (pathname === '/api/speech' && request.method === 'POST') {
    const input = await body(request);
    const text = String(input.text || '').trim();
    if (!text || text.length > 2000) return error('Speech text must be 1 to 2000 characters.', 400);
    const voiceId = encodeURIComponent(env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb');
    const response = await elevenlabsProvider(env, `/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, model_id: env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2' }) });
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
