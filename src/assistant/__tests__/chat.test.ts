import {chatSessionRepository} from '../../repositories/ChatSessionRepository';
import {assistant, user} from '../../utils/chat';
import {loadExchanges, saveExchange, trimExchanges} from '../session/chat';
import {jarvisSettings} from '../settings/jarvisSettings';

jest.mock('../../repositories/ChatSessionRepository', () => ({
  chatSessionRepository: {
    getSessionById: jest.fn(),
    getSessionMetadataWithSettings: jest.fn(),
    createSession: jest.fn(async () => ({id: 'new', date: 'd'})),
    addMessageToSession: jest.fn(async () => ({id: 'm'})),
  },
}));

const repository = jest.mocked(chatSessionRepository);
const said = (author: object, text: string, createdAt = Date.now()) => ({
  toMessageObject: () => ({author, text, type: 'text', createdAt}),
});

describe('Jarvis chat', () => {
  it('reads the last exchanges, oldest first, and skips old days', async () => {
    jarvisSettings.setChatId('c');
    repository.getSessionById.mockResolvedValueOnce({
      messages: [
        said(assistant, 'Dá 40.'),
        said(user, 'e vezes dois?'),
        said(assistant, 'Dá 20.'),
        said(user, 'quanto é 10 + 10'),
        said(assistant, 'velho', 1),
        said(user, 'velho', 1),
      ],
    } as never);
    await expect(loadExchanges()).resolves.toEqual([
      {user: 'quanto é 10 + 10', answer: 'Dá 20.'},
      {user: 'e vezes dois?', answer: 'Dá 40.'},
    ]);
  });

  it('starts another chat when the person deleted it', async () => {
    jarvisSettings.setChatId('deleted');
    repository.getSessionMetadataWithSettings.mockResolvedValueOnce(null);
    await saveExchange({user: 'oi', answer: 'Oi!'});
    expect(repository.createSession).toHaveBeenCalledTimes(1);
    expect(jarvisSettings.chatId).toBe('new');
  });

  it('drops old exchanges in blocks', () => {
    const many = Array.from({length: 11}, (_, i) => ({
      user: `${i}`,
      answer: '',
    }));
    expect(trimExchanges(many.slice(0, 10))).toHaveLength(10);
    expect(trimExchanges(many)).toHaveLength(6);
  });
});
