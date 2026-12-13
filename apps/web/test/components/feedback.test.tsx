import { act, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { describe, expect, it } from 'vitest';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Toaster } from '@/components/ui/sonner';

describe('Alert', () => {
  it('uses status role for info and alert role for warning and error', () => {
    const { rerender } = render(
      <Alert variant="info">
        <AlertTitle>Info</AlertTitle>
        <AlertDescription>Details</AlertDescription>
      </Alert>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('InfoDetails');

    rerender(
      <Alert variant="warning">
        <AlertTitle>Warning</AlertTitle>
      </Alert>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Warning');

    rerender(
      <Alert variant="error">
        <AlertTitle>Error</AlertTitle>
      </Alert>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Error');
  });
});

describe('Toaster', () => {
  it('exposes a status region and renders toasts triggered via sonner', async () => {
    render(<Toaster />);

    expect(screen.getByRole('status')).toBeInTheDocument();

    act(() => {
      toast.success('Profile updated');
    });

    expect(await screen.findByText('Profile updated')).toBeInTheDocument();
  });
});
