import {normalize} from './text';

/**
 * What is known about the person, one fact per line, as they would write it:
 * "mãe: Maria Souza", "música: Spotify", "moro em Campinas".
 */

const MAX_FACTS = 40;
const MAX_CHARS = 160;
/** Up to here all of it goes along; past it, only what has to do with it. */
const SHOWN_CHARS = 400;

export const factsOf = (profile: string): string[] =>
  profile
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS))
    .filter(Boolean);

const OWN = /^(?:(?:à|às|ao|aos|a|o)\s+)?(?:minha|meu)\s+/i;

const nameOf = (words: string): string => normalize(words.replace(OWN, ''));

/** "minha mãe é a Maria" as "mãe: Maria"; anything else as it was said. */
const tidyFact = (text: string): string => {
  const [, who, name] =
    /^(?:o nome d[aeo] )?(?:(?:a|o) )?(?:minha|meu) ([\p{L} ]{2,30}?) (?:é|eh|se chama|chama) (?:(?:a|o) )?(.+)$/iu.exec(
      text.trim(),
    ) ?? [];
  return who && name ? `${who}: ${name.replace(/[.!]+$/, '')}` : text.trim();
};

/** Where to keep it only; both places are shown to the model. */
export const isAboutPerson = (text: string): boolean =>
  /^(?:(?:que )?(?:(?:a|o) )?(?:minha|meu|eu|moro|gosto|prefiro|trabalho|estudo|sou|me chamo)|o nome d[aeo] (?:minha|meu))\b/i.test(
    text.trim(),
  );

const keyOf = (fact: string): string | null => {
  const [, key] = /^([^:]{2,30}):\s*\S/.exec(fact) ?? [];
  return key ? nameOf(key) : null;
};

/** A new value takes the place of the old one: a person moves, a phone too. */
export const withFact = (profile: string, text: string): string => {
  const fact = tidyFact(text.replace(/^que /i, ''));
  const key = keyOf(fact);
  return factsOf(
    [
      ...factsOf(profile).filter(known =>
        key ? keyOf(known) !== key : normalize(known) !== normalize(fact),
      ),
      fact,
    ].join('\n'),
  )
    .slice(-MAX_FACTS)
    .join('\n');
};

export const renderProfile = (
  profile: string,
  about: string,
  whole = SHOWN_CHARS,
): string => {
  const facts = factsOf(profile);
  const words = new Set(
    normalize(about)
      .split(' ')
      .filter(word => word.length > 2),
  );
  const shown =
    facts.join('\n').length <= whole
      ? facts
      : facts.filter(fact =>
          normalize(fact)
            .split(' ')
            .some(word => words.has(word)),
        );
  return shown.length > 0 ? `Sobre a pessoa: ${shown.join('; ')}` : '';
};
