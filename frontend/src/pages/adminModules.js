import { lazy } from 'react';

export const ADMIN_MODULES = {
  '/admin': lazy(() => import('./AdminControlHub')),
  '/admin/orders': lazy(() => import('./AdminOrdersHub')),
  '/admin/crm': lazy(() => import('./AdminCRMHub')),
  '/admin/communications': lazy(() => import('./AdminCommunicationsHub')),
  '/admin/warehouse': lazy(() => import('./AdminWarehousePage')),
};
