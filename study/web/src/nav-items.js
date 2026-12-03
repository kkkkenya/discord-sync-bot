// The places in Crux, as plain data. Nav.jsx draws the bottom bar and the rail from BAR, and MoreSheet.jsx draws
// the grouped table from MORE. A `to` with {unit} is filled in with the unit you are on. A row with an `action` (Notes) opens a panel instead of a page.
export const BAR = [
  { id: 'study', label: 'Study', to: '#/study', icon: 'study' },
  { id: 'today', label: 'Today', to: '#/today', icon: 'today' },
  { id: 'units', label: 'Units', to: '#/units', icon: 'units' },
  { id: 'more', label: 'More', icon: 'more' },
];

export const MORE = [
  {
    group: 'Study',
    items: [
      { id: 'practise', label: 'Practise questions', desc: 'Work past-paper style questions and get marked', to: '#/practise', icon: 'practise' },
      { id: 'explain', label: 'Explain it', desc: 'Ask for a topic to be explained step by step', to: '#/practise/explain', icon: 'explain' },
      { id: 'timed', label: 'Timed paper', desc: 'Sit a full paper against the clock', to: '#/practise/timed', icon: 'paper' },
      { id: 'prompt', label: 'Prompt builder', desc: 'Build a question to take to any AI tutor', to: '#/deeper', icon: 'prompt' },
      { id: 'focus', label: 'Focus timer', desc: 'Study in timed blocks, alone or with friends', to: '#/focus', icon: 'timer' },
    ],
  },
  {
    group: 'Your material',
    items: [
      { id: 'files', label: 'Files', desc: 'Notes and past papers from the Study Hub', to: '#/files', icon: 'files' },
      { id: 'notes', label: 'Notes', desc: 'Pinned clips and notes for this unit', action: 'notes', icon: 'notes' },
      { id: 'import', label: 'Import notes', desc: 'Bring in notes from Obsidian or Notion', to: '#/settings', icon: 'import' },
      { id: 'addhub', label: 'Add to the Hub', desc: 'Share your own notes or papers with your unit', to: '#/add-to-hub', icon: 'plus' },
    ],
  },
  {
    group: 'Progress',
    items: [
      { id: 'insights', label: 'Insights', desc: 'See what you know and what to work on next', to: '#/insights', icon: 'insights' },
    ],
  },
  {
    group: 'Account',
    items: [
      { id: 'settings', label: 'Settings', desc: 'Your look, your units, your data and your plan', to: '#/settings', icon: 'settings' },
      { id: 'install', label: 'Install the app', desc: 'Put Crux on your home screen like any app', to: '#/settings', icon: 'install' },
      { id: 'signout', label: 'Sign out', desc: 'Leave Crux on this device', to: '/auth/logout', icon: 'signout' },
    ],
  },
];

// the page names (route.js) that sit under More, so More shows as the current place on them
export const MORE_PAGES = ['add-to-hub', 'practise', 'deeper', 'focus', 'room', 'files', 'insights'];
