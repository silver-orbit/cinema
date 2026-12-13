import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * Mount once at the app root, then call `toast.success('…')`, `toast.error('…')` or
 * `toast.info('…')` from `sonner` anywhere.
 *
 * Toasts sit at the top, below the header, so they never cover the sticky action buttons
 * that booking pages place at the bottom of small screens.
 */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      // Sonner already makes the region aria-live="polite"; role="status" is the explicit
      // landmark screen readers expect for non-urgent messages.
      ref={(node) => {
        node?.setAttribute('role', 'status');
      }}
      theme="dark"
      position="top-center"
      offset={{ top: 96 }}
      mobileOffset={{ top: 72, left: 16, right: 16 }}
      duration={4000}
      closeButton
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-soft-foreground" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-error" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--color-surface)',
          '--normal-text': 'var(--color-foreground)',
          '--normal-border': 'var(--color-border)',
          '--border-radius': 'var(--radius-xl)',
        } as CSSProperties
      }
      toastOptions={{ classNames: { toast: 'font-sans', description: 'text-muted-foreground!' } }}
      {...props}
    />
  );
}
