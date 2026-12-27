import type { Role } from '@repo/contracts';
import type { TFunction } from 'i18next';

export function getRoleLabel(role: Role, t: TFunction<'common'>): string {
  switch (role) {
    case 'admin':
      return t('Admin', { context: 'role' });
    case 'manager':
      return t('Manager');
    case 'staff':
      return t('Staff');
    case 'customer':
      return t('Customer');
  }
}
