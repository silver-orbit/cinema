import { Baby, MapPin, Moon, TicketX, type LucideIcon } from 'lucide-react';
import { Trans } from 'react-i18next';
import { ChatOrb } from './chat-orb';

const SUGGESTIONS: { icon: LucideIcon; text: string }[] = [
  { icon: Moon, text: 'Hôm nay có phim gì?' },
  { icon: MapPin, text: 'Có những rạp nào?' },
  { icon: Baby, text: 'Phim nào hợp cho gia đình?' },
  { icon: TicketX, text: 'Hủy vé được hoàn bao nhiêu?' },
];

type ChatWelcomeProps = { name: string; onPick: (text: string) => void };

export function ChatWelcome({ name, onPick }: ChatWelcomeProps) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 py-6">
      <ChatOrb className="size-14" />
      <h3 className="text-center text-2xl/8 font-bold text-balance">
        <Trans
          ns="public"
          i18nKey="Hi {{name}}, what are you <highlight>watching next?</highlight>"
          values={{ name }}
          components={{
            highlight: (
              <span className="block bg-linear-to-r from-primary to-primary-strong bg-clip-text text-transparent" />
            ),
          }}
        />
      </h3>
      <div className="grid w-full max-w-lg grid-cols-2 gap-2">
        {SUGGESTIONS.map(({ icon: Icon, text }) => (
          <button
            key={text}
            type="button"
            onClick={() => onPick(text)}
            className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left text-[13px]/5 text-body-foreground transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-white/[0.06]"
          >
            <Icon className="size-4 text-primary" />
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
