// 毎時の定時実行：GitHub Actions の通知（notify.yml）を起動する
// GitHub の schedule は1日数回しか動かないことがあるため、Cloudflare の cron（時刻どおりに動く）から起こす
export async function dispatchNotify(env, fetchFn = fetch) {
  if (!env.GH_DISPATCH_TOKEN || !env.GH_REPO) return { ok: false, skipped: 'GH_DISPATCH_TOKEN か GH_REPO が未設定' };
  const res = await fetchFn(`https://api.github.com/repos/${env.GH_REPO}/actions/workflows/notify.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'photo-quiz-cron',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (res.status !== 204) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub の起動に失敗 (${res.status}) ${text.slice(0, 200)}`);
  }
  return { ok: true };
}
