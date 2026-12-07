import { useState } from 'react';
import { fmtDt, qs, useApi } from '../lib';
import { ErrorBox, Loading, PageHeader } from '../components/ui';
import DataTable from '../components/DataTable';

// web_audit_log.action -> oddiy so'z bilan (server: auth.js, routes/users.js, employees.js, manage.js)
export const ACTION = {
  login: 'Panelga kirdi',
  'password.change': 'Parolini almashtirdi',
  'logout.all': 'Hamma qurilmadan chiqdi',
  'user.create': 'Login ochdi',
  'user.edit': "Login ruxsatlarini o'zgartirdi",
  'user.enable': 'Loginni yoqdi',
  'user.disable': "Loginni o'chirdi",
  'user.password_reset': 'Parolni tikladi',
  'employee.add': "Xodim qo'shdi",
  'employee.edit': "Xodim ma'lumotini o'zgartirdi",
  'employee.fire': "Ishdan bo'shatdi",
  'employee.return': 'Ishga qaytardi',
  'penalty.cancel': 'Jarimani bekor qildi',
};

export default function Audit({ period }) {
  const { data, error, loading, reload } = useApi(`/api/audit?${qs(period)}`);
  const [logins, setLogins] = useState(false);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const rows = logins ? data.rows : data.rows.filter((r) => r.action !== 'login');
  const columns = [
    { key: 'at', label: 'Qachon', render: (r) => fmtDt(r.at), csv: (r) => fmtDt(r.at) },
    { key: 'who', label: 'Kim' },
    { key: 'action', label: 'Nima qildi', render: (r) => ACTION[r.action] || r.action, csv: (r) => ACTION[r.action] || r.action },
    { key: 'target', label: 'Kimga / nimaga', wrap: true, render: (r) => r.target || <span className="text-faint">—</span> },
  ];
  return (
    <div>
      <PageHeader title="Kim nima qildi" sub="Panelda qilingan o'zgarishlar: kim, qachon, nima. Ko'rish yozilmaydi, faqat o'zgartirish." />
      <DataTable
        columns={columns}
        rows={rows}
        initialSort={{ key: 'at', dir: -1 }}
        exportName="kim-nima-qildi"
        empty="Bu davrda hech narsa o'zgartirilmagan."
        toolbar={(
          <label className="flex items-center gap-2 text-[13px] text-soft">
            <input type="checkbox" className="h-4 w-4" checked={logins} onChange={(e) => setLogins(e.target.checked)} />
            Kirishlarni ham ko'rsatish
          </label>
        )}
      />
    </div>
  );
}
