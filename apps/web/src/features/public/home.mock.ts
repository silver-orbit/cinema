// Temporary mock data shaped like the planned movies API until OpenAPI endpoints exist.

export type AgeRating = 'P' | 'K' | 'T13' | 'T16' | 'T18';

export type MovieStatus = 'now-showing' | 'coming-soon';

export type MovieSummary = {
  id: string;
  title: string;
  synopsis: string;
  genres: string[];
  ageRating: AgeRating;
  status: MovieStatus;
  durationMinutes: number;
  releaseYear: number;
  posterUrl: string;
  backdropUrl: string;
};

export const nowShowingMovies: MovieSummary[] = [
  {
    id: 'b1111111-1111-4111-8111-111111111101',
    title: 'Spider-Man: Brand New Day',
    synopsis:
      'A fresh start for Peter Parker. Protecting New York as Spider-Man in a world that no longer remembers him, Peter faces mounting pressure and an unseen foe threatening the entire city.',
    genres: ['Action', 'Sci-Fi', 'Drama'],
    ageRating: 'T13',
    status: 'now-showing',
    durationMinutes: 145,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/1g0dhYtq4irTY1GPXvft6k4YLjm.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/4tjxYg2AbOzzG9G1YuiT2NzYhlH.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111102',
    title: 'Kung Fu Panda 4',
    synopsis:
      'Po is tapped to become the Spiritual Leader of the Valley of Peace and must train a new Dragon Warrior while facing a shapeshifting sorceress who can summon past villains.',
    genres: ['Animation', 'Comedy', 'Action'],
    ageRating: 'P',
    status: 'now-showing',
    durationMinutes: 94,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/kDp1vUBnMpe8ak4rjgl3cLELqjU.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/3ffPx9jqg0yj9y1KWeagT7D20CB.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111103',
    title: 'The Wild Robot',
    synopsis:
      'Shipwrecked on an uninhabited island, a service robot named Roz learns to adapt to the harsh surroundings, gradually building bonds with the local wildlife and raising an orphaned gosling.',
    genres: ['Animation', 'Sci-Fi', 'Family'],
    ageRating: 'K',
    status: 'now-showing',
    durationMinutes: 102,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/wTnV3PCVW5O92JMrFvvrRcV39RU.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/p5ozvmdgsmbWe0H8Xk7Rc8SCwAB.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111104',
    title: 'Godzilla x Kong: The New Empire',
    synopsis:
      'The almighty Kong and the fearsome Godzilla unite against a colossal undiscovered threat hidden deep within our world, challenging their very existence—and our own.',
    genres: ['Action', 'Sci-Fi'],
    ageRating: 'T13',
    status: 'now-showing',
    durationMinutes: 115,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/1DTP1Ph4uzNO6ofRUm7eAimWoKD.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/gvLG3Fnznkxl4SmYfcK8gUuqxM8.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111105',
    title: 'Dune: Part Two',
    synopsis:
      'Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family, facing a choice between the love of his life and the fate of the universe.',
    genres: ['Sci-Fi', 'Action', 'Adventure'],
    ageRating: 'T16',
    status: 'now-showing',
    durationMinutes: 166,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/eZ239CUp1d6OryZEBPnO2n87gMG.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111106',
    title: 'Oppenheimer',
    synopsis:
      'The story of J. Robert Oppenheimer and his pivotal role in the development of the atomic bomb during World War II, and the moral reckoning that followed.',
    genres: ['Drama', 'History'],
    ageRating: 'T18',
    status: 'now-showing',
    durationMinutes: 180,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/kYWk8TW5TkpCWkB0mkUm72N0lb8.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111107',
    title: 'Spider-Man: Across the Spider-Verse',
    synopsis:
      'Miles Morales catapults across the Multiverse, encountering a team of Spider-People charged with protecting its very existence when a new threat emerges.',
    genres: ['Animation', 'Action', 'Adventure'],
    ageRating: 'K',
    status: 'now-showing',
    durationMinutes: 140,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/twsxsfao6ZOVvT8LfudH603MMi6.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111108',
    title: 'Avatar: The Way of Water',
    synopsis:
      'Jake Sully lives with his newfound family on Pandora until a familiar threat returns to finish what was previously started, forcing him to seek refuge with the ocean clans.',
    genres: ['Sci-Fi', 'Adventure', 'Action'],
    ageRating: 'T13',
    status: 'now-showing',
    durationMinutes: 192,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/t6HIqrRAclMCA60NsSmeqe9RmNV.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/k2SEn2ViMUKqZ2aeBNDK5D9yjZY.jpg',
  },
];

export const comingSoonMovies: MovieSummary[] = [
  {
    id: 'b1111111-1111-4111-8111-111111111109',
    title: 'Deadpool & Wolverine',
    synopsis:
      'A listless Wade Wilson toils away in civilian life until his homeworld faces an existential threat, forcing him to suit up alongside an even more reluctant Wolverine.',
    genres: ['Action', 'Comedy', 'Sci-Fi'],
    ageRating: 'T18',
    status: 'coming-soon',
    durationMinutes: 127,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/4tjxYg2AbOzzG9G1YuiT2NzYhlH.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111110',
    title: 'Spirited Away',
    synopsis:
      'During her family move to the suburbs, a sullen ten-year-old girl wanders into a world ruled by gods, witches, and spirits, where humans are changed into beasts.',
    genres: ['Animation', 'Fantasy', 'Family'],
    ageRating: 'P',
    status: 'coming-soon',
    durationMinutes: 125,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/p5ozvmdgsmbWe0H8Xk7Rc8SCwAB.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111111',
    title: 'The Super Mario Bros. Movie',
    synopsis:
      'Brooklyn plumbers Mario and Luigi are transported down a mysterious pipe into a magical new world, embarking on an epic quest across the Mushroom Kingdom.',
    genres: ['Animation', 'Adventure', 'Comedy'],
    ageRating: 'K',
    status: 'coming-soon',
    durationMinutes: 92,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/qNBAXBIQlnOThrVvA6mA2B5ggV6.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/3ffPx9jqg0yj9y1KWeagT7D20CB.jpg',
  },
  {
    id: 'b1111111-1111-4111-8111-111111111112',
    title: 'Barbie',
    synopsis:
      'Barbie and Ken are having the time of their lives in the colorful world of Barbie Land, until they get a chance to venture into the real world and discover its joys and perils.',
    genres: ['Comedy', 'Adventure'],
    ageRating: 'T13',
    status: 'coming-soon',
    durationMinutes: 114,
    releaseYear: 2026,
    posterUrl: 'https://image.tmdb.org/t/p/w500/iuFNMS8U5cb6xfzi51Dbkovj7vM.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/twsxsfao6ZOVvT8LfudH603MMi6.jpg',
  },
];

export const featuredMovies: MovieSummary[] = nowShowingMovies.slice(0, 6);
