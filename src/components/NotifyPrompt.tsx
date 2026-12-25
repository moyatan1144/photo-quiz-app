import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { enablePush, pushState, type PushState } from '../lib/push';
import { isStandalone, platform } from '../lib/pwa';

const SNOOZE_KEY = 'pqa-push-snooze';
const INSTALL_SNOOZE_KEY = 'pqa-install-snooze';

/**
 * 通知をまだ設定していない人への確認（アプリを開いたときに出す）
 * - まだ決めていない（default）→「通知をオンにする」（iPhone はボタンを押した中でないと許可の画面が出ない）
 * - ブロックしている（denied）→ 端末の設定での直し方
 * - iPhone のブラウザで開いている → ホーム画面追加の案内のほうが先なので出さない
 * 「あとで」は次の日（日本時間の0時）にまた出す。ブロック中の案内は1週間出さない
 */
/** 次の日の0時（日本時間） */
const nextDayJst = () => {
  const J = 9 * 3600e3;
  return Math.floor((Date.now() + J) / 864e5 + 1) * 864e5 - J;
};
export default function NotifyPrompt() {
  const { user } = useAuth();
  const [st, setSt] = useState<PushState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    pushState().then((s) => {
      setSt(s);
      if (s !== 'default' && s !== 'denied') return;
      if (Date.now() < Number(localStorage.getItem(SNOOZE_KEY) || 0)) return;
      // ホーム画面追加の案内が出ている間は重ねない
      const installShown = !isStandalone() && Date.now() >= Number(localStorage.getItem(INSTALL_SNOOZE_KEY) || 0);
      if (installShown) return;
      setOpen(true);
    });
  }, []);

  if (!open || !user || !st) return null;
  const snoozeUntil = (t: number) => { localStorage.setItem(SNOOZE_KEY, String(t)); setOpen(false); };

  async function turnOn() {
    setBusy(true); setMsg('');
    try {
      const r = await enablePush(user!.uid);
      if (r === 'granted') { setOpen(false); return; }
      setSt(r);
      if (r === 'default') setMsg('許可されませんでした。もう一度押すか、あとで設定からオンにできます。');
    } catch (e: any) {
      setMsg(`通知をオンにできませんでした（${e?.code ?? e?.message ?? e}）。ページを読み込み直してからお試しください。`);
    } finally {
      setBusy(false);
    }
  }

  const ios = platform() === 'ios';
  return (
    <div className="modal-bg">
      <div className="modal stack">
        {st === 'default' ? (
          <>
            <h2>🔔 通知をオンにしよう</h2>
            <p>復習の日に、決めた時刻に「今日の復習」をお知らせします。忘れる前に解けるように、通知をオンにしてください。</p>
            <p className="small muted">次に出る確認で「許可」を押してください。時刻は「設定」で変えられます。</p>
            {msg && <p className="error small">{msg}</p>}
            <button className="btn primary" onClick={turnOn} disabled={busy}>{busy ? '設定中…' : '通知をオンにする'}</button>
            <button className="link" onClick={() => snoozeUntil(nextDayJst())}>あとで（明日また聞く）</button>
          </>
        ) : (
          <>
            <h2>🔕 通知がオフになっています</h2>
            <p>このままだと復習のお知らせが届きません。端末の設定でオンにしてください。</p>
            <ol className="small">
              {ios
                ? <><li>iPhone の「設定」を開く</li><li>「通知」→ 一覧からこのアプリ（写真一問一答）を選ぶ</li><li>「通知を許可」をオンにする</li></>
                : <><li>アドレスバー（またはアプリ情報）の 🔒・ⓘ を押す</li><li>「通知」を「許可」にする</li><li>このページを開き直す</li></>}
            </ol>
            <button className="btn" onClick={() => snoozeUntil(Date.now() + 7 * 864e5)}>わかった</button>
          </>
        )}
      </div>
    </div>
  );
}
