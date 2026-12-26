/**
 * Splits "liga a lanterna e abre a câmera" into its commands when the code
 * already knows how to do every one, so that the model is not needed at all.
 * Any other order goes whole to the model, which makes its own list.
 */
export const splitTasks = (
  order: string,
  understood: (part: string) => boolean,
): string[] => {
  const parts = order
    .split(
      /[\s,;.]+(?:e\s+)?(?:depois|em\s+seguida|a[ií]\s+depois)(?:\s+disso)?[\s,]+|\s*,\s*(?:e\s+)?|\s+e\s+/i,
    )
    .map(part => part.trim())
    .filter(Boolean);
  // "e" also joins names and sentences: only a list of known orders counts.
  return parts.length > 1 && parts.every(understood) ? parts : [order];
};
