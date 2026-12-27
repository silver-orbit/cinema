import type { MovieGenre } from '@repo/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { GENRE_LABELS } from './movie-genre-labels';

export const MAX_SHARE_DESCRIPTION_LENGTH = 160;

export type ShareableMovie = {
  slug: string;
  title: string;
  originalTitle?: string | null;
  synopsis: string | null;
  posterUrl: string | null;
  ageRating: string | null;
  durationMinutes: number | null;
  releaseDate: string;
  genres: readonly MovieGenre[];
};

export type RenderMovieSharePageInput = {
  movie: ShareableMovie;
  webUrl: string;
  shareUrl: string;
};

const SHARE_PAGE_CSS = `
*, *::before, *::after {
  box-sizing: border-box;
}
html {
  -webkit-text-size-adjust: 100%;
}
body {
  margin: 0;
  min-height: 100vh;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
  background-color: #090d16;
  color: #f8fafc;
  line-height: 1.6;
}
a {
  color: inherit;
  text-decoration: none;
}
.site-header {
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background-color: rgba(9, 13, 22, 0.92);
}
.header-inner {
  max-width: 1080px;
  margin: 0 auto;
  padding: 14px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.brand-link {
  font-size: 1.25rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #f43f5e;
}
.nav-link {
  font-size: 0.875rem;
  font-weight: 500;
  color: #cbd5e1;
}
.nav-link:hover,
.nav-link:focus-visible {
  color: #ffffff;
  text-decoration: underline;
}
.container {
  width: 100%;
  max-width: 1080px;
  margin: 0 auto;
  padding: 24px 16px 48px;
}
.movie-card {
  display: flex;
  flex-direction: column;
  gap: 24px;
  background-color: #111827;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  padding: 20px 16px;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.45);
}
.poster-frame {
  width: 100%;
  max-width: 220px;
  margin: 0 auto;
  aspect-ratio: 2 / 3;
  border-radius: 12px;
  overflow: hidden;
  background-color: #1e293b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  flex-shrink: 0;
}
.poster-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.poster-placeholder {
  width: 100%;
  height: 100%;
  min-height: 280px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  text-align: center;
  font-size: 0.875rem;
  font-weight: 600;
  color: #94a3b8;
}
.movie-details {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.title-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.movie-title {
  margin: 0;
  font-size: 1.625rem;
  line-height: 1.25;
  font-weight: 800;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
.original-title {
  margin: 0;
  font-size: 1rem;
  font-style: italic;
  color: #94a3b8;
  overflow-wrap: anywhere;
}
.meta-list {
  margin: 0;
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  font-size: 0.9375rem;
}
.meta-item {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
}
.meta-label {
  color: #94a3b8;
  font-weight: 500;
}
.meta-value {
  margin: 0;
  color: #f8fafc;
  overflow-wrap: anywhere;
}
.age-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  background-color: rgba(244, 63, 94, 0.18);
  border: 1px solid rgba(244, 63, 94, 0.45);
  color: #fda4af;
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1.4;
}
.genre-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.genre-tag {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  background-color: rgba(255, 255, 255, 0.08);
  color: #e2e8f0;
  font-size: 0.8125rem;
  font-weight: 500;
}
.synopsis-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.section-heading {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: #e2e8f0;
}
.synopsis-text {
  margin: 0;
  font-size: 0.9375rem;
  color: #cbd5e1;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 4px;
}
.cta-button,
.secondary-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  padding: 12px 24px;
  border-radius: 10px;
  font-size: 0.9375rem;
  font-weight: 700;
  text-align: center;
  width: 100%;
}
.cta-button {
  background-color: #e11d48;
  color: #ffffff;
}
.cta-button:hover,
.cta-button:focus-visible {
  background-color: #be123c;
}
.secondary-button {
  background-color: rgba(255, 255, 255, 0.08);
  color: #f1f5f9;
}
.secondary-button:hover,
.secondary-button:focus-visible {
  background-color: rgba(255, 255, 255, 0.14);
}
.not-found-container {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: calc(100vh - 64px);
}
.not-found-card {
  width: 100%;
  max-width: 520px;
  background-color: #111827;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  padding: 32px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.not-found-code {
  margin: 0;
  font-size: 0.875rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: #f43f5e;
}
.not-found-text {
  margin: 0;
  color: #94a3b8;
  font-size: 0.9375rem;
}
@media (min-width: 768px) {
  .header-inner {
    padding: 16px 24px;
  }
  .container {
    padding: 40px 24px 64px;
  }
  .movie-card {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    align-items: start;
    gap: 32px;
    padding: 32px;
  }
  .poster-frame {
    max-width: none;
    margin: 0;
  }
  .movie-title {
    font-size: 2.125rem;
  }
  .actions {
    flex-direction: row;
    flex-wrap: wrap;
  }
  .cta-button,
  .secondary-button {
    width: auto;
  }
  .not-found-card {
    padding: 44px 36px;
  }
}
@media (min-width: 1280px) {
  .header-inner {
    padding: 18px 32px;
  }
  .container {
    padding: 56px 32px 80px;
  }
  .movie-card {
    grid-template-columns: 280px minmax(0, 1fr);
    gap: 44px;
    padding: 40px;
  }
  .movie-title {
    font-size: 2.5rem;
  }
}
`;

export function sanitizeHttpUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

export function truncateMetaDescription(
  value: string,
  maxLength = MAX_SHARE_DESCRIPTION_LENGTH,
): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;

  const limit = Math.max(1, maxLength - 1);
  const slice = normalized.slice(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(limit * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s.,;:!?-]+$/, '')}…`;
}

function buildMetaDescription(movie: ShareableMovie): string {
  const synopsis = movie.synopsis?.replace(/\s+/g, ' ').trim();
  if (synopsis) {
    return truncateMetaDescription(synopsis);
  }
  return truncateMetaDescription(`Xem thông tin phim ${movie.title} và đặt vé trực tuyến tại CVA.`);
}

function formatVietnameseDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

function SiteHeader({ moviesListUrl }: { moviesListUrl: string }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <a className="brand-link" href={moviesListUrl}>
          CVA
        </a>
        <a className="nav-link" href={moviesListUrl}>
          Danh sách phim
        </a>
      </div>
    </header>
  );
}

function MovieShareDocument({ movie, webUrl, shareUrl }: RenderMovieSharePageInput) {
  const moviesListUrl = `${webUrl}/movies`;
  const bookingUrl = `${moviesListUrl}/${encodeURIComponent(movie.slug)}`;
  const safePosterUrl = sanitizeHttpUrl(movie.posterUrl);
  const metaDescription = buildMetaDescription(movie);
  const originalTitle = movie.originalTitle?.trim();
  const ageRatingText = movie.ageRating?.trim() || 'Chưa phân loại';
  const durationText =
    movie.durationMinutes != null ? `${movie.durationMinutes} phút` : 'Đang cập nhật';
  const releaseDateText = formatVietnameseDate(movie.releaseDate);
  const synopsisText = movie.synopsis?.trim() || 'Chưa có tóm tắt nội dung cho phim này.';

  return (
    <html lang="vi">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${movie.title} | CVA`}</title>
        <meta name="description" content={metaDescription} />
        <link rel="canonical" href={shareUrl} />
        <meta property="og:type" content="video.movie" />
        <meta property="og:title" content={movie.title} />
        <meta property="og:description" content={metaDescription} />
        {safePosterUrl ? <meta property="og:image" content={safePosterUrl} /> : null}
        <meta property="og:url" content={shareUrl} />
        <meta name="twitter:card" content={safePosterUrl ? 'summary_large_image' : 'summary'} />
        <style>{SHARE_PAGE_CSS}</style>
      </head>
      <body>
        <SiteHeader moviesListUrl={moviesListUrl} />
        <main className="container">
          <article className="movie-card">
            <div className="poster-frame">
              {safePosterUrl ? (
                <img
                  className="poster-img"
                  src={safePosterUrl}
                  alt={`Áp phích phim ${movie.title}`}
                  width={280}
                  height={420}
                />
              ) : (
                <div className="poster-placeholder" role="img" aria-label="Chưa có áp phích">
                  Chưa có áp phích
                </div>
              )}
            </div>

            <div className="movie-details">
              <div className="title-group">
                <h1 className="movie-title">{movie.title}</h1>
                {originalTitle && originalTitle !== movie.title ? (
                  <p className="original-title">{originalTitle}</p>
                ) : null}
              </div>

              <dl className="meta-list">
                <div className="meta-item">
                  <dt className="meta-label">Phân loại</dt>
                  <dd className="meta-value">
                    <span className="age-badge">{ageRatingText}</span>
                  </dd>
                </div>
                <div className="meta-item">
                  <dt className="meta-label">Thời lượng</dt>
                  <dd className="meta-value">{durationText}</dd>
                </div>
                <div className="meta-item">
                  <dt className="meta-label">Khởi chiếu</dt>
                  <dd className="meta-value">{releaseDateText}</dd>
                </div>
                <div className="meta-item">
                  <dt className="meta-label">Thể loại</dt>
                  <dd className="meta-value">
                    {movie.genres.length > 0 ? (
                      <span className="genre-list">
                        {movie.genres.map((genre) => (
                          <span className="genre-tag" key={genre}>
                            {GENRE_LABELS[genre]}
                          </span>
                        ))}
                      </span>
                    ) : (
                      'Đang cập nhật'
                    )}
                  </dd>
                </div>
              </dl>

              <section className="synopsis-section" aria-labelledby="synopsis-heading">
                <h2 id="synopsis-heading" className="section-heading">
                  Tóm tắt nội dung
                </h2>
                <p className="synopsis-text">{synopsisText}</p>
              </section>

              <div className="actions">
                <a className="cta-button" href={bookingUrl}>
                  Đặt vé
                </a>
                <a className="secondary-button" href={moviesListUrl}>
                  Xem danh sách phim
                </a>
              </div>
            </div>
          </article>
        </main>
      </body>
    </html>
  );
}

type NoticeDocumentProps = { webUrl: string; code: number; title: string; text: string };

function NoticeDocument({ webUrl, code, title, text }: NoticeDocumentProps) {
  const moviesListUrl = `${webUrl}/movies`;

  return (
    <html lang="vi">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{`${title} | CVA`}</title>
        <style>{SHARE_PAGE_CSS}</style>
      </head>
      <body>
        <SiteHeader moviesListUrl={moviesListUrl} />
        <main className="container not-found-container">
          <section className="not-found-card">
            <p className="not-found-code">{code}</p>
            <h1 className="movie-title">{title}</h1>
            <p className="not-found-text">{text}</p>
            <div className="actions">
              <a className="cta-button" href={moviesListUrl}>
                Xem danh sách phim
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}

export function renderMovieSharePage(input: RenderMovieSharePageInput): string {
  return `<!DOCTYPE html>${renderToStaticMarkup(<MovieShareDocument {...input} />)}`;
}

export function renderMovieNotFoundPage(webUrl: string): string {
  return renderNotice({
    webUrl,
    code: 404,
    title: 'Không tìm thấy phim',
    text: 'Phim bạn đang tìm không tồn tại hoặc hiện chưa được công bố.',
  });
}

const ERROR_NOTICES = {
  429: { title: 'Bạn thao tác quá nhanh', text: 'Vui lòng thử lại sau ít phút.' },
  500: { title: 'Đã có lỗi xảy ra', text: 'Vui lòng thử lại sau.' },
} as const;

export function renderMovieErrorPage(webUrl: string, code: keyof typeof ERROR_NOTICES): string {
  return renderNotice({ webUrl, code, ...ERROR_NOTICES[code] });
}

function renderNotice(props: NoticeDocumentProps): string {
  return `<!DOCTYPE html>${renderToStaticMarkup(<NoticeDocument {...props} />)}`;
}
