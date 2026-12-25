const NUMBERS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6,
  sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13,
  quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17,
  dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40,
  cinquenta: 50, sessenta: 60,
}; // prettier-ignore

/** "25", "vinte" or "vinte e cinco". */
export const parseNumber = (words: string): number | null => {
  const plain = words.trim();
  if (/^\d+$/.test(plain)) {
    return Number(plain);
  }
  const parts = plain.split(/\s+e\s+/);
  const values = parts.map(part => NUMBERS[part]);
  if (values.length > 2 || values.some(value => value === undefined)) {
    return null;
  }
  return values.reduce<number>((sum, value) => sum + value!, 0);
};
