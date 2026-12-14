// All chapters, in order. Each chapter file default-exports { chapter, levels }.
import ch1 from './ch1.js';
import ch2 from './ch2.js';
import ch3 from './ch3.js';
import ch4 from './ch4.js';
import ch5 from './ch5.js';
import ch6 from './ch6.js';

export const chapters = [ch1, ch2, ch3, ch4, ch5, ch6];
export const levels = chapters.flatMap((c) => c.levels);
export const levelById = (id) => levels.find((l) => l.id === id);
