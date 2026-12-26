import { describe, expect, it } from 'vitest';
import { matchInitials, matchName } from '@/tools/match-name';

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
