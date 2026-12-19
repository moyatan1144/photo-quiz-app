import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { registerSW } from './lib/pwa';
import { STAFF_ENTRY } from './firebase';
import './styles.css';

// 管理用の入口：ホーム画面に追加したとき管理ページが開くように、名前と開くページを分ける
if (STAFF_ENTRY) {
  document.title = '写真一問一答（教室の管理）';
  document.querySelector('link[rel=manifest]')?.setAttribute('href', '/manifest-admin.webmanifest');
  document.querySelector('meta[name=apple-mobile-web-app-title]')?.setAttribute('content', '一問一答 管理');
}

registerSW();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
