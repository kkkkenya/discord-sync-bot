// The pure part of the sender: which chat a name means. Tested in whatsapp/test/target.test.js.

const norm = (s) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

// chats: [{ id, name }]. `to` is a jid, an exact name (any case), or a piece of one that matches a single chat.
// Returns { chat } or { error, matches } so the caller can say why nothing was sent.
export function findChat(chats, to) {
  const want = norm(to);
  if (!want) return { error: 'No chat given (--to).', matches: [] };
  const byId = chats.find((c) => c.id === to.trim());
  if (byId) return { chat: byId };
  const exact = chats.filter((c) => norm(c.name) === want);
  if (exact.length === 1) return { chat: exact[0] };
  if (exact.length > 1) return { error: `${exact.length} chats are called "${to}". Use the id instead.`, matches: exact };
  const part = chats.filter((c) => norm(c.name).includes(want));
  if (part.length === 1) return { chat: part[0] };
  if (!part.length) return { error: `No chat matches "${to}".`, matches: [] };
  return { error: `${part.length} chats match "${to}". Be more specific or use the id.`, matches: part };
}

// A phone number (any format, country code first) as a WhatsApp jid, for messaging a person.
export function phoneJid(s) {
  const digits = (s || '').replace(/\D/g, '');
  return digits.length >= 9 ? `${digits}@s.whatsapp.net` : null;
}
