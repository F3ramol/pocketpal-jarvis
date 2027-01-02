import {calculate} from './calculator';
import {parseNumber} from './number';
import type {AndroidAction} from './protocol';
import {lang} from './lang';
import {findApp, normalize, type AppEntry} from './text';

/**
 * Orders understood without the model, so they run at once. Anything that is
 * not clearly one of these returns null and goes to the model.
 */
export type FastCommand =
  | {kind: 'act'; action: AndroidAction; done: string; rest?: string}
  | {kind: 'say'; text: string}
  | {kind: 'keep'; text: string}
  | {kind: 'notes'}
  | {kind: 'forget'}
  | {kind: 'stop'};

const two = (n: number) => String(n).padStart(2, '0');

const parseTimer = (plain: string): number | null => {
  const match =
    /^(?:(?:coloca|coloque|bota|bote|cria|crie|inicia|inicie|poe|marca|marque|programa|programe) )?(?:um |uma )?(?:timer|taimer|temporizador|contagem) (?:de |para |pra )?(.+?) (segundos?|minutos?|horas?)( e meia)?$/.exec(
      plain,
    );
  if (!match) {
    return null;
  }
  const amount = match[1] === 'meia' ? 0.5 : parseNumber(match[1]!);
  if (amount === null) {
    return null;
  }
  const unit = match[2]!.startsWith('s')
    ? 1
    : match[2]!.startsWith('m')
      ? 60
      : 3600;
  const seconds = Math.round((amount + (match[3] ? 0.5 : 0)) * unit);
  return seconds > 0 && seconds <= 86400 ? seconds : null;
};

const parseAlarm = (plain: string): string | null => {
  const match =
    /^(?:me acorda|me acorde|(?:(?:coloca|coloque|bota|bote|cria|crie|poe|marca|marque|programa|programe) )?(?:um |o )?(?:alarme|despertador)) (?:para |pra |as |a |para as |pras |pra as )+(.+?)( da manha| da tarde| da noite)?$/.exec(
      plain,
    );
  if (!match) {
    return null;
  }
  const time = match[1]!
    .replace(/\bhoras?\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (time === 'meio dia') {
    return '12:00';
  }
  if (time === 'meia noite') {
    return '00:00';
  }
  const digits = /^(\d{1,2})(?: e meia| (?:e )?(\d{1,2}))?$/.exec(time);
  let hour: number | null;
  let minute = 0;
  if (digits) {
    hour = Number(digits[1]);
    minute = / e meia$/.test(time) ? 30 : Number(digits[2] ?? 0);
  } else {
    const [first, ...others] = time.split(' e ');
    hour = parseNumber(first!);
    if (others.length > 0) {
      const rest = others.join(' e ');
      const value = rest === 'meia' ? 30 : parseNumber(rest);
      if (value === null) {
        return null;
      }
      minute = value;
    }
  }
  if (hour === null) {
    return null;
  }
  if (/tarde|noite/.test(match[2] ?? '') && hour < 12) {
    hour += 12;
  }
  return hour < 24 && minute < 60 ? `${two(hour)}:${two(minute)}` : null;
};

const SIMPLE: Array<[RegExp, AndroidAction, string]> = [
  [/^(volta|volte|voltar)( (para )?(a )?tela anterior| uma tela)?$/, {acao: 'voltar'}, 'Voltei.'],
  [/^((vai|va|ir|volta|volte) (para |pra |pro )?(o |a )?)?(tela inicial|home|inicio)$/, {acao: 'inicio'}, 'Pronto.'],
  [/^(rola|role|rolar|desce|desca|descer)( (a |para |pra )*(tela|pagina|baixo))*$/, {acao: 'rolar', direcao: 'baixo'}, 'Pronto.'],
  [/^((sobe|suba|subir)( (a |para |pra )*(tela|pagina|cima))*|(rola|role|rolar)( a (tela|pagina))? (para|pra) cima)$/, {acao: 'rolar', direcao: 'cima'}, 'Pronto.'],
  [/^(liga|ligue|acende|acenda|ligar) (a )?(lanterna|luz do celular)$/, {acao: 'sistema', comando: 'lanterna_ligar'}, 'Lanterna ligada.'],
  [/^(desliga|desligue|apaga|apague|desligar) (a )?(lanterna|luz do celular)$/, {acao: 'sistema', comando: 'lanterna_desligar'}, 'Lanterna desligada.'],
  [/^(aumenta|aumente|sobe|suba|aumentar) (o )?(volume|som)$/, {acao: 'sistema', comando: 'volume_aumentar'}, 'Aumentei.'],
  [/^(diminui|diminua|abaixa|abaixe|baixa|baixe|diminuir) (o )?(volume|som)$/, {acao: 'sistema', comando: 'volume_diminuir'}, 'Diminuí.'],
  [/^(tira|tire|silencia|silencie|muta|mute|corta) (o )?(volume|som)?$/, {acao: 'sistema', comando: 'volume_mudo'}, 'Som desligado.'],
  [/^(pausa|pause|pausar)( (a |o )?(musica|video|som))?$/, {acao: 'sistema', comando: 'midia_pausar'}, 'Pausei.'],
  [/^(continua|continue|retoma|retome|da play|toca|toque) (a |o )?(musica|video)$/, {acao: 'sistema', comando: 'midia_tocar'}, 'Tocando.'],
  [/^((proxima|pula|pule|passa|passe)( (a |de |essa )?(musica|faixa))?)$/, {acao: 'sistema', comando: 'midia_proxima'}, 'Próxima.'],
  [/^((volta|volte) (a )?(musica|faixa)|(musica|faixa) anterior)$/, {acao: 'sistema', comando: 'midia_anterior'}, 'Anterior.'],
  [/^(abre|abra|mostra|mostre|ver) (as |minhas |as minhas )?notificacoes$/, {acao: 'sistema', comando: 'notificacoes'}, 'Pronto.'],
  [/^(abre|abra|mostra|mostre) (os )?(apps |aplicativos )?recentes$/, {acao: 'sistema', comando: 'recentes'}, 'Pronto.'],
  [/^(bloqueia|bloqueie|trava|trave) (o |a )?(celular|tela|telefone)$/, {acao: 'sistema', comando: 'bloquear_tela'}, 'Bloqueando.'],
  [/^(tira|tire|faz|faca) (um |uma )?(print|captura|captura de tela|screenshot)( da tela)?$/, {acao: 'sistema', comando: 'captura_de_tela'}, 'Captura feita.'],
  [/^(abre|abra) (as )?(configuracoes|ajustes) (de|do) (wi fi|wifi)$/, {acao: 'sistema', comando: 'config_wifi'}, 'Pronto.'],
  [/^(abre|abra) (as )?(configuracoes|ajustes) (de|do) bluetooth$/, {acao: 'sistema', comando: 'config_bluetooth'}, 'Pronto.'],
]; // prettier-ignore

const OPEN =
  /^(?:(?:eu )?(?:quero|queria|preciso) )?(?:abre|abra|abrir|acessa|acesse|acessar|inicia|inicie|entra n|entre n|entrar n|vai n|va n)\s*(?:o|a|os|as)?\s+(?:app |aplicativo |site )?(?:do |da |de )?(.+)$/i;

const SITE = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i;

const youtubeSearch = (query: string): AndroidAction => ({
  acao: 'abrir_site',
  url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
});

const webSearch = (query: string): AndroidAction => ({
  acao: 'abrir_site',
  url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
});

const SEARCH_VERB =
  /^(?:pesquisa|pesquise|pesquisar|busca|busque|buscar|procura|procure|procurar)\s+(?:por\s+|sobre\s+)?(.+)$/i;

const parseSearch = (spoken: string): FastCommand | null => {
  const match = SEARCH_VERB.exec(spoken);
  if (!match) {
    return null;
  }
  const where =
    /^(.+?)\s+(?:no|na|pelo|pela)\s+(you\s?tube|google|navegador)$/i.exec(
      match[1]!,
    );
  if (where) {
    const query = where[1]!;
    return /tube/i.test(where[2]!)
      ? {
          kind: 'act',
          action: youtubeSearch(query),
          done: `Buscando ${query} no YouTube.`,
        }
      : {kind: 'act', action: webSearch(query), done: `Pesquisando ${query}.`};
  }
  // Without a place the person wants the answer, not a page to read.
  return null;
};

const parseOpen = (spoken: string, apps: AppEntry[]): FastCommand | null => {
  const match = OPEN.exec(spoken);
  if (!match) {
    return null;
  }
  const target = match[1]!.replace(/\s+ponto\s+/gi, '.').trim();
  if (SITE.test(target)) {
    return {
      kind: 'act',
      action: {acao: 'abrir_site', url: target},
      done: `Abrindo ${target}.`,
    };
  }
  const split =
    /^(.+?)(?:\s*,\s*(?:e\s+)?(?:depois\s+)?|\s+e\s+(?:depois\s+)?)(.+)$/i.exec(
      target,
    );
  const whole = findApp(target, apps);
  // An app may have "e" in its name, so the whole phrase is tried first.
  const app = whole ?? (split ? findApp(split[1]!, apps) : null);
  if (!app) {
    return null;
  }
  const rest = whole ? undefined : split?.[2]?.trim();
  if (rest && /youtube/i.test(app.label)) {
    const query =
      /^(?:pesquis\w*|busc\w*|procur\w*|toc\w*|coloc\w*|bot\w*)\s+(?:por\s+)?(.+)$/i.exec(
        rest,
      );
    if (query) {
      return {
        kind: 'act',
        action: youtubeSearch(query[1]!),
        done: `Buscando ${query[1]} no YouTube.`,
      };
    }
  }
  return {
    kind: 'act',
    action: {acao: 'abrir_app', app: app.packageName},
    done: `Abrindo ${app.label}.`,
    ...(rest ? {rest} : {}),
  };
};

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado']; // prettier-ignore
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']; // prettier-ignore

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; // prettier-ignore
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']; // prettier-ignore

export const spokenDate = (now: Date): string =>
  lang() === 'en'
    ? `${WEEKDAYS_EN[now.getDay()]}, ${MONTHS_EN[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`
    : `${WEEKDAYS[now.getDay()]}, ${now.getDate()} de ${MONTHS[now.getMonth()]} de ${now.getFullYear()}`;

const spokenTime = (now: Date): string => {
  const hour = now.getHours();
  if (lang() === 'en') {
    return `It is ${hour}:${two(now.getMinutes())}.`;
  }
  const minute = now.getMinutes();
  const hours = `${hour === 1 || hour === 0 ? 'É' : 'São'} ${hour} hora${hour <= 1 ? '' : 's'}`;
  return minute
    ? `${hours} e ${minute} minuto${minute === 1 ? '' : 's'}.`
    : `${hours}.`;
};

/** Drops the wake word and courtesy, keeping the original spelling. */
export const cleanOrder = (text: string): string =>
  text
    .trim()
    .replace(/[.!?…]+$/g, '')
    .replace(
      /^(?:(?:ei|oi|ok|okay|ol[áa]|hey|hi)[\s,]+)?j[aá]rvis[\s,.!]*/i,
      '',
    )
    .replace(
      /^(?:por favor|você pode|voce pode|pode|consegue|quero que você|quero que voce|please|can you|could you|would you)[\s,]+/i,
      '',
    )
    .replace(/[\s,]+(?:por favor|pra mim|para mim|a[íi]|please|for me)$/i, '')
    .trim();

/** Said in either language, whichever is chosen. */
const STOP =
  /^(para|pare|parar|cancela|cancelar|deixa|deixa pra la|esquece|nada|tchau|obrigado|obrigada|so isso|stop|cancel|never mind|nevermind|nothing|bye|thanks|thank you|that s all|thats all)$/;
const FORGET =
  /^(?:(?:comeca|comece|inicia|inicie|abre|abra) (?:uma )?)?(?:nova conversa|conversa nova)$|^(?:esquece|esqueca|limpa|limpe) (?:a |essa |nossa |toda a )?conversa$|^(?:(?:start|begin|open) (?:a )?)?new (?:chat|conversation)$|^(?:forget|clear) (?:the |this |our )?(?:chat|conversation)$/;

const SIMPLE_EN: Array<[RegExp, AndroidAction, string]> = [
  [/^(go )?back$/, {acao: 'voltar'}, 'Done.'],
  [/^(go )?(to )?(the )?home( screen)?$/, {acao: 'inicio'}, 'Done.'],
  [/^scroll( the (screen|page))? down$/, {acao: 'rolar', direcao: 'baixo'}, 'Done.'],
  [/^scroll( the (screen|page))? up$/, {acao: 'rolar', direcao: 'cima'}, 'Done.'],
  [/^(turn on|switch on) (the )?(flashlight|torch)$|^(turn|switch) (the )?(flashlight|torch) on$/, {acao: 'sistema', comando: 'lanterna_ligar'}, 'Flashlight on.'],
  [/^(turn off|switch off) (the )?(flashlight|torch)$|^(turn|switch) (the )?(flashlight|torch) off$/, {acao: 'sistema', comando: 'lanterna_desligar'}, 'Flashlight off.'],
  [/^(turn up|raise) (the )?volume$|^volume up$/, {acao: 'sistema', comando: 'volume_aumentar'}, 'Turned up.'],
  [/^(turn down|lower) (the )?volume$|^volume down$/, {acao: 'sistema', comando: 'volume_diminuir'}, 'Turned down.'],
  [/^mute( the (sound|volume))?$/, {acao: 'sistema', comando: 'volume_mudo'}, 'Muted.'],
  [/^pause( the (music|video))?$/, {acao: 'sistema', comando: 'midia_pausar'}, 'Paused.'],
  [/^(next|skip)( (song|track))?$/, {acao: 'sistema', comando: 'midia_proxima'}, 'Next.'],
  [/^previous( (song|track))?$/, {acao: 'sistema', comando: 'midia_anterior'}, 'Previous.'],
  [/^(open|show)( (my|the))? notifications$/, {acao: 'sistema', comando: 'notificacoes'}, 'Done.'],
  [/^lock( the)? (phone|screen)$/, {acao: 'sistema', comando: 'bloquear_tela'}, 'Locking.'],
  [/^take a (screenshot|screen shot)$/, {acao: 'sistema', comando: 'captura_de_tela'}, 'Screenshot taken.'],
]; // prettier-ignore

/** English: the few orders that need no model; the rest goes to it. */
const parseEnglish = (
  spoken: string,
  plain: string,
  apps: AppEntry[],
  now: Date,
): FastCommand | null => {
  if (
    /^(?:(?:read|show|list) (?:me )?(?:my |your |the )?notes|what did you (?:note|keep))$/.test(
      plain,
    )
  ) {
    return {kind: 'notes'};
  }
  const kept = /^(?:note|remember|keep in mind)(?: that)?[\s,:]+(.+)$/i.exec(
    spoken,
  );
  if (kept) {
    return {kind: 'keep', text: kept[1]!};
  }
  if (
    /^(what time is it|what s the time|whats the time|tell me the time)( now)?$/.test(
      plain,
    )
  ) {
    return {kind: 'say', text: spokenTime(now)};
  }
  if (
    /^(what day is (it )?today|what s the date( today)?|whats the date( today)?|what is the date( today)?)$/.test(
      plain,
    )
  ) {
    return {kind: 'say', text: `Today is ${spokenDate(now)}.`};
  }
  for (const [pattern, action, done] of SIMPLE_EN) {
    if (pattern.test(plain)) {
      return {kind: 'act', action, done};
    }
  }
  const open =
    /^(?:open|launch|start)\s+(?:the\s+)?(?:app\s+|site\s+)?(.+)$/i.exec(
      spoken,
    );
  if (!open) {
    return null;
  }
  const target = open[1]!.replace(/\s+dot\s+/gi, '.').trim();
  if (SITE.test(target)) {
    return {
      kind: 'act',
      action: {acao: 'abrir_site', url: target},
      done: `Opening ${target}.`,
    };
  }
  const app = findApp(target, apps);
  return app
    ? {
        kind: 'act',
        action: {acao: 'abrir_app', app: app.packageName},
        done: `Opening ${app.label}.`,
      }
    : null;
};

export const parseFastCommand = (
  text: string,
  apps: AppEntry[],
  now: Date = new Date(),
): FastCommand | null => {
  const spoken = cleanOrder(text);
  const plain = normalize(spoken);
  if (!plain) {
    return null;
  }
  if (STOP.test(plain)) {
    return {kind: 'stop'};
  }
  if (FORGET.test(plain)) {
    return {kind: 'forget'};
  }
  if (lang() === 'en') {
    return parseEnglish(spoken, plain, apps, now);
  }
  if (
    /^(?:(?:le|leia|ler|mostra|mostre|me diz|quais sao) (?:as |suas |minhas |as suas |as minhas )?(?:notas|anotacoes)(?: guardadas)?|o que (?:voce|vc) (?:anotou|guardou))$/.test(
      plain,
    )
  ) {
    return {kind: 'notes'};
  }
  const kept =
    /^(?:anota|anote|guarda|guarde|memoriza|memorize|lembra|lembre)(?:\s+a[íi])?(?:\s+(?:que|isso))[\s,:]+(.+)$/i.exec(
      spoken,
    );
  if (kept) {
    return {kind: 'keep', text: kept[1]!};
  }
  if (
    /^(que horas (sao|e)( agora)?|me diz as horas|me diga as horas)$/.test(
      plain,
    )
  ) {
    return {kind: 'say', text: spokenTime(now)};
  }
  if (
    /^(que dia (e|eh) hoje|qual (e )?a data( de hoje)?|hoje (e|eh) que dia)$/.test(
      plain,
    )
  ) {
    return {kind: 'say', text: `Hoje é ${spokenDate(now)}.`};
  }
  const result = calculate(spoken);
  if (result !== null) {
    return {kind: 'say', text: result};
  }
  for (const [pattern, action, done] of SIMPLE) {
    if (pattern.test(plain)) {
      return {kind: 'act', action, done};
    }
  }
  const seconds = parseTimer(plain);
  if (seconds !== null) {
    return {
      kind: 'act',
      action: {acao: 'sistema', comando: 'timer', valor: String(seconds)},
      done: 'Timer iniciado.',
    };
  }
  const alarm = parseAlarm(plain);
  if (alarm !== null) {
    return {
      kind: 'act',
      action: {acao: 'sistema', comando: 'alarme', valor: alarm},
      done: `Alarme marcado para ${alarm}.`,
    };
  }
  const typed = /^(?:digita|digite|digitar)\s+(.+)$/i.exec(spoken);
  // "digita oi e envia" is two steps.
  if (
    typed &&
    !/\s+e\s+(?:envi|mand|pesquis|busc|apert|cli[cq]|d[áa]\s+enter)/i.test(
      typed[1]!,
    )
  ) {
    return {
      kind: 'act',
      action: {acao: 'digitar', texto: typed[1]!},
      done: 'Digitei.',
    };
  }
  const tapped =
    /^(?:clica|clique|clicar|aperta|aperte|toca|toque|tocar)\s+(?:em|no|na|nos|nas|o|a)\s+(?:bot[ãa]o\s+(?:de\s+)?)?(.+)$/i.exec(
      spoken,
    );
  if (
    tapped &&
    !/\s+e\s+/i.test(tapped[1]!) &&
    !/^(?:toca|toque|tocar)\s+[oa]\s/i.test(spoken)
  ) {
    return {
      kind: 'act',
      action: {acao: 'tocar', alvo: tapped[1]!},
      done: 'Pronto.',
    };
  }
  return parseSearch(spoken) ?? parseOpen(spoken, apps);
};

/** Steps that mean the same inside any app; a search, for one, does not. */
export const parseNextStep = (
  rest: string,
  apps: AppEntry[],
): Extract<FastCommand, {kind: 'act'}> | null => {
  const next = parseFastCommand(rest, apps);
  return next?.kind === 'act' && next.action.acao !== 'abrir_site'
    ? next
    : null;
};
