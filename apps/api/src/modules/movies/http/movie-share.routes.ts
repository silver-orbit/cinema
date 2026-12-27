import { createRateLimit, TooManyRequestsException, type RateLimitStore } from '@repo/backend';
import { Router, type ErrorRequestHandler, type Response } from 'express';
import helmet from 'helmet';
import { MovieException } from '../movies.errors';
import type { CatalogMoviesService } from '../services/catalog-movies.service';
import {
  renderMovieErrorPage,
  renderMovieNotFoundPage,
  renderMovieSharePage,
  sanitizeHttpUrl,
} from './movie-share-page';
import { movieSlugSchema } from './movies.dto';

export type MovieShareRoutesOptions = {
  webUrl: string;
  rateLimitStore?: RateLimitStore;
};

const SHARE_PAGE_CACHE_CONTROL = 'public, max-age=300';
const ERROR_CACHE_CONTROL = 'no-store';
// Vercel proxies visitors, so many of them can share one IP here.
const SHARE_PAGE_RATE_LIMIT_PER_MINUTE = 1200;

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

function sendErrorPage(
  req: Parameters<ReturnType<typeof helmet.contentSecurityPolicy>>[0],
  res: Response,
  status: number,
  html: string,
): Promise<void> {
  return applySharePageCsp(req, res, null).then(() => {
    res.status(status).setHeader('Cache-Control', ERROR_CACHE_CONTROL).type('html').send(html);
  });
}

// Never built from the request: the page is cached, and behind Vercel the host is the API's.
function buildShareUrl(webUrl: string, slug: string): string {
  return `${webUrl}/share/movies/${encodeURIComponent(slug)}`;
}

export function movieShareRoutes(
  movies: CatalogMoviesService,
  options: MovieShareRoutesOptions,
): Router {
  const router = Router();
  const notFoundPage = renderMovieNotFoundPage(options.webUrl);

  router.use(
    createRateLimit({
      name: 'movie-share',
      limit: SHARE_PAGE_RATE_LIMIT_PER_MINUTE,
      windowMs: 60_000,
      store: options.rateLimitStore,
    }),
  );

  router.get('/:slug', async (req, res, next) => {
    try {
      const slug = req.params.slug;
      if (slug !== slug.trim() || !movieSlugSchema.safeParse(slug).success) {
        await sendErrorPage(req, res, 404, notFoundPage);
        return;
      }

      const { movie } = await movies.get(slug);
      await applySharePageCsp(req, res, movie.posterUrl);
      const html = renderMovieSharePage({
        movie,
        webUrl: options.webUrl,
        shareUrl: buildShareUrl(options.webUrl, movie.slug),
      });

      res.status(200).setHeader('Cache-Control', SHARE_PAGE_CACHE_CONTROL).type('html').send(html);
    } catch (error) {
      if (error instanceof MovieException && error.code === 'MOVIE.NOT_FOUND') {
        await sendErrorPage(req, res, 404, notFoundPage);
        return;
      }
      next(error);
    }
  });

  router.use((async (error, req, res, _next) => {
    // Express throws URIError for a broken percent-encoding in the slug.
    if (error instanceof URIError) {
      await sendErrorPage(req, res, 404, notFoundPage);
      return;
    }
    if (error instanceof TooManyRequestsException) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
      await sendErrorPage(req, res, 429, renderMovieErrorPage(options.webUrl, 429));
      return;
    }
    req.log.error({ err: error }, 'unhandled error');
    await sendErrorPage(req, res, 500, renderMovieErrorPage(options.webUrl, 500));
  }) satisfies ErrorRequestHandler);

  return router;
}
