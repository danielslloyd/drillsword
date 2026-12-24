#!/usr/bin/env node
/**
 * Parse Vulgate XML and generate latin.js file
 * Run with: node parse_vulgate.js
 */

const fs = require('fs');
const { remapVerses, renumberPsalms, checkAgainstEsv, vulgateToHebrew } = require('./versification.js');

// Where the Vulgate's chapter and verse breaks differ from the English (ESV), by book number.
// [Vulgate reference, English reference, ...text that starts each later piece of a split];
// null leaves the text out. See remapVerses in versification.js. Chapters whose verse
// counts already match the English keep their numbers: the Clementine and English
// verse numbers share a source (Estienne), even where Jerome's wording runs freer.
const VULGATE_RULES = {
    1: [['5:31', ['5:31', '5:32'], 'Noe vero'],                                   // Genesis
        ['49:32', '49:33'],                         // English 49:32 is not in the Vulgate
        ['50:22', ['50:22', '50:23'], 'Et vidit Ephraim'], ['50:23-25', '50:24']],
    2: [['40:14-36', '40:16']],                     // Exodus: Vg 40:13 abridges English 40:13-15
    3: [['26:45', ['26:45', '26:46'], 'Hæc sunt iudicia']],                     // Leviticus
    4: [['11:34', ['11:34', '11:35'], 'Egressi autem'],                          // Numbers
        ['13:1', '12:16'], ['13:2-34', '13:1'],
        ['20:29', '20:28'], ['20:30', '20:29'],
        ['30:1', '29:40'], ['30:2-17', '30:1']],
    6: [['4:24', '4:23'], ['4:25', '4:24'], ['5:15', '5:14'], ['5:16', '5:15'],  // Joshua
        ['21:36', ['21:36', '21:37'], 'et Iethson'], ['21:37', ['21:38', '21:39'], 'et Hesebon'],
        ['21:38-43', '21:40']],
    7: [['5:32', '5:31'], ['21:24', ['21:24', '21:25'], 'In diebus illis']],    // Judges
    9: [['20:43', '20:42'], ['24:1', '23:29'], ['24:2-23', '24:1']],            // 1 Samuel
    10: [['13:38', ['13:38', '13:39'], 'Cessavitque rex']],                     // 2 Samuel
    11: [['22:44', '22:43'], ['22:45-54', '22:44']],                            // 1 Kings
    13: [['11:46', ['11:46', '11:47'], 'Eliel, et Obed'],                       // 1 Chronicles
         ['20:7', ['20:7', '20:8'], 'Hi sunt filii']],
    16: [['3:30', ['3:30', '3:31'], 'Post eum ædificavit Melchias'], ['3:31', '3:32'], // Nehemiah
         ['12:33', ['12:33', '12:34'], 'Iudas, et Beniamin'], ['12:34-46', '12:35']],
    17: [['10:4-13', null], ['11-16', null]],      // Esther: the Greek additions
    18: [['16:5', '16:4'], ['16:6-23', '16:5'],                                  // Job
         ['39:31-35', '40:1'], ['40:1-19', '40:6'], ['40:20-28', '41:1'], ['41:1-25', '41:10'],
         ['42:16', ['42:16', '42:17'], 'et mortuus est']],
    21: [['4:17', '5:1'], ['5:1-19', '5:2'], ['7:1', '6:12'], ['7:2-30', '7:1']], // Ecclesiastes
    22: [['1:1-16', '1:2'],                         // Song: the Vulgate has no title verse (1:1)
         ['5:17', '6:1'], ['6:1-12', '6:2'], ['7:1', ['6:13', '7:1'], 'Quam pulchri']],
    24: [['37:4', ['37:4', '37:5'], 'Igitur exercitus'], ['37:5-20', '37:6']],  // Jeremiah
    26: [['2:9', ['2:9', '2:10'], 'et expandit']],                              // Ezekiel
    27: [['3:24-90', null],                         // Daniel: Prayer of Azariah, Song of the Three
         ['3:91-97', '3:24'], ['3:98-100', '4:1'], ['4:1-34', '4:4'],
         ['13-14', null]],                          // Susanna, Bel and the Dragon
    28: [['2:24', '2:23'], ['14:1', '13:16'], ['14:2-10', '14:1']],             // Hosea
    30: [['6:11', '6:10'], ['6:12-15', '6:11']],                                // Amos
    32: [['2:1', '1:17'], ['2:2-11', '2:1']],                                   // Jonah
    33: [['5:11', ['5:11', '5:12'], 'et auferam maleficia'], ['5:12-14', '5:13']], // Micah
    37: [['2:1', '1:15'], ['2:2-24', '2:1']],                                   // Haggai
    40: [['17:14', ['17:14', '17:15'], 'dicens: Domine'], ['17:15-26', '17:16']], // Matthew
    41: [['4:40', ['4:40', '4:41'], 'et timuerunt'], ['8:39', '9:1'], ['9:1-49', '9:2']], // Mark
    43: [['6:52', '6:51'], ['6:53-72', '6:52']],                                // John
    44: [['7:55', ['7:55', '7:56'], 'Et ait: Ecce'], ['7:56-59', '7:57'],        // Acts
         ['14:6', ['14:6', '14:7'], 'et ibi evangelizantes'], ['14:7-27', '14:8'],
         ['19:40', ['19:40', '19:41'], 'Et cum hæc dixisset']],
    47: [['13:12', ['13:12', '13:13'], 'Salutant vos'], ['13:13', '13:14']],    // 2 Corinthians
    53: [['2:10', ['2:10', '2:11'], 'Ideo mittet'], ['2:11-16', '2:12']],        // 2 Thessalonians
    64: [['1:14', ['1:14', '1:15'], 'Pax tibi']],                               // 3 John
    66: [['12:18', '12:17']]                                                    // Revelation
};

// ESV verses with no Vulgate text, by book number.
const KNOWN_GAPS = { 1: ['49:32'], 2: ['40:14', '40:15'], 22: ['1:1'] };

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

        const numbered = bookNum === 19
            ? renumberVulgatePsalms(bookVerses)
            : remapVerses(bookVerses, VULGATE_RULES[bookNum] || [], displayName);

        // Every reference must be one the ESV has.
        const { errors, gaps } = checkAgainstEsv(bookNum, numbered);
        const expected = KNOWN_GAPS[bookNum] || [];
        if (gaps.join() !== expected.join()) errors.push(`${displayName}: missing ${gaps.join(', ') || 'nothing'}`);
        if (errors.length) throw new Error('Renumbering failed:\n  ' + errors.join('\n  '));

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
 * numbering the game scores against; see versification.js.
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
