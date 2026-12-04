import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { updateUser } from '../lib/db';
import { canPromptInstall, isIosNonSafari, isStandalone, onInstallAvailable, platform, promptInstall } from '../lib/pwa';

const SNOOZE_KEY = 'pqa-install-snooze';

/** まだホーム画面に追加していない人へのポップアップ＋追加手順の案内 */
export default function InstallGuide() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'ask' | 'howto'>('ask');
  const [, force] = useState(0);
  const standalone = isStandalone();

  useEffect(() => onInstallAvailable(() => force((n) => n + 1)), []);

  useEffect(() => {
    if (!user) return;
    if (standalone) {
      if (!user.installed) updateUser(user.uid, { installed: true });
      return;
    }
    const snooze = Number(localStorage.getItem(SNOOZE_KEY) || 0);
    if (Date.now() > snooze) setOpen(true);
  }, [user, standalone]);

  useEffect(() => {
    const h = () => { setStep('ask'); setOpen(true); };
    window.addEventListener('pqa-open-install', h);
    return () => window.removeEventListener('pqa-open-install', h);
  }, []);

  if (standalone || !open) return null;

  const os = platform();
  const later = () => {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + 12 * 60 * 60 * 1000));
    setOpen(false);
  };

  const add = async () => {
    if (canPromptInstall()) {
      if (await promptInstall()) setOpen(false);
    } else setStep('howto');
  };

  return (
    <div className="modal-bg">
      <div className="modal">
        {step === 'ask' ? (
          <>
            <h2>ホーム画面に追加しよう</h2>
            <p>アプリとして追加すると、<b>復習の時間にスマホに通知</b>が届くようになります。</p>
            {os === 'ios' && <p className="small muted">※ iPhone はホーム画面に追加しないと通知が受け取れません。</p>}
            <button className="btn primary" onClick={add}>ホーム画面に追加する</button>
            <button className="link" onClick={later}>あとで</button>
          </>
        ) : (
          <>
            <h2>追加のしかた</h2>
            {os === 'ios' && isIosNonSafari() && (
              <p className="error">このブラウザでは追加できません。<b>Safari</b> でこのページを開き直してください。</p>
            )}
            {os === 'ios' ? (
              <ol className="howto">
                <li>画面下（iPadは右上）の <b>共有ボタン</b> <span className="icon">⬆︎</span> をタップ</li>
                <li>下にスクロールして <b>「ホーム画面に追加」</b> をタップ</li>
                <li>右上の <b>「追加」</b> をタップ</li>
                <li>ホーム画面のアイコンから開いてログイン → 設定で通知をオン</li>
              </ol>
            ) : (
              <ol className="howto">
                <li>右上の <b>︙（メニュー）</b> をタップ</li>
                <li><b>「ホーム画面に追加」</b> または <b>「アプリをインストール」</b> をタップ</li>
                <li>ホーム画面のアイコンから開く → 設定で通知をオン</li>
              </ol>
            )}
            <button className="btn" onClick={later}>閉じる</button>
          </>
        )}
      </div>
    </div>
  );
}

export function openInstallGuide() {
  window.dispatchEvent(new Event('pqa-open-install'));
}
