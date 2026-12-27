import type {AndroidAction, SystemCommand} from './protocol';

/**
 * What Jarvis says while it works, one short sentence per step. It is written
 * by the code, from the step itself: it costs no waiting and is always true.
 */

const MAX_CHARS = 42;

/** The part of a label worth hearing: the first words, without symbols. */
const spoken = (label: string): string => {
  const [first = ''] = label
    .replace(/ = ".*"$|\s*\([^)]*\)/g, '')
    .split(/[,;|•·\n]/)
    .map(part => part.trim())
    .filter(Boolean);
  if (first.length <= MAX_CHARS) {
    return first;
  }
  return first.slice(0, MAX_CHARS).replace(/\s+\S*$/, '');
};

const SYSTEM: Partial<Record<SystemCommand, string>> = {
  lanterna_ligar: 'Ligando a lanterna.',
  lanterna_desligar: 'Desligando a lanterna.',
  volume_aumentar: 'Aumentando o volume.',
  volume_diminuir: 'Diminuindo o volume.',
  volume_mudo: 'Tirando o som.',
  notificacoes: 'Abrindo as notificações.',
  config_wifi: 'Abrindo o Wi-Fi.',
  config_bluetooth: 'Abrindo o Bluetooth.',
  timer: 'Marcando o timer.',
  alarme: 'Marcando o alarme.',
};

/** Null when there is nothing worth saying. */
export const narrate = (action: AndroidAction): string | null => {
  switch (action.acao) {
    case 'abrir_app':
      return `Abrindo ${spoken(action.app)}.`;
    case 'abrir_site':
      return 'Abrindo a página.';
    case 'tocar':
    case 'segurar': {
      const label = spoken(action.alvo);
      return !label || /^\d+$/.test(label)
        ? null
        : /^(?:ícone|imagem) /.test(label)
          ? `Tocando ${label.startsWith('ícone') ? 'no' : 'na'} ${label}.`
          : `Tocando em ${label}.`;
    }
    case 'digitar':
      return action.texto.length <= MAX_CHARS
        ? `Escrevendo ${action.texto.replace(/[.!?]+$/, '')}.`
        : 'Escrevendo o texto.';
    case 'enter':
      return 'Confirmando.';
    case 'rolar':
      return action.direcao === 'cima'
        ? 'Subindo a tela.'
        : 'Procurando mais abaixo.';
    case 'passar':
      return 'Passando para o lado.';
    case 'voltar':
      return 'Voltando.';
    case 'inicio':
      return 'Indo para o início.';
    case 'ler_pagina':
      return 'Lendo a página.';
    case 'ler_tela':
      return null;
    case 'sistema':
      return SYSTEM[action.comando] ?? 'Ajustando o celular.';
  }
};
