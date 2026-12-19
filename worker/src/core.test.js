import { describe, it, expect, beforeEach } from 'vitest';
import { handle, _resetCaches } from './core.js';

const enc = new TextEncoder();
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const P = 'demo-proj';

async function rsa() {
  return crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
}
async function signJwt(key, kid, payload) {
  const h = b64url(JSON.stringify({ alg: 'RS256', kid }));
  const p = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
}

let google, sa, env, users, sentTo, removed;
const fs = (o) => ({ fields: { role: { stringValue: o.role }, ...(o.cid ? { classroomId: { stringValue: o.cid } } : {}), fcmTokens: { arrayValue: { values: o.tokens.map((t) => ({ stringValue: t })) } } } });

function fakeFetch(jwk) {
  return async (url, init = {}) => {
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
    if (url.includes('securetoken@system')) return json({ keys: [{ ...jwk, kid: 'k1' }] });
    if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'AT', expires_in: 3600 });
    if (url.endsWith(':commit')) { removed.push(JSON.parse(init.body)); return json({}); }
    const m = url.match(/documents\/users\/(.+)$/);
    if (m) return users[m[1]] ? json(fs(users[m[1]])) : json({}, 404);
    if (url.includes('messages:send')) {
      const t = JSON.parse(init.body).message.token;
      sentTo.push(t);
      return t === 'dead' ? json({ error: 'UNREGISTERED' }, 404) : json({ name: 'ok' });
    }
    throw new Error('unexpected ' + url);
  };
}

async function idToken(uid, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(opts.key || google.privateKey, 'k1', { aud: P, iss: `https://securetoken.google.com/${P}`, sub: uid, iat: now, exp: now + 3600 });
}
const req = (token, body) => new Request('https://w.example/send', {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
  body: JSON.stringify(body),
});

beforeEach(async () => {
  _resetCaches();
  google = await rsa();
  const saKey = await rsa();
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', saKey.privateKey)).toString('base64');
  sa = { client_email: 'sa@x.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${pkcs8}\n-----END PRIVATE KEY-----\n` };
  env = { FIREBASE_PROJECT_ID: P, SERVICE_ACCOUNT: JSON.stringify(sa), ALLOWED_ORIGINS: 'https://app.example' };
  users = { teacher: { role: 'admin', tokens: [] }, kid: { role: 'student', tokens: ['good', 'dead'] }, other: { role: 'student', tokens: [] },
    roomA: { role: 'admin', cid: 'A', tokens: [] }, kidA: { role: 'student', cid: 'A', tokens: ['a1'] }, kidB: { role: 'student', cid: 'B', tokens: ['b1'] } };
  sentTo = []; removed = [];
});

describe('即時通知 Worker', () => {
  it('管理者は生徒に送れる・無効トークンは削除', async () => {
    const jwk = await crypto.subtle.exportKey('jwk', google.publicKey);
    const r = await handle(req(await idToken('teacher'), { uids: ['kid', 'other', 'ghost'], body: 'やろう' }), env, fakeFetch(jwk));
    expect(r.status).toBe(200);
    const { results } = await r.json();
    expect(results).toEqual([
      { uid: 'kid', sent: 1, failed: 1 },
      { uid: 'other', sent: 0, failed: 0 },
      { uid: 'ghost', sent: 0, failed: 0, error: 'no user' },
    ]);
    expect(sentTo).toEqual(['good', 'dead']);
    expect(removed[0].writes[0].transform.fieldTransforms[0].removeAllFromArray.values).toEqual([{ stringValue: 'dead' }]);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
  });

  it('教室は自分の教室の生徒にだけ送れる', async () => {
    const jwk = await crypto.subtle.exportKey('jwk', google.publicKey);
    const r = await handle(req(await idToken('roomA'), { uids: ['kidA', 'kidB'] }), env, fakeFetch(jwk));
    expect(r.status).toBe(200);
    const { results } = await r.json();
    expect(results).toEqual([{ uid: 'kidA', sent: 1, failed: 0 }, { uid: 'kidB', sent: 0, failed: 0, error: 'other classroom' }]);
    expect(sentTo).toEqual(['a1']);
  });

  it('生徒は送れない', async () => {
    const jwk = await crypto.subtle.exportKey('jwk', google.publicKey);
    const r = await handle(req(await idToken('kid'), { uids: ['other'] }), env, fakeFetch(jwk));
    expect(r.status).toBe(403);
    expect(sentTo).toEqual([]);
  });

  it('偽のトークンは拒否', async () => {
    const jwk = await crypto.subtle.exportKey('jwk', google.publicKey);
    const fake = await rsa();
    const r = await handle(req(await idToken('teacher', { key: fake.privateKey }), { uids: ['kid'] }), env, fakeFetch(jwk));
    expect(r.status).toBe(401);
    expect(sentTo).toEqual([]);
  });
});
