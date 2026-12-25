import {AssistantBridge, type Contact} from '../native/AssistantBridge';
import {normalize, phonetic, similarity} from '../core/text';

const TTL_MS = 5 * 60_000;
const GOOD_MATCH = 0.8;
let cache: {at: number; contacts: Contact[]} | null = null;

const allContacts = async (): Promise<Contact[]> => {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    cache = {at: Date.now(), contacts: await AssistantBridge.listContacts()};
  }
  return cache.contacts;
};

export const _resetContactsForTests = (): void => {
  cache = null;
};

const score = (wanted: string, name: string): number => {
  const a = normalize(wanted);
  const b = normalize(name);
  if (!a || !b) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  if (` ${b} `.startsWith(` ${a} `)) {
    return 0.94;
  }
  if (` ${b} `.includes(` ${a} `)) {
    return 0.9;
  }
  const spoken = phonetic(wanted);
  const count = a.split(' ').length;
  const start = b.split(' ').slice(0, count).join(' ');
  return Math.max(
    0.95 * similarity(spoken, phonetic(name)),
    0.92 * similarity(spoken, phonetic(start)),
  );
};

/**
 * The contact someone means: one, several that fit equally well, or none.
 * Names stay on the phone.
 */
export const findContact = async (wanted: string): Promise<Contact[]> => {
  const name = wanted
    .trim()
    .replace(/^(?:(?:a|o|à|ao)\s+)?(?:minha\s+|meu\s+)?/i, '');
  const ranked = (await allContacts())
    .map(contact => ({contact, score: score(name, contact.name)}))
    .filter(entry => entry.score >= GOOD_MATCH)
    .sort((a, b) => b.score - a.score);
  const best = ranked[0]?.score ?? 0;
  const people = new Map<string, Contact>();
  for (const entry of ranked) {
    if (entry.score >= best - 0.02) {
      const key = normalize(entry.contact.name);
      people.set(key, people.get(key) ?? entry.contact);
    }
  }
  return [...people.values()];
};

/** Country code and number, digits only; null when the area code is missing. */
export const internationalNumber = (number: string): string | null => {
  const digits = number.replace(/\D/g, '');
  if (number.trim().startsWith('+')) {
    return digits;
  }
  const local = digits.replace(/^0+/, '');
  if (local.length === 10 || local.length === 11) {
    return `55${local}`;
  }
  return /^55\d{10,11}$/.test(local) ? local : null;
};
