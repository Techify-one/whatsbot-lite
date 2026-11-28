import { h } from 'preact';
import htm from 'htm';
const html = htm.bind(h);

// Task authorization is independent of the permanent conversation AI preference.
export function IntentAiBadge({ contact }) {
  if (!contact?.intent_ai_active) return null;
  const name = contact.intent_ai_name || 'Intenção';
  return html`<span class="inline-flex items-center gap-1 text-[10px] font-semibold text-wa-teal bg-wa-teal/10 rounded px-[5px] py-[1px] shrink-0" title=${'IA ativada temporariamente pela intenção: ' + name} aria-label=${'IA temporária: ' + name}>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
    IA temporária
  </span>`;
}
