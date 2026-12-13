import { qs, useApi } from '../lib';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { EmployeeView } from './EmployeeDetail';

/** Mening sahifam: loginga bog'langan xodimning o'z sahifasi, faqat o'qish (server: /api/a/me — boshqa xodimni bermaydi). */
export default function MyPage({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/me?${qs(period)}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.employee) return <Empty>{data.error || "Sahifangiz topilmadi — adminga ayting"}</Empty>;
  return <EmployeeView data={data} period={period} loading={loading} reload={reload} self />;
}
