import {jarvisSettings} from '../settings/jarvisSettings';

import {parseRecipeBook, recipeBook, applyDownloadedRecipes} from './recipes';

const SOURCE =
  'https://raw.githubusercontent.com/F3ramol/pocketpal-jarvis/main/src/assistant/recipes/receitas.json';

/** Only when the person asks. Returns whether something new came. */
export const updateRecipes = async (): Promise<boolean> => {
  if (jarvisSettings.offline) {
    throw new Error('Desligue o modo offline para buscar.');
  }
  const response = await fetch(`${SOURCE}?t=${Date.now()}`);
  if (!response.ok) {
    throw new Error(`O GitHub respondeu ${response.status}.`);
  }
  const json = await response.text();
  const before = recipeBook().versao;
  parseRecipeBook(JSON.parse(json));
  jarvisSettings.setRecipesJson(json);
  applyDownloadedRecipes(json);
  return recipeBook().versao > before;
};
