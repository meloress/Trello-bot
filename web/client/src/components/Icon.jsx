/*
 * Sahifa ikonkalari (2026-12-25, user: "jiddiyroq … katta kompaniya sayti"): bitta to'r (24), bitta chiziq (1.5), bitta rang;
 * har birida bitta xira to'ldirilgan qism. Mayda amallar (yopish, tahrirlash…) — lucide'da. Yangi sahifa = shu yerga bitta chizma.
 */
const F = (p) => <path d={p} fill="currentColor" stroke="none" opacity=".28" />;
const ICONS = {
  overview: <>{F('M13.5 11h7v9.5h-7z')}<path d="M3.5 3.5h7v9.5h-7zM13.5 3.5h7V8h-7zM13.5 11h7v9.5h-7zM3.5 16h7v4.5h-7z" /></>,
  orders: <>{F('M7.5 10h10v4h-10z')}<path d="M3.5 4h9v4h-9zM7.5 10h10v4h-10zM12.5 16h8v4h-8zM3.5 11.5v8" /></>,
  departments: <>{F('M3.5 12.5 9 9v3.5L14.5 9v3.5L20.5 9v11.5h-17z')}<path d="M3.5 20.5v-8L9 9v3.5L14.5 9v3.5L20.5 9v11.5zM7.5 16.5h2M14.5 16.5h2M5 11.5v-8h2.5V10" /></>,
  fasad: <>{F('M8.5 6.5h7v11h-7z')}<path d="M5 3h14v18H5zM8.5 6.5h7v11h-7zM17.3 11v2" /></>,
  korpus: <>{F('M4 7l8 4v10l-8-4z')}<path d="M12 3l8 4-8 4-8-4zM4 7v10l8 4 8-4V7M12 11v10M4 12l8 4" /></>,
  claims: <>{F('M6 3h8l4.5 4.5V21H6z')}<path d="M14 3H6v18h12.5V7.5zM14 3v4.5h4.5M12.2 11v4M12.2 17.6v.1" /></>,
  prices: <>{F('M3.5 3.5h8.5l8.5 8.5-8.5 8.5L3.5 12z')}<path d="M3.5 3.5h8.5l8.5 8.5-8.5 8.5L3.5 12zM9.3 7.9a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0zM10.5 14l3.5-3.5" /></>,
  employees: <>{F('M3 20c0-3.6 2.6-6 6-6s6 2.4 6 6z')}<path d="M3 20c0-3.6 2.6-6 6-6s6 2.4 6 6zM12.2 7.7a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0zM15.5 4.8a3.2 3.2 0 0 1 0 5.8M17.5 14.6c2.1.8 3.5 2.8 3.5 5.4h-2.5" /></>,
  tasks: <>{F('M3.5 4h5v5h-5z')}<path d="M3.5 4h5v5h-5zM3.5 15h5v5h-5zM12 5.2h8.5M12 8h5.5M12 16.2h8.5M12 19h5.5" /></>,
  checklist: <>{F('M8.5 2.8h7v3.6h-7z')}<path d="M8.5 4.5H5V21h14V4.5h-3.5M8.5 2.8h7v3.6h-7zM8.7 13.6l2.3 2.3 4.4-4.6" /></>,
  users: <>{F('M4.5 10.5h15V21h-15z')}<path d="M4.5 10.5h15V21h-15zM8 10.5V7a4 4 0 0 1 8 0v3.5M12 14.3v3" /></>,
  settings: <>{F('M13.5 4.5h4v4h-4zM6.5 15.5h4v4h-4z')}<path d="M3.5 6.5h10M17.5 6.5h3M13.5 4.5h4v4h-4zM3.5 17.5h3M10.5 17.5h10M6.5 15.5h4v4h-4zM3.5 12h17" /></>,
  audit: <>{F('M12 7.5V12l3.2 2A4 4 0 0 0 12 7.5z')}<path d="M4.2 8.3A8.6 8.6 0 1 1 3.4 12M3.6 4.2v4.3h4.3M12 7.3V12l3.4 2" /></>,
  me: <>{F('M6.5 20.5c0-3.3 2.4-5.4 5.5-5.4s5.5 2.1 5.5 5.4z')}<path d="M3.5 3.5h17v17h-17zM15 9.8a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM6.5 20.5c0-3.3 2.4-5.4 5.5-5.4s5.5 2.1 5.5 5.4" /></>,
};

export default function Icon({ name, size = 20, className }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}
