import {
  actGrammar,
  parseChange,
  parseCommand,
  parseStages,
  parseSteps,
  parseText,
  parseWords,
  wordGrammar,
} from '../core/telegram';

describe('one line per turn', () => {
  it('reads a plan however the model likes to write it', () => {
    const stages = ['abrir Mercado', 'pesquisar arroz', 'ler o preço'];
    for (const written of [
      'abrir Mercado\npesquisar arroz\nler o preço',
      '1. abrir Mercado\n2. pesquisar arroz.\n3. ler o preço',
      'Etapas:\n- **abrir Mercado**\n- pesquisar arroz\n\n- ler o preço',
      'abrir Mercado > pesquisar arroz > ler o preço',
      '<think>hmm\nok</think>Etapa 1: abrir Mercado\nPasso 2 - pesquisar arroz\nler o preço',
    ]) {
      expect(parseStages(written)).toEqual(stages);
    }
    expect(parseStages('tocar em 3 pontos')).toEqual(['tocar em 3 pontos']);
  });

  it('takes the words out of what is around them', () => {
    expect(parseWords('Busca: "peso tilápia bebê".')).toBe('peso tilápia bebê');
    expect(parseWords('80 * 15 / 100')).toBe('80 * 15 / 100');
    expect(parseText('<think>x</think>Oi!\n\nTudo bem?')).toBe('Oi! Tudo bem?');
    expect(parseCommand('pesquisar peso da tilápia')).toEqual({
      kind: 'pesquisar',
      text: 'peso da tilápia',
    });
    expect(parseCommand('perguntar Qual delas?')?.kind).toBe('perguntar');
    expect(parseCommand('falarei com ela')).toBeNull();
  });

  it('reads steps, and whether they complete the stage', () => {
    expect(parseSteps('digitar 2: arroz; enter; fim')).toEqual({
      actions: [{acao: 'digitar', texto: 'arroz', alvo: '2'}, {acao: 'enter'}],
      finished: true,
    });
    expect(parseSteps('tocar 3')).toEqual({
      actions: [{acao: 'tocar', alvo: '3'}],
      finished: false,
    });
    expect(parseSteps('sistema alarme 07:30; fim')?.actions).toEqual([
      {acao: 'sistema', comando: 'alarme', valor: '07:30'},
    ]);
    expect(parseSteps('site clima | Firefox')?.actions).toEqual([
      {acao: 'abrir_site', url: 'clima', app: 'Firefox'},
    ]);
    expect(parseSteps('fim')).toEqual({actions: [], finished: true});
    // What came after nonsense counted on it, so the stage is not done.
    expect(parseSteps('voltar; explodir; fim')).toEqual({
      actions: [{acao: 'voltar'}],
      finished: false,
    });
    expect(parseSteps('Olá, tudo bem?')).toBeNull();
  });

  it('tells a detour from new stages', () => {
    expect(parseChange('antes fechar o aviso')).toEqual({
      stages: ['fechar o aviso'],
      keep: true,
    });
    expect(parseChange('trocar a > b')).toEqual({
      stages: ['a', 'b'],
      keep: false,
    });
  });

  it('defines every rule it uses, and none that it does not', () => {
    for (const grammar of [
      wordGrammar(['sim', 'nao']),
      actGrammar(),
      actGrammar({targets: ['1'], fields: ['1'], canChange: true}),
      actGrammar({canAsk: true, canAnswer: true, web: false}),
    ]) {
      const bare = grammar.replace(/"[^"\n]*"|\[[^\]\n]*\]|\{[^}\n]*\}/g, ' ');
      const defined = [...bare.matchAll(/^(\w+) ::=/gm)].map(m => m[1]!);
      const used = new Set(bare.replace(/^\w+ ::=/gm, '').match(/\w+/g));
      expect(new Set(defined)).toEqual(new Set(['root', ...used]));
    }
  });
});
