import {runInAction} from 'mobx';

import {chatSessionRepository} from '../../repositories/ChatSessionRepository';
import {chatSessionStore} from '../../store';
import {assistant, derivedText, user} from '../../utils/chat';
import type {MessageType} from '../../utils/types';
import {jarvisSettings} from '../settings/jarvisSettings';

import type {Exchange} from './agent';

const TITLE = 'Jarvis (voz)';
/** An older conversation is kept in the chat but no longer guides answers. */
const FRESH_MS = 24 * 60 * 60_000;
export const MAX_EXCHANGES = 10;
const KEPT_EXCHANGES = 6;

/**
 * Drops several old exchanges at a time: the engine reuses what it already
 * read only while the beginning stays the same.
 */
export const trimExchanges = (history: Exchange[]): Exchange[] =>
  history.length > MAX_EXCHANGES ? history.slice(-KEPT_EXCHANGES) : history;

/** The last things said, by voice or typed in the Jarvis chat. */
export const loadExchanges = async (): Promise<Exchange[]> => {
  await jarvisSettings.ready;
  if (!jarvisSettings.chatId) {
    return [];
  }
  const data = await chatSessionRepository.getSessionById(
    jarvisSettings.chatId,
  );
  const exchanges: Exchange[] = [];
  let asked: string | null = null;
  // The repository returns the newest first.
  const messages = (data?.messages ?? [])
    .slice(0, 2 * KEPT_EXCHANGES)
    .map(message => message.toMessageObject())
    .reverse();
  for (const message of messages) {
    if (Date.now() - (message.createdAt ?? 0) > FRESH_MS) {
      continue;
    }
    const text = derivedText(message);
    if (message.author.id === user.id) {
      asked = text;
    } else if (asked && text) {
      const action = message.metadata?.jarvisAction;
      exchanges.push({
        user: asked,
        answer: text,
        ...(typeof action === 'string' ? {action} : {}),
      });
      asked = null;
    }
  }
  return exchanges;
};

const createChat = async (): Promise<string> => {
  const settings = chatSessionStore.newChatCompletionSettings;
  const created = await chatSessionRepository.createSession(
    TITLE,
    [],
    settings,
  );
  runInAction(() => {
    // Shows it in the drawer now; the next start reads it from the database.
    chatSessionStore.sessions.push({
      id: created.id,
      title: TITLE,
      date: created.date,
      messages: [],
      completionSettings: settings,
      settingsSource: 'pal',
      pinned: false,
      messagesLoaded: false,
    });
  });
  jarvisSettings.setChatId(created.id);
  return created.id;
};

const save = async (
  chatId: string,
  message: MessageType.Text,
): Promise<boolean> => {
  if (chatSessionStore.sessions.some(session => session.id === chatId)) {
    await chatSessionStore.addMessageToSession(chatId, message);
    return true;
  }
  return !!(await chatSessionRepository.addMessageToSession(chatId, message));
};

/** Writes one exchange to the Jarvis chat, in PocketPal's own chat list. */
const write = async (exchange: Exchange): Promise<void> => {
  const now = Date.now();
  const messages: MessageType.Text[] = [
    {
      id: `jarvis-${now}-u`,
      author: user,
      type: 'text',
      text: exchange.user,
      createdAt: now - 1,
    },
    {
      id: `jarvis-${now}-a`,
      author: assistant,
      type: 'text',
      text: exchange.answer,
      createdAt: now,
      metadata: {
        copyable: true,
        ...(exchange.action ? {jarvisAction: exchange.action} : {}),
      },
    },
  ];
  let chatId = jarvisSettings.chatId;
  const known =
    chatId !== null &&
    (await chatSessionRepository.getSessionMetadataWithSettings(chatId));
  if (!chatId || !known) {
    chatId = await createChat();
  }
  for (const message of messages) {
    await save(chatId, message);
  }
};

let writing: Promise<void> = Promise.resolve();

/** In order and in the background: talking never waits for the database. */
export const saveExchange = (exchange: Exchange): Promise<void> => {
  writing = writing
    .then(() => write(exchange))
    .catch(error => console.warn('[jarvis] chat not saved:', error));
  return writing;
};

/** The next words start a new chat; the old one stays in the list. */
export const startNewChat = async (): Promise<void> => {
  await writing;
  jarvisSettings.setChatId(null);
};
