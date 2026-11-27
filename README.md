# IMDb Person Ages

A browser userscript that shows ages on IMDb person pages, title pages, and full cast pages.

Current version: `2.8`  
License: `GPL-3.0-or-later`  
File: `imdb-person-ages.user.js`

It combines two GPL-3.0-or-later scripts:

- IMDBAge by Thomas Stewart: https://greasyfork.org/scripts/2798-imdbage
- IMDb Actor Age: https://greasyfork.org/scripts/388182-imdb-actor-age-imdbage

## What it does

It runs on person pages and title pages:

- `imdb.com/name/…`
- `imdb.com/title/…`

### Person page

- Reads the birth date shown on the page.
- Writes the current age next to that date.
- Next to each credit year, writes how old the person was in that year. A year span is shown as a range.
- Saves the birth date in this browser for later title pages.

### Title page

- Next to the release year, writes how long ago it was.
- In the top cast, writes each actor's age at the film year when that birth date is already saved in this browser.

Person pages and ordinary title pages do not download extra pages.

### Full cast page

On `/title/…/fullcredits/`, the Cast section loads birth dates for that cast and shows each age in the empty space between the character name and the episode count.

- Movies and series both work.
- A series title such as `2022–` is read even when the end year is missing.
- When a row shows its own years, such as `2022-2024`, the age uses that row. Otherwise it uses the title year.
- People with no birth date on IMDb stay unmarked.
- Other crew sections are left unchanged.

Birth dates are saved in `localStorage` under `imdb-age-births`. Nothing is sent anywhere except the IMDb request used to read the cast birth dates.

## What changed in 2.8

The copy previously published here was `2.5`. It only decorated person pages and title pages from birth dates already saved in the browser. Full cast pages showed nothing.

`2.8` adds the full cast behavior:

- Ages are loaded for the Cast section, not only for people you already opened.
- The same page works for a film and for a series.
- Open-ended series years are recognized.
- Each cast row can use its own year or year span.
- The age sits in the open middle of the row, so it does not cover the actor name or the episode count.

Person-page ages, credit ages, and the title-page "how long ago" line are unchanged.

## Install

1. Install Tampermonkey or Violentmonkey.
2. Create a new script.
3. Paste `imdb-person-ages.user.js` and save.
4. Open an IMDb person page or a full cast page.
