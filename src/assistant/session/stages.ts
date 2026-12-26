import type {ApiCompletionParams} from '../../utils/completionTypes';
import {stopQuietly} from '../../utils/stopQuietly';
import {runAndroidAction, type ActionReport} from '../core/AndroidActions';
import {
  forgotten,
  mergeStages,
  renderStages,
  type DoneStage,
  type Job,
} from '../core/job';
import {renderDraft, renderKept} from '../core/notebook';
import {
  answerSchema,
  isAndroidAction,
  noteSchema,
  parseAction,
  parseNote,
  parsePlan,
  parseSequence,
  parseStage,
  partialAnswer,
  planSchema,
  stageSchema,
  type Plan,
} from '../core/protocol';
import {
  compactScreen,
  itemLabel,
  screenChange,
  screenKey,
} from '../core/screen';

import {
  baseParams,
  clip,
  message,
  past,
  systemPrompt,
  type AgentOptions,
  type AgentOutcome,
  type Message,
} from './agent';
import {runSequence} from './sequence';

/** Turns of the model for the whole order. */
export const MAX_TURNS = 40;
/** Turns on one stage before it has to be broken into smaller ones. */
const MAX_STAGE_TURNS = 3;
const MAX_CHANGES = 8;
const MAX_TOKENS = 400;
const SCREEN_CHARS = 1000;
const PAGE_CHARS = 2600;
const NOTE_CHARS = 700;
/** Steps of the current stage it is reminded of. */
const TRAIL = 3;
/** A slow app may only be about to change. */
const LATE_SCREEN_MS = 700;
/** After this many times without effect an item is no longer offered. */
const MAX_USELESS = 2;

const brief = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

/** Unlike the usual low one: repeating the same idea is what got it stuck. */
const UNSTUCK_TEMPERATURE = 0.7;

const CHANGES_SCREEN = new Set<string>([
  'tocar',
  'enter',
  'rolar',
  'voltar',
  'abrir_app',
  'abrir_site',
]);

interface Situation {
  messages: Message[];
  /** Numbers of what is on the screen, and of the fields among it. */
  targets: string[];
  fields: string[];
}

/**
 * Carries out an order as a list of small stages. The list lives here, not in
 * the model: each turn it sees only where it is, its notes and the screen, and
 * must say whether that screen fits the stage. When it does not, it rewrites
 * the stages still ahead. The answer format allows nothing else, so even a
 * very small model cannot stop halfway or forget the order.
 */
export const runStages = async (
  options: AgentOptions,
  known: Plan | null = null,
  resume: Job | null = null,
): Promise<AgentOutcome> => {
  const {engine, signal, notes, onAnswer} = options;
  // Going on with an order: what was said now only adds to it.
  const task = resume?.task ?? options.task;
  const added = resume ? [...resume.added, options.task].slice(-2) : [];
  const act = options.act ?? runAndroidAction;
  const roomChars = Math.floor((options.contextTokens - MAX_TOKENS) * 2.8);
  let plan: Plan | null = resume
    ? {
        goal: resume.goal,
        wantsAnswer: resume.wantsAnswer,
        stages: resume.ahead,
      }
    : known;

  const done: DoneStage[] = resume ? [...resume.done] : [];
  let ahead: string[] = [];
  let acted = options.progress !== undefined;
  let screen = options.progress?.screen;
  let page = '';
  let wide = false;
  /** What this stage already tried and what came of it. */
  let trail: string[] = options.progress ? [options.progress.message] : [];
  /** What the code has to tell the model about its last turn. */
  let warning = '';
  let change = screenChange(undefined, undefined);
  /** Per place, how often touching an item there did nothing. */
  const useless = new Map<string, Map<string, number>>();
  let spoken = 0;

  const look = async () => {
    screen = (await act({acao: 'ler_tela'}).catch(() => null))?.screen;
  };

  const ask = async (
    messages: Message[],
    schema: object,
    temperature?: number,
  ): Promise<string> => {
    let raw = '';
    const startedAt = Date.now();
    const result = await engine.completion(
      {
        ...baseParams(options.stop, schema),
        ...(temperature === undefined ? {} : {temperature}),
        messages,
        n_predict: MAX_TOKENS,
      } as ApiCompletionParams,
      data => {
        if (signal.aborted || !data.content) {
          return;
        }
        raw += data.content;
        const answer = partialAnswer(raw);
        if (answer.length > spoken) {
          onAnswer(answer.slice(spoken));
          spoken = answer.length;
        }
      },
    );
    options.onStep?.({
      modelMs: Date.now() - startedAt,
      timings: result.timings,
      actionMs: 0,
    });
    return result.content || result.text || raw;
  };

  const finish = (answer: string): AgentOutcome => {
    onAnswer(answer.slice(spoken));
    return {
      answer,
      acted,
      action: JSON.stringify({
        acao: 'planejar',
        entendi: plan?.goal ?? '',
        responder_no_fim: plan?.wantsAnswer ? 'sim' : 'nao',
        etapas: [...done.map(({stage}) => stage), ...ahead].slice(0, 8),
      }),
    };
  };

  /** Written at every turn: whatever happens next, it can go on from here. */
  const checkpoint = () =>
    notes?.saveJob({
      task,
      goal: plan?.goal ?? '',
      wantsAnswer: plan?.wantsAnswer ?? true,
      done,
      ahead,
      notes: [...notes.draft],
      added,
      at: Date.now(),
    });

  /** A note says which stage it came from, or "50" would mean nothing later. */
  const jot = (text: string) => {
    if (text) {
      notes?.write(ahead[0] ? `${text} (${brief(ahead[0], 50)})` : text);
    }
  };

  /** Labels that were touched here more than once without any effect. */
  const deadEnds = (): string[] =>
    Array.from(useless.get(screenKey(screen ?? '')) ?? [])
      .filter(([, times]) => times >= MAX_USELESS)
      .map(([label]) => label);

  /** Only what this stage needs: the window stays small however long it takes. */
  const situation = (request: string, noteChars = NOTE_CHARS): Situation => {
    const about = `${ahead[0] ?? ''} ${plan?.goal ?? ''} ${task}`;
    const dead = deadEnds();
    const before = [
      `Pedido: ${clip(task, 300)}`,
      plan?.goal && `Ou seja: ${plan.goal}`,
      ...added.map(words => `A pessoa disse depois: ${clip(words, 200)}`),
      `Etapas:\n${renderStages(done, ahead)}`,
    ].filter(Boolean);
    const after = [
      trail.length > 0 &&
        `Nesta etapa você já fez:\n${trail
          .slice(-TRAIL)
          .map(step => `- ${brief(step, 110)}`)
          .join('\n')}`,
      dead.length > 0 &&
        `Não adianta tocar aqui em: ${brief(dead.join(', '), 120)}.`,
      warning,
      !page && change.text,
    ].filter(Boolean);
    const system = systemPrompt();
    const left =
      roomChars -
      system.length -
      [...before, ...after, request].join('\n').length -
      40;
    const pad = notes
      ? renderDraft(
          notes,
          about,
          // The screen comes first: without it there is nothing to do.
          Math.min(noteChars, Math.max(150, left - 600)),
        )
      : '';
    const room = Math.max(400, left - pad.length);
    const seen = page
      ? `Texto da página:\n${page.slice(0, Math.min(PAGE_CHARS, room))}`
      : screen
        ? `Tela agora:\n${compactScreen(
            screen,
            // What matters on the screen is this stage, not the whole order.
            about,
            Math.min(wide ? PAGE_CHARS : SCREEN_CHARS, room),
            undefined,
            change.fresh,
          )}`
        : 'Tela agora: ainda não olhei.';
    const numbers = (pattern: RegExp) =>
      page ? [] : Array.from(seen.matchAll(pattern), match => match[1]!);
    return {
      messages: [
        message('system', system),
        message(
          'user',
          [
            'FAZENDO UMA ETAPA.',
            ...before,
            ...(pad ? [pad] : []),
            ...after,
            seen,
            request,
          ].join('\n'),
        ),
      ],
      targets: numbers(/^(\d+) (?!\[campo secreto)/gm).filter(
        number => !dead.includes(labelOf(number)),
      ),
      fields: numbers(/^(\d+) \[campo\]/gm),
    };
  };

  /** The words of the item with this number on the current screen. */
  const labelOf = (number: string): string =>
    itemLabel(
      screen?.split('\n').find(line => line.startsWith(`${number} [`)) ?? '',
    );

  const makePlan = async (request: string): Promise<Plan | null> => {
    const {messages, carry} = past(options.history);
    return parsePlan(
      await ask(
        [
          message('system', systemPrompt()),
          ...messages,
          message(
            'user',
            [
              notes && renderKept(notes),
              `${carry}PEDIDO NOVO: ${task}`,
              trail.length > 0 && `Já feito: ${trail.join(' ')}`,
              request,
            ]
              .filter(Boolean)
              .join('\n'),
          ),
        ],
        planSchema(),
      ),
    );
  };

  const stopEngine = () => stopQuietly(() => engine.stopCompletion?.());
  signal.addEventListener('abort', stopEngine);
  try {
    notes?.clearDraft(resume?.notes);
    if (!plan) {
      plan = (await makePlan('Use "planejar", só com o que ainda falta.')) ?? {
        goal: '',
        wantsAnswer: true,
        stages: [task],
      };
    }
    if (!resume && !signal.aborted) {
      const missing = ({goal, stages}: Plan) =>
        forgotten(task, [goal, ...stages, ...trail].join(' '));
      let lost = missing(plan);
      if (lost.length > 0) {
        const again = await makePlan(
          `Seu plano esqueceu: ${lost.join(', ')}. Use "planejar" de novo, com tudo o que foi pedido.`,
        );
        if (again && missing(again).length < lost.length) {
          plan = again;
          lost = missing(plan);
        }
      }
      if (lost.length > 0) {
        notes?.write(`Não esquecer: ${lost.join(', ')}`);
      }
    }
    ahead = [...plan.stages];
    const {wantsAnswer} = plan;
    if (!screen && !signal.aborted) {
      await look();
    }

    let turnsHere = 0;
    let changes = 0;
    let invalid = 0;
    let mustChange = '';
    if (resume) {
      warning =
        'Você tinha parado aqui. Se o que a pessoa disse depois muda as etapas, "encaixa":"nao".';
    }
    const seen = new Map<string, number>();
    const next = () => {
      done.push({
        stage: ahead.shift()!,
        result: brief(trail.at(-1) ?? '', 60),
      });
      trail = [];
      warning = '';
      turnsHere = 0;
    };

    for (
      let turn = 0;
      turn < MAX_TURNS && ahead.length > 0 && !signal.aborted;
      turn++
    ) {
      const stage = ahead[0]!;
      checkpoint();
      options.onStage?.(done.length + 1, done.length + ahead.length, stage);
      if (++turnsHere > MAX_STAGE_TURNS) {
        mustChange ||=
          'Esta etapa não está terminando. Troque por etapas menores ou por outro caminho.';
      }
      if (mustChange && ++changes > MAX_CHANGES) {
        break;
      }
      const isLast = ahead.length === 1;
      const now = situation(
        mustChange
          ? `${mustChange} Em "etapas", escreva só o que fazer no lugar da etapa [AGORA].`
          : 'Faça só a etapa [AGORA]. Se apareceu algo inesperado, "encaixa":"nao" e, em "etapas", o que fazer antes dela. "terminou":"sim" se este passo completa a etapa.',
      );
      const written = await ask(
        now.messages,
        stageSchema({
          onlyChange: mustChange !== '',
          canAnswer: isLast && wantsAnswer,
          targets: now.targets,
          fields: now.fields,
        }),
        mustChange ? UNSTUCK_TEMPERATURE : undefined,
      );
      if (signal.aborted) {
        break;
      }

      const {fits, stages, keepRest, finished} = parseStage(written);
      if (!fits && stages.length > 0) {
        if (!mustChange && ++changes > MAX_CHANGES) {
          break;
        }
        const merged = mergeStages(ahead, stages, {
          keep: keepRest,
          stuck: mustChange !== '',
        });
        if (merged) {
          ahead = merged;
          trail = [];
          turnsHere = 0;
        }
        warning = merged
          ? 'Você acabou de mudar as etapas.'
          : 'Essas etapas já estão na lista: faça a [AGORA].';
        mustChange = '';
        continue;
      }
      mustChange = '';
      warning = '';
      jot(parseNote(written));

      const sequence = parseSequence(written);
      const action = sequence ? sequence[0]! : parseAction(written);
      if (written.includes('"etapa_feita"')) {
        next();
        continue;
      }
      if (!action) {
        if (++invalid > 2) {
          break;
        }
        warning = 'Sua última resposta veio no formato errado.';
        continue;
      }
      if (action.acao === 'responder') {
        if (isLast) {
          next();
          notes?.saveJob(null);
          return finish(action.texto);
        }
        // An engine that ignores the format must not end the order early.
        warning = 'Ainda há etapas. Continue.';
        continue;
      }
      if (!isAndroidAction(action)) {
        if (action.acao === 'anotar') {
          jot(action.texto);
          warning = 'Já anotado.';
        }
        continue;
      }

      const actions = sequence ?? [action];
      const actedAt = Date.now();
      const report: ActionReport = await runSequence(actions, {
        act,
        confirm: options.confirm,
        signal,
        onAction: options.onAction,
      });
      options.onStep?.({modelMs: 0, actionMs: Date.now() - actedAt});
      if (signal.aborted) {
        break;
      }
      acted = true;
      const before = screen;
      let after = report.screen ?? screen;
      const unchanged = () => before !== undefined && after === before;
      const shouldChange = actions.some(({acao}) => CHANGES_SCREEN.has(acao));
      if (shouldChange && report.ok && unchanged()) {
        await new Promise(resolve => setTimeout(resolve, LATE_SCREEN_MS));
        after =
          (await act({acao: 'ler_tela'}).catch(() => null))?.screen ?? after;
      }
      // Said to be done, but the phone shows otherwise.
      const still = shouldChange && report.ok && unchanged();
      trail.push(
        `${brief(report.message, 90)}${still ? ' A tela não mudou.' : ''}`,
      );
      if (
        before &&
        actions.length === 1 &&
        action.acao === 'tocar' &&
        (still || !report.ok) &&
        labelOf(action.alvo)
      ) {
        const place = screenKey(before);
        const here = useless.get(place) ?? new Map<string, number>();
        const label = labelOf(action.alvo);
        useless.set(place, here.set(label, (here.get(label) ?? 0) + 1));
      }
      change = screenChange(before, after);
      screen = after;
      page = report.page ?? '';
      wide = actions.at(-1)!.acao === 'ler_tela';
      if (report.refused) {
        notes?.saveJob(null);
        return finish('Tudo bem, deixei como estava.');
      }

      const state = `${JSON.stringify(actions)}|${report.message}|${report.screen ?? ''}`;
      const repeats = (seen.get(state) ?? 0) + 1;
      seen.set(state, repeats);
      if (repeats > 1) {
        mustChange = 'Você já fez isso e nada mudou. Tente outro caminho.';
        continue;
      }
      // One stage left, to say the answer, still sees the page itself.
      if (page && ahead.length > (wantsAnswer ? 2 : 1)) {
        // The page will be gone by the time the other stages need it.
        const note = await ask(
          situation(
            'Use "anotar": em uma frase, o que desta página importa ao pedido.',
          ).messages,
          noteSchema(),
        );
        const kept = parseAction(note);
        if (kept?.acao === 'anotar') {
          jot(kept.texto);
        }
        next();
        page = '';
        await look();
        continue;
      }
      if (report.ok && !still && (finished || page)) {
        next();
      }
    }

    if (ahead.length === 0) {
      notes?.saveJob(null);
    } else {
      checkpoint();
    }
    if (signal.aborted) {
      return {...finish(''), acted};
    }
    if (ahead.length === 0 && !wantsAnswer) {
      return finish('Pronto.');
    }
    const incomplete = ahead.length > 0;
    const written = await ask(
      situation(
        incomplete
          ? 'Não deu para terminar. Use "responder" para dizer à pessoa, em poucas palavras, o que foi feito e onde parou.'
          : 'Tudo feito. Use "responder" com o que está acima, em poucas palavras.',
        // The answer comes from the notes, so here they have most of the room.
        PAGE_CHARS,
      ).messages,
      answerSchema(),
    );
    if (signal.aborted) {
      return finish('');
    }
    const answer = parseAction(written);
    const said =
      answer?.acao === 'responder' ? answer.texto : partialAnswer(written);
    if (incomplete) {
      return finish(
        `${said || 'Não consegui terminar essa tarefa.'} Se quiser, peça para eu continuar.`,
      );
    }
    return finish(said || 'Pronto.');
  } finally {
    signal.removeEventListener('abort', stopEngine);
  }
};
