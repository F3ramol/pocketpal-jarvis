import {
  getApps,
  runAndroidAction,
  type ActionReport,
} from '../core/AndroidActions';
import {parseFastCommand} from '../core/commands';
import {
  forgotten,
  mergeStages,
  renderStages,
  type DoneStage,
  type Job,
} from '../core/job';
import {makeHabit} from '../core/habits';
import {renderDraft} from '../core/notebook';
import {renderProfile} from '../core/profile';
import type {AndroidAction} from '../core/protocol';
import {
  compactScreen,
  itemLabel,
  mentionsStage,
  screenChange,
  screenKey,
  showsStage,
} from '../core/screen';
import {
  actGrammar,
  parseChange,
  parseCommand,
  parseStages,
  parseSteps,
  parseText,
  type Plan,
} from '../core/telegram';
import {normalize, phonetic, similarity} from '../core/text';
import {bestLines, inventedNumbers} from '../search/web';

import type {AgentOptions, AgentOutcome} from './agent';
import {
  actManual,
  checkManual,
  requests,
  rethinkManual,
  thinkManual,
} from './manuals';
import {lookUp, sayFrom} from './research';
import {runSequence} from './sequence';
import {conversation, then} from './talk';
import {
  ANSWER_TOKENS,
  clip,
  createMind,
  message,
  seconds,
  type Message,
  type Who,
} from './turn';

/** Turns of the model for the whole order. */
export const MAX_TURNS = 40;
/** Turns on one stage before it has to be broken into smaller ones. */
const MAX_STAGE_TURNS = 3;
const MAX_CHANGES = 5;
const MAX_INVALID = 3;
/** A step is short; whatever goes past this is the model rambling. */
const STEP_TOKENS = 120;
const SCREEN_CHARS = 1000;
const WIDE_CHARS = 2600;
const PAGE_CHARS = 1500;
const NOTE_CHARS = 700;
const CHECK_CHARS = 700;
/** Stages are a few words each. */
const PLAN_TOKENS = 160;
/** Less sure than this of which item to touch, it does not touch it. */
const DOUBT = 0.5;
/** Sure enough that something is missing to go back and do it. */
const MISSING = 0.7;
/** Questions to the person in one order: past it, they would do it faster. */
const MAX_QUESTIONS = 2;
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

/** A stage that says only this means the same in any app and any order. */
const OBVIOUS = new Set<string>([
  'abrir_app',
  'voltar',
  'inicio',
  'rolar',
  'sistema',
]);

/** The conversation the order came from, and the kind chosen in it. */
export interface Chosen {
  before: Message[];
  word: string;
}

const renderPlan = ({wantsAnswer, stages}: Plan): string =>
  `${wantsAnswer ? 'ver' : 'fazer'} ${stages.join(' > ')}`;

/** Whether two labels answer to the same word of the order: two Anas. */
const sameName = (a: string, b: string, order: string): boolean => {
  const said = new Set(
    normalize(order)
      .split(' ')
      .filter(word => word.length > 2),
  );
  const named = (label: string) =>
    normalize(label)
      .split(' ')
      .filter(word => said.has(word));
  const other = named(b);
  return normalize(a) !== normalize(b) && named(a).some(w => other.includes(w));
};

/** Which of the labels the person meant; null when it is neither, or both. */
const pickLabel = (reply: string, labels: readonly string[]): string | null => {
  const heard = normalize(reply).split(' ').map(phonetic);
  const scores = labels.map(
    label =>
      normalize(label)
        .split(' ')
        .filter(word =>
          heard.some(other => similarity(other, phonetic(word)) >= 0.75),
        ).length,
  );
  const best = Math.max(...scores);
  const first = scores.indexOf(best);
  return best > 0 && scores.lastIndexOf(best) === first
    ? labels[first]!
    : /^(?:[oa] )?primeir/.test(normalize(reply))
      ? labels[0]!
      : /^(?:[oa] )?(?:segund|outr)/.test(normalize(reply))
        ? (labels[1] ?? null)
        : null;
};

interface Situation {
  messages: Message[];
  /** Numbers of what is on the screen, and of the fields among it. */
  targets: string[];
  fields: string[];
}

/**
 * Carries out an order as a list of small stages. The list lives here, not in
 * the model: each turn it sees only where it is, its notes and the screen, and
 * writes the next step. It acts first; only when the code sees a reason are the stages
 * thought over again. The strong model is called only then: a plan that forgot
 * something, a stage that does not end, an item it is not sure of.
 */
export const runStages = async (
  options: AgentOptions,
  chosen: Chosen | null = null,
  resume: Job | null = null,
): Promise<AgentOutcome> => {
  const {signal, notes, web = true} = options;
  const mind = createMind(options);
  // Going on with an order: what was said now only adds to it.
  const task = resume?.task ?? options.task;
  const added = resume ? [...resume.added, options.task].slice(-2) : [];
  const act = options.act ?? runAndroidAction;
  const roomChars = Math.floor((options.contextTokens - ANSWER_TOKENS) * 2.8);
  let plan: Plan | null = resume
    ? {wantsAnswer: resume.wantsAnswer, stages: resume.ahead}
    : null;

  const done: DoneStage[] = resume ? [...resume.done] : [];
  let ahead: string[] = [];
  let acted = options.progress !== undefined;
  /** Whether anything but looking was done for this order. */
  let used = acted || (resume?.done.length ?? 0) > 0;
  let screen = options.progress?.screen;
  let page = '';
  let wide = false;
  /** What this stage already tried and what came of it. */
  let trail: string[] = options.progress ? [options.progress.message] : [];
  /** What the code has to tell the model about its last turn. */
  let warning = '';
  let change = screenChange(undefined, undefined);
  /** What was done, by the words of each item, to be done again next time. */
  const path: AndroidAction[] = [...(options.already ?? [])];
  /** False once anything went wrong: only a straight way is worth learning. */
  let clean = resume === null && options.progress?.ok !== false;
  let questions = 0;
  /** Per place, how often touching an item there did nothing. */
  const useless = new Map<string, Map<string, number>>();

  const look = async () => {
    screen = (await act({acao: 'ler_tela'}).catch(() => null))?.screen;
  };

  const finish = (answer: string): AgentOutcome => {
    mind.say(answer);
    return {
      answer,
      acted,
      // A plan that used nothing was a mistake: as an example in the history
      // it would only be repeated.
      ...(used
        ? {
            action: renderPlan({
              wantsAnswer: plan?.wantsAnswer ?? false,
              stages: [...done.map(({stage}) => stage), ...ahead],
            }),
          }
        : {}),
    };
  };

  /** Written at every turn: whatever happens next, it can go on from here. */
  const checkpoint = () =>
    notes?.saveJob({
      task,
      wantsAnswer: plan?.wantsAnswer ?? true,
      done,
      ahead,
      notes: [...notes.draft],
      added,
      at: Date.now(),
    });

  /** A note says which stage it came from, or "50" would mean nothing later. */
  const jot = (text: string) =>
    notes?.write(ahead[0] ? `${text} (${brief(ahead[0], 50)})` : text);

  /** Labels that were touched here more than once without any effect. */
  const deadEnds = (): string[] =>
    Array.from(useless.get(screenKey(screen ?? '')) ?? [])
      .filter(([, times]) => times >= MAX_USELESS)
      .map(([label]) => label);

  /** The words of the item with this number on the current screen. */
  const labelOf = (number: string): string =>
    itemLabel(
      screen?.split('\n').find(line => line.startsWith(`${number} [`)) ?? '',
    );

  /** Only what this stage needs: the window stays small however long it takes. */
  const situation = (request: string): Situation => {
    const about = `${ahead[0] ?? ''} ${task}`;
    const dead = deadEnds();
    const person = notes && renderProfile(notes.profile, about, 0);
    const before = [
      ...(person ? [person] : []),
      `Pedido: ${clip(task, 300)}`,
      ...added.map(words => `A pessoa disse depois: ${clip(words, 200)}`),
      `Etapas:\n${renderStages(done, ahead)}`,
    ];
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
    const system = actManual(web);
    const left =
      roomChars -
      system.length -
      [...before, ...after, request].join('\n').length -
      40;
    const pad = notes
      ? // The screen comes first: without it there is nothing to do.
        renderDraft(
          notes,
          about,
          Math.min(NOTE_CHARS, Math.max(150, left - 600)),
        )
      : '';
    const room = Math.max(400, left - pad.length);
    const seen = page
      ? `Texto da página:\n${bestLines(about, [page], Math.min(PAGE_CHARS, room)).join('\n')}`
      : screen
        ? `Tela agora:\n${compactScreen(
            screen,
            // What matters on the screen is this stage, not the whole order.
            about,
            Math.min(wide ? WIDE_CHARS : SCREEN_CHARS, room),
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
          [...before, ...(pad ? [pad] : []), ...after, seen, request].join(
            '\n',
          ),
        ),
      ],
      targets: numbers(/^(\d+) (?!\[campo secreto)/gm).filter(
        number => !dead.includes(labelOf(number)),
      ),
      fields: numbers(/^(\d+) \[campo\]/gm),
    };
  };

  /** Everything found for this order, for the voice to answer from. */
  const facts = (): string[] => [
    ...(notes?.draft ?? []),
    ...(page
      ? bestLines(task, [page], PAGE_CHARS)
      : (screen
          ? compactScreen(screen, task, SCREEN_CHARS).split('\n')
          : []
        ).map(itemLabel)),
  ];

  /** Asks the person, and keeps what they said with the order. */
  const askPerson = async (question: string): Promise<string | null> => {
    questions++;
    clean = false;
    const reply = (await options.askPerson?.(question)) ?? null;
    options.onLog?.(`Perguntei: ${question} ${reply ?? '(sem resposta)'}`);
    if (reply) {
      added.push(`${reply} (quando perguntei: ${question})`);
    }
    return reply;
  };
  const canAskPerson = () =>
    options.askPerson !== undefined && questions < MAX_QUESTIONS;

  notes?.clearDraft(resume?.notes);
  if (!plan) {
    let talk = chosen;
    if (!talk) {
      const before = conversation(task, options.history, notes, mind.two);
      const choice = await mind.choose(before, ['fazer', 'ver']);
      talk = {before, word: choice?.word ?? 'fazer'};
    }
    const {before, word} = talk;
    const writePlan = async (who: Who, warn = ''): Promise<string[]> =>
      parseStages(
        await mind.ask(
          then(
            before,
            word,
            [
              trail.length > 0 && `Já feito: ${trail.join(' ')}`,
              warn,
              requests.plan,
            ]
              .filter(Boolean)
              .join('\n'),
          ),
          {who, limit: PLAN_TOKENS},
        ),
      );
    const missing = (stages: string[]) =>
      forgotten(task, [...stages, ...trail].join(' '));
    let stages = await writePlan('fast');
    let left = missing(stages);
    if ((stages.length === 0 || left.length > 0) && !signal.aborted) {
      // The code sees that the plan is wrong: worth the strong model.
      const again = await writePlan(
        'strong',
        left.length > 0 ? `Não esqueça: ${left.join(', ')}.` : '',
      );
      if (
        again.length > 0 &&
        (stages.length === 0 || missing(again).length < left.length)
      ) {
        stages = again;
        left = missing(again);
      }
    }
    if (left.length > 0) {
      notes?.write(`Não esquecer: ${left.join(', ')}`);
    }
    plan = {
      wantsAnswer: word === 'ver',
      stages: stages.length > 0 ? stages : [task],
    };
  }
  ahead = [...plan.stages];
  const {wantsAnswer} = plan;
  if (!screen && !signal.aborted) {
    await look();
  }

  /** Another way for a stage that does not end; null when nothing new came. */
  const rethink = async (reason: string): Promise<string[] | null> => {
    clean = false;
    const dead = deadEnds();
    const written = await mind.ask(
      [
        message('system', rethinkManual),
        message(
          'user',
          [
            `Pedido: ${clip(task, 300)}`,
            ...added.map(words => `A pessoa disse depois: ${clip(words, 200)}`),
            `Etapas:\n${renderStages(done, ahead)}`,
            trail.length > 0 && `Já tentou:\n- ${trail.slice(-5).join('\n- ')}`,
            dead.length > 0 && `Não adianta tocar em: ${dead.join(', ')}.`,
            notes && renderDraft(notes, `${ahead[0]} ${task}`, NOTE_CHARS),
            reason,
            screen &&
              `Tela agora:\n${compactScreen(screen, `${ahead[0]} ${task}`, SCREEN_CHARS)}`,
            'Outro jeito de fazer a etapa [AGORA]:',
          ]
            .filter(Boolean)
            .join('\n'),
        ),
      ],
      {
        who: 'strong',
        limit: PLAN_TOKENS,
        // The strong one is new here; the fast one would repeat itself.
        ...(mind.two ? {} : {temperature: UNSTUCK_TEMPERATURE}),
      },
    );
    return mergeStages(ahead, parseStages(written), {keep: true, stuck: true});
  };

  /** Nothing was used and it is stuck: maybe it was never for the phone. */
  const answerInstead = async (): Promise<string | null> => {
    const need = await mind.choose(
      [
        message('system', checkManual),
        message(
          'user',
          `Pedido: ${clip(task, 300)}\nEste pedido precisa mexer no celular? Responda sim ou nao:`,
        ),
      ],
      ['sim', 'nao'],
    );
    if (need?.word !== 'nao' || signal.aborted) {
      return null;
    }
    return parseText(
      await mind.ask(
        [
          message('system', thinkManual),
          message(
            'user',
            [notes && renderProfile(notes.profile, task), task]
              .filter(Boolean)
              .join('\n'),
          ),
        ],
        {who: 'strong'},
      ),
    );
  };

  /** The stages still missing, once all of them were done; null when unsure. */
  const check = async (): Promise<string[] | null> => {
    const facts_ = [
      `Pedido: ${clip(task, 300)}`,
      ...added.map(words => `A pessoa disse depois: ${clip(words, 200)}`),
      `Feito:\n${renderStages(done, [])}`,
      screen && `Tela agora:\n${compactScreen(screen, task, CHECK_CHARS)}`,
    ]
      .filter(Boolean)
      .join('\n');
    const asked = (request: string) => [
      message('system', checkManual),
      message('user', `${facts_}\n${request}`),
    ];
    const verdict = await mind.choose(
      asked('O pedido foi cumprido? Responda sim ou nao:'),
      ['sim', 'nao'],
    );
    if (verdict?.word !== 'nao' || verdict.sure < MISSING || signal.aborted) {
      return [];
    }
    const known = new Set(done.map(({stage}) => normalize(stage)));
    const left = parseStages(
      await mind.ask(
        asked(
          'O que ainda falta fazer? Escreva só isso, uma etapa curta por linha. Se não falta nada, escreva: nada',
        ),
        {who: 'strong', limit: PLAN_TOKENS},
      ),
    ).filter(
      stage =>
        !/^nada\b/.test(normalize(stage)) && !known.has(normalize(stage)),
    );
    return left.length > 0 ? left : null;
  };

  let turnsHere = 0;
  let changes = 0;
  let checked = false;
  /** The strong model already helped to choose an item in this stage. */
  let helped = false;
  let doubtedPhone = false;
  let invalid = 0;
  let mustChange = '';
  /** Why it is giving up, in words for the person. */
  let gaveUp = '';
  /** All was done, and still it does not look like what was asked. */
  let unsure = false;
  if (resume) {
    warning =
      'Você tinha parado aqui. Se o que a pessoa disse depois muda as etapas, use trocar.';
  }
  /** Something was done in this stage, or by the steps just before it. */
  let worked = resume !== null;
  let manySteps = false;
  let looked = false;
  /** Rewriting twice in a row is thinking in circles: a step comes between. */
  let justChanged = false;
  const apps = await getApps().catch(() => []);
  const seen = new Map<string, number>();
  const next = () => {
    done.push({
      stage: ahead.shift()!,
      result: brief(trail.at(-1) ?? '', 60),
    });
    trail = [];
    warning = '';
    turnsHere = 0;
    worked = false;
    looked = false;
    helped = false;
  };
  /** Keeps steps by the words of each item: numbers change every time. */
  const record = (actions: AndroidAction[]) => {
    for (const action of actions) {
      const number = 'alvo' in action ? (action.alvo ?? '') : '';
      if (!/^\d+$/.test(number)) {
        path.push(action);
        continue;
      }
      const label = labelOf(number);
      const twins = (screen ?? '')
        .split('\n')
        .filter(line => itemLabel(line) === label);
      if (!label || twins.length > 1) {
        clean = false;
      }
      path.push({...action, alvo: label} as AndroidAction);
    }
  };
  const learn = () => {
    const habit = clean && !unsure && makeHabit(task, path, wantsAnswer);
    if (habit) {
      options.habits?.learn(habit);
      options.onLog?.('Guardei este caminho para a próxima vez.');
    }
  };
  const tooManyChanges = () => {
    if (++changes <= MAX_CHANGES) {
      return false;
    }
    gaveUp = `tentei ${MAX_CHANGES} caminhos diferentes`;
    return true;
  };

  for (let turn = 0; !signal.aborted; turn++) {
    if (ahead.length === 0) {
      // One stage says by itself whether it worked; several may miss a part.
      if (wantsAnswer || !used || done.length < 2 || checked) {
        break;
      }
      checked = true;
      const left = await check();
      if (left === null) {
        unsure = true;
      }
      ahead = left ?? [];
      if (ahead.length === 0) {
        break;
      }
      warning = 'Faltou isto para cumprir o pedido.';
    }
    if (turn >= MAX_TURNS) {
      gaveUp = `já dei ${MAX_TURNS} passos`;
      break;
    }
    const stage = ahead[0]!;
    checkpoint();
    options.onStage?.(done.length + 1, done.length + ahead.length, stage);
    if (++turnsHere > MAX_STAGE_TURNS) {
      mustChange ||=
        'Esta etapa não está terminando: precisa de passos menores ou de outro caminho.';
    }
    if (mustChange) {
      if (tooManyChanges()) {
        break;
      }
      if (!used && !doubtedPhone) {
        doubtedPhone = true;
        const said = await answerInstead();
        if (signal.aborted) {
          break;
        }
        if (said) {
          notes?.saveJob(null);
          return finish(said);
        }
      }
      const other = await rethink(mustChange);
      if (signal.aborted) {
        break;
      }
      ahead = other ?? ahead;
      warning = other
        ? 'Este é um jeito novo: o anterior não funcionou.'
        : 'O que você tentou não funcionou. Faça diferente.';
      mustChange = '';
      trail = [];
      turnsHere = 0;
      worked = false;
      helped = false;
      continue;
    }
    // "abrir o YouTube" needs no thinking: the code knows how. When it does
    // not work, the model takes over with what happened.
    const obvious =
      turnsHere === 1 && !resume ? parseFastCommand(stage, apps) : null;
    let actions: AndroidAction[];
    let finished = true;
    if (
      obvious?.kind === 'act' &&
      !obvious.rest &&
      OBVIOUS.has(obvious.action.acao)
    ) {
      actions = [obvious.action];
      warning = '';
    } else {
      const isLast = ahead.length === 1;
      // Saying it is done must rest on something: a step, a step of several
      // that went ahead, or the screen. Else a lazy model only pretends.
      const canSkip =
        worked ||
        manySteps ||
        showsStage(screen, stage) ||
        (looked && wantsAnswer && ahead.length <= 2);
      const canAnswer =
        isLast && wantsAnswer && (done.length > 0 || used || looked);
      // At first there is nothing to judge: act. New stages are offered only
      // after a step that did not finish this one, or when it begins on a
      // screen that has nothing to do with it.
      const canChange =
        !justChanged &&
        (turnsHere > 1 ||
          resume !== null ||
          change.fresh.length > 0 ||
          (done.length > 0 && !mentionsStage(screen, stage)));
      const now = situation(
        canChange
          ? 'Próximo passo da etapa [AGORA], ou antes, se algo atrapalha:'
          : 'Próximo passo da etapa [AGORA]:',
      );
      const format = actGrammar({
        canChange,
        canAnswer,
        canSkip,
        canLook: !wide,
        canAsk: canAskPerson(),
        web,
        targets: now.targets,
        fields: now.fields,
      });
      const step = (who: Who) =>
        mind.step(now.messages, format, now.targets, {
          who,
          limit: STEP_TOKENS,
        });
      let {written, aim} = await step('fast');
      if (signal.aborted) {
        break;
      }
      if (aim && aim.sure < DOUBT) {
        const [mine, other] = [
          /^\s*tocar (\d+)/.exec(written)?.[1],
          aim.rival,
        ].map(number => brief(labelOf(number ?? ''), 40));
        if (
          mine &&
          other &&
          canAskPerson() &&
          sameName(mine, other, [task, ...added].join(' '))
        ) {
          // Two Anas: only the person knows which.
          const reply = await askPerson(`É ${mine} ou ${other}?`);
          if (signal.aborted) {
            break;
          }
          if (!reply) {
            gaveUp = `fiquei em dúvida entre ${mine} e ${other}`;
            break;
          }
          const picked = pickLabel(reply, [mine, other]);
          if (!picked) {
            continue;
          }
          written = picked === mine ? written : `tocar ${aim.rival}; fim`;
        } else if (mind.two && !helped) {
          helped = true;
          ({written} = await step('strong'));
          if (signal.aborted) {
            break;
          }
        }
      }

      const changed = parseChange(written);
      if (changed) {
        if (tooManyChanges()) {
          break;
        }
        clean = false;
        const merged = mergeStages(ahead, changed.stages, {
          keep: changed.keep,
          stuck: false,
        });
        if (merged) {
          ahead = merged;
          trail = [];
          turnsHere = 0;
          worked = false;
        }
        warning = merged
          ? 'Você acabou de mudar as etapas.'
          : 'Essas etapas já estão na lista: faça a [AGORA].';
        justChanged = true;
        continue;
      }
      justChanged = false;
      warning = '';

      const command = parseCommand(written);
      if (command?.kind === 'falar') {
        if (!canAnswer) {
          // An engine that ignores the format must not end the order early.
          warning = 'Ainda falta fazer. Continue.';
          continue;
        }
        const evidence = [task, stage, ...facts()].join('\n');
        next();
        if (used && inventedNumbers(command.text, evidence).length > 0) {
          // The voice, below, answers again from what was found.
          break;
        }
        notes?.saveJob(null);
        learn();
        return finish(command.text);
      }
      if (command?.kind === 'perguntar') {
        if (!canAskPerson()) {
          warning = 'Não dá para perguntar mais. Escolha você.';
          continue;
        }
        const reply = await askPerson(command.text);
        if (signal.aborted) {
          break;
        }
        warning = reply
          ? 'A pessoa respondeu: use a resposta dela.'
          : 'A pessoa não respondeu. Escolha você.';
        turnsHere = 0;
        continue;
      }
      if (command?.kind === 'anotar') {
        jot(command.text);
        warning = 'Já anotado.';
        continue;
      }
      if (command?.kind === 'pesquisar') {
        clean = false;
        if (web) {
          options.onSearch?.(command.text);
        }
        const finding = await lookUp(
          command.text,
          `${command.text} (${task})`,
          {
            mind,
            signal,
            web,
            onLog: options.onLog,
            tools: options.searchTools,
          },
        );
        if (signal.aborted) {
          break;
        }
        trail.push(finding.text);
        if (finding.found) {
          used = true;
          jot(finding.text);
          next();
        } else {
          mustChange = finding.text;
        }
        continue;
      }
      const steps = parseSteps(written);
      if (!steps) {
        if (++invalid >= MAX_INVALID) {
          gaveUp = 'o modelo não escreveu um comando que eu entendesse';
          break;
        }
        warning = 'Sua última resposta não era um comando.';
        continue;
      }
      if (steps.actions.length === 0) {
        if (canSkip) {
          next();
        } else {
          warning = 'Nada foi feito nesta etapa ainda. Faça agora.';
        }
        continue;
      }
      ({actions, finished} = steps);
    }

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
    if (actions.every(({acao}) => acao === 'ler_tela')) {
      looked = true;
      // Looking is not doing: it never ends a stage.
      finished = false;
    } else {
      used = true;
      worked ||= report.ok;
      manySteps = report.ok && actions.length > 1;
    }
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
    const [first] = actions;
    if (first?.acao === 'ler_tela') {
      // Looking is not part of the way.
    } else if (!report.ok || (still && !showsStage(after, stage))) {
      clean = false;
    } else {
      record(actions);
    }
    if (
      before &&
      actions.length === 1 &&
      first?.acao === 'tocar' &&
      (still || !report.ok) &&
      labelOf(first.alvo)
    ) {
      const place = screenKey(before);
      const here = useless.get(place) ?? new Map<string, number>();
      const label = labelOf(first.alvo);
      useless.set(place, here.set(label, (here.get(label) ?? 0) + 1));
    }
    options.onLog?.(`${seconds(actedAt)} na tela: ${trail.at(-1)}`);
    change = screenChange(before, after);
    screen = after;
    page = report.page ?? '';
    wide = actions.at(-1)!.acao === 'ler_tela';
    if (report.refused) {
      notes?.saveJob(null);
      return finish('Tudo bem, deixei como estava.');
    }

    const state = `${JSON.stringify(actions)}|${report.message}|${report.screen ?? ''}|${report.page ?? ''}|${stage}`;
    const repeats = (seen.get(state) ?? 0) + 1;
    seen.set(state, repeats);
    if (repeats > 1) {
      mustChange = 'Você já fez isso e nada mudou. Tente outro caminho.';
      continue;
    }
    // One stage left, to say the answer, still sees the page itself.
    if (page && ahead.length > (wantsAnswer ? 2 : 1)) {
      clean = false;
      // The page will be gone by the time the other stages need it.
      const kept = await sayFrom(
        mind,
        `${task} (${stage})`,
        bestLines(`${stage} ${task}`, [page], PAGE_CHARS),
      );
      if (kept) {
        jot(kept);
      }
      next();
      page = '';
      await look();
      continue;
    }
    // Opening an app that was already open changes nothing, and is done.
    const there = !still || showsStage(screen, stage);
    if (report.ok && there && ((finished && worked) || page)) {
      next();
    }
  }

  if (signal.aborted) {
    if (ahead.length > 0) {
      checkpoint();
    }
    return finish('');
  }
  if (ahead.length > 0) {
    checkpoint();
    // The code knows why it stopped; the model would only make up a reason.
    const last = trail.at(-1) ?? done.at(-1)?.result;
    return finish(
      [
        `Parei em "${ahead[0]}": ${gaveUp}.`,
        last && `O último resultado foi: ${last}`,
        'Se quiser, peça para eu continuar.',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  notes?.saveJob(null);
  if (!wantsAnswer) {
    if (used) {
      learn();
    }
    return finish(
      !used
        ? 'Não mexi em nada no celular. Pode pedir de outro jeito?'
        : unsure
          ? 'Fiz as etapas, mas não tenho certeza de que ficou como você pediu. Dê uma olhada.'
          : 'Pronto.',
    );
  }
  const answer = await sayFrom(mind, task, facts());
  if (answer && !signal.aborted) {
    learn();
  }
  return finish(
    signal.aborted
      ? ''
      : (answer ?? 'Fiz as etapas, mas não achei a resposta na tela.'),
  );
};
