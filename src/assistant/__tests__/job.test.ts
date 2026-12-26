import {
  forgotten,
  mergeStages,
  parseJob,
  pausedJob,
  renderStages,
  type Job,
} from '../core/job';
import {Notebook, renderDraft} from '../core/notebook';

describe('forgotten', () => {
  it('finds names and numbers missing from a plan', () => {
    expect(
      forgotten('Jarvis, manda pra Ana Paula 3 fotos', 'mandar pra Ana'),
    ).toEqual(['Paula', '3']);
  });

  it('accepts another spelling, spoken numbers and other words', () => {
    expect(
      forgotten(
        'Abre o Iutube. Pega os 3 primeiros vídeos',
        'abrir o YouTube, ver três vídeos',
      ),
    ).toEqual([]);
    expect(forgotten('me diz como está o tempo', 'ver o clima')).toEqual([]);
  });
});

describe('mergeStages', () => {
  const ahead = ['entrar', 'sair'];
  it('puts a detour before what was coming, without repeating it', () => {
    expect(
      mergeStages(ahead, ['fechar o aviso', 'Entrar'], {
        keep: true,
        stuck: false,
      }),
    ).toEqual(['fechar o aviso', 'entrar', 'sair']);
    expect(mergeStages(ahead, ['a', 'b'], {keep: true, stuck: true})).toEqual([
      'a',
      'b',
      'sair',
    ]);
    expect(
      mergeStages(ahead, ['Entrar'], {keep: true, stuck: false}),
    ).toBeNull();
    expect(mergeStages(ahead, ['c'], {keep: false, stuck: false})).toEqual([
      'c',
    ]);
  });
});

describe('renderStages', () => {
  it('shows what is near and counts the rest', () => {
    const done = Array.from({length: 5}, (_, i) => ({
      stage: `d${i + 1}`,
      result: '',
    }));
    const text = renderStages(done, ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(text).toContain('1 a 2 [feitas]\n3 [feita] d3');
    expect(text).toContain('6 [AGORA] a');
    expect(text).toContain('(e mais 2 depois)');
  });
});

describe('a stopped order', () => {
  const job: Job = {
    task: 'x',
    goal: '',
    wantsAnswer: true,
    done: [],
    ahead: ['a'],
    notes: [],
    added: [],
    at: 1000,
  };
  it('is kept for a while and only when something is left', () => {
    expect(pausedJob(job, 2000)).toBe(job);
    expect(pausedJob(job, 1000 + 31 * 60_000)).toBeNull();
    expect(pausedJob({...job, ahead: []}, 2000)).toBeNull();
    expect(parseJob(JSON.stringify(job))).toEqual(job);
    expect(parseJob('{"task":1}')).toBeNull();
    expect(parseJob('')).toBeNull();
  });
});

describe('renderDraft', () => {
  it('shows the notes about the stage first when there is no room for all', () => {
    const notes = new Notebook(
      () => '',
      () => {},
    );
    notes.write('Preço do arroz: 20');
    for (let i = 0; i < 10; i++) {
      notes.write(`Outra coisa ${i}`);
    }
    const text = renderDraft(notes, 'dizer o preço do arroz', 60);
    expect(text).toContain('arroz: 20');
    expect(text).toContain('Outra coisa 9');
    expect(text).not.toContain('Outra coisa 1\n');
    expect(text).toContain('guardadas)');
  });
});
