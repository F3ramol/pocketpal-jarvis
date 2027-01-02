import {ScreenView} from '../core/view';

const list = (...lines: string[]) =>
  ['App: X', ...lines.map((line, i) => `${i + 1} ${line}`)].join('\n');

describe('ScreenView', () => {
  const first = list(
    '[botão em cima] Voltar',
    '[campo] Buscar',
    '[botão] Opções',
    '[botão] Opções',
    '[texto] Olá',
  );

  it('numbers what can be touched, and says where it is', () => {
    const view = new ScreenView();
    const {whole, text} = view.look(first, 'oi', 500);
    expect(whole).toBe(true);
    expect(text).toBe(
      'Tela: X\n1 Voltar (em cima)\n2 [campo] Buscar\n3 Opções (1º)\n4 Opções (2º)\n- Olá',
    );
    expect(view.touchable.map(({id}) => id)).toEqual([1, 2, 3, 4]);
  });

  it('keeps the numbers while the place is the same', () => {
    const view = new ScreenView();
    view.look(first, 'oi', 500);
    const {whole, text} = view.look(
      list(
        '[botão] Aviso',
        '[botão em cima] Voltar',
        '[campo] Buscar = "arroz"',
        '[botão] Opções',
        '[texto] Olá',
      ),
      'oi',
      500,
    );
    expect(whole).toBe(false);
    expect(text).toContain('Apareceu:\n6 Aviso');
    expect(text).toContain('Mudou:\n2 [campo] Buscar = "arroz"');
    expect(text).toContain('Sumiu: Opções');
    // Its own number still leads to the one Android uses now.
    expect(view.at('1')!.android).toBe('2');
    expect(view.at('6')!.android).toBe('1');
  });

  it('says when nothing changed, and starts over in another place', () => {
    const view = new ScreenView();
    view.look(first, 'oi', 500);
    expect(view.look(first, 'oi', 500).text).toBe('A tela não mudou.');
    expect(view.look(list('[botão] Ok'), 'oi', 500)).toEqual({
      whole: true,
      text: 'Tela: X\n1 Ok',
    });
  });

  it('keeps the menu at the bottom and what the order names', () => {
    const many = Array.from({length: 40}, (_, i) => `[botão] Conversa ${i}`);
    const view = new ScreenView();
    const {text} = view.look(
      list(...many, '[botão] Ana Paula', '[botão embaixo] Ajustes'),
      'conversa com a Ana',
      300,
    );
    expect(text).toContain('Ana Paula');
    expect(text).toContain('Ajustes (embaixo)');
    expect(text).toContain('mais)');
    expect(view.hidesSome).toBe(true);
    // What was not told cannot be chosen.
    expect(view.touchable.length).toBeLessThan(42);
  });

  it('lets texts be touched when there is hardly any button', () => {
    const view = new ScreenView();
    view.look(list('[texto] Continuar', '[texto] Sair'), 'oi', 500);
    expect(view.touchable).toHaveLength(2);
  });

  it('never offers a secret field', () => {
    const view = new ScreenView();
    const {text} = view.look(list('[campo secreto] Senha'), 'oi', 500);
    expect(text).toContain('- Senha [secreto]');
    expect(view.touchable).toEqual([]);
  });
});
