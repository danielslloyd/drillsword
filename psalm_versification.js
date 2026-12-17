/**
 * Renumber the Psalms of a source text to English (ESV) verse numbering,
 * so that the game's references, scoring and ESV glosses line up.
 *
 * Hebrew and Latin number the Psalms differently from English Bibles:
 *  - Superscriptions ("A Psalm of David, when he fled...") are verse 1, or
 *    verses 1-2, in Hebrew and in the Vulgate. English Bibles print them
 *    unnumbered above verse 1. Here they are folded into verse 1.
 *  - The Vulgate also numbers most psalms one lower than the Hebrew and English:
 *    it joins Psalms 9-10 and 114-115 and splits 116 and 147 (see vulgateToHebrew).
 *  - Here and there a verse break falls in a different place. Those cases are
 *    listed as overrides by each caller.
 *
 * Used by parse_vulgate.js (latin.js) and fix_hebrew_psalms.js (hebrew.js).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** Vulgate psalm chapter:verse -> Hebrew/English psalm chapter:verse (before any title shift). */
function vulgateToHebrew(chapter, verse) {
    if (chapter <= 8 || chapter >= 148) return [chapter, verse];
    if (chapter === 9) return verse <= 21 ? [9, verse] : [10, verse - 21];   // Vg 9 = Heb 9 + 10
    if (chapter <= 112) return [chapter + 1, verse];
    if (chapter === 113) return verse <= 8 ? [114, verse] : [115, verse - 8]; // Vg 113 = Heb 114 + 115
    if (chapter === 114) return [116, verse];                                 // Vg 114 = Heb 116:1-9
    if (chapter === 115) return [116, verse + 9];                             // Vg 115 = Heb 116:10-19
    if (chapter <= 145) return [chapter + 1, verse];
    if (chapter === 146) return [147, verse];                                 // Vg 146 = Heb 147:1-11
    return [147, verse + 11];                                                 // Vg 147 = Heb 147:12-20
}

/** ESV verse counts for the Psalms, indexed by chapter, from bible_obj.js. */
function esvPsalmVerseCounts() {
    const src = fs.readFileSync(path.join(__dirname, 'bible_obj.js'), 'utf-8');
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(src + '\n;globalThis.__bible = bible;', sandbox);
    return sandbox.__bible.books[19].verseCount;
}

/** Cut text before each marker, in order. Throws if a marker is missing. */
function cutText(text, markers, where) {
    const pieces = [];
    let start = 0;
    for (const marker of markers) {
        const at = text.indexOf(marker, start + 1);
        if (at < 0) throw new Error(`Psalms ${where}: marker "${marker}" not found`);
        pieces.push(text.slice(start, at));
        start = at;
    }
    pieces.push(text.slice(start));
    return pieces;
}

/**
 * Renumber psalm verses to English numbering.
 *
 * verses:  [{chapter, verse, text}] in source order and source numbering.
 * options:
 *   toEnglishChapter(chapter, verse) -> [chapter, verse]: source to Hebrew/English
 *       chapter, with verses still counted as in the source (default: unchanged).
 *   shifts: {englishChapter: n}: how many verses the source runs ahead of the English
 *       at the start of that psalm, normally 1 or 2 for a numbered superscription.
 *       Verses that fall at or before 0 are folded into verse 1.
 *   overrides: {'chapter:verse' (source numbering): rule} where rule is
 *       {to: [v, ...], at: ['marker', ...]}: send the verse to English verse(s) v,
 *           cutting the text before each marker when there is more than one;
 *       {shift: n}: from this verse on, use a shift of n for the rest of the psalm.
 *       A rule can have both.
 *
 * Returns {verses: [{chapter, verse, text}] in English order, problems: [string]}.
 * Text sent to the same English verse is joined with a space.
 */
function renumberPsalms(verses, options) {
    const toEnglish = options.toEnglishChapter || ((c, v) => [c, v]);
    const shifts = options.shifts || {};
    const overrides = options.overrides || {};
    const used = new Set();
    const merged = new Map();
    let chapter = null;
    let shift = 0;

    const add = (c, v, text, trailingSpace) => {
        const key = c * 1000 + v;
        if (!merged.has(key)) merged.set(key, { chapter: c, verse: v, parts: [] });
        merged.get(key).parts.push({ text: text.trim(), trailingSpace });
    };

    for (const src of verses) {
        const where = `${src.chapter}:${src.verse}`;
        const [c, v] = toEnglish(src.chapter, src.verse);
        if (c !== chapter) {
            chapter = c;
            shift = shifts[c] || 0;
        }
        const rule = overrides[where];
        const trailingSpace = /\s$/.test(src.text);
        if (rule) used.add(where);
        if (rule && rule.shift !== undefined) shift = rule.shift;
        if (rule && rule.to) {
            const pieces = cutText(src.text, rule.at || [], where);
            if (pieces.length !== rule.to.length) {
                throw new Error(`Psalms ${where}: ${pieces.length} pieces for ${rule.to.length} verses`);
            }
            rule.to.forEach((target, i) => add(c, target, pieces[i], trailingSpace));
        } else {
            add(c, Math.max(1, v - shift), src.text, trailingSpace);
        }
    }

    const problems = [];
    for (const key of Object.keys(overrides)) {
        if (!used.has(key)) problems.push(`override ${key} matched no verse`);
    }

    const out = [...merged.values()]
        .sort((a, b) => a.chapter - b.chapter || a.verse - b.verse)
        .map(({ chapter, verse, parts }) => ({
            chapter,
            verse,
            text: parts.map(p => p.text).join(' ') + (parts[parts.length - 1].trailingSpace ? ' ' : '')
        }));

    // Every psalm must come out as verses 1..n, with n the ESV count.
    const esv = esvPsalmVerseCounts();
    const byChapter = {};
    for (const v of out) (byChapter[v.chapter] = byChapter[v.chapter] || []).push(v.verse);
    for (let c = 1; c <= 150; c++) {
        const got = byChapter[c] || [];
        const ok = got.length === esv[c] && got.every((v, i) => v === i + 1);
        if (!ok) problems.push(`Psalm ${c}: got verses ${got.join(',')} for ESV's ${esv[c]}`);
    }

    return { verses: out, problems };
}

module.exports = { renumberPsalms, vulgateToHebrew, esvPsalmVerseCounts };
