import {parseFastCommand, parseNextStep} from '../core/commands';
import {parseNumber} from '../core/number';
import {parseYesNo, riskOf} from '../core/sensitive';
import {findApp} from '../core/text';
import {
  buildVocabulary,
  buildWhisperPrompt,
  correctTranscript,
  isHallucination,
} from '../core/vocabulary';

const apps = [
  {packageName: 'com.whatsapp', label: 'WhatsApp'},
  {packageName: 'com.google.android.youtube', label: 'YouTube'},
  {packageName: 'com.android.settings', label: 'Configurações'},
  {packageName: 'com.spotify.music', label: 'Spotify'},
  {packageName: 'org.mozilla.firefox', label: 'Firefox'},
  {packageName: 'com.google.android.gm', label: 'Gmail'},
  {packageName: 'br.com.maisbarato', label: 'Pão e Cia'},
];

describe('app names spoken in Portuguese', () => {
  it.each([
    ['WhatsApp', 'com.whatsapp'],
    ['uatizap', 'com.whatsapp'],
    ['zap', 'com.whatsapp'],
    ['iutube', 'com.google.android.youtube'],
    ['you tube', 'com.google.android.youtube'],
    ['ajustes', 'com.android.settings'],
    ['spotifai', 'com.spotify.music'],
    ['faierfox', 'org.mozilla.firefox'],
    ['email', 'com.google.android.gm'],
  ])('%s', (spoken, packageName) => {
    expect(findApp(spoken, apps)?.packageName).toBe(packageName);
  });

  it('does not guess an app that is not there', () => {
    expect(findApp('Duolingo', apps)).toBeNull();
  });
});

describe('transcripts', () => {
  const vocabulary = buildVocabulary(['PocketPal']);

  it('restores the spelling of foreign names only', () => {
    expect(
      correctTranscript('Abra o uatizap e mande a mensagem', vocabulary),
    ).toBe('Abra o WhatsApp e mande a mensagem');
    const plain = 'Quero saber qual é a previsão do tempo para amanhã de tarde';
    expect(correctTranscript(plain, vocabulary)).toBe(plain);
  });

  it('puts the words of the person first and stays within the prompt', () => {
    const many = Array.from({length: 200}, (_, i) => `Aplicativo ${i}`);
    const prompt = buildWhisperPrompt(['PocketPal', 'Obsidian'], many);
    expect(prompt).toMatch(/^PocketPal, Obsidian\. Uso Aplicativo 0, /);
    expect(prompt.length).toBeLessThanOrEqual(420);
  });

  it('drops what Whisper invents on silence', () => {
    expect(isHallucination('Legendas pela comunidade Amara.org')).toBe(true);
    expect(isHallucination(' ... ')).toBe(true);
    // On noise it may repeat what it was given to read.
    expect(isHallucination('Eu uso WhatsApp, YouTube e Spotify.')).toBe(true);
    expect(isHallucination('Abre o WhatsApp.')).toBe(false);
    expect(isHallucination('Obrigado')).toBe(false);
  });
});

describe('fast commands', () => {
  const now = new Date(2026, 0, 5, 14, 7);
  const act = (text: string) => {
    const command = parseFastCommand(text, apps, now);
    return command?.kind === 'act' ? command : null;
  };

  it.each([
    ['Jarvis, abre o YouTube.', {acao: 'abrir_app', app: 'com.google.android.youtube'}],
    ['abra o Pão e Cia', {acao: 'abrir_app', app: 'br.com.maisbarato'}],
    ['Abra github.com', {acao: 'abrir_site', url: 'github.com'}],
    ['liga a lanterna', {acao: 'sistema', comando: 'lanterna_ligar'}],
    ['coloca um timer de cinco minutos', {acao: 'sistema', comando: 'timer', valor: '300'}],
    ['me acorda às 7 e meia', {acao: 'sistema', comando: 'alarme', valor: '07:30'}],
    ['clica em Entrar', {acao: 'tocar', alvo: 'Entrar'}],
  ])('%s', (text, action) => {
    expect(act(text)?.action).toEqual(action);
  }); // prettier-ignore

  it.each([
    'acessar o Firefox',
    'Acessa o rirefox.',
    'eu quero abrir o Firefox',
    'entrar no Firefox',
  ])('opens the app in "%s"', text => {
    expect(parseFastCommand(text, apps, now)).toMatchObject({
      action: {acao: 'abrir_app', app: 'org.mozilla.firefox'},
    });
  });

  it('keeps the rest of a longer order for the model', () => {
    expect(act('abre o WhatsApp e manda oi pra Ana')).toMatchObject({
      action: {app: 'com.whatsapp'},
      rest: 'manda oi pra Ana',
    });
  });

  it('searches YouTube directly', () => {
    expect(act('abre o YouTube e pesquisa lofi')?.action).toEqual({
      acao: 'abrir_site',
      url: 'https://www.youtube.com/results?search_query=lofi',
    });
  });

  it('answers the time and leaves questions to the model', () => {
    expect(parseFastCommand('que horas são?', apps, now)).toEqual({
      kind: 'say',
      text: 'São 14 horas e 7 minutos.',
    });
    expect(parseFastCommand('quem descobriu o Brasil?', apps, now)).toBeNull();
    expect(parseFastCommand('procura o João no WhatsApp', apps)).toBeNull();
    expect(parseFastCommand('cancela', apps)).toEqual({kind: 'stop'});
  });

  it.each([
    ['Quanto é 10 + 10?', 'Dá 20.'],
    ['quanto é dez mais vinte e cinco', 'Dá 35.'],
    ['quanto é 2 + 3 x 4', 'Dá 14.'],
    ['Jarvis, quanto dá 15% de 1.200', 'Dá 180.'],
    ['calcula 7 dividido por 2', 'Dá 3,5.'],
    ['quanto é 10 dividido por 3', 'Dá aproximadamente 3,3333.'],
    ['quanto é 5 menos 8', 'Dá menos 3.'],
    ['quanto é 4 dividido por 0', 'Não dá para dividir por zero.'],
  ])('calculates "%s"', (text, answer) => {
    expect(parseFastCommand(text, apps)).toEqual({kind: 'say', text: answer});
  });

  it.each(['quanto é um dólar', 'quanto é 200 + 10%', '25/12', 'mais tarde'])(
    'leaves "%s" to the model',
    text => {
      expect(parseFastCommand(text, apps)).toBeNull();
    },
  );

  it('continues inside an app only when the step is clear', () => {
    expect(parseNextStep('clica em Entrar', apps)?.action).toEqual({
      acao: 'tocar',
      alvo: 'Entrar',
    });
    expect(parseNextStep('pesquisa Anitta', apps)).toBeNull();
    // Asked without a place, it is a question for Jarvis to answer.
    expect(parseFastCommand('pesquisa o preço do dólar', apps)).toBeNull();
    expect(parseFastCommand('pesquisa dólar no Google', apps)).toMatchObject({
      action: {acao: 'abrir_site'},
    });
    expect(parseNextStep('digita oi e envia', apps)).toBeNull();
    expect(parseNextStep('manda oi pra Ana', apps)).toBeNull();
  });

  it('keeps and reads notes without the model', () => {
    expect(parseFastCommand('anota que o carro está na vaga 12', apps)).toEqual(
      {kind: 'keep', text: 'o carro está na vaga 12'},
    );
    expect(parseFastCommand('o que você anotou?', apps)).toEqual({
      kind: 'notes',
    });
    expect(parseFastCommand('me lembra de comprar pão às 8', apps)).toBeNull();
  });

  it('reads numbers', () => {
    expect(parseNumber('vinte e cinco')).toBe(25);
    expect(parseNumber('12')).toBe(12);
  });
});

describe('sensitive actions', () => {
  it.each([
    ['Enviar', 'confirm'],
    ['Excluir conversa', 'confirm'],
    ['Pagar R$ 50,00', 'blocked'],
    ['Buy now', 'blocked'],
    ['Pesquisar', 'free'],
    ['Cancelar', 'free'],
    ['Enviar o relatório para o João até amanhã cedo', 'free'],
  ])('%s is %s', (label, risk) => {
    expect(riskOf(label)).toBe(risk);
  });

  it('takes only a clear yes', () => {
    expect(parseYesNo('Sim, pode mandar')).toBe(true);
    expect(parseYesNo('não, deixa')).toBe(false);
    expect(parseYesNo('talvez')).toBeNull();
  });
});
