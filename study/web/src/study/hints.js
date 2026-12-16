// Rotating tips under "New session", like a loading screen. Plain words, one idea each.
export const HINTS = [
  'Hint: Crux adapts to how much prep time you have before your CAT',
  'Hint: tap + to add a photo of your notes',
  'Hint: add a past paper and the tutor will set questions like it',
  'Hint: say what you find hard, like "I’m weak on torsion", and Crux keeps track',
  'Hint: Practice mode gives you problems to work through, not lectures',
  'Hint: a short session each day beats one long night before the exam',
  'Hint: photos of handwritten notes work, so long as the writing is clear',
  'Hint: pick files from the Hub to learn straight from your unit’s material',
  'Hint: if the tutor goes too fast, say so and it will slow down',
  'Hint: pick Teach to learn a topic, or Practice to test yourself',
  'Hint: no unit code needed. Say a topic, like "integration by parts", and Crux finds the unit and its files',
];
export const pickHint = (n) => HINTS[((n % HINTS.length) + HINTS.length) % HINTS.length];
