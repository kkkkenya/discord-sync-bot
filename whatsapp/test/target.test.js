import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findChat, phoneJid } from '../src/target.js';

const chats = [
  { id: '1@g.us', name: 'Mechanical Engineering 2024' },
  { id: '2@g.us', name: 'EMM 312 Fluids III' },
  { id: '3@g.us', name: 'Aerospace Community' },
  { id: '4@g.us', name: 'Aerospace Community' },
];

test('exact name, any case and spacing', () => {
  assert.equal(findChat(chats, '  emm 312   fluids iii ').chat.id, '2@g.us');
});

test('a unique piece of the name', () => {
  assert.equal(findChat(chats, 'mechanical').chat.id, '1@g.us');
});

test('a jid', () => {
  assert.equal(findChat(chats, '4@g.us').chat.id, '4@g.us');
});

test('two chats with the same name send nothing', () => {
  const r = findChat(chats, 'Aerospace Community');
  assert.equal(r.chat, undefined);
  assert.equal(r.matches.length, 2);
});

test('several partial matches send nothing', () => {
  const r = findChat(chats, 'e');
  assert.equal(r.chat, undefined);
  assert.match(r.error, /match/);
});

test('no match and empty name', () => {
  assert.match(findChat(chats, 'physics').error, /No chat/);
  assert.match(findChat(chats, '').error, /No chat given/);
});

test('phone numbers', () => {
  assert.equal(phoneJid('+254 712 345 678'), '254712345678@s.whatsapp.net');
  assert.equal(phoneJid('123'), null);
});
