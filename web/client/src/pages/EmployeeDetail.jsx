import { useState } from 'react';
import {
  AlertTriangle, ArrowLeft, BellOff, Briefcase, Building2, CalendarDays, Camera, ChevronDown, Link2, Link2Off, MessageSquareText, Pencil, Phone, Plus, Send,
  UserCheck, UserRound, UserX, Users, Wallet,
} from 'lucide-react';
import { ROLE, STAGE_STATUS, roleName, api, ballTone, can, canEditEmployee, explainBall, fmtBall, fmtDay, fmtDt, fmtHours, fmtNum, fmtPct, go, qs, useApi, useFace } from '../lib';
import { Button, Card, ErrorBox, Face, Loading, Metric, Status, cx, useCountUp } from '../components/ui';
import DataTable from '../components/DataTable';
import { BallChart, SOURCES, fillDays } from '../components/charts';
import { Avatar, EmployeeForm } from './Employees';
import { STAGE } from '../components/Orders';
import { AnswersDialog, CELL } from './Checklist';
import { TaskDialog, TaskState } from './Tasks';
import { PanelAccess } from './Users';
import { BallDialog } from './BallManage';

const one = (s) => (s || '').replace(/\s+/g, ' ').trim();

/** Ball tarixi sababi: qisqa sarlavha + bir qator "nima bo'ldi"; «Nega?» bosilsa — qanday hisoblangani (kunlar bo'yicha), tuzatishlar.
 *  Tanimagan matn — o'zi chiqadi (lib.js explainBall). Telefonda joy olmasin: yopiq holda 2 qator. */
function BallReason({ r, ctx }) {
  const x = explainBall(r, ctx || {});
  if (!x) return one(r.reason);
  const more = x.parts || x.rule || x.edits.length > 0;
  const head = (
    <>
      {x.title && <span className="bx-title">{x.title}</span>}
      <span className="bx-what">
        {x.what}
        {more && <span className="bx-q">Nega {fmtBall(r.score)}?<ChevronDown size={12} aria-hidden /></span>}
      </span>
    </>
  );
  if (!more) return <div className="bx">{head}</div>;
  return (
    <details className="bx">
      <summary>{head}</summary>
      <div className="bx-body">
        {x.parts && (
          <div className="bx-parts">
            {x.parts.map((p) => <span key={p.label} className="bx-chip">{p.label} <b className={ballTone(p.v)}>{fmtBall(p.v)}</b></span>)}
            {x.parts.length > 1 && <span className="bx-sum">= <b className={ballTone(r.score)}>{fmtBall(r.score)}</b></span>}
          </div>
        )}
        {x.rule && <p>{x.rule}</p>}
        {x.edits.map((e) => <p key={e} className="bx-edit">{e}</p>)}
      </div>
    </details>
  );
}

/** Hozir shu xodimda kechikayotgan hamma narsa — uchala botdan, bitta ro'yxatda. */
function Attention({ data }) {
  const items = [];
  for (const i of data.order_items || []) {
    if (i.current && i.late_days > 0) items.push({ k: `o${i.number}${i.key}`, text: `${STAGE[i.key]}: ${one(i.title)}`, sub: `zakaz bosqichi rejadan ${i.late_days} kun o'tdi` });
  }
  for (const o of data.open) if (o.late) items.push({ k: `t${o.id}`, text: one(o.title), sub: `Trello: muddat ${fmtDt(o.deadline)} edi` });
  for (const t of data.vazifa?.tasks || []) {
    if (t.overdue && t.assignees.some((a) => a.employee_id === data.employee.id && !a.removed_at)) {
      items.push({ k: `v${t.id}`, text: `Vazifa #${t.id}: ${one(t.title)}`, sub: `muddatidan ${fmtHours(t.overdue_hours)} o'tdi · ${t.creator} bergan` });
    }
  }
  const cp = data.checklist?.person;
  const lastDay = data.checklist?.days?.at(-1);
  const lastCell = cp && lastDay ? cp.cells[lastDay] : null;
  if (lastCell && ['none', 'partial', 'blocked'].includes(lastCell.state)) {
    items.push({ k: 'cl', text: `Checklist ${fmtDay(lastDay)}`, sub: `${lastCell.answered} / ${lastCell.asked} savolga javob — ${CELL[lastCell.state].label.toLowerCase()}` });
  }
  if (!items.length) return null;
  return (
    <section className="rounded-card border border-bad/30 bg-bad/[0.04] px-5 py-4">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><AlertTriangle size={16} className="text-bad" aria-hidden />Hozir kechikayotganlari ({items.length})</h2>
      <ul className="mt-2 grid gap-x-6 gap-y-2 md:grid-cols-2">
        {items.map((x) => (
          <li key={x.k} className="min-w-0">
            <p className="truncate text-[13.5px] font-medium text-ink" title={x.text}>{x.text}</p>
            <p className="text-[12.5px] text-bad">{x.sub}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Ball qayerdan keldi: manba bo'yicha jami, jarima va bonuslar soni, eng katta jarima. */
function BallMix({ logs }) {
  if (!logs.length) return <p className="py-8 text-center text-[13.5px] text-faint">Bu davrda ball yozilmagan.</p>;
  const worst = logs.reduce((m, l) => (l.score < (m?.score ?? 0) ? l : m), null);
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line">
        {SOURCES.map((s) => {
          const xs = logs.filter((l) => l.source === s.key);
          const sum = xs.reduce((t, l) => t + l.score, 0);
          return (
            <li key={s.key} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
              <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label}</span>
              <span className="text-right">
                <span className={cx('num font-semibold', ballTone(sum))}>{fmtBall(Math.round(sum * 100) / 100)}</span>
                <span className="block text-[12px] text-faint">{xs.filter((l) => l.score < 0).length} jarima · {xs.filter((l) => l.score > 0).length} bonus</span>
              </span>
            </li>
          );
        })}
      </ul>
      {worst && (
        <p className="rounded-lg bg-sunken/70 px-3 py-2 text-[12.5px] text-soft">
          Eng katta jarima: <span className="font-medium text-bad">{fmtBall(worst.score)}</span> · {fmtDt(worst.created_at)}
          <span className="block text-ink">{one(worst.reason)}</span>
        </p>
      )}
    </div>
  );
}

/** Checklist: davr kunlari bir qatorda (Checklist sahifasidagi xarita bilan bir xil ranglar). */
function ChecklistStrip({ cl, onOpen }) {
  const p = cl.person;
  if (!p) return <p className="text-[13.5px] text-faint">Bu davrda checklist savoli yuborilmagan.</p>;
  return (
    <div>
      <div className="flex flex-wrap gap-[3px]">
        {cl.days.map((d) => {
          const c = p.cells[d];
          return <span key={d} className={cx('h-[22px] w-[22px] rounded-[4px]', c ? CELL[c.state].cls : 'bg-sunken/40')}
            title={c ? `${fmtDay(d)}: ${CELL[c.state].label} — ${c.answered} / ${c.asked}` : `${fmtDay(d)}: savol berilmagan`} />;
        })}
      </div>
      <p className="mt-3 text-[13px] text-soft">
        {p.full_days} / {p.days} kun to'liq · {p.zero_days} kun umuman javobsiz · {p.late_answers} kech javob
        {p.penalty ? <> · jarima <span className="text-bad">{fmtBall(-p.penalty)}</span></> : ''}{p.cancelled ? ` (${p.cancelled} kun bekor qilingan)` : ''}
      </p>
      <Button className="mt-3" onClick={onOpen}><MessageSquareText size={14} aria-hidden /> Javoblarini o'qish</Button>
    </div>
  );
}

/** Ishdan bo'shatilgan xodim: panel statistikasi faqat faollarni ko'rsatadi — shu yerdan qaytarish mumkin. */
function Inactive({ id, onDone }) {
  const { data, error } = useApi(`/api/manage/employees/${id}`);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (data.is_active) return <ErrorBox error="Xodim topilmadi" />;
  const back = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/manage/employees/${id}/active`, { method: 'POST', body: JSON.stringify({ active: true }) });
      onDone();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      <button onClick={() => go('employees')} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-soft hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Xodimlar
      </button>
      <section className="flex flex-wrap items-center gap-4 rounded-card border border-line bg-panel px-5 py-5">
        <Avatar name={data.full_name} size={56} />
        <div className="min-w-[12rem] flex-1">
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink">{data.full_name}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-[14px] text-soft">
            <UserX size={15} className="text-faint" aria-hidden />
            Ishdan bo'shatilgan · {roleName(data, true)}{data.department ? ` · ${data.department}` : ''}
          </p>
          <p className="mt-1 text-[12.5px] text-faint">Bot unga xabar yubormaydi va Trello ishini hisoblamaydi. Ball tarixi saqlangan.</p>
          {err && <p className="mt-2 text-[13px] text-bad" role="alert">{err}</p>}
        </div>
        {canEditEmployee(data) && <Button variant="primary" onClick={back} disabled={busy}><UserCheck size={15} aria-hidden /> {busy ? 'Saqlanmoqda…' : 'Qayta faollashtirish'}</Button>}
      </section>
    </div>
  );
}

export default function EmployeeDetail({ period, param }) {
  const { data, error, loading, reload } = useApi(`/api/a/employees/${param}?${qs(period)}`);
  const back = (
    <button onClick={() => go('employees')} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-soft hover:text-ink">
      <ArrowLeft size={15} aria-hidden /> Xodimlar
    </button>
  );
  if (error) return <div className="space-y-4">{back}<ErrorBox error={error} onRetry={reload} /></div>;
  if (!data) return <Loading />;
  if (!data.employee) return can('employee.edit') ? <Inactive id={param} onDone={reload} /> : <ErrorBox error="Bu xodim ishdan bo'shatilgan yoki topilmadi" />;
  return <div className="space-y-5">{back}<EmployeeView data={data} period={period} loading={loading} reload={reload} /></div>;
}

const MEDAL = ['', 'ui-medal-1', 'ui-medal-2', 'ui-medal-3'];

/** Profil boshi: rangli muqova, katta avatar, ism, jami ball (sanaydi), reytingdagi o'rni va shaxsiy ma'lumotlar. */
function ProfileHero({ data, self, actions }) {
  const e = data.employee;
  const p = data.profile || {};
  const ball = useCountUp(fmtBall(e.total));
  const nick = useFace(e.full_name)?.nick;
  const facts = [
    [Building2, "Bo'lim", e.department],
    [Briefcase, 'Lavozim', roleName(e, true)],
    [Users, 'Brigada', p.brigade],
    [UserRound, 'Brigadiri', p.brigadier],
    [Phone, 'Telefon', e.phone_number && <a href={`tel:${e.phone_number}`} className="hover:text-brand">{e.phone_number}</a>],
    [CalendarDays, 'Tizimda', e.joined_at && `${fmtDt(e.joined_at, { time: false })} dan beri`],
    [Wallet, 'Keyingi oylik kuni', p.next_payment_date && fmtDt(p.next_payment_date, { time: false })],
  ].filter(([, , v]) => v);
  const rank = data.rank;
  const diff = e.prev_total === null || e.prev_total === undefined ? null : Math.round((e.total - e.prev_total) * 100) / 100;
  return (
    <section className="pf-hero rounded-card border border-line bg-panel shadow-card">
      <div className="pf-cover">
        <div className="relative flex items-start justify-between gap-3 px-5 pt-4 sm:px-6">
          <span className="pf-tag">{self ? 'Mening sahifam' : 'Xodim kartasi'}</span>
          {actions}
        </div>
      </div>
      <div className="px-5 pb-5 sm:px-6">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <span className="pf-av font-display" aria-hidden><Face name={e.full_name} /></span>
          <div className="min-w-[12rem] flex-1 pt-3">
            <h1 className="font-display text-[22px] font-semibold leading-tight tracking-tight text-ink sm:text-[26px]">{e.full_name}</h1>
            <p className="mt-1 text-[14px] text-soft">{roleName(e, true)}{e.department ? ` · ${e.department}` : ''}{nick && !self ? ` · o'ziga qo'ygan ismi: ${nick}` : ''}</p>
          </div>
          {!data.hide_score && <div className="flex w-full gap-3 sm:w-auto">
            <div className="pf-tile min-w-0 flex-1 sm:flex-none">
              <span className="text-[12px] font-medium text-faint">Jami ball · davrda</span>
              <span className={cx('num font-display text-[28px] font-bold leading-none', e.total ? ballTone(e.total) : 'text-ink')}>{ball}</span>
              <span className="text-[12px] text-soft">
                {e.penalties} jarima{diff !== null && diff !== 0 ? <> · oldingidan <span className={ballTone(diff)}>{fmtBall(diff)}</span></> : ''}
              </span>
            </div>
            {rank && (
              <div className="pf-tile min-w-0 flex-1 sm:flex-none">
                <span className="text-[12px] font-medium text-faint">Reytingda</span>
                <span className="flex items-center gap-2.5">
                  <span className={cx('pf-medal num font-display', rank.place <= 3 ? MEDAL[rank.place] : 'is-plain')}>{rank.place}</span>
                  <span className="text-[13px] leading-tight text-soft"><b className="font-semibold text-ink">{rank.place}-o'rin</b><br />{rank.of} kishi ichida</span>
                </span>
                <span className="text-[12px] text-soft">ishchi va brigadirlar, ball bo'yicha</span>
              </div>
            )}
          </div>}
        </div>
        <dl className="pf-facts mt-5 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-line pt-4 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {facts.map(([Icon, label, value]) => (
            <div key={label} className="flex min-w-0 items-center gap-3">
              <span className="pf-ico" aria-hidden><Icon size={16} /></span>
              <div className="min-w-0">
                <dt className="text-[12px] text-faint">{label}</dt>
                <dd className="truncate text-[14px] font-medium text-ink">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className={cx('pf-chip', e.has_telegram ? 'is-good' : 'is-warn')}>
            {e.has_telegram ? <Send size={13} aria-hidden /> : <BellOff size={13} aria-hidden />}
            {e.has_telegram ? 'Telegram bot ulangan' : 'Telegram ulanmagan — bot xabarlari yetib bormaydi'}
          </span>
          {(e.has_trello || e.needs_trello) && <span className={cx('pf-chip', e.has_trello ? 'is-good' : 'is-warn')}>
            {e.has_trello ? <Link2 size={13} aria-hidden /> : <Link2Off size={13} aria-hidden />}
            {e.has_trello ? "Trello bog'langan" : "Trello bog'lanmagan — Trello'dagi ishi hisoblanmaydi"}
          </span>}
        </div>
      </div>
    </section>
  );
}

const som = (v) => `${fmtNum(Math.round(v || 0))} so'm`;
const ZONE = { bonus: ['good', 'Tez — bonus bilan'], standard: [null, "O'z vaqtida"], penalty: ['bad', 'Kech — kamaytirilgan'] };

/** Upakovka puli: davrda yopilgan zakazlardagi ulushi (baho puli oylik hisobotda). */
function PackingMoney({ rows, file }) {
  const sum = rows.reduce((t, r) => t + (r.amount || 0), 0);
  return (
    <Card title="Upakovka puli" pad={false}
      hint={`Davrda qadoqlagan ${rows.length} ta zakazdagi ulushi · jami ${som(sum)}. Brigadir bahosi uchun pul oylik hisobotda`}>
      <DataTable
        search={false}
        rows={rows.map((r) => ({ ...r, id: r.order_id }))}
        exportName={file}
        columns={[
          { key: 'order_number', label: 'Zakaz', render: (r) => `${r.order_number} · ${r.kind === 'fasad' ? 'fasad' : 'korpus'}`, csv: (r) => `${r.order_number} ${r.kind}` },
          { key: 'pieces', label: 'Detal', align: 'right' },
          { key: 'time_zone', label: 'Vaqt', render: (r) => <Status tone={ZONE[r.time_zone]?.[0]}>{ZONE[r.time_zone]?.[1] || r.time_zone}</Status>, csv: (r) => ZONE[r.time_zone]?.[1] || r.time_zone },
          { key: 'completed_at', label: 'Tugadi', render: (r) => fmtDt(r.completed_at), sort: (r) => r.completed_at },
          { key: 'amount', label: 'Summa', align: 'right', render: (r) => <span className="font-medium">{som(r.amount)}</span>, csv: (r) => r.amount },
        ]}
      />
    </Card>
  );
}

/**
 * Xodimning hamma ma'lumoti bitta sahifada. self — «Mening sahifam»: faqat o'qish (tahrirlash, ball qo'shish, login bloki yo'q),
 * vazifa tarixi va checklist javoblari /api/a/me/* dan (server faqat loginning o'z xodimini beradi).
 */
export function EmployeeView({ data, period, loading, reload, self = false }) {
  const [answers, setAnswers] = useState(null);
  const [task, setTask] = useState(null);
  const [editing, setEditing] = useState(false);
  const [ball, setBall] = useState(null); // { log? } — qo'lda ball oynasi (faqat admin/rahbar)
  const e = data.employee;
  const manage = !self;
  const daily = new Map();
  for (const l of data.logs) {
    const day = new Date(new Date(l.created_at).getTime() + 5 * 3600e3).toISOString().slice(0, 10);
    const row = daily.get(day) || { day, trello: 0, checklist: 0, vazifa: 0, manual: 0 };
    row[l.source] += l.score;
    daily.set(day, row);
  }
  const name = `${e.full_name}`.replace(/\s+/g, '_');
  const os = e.order_stages;
  const vp = data.vazifa?.person;
  const cp = data.checklist?.person;
  const clPct = cp ? cp.pct : e.checklist_pct;
  const vOpen = vp?.open || 0;

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <ProfileHero data={data} self={self}
        actions={self ? <Button onClick={() => go('profile')}><Camera size={14} aria-hidden /> Rasm va ism</Button>
          : manage && canEditEmployee(e) && <Button onClick={() => setEditing(true)}><Pencil size={14} aria-hidden /> Tahrirlash</Button>} />
      {editing && <EmployeeForm editId={e.id} onClose={() => setEditing(false)} onSaved={reload} />}

      <Attention data={data} />
      {manage && can('users.manage') && <PanelAccess employee={e} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric obj="orders" label="Zakaz bosqichlari rejada" value={fmtPct(os?.on_time_pct ?? null)}
          sub={os ? `${os.done} bosqich tugatdi · ${os.late} tasi kech${os.avg_late_days ? ` (o'rtacha +${fmtNum(os.avg_late_days)} kun)` : ''}` : "bot tahlili hali yig'ilmagan"}
          tone={os && os.on_time_pct !== null && os.on_time_pct < 60 ? 'bad' : null} />
        <Metric obj="trello" label="Hozir qo'lida" value={(os?.now || 0) + e.open_now + vOpen}
          sub={`${os?.now || 0} zakaz bosqichi${os?.now_late ? ` (${os.now_late} kech)` : ''} · ${e.open_now} Trello · ${vOpen} vazifa${vp?.overdue ? ` (${vp.overdue} kech)` : ''}`}
          tone={os?.now_late || e.late_now || vp?.overdue ? 'bad' : null} />
        <Metric obj="checklist" label="Checklist javobi" value={fmtPct(clPct)}
          sub={cp ? `${cp.answered} / ${cp.asked} savol · ${cp.days} kun` : data.checklist ? "davrda savol yuborilmagan" : "checklist botiga bog'lanmagan"}
          tone={clPct !== null && clPct !== undefined && clPct < 70 ? 'bad' : null}
          delta={e.checklist_pct !== null ? { cur: e.checklist_pct, prev: e.prev_checklist_pct, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
        <Metric obj="tasks" label="Vazifalar o'z vaqtida" value={fmtPct(vp?.on_time_pct ?? null)}
          sub={vp ? `${vp.given} berildi · ${vp.done} yopildi · ${vp.late} kech${vp.refused ? ` · ${vp.refused} rad etdi` : ''}` : "davrda vazifa berilmagan"}
          tone={vp?.on_time_pct !== null && vp?.on_time_pct !== undefined && vp.on_time_pct < 70 ? 'bad' : null} />
      </div>

      {!data.hide_score && <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card title="Ball kunlar bo'yicha">
          <BallChart data={fillDays([...daily.values()], data.range.from, data.range.to, { trello: 0, checklist: 0, vazifa: 0, manual: 0 })} height={220} />
        </Card>
        <Card title="Ball tarkibi" hint="Qaysi botdan qancha jarima va bonus">
          <BallMix logs={data.logs} />
        </Card>
      </div>}

      {data.order_items?.length > 0 && (
        <Card title="Zakaz bosqichlari" hint="Botning zakaz tahlilida shu xodim bajargan bosqichlar: hozirgilari tepada, keyin davrda tugatganlari" pad={false}>
          <DataTable
            rows={data.order_items.map((i) => ({ ...i, id: `${i.number}-${i.key}` }))}
            exportName={`zakaz_bosqichlari_${name}_${period.from}_${period.to}`}
            empty="Bu davrda bot tahlilida shu xodimga bog'langan bosqich yo'q."
            rowTone={(r) => (r.late_days > 0 ? 'bad' : null)}
            columns={[
              { key: 'title', label: 'Zakaz', wrap: true, render: (r) => one(r.title), csv: (r) => one(r.title) },
              { key: 'key', label: 'Bosqich', render: (r) => STAGE[r.key] || r.key, csv: (r) => STAGE[r.key] || r.key },
              { key: 'plan_e', label: 'Reja', render: (r) => (r.plan_e ? `${fmtDt(r.plan_s, { time: false })} – ${fmtDt(r.plan_e, { time: false })}` : '—'), sort: (r) => r.plan_e },
              { key: 'real_e', label: 'Haqiqiy', render: (r) => `${fmtDt(r.real_s, { time: false })} – ${r.real_e ? fmtDt(r.real_e, { time: false }) : 'davom etmoqda'}`, sort: (r) => r.real_e || '9' },
              {
                key: 'late_days', label: 'Natija', sort: (r) => r.late_days,
                render: (r) => (r.late_days === null ? '—' : r.late_days > 0
                  ? <Status tone="bad">{r.current ? `rejadan ${r.late_days} kun o'tdi` : `+${r.late_days} kun kech`}</Status>
                  : <Status tone={r.current ? null : 'good'}>{r.current ? (r.late_days ? `${-r.late_days} kun bor` : 'bugun tugashi kerak') : "o'z vaqtida"}</Status>),
                csv: (r) => (r.late_days === null ? '' : r.late_days),
              },
            ]}
          />
        </Card>
      )}

      {(cp || data.vazifa?.tasks.length > 0) && (
        <div className={cx('grid gap-5', cp && data.vazifa?.tasks.length > 0 && 'xl:grid-cols-2')}>
          {cp && (
            <Card title="Checklist intizomi" hint="Har katak — bir kun (Checklist botining hisobi: faqat savol yetib borgan kunlar)">
              <ChecklistStrip cl={data.checklist} onOpen={() => setAnswers({ ...cp, name: cp.name })} />
            </Card>
          )}
          {data.vazifa?.tasks.length > 0 && (
            <Card title="Vazifa bot topshiriqlari" hint="Hozir ochiqlari va davrda berilganlari · bosing — to'liq tarix" pad={false}>
              <DataTable
                search={false}
                rows={data.vazifa.tasks}
                empty="Bu davrda topshiriq yo'q."
                onRowClick={setTask}
                rowTone={(r) => (r.overdue ? 'bad' : null)}
                columns={[
                  { key: 'title', label: 'Vazifa', wrap: true, render: (r) => <span>{one(r.title)}<span className="block text-[12px] text-faint">{r.creator} · muddat {fmtDt(r.deadline)}</span></span>, csv: (r) => one(r.title) },
                  { key: 'status', label: 'Holat', render: (r) => <TaskState t={r} /> },
                ]}
              />
            </Card>
          )}
        </div>
      )}

      {data.packing?.length > 0 && <PackingMoney rows={data.packing} file={`upakovka_${name}_${period.from}_${period.to}`} />}

      {data.open.length > 0 && (
        <Card title="Trello'da hozir ochiq ishlari" hint="Kartaga a'zo qilingan, hali yopilmagan — ball shu muddatdan hisoblanadi" pad={false}>
          <DataTable
            search={false}
            rows={data.open}
            rowTone={(r) => (r.late ? 'bad' : null)}
            columns={[
              { key: 'title', label: 'Zakaz', wrap: true, render: (r) => one(r.title), csv: (r) => one(r.title) },
              { key: 'department', label: "Bo'lim" },
              { key: 'started_at', label: 'Boshlandi', render: (r) => fmtDt(r.started_at) },
              { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline) },
              { key: 'status', label: 'Holat', render: (r) => (r.late ? <Status tone="bad">Kechikdi</Status> : <Status>{STAGE_STATUS[r.status] || r.status}</Status>) },
            ]}
          />
        </Card>
      )}

      {ball && <BallDialog employee={e} log={ball.log} onClose={() => setBall(null)} onSaved={reload} />}
      {!data.hide_score && <Card title="Ball tarixi" hint="Har bir jarima va bonus — sababi bilan" pad={false}
        actions={manage && can('full') && <Button onClick={() => setBall({})}><Plus size={14} aria-hidden /> Ball qo'shish</Button>}>
        <DataTable
          rows={data.logs}
          exportName={`ball_${name}_${period.from}_${period.to}`}
          empty="Bu davrda ball yozilmagan."
          columns={[
            { key: 'created_at', label: 'Sana', render: (r) => fmtDt(r.created_at), sort: (r) => r.created_at },
            { key: 'source', label: 'Manba', render: (r) => SOURCES.find((s) => s.key === r.source)?.label, csv: (r) => SOURCES.find((s) => s.key === r.source)?.label },
            { key: 'reason', label: 'Sabab', wrap: true, render: (r) => <BallReason r={r} ctx={data.ball_rules} />, csv: (r) => one(r.reason) },
            { key: 'score', label: 'Ball', align: 'right', render: (r) => <span className={cx('font-medium', ballTone(r.score))}>{fmtBall(r.score)}</span> },
            ...(manage && can('full') ? [{
              key: 'edit', label: '', csv: false,
              // Vazifa/Checklist ballari o'z botiga bog'langan — ular o'sha sahifadagi «Jarimani bekor qilish» bilan
              render: (r) => (['vazifa', 'checklist'].includes(r.source) ? null : (
                <button type="button" onClick={() => setBall({ log: r })} aria-label="Ballni o'zgartirish" title="Ballni o'zgartirish"
                  className="-my-1.5 rounded-md p-2.5 text-soft hover:bg-sunken hover:text-ink sm:my-0 sm:p-1.5"><Pencil size={14} aria-hidden /></button>
              )),
            }] : []),
          ]}
        />
      </Card>}

      {data.stages.length > 0 && <Card title="Trello'da yopilgan ishlari" hint="Kartaga a'zo bo'lgan vaqtlari: muddati bo'lsa — ball shu bo'yicha yozilgan" pad={false}>
        <DataTable
          rows={data.stages}
          exportName={`bosqichlar_${name}_${period.from}_${period.to}`}
          empty="Bu davrda yakunlangan bosqich yo'q."
          rowTone={(r) => (r.scored && r.late_h > 0 ? 'bad' : null)}
          columns={[
            { key: 'title', label: 'Zakaz', wrap: true, render: (r) => one(r.title), csv: (r) => one(r.title) },
            { key: 'department', label: "Bo'lim" },
            { key: 'started_at', label: 'Boshlandi', render: (r) => fmtDt(r.started_at), sort: (r) => r.started_at },
            { key: 'finished_at', label: 'Tugadi', render: (r) => fmtDt(r.finished_at), sort: (r) => r.finished_at },
            { key: 'work_h', label: 'Ish vaqti', align: 'right', render: (r) => fmtHours(r.work_h), csv: (r) => Math.round(r.work_h * 10) / 10 },
            { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline) },
            {
              key: 'late_h', label: 'Natija',
              render: (r) => (!r.scored ? <Status>Baholanmaydi</Status> : r.late_h > 0 ? <Status tone="bad">{fmtHours(r.late_h)} kech</Status> : <Status tone="good">O'z vaqtida</Status>),
              csv: (r) => (!r.scored ? 'baholanmaydi' : r.late_h > 0 ? `${Math.round(r.late_h * 10) / 10} soat kech` : "o'z vaqtida"),
            },
          ]}
        />
      </Card>}

      <AnswersDialog person={answers && (cp || answers)} period={period} self={self} onClose={() => setAnswers(null)} onChanged={reload} />
      <TaskDialog task={task && (data.vazifa?.tasks.find((x) => x.id === task.id) || task)} self={self} onClose={() => setTask(null)} onChanged={reload} />
    </div>
  );
}
