export const LANGUAGES = ['Vietnamese', 'English', 'Korean'] as const;
export type Language = (typeof LANGUAGES)[number];

const HANGUL = /[\uac00-\ud7af]/;
const ACCENTS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹáàãéèíìóòõúùý]/i;
/** Common words of people who type Vietnamese without accents. */
const UNACCENTED =
  /\b(phim|suat|rap|ve|gia|toi|mai|nay|khong|hong|chieu|xem|cho|minh|ban|hoat|j|vs|sg|hn)\b/i;
const ENGLISH =
  /\b(what|which|when|where|how|is|are|the|any|can|movies?|for|show|good|hello|hi|something)\b/i;

/** Undefined for a bare title, which reads the same in every language. */
export function languageOf(question: string): Language | undefined {
  // Asked to answer in another language than its own.
  if (/tiếng anh|in vietnamese/i.test(question)) return undefined;
  if (HANGUL.test(question)) return 'Korean';
  if (ACCENTS.test(question)) return 'Vietnamese';
  if (ENGLISH.test(question)) return 'English';
  return UNACCENTED.test(question) ? 'Vietnamese' : undefined;
}

/** Names keep their accents in every language, so they are taken out first. */
export function isWrittenIn(language: Language, text: string, names: string[]): boolean {
  const rest = names.reduce((left, name) => left.replaceAll(name, ''), text);
  // A bare list of titles belongs to no language.
  if (!/\p{L}{2}/u.test(rest)) return true;
  if (language === 'Korean') return HANGUL.test(rest);
  return ACCENTS.test(rest) === (language === 'Vietnamese');
}
