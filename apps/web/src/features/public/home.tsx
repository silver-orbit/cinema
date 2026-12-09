import { Link } from 'react-router';
import { Container } from '@/components/layout/container';
import { HorizontalScroller, MovieCard } from '@/components/movie';
import { HeroCarousel } from '@/features/public/hero-carousel';
import {
  comingSoonMovies,
  featuredMovies,
  nowShowingMovies,
  type MovieSummary,
} from '@/features/public/home.mock';

type MovieShelfProps = {
  id: string;
  title: string;
  subtitle: string;
  viewAllTo: string;
  movies: MovieSummary[];
  emptyMessage: string;
};

function MovieShelf({ id, title, subtitle, viewAllTo, movies, emptyMessage }: MovieShelfProps) {
  return (
    <section aria-labelledby={id} className="space-y-4 lg:space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2
            id={id}
            className="text-xl leading-7 font-bold tracking-[-0.6px] text-foreground sm:text-2xl sm:leading-8"
          >
            {title}
          </h2>
          <p className="text-xs leading-4 text-muted-foreground">{subtitle}</p>
        </div>
        <Link
          to={viewAllTo}
          className="shrink-0 text-xs leading-4 font-semibold text-primary underline-offset-4 hover:underline"
        >
          View all
        </Link>
      </div>

      {movies.length === 0 ? (
        <p className="rounded-xl border border-border bg-panel px-6 py-10 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </p>
      ) : (
        <HorizontalScroller label={title}>
          {movies.map((movie) => (
            <div key={movie.id} className="w-[172px] shrink-0 sm:w-[208px] lg:w-[240px]">
              <MovieCard movie={movie} />
            </div>
          ))}
        </HorizontalScroller>
      )}
    </section>
  );
}

type HomeProps = {
  featured?: MovieSummary[];
  nowShowing?: MovieSummary[];
  comingSoon?: MovieSummary[];
};

export function Home({
  featured = featuredMovies,
  nowShowing = nowShowingMovies,
  comingSoon = comingSoonMovies,
}: HomeProps = {}) {
  return (
    <div className="flex flex-col pb-12 lg:pb-16">
      <HeroCarousel movies={featured} />

      <Container className="mt-10 space-y-12 lg:mt-12 lg:space-y-14">
        <MovieShelf
          id="now-showing-heading"
          title="Now Showing"
          subtitle="Latest screenings in theaters"
          viewAllTo="/movies?status=now-showing"
          movies={nowShowing}
          emptyMessage="No movies are currently showing."
        />

        <MovieShelf
          id="coming-soon-heading"
          title="Coming Soon"
          subtitle="Arriving soon at CTS Cinema"
          viewAllTo="/movies?status=coming-soon"
          movies={comingSoon}
          emptyMessage="No upcoming movies are scheduled yet."
        />
      </Container>
    </div>
  );
}
