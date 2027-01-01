#!/usr/bin/env node
/**
 * Renumber hebrew.js from Hebrew (tanach.us / Leningrad Codex) verse numbering to
 * English (ESV) numbering. Run once with: node fix_hebrew_versification.js
 *
 * hebrew.js has no generator in this repo, so this rewrites it in place. It marks
 * the file when done and refuses to run on a marked file. See versification.js.
 */

const fs = require('fs');
const path = require('path');
const { remapVerses, renumberPsalms, checkAgainstEsv } = require('./versification.js');

const FILE = path.join(__dirname, 'hebrew.js');
const MARKER = '// Verse numbering: English (ESV), converted from the Hebrew by fix_hebrew_versification.js';

// Psalms where the Hebrew runs ahead of the English by its numbered superscription.
const PSALM_SHIFTS = Object.fromEntries([
    3, 4, 5, 6, 7, 8, 9, 12, 13, 18, 19, 20, 21, 22, 30, 31, 34, 36, 38, 39, 40, 41, 42, 44,
    45, 46, 47, 48, 49, 53, 55, 56, 57, 58, 59, 61, 62, 63, 64, 65, 67, 68, 69, 70, 75, 76, 77,
    80, 81, 83, 84, 85, 88, 89, 92, 102, 108, 140, 142
].map(c => [c, 1]).concat([51, 52, 54, 60].map(c => [c, 2])));   // two-verse titles

// Hebrew 13:6 holds English 13:5 and 13:6.
const PSALM_OVERRIDES = {
    '13:6': { to: [5, 6], at: ['אשירה'] }
};

// Where the Hebrew chapter and verse breaks differ from the English, by book number.
// [Hebrew reference, English reference]; see remapVerses in versification.js.
const RULES = {
    1: [['32:1', '31:55'], ['32:2-33', '32:1']],                                   // Genesis
    2: [['7:26-29', '8:1'], ['8:1-28', '8:5'], ['21:37', '22:1'], ['22:1-30', '22:2']], // Exodus
    3: [['5:20-26', '6:1'], ['6:1-23', '6:8']],                                    // Leviticus
    4: [['17:1-15', '16:36'], ['17:16-28', '17:1'],                                // Numbers
        ['25:19', '26:1'], ['30:1', '29:40'], ['30:2-17', '30:1']],
    5: [['13:1', '12:32'], ['13:2-19', '13:1'], ['23:1', '22:30'],                 // Deuteronomy
        ['23:2-26', '23:1'], ['28:69', '29:1'], ['29:1-28', '29:2']],
    9: [['21:1', '20:42'], ['21:2-16', '21:1'], ['24:1', '23:29'], ['24:2-23', '24:1']], // 1 Samuel
    10: [['19:1', '18:33'], ['19:2-44', '19:1']],                                  // 2 Samuel
    11: [['5:1-14', '4:21'], ['5:15-32', '5:1'],                                   // 1 Kings
         ['18:34', ['18:33', '18:34'], 'ויאמר שנו'],
         ['22:44', '22:43'], ['22:45-54', '22:44']],
    12: [['12:1', '11:21'], ['12:2-22', '12:1']],                                  // 2 Kings
    13: [['5:27-41', '6:1'], ['6:1-66', '6:16'], ['12:5', '12:4'], ['12:6-41', '12:5']], // 1 Chronicles
    14: [['1:18', '2:1'], ['2:1-17', '2:2'], ['13:23', '14:1'], ['14:1-14', '14:2']], // 2 Chronicles
    16: [['3:33-38', '4:1'], ['4:1-17', '4:7'],                                    // Nehemiah
         ['7:68-72', '7:69'],              // English 7:68 (horses and mules) is not in the Hebrew
         ['10:1', '9:38'], ['10:2-40', '10:1']],
    18: [['40:25-32', '41:1'], ['41:1-26', '41:9']],                               // Job
    21: [['4:17', '5:1'], ['5:1-19', '5:2']],                                      // Ecclesiastes
    22: [['7:1', '6:13'], ['7:2-14', '7:1']],                                      // Song of Solomon
    23: [['8:23', '9:1'], ['9:1-20', '9:2'],                                       // Isaiah
         ['63:19', ['63:19', '64:1'], 'לוא קרעת'], ['64:1-11', '64:2']],
    24: [['8:23', '9:1'], ['9:1-25', '9:2']],                                      // Jeremiah
    26: [['21:1-5', '20:45'], ['21:6-37', '21:1']],                                // Ezekiel
    27: [['3:31-33', '4:1'], ['4:1-34', '4:4'], ['6:1', '5:31'], ['6:2-29', '6:1']], // Daniel
    28: [['2:1-2', '1:10'], ['2:3-25', '2:1'], ['12:1', '11:12'],                  // Hosea
         ['12:2-15', '12:1'], ['14:1', '13:16'], ['14:2-10', '14:1']],
    29: [['3:1-5', '2:28'], ['4:1-21', '3:1']],                                    // Joel
    32: [['2:1', '1:17'], ['2:2-11', '2:1']],                                      // Jonah
    33: [['4:14', '5:1'], ['5:1-14', '5:2']],                                      // Micah
    34: [['2:1', '1:15'], ['2:2-14', '2:1']],                                      // Nahum
    38: [['2:1-4', '1:18'], ['2:5-17', '2:1']],                                    // Zechariah
    39: [['3:19-24', '4:1']]                                                       // Malachi
};

// ESV verses the Hebrew text doesn't have.
const KNOWN_GAPS = { 16: ['7:68'] };

// A paragraph mark (פ or ס) ending a verse that gets joined to the next.
const PARAGRAPH_MARK = /\s+[פס]$/;

const LINE = /^(\s*)\{"canonical" : "(.+) (\d+):(\d+)", "passages": \[(".*")\], "query": "(\d{3})(\d{3})(\d{3})"\},$/;

function main() {
    const content = fs.readFileSync(FILE, 'utf-8');
    if (content.includes(MARKER)) {
        console.log('hebrew.js already uses English numbering; nothing to do.');
        return;
    }
    const lines = content.split('\n');
    const entryLines = [];
    lines.forEach((line, i) => { if (line.includes('"query": "')) entryLines.push(i); });
    const first = entryLines[0];
    const last = entryLines[entryLines.length - 1];

    // Group the verses by book, keeping each book's name as hebrew.js spells it
    // and the blank lines that follow it.
    let indent = '    ';
    const books = new Map();
    let book = null;
    for (let i = first; i <= last; i++) {
        if (!lines[i].includes('"query": "')) {
            if (lines[i].trim() || !book) throw new Error(`unexpected line ${i + 1}`);
            book.after.push(lines[i]);
            continue;
        }
        const m = LINE.exec(lines[i]);
        if (!m) throw new Error(`unexpected format on line ${i + 1}`);
        indent = m[1];
        const bookNum = +m[6];
        if (!books.has(bookNum)) books.set(bookNum, { name: m[2], verses: [], after: [] });
        book = books.get(bookNum);
        book.verses.push({ chapter: +m[7], verse: +m[8], text: JSON.parse(m[5]) });
    }

    const pad = n => String(n).padStart(3, '0');
    const out = [];
    const problems = [];
    let verseCount = 0;
    for (const [bookNum, { name, verses, after }] of books) {
        let numbered;
        if (bookNum === 19) {
            const r = renumberPsalms(verses, {
                shifts: PSALM_SHIFTS, overrides: PSALM_OVERRIDES, stripBeforeJoin: PARAGRAPH_MARK
            });
            problems.push(...r.problems);
            numbered = r.verses;
        } else {
            numbered = remapVerses(verses, RULES[bookNum] || [], name, { stripBeforeJoin: PARAGRAPH_MARK });
        }
        const { errors, gaps } = checkAgainstEsv(bookNum, numbered);
        problems.push(...errors);
        const expected = KNOWN_GAPS[bookNum] || [];
        if (gaps.join() !== expected.join()) problems.push(`${name}: missing ${gaps.join(', ') || 'nothing'}`);
        if (numbered.length !== verses.length) {
            console.log(`${name}: ${verses.length} Hebrew verses -> ${numbered.length} English verses`);
        }
        for (const { chapter, verse, text } of numbered) {
            out.push(`${indent}{"canonical" : "${name} ${chapter}:${verse}", "passages": [${JSON.stringify(text)}], ` +
                `"query": "${pad(bookNum)}${pad(chapter)}${pad(verse)}"},`);
        }
        out.push(...after);
        verseCount += numbered.length;
    }
    if (problems.length) throw new Error('Renumbering failed:\n  ' + problems.join('\n  '));

    lines.splice(first, last - first + 1, ...out);
    lines.splice(1, 0, MARKER);
    fs.writeFileSync(FILE, lines.join('\n'), 'utf-8');
    console.log(`Renumbered hebrew.js: ${entryLines.length} Hebrew verses -> ${verseCount} English verses`);
}

main();
