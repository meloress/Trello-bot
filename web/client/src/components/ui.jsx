import { forwardRef, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Eye, EyeOff, Inbox, Search, X } from 'lucide-react';
import { sparkPath, useFace } from '../lib';

export const cx = (...a) => a.filter(Boolean).join(' ');

/** Doira ichi: odamning rasmi, bo'lmasa bosh harflari. O'lcham va rang — o'rab turgan elementniki. */
export function Face({ name }) {
  const photo = useFace(name)?.photo;
  const [broken, setBroken] = useState(null); // ochilmagan rasm manzili
  if (photo && photo !== broken) return <img src={photo} alt="" onError={() => setBroken(photo)} draggable={false} className="h-full w-full rounded-full object-cover" />;
  return (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

export function Card({ title, hint, actions, children, className, pad = true }) {
  return (
    <section className={cx('min-w-0 rounded-card border border-line bg-panel shadow-card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-ink">{title}</h2>}
            {hint && <p className="mt-0.5 text-[13px] text-soft">{hint}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

/** Ko'rsatkich: katta raqam + izoh. `tone` — good/bad (faqat ma'noli holat uchun). */
export function Metric({ label, value, sub, tone, onClick, delta, spark }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={cx(
        'metric flex min-w-0 flex-col gap-1 rounded-card border border-line bg-panel px-5 py-4 text-left',
        onClick && 'transition-colors hover:bg-sunken'
      )}
    >
      <span className="text-[13px] text-soft">{label}</span>
      <span
        className={cx(
          'num font-display text-[24px] font-semibold leading-tight tracking-tight sm:text-[28px]',
          tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : 'text-ink'
        )}
      >
        {value ?? '—'}
      </span>
      {sub && <span className="text-[12.5px] leading-snug text-faint">{sub}</span>}
      {delta && <Delta {...delta} />}
      {spark && <Spark values={spark.values} tone={tone} label={spark.label} />}
    </Tag>
  );
}

/** Davr ichidagi o'zgarish chizig'i (kartaning tagida). Rang karta ohangida; 2 tadan kam nuqta — chizilmaydi. */
export function Spark({ values, tone, label }) {
  const id = useRef(`sp${Math.random().toString(36).slice(2, 8)}`).current; // gradient id (hook — return'dan oldin)
  const p = values ? sparkPath(values) : null;
  if (!p) return null;
  const color = tone === 'bad' ? 'var(--st-bad)' : tone === 'good' ? 'var(--st-good)' : 'rgb(var(--brand))';
  return (
    <span className="relative mt-1.5 block h-7 w-full" role="img" aria-label={label}>
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.12" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={p.area} fill={`url(#${id})`} />
        <path d={p.line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="ui-spark-dot absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${p.last.x}%`, top: `${p.last.y}%`, background: color, color }} aria-hidden />
    </span>
  );
}

/**
 * Oldingi davrga nisbatan o'zgarish. better: 'up' (ko'pi yaxshi) | 'down' (kami yaxshi).
 * cur/prev null bo'lsa — "taqqoslab bo'lmaydi". unit: 'pp' (foiz punkti) yoki ''.
 */
export function Delta({ cur, prev, better = 'up', unit = '', fmt = (v) => String(v), fmtPrev = fmt }) {
  if (cur === null || cur === undefined || prev === null || prev === undefined) {
    return <span className="text-[12px] text-faint">Oldingi davr bilan taqqoslab bo'lmaydi</span>;
  }
  const diff = Math.round((cur - prev) * 100) / 100;
  const pct = unit === 'pp' ? '%' : '';
  if (diff === 0) return <span className="text-[12px] text-faint">Oldingi davrdagidek ({fmtPrev(prev)}{pct})</span>;
  const good = better === 'up' ? diff > 0 : diff < 0;
  const Arrow = diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cx('inline-flex flex-wrap items-center gap-x-1 text-[12px] font-medium', good ? 'text-good' : 'text-bad')}>
      <span className="inline-flex items-center whitespace-nowrap">
        <Arrow size={13} aria-hidden />
        {diff > 0 ? '+' : '−'}
        {fmt(Math.abs(diff))}
        {unit === 'pp' ? ' p.p.' : ''}
      </span>
      <span className="whitespace-nowrap font-normal text-faint">oldingi davr: {fmtPrev(prev)}{pct}</span>
    </span>
  );
}

/** Holat belgisi: rang hech qachon yolg'iz emas — ikonka + matn bilan. */
export function Status({ tone, children }) {
  const Icon = tone === 'bad' ? AlertTriangle : tone === 'good' ? CheckCircle2 : null;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 justify-self-start whitespace-nowrap rounded px-2 py-0.5 text-[12px] font-medium',
        tone === 'bad' && 'bg-bad/10 text-bad',
        tone === 'good' && 'bg-good/10 text-good',
        tone === 'warn' && 'bg-warn/10 text-warn',
        !tone && 'bg-sunken text-soft'
      )}
    >
      {Icon && <Icon size={13} aria-hidden />}
      {children}
    </span>
  );
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap rounded-lg border border-line bg-sunken p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx(
            'whitespace-nowrap rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors sm:py-1',
            value === o.id ? 'bg-panel text-ink shadow-sm' : 'text-soft hover:text-ink'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Button({ variant = 'ghost', className, ...props }) {
  return (
    <button
      {...props}
      className={cx(
        'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 disabled:opacity-50 sm:min-h-0',
        variant === 'primary' && 'bg-brand text-brand-ink hover:bg-brand/90',
        variant === 'ghost' && 'border border-line bg-panel text-ink hover:bg-sunken',
        variant === 'danger' && 'bg-bad text-panel hover:bg-bad/90',
        className
      )}
    />
  );
}

/** Qidiruv maydoni: yozilgani bir bosishda tozalanadi. */
export const SearchBox = forwardRef(function SearchBox({ value, onChange, label, className, ...props }, ref) {
  return (
    <div className={cx('relative flex items-center', className)}>
      <Search size={15} className="pointer-events-none absolute left-2.5 text-faint" aria-hidden />
      <input ref={ref} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={label} autoComplete="off" spellCheck={false} {...props}
        className="h-[38px] w-full rounded-lg border border-line bg-sunken pl-8 pr-9 text-[13.5px] text-ink placeholder:text-faint focus:border-brand focus:bg-panel focus:outline-none focus:ring-4 focus:ring-brand/10 sm:h-[34px]" />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Qidiruvni tozalash" className="absolute right-0 flex h-full w-9 items-center justify-center rounded-lg text-faint hover:text-ink"><X size={15} /></button>
      )}
    </div>
  );
});

/** Yuklanish skeleti. compact — karta/oyna ichida (qatorlar), aks holda sahifa (ko'rsatkichlar + katta blok). */
export function Loading({ compact }) {
  return (
    <div role="status" className={compact ? 'space-y-2.5 py-2' : 'space-y-4'}>
      <span className="sr-only">Yuklanmoqda…</span>
      {compact ? (
        ['w-3/4', 'w-full', 'w-5/6', 'w-2/3'].map((w) => <div key={w} className={cx('skel h-4 rounded-md', w)} aria-hidden />)
      ) : (
        <>
          <div className="ledger">
            {[0, 1, 2, 3].map((i) => <div key={i} className="skel h-[104px] !rounded-none" aria-hidden />)}
          </div>
          <div className="skel h-[280px]" aria-hidden />
          <div className="skel h-[180px]" aria-hidden />
        </>
      )}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="rounded-card border border-bad/30 bg-panel px-5 py-4 text-[14px] text-bad">
      Ma'lumot olinmadi: {String(error).replace(/\.$/, '')}.{' '}
      {onRetry && (
        <button className="font-medium underline" onClick={onRetry}>
          Qayta urinish
        </button>
      )}
    </div>
  );
}

/**
 * Bo'sh holat: kichik belgi + bir og'iz izoh. tone="good" — "hammasi joyida".
 * compact — kartaning ichida (kamroq joy).
 */
export function Empty({ children, tone, compact }) {
  const good = tone === 'good';
  return (
    <div className={cx('flex flex-col items-center gap-2.5 px-4 text-center text-[13.5px] leading-snug', compact ? 'py-6' : 'py-10', good ? 'text-soft' : 'text-faint')}>
      {good ? <CheckCircle2 size={24} strokeWidth={1.5} className="text-good" aria-hidden /> : <Inbox size={24} strokeWidth={1.5} aria-hidden />}
      <span className="max-w-[360px]">{children}</span>
    </div>
  );
}

export function PageHeader({ title, sub, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-[200px]">
        <h1 className="text-balance font-display text-[24px] font-semibold leading-tight tracking-[-.02em] text-ink [overflow-wrap:anywhere] sm:text-[28px]">{title}</h1>
        {sub && <p className="mt-1.5 max-w-[72ch] text-pretty text-[13.5px] leading-snug text-soft">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Ulush chizig'i (masalan o'z vaqtida %). */
export function Bar({ pct, tone = 'brand' }) {
  if (pct === null || pct === undefined) return <span className="text-faint">—</span>;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-sunken">
        <div
          className={cx('h-full rounded-full', tone === 'bad' ? 'bg-bad' : 'bg-brand')}
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </div>
      <span className="num text-[13px]">{String(pct).replace('.', ',')}%</span>
    </div>
  );
}

/* Brauzer (yoki parol saqlovchi) o'zi qo'ygan parolni ko'z tugmasi ochmasin — Edge'dagidek (2026-12-13, user: ofisda ochiq
 * qolgan kompyuterda begona odam saqlangan parolni ko'rib olmasin). Foydalanuvchi o'zi yozmagan qiymat — qulf, maydon
 * bo'shatilmaguncha (oxiriga bitta harf qo'shib ochib bo'lmaydi). Brauzer sahifa ochilganda qo'ygan qiymatda input hodisasi
 * bo'lmaydi — shuning uchun fokus/tugma/bosishda ham :autofill tekshiriladi. */
export const autofilled = (el) => ['autofill', '-webkit-autofill'].some((p) => { try { return el.matches(`:${p}`); } catch (e) { return false; } });
const TYPED = /^(insertText|insertFromPaste|insertFromDrop|insertCompositionText|delete)/; // undo/redo yo'q: o'chirib, Ctrl+Z bilan qaytarmasin
export function useRevealGuard(value) {
  const ref = useRef(null);
  const [locked, setLocked] = useState(false);
  useEffect(() => { if (!value) setLocked(false); }, [value]); // forma o'zi tozalasa (xato, saqlandi) — qulf ochiladi
  const check = () => { if (ref.current && autofilled(ref.current)) setLocked(true); };
  const onInput = (e) => {
    if (!e.target.value) return setLocked(false);
    if (autofilled(e.target) || !TYPED.test(e.nativeEvent?.inputType || '')) setLocked(true);
    return undefined;
  };
  return { ref, locked, check, bind: { onInput, onFocus: check, onPointerDown: check } };
}
const LOCKED_HINT = "Brauzer saqlagan parolni ko'rsatib bo'lmaydi";

/**
 * Parol maydoni: ko'z tugmasi (ko'rsatish/yashirish) va Caps Lock'ni bildiradi (onCaps). className — inputning o'zi
 * uchun (o'ngda tugmaga joy qoldiriladi; tashqi oraliq — wrapClassName'da). Login, parolni almashtirish oynalarida bir xil.
 * Brauzer qo'ygan parolda ko'z tugmasi yo'q (useRevealGuard).
 */
export const PasswordInput = forwardRef(function PasswordInput({ className, wrapClassName, onCaps, onAutofill, ...props }, ref) {
  const [show, setShow] = useState(false);
  const g = useRevealGuard(props.value);
  useEffect(() => { if (g.locked) onAutofill?.(); }, [g.locked]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = (e) => { onCaps?.(Boolean(e.getModifierState?.('CapsLock'))); if (e.type === 'keydown') g.check(); };
  const setRef = (el) => { g.ref.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el; };
  const visible = show && !g.locked;
  return (
    <div className={cx('relative', wrapClassName)}>
      <input ref={setRef} type={visible ? 'text' : 'password'} spellCheck={false} autoCapitalize="none" onKeyDown={keys} onKeyUp={keys}
        onBlur={() => onCaps?.(false)} {...g.bind} {...props} className={cx(className, 'pr-11')} />
      <button type="button" onClick={() => { g.check(); setShow(!show); }} aria-label={g.locked ? LOCKED_HINT : visible ? 'Parolni yashirish' : "Parolni ko'rsatish"}
        title={g.locked ? LOCKED_HINT : undefined} aria-pressed={visible} disabled={props.disabled || g.locked}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-faint hover:text-ink disabled:opacity-40">
        {visible ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
      </button>
    </div>
  );
});
