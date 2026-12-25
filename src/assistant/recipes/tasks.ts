const VERB =
  /^(?:abr|lig|deslig|mand|envi|toc|toq|bot|coloc|poe|põe|pesquis|busc|procur|clic|cliq|apert|digit|aument|diminu|abaix|paus|fech|volt|rol|me\s+l|naveg|instal|baix|marc|cri|fal|diz|dig|avis|calcul|quanto|escrev|mostr|vai|vá|tir|faz|faç)/i;

/**
 * Splits "faz X, depois Y" into its tasks, so that each is done alone and
 * nothing depends on the model remembering the list. `understood` says whether
 * the code already knows how to do a piece by itself.
 */
export const splitTasks = (
  order: string,
  understood: (part: string) => boolean,
): string[] => {
  const byThen = order
    .split(
      /[\s,;.]+(?:e\s+)?(?:depois|em\s+seguida|a[ií]\s+depois)(?:\s+disso)?[\s,]+/i,
    )
    .map(part => part.trim())
    .filter(Boolean);
  const steps =
    byThen.length > 1 && byThen.every(part => VERB.test(part))
      ? byThen
      : [order];
  return steps.flatMap(step => {
    // "e" also joins names and sentences: only a list of known orders counts.
    const parts = step
      .split(/\s*,\s*(?:e\s+)?|\s+e\s+/i)
      .map(part => part.trim())
      .filter(Boolean);
    return parts.length > 1 && parts.every(understood) ? parts : [step];
  });
};
