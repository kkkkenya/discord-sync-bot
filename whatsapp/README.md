# WhatsApp reader

Copies files from the WhatsApp groups you pick into `Hub Dumper\Drop\WhatsApp\<group>\`. The drive dumper in `pc/` already watches Drop, so it sorts each file by unit code and kind, skips anything already on the server, and posts it.

- `start.bat` (or `npm start`): log in with a QR the first time, then copy new files and stop.
- `pick-groups.bat` (or `npm run groups`): change which groups it reads.
- `node src/index.js --code 2547XXXXXXXX`: log in by typing a code on the phone instead of scanning.
- `node src/index.js --watch`: stay running and copy new files as they arrive.
- `npm run dry-run`: list what it would copy.

The reader only reads. It never sends, reacts or marks chats as read, and it downloads one file at a time with a pause in between, at most 150 a run. Documents are always copied, photos only for groups where you said yes, and voice notes, videos and stickers are never copied.

Give a group the unit code as its folder name (for example `EMM 302`) when the whole group is about one unit. The dumper then files everything from it under that unit.

## Sending a message

`src/send.js` sends one text message from your WhatsApp, using the same login. It never sends without `--yes`: without it, it shows the chat it found and the message.

- `node src/send.js --list mech`: your groups whose name has "mech", with their ids.
- `node src/send.js --to "MechEs Engineering Hub" --file msg.txt`: preview.
- Add `--yes` to send. `--text "..."` works instead of `--file`, and `--phone 2547XXXXXXXX` sends to a person.

If the name matches more than one group, nothing is sent and it lists them, so use the id. Close the reader first: the two can't share the login at the same time.

The login lives in `data/auth`. To log out, remove the device under Linked devices on your phone, or delete that folder.

Unofficial WhatsApp clients break WhatsApp's terms of service, so the number could be banned.
