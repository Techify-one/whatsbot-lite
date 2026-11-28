// Match the unread badges shown in the conversation list.
export function filterUnreadContacts(contacts, unreadOnly) {
  return unreadOnly
    ? contacts.filter(c => c.unread_count > 0 || c.unread_ai_count > 0 || c.has_unread_mention)
    : contacts;
}
