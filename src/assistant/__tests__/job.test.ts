import {forgotten, parseJob, pausedJob, type Job} from '../core/job';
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

describe('a stopped order', () => {
  const job: Job = {
    task: 'x',
    wantsAnswer: true,
    done: ['a'],
    notes: [],
    added: [],
    at: 1000,
  };
  it('is kept for a while', () => {
    expect(pausedJob(job, 2000)).toBe(job);
    expect(pausedJob(job, 1000 + 31 * 60_000)).toBeNull();
    expect(parseJob(JSON.stringify(job))).toEqual(job);
    expect(parseJob('{"task":1}')).toBeNull();
    // From before the cycle: its stages mean nothing now.
    expect(
      parseJob(JSON.stringify({...job, done: [{stage: 'a', result: ''}]})),
    ).toBeNull();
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
