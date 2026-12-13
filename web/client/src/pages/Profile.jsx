import { useState } from 'react';
import { Copy, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { ROLE, api, can, fmtDt, useApi } from '../lib';
import { Button, Card, ErrorBox, Loading, PageHeader, PasswordInput, Segmented } from '../components/ui';
import { HistoryList, RightsSummary } from './Users';
import { Avatar } from './Employees';
import { PasswordForm } from './ChangePassword';

/** O'z tarixim: nima qildim, qachon va qayerdan kirdim. */
function MyHistory({ me }) { // zaxira kirishda parol va chiqish yo'q — maslahat ham yo'q
  const { did, logins } = me.history;
  const [tab, setTab] = useState('logins');
  const ctx = { ...me.catalog, departments: me.departments };
  const cur = tab === 'logins'
    ? { rows: logins, empty: 'Hali kirish yozilmagan.' }
    : { rows: did, empty: "Hali panelda hech narsani o'zgartirmagansiz." };
  return (
    <Card title="Oxirgi harakatlarim">
      <Segmented label="Tarix" value={tab} onChange={setTab} options={[
        { id: 'logins', label: `Kirishlarim (${logins.length})` },
        { id: 'did', label: `Qilgan ishlarim (${did.length})` },
      ]} />
      <div className="mt-3">
        {cur.rows.length ? <HistoryList rows={cur.rows} ctx={ctx} extra={tab === 'did' ? (x) => x.target : null} />
          : <p className="text-[13px] text-faint">{cur.empty}</p>}
      </div>
      {tab === 'logins' && logins.length > 0 && !me.backup && (
        <p className="mt-3 text-[12.5px] text-soft">
          Tanimagan qurilma yoki IP ko'rsangiz — parolni almashtiring va hamma qurilmalardan chiqing.
        </p>
      )}
    </Card>
  );
}

/** 2FA (2026-12-13): admin/rahbar kirishda Telegram kodi; Telegram'ga kira olmasa — bir martalik zaxira kodlar. */
function TwoFactorCard({ me, reload }) {
  const [pw, setPw] = useState('');
  const [codes, setCodes] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const make = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setCodes((await api('/api/me/backup-codes', { method: 'POST', body: JSON.stringify({ password: pw }) })).codes);
      setPw('');
      reload();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const left = me.backup_codes_left;
  return (
    <Card title="Ikki bosqichli kirish" hint="Paroldan keyin Telegram'ga kelgan kod so'raladi">
      <p className="text-[13.5px] text-soft">
        Har kirishda bot sizga 6 xonali kod yuboradi. Telegram'ga kira olmay qolsangiz — zaxira kod bilan kirasiz.
        {left === null ? ' Zaxira kodlar hali yoqilmagan.' : left > 0 ? ` Qolgan zaxira kodlar: ${left} ta.` : " Zaxira kodlaringiz yo'q — hozir yarating."}
      </p>
      {codes ? (
        <div className="mt-3 space-y-2">
          <p className="text-[13px] font-medium text-bad">Bu kodlarni hozir yozib oling yoki saqlang — ular boshqa ko'rsatilmaydi. Eskilari endi ishlamaydi.</p>
          <ul className="grid grid-cols-2 gap-1.5 rounded-lg bg-sunken p-3 font-mono text-[14px] tabular-nums text-ink">
            {codes.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <div className="flex gap-2">
            <Button onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}><Copy size={14} aria-hidden /> Nusxa olish</Button>
            <Button onClick={() => setCodes(null)}>Yozib oldim</Button>
          </div>
        </div>
      ) : left !== null && (
        <form onSubmit={make} className="mt-3 space-y-2" noValidate>
          <PasswordInput aria-label="Hozirgi parol" placeholder="Hozirgi parol" autoComplete="current-password" value={pw}
            onChange={(e) => { setPw(e.target.value); setError(null); }}
            className="w-full rounded-lg border border-line bg-sunken px-3 py-2 text-[14px] text-ink focus:border-brand focus:outline-none" />
          {error && <p className="text-[13px] text-bad" role="alert">{error}</p>}
          <Button variant="primary" disabled={busy || !pw}><KeyRound size={15} aria-hidden /> {left > 0 ? 'Yangi zaxira kodlar' : 'Zaxira kodlar yaratish'}</Button>
        </form>
      )}
    </Card>
  );
}

export default function Profile({ onLoggedOut }) {
  const { data: me, error, loading, reload } = useApi('/api/me');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (loading && !me) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const r = me.rights;
  const logoutAll = async () => {
    setBusy(true);
    await api('/api/me/logout-all', { method: 'POST', body: '{}' }).catch(() => {});
    onLoggedOut();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Profil" />
      <section className="flex flex-wrap items-center gap-4 rounded-card border border-line bg-panel px-5 py-5">
        <Avatar name={me.full_name} size={56} />
        <div className="min-w-[12rem] flex-1">
          <h2 className="font-display text-[20px] font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">{me.full_name}</h2>
          <p className="mt-1 text-[14px] text-soft">
            Login: <b className="font-medium text-ink">{me.login}</b>
            {me.employee && <> · {ROLE[me.employee.role] || me.employee.role}</>}
          </p>
          <p className="mt-1 text-[12.5px] text-faint">
            {me.backup ? 'Zaxira kirish (umumiy parol bilan)' : me.last_login_at ? `Oxirgi kirish: ${fmtDt(me.last_login_at)}` : null}
          </p>
        </div>
        {me.employee && can('employees') && (
          <a href={`#/employees/${me.employee.id}`} className="text-[13.5px] font-medium text-brand hover:underline">Xodim sahifam</a>
        )}
      </section>

      <Card title="Menga nima ruxsat berilgan"
        hint={r.full ? "Sahifa nomini bossangiz, o'sha sahifa ochiladi" : "Sahifa nomini bossangiz, o'sha sahifa ochiladi. Boshqa ruxsat kerak bo'lsa, adminga ayting"}>
        {r.full && (
          <p className="mb-4 flex gap-2 text-[14px] text-ink">
            <ShieldCheck size={18} className="shrink-0 text-good" aria-hidden />
            {me.backup ? 'Hamma narsa ochiq (zaxira admin).' : 'Hamma narsa ochiq — siz admin yoki rahbarsiz.'}
          </p>
        )}
        <RightsSummary rights={r} catalog={me.catalog} self />
      </Card>

      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <MyHistory me={me} />
        <div className="space-y-5">
          {me.two_factor && <TwoFactorCard me={me} reload={reload} />}
          {!me.backup && (
            <Card title="Parolni almashtirish">
              <PasswordForm />
            </Card>
          )}
          {!me.backup && (
            <Card title="Hamma qurilmalardan chiqish" hint="Telefon yo'qolsa yoki parolni kimdir bilib qolgan bo'lsa">
              {confirm ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-bad">Hamma joydan, shu brauzerdan ham chiqasiz. Davom etamizmi?</span>
                  <Button onClick={() => setConfirm(false)} disabled={busy}>Yo'q</Button>
                  <Button variant="danger" onClick={logoutAll} disabled={busy}>Ha, chiqish</Button>
                </div>
              ) : (
                <Button onClick={() => setConfirm(true)}><LogOut size={15} aria-hidden /> Hamma qurilmalardan chiqish</Button>
              )}
            </Card>
          )}
          {me.backup && (
            <Card title="Zaxira kirish">
              <p className="text-[13.5px] text-soft">
                Bu — hech kim panelga kira olmay qolmasligi uchun umumiy parol bilan kirish. Kundalik ish uchun o'zingizga
                «Panelga kirish» sahifasidan shaxsiy login oching. Bu parol Railway'dagi WEB_ADMIN_PASSWORD orqali almashtiriladi.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
