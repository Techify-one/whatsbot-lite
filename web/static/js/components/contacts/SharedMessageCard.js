import { h } from 'preact';
import htm from 'htm';
import { sharedContactsOf, sharedContactCaption, sharedLocationOf } from '../../services/sharedMessages.js';

const html = htm.bind(h);

export function SharedContactCard({ message, content, onOpenContact = null }) {
  const cards = sharedContactsOf(message, content);
  if (!cards.length) return html`<span>${content || 'Contato compartilhado sem dados disponíveis'}</span>`;
  const caption = sharedContactCaption(content);
  return html`<div class="wa-shared-card-list">${cards.map((card, index) => html`
    <section key=${index} class="wa-shared-card" aria-label=${card.count ? 'Contatos compartilhados' : 'Contato compartilhado'}>
      <div class="wa-shared-contact-info">
        <span class="wa-shared-contact-avatar" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4.42 0-8 2-8 4.5V21h16v-2.5c0-2.5-3.58-4.5-8-4.5z"/></svg>
        </span>
        <div class="min-w-0">
          <div class="wa-shared-title">${card.name}</div>
          <div class="wa-shared-subtitle">${card.phone || (card.count ? `${card.count} contatos · números indisponíveis no histórico` : 'Número não informado')}</div>
        </div>
      </div>
      ${card.digits ? (onOpenContact && card.digits.startsWith('55') ? html`
        <button type="button" class="wa-shared-action" onClick=${() => onOpenContact(card.digits)}>Conversar</button>
      ` : html`
        <a class="wa-shared-action" href=${`https://wa.me/${card.digits}`} target="_blank" rel="noopener noreferrer">Abrir no WhatsApp</a>
      `) : null}
    </section>
  `)}${caption && !cards[0].count ? html`<span class="block">${caption}</span>` : null}</div>`;
}

export function SharedLocationCard({ message, content }) {
  const location = sharedLocationOf(message, content);
  if (!location) return html`<section class="wa-shared-card wa-shared-location-info">
    <div class="wa-shared-title">📍 Localização</div>
    <div class="wa-shared-subtitle">Coordenadas não disponíveis nesta mensagem.</div>
  </section>`;
  return html`<section class="wa-shared-card" aria-label=${location.title}>
    <iframe class="wa-shared-map" src=${location.embedUrl} title=${`Mapa: ${location.title}`}
      loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups"></iframe>
    <div class="wa-shared-location-info">
      <div class="wa-shared-title">📍 ${location.title}</div>
      ${location.description ? html`<div class="wa-shared-subtitle">${location.description}</div>` : null}
      ${location.live ? html`<div class="wa-shared-subtitle">Última posição recebida; não acompanha o deslocamento em tempo real.</div>` : null}
    </div>
    <a class="wa-shared-action" href=${location.mapsUrl} target="_blank" rel="noopener noreferrer">Abrir no Google Maps</a>
  </section>`;
}
