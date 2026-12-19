// 管理者のボタン → 生徒のスマホへ即時プッシュ通知（Cloudflare Workers 無料プラン用）
// 依存ライブラリなし。Web Crypto で Firebase のログイン確認と Google への認証を行う。

const enc = new TextEncoder();
const b64url = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (s) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const jsonB64 = (o) => b64url(enc.encode(JSON.stringify(o)));

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache = { keys: null, exp: 0 };
let tokenCache = { token: null, exp: 0 };
export function _resetCaches() { jwksCache = { keys: null, exp: 0 }; tokenCache = { token: null, exp: 0 }; }

/** Firebase Authentication の ID トークンを検証して uid を返す */
export async function verifyIdToken(idToken, projectId, fetchFn, now = Date.now()) {
  const parts = (idToken || '').split('.');
  if (parts.length !== 3) throw new HttpError(401, 'invalid token');
  const header = JSON.parse(new TextDecoder().decode(fromB64url(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  if (header.alg !== 'RS256') throw new HttpError(401, 'bad alg');
  if (!jwksCache.keys || jwksCache.exp < now) {
    const r = await fetchFn(JWKS_URL);
    jwksCache = { keys: (await r.json()).keys, exp: now + 3600_000 };
  }
  const jwk = jwksCache.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, 'unknown key');
  const key = await crypto.subtle.importKey('jwk', { ...jwk, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
  const sec = Math.floor(now / 1000);
  if (!ok) throw new HttpError(401, 'bad signature');
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) throw new HttpError(401, 'wrong project');
  if (payload.exp < sec || payload.iat > sec + 300 || !payload.sub) throw new HttpError(401, 'expired');
  return payload.sub;
}

/** サービスアカウントで Google API 用のアクセストークンを取得 */
export async function getAccessToken(sa, fetchFn, now = Date.now()) {
  if (tokenCache.token && tokenCache.exp > now + 60_000) return tokenCache.token;
  const iat = Math.floor(now / 1000);
  const claims = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  };
  const unsigned = `${jsonB64({ alg: 'RS256', typ: 'JWT' })}.${jsonB64(claims)}`;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  const r = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${unsigned}.${b64url(sig)}`,
  });
  if (!r.ok) throw new HttpError(500, 'google auth failed');
  const j = await r.json();
  tokenCache = { token: j.access_token, exp: now + j.expires_in * 1000 };
  return j.access_token;
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function getUser(projectId, uid, at, fetchFn) {
  const r = await fetchFn(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${at}` },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(500, 'firestore read failed');
  const f = (await r.json()).fields || {};
  return {
    role: f.role?.stringValue,
    classroomId: f.classroomId?.stringValue || '',
    tokens: (f.fcmTokens?.arrayValue?.values || []).map((v) => v.stringValue).filter(Boolean),
  };
}

async function removeTokens(projectId, uid, tokens, at, fetchFn) {
  await fetchFn(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [{
        transform: {
          document: `projects/${projectId}/databases/(default)/documents/users/${uid}`,
          fieldTransforms: [{ fieldPath: 'fcmTokens', removeAllFromArray: { values: tokens.map((t) => ({ stringValue: t })) } }],
        },
      }],
    }),
  });
}

function cors(env, origin) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin || '');
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export async function handle(request, env, fetchFn = fetch) {
  const headers = cors(env, request.headers.get('Origin'));
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const url = new URL(request.url);
  if (request.method !== 'POST' || url.pathname !== '/send') return reply(404, { error: 'not found' });

  try {
    const projectId = env.FIREBASE_PROJECT_ID;
    const sa = JSON.parse(env.SERVICE_ACCOUNT);
    const idToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
    const caller = await verifyIdToken(idToken, projectId, fetchFn);
    const at = await getAccessToken(sa, fetchFn);
    const me = await getUser(projectId, caller, at, fetchFn);
    // 送れるのは 管理者（owner、または以前の教室アカウント＝所属なしの admin）と 教室（admin）
    const isOwner = me?.role === 'owner' || (me?.role === 'admin' && !me.classroomId);
    if (!isOwner && me?.role !== 'admin') throw new HttpError(403, 'admin only');

    const body = await request.json();
    const uids = Array.isArray(body.uids) ? body.uids.filter((x) => typeof x === 'string').slice(0, 200) : [];
    if (!uids.length) throw new HttpError(400, 'uids required');
    const data = {
      title: String(body.title || '先生から').slice(0, 60),
      body: String(body.body || '今日の復習がまだ終わっていません').slice(0, 200),
      url: typeof body.url === 'string' && body.url.startsWith('/') ? body.url : '/',
      tag: 'remind',
    };

    const results = [];
    for (const uid of uids) {
      const u = await getUser(projectId, uid, at, fetchFn);
      if (!u) { results.push({ uid, sent: 0, failed: 0, error: 'no user' }); continue; }
      // 教室は自分の教室の生徒にだけ送れる
      if (!isOwner && u.classroomId !== me.classroomId) { results.push({ uid, sent: 0, failed: 0, error: 'other classroom' }); continue; }
      let sent = 0;
      const dead = [];
      for (const token of u.tokens) {
        const r = await fetchFn(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token, data, webpush: { headers: { Urgency: 'high', TTL: '3600' } } } }),
        });
        if (r.ok) sent++;
        else if (r.status === 404 || r.status === 400) dead.push(token);
      }
      if (dead.length) await removeTokens(projectId, uid, dead, at, fetchFn);
      results.push({ uid, sent, failed: u.tokens.length - sent });
    }
    return reply(200, { results });
  } catch (e) {
    return reply(e.status || 500, { error: e.message });
  }
}
