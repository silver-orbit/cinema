import { describe, expect, it } from 'vitest';
import { matchCinemas } from '@/tools/find-cinemas.tool';
import { matchInitials, matchName } from '@/tools/match-name';
import { CINEMAS } from '../../evals/fixtures/cinemas';

const titles = [
  'Interstellar',
  'Inception',
  'Mai',
  'Top Gun: Maverick',
  'Dune',
  'Dune: Part Two',
  'The Matrix',
  'Đào, Phở và Piano',
];
const cities = ['TP. Hồ Chí Minh', 'Đà Nẵng', 'Hà Nội'];
const matchTitle = (name: string) => matchName(titles, name, (title) => [title]);
const matchCity = (name: string) => matchName(cities, name, (city) => [city]);

describe('matchName', () => {
  it('finds every part of a film series', () => {
    expect(matchTitle('dune')).toEqual(['Dune', 'Dune: Part Two']);
    expect(matchTitle('The Dune')).toEqual(['Dune', 'Dune: Part Two']);
  });

  it('prefers whole words at the start over letters inside a title', () => {
    expect(matchTitle('mai')).toEqual(['Mai']);
  });

  it.each([
    ['dao pho', 'Đào, Phở và Piano'],
    ['matrix', 'The Matrix'],
    ['interstelar', 'Interstellar'],
    ['INTER STELLAR', 'Interstellar'],
    ['inceptoin', 'Inception'],
  ])('finds %s', (name, title) => {
    expect(matchTitle(name)).toEqual([title]);
  });

  it.each([
    ['ho chi minh', 'TP. Hồ Chí Minh'],
    ['danang', 'Đà Nẵng'],
    ['ha noi', 'Hà Nội'],
  ])('finds the city %s', (name, city) => {
    expect(matchCity(name)).toEqual([city]);
  });

  it.each(['xyz', 'Titanic', '', '!!'])('does not guess for %j', (name) => {
    expect(matchTitle(name)).toEqual([]);
  });
});

describe('matchInitials', () => {
  const byInitials = (name: string) => matchInitials(cities, name, (city) => [city]);

  it.each([
    ['HCM', 'TP. Hồ Chí Minh'],
    ['tphcm', 'TP. Hồ Chí Minh'],
    ['TP.HCM', 'TP. Hồ Chí Minh'],
    ['hn', 'Hà Nội'],
    ['ĐN', 'Đà Nẵng'],
  ])('reads %s as a city', (name, city) => {
    expect(byInitials(name)).toEqual([city]);
  });

  it.each(['Huế', 'n', 'ha noi', ''])('does not take %j for initials', (name) => {
    expect(byInitials(name)).toEqual([]);
  });
});

describe('matchCinemas', () => {
  it.each([
    ['SG', 'Cinova Sài Gòn'],
    ['Cinova SG', 'Cinova Sài Gòn'],
    ['rạp sg', 'Cinova Sài Gòn'],
    ['S G', 'Cinova Sài Gòn'],
    ['TP.HCM', 'Cinova Sài Gòn'],
    ['Hồ Chí Minh City', 'Cinova Sài Gòn'],
    ['Cinova Hà Nội', 'Cinova Hà Nội'],
    ['hoan kiem', 'Cinova Hà Nội'],
    ['thành phố Đà Nẵng', 'Cinova Đà Nẵng'],
  ])('finds the one cinema for %s', (place, name) => {
    const found = matchCinemas(Object.values(CINEMAS), place);
    expect(found.map((cinema) => cinema.name)).toEqual([name]);
  });

  it('finds none in another city, and all when only the chain is named', () => {
    expect(matchCinemas(Object.values(CINEMAS), 'Cần Thơ')).toEqual([]);
    expect(matchCinemas(Object.values(CINEMAS), 'rạp Cinova')).toHaveLength(3);
  });
});
