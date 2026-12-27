import {
  getApps,
  runAndroidAction,
  type ActionReport,
} from '../core/AndroidActions';
import {makeHabit} from '../core/habits';
import {isConfused, isEcho} from '../core/grounded';
import {forgotten, type Job} from '../core/job';
import {renderDraft} from '../core/notebook';
import {renderProfile} from '../core/profile';
import {SYSTEM_COMMANDS, toAction, type AndroidAction} from '../core/protocol';
import {compactScreen, itemLabel, screenKey} from '../core/screen';
import {parseTyped, parseWords} from '../core/telegram';
import {normalize, phonetic, similarity} from '../core/text';
import {ScreenView, type ViewItem} from '../core/view';
import {bestLines} from '../search/web';

import type {AgentOptions, AgentOutcome} from './agent';
import {cycleManual, cycleRequests} from './manuals';
import {createTeller, phraseDone, phraseIdea, phraseQuestion} from './phrase';
import {lookUp, sayFrom} from './research';
import {runSequence} from './sequence';
import {conversation} from './talk';
import {
  ANSWER_TOKENS,
  clip,
  createMind,
  message,
  seconds,
  type Message,
  type Mind,
  type Who,
} from './turn';

/**
 * One order done as a loop: look, choose, touch, compare. There is no plan to
 * follow or to lose: at every turn the model sees the order in the person's
 * words, what was already done and the screen, and answers with one number.
 * The strong model chooses, when there is one; the code does all the rest.
 */

const MAX_TURNS = 40;
/** Turns without anything new before it admits that it is lost. */
const MAX_STALE = 7;
const MAX_INVALID = 3;
/** Changes told in a row before the whole screen is told again. */
const MAX_CHANGES = 5;
const SCREEN_CHARS = 1100;
const WIDE_CHARS = 2600;
const NOTE_CHARS = 600;
const FACT_CHARS = 1500;
const LINE_TOKENS = 60;
/** What was done, as far back as the model is reminded of. */
const SHOWN_DONE = 6;
/** Less sure than this between two alike, only the person knows. */
const DOUBT = 0.6;
/** Sure enough that something is missing to go back and do it. */
const MISSING = 0.7;
const MAX_QUESTIONS = 2;
/** A slow app may only be about to change. */
const LATE_SCREEN_MS = 700;
/** A choice that cost this much in one place is no longer offered there. */
const SPENT = 2;

const SEARCH = /\b(?:pesquis|busca|busque|buscar|procur|search|url|endereco)/;

const MOVES: Record<string, AndroidAction> = {
  voltar: {acao: 'voltar'},
  baixo: {acao: 'rolar', direcao: 'baixo'},
  cima: {acao: 'rolar', direcao: 'cima'},
  lado: {acao: 'passar', direcao: 'seguinte'},
  inicio: {acao: 'inicio'},
  enter: {acao: 'enter'},
};

const CHANGES_SCREEN = new Set<string>([
  'tocar',
  'segurar',
  'enter',
  'rolar',
  'passar',
  'voltar',
  'abrir_app',
  'abrir_site',
]);

const brief = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

const firstSentence = (text: string): string =>
  brief(/^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text, 90);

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

/** Which of the two the person meant; null when it is neither, or both. */
const pickLabel = (reply: string, labels: readonly string[]): number | null => {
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
    ? first
    : /^(?:[oa] )?primeir/.test(normalize(reply))
      ? 0
      : /^(?:[oa] )?(?:segund|outr)/.test(normalize(reply))
        ? 1
        : null;
};

/** The conversation the order came from, and the kind chosen in it. */
export interface Chosen {
  before: Message[];
  word: string;
}

export interface CycleExtra {
  chosen?: Chosen;
  resume?: Job;
  /** The order turned out not to be about the phone. */
  talk?: () => Promise<AgentOutcome>;
  mind?: Mind;
}

export const runCycle = async (
  options: AgentOptions,
  {chosen, resume, talk: justTalk, mind = createMind(options)}: CycleExtra = {},
): Promise<AgentOutcome> => {
  const {signal, notes, web = true, progress, onLog} = options;
  const act = options.act ?? runAndroidAction;
  const chooser: Who = mind.two ? 'strong' : 'fast';
  // Going on with an order: what was said now only adds to it.
  const task = resume?.task ?? options.task;
  const added = resume ? [...resume.added, options.task].slice(-2) : [];
  const done: string[] = resume ? [...resume.done] : [];
  if (progress) {
    done.push(firstSentence(progress.message));
  }

  const before =
    chosen?.before ?? conversation(task, options.history, notes, mind.two);
  let word = chosen?.word;
  if (resume) {
    word = resume.wantsAnswer ? 'ver' : 'fazer';
  }
  if (!word) {
    const choice = await mind.choose(before, ['fazer', 'ver'], chooser);
    word = choice?.word ?? 'fazer';
  }
  const wantsAnswer = word === 'ver';

  const roomChars = Math.floor((options.contextTokens - ANSWER_TOKENS) * 2.8);
  const size = (messages: Message[]) =>
    messages.reduce((sum, {content}) => sum + String(content).length, 0);
  /**
   * What was already read stays read: the turns go on in the conversation
   * where the kind was chosen, unless it would take most of the window.
   */
  const base: Message[] =
    size(before) < roomChars * 0.45
      ? [...before, message('assistant', word)]
      : [];
  const manual = cycleManual(web);
  const tellStep = createTeller(mind, task, options.onSay);

  const view = new ScreenView();
  let screen = progress?.screen;
  let talk: Message[] = [];
  /** Changes told since the whole screen was. */
  let changes = 0;
  let wide = false;
  /** What came of the last turn, for the model. */
  let result = progress?.ok === false ? progress.message : '';
  let warning = resume ? 'Você tinha parado aqui. Continue.' : '';
  let page = '';

  /** Whether anything but looking was done for this order. */
  let used = progress !== undefined || (resume?.done.length ?? 0) > 0;
  let checked = false;
  let unsure = false;
  let retried = false;
  let questions = 0;
  let invalid = 0;
  let stale = 0;
  /** Why it is giving up, in words for the person. */
  let gaveUp = '';
  let answer = '';
  let finished = false;
  /** It was a question after all, and is answered. */
  let isQuestion = false;

  /** What was done, by the words of each item, to be done again next time. */
  const path: AndroidAction[] = [...(options.already ?? [])];
  /** False once anything went wrong: only a straight way is worth learning. */
  let clean = resume === undefined && progress?.ok !== false;
  /** What each choice already cost, by place. */
  const spent = new Map<string, Map<string, number>>();
  const places = new Set<string>();

  const apps = await getApps().catch(() => []);
  const order = ` ${normalize([task, ...added].join(' '))} `;
  /** Apps named in the order are offered by name. */
  const named = apps
    .map(({label}) => label.replace(/\s+/g, ' ').trim())
    .filter(
      label =>
        normalize(label).length > 2 && order.includes(` ${normalize(label)} `),
    )
    .slice(0, 3);

  const place = () => screenKey(screen ?? '');
  const keyOf = (choice: string) => {
    const item = view.at(choice);
    return item ? `${item.kind} ${item.name}` : choice;
  };
  const spend = (where: string, key: string, cost: number) => {
    const here = spent.get(where) ?? new Map<string, number>();
    spent.set(where, here.set(key, (here.get(key) ?? 0) + cost));
  };
  const isSpent = (choice: string) =>
    (spent.get(place())?.get(keyOf(choice)) ?? 0) >= SPENT;

  const look = async () => {
    screen = (await act({acao: 'ler_tela'}).catch(() => null))?.screen;
  };

  /** Written at every turn: whatever happens next, it can go on from here. */
  const checkpoint = () =>
    notes?.saveJob({
      task,
      wantsAnswer,
      done: done.slice(-20),
      notes: [...notes.draft],
      added,
      at: Date.now(),
    });

  const finish = (text: string): AgentOutcome => {
    mind.say(text);
    return {answer: text, acted: used, ...(used ? {action: word} : {})};
  };

  /** Everything that must stay in view, whatever is on the screen. */
  const board = (): string => {
    const hidden = Math.max(0, done.length - SHOWN_DONE);
    const about = notes && renderProfile(notes.profile, task, 0);
    return [
      about,
      `Pedido da pessoa: "${clip(task, 300)}"`,
      ...added.map(words => `Depois ela disse: "${clip(words, 200)}"`),
      done.length > 0
        ? `Já feito${hidden > 0 ? ` (e mais ${hidden} antes)` : ''}:\n${done
            .slice(hidden)
            .map((step, i) => `${hidden + i + 1}. ${step}`)
            .join('\n')}`
        : 'Ainda não fiz nada.',
      notes && renderDraft(notes, task, NOTE_CHARS),
    ]
      .filter(Boolean)
      .join('\n');
  };

  const canAskPerson = () =>
    options.askPerson !== undefined && questions < MAX_QUESTIONS;

  const choices = (): string[] => {
    const filled = view.items.some(
      ({kind, label}) => kind === 'campo' && / = ".*"$/.test(label),
    );
    const open = normalize(view.app);
    const all: Array<string | false> = [
      ...view.touchable.map(({id}) => String(id)),
      ...named
        .filter(label => normalize(label) !== open)
        .map(label => `abrir ${label}`),
      'app',
      'voltar',
      'baixo',
      'cima',
      'lado',
      'inicio',
      'ler',
      'anotar',
      filled && 'enter',
      view.items.some(({kind}) => kind === 'botão') && 'segurar',
      'sistema',
      web && 'site',
      'pesquisar',
      canAskPerson() && 'perguntar',
      view.hidesSome && !wide && 'mais',
      justTalk !== undefined && !used && 'conversar',
      (used || wantsAnswer) && 'pronto',
    ];
    return all.filter(
      (choice): choice is string => choice !== false && !isSpent(choice),
    );
  };

  /** The next question to the model: only what it has not read yet. */
  const describe = () => {
    if (
      changes >= MAX_CHANGES ||
      size(talk) > roomChars * 0.8 ||
      (wide && changes > 0)
    ) {
      view.forget();
    }
    const glance = view.look(
      screen ?? '',
      [task, ...added].join(' '),
      Math.min(wide ? WIDE_CHARS : SCREEN_CHARS, roomChars / 3),
    );
    const news = [result, warning].filter(Boolean).join(' ');
    const ask = named.some(label => normalize(label) !== normalize(view.app))
      ? cycleRequests.next(named)
      : cycleRequests.next();
    if (glance.whole || talk.length === 0) {
      changes = 0;
      const text = [board(), news, glance.text, ask].filter(Boolean).join('\n');
      talk =
        base.length > 0
          ? [...base, message('user', `${manual}\n\n${text}`)]
          : [message('system', manual), message('user', text)];
      onLog?.(`Vi: ${glance.text.replace(/\n/g, ' | ')}`);
    } else {
      changes++;
      talk = [
        ...talk,
        message('user', [news, glance.text, ask].filter(Boolean).join('\n')),
      ];
      onLog?.(`Mudou: ${glance.text.replace(/\n/g, ' | ')}`);
    }
    result = '';
    warning = '';
  };

  /** A few words that go with the choice just made. */
  const words = async (
    request: string,
    parse: (raw: string) => string = parseWords,
  ): Promise<string> => {
    talk = [...talk, message('user', request)];
    const chose = String(talk.at(-2)?.content ?? '');
    let written = parse(
      await mind.ask(talk, {who: chooser, limit: LINE_TOKENS}),
    );
    if (isEcho(written, [chose]) && !order.includes(` ${normalize(chose)} `)) {
      // Small models say the name of the command again: that is no answer.
      written = '';
    }
    talk = [...talk, message('assistant', written || '-')];
    return written;
  };

  /** One of a few, that goes with the choice just made. */
  const which = async (
    request: string,
    options_: readonly string[],
  ): Promise<string | null> => {
    talk = [...talk, message('user', request)];
    const picked = await mind.choose(talk, options_, chooser);
    talk = [...talk, message('assistant', picked?.word ?? '-')];
    return picked?.word ?? null;
  };

  const jot = (text: string) => {
    notes?.write(text);
    stale = 0;
  };

  /**
   * With one model, what it answers in between goes on in the same
   * conversation: a new one would cost reading all of this again.
   */
  const thread = (): Message[] | undefined => {
    if (mind.two || size(talk) > roomChars * 0.6) {
      return undefined;
    }
    talk = [...talk];
    return talk;
  };

  /** What this screen, or the page just read, says about the order. */
  const learnFrom = async (lines: string[]): Promise<boolean> => {
    const found = await sayFrom(mind, task, lines, thread());
    if (found) {
      jot(found);
      done.push(`Descobri: ${brief(found, 90)}`);
      warning = 'Se isto já responde o pedido inteiro, diga pronto.';
    }
    return found !== null;
  };

  const screenLines = (): string[] =>
    compactScreen(screen ?? '', task, FACT_CHARS)
      .split('\n')
      .map(itemLabel)
      .filter(Boolean);

  const askPerson = async (question: string): Promise<string | null> => {
    questions++;
    clean = false;
    const reply = (await options.askPerson?.(question)) ?? null;
    onLog?.(`Perguntei: ${question} ${reply ?? '(sem resposta)'}`);
    if (reply && isConfused(reply)) {
      // It was the question that was bad, not the person's answer.
      questions = MAX_QUESTIONS;
      return null;
    }
    if (reply) {
      added.push(`${reply} (quando perguntei: ${question})`);
      done.push(`Perguntei "${question}" e a pessoa disse "${reply}"`);
      stale = 0;
    }
    return reply;
  };

  /** Keeps a step by the words of its item: numbers change every time. */
  const record = (actions: AndroidAction[], item?: ViewItem) => {
    for (const action of actions) {
      if ('alvo' in action && action.alvo && item) {
        const twins = view.items.filter(({name}) => name === item.name);
        clean &&= twins.length === 1;
        path.push({...action, alvo: item.name} as AndroidAction);
      } else {
        path.push(action);
      }
    }
  };

  /** Touches the phone, and sees what came of it. */
  const perform = async (
    actions: AndroidAction[],
    choice: string,
    item?: ViewItem,
  ): Promise<ActionReport> => {
    const where = place();
    const key = item ? `${item.kind} ${item.name}` : choice;
    const actedAt = Date.now();
    const report = await runSequence(actions, {
      act,
      confirm: options.confirm,
      signal,
      // The person hears and sees the words of the item, not its number.
      onAction: action => {
        const step =
          item && 'alvo' in action && action.alvo
            ? ({...action, alvo: item.name} as AndroidAction)
            : action;
        options.onAction(step);
        tellStep(step);
      },
    });
    options.onStep?.({modelMs: 0, actionMs: Date.now() - actedAt});
    if (signal.aborted) {
      return report;
    }
    used = true;
    begun = done.length > 1;
    const was = screen;
    screen = report.screen ?? screen;
    const shouldChange = actions.some(({acao}) => CHANGES_SCREEN.has(acao));
    if (shouldChange && report.ok && was !== undefined && screen === was) {
      await new Promise(resolve => setTimeout(resolve, LATE_SCREEN_MS));
      const later = (await act({acao: 'ler_tela'}).catch(() => null))?.screen;
      screen = later ?? screen;
    }
    const still = shouldChange && report.ok && screen === was;
    const isTouch = actions[0]?.acao === 'tocar';
    // What works may be needed again, but not forever.
    spend(where, key, still || !report.ok ? (isTouch ? 1 : SPENT) : 0.5);
    if (still) {
      result = `${report.message} Mas nada mudou na tela.`;
      done.push(`${firstSentence(report.message)} Nada mudou.`);
    } else {
      result = report.message;
      done.push(
        `${report.ok ? '' : 'Não deu: '}${firstSentence(report.message)}`,
      );
    }
    if (still || !report.ok) {
      clean = false;
    } else {
      record(actions, item);
    }
    const now = place();
    if (!places.has(now) || (report.ok && actions[0]?.acao === 'digitar')) {
      stale = 0;
    }
    places.add(now);
    onLog?.(`${seconds(actedAt)} na tela: ${done.at(-1)}`);
    wide = false;
    return report;
  };

  // --- The loop ---

  notes?.clearDraft(resume?.notes);
  let begun = false;
  /** The light model says the idea while the strong one looks at the screen. */
  const opening =
    options.onSay && !progress && !resume && mind.two
      ? phraseIdea(mind, task)
          .then(idea => {
            if (idea && !begun && !signal.aborted) {
              options.onSay!(idea);
            }
          })
          .catch(() => {})
      : undefined;
  if (!opening && !progress) {
    options.onSay?.(
      resume
        ? 'Continuando de onde parei.'
        : wantsAnswer
          ? 'Vou dar uma olhada.'
          : 'Deixa comigo.',
    );
  }
  if (!screen && !signal.aborted) {
    await look();
  }
  places.add(place());

  for (let turn = 1; !signal.aborted; turn++) {
    if (turn > MAX_TURNS) {
      gaveUp = `já dei ${MAX_TURNS} passos`;
      break;
    }
    if (++stale > MAX_STALE) {
      gaveUp = 'fiquei rodando no mesmo lugar';
      break;
    }
    checkpoint();
    options.onTurn?.(turn);
    describe();
    const words_ = choices();
    const choice = await mind.choose(talk, words_, chooser);
    if (signal.aborted) {
      break;
    }
    if (!choice) {
      if (++invalid >= MAX_INVALID) {
        gaveUp = 'o modelo não respondeu com uma escolha que eu entendesse';
        break;
      }
      talk = [...talk, message('assistant', '-')];
      warning = 'Responda só com um número da tela ou uma das palavras.';
      continue;
    }
    if (choice.word === 'perguntar' && choice.rival && choice.sure < DOUBT) {
      // A question has to be worth interrupting the person.
      choice.word = choice.rival;
      delete choice.rival;
    }
    talk = [...talk, message('assistant', choice.word)];
    let item = view.at(choice.word);

    const rival = choice.rival ? view.at(choice.rival) : undefined;
    if (
      item &&
      rival &&
      choice.sure < DOUBT &&
      canAskPerson() &&
      sameName(item.name, rival.name, [task, ...added].join(' '))
    ) {
      // Two Anas: only the person knows which.
      const labels = [item.name, rival.name].map(name => brief(name, 40));
      const reply = await askPerson(`É ${labels[0]} ou ${labels[1]}?`);
      if (signal.aborted) {
        break;
      }
      if (!reply) {
        gaveUp = `fiquei em dúvida entre ${labels[0]} e ${labels[1]}`;
        break;
      }
      const picked = pickLabel(reply, labels);
      if (picked === null) {
        warning = `A pessoa respondeu: "${reply}".`;
        continue;
      }
      item = picked === 0 ? item : rival;
    }

    let report: ActionReport | null = null;
    if (item?.kind === 'campo') {
      const text = await words(cycleRequests.type(item.name), parseTyped);
      if (signal.aborted) {
        break;
      }
      if (!text) {
        spend(place(), keyOf(choice.word), 1);
        warning = 'Faltou o texto.';
        continue;
      }
      const isSearch = SEARCH.test(normalize(item.name));
      report = await perform(
        [
          {acao: 'digitar', texto: text, alvo: item.android},
          // Typing in a search box is only half of searching.
          ...(isSearch ? [{acao: 'enter'} as const] : []),
        ],
        choice.word,
        item,
      );
    } else if (item) {
      report = await perform(
        [{acao: 'tocar', alvo: item.android}],
        choice.word,
        item,
      );
    } else if (MOVES[choice.word]) {
      report = await perform([MOVES[choice.word]!], choice.word);
      if (choice.word === 'voltar') {
        clean = false;
      }
    } else if (choice.word.startsWith('abrir ')) {
      report = await perform(
        [{acao: 'abrir_app', app: choice.word.slice('abrir '.length)}],
        choice.word,
      );
    } else {
      switch (choice.word) {
        case 'app':
        case 'site': {
          const isApp = choice.word === 'app';
          const name = await words(
            isApp ? cycleRequests.app : cycleRequests.site,
          );
          const action = toAction(
            isApp
              ? {acao: 'abrir_app', app: name}
              : {acao: 'abrir_site', url: name},
          );
          if (signal.aborted) {
            break;
          }
          if (!action) {
            spend(place(), choice.word, 1);
            warning = 'Faltou o nome.';
            continue;
          }
          report = await perform([action], `${choice.word} ${name}`);
          if (!report.ok) {
            spend(place(), choice.word, 1);
          }
          break;
        }
        case 'segurar': {
          const number = await which(
            cycleRequests.hold,
            view.touchable.map(({id}) => String(id)),
          );
          const held = number ? view.at(number) : undefined;
          if (signal.aborted) {
            break;
          }
          spend(place(), 'segurar', 1);
          if (held) {
            report = await perform(
              [{acao: 'segurar', alvo: held.android}],
              `segurar ${held.name}`,
              held,
            );
          }
          break;
        }
        case 'sistema': {
          const command = await which(cycleRequests.system, SYSTEM_COMMANDS);
          const value =
            command === 'timer' || command === 'alarme'
              ? await words(
                  command === 'timer'
                    ? cycleRequests.timer
                    : cycleRequests.alarm,
                )
              : '';
          const action = toAction({
            acao: 'sistema',
            comando: command,
            valor: value,
          });
          if (signal.aborted) {
            break;
          }
          spend(place(), 'sistema', 1);
          if (action) {
            report = await perform([action], `sistema ${command}`);
            if (report.ok) {
              await look();
            }
          }
          break;
        }
        case 'ler': {
          report = await perform([{acao: 'ler_pagina'}], choice.word);
          spend(place(), 'ler', 1);
          if (signal.aborted || !report.page) {
            break;
          }
          page = report.page;
          const found = await learnFrom(bestLines(task, [page], FACT_CHARS));
          if (!found) {
            warning = 'O que a página diz não responde o pedido.';
          }
          // Reading scrolled it.
          await look();
          break;
        }
        case 'anotar': {
          clean = false;
          spend(place(), 'anotar', SPENT);
          if (!(await learnFrom(screenLines()))) {
            warning = 'Esta tela não responde o pedido.';
          }
          break;
        }
        case 'pesquisar': {
          clean = false;
          spend(place(), 'pesquisar', 1);
          const query = (await words(cycleRequests.search)) || task;
          if (signal.aborted) {
            break;
          }
          if (web) {
            options.onSearch?.(query);
          }
          const finding = await lookUp(query, `${query} (${task})`, {
            mind,
            signal,
            web,
            onLog,
            tools: options.searchTools,
            thread: thread(),
          });
          if (signal.aborted) {
            break;
          }
          if (!used && named.length === 0) {
            // Nothing was touched yet: maybe this was all that was wanted.
            const need = await which(cycleRequests.needsPhone, ['sim', 'nao']);
            if (need === 'nao') {
              isQuestion = true;
              answer = finding.text;
              finished = true;
              break;
            }
          }
          result = finding.text;
          if (finding.found) {
            used = true;
            jot(finding.text);
            done.push(`Pesquisei "${brief(query, 60)}"`);
          }
          break;
        }
        case 'perguntar': {
          const missing = await words(cycleRequests.question);
          if (signal.aborted) {
            break;
          }
          if (!missing) {
            // It cannot say what it wants to know: then it is no question.
            questions = MAX_QUESTIONS;
            warning = 'Não precisa perguntar. Escolha você.';
            break;
          }
          const question = await phraseQuestion(mind, task, missing);
          if (signal.aborted) {
            break;
          }
          const reply = await askPerson(question);
          warning = reply
            ? `A pessoa respondeu: "${reply}".`
            : 'A pessoa não respondeu. Escolha você.';
          break;
        }
        case 'mais':
          wide = true;
          view.forget();
          break;
        case 'conversar':
          notes?.saveJob(null);
          await opening;
          return justTalk!();
        case 'pronto': {
          const made = [...done, ...(notes?.draft ?? [])].join(' ');
          const left = forgotten(task, made);
          if (!checked && used && (done.length > 1 || left.length > 0)) {
            checked = true;
            talk = [
              ...talk,
              message('user', cycleRequests.check(clip(task, 300), left)),
            ];
            const verdict = await mind.choose(talk, ['nao', 'sim'], chooser);
            if (signal.aborted) {
              break;
            }
            talk = [...talk, message('assistant', verdict?.word ?? 'nao')];
            if (verdict?.word === 'sim') {
              if (verdict.sure >= MISSING) {
                warning = 'Então ainda falta uma parte do pedido. Faça agora.';
                stale = 0;
                break;
              }
              unsure = true;
            }
          }
          if (wantsAnswer) {
            const found = await sayFrom(
              mind,
              task,
              [
                ...(notes?.draft ?? []),
                ...(page ? bestLines(task, [page], FACT_CHARS) : []),
                ...screenLines(),
              ],
              thread(),
            );
            if (signal.aborted) {
              break;
            }
            if (!found && !retried) {
              retried = true;
              warning =
                'A resposta não está no que você achou nem nesta tela. Procure em outro lugar.';
              break;
            }
            finished = true;
            answer = found ?? '';
            break;
          }
          finished = true;
          break;
        }
      }
    }
    if (signal.aborted || finished) {
      break;
    }
    if (report?.refused) {
      notes?.saveJob(null);
      return finish('Tudo bem, deixei como estava.');
    }
  }

  begun = true;
  await opening;
  if (signal.aborted) {
    checkpoint();
    return finish('');
  }
  if (!finished) {
    checkpoint();
    // The code knows why it stopped; the model would only make up a reason.
    return finish(
      [
        `Parei${view.app ? ` em ${view.app}` : ''}: ${gaveUp}.`,
        done.length > 0 && `A última coisa foi: ${done.at(-1)}`,
        'Se quiser, me diga como seguir, ou peça para eu continuar.',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  notes?.saveJob(null);
  if (isQuestion) {
    return {...finish(answer), action: undefined};
  }
  const habit =
    clean && used && !unsure && (!wantsAnswer || answer)
      ? makeHabit(task, path, wantsAnswer)
      : null;
  if (habit) {
    options.habits?.learn(habit);
    onLog?.('Guardei este caminho para a próxima vez.');
  }
  if (wantsAnswer) {
    return finish(answer || 'Procurei, mas não achei a resposta na tela.');
  }
  return finish(
    !used
      ? 'Não mexi em nada no celular. Pode pedir de outro jeito?'
      : unsure
        ? 'Acho que terminei, mas não tenho certeza de que ficou como você pediu. Dê uma olhada.'
        : mind.two
          ? await phraseDone(mind, task, done)
          : 'Pronto.',
  );
};
