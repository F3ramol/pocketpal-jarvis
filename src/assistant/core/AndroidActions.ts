import {AssistantBridge, type ActionResult} from '../native/AssistantBridge';

import type {AndroidAction, SystemCommand} from './protocol';
import {APP_MATCH_THRESHOLD, rankApps, type AppEntry} from './text';

export interface ActionReport {
  ok: boolean;
  /** For the model: what happened. */
  message: string;
  /** The screen afterwards, when the action may have changed it. */
  screen?: string;
}

/** Asks the person; resolves true only on an explicit yes. */
export type Confirm = (question: string) => Promise<boolean>;

const APPS_TTL_MS = 5 * 60_000;
let appsCache: {at: number; apps: AppEntry[]} | null = null;

export const getApps = async (): Promise<AppEntry[]> => {
  if (!appsCache || Date.now() - appsCache.at > APPS_TTL_MS) {
    const apps = await AssistantBridge.listApps();
    appsCache = {at: Date.now(), apps};
  }
  return appsCache.apps;
};

export const _resetAppsForTests = (): void => {
  appsCache = null;
};

const GLOBAL: Partial<
  Record<SystemCommand, Parameters<typeof AssistantBridge.globalAction>[0]>
> = {
  notificacoes: 'notifications',
  recentes: 'recents',
  bloquear_tela: 'lock',
  captura_de_tela: 'screenshot',
};

const readScreen = async (): Promise<string | undefined> => {
  try {
    return await AssistantBridge.readScreen();
  } catch {
    return undefined;
  }
};

// Upper limits: a screen that goes quiet sooner ends the wait.
const SETTLE_MS = 1200;
const APP_START_MS = 3500;

const settle = async (
  message: string,
  packageName: string | null = null,
  timeout = SETTLE_MS,
): Promise<ActionReport> => {
  // Without accessibility the app still opens; only the reading is missing.
  await AssistantBridge.waitForScreen(packageName, timeout).catch(() => false);
  let screen = await readScreen();
  if (timeout === APP_START_MS && screen && screen.split('\n').length < 4) {
    // A splash screen is quiet too.
    await AssistantBridge.waitForScreen(packageName, SETTLE_MS).catch(
      () => false,
    );
    screen = await readScreen();
  }
  return {ok: true, message, screen};
};

const fail = async (
  message: string,
  withScreen = false,
): Promise<ActionReport> => ({
  ok: false,
  message,
  ...(withScreen ? {screen: await readScreen()} : {}),
});

const BLOCKED =
  'Bloqueado: pagamentos, compras e senhas só a própria pessoa pode tocar. Avise-a.';

/** Runs `attempt`, asking first when Android reports a sensitive button. */
const guarded = async (
  attempt: (confirmed: boolean) => Promise<ActionResult>,
  confirm: Confirm | undefined,
  fallbackLabel: string,
): Promise<ActionResult | 'refused'> => {
  const first = await attempt(false);
  if (first.status !== 'sensitive') {
    return first;
  }
  const label = first.label || fallbackLabel;
  const allowed = confirm ? await confirm(`Posso tocar em ${label}?`) : false;
  return allowed ? attempt(true) : 'refused';
};

const REFUSED =
  'Ação não autorizada: enviar, apagar e confirmar exigem um "sim" por voz. Não tente de novo; diga que deixou como estava.';

const httpUrl = (url: string): string | null => {
  const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  return /^https?:\/\/[^\s/]+\.[^\s/]+/i.test(full) && !/\s/.test(full)
    ? full
    : null;
};

/**
 * Carries out one action and reports what the screen shows afterwards. With
 * `look` off it returns as soon as Android accepts the action.
 */
export const runAndroidAction = async (
  action: AndroidAction,
  confirm?: Confirm,
  look = true,
): Promise<ActionReport> => {
  const finish: typeof settle = look
    ? settle
    : async message => ({ok: true, message});
  switch (action.acao) {
    case 'abrir_app': {
      const ranked = rankApps(action.app, await getApps());
      const best = ranked[0];
      if (!best || best.score < APP_MATCH_THRESHOLD) {
        const close = ranked.slice(0, 5).map(r => r.app.label);
        return fail(
          `Não há app chamado "${action.app}". Parecidos: ${close.join(', ') || 'nenhum'}.`,
        );
      }
      const {packageName, label} = best.app;
      return (await AssistantBridge.launchApp(packageName))
        ? finish(`${label} aberto.`, packageName, APP_START_MS)
        : fail(`O Android não abriu ${label}.`);
    }
    case 'abrir_site': {
      const url = httpUrl(action.url);
      return url && (await AssistantBridge.openUrl(url))
        ? finish(`Abri ${url}.`, null, APP_START_MS)
        : fail(`Não consegui abrir o endereço "${action.url}".`);
    }
    case 'ler_tela':
      return {
        ok: true,
        message: 'Tela lida.',
        screen: await AssistantBridge.readScreen(),
      };
    case 'tocar': {
      const result = await guarded(
        confirmed => AssistantBridge.tap(action.alvo, confirmed),
        confirm,
        action.alvo,
      );
      if (result === 'refused') {
        return fail(REFUSED);
      }
      switch (result.status) {
        case 'ok':
          return finish(`Toquei em "${result.label || action.alvo}".`);
        case 'blocked':
          return fail(BLOCKED);
        case 'not_found':
          return fail(
            `Nada na tela corresponde a "${action.alvo}". Use o número de um item da lista ou role a tela.`,
            true,
          );
        default:
          return fail(`O Android recusou o toque em "${action.alvo}".`, true);
      }
    }
    case 'digitar': {
      const result = await AssistantBridge.typeText(
        action.alvo ?? null,
        action.texto,
      );
      switch (result.status) {
        case 'ok':
          return finish(
            `Digitei "${action.texto}". Nada foi enviado ainda: use enter para pesquisar ou toque no botão de enviar.`,
          );
        case 'blocked':
          return fail(BLOCKED);
        default:
          return fail(
            'Não achei um campo de texto. Toque primeiro no campo ou no ícone de busca.',
            true,
          );
      }
    }
    case 'enter': {
      const result = await guarded(
        confirmed => AssistantBridge.pressEnter(confirmed),
        confirm,
        'Enter, para enviar',
      );
      if (result === 'refused') {
        return fail(REFUSED);
      }
      return result.status === 'ok'
        ? finish('Enter pressionado.')
        : fail(
            'Este campo não aceita Enter. Toque no botão da tela que faz a busca ou o envio.',
            true,
          );
    }
    case 'rolar': {
      const result = await AssistantBridge.scroll(
        action.direcao === 'cima' ? 'backward' : 'forward',
      );
      return result.status === 'ok'
        ? finish('Rolei a tela.')
        : fail('Não dá para rolar mais nessa direção.');
    }
    case 'voltar':
    case 'inicio': {
      const result = await AssistantBridge.globalAction(
        action.acao === 'voltar' ? 'back' : 'home',
      );
      return result.status === 'ok'
        ? finish(action.acao === 'voltar' ? 'Voltei.' : 'Fui para o início.')
        : fail('O Android não aceitou.');
    }
    case 'sistema': {
      const global = GLOBAL[action.comando];
      const result = global
        ? await AssistantBridge.globalAction(global)
        : await AssistantBridge.systemCommand(
            action.comando,
            action.valor ?? null,
          );
      return result.status === 'ok'
        ? {ok: true, message: 'Feito.'}
        : fail('Este celular não aceitou o comando.');
    }
  }
};
