import { BadgeDollarSignIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const pricingModule: AdminModule = {
  path: 'pricing',
  label: tKey('Pricing', 'admin'),
  description: tKey('Manage price lists and preview screening prices.', 'admin'),
  icon: BadgeDollarSignIcon,
  permission: 'price-lists:manage',
  lazy: () => import('@/features/pricing/pricing-page').then((m) => ({ Component: m.PricingPage })),
};

export const priceListNewRoute: AdminRoute = {
  path: 'pricing/new',
  label: tKey('New price list', 'admin'),
  permission: 'price-lists:manage',
  lazy: () =>
    import('@/features/pricing/price-list-editor-page').then((m) => ({
      Component: m.PriceListEditorPage,
    })),
};

export const priceListDetailRoute: AdminRoute = {
  path: 'pricing/:id',
  label: tKey('Price list', 'admin'),
  permission: 'price-lists:manage',
  lazy: () =>
    import('@/features/pricing/price-list-editor-page').then((m) => ({
      Component: m.PriceListEditorPage,
    })),
};
