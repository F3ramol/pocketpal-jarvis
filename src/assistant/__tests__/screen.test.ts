import {compactScreen} from '../core/screen';

const screen = [
  'App: WhatsApp',
  ...Array.from(
    {length: 40},
    (_, i) => `${i + 1} [texto] Conversa número ${i}`,
  ),
  '41 [botão] Ana Paula',
  '42 [campo] Mensagem',
  '43 [botão] Câmera',
].join('\n');

describe('compactScreen', () => {
  it('keeps what the task names, fields and buttons, with their numbers', () => {
    const short = compactScreen(screen, 'manda oi pra Ana', 200);
    expect(short).toContain('App: WhatsApp');
    expect(short).toContain('41 Ana Paula');
    expect(short).toContain('42 [campo] Mensagem');
    expect(short).toContain('43 Câmera');
    expect(short).toContain('Há mais itens');
    expect(short.length).toBeLessThan(280);
  });

  it('leaves a small screen whole', () => {
    expect(compactScreen('App: X\n1 [botão] Ok', 'oi', 500)).toBe(
      'App: X\n1 Ok',
    );
  });
});
