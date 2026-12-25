import { Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { Unauthorized, api, setMe } from './lib';
import Login from './pages/Login';

// Kirish oynasi yengil: panelning o'zi (sahifalar, grafiklar) alohida fayl — sekin telefon kirish oynasida qotmasin (2026-12-22).
// Uni Login o'zi chaqiradi: film to'liq kelgach yoki «Kirish» bosilganda (oldin filmdan kanalni bo'lib olardi).
const loadApp = () => import('./App');
// Yangi versiya chiqqan bo'lsa eski fayl topilmaydi — sahifa yangilanadi (cookie bor, qayta kirish so'ralmaydi)
const App = lazy(() => loadApp().catch(() => { window.location.reload(); return new Promise(() => {}); }));
const preload = (user) => { loadApp().then((m) => user && m.warm(user)).catch(() => {}); };
const GUEST = 'guest' in document.documentElement.dataset; // server: cookie yo'q, so'rab o'tirmaymiz
const BOOT = <div className="grid min-h-screen place-items-center"><img src="/mark-red.png" alt="Melores" className="boot-mark h-14 w-auto" /></div>;

function Root() {
  const [user, setUser] = useState(GUEST ? false : null); // null (tekshirilmoqda) | false | foydalanuvchi
  const enter = (u) => { setMe(u); setUser(u); };
  useEffect(() => {
    if (GUEST) return;
    // Faqat server «kirmagansiz» desa kirish oynasi. Aloqa uzilgan yoki server yangilanayotgan bo'lsa — kutib qayta so'raydi.
    const check = () => api('/api/session').then((r) => enter(r.user))
      .catch((e) => (e instanceof Unauthorized ? setUser(false) : setTimeout(check, 3000)));
    check();
  }, []);
  if (user === null) return BOOT;
  if (!user) return <Login onDone={enter} preload={preload} />;
  return <Suspense fallback={BOOT}><App first={user} /></Suspense>;
}

createRoot(document.getElementById('root')).render(<Root />);
