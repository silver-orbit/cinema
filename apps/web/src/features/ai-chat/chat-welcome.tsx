import { Baby, MapPin, Moon, TicketX, type LucideIcon } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { tKey } from '@/i18n';
import { ChatOrb } from './chat-orb';

const SUGGESTIONS: { icon: LucideIcon; text: string }[] = [
  { icon: Moon, text: tKey("What's showing today?", 'public') },
  { icon: MapPin, text: tKey('Which cinemas are available?', 'public') },
  { icon: Baby, text: tKey('Which movies are family-friendly?', 'public') },
  { icon: TicketX, text: tKey('How much is refunded on cancellation?', 'public') },
];

type ChatWelcomeProps = { name: string; onPick: (text: string) => void };

export function ChatWelcome({ name, onPick }: ChatWelcomeProps) {
  const { t } = useTranslation('public');

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 py-6">
      <ChatOrb className="size-14" />
      <h3 className="text-center text-2xl/8 font-bold text-balance">
        <Trans
          ns="public"
          i18nKey="Hi {{name}}, what are you <accent>watching next?</accent>"
          values={{ name }}
          components={{
            accent: (
              <span className="block bg-linear-to-r from-primary to-primary-strong bg-clip-text text-transparent" />
            ),
          }}
        />
      </h3>
      <div className="grid w-full max-w-lg grid-cols-2 gap-2">
        {SUGGESTIONS.map(({ icon: Icon, text }) => {
          const localized = t(text);
          return (
            <button
              key={text}
              type="button"
              onClick={() => onPick(localized)}
              className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left text-[13px]/5 text-body-foreground transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-white/[0.06]"
            >
              <Icon className="size-4 text-primary" />
              {localized}
            </button>
          );
        })}
      </div>
    </div>
  );
}
