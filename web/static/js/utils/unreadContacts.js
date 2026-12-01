// Match the unread badges shown in the conversation list.
export function isUnreadContact(c) {
  return c.unread_count > 0 || c.unread_ai_count > 0 || !!c.has_unread_mention;
}

// `keepPhones` lists conversations opened while the filter was on. They stay in the
// list after being read, so the operator can go back and mark them unread again.
// The caller empties it when the filter is toggled.
export function filterUnreadContacts(contacts, unreadOnly, keepPhones = null) {
  if (!unreadOnly) return contacts;
  const keep = keepPhones && keepPhones.size ? keepPhones : null;
  return contacts.filter(c => isUnreadContact(c) || (keep !== null && keep.has(c.phone)));
}
