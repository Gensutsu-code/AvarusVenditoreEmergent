import AdminVehicleCard from '../components/admin/AdminVehicleCard';
import AdminPage from './AdminPage';
import AdminCartsPage from './AdminCartsPage';
import AdminCreditPage from './AdminCreditPage';
import { ClientAssignments, ConditionsRequests } from './AdminStaffPage';
import { OrderCertificates } from './AdminOrdersPage';
import { ClientSettings } from '../components/admin/ClientManagerSettings';
import { BalanceTopups } from '../components/admin/BalanceTopups';
import { RewardClients } from '../components/admin/RewardClients';
import { CashbackWithdrawals } from '../components/admin/CashbackWithdrawals';
import { useFeatures } from '../context/FeaturesContext';

export default function AdminCRMHub({ sub = 'clients' }) {
  const { isEnabled } = useFeatures();
  if (sub === 'carts') return <AdminCartsPage />;
  if (sub === 'credit') return <AdminCreditPage />;
  if (sub === 'conditions') return <div className="space-y-8">
    <ClientSettings />
    <section><h3 className="font-semibold">Заявки на смену условий</h3><ConditionsRequests /></section>
  </div>;
  if (sub === 'balance') return <div className="space-y-6"><BalanceTopups /><AdminPage embedded section="crm" crmView="balance" /></div>;
  if (sub === 'rewards') return <div className="space-y-8">
    <section><h3 className="font-semibold mb-3">Участники</h3><RewardClients /></section>
    <section><h3 className="font-semibold mb-3">Заявки на вывод кэшбэка</h3><CashbackWithdrawals /></section>
    <details className="rounded-xl border bg-white p-4"><summary className="cursor-pointer font-semibold">Сертификаты Ozon</summary><OrderCertificates /></details>
    <AdminPage embedded section="bonus" bonusView="customers" />
  </div>;
  return <div className="space-y-5"><AdminVehicleCard /><AdminPage embedded section="crm" crmView="clients" />{isEnabled('managers') && <ClientAssignments />}</div>;
}
