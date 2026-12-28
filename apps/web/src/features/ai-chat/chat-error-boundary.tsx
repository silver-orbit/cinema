import { Component, type ReactNode } from 'react';
import { i18n } from '@/i18n';

type Props = { children: ReactNode };

/** The assistant is an extra: when it breaks, the page around it must go on. */
export class ChatErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p
        role="alert"
        className="fixed right-4 bottom-4 z-40 rounded-2xl border border-error/20 bg-deep px-4 py-3 text-sm sm:right-6 sm:bottom-6"
      >
        {i18n.t('The assistant stopped working. Reload the page to try again.', { ns: 'public' })}
      </p>
    );
  }
}
