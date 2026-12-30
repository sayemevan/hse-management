import { normalizeSearchText, searchWords } from '@hse/shared';

export interface TextPart {
  text: string;
  match: boolean;
}

/**
 * US-079: the parts of a text that match the search, in its original spelling: a search for
 * "احمد" marks "أحمد". Every character is folded by the same rule as the stored search key.
 */
export function matchParts(text: string, search: string): TextPart[] {
  const words = searchWords(search);
  if (words.length === 0 || text === '') return [{ text, match: false }];
  const characters = [...text];
  let folded = '';
  /** For each place in `folded`: the character it comes from. */
  const origin: number[] = [];
  characters.forEach((character, index) => {
    const plain = /^\s$/.test(character) ? ' ' : normalizeSearchText(character);
    for (let i = 0; i < plain.length; i += 1) origin.push(index);
    folded += plain;
  });
  const marked = new Array<boolean>(characters.length).fill(false);
  for (const word of words)
    for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + word.length)) {
      const first = origin[at] ?? 0;
      const last = origin[at + word.length - 1] ?? first;
      for (let i = first; i <= last; i += 1) marked[i] = true;
    }
  const parts: TextPart[] = [];
  characters.forEach((character, index) => {
    // A mark on a letter (tashkeel) goes with its letter.
    const match = marked[index] ?? false;
    const joined = match || (normalizeSearchText(character) === '' && !/\s/.test(character) && (marked[index - 1] ?? false));
    if (joined) marked[index] = true;
    const previous = parts.at(-1);
    if (previous?.match === joined) previous.text += character;
    else parts.push({ text: character, match: joined });
  });
  return parts;
}
