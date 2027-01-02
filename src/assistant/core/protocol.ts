/** What can be done on the phone, whoever asks for it. */

export const SYSTEM_COMMANDS = [
  'lanterna_ligar',
  'lanterna_desligar',
  'volume_aumentar',
  'volume_diminuir',
  'volume_mudo',
  'midia_tocar',
  'midia_pausar',
  'midia_proxima',
  'midia_anterior',
  'notificacoes',
  'recentes',
  'bloquear_tela',
  'captura_de_tela',
  'config_wifi',
  'config_bluetooth',
  'timer',
  'alarme',
] as const;

export type SystemCommand = (typeof SYSTEM_COMMANDS)[number];

export type AndroidAction =
  | {acao: 'abrir_app'; app: string}
  | {acao: 'abrir_site'; url: string; app?: string}
  | {acao: 'tocar'; alvo: string}
  | {acao: 'segurar'; alvo: string}
  | {acao: 'digitar'; texto: string; alvo?: string}
  | {acao: 'enter'}
  | {acao: 'rolar'; direcao: 'baixo' | 'cima'}
  | {acao: 'passar'; direcao: 'seguinte' | 'anterior'}
  | {acao: 'voltar'}
  | {acao: 'inicio'}
  | {acao: 'ler_tela'}
  | {acao: 'ler_pagina'}
  | {acao: 'sistema'; comando: SystemCommand; valor?: string};

const str = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';

/** One action from loose fields; null when something it needs is missing. */
export const toAction = (o: Record<string, unknown>): AndroidAction | null => {
  const acao = str(o.acao);
  const needs = <T>(value: string, action: T): T | null =>
    value ? action : null;
  switch (acao) {
    case 'abrir_app':
      return needs(str(o.app), {acao, app: str(o.app)});
    case 'abrir_site':
      return needs(str(o.url), {
        acao,
        url: str(o.url),
        ...(str(o.app) ? {app: str(o.app)} : {}),
      });
    case 'tocar':
    case 'segurar':
      return needs(str(o.alvo), {acao, alvo: str(o.alvo)});
    case 'digitar':
      return needs(str(o.texto), {
        acao,
        texto: str(o.texto),
        ...(str(o.alvo) ? {alvo: str(o.alvo)} : {}),
      });
    case 'rolar':
      return {acao, direcao: str(o.direcao) === 'cima' ? 'cima' : 'baixo'};
    case 'passar':
      return {
        acao,
        direcao: str(o.direcao) === 'anterior' ? 'anterior' : 'seguinte',
      };
    case 'enter':
    case 'voltar':
    case 'inicio':
    case 'ler_tela':
    case 'ler_pagina':
      return {acao};
    case 'sistema': {
      const comando = SYSTEM_COMMANDS.find(c => c === str(o.comando));
      return comando
        ? {acao, comando, ...(str(o.valor) ? {valor: str(o.valor)} : {})}
        : null;
    }
    default:
      return null;
  }
};

/** Removes what a voice should not read aloud. */
export const speakable = (text_: string): string =>
  text_
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|]+/g, '')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');
