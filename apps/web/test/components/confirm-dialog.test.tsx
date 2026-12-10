import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';

describe('ConfirmDialog', () => {
  it('opens on trigger click, moves focus into the dialog, and returns focus on Escape', async () => {
    render(
      <ConfirmDialog
        title="Sign out device?"
        description="This device will need to sign in again."
        confirmLabel="Sign out"
        onConfirm={() => {}}
        trigger={<Button>Open dialog</Button>}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Sign out device?' });
    expect(dialog).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('calls onConfirm and closes when confirmed', async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        title="Delete draft?"
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={onConfirm}
        trigger={<Button>Delete</Button>}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const confirmButton = await screen.findByRole('button', { name: 'Delete' });
    expect(confirmButton).toHaveClass('bg-destructive');

    fireEvent.click(confirmButton);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('disables buttons while an async confirm is pending and closes after it resolves', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    render(
      <ConfirmDialog
        title="Confirm action"
        confirmLabel="Proceed"
        onConfirm={onConfirm}
        trigger={<Button>Launch</Button>}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Launch' }));
    const proceed = await screen.findByRole('button', { name: 'Proceed' });
    fireEvent.click(proceed);

    expect(proceed).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();

    resolveConfirm();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('catches synchronous errors thrown by onConfirm and keeps the dialog open', async () => {
    const onConfirm = vi.fn(() => {
      throw new Error('sync failure');
    });

    render(
      <ConfirmDialog
        title="Delete draft?"
        confirmLabel="Delete"
        onConfirm={onConfirm}
        trigger={<Button>Delete</Button>}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const confirmButton = await screen.findByRole('button', { name: 'Delete' });
    fireEvent.click(confirmButton);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Delete draft?' })).toBeInTheDocument();
  });
});
