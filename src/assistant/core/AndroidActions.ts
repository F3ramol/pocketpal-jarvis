import {AssistantBridge, type ActionResult} from '../native/AssistantBridge';

import {tr} from './lang';
import type {AndroidAction, SystemCommand} from './protocol';
import {APP_MATCH_THRESHOLD, rankApps, type AppEntry} from './text';

export interface ActionReport {
  ok: boolean;
  /** For the model: what happened. */
  message: string;
  /** The screen afterwards, when the action may have changed it. */
  screen?: string;
  /** The text of a page that was read. */
  page?: string;
  /** The item is not there; on a page still loading it may yet come. */
  missing?: boolean;
  /** The person said no. */
  refused?: boolean;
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

const blocked = () =>
  tr(
    'Bloqueado: pagamentos, compras e senhas só a própria pessoa pode tocar. Avise-a.',
    'Blocked: payments, purchases and passwords only the person may tap. Tell them.',
  );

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
  const allowed = confirm
    ? await confirm(tr(`Posso tocar em ${label}?`, `May I tap ${label}?`))
    : false;
  return allowed ? attempt(true) : 'refused';
};

const refused = () =>
  tr(
    'Ação não autorizada: enviar, apagar e confirmar exigem um "sim" por voz. Não tente de novo; diga que deixou como estava.',
    'Action not allowed: sending, deleting and confirming need a spoken "yes". Do not try again; say you left it as it was.',
  );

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
          tr(
            `Não há app chamado "${action.app}". Parecidos: ${close.join(', ') || 'nenhum'}.`,
            `There is no app called "${action.app}". Similar: ${close.join(', ') || 'none'}.`,
          ),
        );
      }
      const {packageName, label} = best.app;
      return (await AssistantBridge.launchApp(packageName))
        ? finish(`${label} aberto.`, packageName, APP_START_MS)
        : fail(
            tr(
              `O Android não abriu ${label}.`,
              `Android did not open ${label}.`,
            ),
          );
    }
    case 'abrir_site': {
      // Words instead of an address are something to look up.
      const address = httpUrl(action.url);
      if (!address && /^[a-z][\w+.-]*:/i.test(action.url)) {
        return fail(
          tr(
            `"${action.url}" não é um endereço da internet.`,
            `"${action.url}" is not an internet address.`,
          ),
        );
      }
      const url =
        address ??
        `https://www.google.com/search?q=${encodeURIComponent(action.url)}`;
      const best = action.app
        ? rankApps(action.app, await getApps())[0]
        : undefined;
      const browser =
        best && best.score >= APP_MATCH_THRESHOLD
          ? best.app.packageName
          : undefined;
      const opened =
        (browser &&
          (await AssistantBridge.openUrlIn(url, browser).catch(() => false))) ||
        (await AssistantBridge.openUrl(url));
      return opened
        ? finish(
            address ? `Abri ${url}.` : `Pesquisei "${action.url}" no Google.`,
            null,
            APP_START_MS,
          )
        : fail(
            tr(
              `Não consegui abrir "${action.url}".`,
              `I could not open "${action.url}".`,
            ),
          );
    }
    case 'ler_pagina': {
      const page = await AssistantBridge.readPage();
      return page
        ? {ok: true, message: tr('Li a página.', 'I read the page.'), page}
        : fail(
            tr(
              'Não achei texto para ler nesta página.',
              'I found no text to read on this page.',
            ),
            true,
          );
    }
    case 'ler_tela':
      return {
        ok: true,
        message: tr('Tela lida.', 'Screen read.'),
        screen: await AssistantBridge.readScreen(),
      };
    case 'tocar':
    case 'segurar': {
      const press =
        action.acao === 'tocar'
          ? AssistantBridge.tap
          : AssistantBridge.longPress;
      const result = await guarded(
        confirmed => press(action.alvo, confirmed),
        confirm,
        action.alvo,
      );
      if (result === 'refused') {
        return {...(await fail(refused())), refused: true};
      }
      switch (result.status) {
        case 'ok':
          return finish(
            `${action.acao === 'tocar' ? tr('Toquei em', 'Tapped') : tr('Segurei', 'Held')} "${result.label || action.alvo}".`,
          );
        case 'blocked':
          return fail(blocked());
        case 'not_found':
          return {
            ...(await fail(
              tr(
                `Nada na tela corresponde a "${action.alvo}". Use o número de um item da lista ou role a tela.`,
                `Nothing on the screen matches "${action.alvo}". Use the number of an item in the list or scroll.`,
              ),
              true,
            )),
            missing: true,
          };
        default:
          return fail(
            tr(
              `O Android recusou o toque em "${action.alvo}".`,
              `Android refused the tap on "${action.alvo}".`,
            ),
            true,
          );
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
            tr(
              `Digitei "${action.texto}". Nada foi enviado ainda.`,
              `Typed "${action.texto}". Nothing was sent yet.`,
            ),
          );
        case 'blocked':
          return fail(blocked());
        case 'failed':
          return fail(
            tr(
              'O campo não aceitou o texto.',
              'The field did not take the text.',
            ),
            true,
          );
        default:
          return {
            ...(await fail(
              tr(
                'Não achei um campo de texto. Toque primeiro no campo ou no ícone de busca.',
                'I found no text field. Tap the field or the search icon first.',
              ),
              true,
            )),
            missing: true,
          };
      }
    }
    case 'enter': {
      const result = await guarded(
        confirmed => AssistantBridge.pressEnter(confirmed),
        confirm,
        tr('Enter, para enviar', 'Enter, to send'),
      );
      if (result === 'refused') {
        return {...(await fail(refused())), refused: true};
      }
      return result.status === 'ok'
        ? finish(tr('Enter pressionado.', 'Enter pressed.'))
        : fail(
            tr(
              'Este campo não aceita Enter. Toque no botão da tela que faz a busca ou o envio.',
              'This field does not take Enter. Tap the button on the screen that searches or sends.',
            ),
            true,
          );
    }
    case 'rolar': {
      const result = await AssistantBridge.scroll(
        action.direcao === 'cima' ? 'backward' : 'forward',
      );
      return result.status === 'ok'
        ? finish(tr('Rolei a tela.', 'Scrolled.'))
        : fail(
            tr(
              'Não dá para rolar mais nessa direção.',
              'It cannot scroll further that way.',
            ),
          );
    }
    case 'passar': {
      const result = await AssistantBridge.swipe(
        action.direcao === 'anterior' ? 'previous' : 'next',
      );
      return result.status === 'ok'
        ? finish(tr('Passei para o lado.', 'Swiped.'))
        : fail(tr('O Android não aceitou.', 'Android did not accept it.'));
    }
    case 'voltar':
    case 'inicio': {
      const result = await AssistantBridge.globalAction(
        action.acao === 'voltar' ? 'back' : 'home',
      );
      return result.status === 'ok'
        ? finish(
            action.acao === 'voltar'
              ? tr('Voltei.', 'Went back.')
              : tr('Fui para o início.', 'Went home.'),
          )
        : fail(tr('O Android não aceitou.', 'Android did not accept it.'));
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
        : fail(
            tr(
              'Este celular não aceitou o comando.',
              'This phone did not take the command.',
            ),
          );
    }
  }
};
