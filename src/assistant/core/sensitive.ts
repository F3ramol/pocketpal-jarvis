import {lang} from './lang';
import {normalize} from './text';

export type Risk = 'free' | 'confirm' | 'blocked';

/** Money leaves the account: always the person's own tap. */
const BLOCKED =
  /^(pagar?|pague|comprar?|compre|transferir|transfira|finalizar compra|fazer pix|pix|buy|purchase|pay|transfer|checkout|place order|subscribe|assinar)\b/;

/** Leaves the phone or cannot be undone: done after a spoken "sim". */
const CONFIRM =
  /^(enviar?|envie|mandar?|publicar?|publique|postar?|compartilhar agora|apagar?|excluir|deletar|remover|desinstalar|confirmar?|ligar para|formatar|redefinir|restaurar|sair da conta|cancelar (conta|assinatura|pedido|plano)|send|submit|publish|post|delete|remove|uninstall|confirm|erase|reset)\b/;

/** Long labels are content (a chat preview, a headline), not a button. */
const MAX_BUTTON_WORDS = 6;

export const riskOf = (label: string): Risk => {
  const plain = normalize(label);
  if (!plain || plain.split(' ').length > MAX_BUTTON_WORDS) {
    return 'free';
  }
  if (BLOCKED.test(plain)) {
    return 'blocked';
  }
  return CONFIRM.test(plain) ? 'confirm' : 'free';
};

/** null when the answer is neither a yes nor a no. */
export const parseYesNo = (text: string): boolean | null => {
  const plain = normalize(text);
  if (/\b(nao|cancela|cancelar|para|pare|deixa|negativo|nunca)\b/.test(plain)) {
    return false;
  }
  // In Portuguese "no" is "in the", so the English words count only in English.
  if (lang() === 'en') {
    if (/\b(no|nope|cancel|stop|don t|dont|do not|never)\b/.test(plain)) {
      return false;
    }
    if (
      /^(yes|yeah|yep|sure|ok|okay|go ahead|do it|send it|confirm|of course|right)\b/.test(
        plain,
      )
    ) {
      return true;
    }
  }
  if (
    /^(sim|pode|confirma|confirmo|confirmado|ok|okay|claro|isso|manda|envia|vai|positivo|com certeza|beleza|yes)\b/.test(
      plain,
    )
  ) {
    return true;
  }
  return null;
};
