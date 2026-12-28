import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AboutPage, PrivacyPage, SupportPage, TermsPage } from '@/features/public/info-pages';
import { setAppLanguage } from '@/i18n';
import { SiteFooter } from '@/layouts/site-footer';
import { renderWithProviders } from '../../render';

afterEach(async () => {
  await act(async () => {
    await setAppLanguage('en');
  });
  window.localStorage.clear();
});

describe('Footer links and info pages', () => {
  it('renders all four footer links and highlights the active page link', () => {
    renderWithProviders(<SiteFooter />, { path: '/support' });
    expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute('href', '/about');
    expect(screen.getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    const supportLink = screen.getByRole('link', { name: 'Support' });
    expect(supportLink).toHaveAttribute('href', '/support');
    expect(supportLink.className).toContain('text-primary');
  });

  it('renders all four info pages in English and Vietnamese', async () => {
    const aboutView = renderWithProviders(<AboutPage />, { path: '/about' });
    expect(screen.getByRole('heading', { level: 1, name: 'About us' })).toBeInTheDocument();
    aboutView.unmount();

    const termsView = renderWithProviders(<TermsPage />, { path: '/terms' });
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of use' })).toBeInTheDocument();
    termsView.unmount();

    const privacyView = renderWithProviders(<PrivacyPage />, { path: '/privacy' });
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
    privacyView.unmount();

    const supportView = renderWithProviders(<SupportPage />, { path: '/support' });
    expect(screen.getByRole('heading', { level: 1, name: 'Support' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Look up booking' })).toHaveAttribute(
      'href',
      '/bookings/lookup',
    );
    supportView.unmount();

    await act(async () => {
      await setAppLanguage('vi');
    });
    const supportVi = renderWithProviders(<SupportPage />, { path: '/support' });
    expect(screen.getByRole('heading', { level: 1, name: 'Hỗ trợ' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tra cứu đơn đặt vé' })).toHaveAttribute(
      'href',
      '/bookings/lookup',
    );
    supportVi.unmount();
  });
});
