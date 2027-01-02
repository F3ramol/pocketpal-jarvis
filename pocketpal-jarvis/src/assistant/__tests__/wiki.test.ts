import {findArticles, keyWords, lookUp, readArticle} from '../search/wiki';
import type {WikiHit, WikiTools} from '../search/wiki';

const hit = (title: string, snippet = ''): WikiHit => ({
  title,
  path: `A/${title.replace(/ /g, '_')}`,
  snippet,
});

const ARTICLES: Record<string, string> = {
  'A/Santos_Dumont':
    'Alberto Santos-Dumont foi um aeronauta, esportista e inventor brasileiro.\n' +
    'Nasceu em Palmira, Minas Gerais, em 20 de julho de 1873.\n' +
    '## Voo\n' +
    'Em 23 de outubro de 1906 voou com o 14-bis no campo de Bagatelle, em Paris.\n' +
    'O voo foi visto por uma multidão.\n' +
    '## Morte\n' +
    'Morreu no Guarujá em 23 de julho de 1932.',
  'A/14-bis':
    'O 14-bis foi um avião projetado por Santos-Dumont.\n' +
    'Tinha asas em forma de caixa.',
  'A/Aviação':
    'Aviação é o conjunto de atividades ligadas ao voo de aeronaves.\n' +
    'A aviação civil transporta pessoas.',
};

const wiki = (over: Partial<WikiTools> = {}): WikiTools => ({
  search: jest.fn(async (words: string) =>
    /quando/.test(words)
      ? [hit('Aviação'), hit('14-bis'), hit('Santos Dumont')]
      : [hit('14-bis', 'avião de Santos-Dumont'), hit('Santos Dumont')],
  ),
  suggest: jest.fn(async () => [hit('Santos Dumont'), hit('Santos')]),
  read: jest.fn(async (path: string) => {
    const key = path.startsWith('A/') ? path : `A/${path.replace(/ /g, '_')}`;
    const text = ARTICLES[key];
    return text ? {title: key.slice(2).replace(/_/g, ' '), text} : null;
  }),
  ...over,
});

describe('offline Wikipedia', () => {
  it('keeps only the words that carry the question', () => {
    expect(keyWords('Quando foi que o Santos Dumont voou com o 14-bis?')).toBe(
      'Santos Dumont voou 14-bis',
    );
  });

  it('searches with the whole question and with its words, together', async () => {
    const tools = wiki();
    await findArticles('quando o Santos Dumont voou', tools);
    expect(tools.search).toHaveBeenCalledWith('quando o Santos Dumont voou', 8);
    expect(tools.search).toHaveBeenCalledWith('Santos Dumont voou', 8);
    expect(tools.suggest).toHaveBeenCalledWith('Santos Dumont voou', 8);
  });

  it('puts first the article the question names', async () => {
    const found = await findArticles('quando o Santos Dumont voou', wiki());
    expect(found[0]!.title).toBe('Santos Dumont');
  });

  it('gives the opening and the lines that answer, from the best articles', async () => {
    const text = await lookUp('quando o Santos Dumont voou', wiki());
    expect(text).toContain('[Santos Dumont]');
    expect(text).toContain('inventor brasileiro');
    expect(text).toContain('23 de outubro de 1906');
    // Headings are for finding the way, not for reading out.
    expect(text).not.toContain('## ');
  });

  it('says so when nothing was found, and what to try', async () => {
    const empty = async () => [] as WikiHit[];
    const text = await lookUp(
      'xyzzy',
      wiki({search: jest.fn(empty), suggest: jest.fn(empty)}),
    );
    expect(text).toMatch(/não achou nada/);
    expect(text).toMatch(/outras palavras/);
  });

  it('survives a search that fails', async () => {
    const text = await lookUp(
      'Santos Dumont',
      wiki({
        search: jest.fn(async () => {
          throw new Error('sem índice');
        }),
      }),
    );
    expect(text).toContain('[Santos Dumont]');
  });

  it('reads one article, the part about the topic', async () => {
    const text = await readArticle('Santos Dumont', 'morte', wiki());
    expect(text).toContain('Artigo [Santos Dumont]');
    expect(text).toContain('Guarujá');
  });

  it('finds the article when the title is not exact', async () => {
    const tools = wiki({
      read: jest.fn(async (path: string) =>
        path === 'A/Santos_Dumont'
          ? {title: 'Santos Dumont', text: ARTICLES['A/Santos_Dumont']!}
          : null,
      ),
    });
    const text = await readArticle('santos dumont inventor', '', tools);
    expect(text).toContain('Artigo [Santos Dumont]');
  });
});
