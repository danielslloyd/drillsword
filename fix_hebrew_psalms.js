#!/usr/bin/env node
/**
 * Renumber the Psalms in hebrew.js from Hebrew to English (ESV) verse numbering.
 * Run with: node fix_hebrew_psalms.js
 *
 * hebrew.js (consonantal text from tanach.us) numbers each psalm's superscription
 * as verse 1, or verses 1-2, so most psalms run a verse or two ahead of the English.
 * This folds the superscription into verse 1 and renumbers the rest; see
 * psalm_versification.js. It rewrites only the Psalm lines and refuses to run twice.
 */

const fs = require('fs');
const path = require('path');
const { renumberPsalms, esvPsalmVerseCounts } = require('./psalm_versification.js');

const FILE = path.join(__dirname, 'hebrew.js');

// Psalms where the Hebrew runs ahead of the English by its numbered superscription.
const HEBREW_PSALM_SHIFTS = Object.fromEntries([
    3, 4, 5, 6, 7, 8, 9, 12, 13, 18, 19, 20, 21, 22, 30, 31, 34, 36, 38, 39, 40, 41, 42, 44,
    45, 46, 47, 48, 49, 53, 55, 56, 57, 58, 59, 61, 62, 63, 64, 65, 67, 68, 69, 70, 75, 76, 77,
    80, 81, 83, 84, 85, 88, 89, 92, 102, 108, 140, 142
].map(c => [c, 1]).concat([51, 52, 54, 60].map(c => [c, 2])));   // two-verse titles

// Hebrew 13:6 holds English 13:5 and 13:6.
const HEBREW_PSALM_OVERRIDES = {
    '13:6': { to: [5, 6], at: ['אשירה'] }
};

const LINE = /^(\s*)\{"canonical" : "Psalm (\d+):(\d+)", "passages": \[(".*")\], "query": "019(\d{3})(\d{3})"\},$/;

function main() {
    const lines = fs.readFileSync(FILE, 'utf-8').split('\n');
    const psalmLines = [];
    lines.forEach((line, i) => { if (line.includes('"query": "019')) psalmLines.push(i); });

    const first = psalmLines[0];
    const last = psalmLines[psalmLines.length - 1];
    if (last - first + 1 !== psalmLines.length) throw new Error('Psalm lines are not contiguous');

    let indent = '    ';
    const source = psalmLines.map(i => {
        const m = LINE.exec(lines[i]);
        if (!m) throw new Error(`Unexpected format on line ${i + 1}`);
        indent = m[1];
        return { chapter: +m[5], verse: +m[6], text: JSON.parse(m[4]) };
    });

    // Already done? Then every psalm has exactly the ESV verse count.
    const esv = esvPsalmVerseCounts();
    const maxVerse = {};
    for (const v of source) maxVerse[v.chapter] = Math.max(maxVerse[v.chapter] || 0, v.verse);
    if (Object.keys(maxVerse).every(c => maxVerse[c] === esv[c])) {
        console.log('hebrew.js Psalms already use English numbering; nothing to do.');
        return;
    }

    const { verses, problems } = renumberPsalms(source, {
        shifts: HEBREW_PSALM_SHIFTS,
        overrides: HEBREW_PSALM_OVERRIDES
    });
    if (problems.length) throw new Error('Psalm renumbering failed:\n  ' + problems.join('\n  '));

    const pad = n => String(n).padStart(3, '0');
    const rewritten = verses.map(({ chapter, verse, text }) =>
        `${indent}{"canonical" : "Psalm ${chapter}:${verse}", "passages": [${JSON.stringify(text)}], ` +
        `"query": "019${pad(chapter)}${pad(verse)}"},`);

    lines.splice(first, psalmLines.length, ...rewritten);
    fs.writeFileSync(FILE, lines.join('\n'), 'utf-8');
    console.log(`Renumbered Psalms in hebrew.js: ${source.length} Hebrew verses -> ${verses.length} English verses`);
}

main();
