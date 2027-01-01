# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Drillsword** is a web-based Bible reference quiz game. Users are shown a Bible verse and must guess the book, chapter, and verse reference. The application supports multiple difficulty levels and languages including English (ESV), Greek (Koine), Hebrew, and Latin (Vulgata Clementina).

## Architecture

### Core Components

1. **Main Application** ([index.html](index.html))
   - Single-page application with vanilla JavaScript (ES6 modules)
   - No build system or package manager
   - Hand-written CSS in a `<style>` block (normalize.css only); Skeleton is no longer loaded

2. **Data Files**
   - `bible_obj.js` - Bible metadata (66 books with chapter/verse counts, ESV omitted verses list)
   - `easy_med.js` - Pre-loaded ESV verses for easy/medium difficulty (50 verses for easy, ~500 for medium)
   - `greek.js` - Koine Greek New Testament verses (SBLGNT text)
   - `hebrew.js` - Hebrew Old Testament verses (WLC text), renumbered to English verse numbering
   - `latin.js` - Latin Vulgate verses (Vulgata Clementina, 31,099 verses), English verse numbering
   - `rec_obj.js` - Book recommendations (Amazon links) for each Bible book
   - `chapters/` - Pre-fetched verse data in JSON format, organized as `BBBCCC.json` (e.g., `001001.json` for Genesis 1)

3. **Verse Indexing System**
   - 9-digit format: `BBBCCCVVV` (book, chapter, verse with zero-padding)
   - Example: `043003016` = John 3:16 (book 43, chapter 3, verse 16)
   - Hash function for URL sharing: reverses hex representation with offset

### Data Flow

1. **Difficulty and Language Selection**:
   - **Difficulty levels** (independent of language):
     - **Easy**: First 50 verses from the selected language dataset
     - **Medium**: All verses from pre-loaded datasets (for English: ~500 verses from `easy_med.js`)
     - **Hard**: For English, fetches random verses from ESV API; for other languages, uses full dataset
   - **Languages** (independent of difficulty):
     - **English (ESV)**: Pre-loaded in `easy_med.js`, API for hard mode
     - **Greek (Κοινή)**: Lazy-loads `greek.js` (~4.5MB, SBLGNT text) on first selection
     - **Hebrew (יהודית)**: Lazy-loads `hebrew.js` (~4.3MB, WLC text) on first selection
     - **Latin (Vulgata)**: Lazy-loads `latin.js` (~5.4MB, Vulgata Clementina) on first selection
   - **Default**: Easy difficulty + English language
   - **ESV Translation Display**: For non-English modes, ESV translation is shown below the answer after submission

2. **Scoring Algorithm** (`score()` in index.html)
   - Uses verse distance calculation (accounts for verse position in entire Bible)
   - Score formula: `max(0, floor((10000 - distance^1.5) / 100))`
   - Revealing the hint (a further-reading title) costs `HINT_COST` (25) points, floored at 0
   - Career score persists via cookies

3. **URL Sharing**
   - Uses `?v=` parameter with hashed verse index
   - `hash()` / `unhash()` in index.html; a shared link opens that verse in English

## Development

### No Build Process

This is a static HTML/CSS/JS application:
- Open [index.html](index.html) directly in browser for local development
- No compilation, transpilation, or bundling required
- ES6 modules loaded via `<script type="module">`

### Testing Locally

1. Use a local web server to avoid CORS issues:
   ```bash
   python -m http.server 8000
   # or
   npx serve .
   ```
2. Navigate to `http://localhost:8000`
3. Greek/Hebrew modes require the respective data files to be present

### API Integration

- **ESV API**:
  - Used for: English Hard mode verse fetching + ESV translations in non-English modes
  - API key embedded in code: `5f5ae66881bd4ab25ee64e64c6cec8e4903182bf`
  - Endpoint: `https://api.esv.org/v3/passage/text/`
  - Parameters: `include-passage-references=false`, `include-verse-numbers=false`, etc.

### Fonts

- **English, Latin and all UI**: EB Garamond (Google Fonts); UI labels use small caps
- **Greek**: GFS Didot
- **Hebrew**: Frank Ruhl Libre
- ESV "LORD"/"GOD" are rendered as Lord/God in small caps
- `GentiumBookPlus-Regular.woff2` is in the repo but no longer used

## Key Implementation Details

### Verse Data Structure

```javascript
{
  "canonical": "John 3:16",
  "passages": ["verse text here"],
  "query": "043003016"
}
```

### Chapter JSON Files

- Located in `chapters/` directory
- Format: `BBBCCC.json` (e.g., `001001.json` = Genesis 1)
- Contains all verses for that chapter with Hebrew/Greek text
- Not loaded by the app; still in Hebrew verse numbering (e.g. Psalm superscriptions as verse 1, Malachi 3:19-24)
- Structure: `{"query":"BBBCCC", "verses":[{}, {verse1}, {verse2}, ...]}`

### Validation

- `isValid()` function checks if verse index is within Bible bounds
- Handles ESV omitted verses (textual variants not in ESV)
- List in `bible_obj.js` line 68

### Book Recommendations

- Amazon affiliate links stored in `rec_obj.js`
- Random selection from the recommendations for the current verse's book
- Shown blurred as a paid hint before answering; shown freely after answering

## Important Notes

- **Game Mechanics**: This is a reference-guessing quiz game, not a memorization tool
- **UI Layout** ("Manuscript Page"):
  - Centered single column; wordmark, then difficulty (left) and language (right) as small-caps text buttons
  - Light/dark theme via `data-theme` on `<html>`, saved in localStorage (`drillsword-theme`), defaulting to the system setting
  - After answering: reference, points, ESV translation (non-English modes) and a canon map (`drawCanonMap()`): the whole Bible as a line with both marks, plus a magnified strip between guess and answer for spans under a quarter of the canon
- **Cookie Storage**: Career scores stored in `document.cookie` (no expiration set)
- **Inline JavaScript**: All application logic in the `<script type="module">` block near the end of index.html
- **Timer Feature**: Hidden by default, tracks time for each verse (max 30 seconds)
- **Attribution**:
  - SBLGNT Greek text requires attribution per license (commented in code)
  - Vulgata Clementina is Public Domain
- **Vulgate XML**: `SF_2014-02-26_LAT_VULGHETZENAUER_(VULGATA CLEMENTINA HETZENAUER EDITORE).xml` - source file for Latin mode
  - Parsed by `parse_vulgate.js` to generate `latin.js`
  - Only includes 66 Protestant canon books (deuterocanonical books excluded)
- **Verse numbering**: `latin.js` and `hebrew.js` use English (ESV) chapter and verse numbering throughout, so references, scoring and the ESV gloss line up
  - Shared logic and rule format in `versification.js` (`remapVerses`, `renumberPsalms`, `checkAgainstEsv`)
  - Hebrew: chapter breaks moved per the standard Hebrew-to-English table (e.g. Malachi 3:19-24 = 4:1-6, Joel 3-4, Daniel 3:31-4:34); rules in `fix_hebrew_versification.js`, which rewrote `hebrew.js` in place (no generator for that file; it marks the file and refuses to run twice)
  - Latin: rules in `parse_vulgate.js`; Jerome's joined or split verses are cut or merged to match, and the Greek additions to Esther (10:4-16:24) and Daniel (3:24-90, 13-14) are left out
  - Psalms: superscriptions (verse 1 or 1-2 in both sources) are folded into verse 1; the Vulgate's Psalm numbers (9-10 and 114-115 joined, 116 and 147 split) are mapped
  - Both scripts fail if any reference falls outside the ESV or an ESV verse goes missing unexpectedly. Known gaps: Hebrew Nehemiah 7:68; Latin Genesis 49:32, Exodus 40:14-15, Song 1:1
  - Where a chapter's verse count already matched, verse breaks can still fall a phrase apart from the ESV
  - 332 Hebrew verses that the original scrape had cut short or garbled (at mid-verse ס/פ marks, ketiv/qere and large letters, e.g. Exodus 22:27, Deuteronomy 6:4) were restored from tanach.us (UXLC 2.6 consonants). Ketiv/qere is given as the qere (read) form, as in the rest of the file

## File Organization

```
drillsword/
├── index.html          # Main application (HTML + JS)
├── bible_obj.js        # Bible structure metadata
├── easy_med.js         # Pre-loaded ESV verses
├── greek.js            # Greek NT (lazy-loaded, ~4.5MB)
├── hebrew.js           # Hebrew OT (lazy-loaded, ~4.3MB)
├── latin.js            # Latin Vulgate (lazy-loaded, ~5.4MB)
├── rec_obj.js          # Book recommendations
├── chapters/           # Pre-fetched verse JSON files (Hebrew/Greek)
├── parse_vulgate.js    # Script to generate latin.js from XML
├── parse_vulgate.py    # Older Python generator (no renumbering; use the .js one)
├── versification.js    # Renumbers verses to ESV (used by parse_vulgate.js and fix_hebrew_versification.js)
├── fix_hebrew_versification.js  # One-off: renumbered hebrew.js to ESV
├── SF_2014-02-26_LAT_VULGHETZENAUER_*.xml  # Source Vulgate XML
├── css/
│   ├── normalize.css
│   └── skeleton.css   # no longer loaded
├── images/             # UI icons and images
├── .htaccess           # Apache config for hosting
└── GentiumBookPlus-Regular.woff2  # Font file
```

## Regenerating Latin Data

If you need to regenerate the `latin.js` file from the Vulgate XML:

```bash
node parse_vulgate.js
```

This will:
- Parse the Vulgata Clementina XML file
- Extract all 66 Protestant canon books (skipping deuterocanonical books)
- Renumber every book to English (ESV) numbering (fails loudly if a reference isn't in the ESV or an ESV verse goes missing unexpectedly)
- Generate `latin.js` with 31,099 verses in the correct format
- Map book names (handles "Psalm" vs "Psalms" naming difference)
