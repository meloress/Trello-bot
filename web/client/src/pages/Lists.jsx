import { fmtDt, useApi } from '../lib';
import { Card, ErrorBox, Loading, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';

/* Hozirgi holat ro'yxatlari (davrga bog'liq emas) — /api/control/* dan. */

const KIND = { miss: "Detal yo'q", broken: 'Singan', wrong: "Noto'g'ri", other: 'Boshqa' };
const STATUS = { new: 'Yangi', assigned: 'Vazifa berildi', rejected: 'Asossiz' };

export function Claims() {
  const { data, error, loading, reload } = useApi('/api/control/claims');
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  return (
    <div className={cx(loading && 'opacity-60')}>
      <PageHeader title="Montaj da'volari" sub="Montajchi obyektda topgan kamchiliklar. Aybdorni Vazifa botida kuzatuvchi tanlaydi." />
      <Card pad={false}>
        <DataTable
          rows={data || []}
          exportName="davolar"
          empty={data === null ? "Da'volar jadvali hali yaratilmagan." : "Da'vo yo'q."}
          rowTone={(r) => (r.status === 'new' ? 'bad' : null)}
          columns={[
            { key: 'id', label: '#', align: 'right' },
            { key: 'order_number', label: 'Zakaz', align: 'right' },
            { key: 'kind', label: 'Turi', render: (r) => KIND[r.kind] || r.kind, csv: (r) => KIND[r.kind] || r.kind },
            { key: 'installer', label: 'Montajchi' },
            { key: 'created_at', label: 'Yuborildi', render: (r) => fmtDt(r.created_at), sort: (r) => r.created_at },
            { key: 'delivered_at', label: 'Dostavka', render: (r) => <span>{fmtDt(r.delivered_at)}{r.late && <> <Status tone="warn">3 soatdan kech</Status></>}</span>, csv: (r) => `${fmtDt(r.delivered_at)}${r.late ? ' (kech)' : ''}` },
            { key: 'status', label: 'Holat', render: (r) => <Status tone={r.status === 'new' ? 'bad' : r.status === 'assigned' ? 'good' : null}>{STATUS[r.status] || r.status}{r.task_id ? ` · #${r.task_id}` : ''}</Status>, csv: (r) => STATUS[r.status] || r.status },
            { key: 'reviewer', label: "Ko'rib chiqdi", render: (r) => r.reviewer || '—' },
          ]}
        />
      </Card>
    </div>
  );
}
