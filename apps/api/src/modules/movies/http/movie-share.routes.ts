import { createRateLimit, type RateLimitStore } from '@repo/backend';
import { Router, type Response } from 'express';
import helmet from 'helmet';
import { MovieException } from '../movies.errors';
import type { CatalogMoviesService } from '../services/catalog-movies.service';
import { renderMovieNotFoundPage, renderMovieSharePage, sanitizeHttpUrl } from './movie-share-page';
import { movieSlugSchema } from './movies.dto';

export type MovieShareRoutesOptions = {
  webUrl: string;
  rateLimitPerMinute?: number;
  rateLimitStore?: RateLimitStore;
};

const SHARE_PAGE_CACHE_CONTROL = 'public, max-age=300';
const NOT_FOUND_CACHE_CONTROL = 'no-store';
const SHARE_PAGE_RATE_LIMIT_PER_MINUTE = 60;

function applySharePageCsp(
  req: Parameters<ReturnType<typeof helmet.contentSecurityPolicy>>[0],
  res: Response,
  posterUrl: string | null,
): Promise<void> {
  const imgSrc = ["'self'", 'data:'];
  const safePosterUrl = sanitizeHttpUrl(posterUrl);
  if (safePosterUrl) {
    imgSrc.push(new URL(safePosterUrl).origin);
  }

  const csp = helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc,
      objectSrc: ["'none'"],
      scriptSrc: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
    },
  });

  return new Promise((resolve, reject) => {
    csp(req, res, (err) => (err ? reject(err) : resolve()));
  });
}

function sendNotFound(
  req: Parameters<ReturnType<typeof helmet.contentSecurityPolicy>>[0],
  res: Response,
  webUrl: string,
): Promise<void> {
  return applySharePageCsp(req, res, null).then(() => {
    res
      .status(404)
      .setHeader('Cache-Control', NOT_FOUND_CACHE_CONTROL)
      .type('html')
      .send(renderMovieNotFoundPage(webUrl));
  });
}

function buildShareUrl(
  req: { protocol: string; originalUrl: string; get(name: string): string | undefined },
  slug: string,
): string {
  const host = req.get('host');
  const path = req.originalUrl.split('?')[0] || `/share/movies/${encodeURIComponent(slug)}`;
  if (!host) return path;
  return `${req.protocol}://${host}${path}`;
}

export function movieShareRoutes(
  movies: CatalogMoviesService,
  options: MovieShareRoutesOptions,
): Router {
  const router = Router();
  const limit = options.rateLimitPerMinute ?? SHARE_PAGE_RATE_LIMIT_PER_MINUTE;

  router.use(
    createRateLimit({
      name: 'movie-share',
      limit,
      windowMs: 60_000,
      store: options.rateLimitStore,
    }),
  );

  router.get('/:slug', async (req, res, next) => {
    try {
      const slug = req.params.slug;
      if (slug !== slug.trim() || !movieSlugSchema.safeParse(slug).success) {
        await sendNotFound(req, res, options.webUrl);
        return;
      }

      const { movie } = await movies.get(slug);
      await applySharePageCsp(req, res, movie.posterUrl);
      const html = renderMovieSharePage({
        movie,
        webUrl: options.webUrl,
        shareUrl: buildShareUrl(req, movie.slug),
      });

      res.status(200).setHeader('Cache-Control', SHARE_PAGE_CACHE_CONTROL).type('html').send(html);
    } catch (error) {
      if (error instanceof MovieException && error.code === 'MOVIE.NOT_FOUND') {
        await sendNotFound(req, res, options.webUrl);
        return;
      }
      next(error);
    }
  });

  return router;
}
