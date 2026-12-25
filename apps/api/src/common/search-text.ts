/** Lets staff type a Vietnamese name without accents: "nguyen an" finds "Nguyễn Ân". */
export function foldText(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd');
}

/** `foldText` for a trusted column name, so Postgres can search before it paginates. */
export function foldTextSql(column: string) {
  return `lower(translate(regexp_replace(normalize(${column}, NFD), '[\\u0300-\\u036f]', '', 'g'), 'Đđ', 'dd'))`;
}
