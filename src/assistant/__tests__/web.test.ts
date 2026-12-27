import {
  bestLines,
  inventedNumbers,
  isOverLimit,
  pageText,
  readSource,
  searchWeb,
} from '../search/web';

const {signal} = new AbortController();
const reply = (body: unknown) => ({
  ok: true,
  status: 200,
  headers: {get: () => null},
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

describe('searchWeb', () => {
  const fetchMock = jest.fn();
  const original = global.fetch;
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = original;
  });

  it('reads the snippets, where the answer mostly is', async () => {
    fetchMock.mockResolvedValueOnce(
      reply({
        results: {
          web: [
            {
              title: 'Peixes',
              url: 'https://p.example',
              description: 'Saiba tudo!',
              snippets: ['O alevino pesa 1 grama.'],
            },
          ],
        },
      }),
    );
    await expect(searchWeb('tilápia', signal)).resolves.toEqual([
      {
        title: 'Peixes',
        url: 'https://p.example',
        text: 'Saiba tudo!\nO alevino pesa 1 grama.',
      },
    ]);
  });

  it('falls back to Wikipedia, and fails only when both do', async () => {
    fetchMock.mockRejectedValueOnce(new Error('limit')).mockResolvedValueOnce(
      reply({
        query: {
          pages: {'7': {index: 1, title: 'Tilápia', extract: 'Um peixe.'}},
        },
      }),
    );
    await expect(searchWeb('tilápia', signal)).resolves.toEqual([
      {
        title: 'Tilápia',
        url: 'https://pt.wikipedia.org/wiki/Til%C3%A1pia',
        text: 'Um peixe.',
      },
    ]);
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(searchWeb('tilápia', signal)).rejects.toThrow('offline');
    expect(isOverLimit(new Error('request failed (429)'))).toBe(true);
    expect(isOverLimit(new Error('Network request failed'))).toBe(false);
  });

  it('opens only ordinary web addresses', async () => {
    fetchMock.mockResolvedValue(reply('<p>Oi</p>'));
    for (const url of [
      'http://a.com',
      'https://192.168.0.1/x',
      'https://localhost/',
    ]) {
      await readSource({title: '', url, text: 'resumo'}, signal);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(
      readSource({title: '', url: 'https://a.com/x', text: ''}, signal),
    ).resolves.toMatchObject({text: 'Oi'});
  });
});

describe('what the model gets to read', () => {
  it('takes the text out of a page', () => {
    expect(
      pageText(
        '<head><title>x</title></head><nav>Menu</nav><script>var a="<p>";</script><h1>Pre&ccedil;os</h1><p>Arroz &amp; feij&#227;o</p>',
      ),
    ).toBe('Pre&ccedil;os\nArroz & feijão');
  });

  it('keeps the lines about the question, with a price below its name', () => {
    const page = [
      ...Array.from({length: 40}, (_, i) => `Assunto qualquer número ${i}`),
      'Arroz tipo 1',
      'R$ 24,90',
      'Feijão preto',
    ].join('\n');
    expect(bestLines('preço do arroz', [page], 40)).toEqual([
      'Arroz tipo 1',
      'R$ 24,90',
    ]);
  });

  it('notices a number nobody wrote', () => {
    expect(inventedNumbers('Custa 24,90 reais.', 'R$ 24,90')).toEqual([]);
    expect(inventedNumbers('São 1500 pessoas.', '1.500 pessoas')).toEqual([]);
    expect(inventedNumbers('Pesa 40 gramas.', 'pesa 4 gramas')).toEqual(['40']);
  });
});
