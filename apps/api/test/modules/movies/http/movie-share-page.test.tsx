import { describe, expect, it } from 'vitest';
import {
  MAX_SHARE_DESCRIPTION_LENGTH,
  renderMovieNotFoundPage,
  renderMovieSharePage,
  type ShareableMovie,
} from '@/modules/movies/http/movie-share-page';

function sampleMovie(overrides: Partial<ShareableMovie> = {}): ShareableMovie {
  return {
    slug: 'mai-2024',
    title: 'Mai',
    originalTitle: 'Mai: A New Day',
    synopsis: 'Câu chuyện về Mai, một người phụ nữ đối diện quá khứ và tìm kiếm hạnh phúc.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/mai.jpg',
    ageRating: 'T18',
    durationMinutes: 131,
    releaseDate: '2024-02-10',
    genres: ['Drama', 'Romance'],
    ...overrides,
  };
}

function readMetaContent(html: string, attrName: 'name' | 'property', attrValue: string): string {
  const pattern = new RegExp(`<meta\\s+${attrName}="${attrValue}"\\s+content="([^"]*)"\\s*/?>`);
  const match = pattern.exec(html);
  if (!match) {
    throw new Error(`Missing meta tag ${attrName}="${attrValue}"`);
  }
  return match[1]!;
}

describe('renderMovieSharePage', () => {
  it('renders a Vietnamese HTML document with Open Graph tags, movie details and booking CTA', () => {
    const html = renderMovieSharePage({
      movie: sampleMovie(),
      webUrl: 'https://web.cinema.example',
      shareUrl: 'https://web.cinema.example/share/movies/mai-2024',
    });

    expect(html.startsWith('<!DOCTYPE html><html lang="vi">')).toBe(true);
    expect(html).toContain('<title>Mai | CVA</title>');
    expect(html).toMatch(
      /<link\s+rel="canonical"\s+href="https:\/\/web\.cinema\.example\/share\/movies\/mai-2024"\s*\/?>/,
    );
    expect(readMetaContent(html, 'name', 'description')).toBe(
      'Câu chuyện về Mai, một người phụ nữ đối diện quá khứ và tìm kiếm hạnh phúc.',
    );
    expect(readMetaContent(html, 'property', 'og:type')).toBe('video.movie');
    expect(readMetaContent(html, 'property', 'og:title')).toBe('Mai');
    expect(readMetaContent(html, 'property', 'og:description')).toBe(
      'Câu chuyện về Mai, một người phụ nữ đối diện quá khứ và tìm kiếm hạnh phúc.',
    );
    expect(readMetaContent(html, 'property', 'og:image')).toBe(
      'https://image.tmdb.org/t/p/w500/mai.jpg',
    );
    expect(readMetaContent(html, 'property', 'og:url')).toBe(
      'https://web.cinema.example/share/movies/mai-2024',
    );
    expect(readMetaContent(html, 'name', 'twitter:card')).toBe('summary_large_image');

    expect(html).toContain('src="https://image.tmdb.org/t/p/w500/mai.jpg"');
    expect(html).toContain('alt="Áp phích phim Mai"');
    expect(html).toContain('<h1 class="movie-title">Mai</h1>');
    expect(html).toContain('<p class="original-title">Mai: A New Day</p>');
    expect(html).toContain('T18');
    expect(html).toContain('131 phút');
    expect(html).toContain('10/02/2024');
    expect(html).toContain('Chính kịch');
    expect(html).toContain('Lãng mạn');
    expect(html).toContain(
      'Câu chuyện về Mai, một người phụ nữ đối diện quá khứ và tìm kiếm hạnh phúc.',
    );
    expect(html).toContain(
      '<a class="cta-button" href="https://web.cinema.example/movies/mai-2024">Đặt vé</a>',
    );
    expect(html).toContain('@media (min-width: 768px)');
    expect(html).toContain('@media (min-width: 1280px)');
    expect(html).not.toContain('<script');
  });

  it('handles missing poster, synopsis and optional metadata gracefully', () => {
    const html = renderMovieSharePage({
      movie: sampleMovie({
        originalTitle: null,
        posterUrl: null,
        synopsis: null,
        ageRating: null,
        durationMinutes: null,
        genres: [],
      }),
      webUrl: 'https://web.cinema.example',
      shareUrl: 'https://web.cinema.example/share/movies/mai-2024',
    });

    expect(html).not.toContain('property="og:image"');
    expect(readMetaContent(html, 'name', 'twitter:card')).toBe('summary');
    expect(html).not.toContain('<img');
    expect(html).toContain('Chưa có áp phích');
    expect(html).toContain('Chưa phân loại');
    expect(html).toContain('Đang cập nhật');
    expect(html).toContain('Chưa có tóm tắt nội dung cho phim này.');
    expect(readMetaContent(html, 'name', 'description')).toBe(
      'Xem thông tin phim Mai và đặt vé trực tuyến tại CVA.',
    );
    expect(readMetaContent(html, 'property', 'og:description')).toBe(
      'Xem thông tin phim Mai và đặt vé trực tuyến tại CVA.',
    );
  });

  it('drops non-HTTP poster URLs instead of emitting unsafe image sources', () => {
    const html = renderMovieSharePage({
      movie: sampleMovie({ posterUrl: 'javascript:alert(1)' }),
      webUrl: 'https://web.cinema.example',
      shareUrl: 'https://web.cinema.example/share/movies/mai-2024',
    });

    expect(html).not.toContain('javascript:alert(1)');
    expect(html).not.toContain('property="og:image"');
    expect(html).not.toContain('<img');
    expect(html).toContain('Chưa có áp phích');
  });

  it('escapes <script> tags and double quotes in both meta attributes and body content', () => {
    const html = renderMovieSharePage({
      movie: sampleMovie({
        title: 'Phim "Bí Mật" <script>alert("title")</script>',
        synopsis: 'Tóm tắt "đặc biệt" có <script>alert("body")</script> bên trong.',
      }),
      webUrl: 'https://web.cinema.example',
      shareUrl: 'https://web.cinema.example/share/movies/mai-2024',
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('</script>');

    expect(readMetaContent(html, 'property', 'og:title')).toBe(
      'Phim &quot;Bí Mật&quot; &lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;',
    );
    expect(readMetaContent(html, 'name', 'description')).toBe(
      'Tóm tắt &quot;đặc biệt&quot; có &lt;script&gt;alert(&quot;body&quot;)&lt;/script&gt; bên trong.',
    );
    expect(readMetaContent(html, 'property', 'og:description')).toBe(
      'Tóm tắt &quot;đặc biệt&quot; có &lt;script&gt;alert(&quot;body&quot;)&lt;/script&gt; bên trong.',
    );
    expect(html).toContain(
      '<h1 class="movie-title">Phim &quot;Bí Mật&quot; &lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;</h1>',
    );
    expect(html).toContain(
      '<p class="synopsis-text">Tóm tắt &quot;đặc biệt&quot; có &lt;script&gt;alert(&quot;body&quot;)&lt;/script&gt; bên trong.</p>',
    );
  });

  it('truncates long synopsis in description meta tags while keeping full text in the body', () => {
    const longSynopsis =
      'Trên hành tinh sa mạc Arrakis đầy khắc nghiệt, Paul Atreides cùng người Fremen bước vào cuộc chiến sinh tồn chống lại những thế lực thống trị thiên hà để bảo vệ tương lai của dân tộc và lời tiên tri cổ xưa.';

    expect(longSynopsis.length).toBeGreaterThan(MAX_SHARE_DESCRIPTION_LENGTH);

    const html = renderMovieSharePage({
      movie: sampleMovie({ synopsis: longSynopsis }),
      webUrl: 'https://web.cinema.example',
      shareUrl: 'https://web.cinema.example/share/movies/mai-2024',
    });

    const metaDesc = readMetaContent(html, 'name', 'description');
    const ogDesc = readMetaContent(html, 'property', 'og:description');

    expect(metaDesc).toBe(ogDesc);
    expect(metaDesc.length).toBeLessThanOrEqual(MAX_SHARE_DESCRIPTION_LENGTH);
    expect(metaDesc.endsWith('…')).toBe(true);
    expect(html).toContain(`<p class="synopsis-text">${longSynopsis}</p>`);
  });
});

describe('renderMovieNotFoundPage', () => {
  it('renders a Vietnamese 404 HTML page linking back to the movie catalog', () => {
    const html = renderMovieNotFoundPage('https://web.cinema.example');

    expect(html.startsWith('<!DOCTYPE html><html lang="vi">')).toBe(true);
    expect(html).toContain('<title>Không tìm thấy phim | CVA</title>');
    expect(html).toMatch(/<meta\s+name="robots"\s+content="noindex"\s*\/?>/);
    expect(html).toContain('Không tìm thấy phim');
    expect(html).toContain(
      '<a class="cta-button" href="https://web.cinema.example/movies">Xem danh sách phim</a>',
    );
  });
});
