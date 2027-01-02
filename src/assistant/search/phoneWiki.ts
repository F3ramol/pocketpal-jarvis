import {AssistantBridge} from '../native/AssistantBridge';

import type {WikiTools} from './wiki';

const tools: WikiTools = {
  search: AssistantBridge.wikiSearch,
  suggest: AssistantBridge.wikiSuggest,
  read: AssistantBridge.wikiRead,
};

/** The Wikipedia on the phone, when the person chose one that opens. */
export const phoneWiki = async (): Promise<WikiTools | undefined> => {
  const status = await AssistantBridge.wikiStatus().catch(() => null);
  return status?.ready ? tools : undefined;
};
