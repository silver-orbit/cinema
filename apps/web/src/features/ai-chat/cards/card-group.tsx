import type { ChatCard } from '@repo/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CinemaCards } from './cinema-cards';
import { MovieCards } from './movie-cards';
import { PriceCards } from './price-cards';
import { ShowtimeCards } from './showtime-cards';

const SHOWN_AT_FIRST = 6;

type ItemOf<Kind extends ChatCard['kind']> = Extract<ChatCard, { kind: Kind }>['item'];

export function CardGroup({ cards }: { cards: ChatCard[] }) {
  const { t } = useTranslation('public');
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? cards : cards.slice(0, SHOWN_AT_FIRST);

  return (
    <>
      <CardsByKind cards={shown} />
      {shown.length < cards.length && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="text-sm font-semibold text-primary hover:underline"
        >
          {t('Show all {{count}}', { count: cards.length })}
        </button>
      )}
    </>
  );
}

/** Cards of one kind are drawn together, in the order the kinds first appear. */
function CardsByKind({ cards }: { cards: ChatCard[] }) {
  const kinds = [...new Set(cards.map(({ kind }) => kind))];
  return kinds.map((kind) => {
    switch (kind) {
      case 'movie':
        return <MovieCards key={kind} movies={itemsOf(cards, kind)} />;
      case 'showtime':
        return <ShowtimeCards key={kind} showtimes={itemsOf(cards, kind)} />;
      case 'cinema':
        return <CinemaCards key={kind} cinemas={itemsOf(cards, kind)} />;
      case 'price':
        return <PriceCards key={kind} prices={itemsOf(cards, kind)} />;
    }
  });
}

function itemsOf<Kind extends ChatCard['kind']>(cards: ChatCard[], kind: Kind) {
  return cards.flatMap((card) => (card.kind === kind ? [card.item as ItemOf<Kind>] : []));
}
