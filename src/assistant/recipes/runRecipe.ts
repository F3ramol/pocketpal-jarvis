import {
  getApps,
  runAndroidAction,
  type ActionReport,
  type Confirm,
} from '../core/AndroidActions';
import {isAndroidAction, parseAction} from '../core/protocol';
import {normalize} from '../core/text';
import {AssistantBridge} from '../native/AssistantBridge';

import {findContact, internationalNumber} from './contacts';
import type {RecipeCall, Step} from './recipes';

export type RecipeOutcome =
  /** All steps done and checked. */
  | {kind: 'done'; text: string}
  /** Something is missing; the next sentence is the value of `field`. */
  | {kind: 'ask'; text: string; field: string}
  /** Over, and trying another way would be wrong. */
  | {kind: 'stopped'; text: string}
  /** A step did not work; the model may try by hand. */
  | {kind: 'failed'; report: ActionReport};

const OPEN_MS = 6000;
const STEP_MS = 6000;
const POLL_MS = 250;

const pause = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

/** Repeats a check until it is true, the time is over or it was cancelled. */
const until = async (
  check: () => Promise<boolean>,
  signal: AbortSignal,
): Promise<boolean> => {
  const end = Date.now() + STEP_MS;
  while (!signal.aborted) {
    if (await check()) {
      return true;
    }
    if (Date.now() >= end) {
      return false;
    }
    await pause(POLL_MS);
  }
  return false;
};

type Vars = Record<string, string>;

const fill = (
  template: string,
  vars: Vars,
  encode: (value: string) => string = value => value,
): string =>
  template.replace(/\{([\w.]+)\}/g, (_, name: string) =>
    encode(vars[name] ?? ''),
  );

/** Whether an editable field on the screen holds this text. */
const fieldHolds = async (text: string): Promise<boolean> => {
  const wanted = normalize(text).slice(0, 50).trim();
  const screen = await AssistantBridge.readScreen();
  return screen
    .split('\n')
    .some(
      line =>
        /^\d+ \[campo\]/.test(line) &&
        normalize(line.slice(line.indexOf(' = ') + 1)).startsWith(wanted) &&
        line.includes(' = '),
    );
};

/** Resolves every field to variables, or says what is missing. */
const gather = async ({
  recipe,
  values,
}: RecipeCall): Promise<Vars | RecipeOutcome> => {
  const vars: Vars = {};
  for (const [field, {tipo, pergunta}] of Object.entries(recipe.campos)) {
    const value = values[field]?.trim();
    if (!value) {
      return {kind: 'ask', text: pergunta, field};
    }
    vars[field] = value;
    if (tipo !== 'contato') {
      continue;
    }
    let people;
    try {
      people = await findContact(value);
    } catch {
      return {
        kind: 'stopped',
        text: 'Preciso ver seus contatos. Permita em Configurações, Jarvis, no PocketPal.',
      };
    }
    if (people.length === 0) {
      return {
        kind: 'ask',
        text: `Não achei ${value} nos contatos. Qual é o nome?`,
        field,
      };
    }
    if (people.length > 1) {
      const names = people.slice(0, 3).map(person => person.name);
      return {
        kind: 'ask',
        text: `Qual deles: ${names.join(', ou ')}?`,
        field,
      };
    }
    const person = people[0]!;
    vars[`${field}.nome`] = person.name;
    vars[`${field}.telefone`] = person.number;
    const needsNumber = JSON.stringify(recipe.passos).includes(
      `{${field}.numero}`,
    );
    const number = internationalNumber(person.number);
    if (needsNumber && !number) {
      return {
        kind: 'stopped',
        text: `O número de ${person.name} está sem DDD nos contatos.`,
      };
    }
    vars[`${field}.numero`] = number ?? '';
  }
  return vars;
};

const installed = async (packages: string[]): Promise<string | null> => {
  const apps = new Set((await getApps()).map(app => app.packageName));
  return packages.find(name => apps.has(name)) ?? null;
};

/** Walks the steps, checking each one before the next. */
export const runRecipe = async (
  call: RecipeCall,
  confirm: Confirm,
  signal: AbortSignal,
  onStep: (title: string) => void = () => {},
): Promise<RecipeOutcome> => {
  const gathered = await gather(call);
  if ('kind' in gathered) {
    return gathered as RecipeOutcome;
  }
  const vars = gathered as Vars;
  let allowed = false;

  const failed = async (message: string): Promise<RecipeOutcome> => ({
    kind: 'failed',
    report: {
      ok: false,
      message: `${call.recipe.nome}: ${message}`,
      screen: await AssistantBridge.readScreen().catch(() => undefined),
    },
  });

  const run = async (step: Step): Promise<RecipeOutcome | null> => {
    if ('perguntar' in step) {
      allowed = await confirm(fill(step.perguntar, vars));
      return allowed
        ? null
        : {kind: 'stopped', text: 'Tudo bem, deixei como estava.'};
    }
    if ('abrir' in step) {
      onStep('Abrindo');
      const app = step.pacotes ? await installed(step.pacotes) : null;
      if (step.pacotes && !app) {
        return {
          kind: 'stopped',
          text: 'O aplicativo para isso não está instalado.',
        };
      }
      const url = fill(step.abrir, vars, encodeURIComponent);
      if (!(await AssistantBridge.openUrlIn(url, app))) {
        return failed('o Android não abriu o endereço.');
      }
      const ready = await AssistantBridge.waitForScreen(app, OPEN_MS).catch(
        // Without accessibility the page still opens.
        () => null,
      );
      return ready === false ? failed('o app não abriu a tempo.') : null;
    }
    if ('musica' in step) {
      onStep('Tocando');
      const app = await installed(step.pacotes);
      if (!app) {
        return {
          kind: 'stopped',
          text: 'Não achei um aplicativo de música que eu saiba usar.',
        };
      }
      return (await AssistantBridge.playMusic(fill(step.musica, vars), app))
        ? null
        : failed('o app de música não aceitou o pedido.');
    }
    if ('campo_com' in step || 'campo_sem' in step) {
      const holds = 'campo_com' in step;
      const text = fill(holds ? step.campo_com : step.campo_sem, vars);
      const ok = await until(
        async () => (await fieldHolds(text)) === holds,
        signal,
      );
      if (ok) {
        return null;
      }
      return holds
        ? failed('o texto não apareceu no campo.')
        : {
            kind: 'stopped',
            text: 'Toquei em enviar, mas não consegui confirmar. Dê uma olhada na tela.',
          };
    }
    if ('ligar' in step || 'enviar' in step) {
      if (!allowed) {
        return failed('faltou a sua autorização.');
      }
      if ('ligar' in step) {
        onStep('Ligando');
        return (await AssistantBridge.call(fill(step.ligar, vars)))
          ? null
          : failed('o Android não fez a ligação.');
      }
      onStep('Enviando');
      let status = 'not_found';
      await until(async () => {
        ({status} = await AssistantBridge.tap(fill(step.enviar, vars), true));
        return status !== 'not_found';
      }, signal);
      return status === 'ok' ? null : failed('não achei o botão de enviar.');
    }
    const action = parseAction(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(step).map(([key, value]) => [key, fill(value, vars)]),
        ),
      ),
    );
    if (!isAndroidAction(action)) {
      return failed('passo inválido.');
    }
    const report = await runAndroidAction(action, confirm);
    return report.ok ? null : {kind: 'failed', report};
  };

  for (const step of call.recipe.passos) {
    if (signal.aborted) {
      return {kind: 'stopped', text: ''};
    }
    const outcome = await run(step).catch((error: unknown) =>
      failed(error instanceof Error ? error.message : String(error)),
    );
    if (outcome) {
      return outcome;
    }
  }
  return {kind: 'done', text: fill(call.recipe.feito, vars)};
};
