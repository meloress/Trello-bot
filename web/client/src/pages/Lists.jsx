import { fmtDt, useApi } from '../lib';
import { Bar as PctBar, Card, ErrorBox, Loading, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';

/* Hozirgi holat ro'yxatlari (davrga bog'liq emas) — /api/control/* dan. */

export function Packing() {
  const { data, error, loading, reload } = useApi('/api/control/packing');
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  return (
    <div className={cx(loading && 'opacity-60')}>
      <PageHeader title="Korpus upakovka" sub="QR skaner bilan qadoqlash: har bir zakaz uchun nechta detal belgilandi" />
      <Card pad={false}>
        <DataTable
          rows={data || []}
          exportName="upakovka"
          empty={data === null ? 'Upakovka jadvallari hali yaratilmagan.' : "Upakovkada zakaz yo'q. Zakaz Trello'da «raspilda tayyor» ro'yxatiga o'tganda shu yerda paydo bo'ladi."}
          rowTone={(r) => (!r.packed_at && r.arrived_at && Date.now() - new Date(r.arrived_at).getTime() > 24 * 3600e3 ? 'bad' : null)}
          columns={[
            { key: 'order_number', label: 'Zakaz', render: (r) => <span className="font-medium text-ink">{r.card_name || r.order_number}</span>, csv: (r) => r.card_name || r.order_number },
            { key: 'list_file_name', label: "Detal ro'yxati", render: (r) => (r.list_file_name ? <Status tone="good">Yuklangan</Status> : <Status tone="warn">Yo'q</Status>), csv: (r) => (r.list_file_name ? 'bor' : "yo'q") },
            { key: 'done', label: 'Belgilandi', render: (r) => (r.total ? <div><PctBar pct={Math.round((r.done / r.total) * 1000) / 10} tone="good" /><span className="text-[12px] text-faint">{r.done} / {r.total}</span></div> : '—'), csv: (r) => `${r.done}/${r.total}` },
            { key: 'arrived_at', label: 'Raspildan chiqdi', render: (r) => fmtDt(r.arrived_at), sort: (r) => r.arrived_at },
            { key: 'packed_at', label: 'Qadoqlandi', render: (r) => (r.packed_at ? fmtDt(r.packed_at) : <Status>Jarayonda</Status>), sort: (r) => r.packed_at },
          ]}
        />
      </Card>
    </div>
  );
}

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
