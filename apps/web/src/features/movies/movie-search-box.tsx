import { Loader2Icon, SearchIcon, XIcon } from 'lucide-react';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useSuggestCatalogMovies } from '@/api/generated/endpoints/movies/movies';
import { MoviePoster } from '@/components/movie';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';

const SUGGEST_LIMIT = 6;
const DEBOUNCE_MS = 300;

type MovieSearchBoxProps = {
  value: string;
  onChange: (value: string) => void;
  /** Called with the trimmed text when the user submits (Enter with no active option or the search button). */
  onSubmit: (value: string) => void;
  /** Clears the box and removes `q` from the URL. */
  onClear: () => void;
};

export function MovieSearchBox({ value, onChange, onSubmit, onClear }: MovieSearchBoxProps) {
  const { t } = useTranslation(['public', 'common']);
  const navigate = useNavigate();
  const listId = useId();
  const [debounced, setDebounced] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);

  const suggestQuery = useSuggestCatalogMovies(
    { q: debounced, limit: SUGGEST_LIMIT },
    { query: { enabled: debounced.trim().length > 0 } },
  );
  const suggestions = suggestQuery.isError ? [] : (suggestQuery.data?.data ?? []);

  // The list only shows results that belong to the currently typed text, while
  // the input is ahead of the debounce the stale list stays hidden.
  const showList = open && value.trim().length > 0 && value === debounced;

  const pick = (slug: string) => {
    setOpen(false);
    setActive(-1);
    void navigate(`/movies/${slug}`);
  };

  const submitText = () => {
    setOpen(false);
    setActive(-1);
    onSubmit(value);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!showList || suggestions.length === 0) return;
      const next =
        e.key === 'ArrowDown'
          ? (active + 1) % suggestions.length
          : active <= 0
            ? suggestions.length - 1
            : active - 1;
      setActive(next);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const option = active >= 0 ? suggestions[active] : undefined;
      if (option) pick(option.slug);
      else submitText();
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <div className="relative w-full max-w-96">
      <SearchIcon
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 && showList ? optionId(active) : undefined}
        aria-label={t('Search movies')}
        placeholder={t('Search movies by title…')}
        maxLength={100}
        value={value}
        className="h-10 pr-16 pl-9"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
      />
      {value.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('Clear search')}
          className="absolute top-1/2 right-9 size-7 -translate-y-1/2"
          onClick={() => {
            setActive(-1);
            onClear();
          }}
        >
          <XIcon className="size-4" aria-hidden="true" />
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('Search')}
        className="absolute top-1/2 right-1.5 size-7 -translate-y-1/2"
        onClick={submitText}
      >
        <SearchIcon className="size-4" aria-hidden="true" />
      </Button>

      {showList && (
        <div className="absolute top-full right-0 left-0 z-40 mt-1 overflow-hidden rounded-xl border border-border bg-panel shadow-xl">
          {suggestQuery.isFetching ? (
            <p className="flex items-center gap-2 px-3 py-2.5 text-xs text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
              {t('Searching…')}
            </p>
          ) : suggestQuery.isError ? (
            <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
              {t('Suggestions unavailable. Press Enter to search.')}
            </p>
          ) : suggestions.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-muted-foreground">{t('No matching movies')}</p>
          ) : (
            <ul id={listId} role="listbox" aria-label={t('Movie suggestions')}>
              {suggestions.map((m, index) => (
                <li
                  key={m.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 px-3 py-2 text-sm text-foreground',
                    index === active ? 'bg-surface' : 'hover:bg-surface/60',
                  )}
                  // preventDefault keeps input focus so the click can still fire.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m.slug)}
                >
                  <div className="h-12 w-8 shrink-0 overflow-hidden rounded-sm">
                    <MoviePoster src={m.posterUrl} alt="" width={32} height={48} decorative />
                  </div>
                  <span className="truncate">{m.title}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
