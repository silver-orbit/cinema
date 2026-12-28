import { MessageCircleMore } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

type ChatLauncherProps = {
  /** Draws attention until the customer has found the chat. */
  isNew: boolean;
  /** Takes the focus back from the panel that was just closed. */
  autoFocus: boolean;
  onClick: () => void;
};

export function ChatLauncher({ isNew, autoFocus, onClick }: ChatLauncherProps) {
  const { t } = useTranslation('public');

  return (
    <button
      type="button"
      aria-label={t('Open assistant')}
      autoFocus={autoFocus}
      onClick={onClick}
      className="group fixed right-4 bottom-4 z-40 rounded-full outline-offset-4 sm:right-6 sm:bottom-6"
    >
      {/* Only the picture floats, so the place to click stays still. */}
      <span
        className={cn(
          'float relative isolate block rounded-full shadow-2xl shadow-black/60',
          isNew && 'halo',
        )}
      >
        <span className="grid size-14 place-items-center rounded-full border-2 border-primary-strong bg-deep text-primary transition duration-200 group-hover:scale-110 group-hover:border-primary group-hover:shadow-[0_0_24px] group-hover:shadow-primary/50 group-active:scale-95 motion-reduce:transform-none">
          <MessageCircleMore className="size-6.5 transition-transform duration-200 group-hover:-rotate-12 motion-reduce:transform-none" />
        </span>
      </span>
    </button>
  );
}
