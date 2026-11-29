import { useSearchParams } from 'react-router-dom';
import { getWorkspacePreferences } from '../lib/workspacePreferences';
import AdminOrdersPage from './AdminOrdersPage';
import AdminReturnsPage from './AdminReturnsPage';

export default function AdminOrdersHub({ sub = 'orders' }) {
  const [params] = useSearchParams();
  if (sub === 'returns') return <AdminReturnsPage />;

  const orderId = params.get('orderId') || params.get('order') || '';
  const defaultStatus = sub === 'orders' && !orderId && !params.has('operation') ? getWorkspacePreferences('orders').status : 'all';
  const status = params.get('status') || defaultStatus;
  return (
    <AdminOrdersPage
      key={JSON.stringify([sub, orderId])}
      mode={sub}
      orderId={orderId}
      returnId={params.get('returnId')}
      initialStatus={status}
    />
  );
}
