import type {ActionReport} from '../core/AndroidActions';
import type {AndroidAction} from '../core/protocol';
import {runSequence} from '../session/sequence';

const run = (
  actions: AndroidAction[],
  act: (action: AndroidAction) => Promise<ActionReport>,
) =>
  runSequence(actions, {
    act,
    confirm: async () => false,
    signal: new AbortController().signal,
    onAction: () => {},
  });

describe('runSequence', () => {
  it('stops where it would have to look first', async () => {
    const act = jest.fn(async ({acao}: AndroidAction) => ({
      ok: true,
      message: `${acao}.`,
      screen: `App ${acao}`,
    }));
    const report = await run(
      [
        {acao: 'tocar', alvo: '2'},
        {acao: 'digitar', texto: 'x'},
        {acao: 'tocar', alvo: '3'},
        {acao: 'enter'},
      ],
      act,
    );
    expect(act).toHaveBeenCalledTimes(2);
    expect(report).toMatchObject({ok: false, screen: 'App digitar'});
    expect(report.message).toContain('tocar. digitar.');
    expect(report.message).toContain('escolha o número nesta tela');
  });

  it('waits for an item of a page still loading', async () => {
    const replies: ActionReport[] = [
      {ok: true, message: 'Abri.'},
      {ok: false, message: 'Nada.', missing: true},
      {ok: true, message: 'Toquei.'},
    ];
    const act = jest.fn(async () => replies.shift()!);
    await expect(
      run(
        [
          {acao: 'abrir_site', url: 'x'},
          {acao: 'tocar', alvo: 'Folha'},
        ],
        act,
      ),
    ).resolves.toMatchObject({ok: true, message: 'Abri. Toquei.'});
  });

  it('drops the rest when a step fails or is refused', async () => {
    const act = jest.fn(async () => ({
      ok: false,
      message: 'Não.',
      refused: true,
    }));
    const report = await run(
      [{acao: 'tocar', alvo: 'Enviar'}, {acao: 'enter'}],
      act,
    );
    expect(act).toHaveBeenCalledTimes(1);
    expect(report).toMatchObject({ok: false, refused: true});
    expect(report.message).toContain('Não fiz os passos seguintes');
  });
});
