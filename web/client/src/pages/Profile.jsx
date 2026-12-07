import { useState } from 'react';
import { Check, LogOut, ShieldCheck, X } from 'lucide-react';
import { ROLE, api, can, fmtDt, useApi } from '../lib';
import { Button, Card, ErrorBox, Loading, PageHeader } from '../components/ui';
import { Avatar } from './Employees';
import { PasswordForm } from './ChangePassword';

function RightRow({ yes, children }) {
  return (
    <li className="flex items-start gap-2 text-[13.5px]">
      {yes ? <Check size={16} className="mt-px shrink-0 text-good" aria-hidden /> : <X size={16} className="mt-px shrink-0 text-faint" aria-hidden />}
      <span className={yes ? 'text-ink' : 'text-faint'}>{children}<span className="sr-only">{yes ? ' — bor' : ' — yo\'q'}</span></span>
    </li>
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
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[20px] font-semibold tracking-tight text-ink">{me.full_name}</h2>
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

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Menga nima ruxsat berilgan" hint={r.full ? undefined : "O'zgartirish kerak bo'lsa, adminga ayting"}>
          {r.full ? (
            <p className="flex gap-2 text-[14px] text-ink">
              <ShieldCheck size={18} className="shrink-0 text-good" aria-hidden />
              {me.backup ? 'Hamma narsa ochiq (zaxira admin).' : 'Hamma narsa ochiq — siz admin yoki rahbarsiz.'}
            </p>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-[13px] font-medium text-soft">Ko'radigan sahifalarim</p>
                <ul className="space-y-1.5">{me.catalog.pages.map((p) => <RightRow key={p.id} yes={r.pages.includes(p.id)}>{p.label}</RightRow>)}</ul>
              </div>
              <div>
                <p className="mb-2 text-[13px] font-medium text-soft">Nima qila olaman</p>
                <ul className="space-y-1.5">{me.catalog.actions.map((a) => <RightRow key={a.id} yes={r.actions.includes(a.id)}>{a.label}</RightRow>)}</ul>
                {!r.actions.length && <p className="mt-2 text-[12.5px] text-faint">Faqat ko'rasiz — hech narsani o'zgartira olmaysiz.</p>}
              </div>
            </div>
          )}
        </Card>

        <div className="space-y-5">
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
