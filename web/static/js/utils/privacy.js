// Screen privacy: hides contact names and numbers in the panel (recording a
// video, sharing the screen). Only the DISPLAY changes; the data, the search on
// the server and what is sent to WhatsApp stay intact.
//
// Settings (config keys privacy_name_display / privacy_phone_display):
//   name:  'full' | 'first' (first name only) | 'hidden'
//   phone: 'full' | 'last4' (last four digits)  | 'hidden'

export const NAME_MODES = ['full', 'first', 'hidden'];
export const PHONE_MODES = ['full', 'last4', 'hidden'];

export const DEFAULT_PRIVACY = Object.freeze({ name: 'full', phone: 'full' });

export const HIDDEN_CONTACT_LABEL = 'Contato oculto';

// Reads the two config keys; anything unknown falls back to showing everything.
export function privacyFromConfig(config) {
  const name = config && config.privacy_name_display;
  const phone = config && config.privacy_phone_display;
  return {
    name: NAME_MODES.includes(name) ? name : 'full',
    phone: PHONE_MODES.includes(phone) ? phone : 'full',
  };
}

export function isPrivacyActive(privacy) {
  return !!privacy && (privacy.name !== 'full' || privacy.phone !== 'full');
}

// A saved "name" is sometimes just the number ("+55 85 99999-0000"): treat it
// as a phone, or hiding numbers would still leak it through the name.
export function looksLikePhoneText(text) {
  const s = String(text || '').trim();
  return /^[+\d\s().-]+$/.test(s) && s.replace(/\D/g, '').length >= 8;
}

export function maskPhone(phone, mode = 'full') {
  const s = String(phone || '').trim();
  if (!s || mode === 'full') return s;
  if (mode === 'hidden') return '';
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  return `•••• ${digits.slice(-4)}`;
}

export function maskName(name, mode = 'full', phoneMode = 'full') {
  const s = String(name || '').replace(/^~/, '').trim();
  if (!s) return '';
  if (looksLikePhoneText(s)) return maskPhone(s, phoneMode);
  if (mode === 'full') return s;
  if (mode === 'hidden') return '';
  return s.split(/\s+/)[0];
}

// What identifies an individual contact on screen:
//   title    → main line (name, else the number, else "Contato oculto")
//   subtitle → the number under the name (empty when it would repeat/leak)
//   nameShown → whether a real name is on screen (e.g. for the "WA" badge)
export function contactLabels(name, phone, privacy = DEFAULT_PRIVACY) {
  const p = privacy || DEFAULT_PRIVACY;
  const shownName = maskName(name, p.name, p.phone);
  const shownPhone = maskPhone(phone, p.phone);
  const nameShown = !!shownName && !looksLikePhoneText(String(name || '').replace(/^~/, ''));
  return {
    title: shownName || shownPhone || HIDDEN_CONTACT_LABEL,
    subtitle: shownName && shownPhone && shownName !== shownPhone ? shownPhone : '',
    nameShown,
  };
}

// Group title. A group name is not a person's name, so "first name only"
// keeps it whole; "hide names" hides it too. The fallback (the group id
// digits) follows the number setting.
export function groupTitle(groupName, phone, privacy = DEFAULT_PRIVACY) {
  const p = privacy || DEFAULT_PRIVACY;
  if (groupName && p.name !== 'hidden') return groupName;
  return (groupName ? '' : maskPhone(phone, p.phone)) || 'Grupo';
}

// Label of a person inside a group (sender of a bubble, @mention menu).
export function memberLabel(name, phone, privacy = DEFAULT_PRIVACY) {
  const p = privacy || DEFAULT_PRIVACY;
  return maskName(name, p.name, p.phone) || maskPhone(phone, p.phone) || 'Participante';
}
