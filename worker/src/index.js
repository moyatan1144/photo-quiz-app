import { handle } from './core.js';
import { dispatchNotify } from './cron.js';

export default {
  // 教室 → 生徒へのその場の通知
  fetch: (request, env) => handle(request, env),
  // 毎時：生徒への定時通知（GitHub Actions の notify.yml）を起動する
  scheduled: (event, env, ctx) => ctx.waitUntil(dispatchNotify(env).then((r) => console.log('notify', JSON.stringify(r)))),
};
