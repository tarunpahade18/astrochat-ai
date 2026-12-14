import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { migrate, query } from './db.js';
import { astrologySystemPrompt, cleanAstrologyReply } from '../shared/astrologyPrompt.mjs';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || false }));
app.use(express.json({ limit: '12mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: 'draft-8', legacyHeaders: false }));

const required = ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'OPENROUTER_API_KEY', 'CF_AIG_TOKEN', 'CF_ACCOUNT_ID', 'CF_AI_GATEWAY_ID'];
const missing = required.filter(key => !process.env[key]);
if (missing.length) console.error('Missing environment variables:', missing.join(', '));

const gateway = () => `https://gateway.ai.cloudflare.com/v1/${encodeURIComponent(process.env.CF_ACCOUNT_ID)}/${encodeURIComponent(process.env.CF_AI_GATEWAY_ID)}/openrouter/v1`;
const audioTypes = { m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm' };
async function provider(path, body) {
  if (!process.env.OPENROUTER_API_KEY || !process.env.CF_AIG_TOKEN || !process.env.CF_ACCOUNT_ID || !process.env.CF_AI_GATEWAY_ID) throw new Error('AI provider is not configured');
  const response = await fetch(`${gateway()}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'cf-aig-authorization': `Bearer ${process.env.CF_AIG_TOKEN}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'https://astrochat-api.tarunpahade55.workers.dev', 'X-Title': 'Astrovaani' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`AI provider returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
async function groq(path, body, contentType) {
  if (!process.env.GROQ_API) throw new Error('Groq API key is missing');
  const response = await fetch(`https://api.groq.com/openai/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GROQ_API}`, ...(contentType ? { 'Content-Type': contentType } : {}) },
    body,
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Groq returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
async function deepgram(path, body, contentType) {
  if (!process.env.DEEPGRAM_API) throw new Error('Deepgram API key is missing');
  const response = await fetch(`https://api.deepgram.com/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Token ${process.env.DEEPGRAM_API}`, 'Content-Type': contentType },
    body,
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Deepgram returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}

const authBase = () => process.env.NEON_AUTH_BASE_URL?.replace(/\/$/, '');
async function auth(req, res, next) {
  try {
    const cookie = Buffer.from((req.headers.authorization || '').replace(/^Bearer /, ''), 'base64url').toString('utf8');
    if (!cookie.startsWith('__Secure-neon-auth.session_token=') && !cookie.startsWith('neon-auth.session_token=')) return res.status(401).json({ error: 'Please sign in again.' });
    const response = await fetch(authBase() + '/get-session', { headers: { Cookie: cookie } });
    const session = await response.json();
    if (!response.ok || !session?.user?.id) return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    req.userId = session.user.id;
    req.user = session.user;
    next();
  } catch { res.status(401).json({ error: 'Please sign in again.' }); }
}
function fail(res, error) { console.error(error); res.status(502).json({ error: error.message || 'Request failed' }); }
app.get('/api/health', async (_req, res) => {
  try { await query('SELECT 1'); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false }); }
});
async function signInOrUp(req, res, mode) {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const password = String(req.body.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email) || (mode === 'signup' && !name) || password.length < 8) return res.status(400).json({ error: 'Enter a valid email and password of at least 8 characters.' });
  try {
    const response = await fetch(authBase() + (mode === 'signup' ? '/sign-up/email' : '/sign-in/email'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: process.env.APP_URL || 'http://localhost:8081' },
      body: JSON.stringify(mode === 'signup' ? { email, password, name: name.slice(0, 80) } : { email, password }),
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status < 500 ? response.status : 502).json({ error: data.message || 'Authentication failed' });
    const cookie = response.headers.getSetCookie().map(item => item.split(';')[0]).find(item => item.includes('session_token='));
    if (!cookie) return res.status(502).json({ error: 'Neon Auth did not return a session. Check email verification settings.' });
    res.status(mode === 'signup' ? 201 : 200).json({ user: data.user, token: Buffer.from(cookie).toString('base64url') });
  } catch (error) { fail(res, error); }
}
app.post('/api/auth/signup', (req, res) => signInOrUp(req, res, 'signup'));
app.post('/api/auth/signin', (req, res) => signInOrUp(req, res, 'signin'));
app.post('/api/auth/apple', async (req, res) => {
  const identityToken = typeof req.body.identityToken === 'string' ? req.body.identityToken : '';
  if (!identityToken || identityToken.length > 10000) return res.status(400).json({ error: 'Apple identity token is missing.' });
  try {
    const response = await fetch(authBase() + '/sign-in/social', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: process.env.APP_URL || 'http://localhost:8081' },
      body: JSON.stringify({ provider: 'apple', idToken: { token: identityToken } }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status < 500 ? response.status : 502).json({ error: data.message || 'Apple sign-in failed. Check the Apple provider in Neon Auth.' });
    const cookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || ''];
    const cookie = cookies.map(item => item.split(';')[0]).find(item => item.includes('session_token='));
    if (!cookie) return res.status(502).json({ error: 'Neon Auth did not return an Apple session.' });
    res.json({ user: data.user, token: Buffer.from(cookie).toString('base64url') });
  } catch (error) { fail(res, error); }
});
app.post('/api/auth/signout', auth, async (req, res) => {
  const cookie = Buffer.from(req.headers.authorization.replace(/^Bearer /, ''), 'base64url').toString('utf8');
  try {
    await fetch(authBase() + '/sign-out', { method: 'POST', headers: { Cookie: cookie, Origin: process.env.APP_URL || 'http://localhost:8081' } });
    res.json({ ok: true });
  } catch (error) { fail(res, error); }
});
app.post('/api/auth/delete-account', auth, async (req, res) => {
  const cookie = Buffer.from(req.headers.authorization.replace(/^Bearer /, ''), 'base64url').toString('utf8');
  try {
    await query('DELETE FROM astro_messages WHERE user_id=$1', [req.userId]);
    const response = await fetch(authBase() + '/delete-user', { method: 'POST', headers: { Cookie: cookie, Origin: process.env.APP_URL || 'http://localhost:8081', 'Content-Type': 'application/json' }, body: '{}' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status < 500 ? response.status : 502).json({ error: result.message || 'Could not delete the account. Sign in again and retry.' });
    res.json({ ok: true });
  } catch (error) { fail(res, error); }
});
app.get('/api/profile', auth, (req, res) => res.json({ name: req.user.name || '', email: req.user.email || '' }));
app.get('/api/messages', auth, async (req, res) => {
  try { const result = await query('SELECT id,role,content,created_at FROM astro_messages WHERE user_id=$1 ORDER BY created_at ASC LIMIT 100', [req.userId]); res.json({ messages: result.rows }); }
  catch (error) { fail(res, error); }
});
app.post('/api/chat', auth, async (req, res) => {
  const message = String(req.body.message || '').trim();
  if (!message || message.length > 4000) return res.status(400).json({ error: 'Message must be 1 to 4000 characters.' });
  try {
    const history = await query('SELECT role,content FROM astro_messages WHERE user_id=$1 ORDER BY created_at DESC LIMIT 16', [req.userId]);
    const messages = [{ role: 'system', content: astrologySystemPrompt }, ...history.rows.reverse().map(row => ({ role: row.role, content: row.content })), { role: 'user', content: message }];
    const response = await provider('/chat/completions', { model: process.env.CHAT_MODEL || 'nvidia/nemotron-3.5-lightning', messages, temperature: 0.8, max_tokens: 260 });
    const data = await response.json();
    const rawReply = data.choices?.[0]?.message?.content;
    if (typeof rawReply !== 'string') throw new Error('AI returned an empty response');
    const reply = cleanAstrologyReply(rawReply);
    if (!reply) throw new Error('AI returned an empty response');
    await query('INSERT INTO astro_messages(user_id,role,content) VALUES($1,$2,$3),($1,$4,$5)', [req.userId, 'user', message, 'assistant', reply]);
    res.json({ reply });
  } catch (error) { fail(res, error); }
});
app.post('/api/transcribe', auth, async (req, res) => {
  const { data, format } = req.body || {};
  if (typeof data !== 'string' || data.length > 11000000 || !['m4a', 'mp4', 'wav', 'webm'].includes(format)) return res.status(400).json({ error: 'Unsupported or oversized audio.' });
  try {
    let response;
    if (process.env.AUDIO_PROVIDER === 'openrouter') response = await provider('/audio/transcriptions', { model: process.env.STT_MODEL || 'fish-audio/transcribe-2-pro:free', input_audio: { data, format } });
    else if (process.env.AUDIO_PROVIDER === 'groq') {
      const form = new FormData();
      form.append('model', process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo');
      form.append('file', new Blob([Buffer.from(data, 'base64')], { type: audioTypes[format] }), `recording.${format}`);
      response = await groq('audio/transcriptions', form);
    } else response = await deepgram(`listen?model=${encodeURIComponent(process.env.DEEPGRAM_STT_MODEL || 'nova-3')}&smart_format=true`, Buffer.from(data, 'base64'), audioTypes[format]);
    const result = await response.json();
    res.json({ text: result.text || result.results?.channels?.[0]?.alternatives?.[0]?.transcript || '' });
  } catch (error) { fail(res, error); }
});
app.post('/api/speech', auth, async (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Speech text must be 1 to 2000 characters.' });
  try {
    const response = process.env.AUDIO_PROVIDER === 'openrouter'
      ? await provider('/audio/speech', { model: process.env.TTS_MODEL || 'fish-audio/s3-pro:free', input: text, response_format: 'mp3' })
      : process.env.AUDIO_PROVIDER === 'groq'
        ? await groq('audio/speech', JSON.stringify({ model: process.env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english', voice: process.env.GROQ_TTS_VOICE || 'hannah', input: text, response_format: 'mp3' }), 'application/json')
        : await deepgram(`speak?model=${encodeURIComponent(process.env.DEEPGRAM_TTS_MODEL || 'aura-2-luna-en')}&encoding=mp3`, JSON.stringify({ text }), 'application/json');
    const bytes = Buffer.from(await response.arrayBuffer());
    res.json({ audio: bytes.toString('base64'), mimeType: 'audio/mpeg' });
  } catch (error) { fail(res, error); }
});
const port = Number(process.env.PORT || 3001);
if (process.env.DATABASE_URL) migrate().then(() => app.listen(port, '0.0.0.0', () => console.log(`Astrovaani API on port ${port}`))).catch(error => { console.error(error); process.exit(1); });
export default app;
