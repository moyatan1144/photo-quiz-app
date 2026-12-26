import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { registerSW } from './lib/pwa';
import { ENTRY } from './firebase';
import './styles.css';

// 教室用・管理者用の入口：ホーム画面に追加したときにそのページが開くように、名前と開くページを分ける
if (ENTRY !== 'student') {
  const label = ENTRY === 'owner' ? '管理者' : ENTRY === 'trial' ? '体験' : '教室';
  const name = `一問一答 ${label}`;
  document.title = `写真一問一答（${label}）`;
  document.querySelector('link[rel=manifest]')?.setAttribute('href', `/manifest-${ENTRY}.webmanifest`);
  document.querySelector('meta[name=apple-mobile-web-app-title]')?.setAttribute('content', name);
}

registerSW();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 体験用は /trial の下に全部の画面を置く（読み込み直しても体験用のログインのまま） */}
    <BrowserRouter basename={ENTRY === 'trial' ? '/trial' : undefined}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
