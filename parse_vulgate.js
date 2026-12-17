#!/usr/bin/env node
/**
 * Parse Vulgate XML and generate latin.js file
 * Run with: node parse_vulgate.js
 */

const fs = require('fs');
const { renumberPsalms, vulgateToHebrew } = require('./psalm_versification.js');

// English psalms (by English number) where the Vulgate runs 1 verse ahead at the start,
// nearly always because it numbers the superscription as verse 1. In Psalms 13 and 53 the
// title shares verse 1 with the text, but a later break restores the same offset.
const VULGATE_PSALM_SHIFTS = Object.fromEntries([
    3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 18, 19, 20, 21, 22, 30, 31, 34, 36, 38, 39, 40, 41, 42,
    44, 45, 46, 47, 48, 49, 53, 55, 56, 57, 58, 59, 61, 62, 63, 64, 65, 67, 68, 69, 70, 72, 75,
    76, 77, 80, 81, 83, 84, 85, 88, 89, 92, 100, 102, 108, 109, 140, 142, 146
].map(c => [c, 1]).concat([51, 52, 54, 60].map(c => [c, 2])));   // two-verse titles

// Vulgate verses whose breaks differ from the English, keyed by Vulgate chapter:verse.
// {to: [English verses], at: [text that starts each later piece]} sends the verse there;
// {shift: n} resets the offset from that verse to the end of the psalm.
const VULGATE_PSALM_OVERRIDES = {
    '2:13':   { to: [12] },                                            // Ps 2:12b
    '4:6':    { to: [5, 6], at: ['multi dicunt'] },
    '4:7':    { to: [6, 7], at: ['dedisti'] },
    '4:10':   { to: [8] },
    '5:11':   { to: [9, 10], at: ['iudica illos'] },
    '8:8':    { to: [6, 7], at: ['oves et boves'] },
    '12:2':   { to: [2] },                                             // Ps 13
    '12:6':   { to: [5, 6], at: ['cantabo Domino'] },
    '15:10':  { to: [10, 11], at: ['Notas mihi'] },                    // Ps 16
    '37:12':  { to: [11, 12], at: ['et vim faciebant'] },              // Ps 38
    '38:12':  { to: [10, 11], at: ['in increpationibus'] },            // Ps 39
    '43:22':  { to: [21, 22], at: ['Quoniam propter te'] },            // Ps 44
    '43:23':  { shift: 0 },
    '52:6':   { to: [4, 5], at: ['illic trepidaverunt'] },             // Ps 53
    '55:11':  { to: [10, 11], at: ['in Deo speravi'] },                // Ps 56
    '55:12':  { shift: 0 },
    '62:3':   { to: [1, 2], at: ['sic in sancto'] },                   // Ps 63
    '69:4':   { to: [2, 3], at: ['Avertantur statim'] },               // Ps 70
    '71:2':   { to: [1, 2], at: ['Iudicare populum'] },                // Ps 72
    '71:3':   { shift: 0 },
    '77:54':  { to: [54, 55], at: ['Et eiecit'] },                     // Ps 78
    '83:8':   { to: [6, 7], at: ['ibunt de virtute'] },                // Ps 84
    '83:13':  { to: [11, 12], at: ['Domine virtutum'] },
    '99:2':   { to: [1, 2], at: ['servite Domino'] },                  // Ps 100
    '99:3':   { shift: 0 },
    '106:2':  { to: [2, 3], at: ['et de regionibus'] },                // Ps 107
    '108:2':  { to: [1, 2], at: ['quia os peccatoris'] },              // Ps 109
    '108:3':  { shift: 0 },
    '108:17': { to: [16] },
    '108:18': { to: [17, 18], at: ['Et induit'] },
    '119:7':  { to: [6, 7], at: ['eram pacificus'] },                  // Ps 120
    '123:5':  { to: [4, 5], at: ['forsitan pertransisset'] },          // Ps 124
    '129:4':  { to: [4, 5], at: ['Sustinuit anima'] },                 // Ps 130
    '145:2':  { to: [1, 2, 3], at: ['laudabo Dominum', 'Nolite confidere'] }, // Ps 146
    '145:3':  { shift: 0 },
    '148:14': { to: [13, 14], at: ['et exaltavit cornu'] }
};

// Book name mapping from Vulgate to standard Protestant canon numbering
const BOOK_MAP = {
    "Genesis": 1, "Exodus": 2, "Leviticus": 3, "Numbers": 4, "Deuteronomy": 5,
    "Joshua": 6, "Judges": 7, "Ruth": 8, "1 Samuel": 9, "2 Samuel": 10,
    "1 Kings": 11, "2 Kings": 12, "1 Chronicles": 13, "2 Chronicles": 14,
    "Ezra": 15, "Nehemiah": 16, "Esther": 17, "Job": 18, "Psalm": 19, "Psalms": 19,
    "Proverbs": 20, "Ecclesiastes": 21, "Song of Solomon": 22, "Isaiah": 23,
    "Jeremiah": 24, "Lamentations": 25, "Ezekiel": 26, "Daniel": 27,
    "Hosea": 28, "Joel": 29, "Amos": 30, "Obadiah": 31, "Jonah": 32,
    "Micah": 33, "Nahum": 34, "Habakkuk": 35, "Zephaniah": 36, "Haggai": 37,
    "Zechariah": 38, "Malachi": 39, "Matthew": 40, "Mark": 41, "Luke": 42,
    "John": 43, "Acts": 44, "Romans": 45, "1 Corinthians": 46, "2 Corinthians": 47,
    "Galatians": 48, "Ephesians": 49, "Philippians": 50, "Colossians": 51,
    "1 Thessalonians": 52, "2 Thessalonians": 53, "1 Timothy": 54, "2 Timothy": 55,
    "Titus": 56, "Philemon": 57, "Hebrews": 58, "James": 59, "1 Peter": 60,
    "2 Peter": 61, "1 John": 62, "2 John": 63, "3 John": 64, "Jude": 65,
    "Revelation": 66
};

function parseVulgate(xmlContent) {
    const verses = [{}]; // Start with empty object at index 0

    // Simple regex-based XML parsing (good enough for this structured format)
    const bookRegex = /<BIBLEBOOK[^>]*bname="([^"]+)"[^>]*>([\s\S]*?)<\/BIBLEBOOK>/g;

    let bookMatch;
    while ((bookMatch = bookRegex.exec(xmlContent)) !== null) {
        const bookName = bookMatch[1];
        const bookContent = bookMatch[2];

        // Skip deuterocanonical books not in Protestant canon
        if (!BOOK_MAP[bookName]) {
            console.log(`Skipping ${bookName} (not in Protestant canon)`);
            continue;
        }

        const bookNum = BOOK_MAP[bookName];
        console.log(`Processing ${bookName} (book ${bookNum})`);

        // Create canonical reference (use "Psalms" for display)
        const displayName = bookName === "Psalm" ? "Psalms" : bookName;
        const bookVerses = [];

        // Parse chapters
        const chapterRegex = /<CHAPTER[^>]*cnumber="(\d+)"[^>]*>([\s\S]*?)<\/CHAPTER>/g;

        let chapterMatch;
        while ((chapterMatch = chapterRegex.exec(bookContent)) !== null) {
            const chapterNum = parseInt(chapterMatch[1]);
            const chapterContent = chapterMatch[2];

            // Parse verses
            const verseRegex = /<VERS[^>]*vnumber="(\d+)"[^>]*>([\s\S]*?)<\/VERS>/g;

            let verseMatch;
            while ((verseMatch = verseRegex.exec(chapterContent)) !== null) {
                bookVerses.push({
                    chapter: chapterNum,
                    verse: parseInt(verseMatch[1]),
                    text: verseMatch[2].trim()
                });
            }
        }

        const numbered = bookNum === 19 ? renumberVulgatePsalms(bookVerses) : bookVerses;
        for (const { chapter, verse, text } of numbered) {
            // Create verse query in BBBCCCVVV format
            const query = String(bookNum).padStart(3, '0') +
                         String(chapter).padStart(3, '0') +
                         String(verse).padStart(3, '0');

            verses.push({
                canonical: `${displayName} ${chapter}:${verse}`,
                passages: [text],
                query: query
            });
        }
    }

    return verses;
}

/**
 * The Vulgate numbers the Psalms its own way. Renumber them to the English (ESV)
 * numbering the game scores against; see psalm_versification.js.
 */
function renumberVulgatePsalms(psalmVerses) {
    const { verses, problems } = renumberPsalms(psalmVerses, {
        toEnglishChapter: vulgateToHebrew,
        shifts: VULGATE_PSALM_SHIFTS,
        overrides: VULGATE_PSALM_OVERRIDES
    });
    if (problems.length) {
        throw new Error('Psalm renumbering failed:\n  ' + problems.join('\n  '));
    }
    console.log(`Renumbered Psalms: ${psalmVerses.length} Vulgate verses -> ${verses.length} English verses`);
    return verses;
}

function main() {
    const xmlFile = "SF_2014-02-26_LAT_VULGHETZENAUER_(VULGATA CLEMENTINA HETZENAUER EDITORE).xml";

    console.log("Reading Vulgate XML...");
    const xmlContent = fs.readFileSync(xmlFile, 'utf-8');

    console.log("Parsing Vulgate XML...");
    const verses = parseVulgate(xmlContent);
    console.log(`Extracted ${verses.length - 1} verses`);

    // Generate JavaScript file
    const jsContent = `var latin = {   "verses" : ${JSON.stringify(verses, null, 0)}\n};\nexport default latin;`;

    fs.writeFileSync("latin.js", jsContent, 'utf-8');

    console.log("Generated latin.js successfully!");
    console.log(`Sample verse:`, verses[1]);
}

main();
