import {aimOf, certainty} from '../core/choice';
import {findHabit, forget, learn, makeHabit, parseHabits} from '../core/habits';
import {Notebook} from '../core/notebook';
import {renderProfile, withFact} from '../core/profile';
import type {AndroidAction} from '../core/protocol';

describe('how sure a choice was', () => {
  const words = ['pesquisar', 'pensar', 'fazer'];
  it('counts only the words that were allowed', () => {
    const shares = [
      {tok_str: 'O', prob: 0.5},
      {tok_str: ' pes', prob: 0.3},
      {tok_str: 'f', prob: 0.1},
    ];
    expect(certainty('pesquisar', words, shares)).toBeCloseTo(0.75);
    expect(certainty('fazer', words, shares)).toBeCloseTo(0.25);
    expect(certainty('fazer', words, [{tok_str: 'O', prob: 1}])).toBeNull();
  });

  it('finds the item, and what came second', () => {
    const tokens = [
      {content: 'to', probs: []},
      {content: 'car', probs: []},
      {
        content: ' 3',
        probs: [
          {tok_str: ' 3', prob: 0.4},
          {tok_str: ' 5', prob: 0.6},
          {tok_str: ' 9', prob: 0.9},
        ],
      },
      {content: '; fim', probs: []},
    ];
    const aim = aimOf(tokens, ['3', '5'])!;
    expect(aim.sure).toBeCloseTo(0.4);
    expect(aim.rival).toBe('5');
    expect(aimOf([{content: 'voltar', probs: []}], ['3'])).toBeNull();
  });
});

describe('habits', () => {
  const steps: AndroidAction[] = [
    {acao: 'abrir_app', app: 'Mercado'},
    {acao: 'tocar', alvo: 'Buscar'},
    {acao: 'digitar', texto: 'arroz'},
    {acao: 'enter'},
  ];
  const habit = makeHabit('procura arroz no Mercado', steps, true)!;

  it('does it again with other words in the place of the typed ones', () => {
    expect(findHabit('Procura arroz no mercado.', [habit])?.steps).toBe(steps);
    expect(
      findHabit('procura feijão preto no Mercado', [habit])?.steps[2],
    ).toEqual({acao: 'digitar', texto: 'feijão preto'});
    expect(findHabit('procura arroz na Amazon', [habit])).toBeNull();
    expect(findHabit('procura no Mercado', [habit])).toBeNull();
  });

  it('refuses what could not be done from anywhere', () => {
    expect(makeHabit('x', steps.slice(1), false)).toBeNull();
    expect(
      makeHabit('x', [steps[0]!, {acao: 'tocar', alvo: '3'}], false),
    ).toBeNull();
    expect(makeHabit('x', [], false)).toBeNull();
    // Too few fixed words to tell it from other orders.
    expect(makeHabit('procura arroz', steps, false)?.slot).toBeUndefined();
  });

  it('keeps one per order, and survives a broken file', () => {
    const twice = learn(learn([], habit), {...habit, used: 2});
    expect(twice).toHaveLength(1);
    expect(parseHabits(JSON.stringify(twice))[0]!.used).toBe(2);
    expect(forget(twice, habit)).toEqual([]);
    expect(parseHabits('{')).toEqual([]);
    expect(parseHabits('')).toEqual([]);
  });
});

describe('what is known about the person', () => {
  it('takes a fact as it is said and replaces the old one', () => {
    let profile = withFact('', 'minha mãe é a Maria Souza');
    expect(profile).toBe('mãe: Maria Souza');
    profile = withFact(profile, 'moro em Campinas');
    profile = withFact(profile, 'a minha mãe se chama Ana.');
    expect(profile).toBe('moro em Campinas\nmãe: Ana');
  });

  it('shows all of it while it is short, then only what matters', () => {
    expect(renderProfile('mãe: Ana\nmoro em Campinas', 'oi')).toBe(
      'Sobre a pessoa: mãe: Ana; moro em Campinas',
    );
    const long = Array.from({length: 30}, (_, i) => `coisa${i}: valor ${i}`);
    expect(
      renderProfile([...long, 'mãe: Ana'].join('\n'), 'liga pra mãe'),
    ).toBe('Sobre a pessoa: mãe: Ana');
  });

  it('keeps facts about the person apart from the other notes', () => {
    let page = '';
    const notes = new Notebook(
      () => page,
      next => {
        page = next;
      },
    );
    notes.keep('meu irmão é o Pedro');
    notes.keep('a vaga é a 12');
    expect(notes.profile).toBe('irmão: Pedro');
    expect(notes.kept).toEqual(['a vaga é a 12']);
  });
});
