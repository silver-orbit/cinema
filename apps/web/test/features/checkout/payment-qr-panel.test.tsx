import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PaymentQrPanel } from '@/features/checkout/payment-qr-panel';

const vietqr = {
  format: 'vietqr' as const,
  data: '0002010102123857EMV',
  bankBin: '970422',
  accountNumber: '1234567890',
  accountName: 'CVA CINEMA',
  transferNote: 'DH7890123',
};

const urlQr = {
  format: 'url' as const,
  data: 'https://pay.example/p1',
  bankBin: null,
  accountNumber: null,
  accountName: null,
  transferNote: null,
};

const base = {
  checkoutUrl: 'https://pay.example/p1',
};

describe('PaymentQrPanel', () => {
  it('renders vietqr bank details with copy controls', async () => {
    render(<PaymentQrPanel qr={vietqr} {...base} remainingMs={60_000} />);
    expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();
    expect(screen.getByText('CVA CINEMA')).toBeInTheDocument();
    expect(screen.getByText('1234567890')).toBeInTheDocument();
    expect(screen.getByText('DH7890123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy account number' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy note' })).toBeInTheDocument();
  });

  it('shows the scan caption for url-format qr and links to the payment page', async () => {
    render(<PaymentQrPanel qr={urlQr} {...base} remainingMs={60_000} />);
    expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();
    expect(screen.getByText('Scan with your phone to open the payment page')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open payment page' })).toHaveAttribute(
      'href',
      'https://pay.example/p1',
    );
  });

  it('hides the QR and checkout link at the effective deadline', async () => {
    const { rerender } = render(<PaymentQrPanel qr={vietqr} {...base} remainingMs={1000} />);
    expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();
    rerender(<PaymentQrPanel qr={vietqr} {...base} remainingMs={0} />);
    expect(screen.queryByAltText('Payment QR code')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('This QR has expired')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument();
  });
});
