/**
 * Renumber a source text's verses to English (ESV) numbering, so that the game's
 * references, scoring and ESV glosses line up with what the player sees.
 *
 * Hebrew and Latin divide parts of the Bible differently from English Bibles:
 *  - Chapter breaks fall elsewhere in some books (Hebrew Malachi 3:19-24 is
 *    English 4:1-6; Hebrew Joel 3 is English 2:28-32), and the Vulgate follows
 *    either the Hebrew or the English, book by book.
 *  - The Vulgate's free translation sometimes joins, splits or leaves out a verse,
 *    and it carries Greek additions to Esther and Daniel that the ESV lacks.
 *  - Psalms: superscriptions ("A Psalm of David, when he fled...") are verse 1,
 *    or verses 1-2, in Hebrew and the Vulgate; English Bibles print them unnumbered
 *    above verse 1, so here they are folded into verse 1. The Vulgate also numbers
 *    most psalms one lower (it joins 9-10 and 114-115, splits 116 and 147).
 *
 * remapVerses() applies a book's rules; renumberPsalms() handles the Psalms;
 * checkAgainstEsv() reports anything that still disagrees with bible_obj.js.
 * Used by parse_vulgate.js (latin.js) and fix_hebrew_versification.js (hebrew.js).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let esvCache = null;

/** The `bible` object from bible_obj.js: ESV chapter and verse counts, omitted verses. */
function esvBible() {
    if (!esvCache) {
        const src = fs.readFileSync(path.join(__dirname, 'bible_obj.js'), 'utf-8');
        const sandbox = {};
        vm.createContext(sandbox);
        vm.runInContext(src + '\n;globalThis.__bible = bible;', sandbox);
        esvCache = sandbox.__bible;
    }
    return esvCache;
}

/** ESV verse counts for the Psalms, indexed by chapter. */
function esvPsalmVerseCounts() {
    return esvBible().books[19].verseCount;
}

/** Cut text before each marker, in order. Throws if a marker is missing. */
function cutText(text, markers, where) {
    const pieces = [];
    let start = 0;
    for (const marker of markers) {
        const at = text.indexOf(marker, start + 1);
        if (at < 0) throw new Error(`${where}: marker "${marker}" not found`);
        pieces.push(text.slice(start, at));
        start = at;
    }
    pieces.push(text.slice(start));
    return pieces;
}

/**
 * Collects text per target verse; text sent to the same verse is joined with a space.
 * stripBeforeJoin: optional pattern removed from the end of every piece but the last
 * (such as a paragraph mark that would otherwise land mid-verse).
 */
class VerseCollector {
    constructor(stripBeforeJoin = null) {
        this.verses = new Map();
        this.strip = stripBeforeJoin;
    }

    add(chapter, verse, text, trailingSpace) {
        const key = chapter * 1000 + verse;
        if (!this.verses.has(key)) this.verses.set(key, { chapter, verse, parts: [] });
        this.verses.get(key).parts.push({ text: text.trim(), trailingSpace });
    }

    /** Send one source verse to one or more targets, cutting it before each marker. */
    addSplit(source, targets, markers, where) {
        const pieces = cutText(source.text, markers, where);
        if (pieces.length !== targets.length) {
            throw new Error(`${where}: ${pieces.length} pieces for ${targets.length} verses`);
        }
        const trailingSpace = /\s$/.test(source.text);
        targets.forEach(([c, v], i) => this.add(c, v, pieces[i], trailingSpace));
    }

    /** [{chapter, verse, text}] in chapter and verse order. */
    result() {
        return [...this.verses.values()]
            .sort((a, b) => a.chapter - b.chapter || a.verse - b.verse)
            .map(({ chapter, verse, parts }) => ({
                chapter,
                verse,
                text: parts
                    .map((p, i) => (this.strip && i < parts.length - 1 ? p.text.replace(this.strip, '').trim() : p.text))
                    .join(' ') + (parts[parts.length - 1].trailingSpace ? ' ' : '')
            }));
    }
}

/** 'C', 'C-C2', 'C:V' or 'C:V-V2' -> {c1, c2, v1, v2}; a bare chapter spans all its verses. */
function parseRef(ref) {
    const m = /^(\d+)(?:-(\d+))?(?::(\d+)(?:-(\d+))?)?$/.exec(ref);
    if (!m || (m[2] && m[3])) throw new Error(`bad reference "${ref}"`);
    const c1 = +m[1];
    const c2 = m[2] ? +m[2] : c1;
    const v1 = m[3] ? +m[3] : 1;
    const v2 = m[4] ? +m[4] : (m[3] ? v1 : Infinity);
    return { c1, c2, v1, v2 };
}

function parseTarget(ref) {
    const m = /^(\d+):(\d+)$/.exec(ref);
    if (!m) throw new Error(`bad target "${ref}"`);
    return [+m[1], +m[2]];
}

/**
 * Renumber one book's verses by rules; verses no rule covers keep their numbers.
 *
 * verses: [{chapter, verse, text}] in source order and source numbering.
 * rules:  [from, to, ...markers], references in "chapter:verse" form:
 *   ['32:2-33', '32:1']   source 32:2-33 become 32:1-32 (one-for-one, same offset)
 *   ['21:1', '20:42']     a verse sent to a verse that already exists is appended to it
 *   ['63:19', ['63:19', '64:1'], 'לוא קרעת']
 *                         one verse cut before each marker, pieces sent to the targets
 *   ['11-16', null]       leave out (chapters, or 'C:V-V2' for verses)
 * Joined text keeps source order: put the earlier source verse first.
 * options.stripBeforeJoin: see VerseCollector.
 *
 * Returns [{chapter, verse, text}] in English order. Throws on a rule that matches nothing.
 */
function remapVerses(verses, rules, label = '', options = {}) {
    const parsed = rules.map(([from, to, ...markers]) => ({
        from, to, markers, range: parseRef(from), used: false
    }));
    const out = new VerseCollector(options.stripBeforeJoin);

    for (const src of verses) {
        const where = `${label} ${src.chapter}:${src.verse}`.trim();
        const rule = parsed.find(({ range: r }) =>
            src.chapter >= r.c1 && src.chapter <= r.c2 && src.verse >= r.v1 && src.verse <= r.v2);
        if (!rule) {
            out.add(src.chapter, src.verse, src.text, /\s$/.test(src.text));
            continue;
        }
        rule.used = true;
        if (rule.to === null) continue;
        if (Array.isArray(rule.to)) {
            out.addSplit(src, rule.to.map(parseTarget), rule.markers, where);
        } else {
            const [c, v] = parseTarget(rule.to);
            out.add(c, v + (src.verse - rule.range.v1), src.text, /\s$/.test(src.text));
        }
    }

    const unused = parsed.filter(r => !r.used).map(r => r.from);
    if (unused.length) throw new Error(`${label}: rules matched no verse: ${unused.join(', ')}`);
    return out.result();
}

/**
 * Compare a book's verses with the ESV.
 * Returns {errors, gaps}: errors are references the ESV doesn't have (or duplicates);
 * gaps are ESV verses with no text, other than those the ESV itself omits.
 */
function checkAgainstEsv(bookNum, verses) {
    const bible = esvBible();
    const book = bible.books[bookNum];
    const errors = [];
    const gaps = [];
    const seen = new Set();
    const pad = n => String(n).padStart(3, '0');

    for (const { chapter, verse } of verses) {
        const key = `${chapter}:${verse}`;
        if (seen.has(key)) errors.push(`${book.name} ${key} appears twice`);
        seen.add(key);
        if (chapter < 1 || chapter > book.chapterCount || verse < 1 || verse > book.verseCount[chapter]) {
            errors.push(`${book.name} ${key} is not in the ESV`);
        }
    }
    for (let c = 1; c <= book.chapterCount; c++) {
        for (let v = 1; v <= book.verseCount[c]; v++) {
            const omitted = bible.esv_omitted_verses.includes(pad(bookNum) + pad(c) + pad(v));
            if (!seen.has(`${c}:${v}`) && !omitted) gaps.push(`${c}:${v}`);
        }
    }
    return { errors, gaps };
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
 *   stripBeforeJoin: see VerseCollector.
 *
 * Returns {verses: [{chapter, verse, text}] in English order, problems: [string]}.
 */
function renumberPsalms(verses, options) {
    const toEnglish = options.toEnglishChapter || ((c, v) => [c, v]);
    const shifts = options.shifts || {};
    const overrides = options.overrides || {};
    const used = new Set();
    const out = new VerseCollector(options.stripBeforeJoin);
    let chapter = null;
    let shift = 0;

    for (const src of verses) {
        const where = `${src.chapter}:${src.verse}`;
        const [c, v] = toEnglish(src.chapter, src.verse);
        if (c !== chapter) {
            chapter = c;
            shift = shifts[c] || 0;
        }
        const rule = overrides[where];
        if (rule) used.add(where);
        if (rule && rule.shift !== undefined) shift = rule.shift;
        if (rule && rule.to) {
            out.addSplit(src, rule.to.map(t => [c, t]), rule.at || [], `Psalms ${where}`);
        } else {
            out.add(c, Math.max(1, v - shift), src.text, /\s$/.test(src.text));
        }
    }

    const problems = [];
    for (const key of Object.keys(overrides)) {
        if (!used.has(key)) problems.push(`override ${key} matched no verse`);
    }

    // Every psalm must come out as verses 1..n, with n the ESV count.
    const result = out.result();
    const esv = esvPsalmVerseCounts();
    const byChapter = {};
    for (const v of result) (byChapter[v.chapter] = byChapter[v.chapter] || []).push(v.verse);
    for (let c = 1; c <= 150; c++) {
        const got = byChapter[c] || [];
        const ok = got.length === esv[c] && got.every((v, i) => v === i + 1);
        if (!ok) problems.push(`Psalm ${c}: got verses ${got.join(',')} for ESV's ${esv[c]}`);
    }

    return { verses: result, problems };
}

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

module.exports = {
    remapVerses, renumberPsalms, checkAgainstEsv, vulgateToHebrew, esvBible, esvPsalmVerseCounts
};
