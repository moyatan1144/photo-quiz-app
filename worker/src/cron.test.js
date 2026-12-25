import { describe, it, expect } from 'vitest';
import { dispatchNotify } from './cron.js';

describe('毎時の通知の起動', () => {
  it('notify.yml を main で起動する', async () => {
    let call;
    const r = await dispatchNotify({ GH_DISPATCH_TOKEN: 't', GH_REPO: 'o/r' }, async (url, init) => { call = { url, init }; return new Response(null, { status: 204 }); });
    expect(r.ok).toBe(true);
    expect(call.url).toBe('https://api.github.com/repos/o/r/actions/workflows/notify.yml/dispatches');
    expect(call.init.headers.Authorization).toBe('Bearer t');
    expect(JSON.parse(call.init.body)).toEqual({ ref: 'main' });
  });
  it('鍵が無ければ何もしない', async () => {
    expect((await dispatchNotify({}, async () => { throw new Error('呼ばない'); })).ok).toBe(false);
  });
  it('失敗はエラーにする（Cloudflare のログに残る）', async () => {
    await expect(dispatchNotify({ GH_DISPATCH_TOKEN: 't', GH_REPO: 'o/r' }, async () => new Response('bad', { status: 401 }))).rejects.toThrow('401');
  });
});
