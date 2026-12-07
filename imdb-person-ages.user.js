// ==UserScript==
// @name          IMDb Person Ages
// @description   Automatically show cast ages at release using saved birth dates. Fetch missing dates in batches and keep them in this browser.
// @namespace     http://www.stewarts.org.uk
// @version       2.12
// @license       GPL-3.0-or-later
// @match         https://*.imdb.com/name/*
// @match         https://*.imdb.com/title/*
// @match         http://*.imdb.com/name/*
// @match         http://*.imdb.com/title/*
// @grant         none
// @inject-into   page
// @noframes
// @run-at        document-idle
// ==/UserScript==
//
// Combines IMDBAge by Thomas Stewart
// https://greasyfork.org/scripts/2798-imdbage
// with IMDb Actor Age page behavior
// https://greasyfork.org/scripts/388182-imdb-actor-age-imdbage
// Both GPL-3.0-or-later. Title pages request missing public birth dates directly
// in batches. No person pages, background tabs, or frames are opened.

(function () {
  'use strict';

  var BIRTHS_KEY = 'imdb-age-births';
  var GQL = 'https://caching.graphql.imdb.com/';
  var CAST_GROUP = 'amzn1.imdb.concept.name_credit_group.7caf7d16-5db9-4f4f-8864-d4c6e711c686';
  var NAMES_BIRTHS = [
    'query ($ids: [ID!]!) {',
    '  names(ids: $ids) { id birthDate { date } }',
    '}'
  ].join('\n');
  var CHECKED_KEY = 'imdb-age-births-checked';
  var pendingBirths = new Map();
  var birthRequestChain = Promise.resolve();
  var autoAttempted = new Set();
  var autoPath = '';
  var COLOR_KEY = 'imdb-age-badge-color';
  var castLoading = false;
  var MONTHS = {
    january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
    july: 6, august: 7, september: 8, october: 9, november: 10, december: 11
  };

  function actorKey(num) {
    return String(Number(String(num).replace(/^nm/i, ''), 10) || 0);
  }

  function loadBirths() {
    try {
      var parsed = JSON.parse(localStorage.getItem(BIRTHS_KEY) || '{}');
      var normalized = {};
      Object.keys(parsed || {}).forEach(function (key) {
        var id = actorKey(key);
        if (id !== '0' && parsed[key]) normalized[id] = parsed[key];
      });
      return normalized;
    } catch (err) {
      return {};
    }
  }

  function saveBirth(num, iso) {
    var id = actorKey(num);
    if (id === '0' || !iso) return;
    var all = loadBirths();
    if (all[id] === iso) return;
    all[id] = iso;
    try { localStorage.setItem(BIRTHS_KEY, JSON.stringify(all)); } catch (err) {}
  }

  function calendarDate(year, month, day) {
    var value = new Date(0);
    value.setFullYear(year, month, day);
    value.setHours(0, 0, 0, 0);
    return value.getFullYear() === year && value.getMonth() === month && value.getDate() === day ? value : null;
  }

  function parseShownDate(text) {
    var raw = String(text || '').trim();
    var iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(raw);
    if (iso) return calendarDate(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    var monthFirst = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(raw);
    if (monthFirst && MONTHS[monthFirst[1].toLowerCase()] !== undefined) {
      return calendarDate(Number(monthFirst[3]), MONTHS[monthFirst[1].toLowerCase()], Number(monthFirst[2]));
    }
    var dayFirst = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(raw);
    return dayFirst && MONTHS[dayFirst[2].toLowerCase()] !== undefined ?
      calendarDate(Number(dayFirst[3]), MONTHS[dayFirst[2].toLowerCase()], Number(dayFirst[1])) : null;
  }

  function readJsonDate(key) {
    var nodes = document.querySelectorAll('script[type="application/ld+json"]');
    for (var i = 0; i < nodes.length; i++) {
      try {
        var data = JSON.parse(nodes[i].textContent);
        if (data && data[key]) return parseShownDate(data[key]);
      } catch (err) {}
    }
    return null;
  }

  function isoDate(date) {
    var month = String(date.getMonth() + 1);
    var day = String(date.getDate());
    if (month.length < 2) month = '0' + month;
    if (day.length < 2) day = '0' + day;
    return date.getFullYear() + '-' + month + '-' + day;
  }

  function fullYears(birth, at) {
    var years = at.getFullYear() - birth.getFullYear();
    if (at.getMonth() < birth.getMonth() || (at.getMonth() === birth.getMonth() && at.getDate() < birth.getDate())) years -= 1;
    return years;
  }

  function yearsAgoText(text) {
    var match = String(text || '').match(/(\d{4})(?:\s*[–-]\s*(\d{4}))?/);
    if (!match) return '';
    var now = new Date().getFullYear();
    function part(year) {
      var diff = now - year;
      if (diff > 1) return diff + ' y ago';
      if (diff === 1) return '1 y ago';
      if (diff === 0) return 'This year';
      var ahead = Math.abs(diff);
      return 'in ' + ahead + ' y';
    }
    var label = part(Number(match[1]));
    if (match[2]) label += ' to ' + part(Number(match[2]));
    return label;
  }

  function preferredColor() {
    try { return localStorage.getItem(COLOR_KEY) || ''; } catch (error) { return ''; }
  }

  function applyColor(color) {
    if (/^#[a-f\d]{6}$/i.test(color)) document.documentElement.style.setProperty('--imdb-age-color', color);
    else document.documentElement.style.removeProperty('--imdb-age-color');
  }

  function ensureStyle() {
    if (document.getElementById('imdb-age-style')) return;
    var s = document.createElement('style');
    s.id = 'imdb-age-style';
    s.textContent = [
      '.ageSpan,.imdb-age-film{color:var(--imdb-age-color,#006f83)!important;border:1px solid currentColor;',
      'border-radius:4px;padding:0 .35em;margin-inline-start:.4em;display:inline-block;font-size:.76em;',
      'font-weight:600;line-height:1.35;vertical-align:baseline;white-space:nowrap}',
      '.ageSpan{width:max-content!important;max-width:max-content!important;justify-self:start;align-self:flex-start;flex:0 0 auto}',
      '@media(prefers-color-scheme:dark){.ageSpan,.imdb-age-film{color:var(--imdb-age-color,#75dce5)!important}}',
      '.imdb-age-settings{font-size:.9rem;margin-block:.6rem}.imdb-age-settings button{margin-inline:.5em}'
    ].join('');
    (document.head || document.documentElement).appendChild(s);
    applyColor(preferredColor());
  }

  function makeAgeSpan(birth, release, death) {
    var label, hint;
    if (release instanceof Date) {
      var age = fullYears(birth, release);
      if (age < 0) return null;
      label = (death ? 'Died aged ' : 'Age ') + age;
      hint = death ? 'Age at death' : 'Age on ' + isoDate(release);
    } else {
      var years = String(release).match(/(\d{4})(?:\s*[–-]\s*(\d{4}))?/);
      if (!years) return null;
      var start = calendarDate(Number(years[1]), 0, 1);
      var end = calendarDate(Number(years[2] || years[1]), 11, 31);
      var upper = fullYears(birth, end);
      if (upper < 0) return null;
      var lower = Math.max(0, fullYears(birth, start));
      label = 'Age ' + lower + (lower === upper ? '' : '–' + upper);
      hint = 'Estimated age at release. Only the release year or year range is available.';
    }
    var node = document.createElement('span');
    node.className = 'ageSpan';
    node.textContent = label;
    node.title = hint;
    return node;
  }

  function ensureControls() {
    var heading = document.querySelector('h1');
    if (!heading) return null;
    var box = document.getElementById('imdb-age-settings');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'imdb-age-settings';
    box.className = 'imdb-age-settings';
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    summary.textContent = 'IMDb Person Ages settings';
    var label = document.createElement('label');
    var color = document.createElement('input');
    color.type = 'color';
    color.value = preferredColor() || (matchMedia('(prefers-color-scheme:dark)').matches ? '#75dce5' : '#006f83');
    color.oninput = function () {
      applyColor(color.value);
      try { localStorage.setItem(COLOR_KEY, color.value); } catch (error) {}
    };
    var reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Reset color';
    reset.onclick = function () {
      try { localStorage.removeItem(COLOR_KEY); } catch (error) {}
      applyColor('');
      color.value = matchMedia('(prefers-color-scheme:dark)').matches ? '#75dce5' : '#006f83';
    };
    label.append('Age badge color ', color);
    details.append(summary, label, reset);
    box.appendChild(details);
    heading.after(box);
    return box;
  }

  function showPersonAges() {
    ensureStyle();
    var idMatch = location.pathname.match(/\/name\/nm(\d+)/);
    if (!idMatch) return;
    var id = actorKey(idMatch[1]);
    var dates = document.querySelectorAll("[data-testid='birth-and-death-birthdate'] span:nth-of-type(2)");
    var source = dates[dates.length - 1] || dates[0];
    var birth = (source && parseShownDate(source.textContent)) || readJsonDate('birthDate');
    if (!birth) {
      var saved = loadBirths()[id];
      birth = saved && parseShownDate(saved);
    }
    if (!birth) return;
    saveBirth(id, isoDate(birth));
    var deathField = document.querySelector("[data-testid='birth-and-death-deathdate']");
    var death = readJsonDate('deathDate') || (deathField && parseShownDate(deathField.textContent));
    for (var i = 0; i < dates.length; i++) {
      if (dates[i].querySelector('.ageSpan')) continue;
      if (deathField && !death) continue;
      var current = makeAgeSpan(birth, death || new Date(), !!death);
      if (current && !death) current.title = 'Current age';
      if (!current) continue;
      current.classList.add('ageSpan-born');
      dates[i].appendChild(current);
    }
    var yearCols = document.querySelectorAll('div.ipc-metadata-list-summary-item__cc ul li span.ipc-metadata-list-summary-item__li');
    for (var y = 0; y < yearCols.length; y++) {
      var years = yearCols[y].textContent.trim();
      if (!years || years.length < 4) continue;
      var parent = yearCols[y].parentNode;
      if (!parent || parent.querySelector('.ageSpan')) continue;
      var atYear = makeAgeSpan(birth, years);
      if (atYear) parent.appendChild(atYear);
    }
  }

  function filmMetaList() {
    var title = document.querySelector("[data-testid='hero__pageTitle']");
    if (!title) return null;
    var next = title.nextSibling;
    if (next && next.querySelector && next.querySelector('li')) return next;
    var after = next && next.nextSibling;
    if (after && after.querySelector && after.querySelector('li')) return after;
    return null;
  }

  function yearLabel(text) {
    var raw = String(text || '');
    var range = raw.match(/(\d{4})\s*[–-]\s*(\d{4})/);
    if (range) return range[1] + '-' + range[2];
    var open = raw.match(/(\d{4})\s*[–-]/);
    if (open) return open[1];
    var one = raw.match(/\b((?:19|20)\d{2})\b/);
    return one ? one[1] : '';
  }

  function filmYearText() {
    var fromTitle = yearLabel(document.title);
    var list = filmMetaList();
    if (!list) return fromTitle;
    var release = list.querySelector('a[href*="/releaseinfo"]');
    var fromRelease = release && release.textContent.match(/(\d{4}(?:\s*[–-]\s*\d{4})?)/);
    if (fromRelease) return fromRelease[1];
    var items = list.querySelectorAll('li');
    for (var i = 0; i < items.length; i++) {
      var fromItem = items[i].textContent.match(/^(\d{4}(?:\s*[–-]\s*\d{4})?)$/);
      if (fromItem) return fromItem[1];
    }
    return fromTitle;
  }

  function releaseDate(yearText) {
    var date = readJsonDate('datePublished');
    return date && (String(date.getFullYear()) === yearText || !yearText) ? date : null;
  }

  function loadChecked() {
    try { return JSON.parse(localStorage.getItem(CHECKED_KEY) || '{}') || {}; }
    catch (error) { return {}; }
  }

  function gql(query, variables) {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 20000);
    return fetch(GQL, {
      method: 'POST', credentials: 'omit', signal: controller.signal,
      headers: { 'content-type': 'application/json', 'x-imdb-client-name': 'imdb-web-next' },
      body: JSON.stringify({ query: query, variables: variables || {} })
    }).then(function (res) {
      if (!res.ok) throw new Error('IMDb returned HTTP ' + res.status);
      return res.json();
    }).finally(function () { clearTimeout(timeout); });
  }

  function serializedBirthRequest(work) {
    return birthRequestChain.catch(function () {}).then(function () {
      // Coordinate tabs too; a second film rechecks the saved cache in the lock.
      return navigator.locks ? navigator.locks.request('imdb-age-births', work) : work();
    });
  }

  // One queue for all callers: no duplicate IDs or overlapping batches.
  function requestBirths(ids) {
    var births = loadBirths();
    var checked = loadChecked();
    var fresh = Array.from(new Set(ids)).filter(function (id) {
      return !births[actorKey(id)] && !checked[actorKey(id)] && !pendingBirths.has(id);
    });
    for (var offset = 0; offset < fresh.length; offset += 40) {
      (function (batch) {
        var job = serializedBirthRequest(async function () {
          // Recheck after queued requests or another tab may have saved dates.
          var saved = loadBirths();
          var done = loadChecked();
          var missing = batch.filter(function (id) { return !saved[actorKey(id)] && !done[actorKey(id)]; });
          if (!missing.length) return;
          var json = await gql(NAMES_BIRTHS, { ids: missing });
          var names = json && json.data && json.data.names;
          if (!Array.isArray(names) || (json.errors && json.errors.length)) throw new Error('IMDb did not return birth dates.');
          saved = loadBirths();
          done = loadChecked();
          names.forEach(function (person) {
            if (!person || missing.indexOf(person.id) < 0) return;
            var key = actorKey(person.id);
            var raw = person.birthDate && person.birthDate.date;
            var date = raw && parseShownDate(raw);
            if (date) { saved[key] = isoDate(date); done[key] = true; }
            else if (person.birthDate === null) done[key] = true;
          });
          // Save dates first: a failed write must never mark unsaved dates done.
          localStorage.setItem(BIRTHS_KEY, JSON.stringify(saved));
          localStorage.setItem(CHECKED_KEY, JSON.stringify(done));
        });
        birthRequestChain = job;
        batch.forEach(function (id) { pendingBirths.set(id, job); });
        job.then(clear, clear);
        function clear() { batch.forEach(function (id) { if (pendingBirths.get(id) === job) pendingBirths.delete(id); }); }
      })(fresh.slice(offset, offset + 40));
    }
    return Promise.all(ids.map(function (id) { return pendingBirths.get(id); }).filter(Boolean));
  }

  function autoLoadTitleBirths(rows) {
    if (document.hidden || /\/fullcredits\/?$/.test(location.pathname)) return;
    if (autoPath !== location.pathname) { autoPath = location.pathname; autoAttempted.clear(); }
    var births = loadBirths();
    var checked = loadChecked();
    var missing = new Set();
    rows.forEach(function (row) {
      var actor = row.querySelector('[data-testid="title-cast-item__actor"]') || row.querySelector('a[href*="/name/nm"]');
      var id = actor && nameIdFromHref(actor.getAttribute('href'));
      if (id && !births[actorKey(id)] && !checked[actorKey(id)] && !autoAttempted.has(id)) missing.add(id);
    });
    if (!missing.size) return;
    var ids = Array.from(missing);
    ids.forEach(function (id) { autoAttempted.add(id); });
    var path = location.pathname;
    requestBirths(ids).then(function () {
      if (location.pathname === path) queuePaint();
    }, function (error) {
      console.warn('IMDb Person Ages: could not load cast birth dates.', error.message);
    });
  }

  function fullCastSection() {
    var mark = document.getElementById(CAST_GROUP);
    if (mark && mark.closest) {
      var byId = mark.closest('section');
      if (byId && byId.querySelector('[data-testid="name-credits-list-item"]')) return byId;
    }
    var heads = document.querySelectorAll('h3');
    for (var i = 0; i < heads.length; i++) {
      var text = heads[i].textContent.replace(/\s+/g, ' ').trim();
      if (text !== 'Cast' && text !== 'Series Cast') continue;
      var section = heads[i].closest && heads[i].closest('section');
      if (section && section.querySelector('[data-testid="name-credits-list-item"]')) return section;
    }
    return null;
  }

  function nameIdFromHref(href) {
    var match = String(href || '').match(/\/name\/(nm\d+)/);
    return match ? match[1] : '';
  }

  function rowYearText(row, fallback) {
    var found = yearLabel(row && row.textContent);
    return found || fallback || '';
  }

  function paintCreditAges(section, yearText) {
    var births = loadBirths();
    var rows = section.querySelectorAll('[data-testid="name-credits-list-item"]');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].querySelector('.ageSpan')) continue;
      var actor = rows[i].querySelector('a.name-credits--title-text-big') || rows[i].querySelector('a[href*="/name/nm"]');
      var nm = actor && nameIdFromHref(actor.getAttribute('href') || actor.href);
      var id = nm && actorKey(nm);
      if (!id || !births[id]) continue;
      var birth = parseShownDate(births[id]);
      if (!birth) continue;
      var rowYear = rowYearText(rows[i], yearText);
      var date = releaseDate(yearText);
      var note = makeAgeSpan(birth, rowYear === yearText && date ? date : rowYear);
      if (!note) continue;
      actor.after(note);
    }
  }

  async function fetchBirths(ids, section, yearText, status) {
    var loaded = loadBirths();
    var pagePath = location.pathname;
    try {
      status.textContent = 'Loading missing cast birth dates…';
      await requestBirths(ids);
      if (section.isConnected && location.pathname === pagePath) paintCreditAges(section, yearText);
      var after = loadBirths();
      var count = ids.filter(function (id) { return !loaded[actorKey(id)] && after[actorKey(id)]; }).length;
      return 'Loaded ' + count + ' of ' + ids.length + ' birth dates.';
    } catch (error) {
      return 'Could not finish loading ages. ' + error.message;
    }
  }

  function showFullCreditsAges() {
    if (!/\/fullcredits\/?$/.test(location.pathname)) return;
    var yearText = filmYearText();
    var section = fullCastSection();
    if (!yearText || !section) return;
    paintCreditAges(section, yearText);
    var controls = ensureControls();
    if (!controls || controls.querySelector('[data-age-load]')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.dataset.ageLoad = 'true';
    button.textContent = 'Load cast ages';
    var status = document.createElement('span');
    status.setAttribute('role', 'status');
    button.onclick = async function () {
      if (castLoading) return;
      var currentSection = fullCastSection();
      var currentYear = filmYearText();
      if (!currentSection || !currentYear) return;
      var births = loadBirths();
      var missing = new Set();
      currentSection.querySelectorAll('a.name-credits--title-text-big, a[href*="/name/nm"]').forEach(function (link) {
        var id = nameIdFromHref(link.getAttribute('href') || link.href);
        if (id && !births[actorKey(id)]) missing.add(id);
      });
      if (!missing.size) {
        status.textContent = 'No missing cast ages for the visible credits.';
        return;
      }
      castLoading = true;
      button.disabled = true;
      try { status.textContent = await fetchBirths(Array.from(missing), currentSection, currentYear, status); }
      finally { castLoading = false; button.disabled = false; }
    };
    controls.append(button, status);
  }

  function showTitleAges() {
    ensureStyle();
    var yearText = filmYearText();
    var list = filmMetaList();
    if (list && yearText && !list.querySelector('.imdb-age-film')) {
      var ago = yearsAgoText(yearText);
      var yearItem = null;
      var release = list.querySelector('a[href*="/releaseinfo"]');
      if (release) yearItem = release.closest('li');
      if (!yearItem) {
        var items = list.querySelectorAll('li');
        for (var n = 0; n < items.length; n++) {
          if (new RegExp('^' + yearText.replace(/[–-]/g, '[\\s–-]*') + '$').test(items[n].textContent.trim())) {
            yearItem = items[n];
            break;
          }
        }
      }
      if (ago && yearItem) {
        var item = document.createElement('li');
        item.className = 'ipc-inline-list__item imdb-age-film';
        item.textContent = ago;
        yearItem.after(item);
      }
    }
    if (!yearText) return;
    var released = releaseDate(yearText) || yearText;
    var rows = document.querySelectorAll("[data-testid='title-cast-item'], .cast_list tr.odd, .cast_list tr.even");
    autoLoadTitleBirths(rows);
    var births = loadBirths();
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].querySelector('.ageSpan')) continue;
      var actor = rows[i].querySelector("[data-testid='title-cast-item__actor']") || rows[i].querySelector('a[href*="/name/nm"]');
      var who = actor && (actor.href || actor.getAttribute('href') || '').match(/\/name\/nm(\d+)/);
      var id = who && actorKey(who[1]);
      if (!id || !births[id]) continue;
      var birth = parseShownDate(births[id]);
      if (!birth) continue;
      var note = makeAgeSpan(birth, released);
      if (!note) continue;
      if (actor && actor.parentNode) actor.after(note);
      else {
        var links = rows[i].querySelectorAll('td > a, div > a');
        if (links[1]) links[1].after(note);
      }
    }
  }

  function imdbControlsReady() {
    // window.load does not mean IMDb's React components have hydrated.
    // Leave their child lists untouched until their loading controls settle.
    var controls = document.querySelectorAll(
      '[data-testid="add-to-favorite-people-btn"], [data-testid="add-to-watchlist-btn"], ' +
      '[data-testid^="favorite-people-cta-"], .ipc-watchlist-ribbon'
    );
    for (var i = 0; i < controls.length; i++) {
      var label = (controls[i].getAttribute('aria-label') || controls[i].textContent || '').trim();
      if (/^loading(?:\b|$)/i.test(label) || controls[i].getAttribute('aria-busy') === 'true') return false;
    }
    return true;
  }

  function paint() {
    if (!imdbControlsReady()) {
      queuePaint();
      return;
    }
    try {
      ensureStyle();
      ensureControls();
      if (/\/name\/nm\d+/.test(location.pathname)) showPersonAges();
      else if (/\/title\/tt\d+/.test(location.pathname)) {
        showTitleAges();
        showFullCreditsAges();
      }
    } catch (err) {
      console.error('IMDb Person Ages', err);
    }
  }

  // A task (rather than a microtask) lets IMDb finish its own rendering.
  // Do not react to our badges or unrelated loading/video controls.
  var paintQueued = false;
  var pageReady = document.readyState === 'complete';
  var relevantSelector = [
    'h1', '[data-testid="hero__pageTitle"]',
    '[data-testid="birth-and-death-birthdate"]',
    '[data-testid="birth-and-death-deathdate"]',
    '[data-testid="title-cast-item"]', '[data-testid="name-credits-list-item"]',
    'div.ipc-metadata-list-summary-item__cc', '.cast_list',
    'script[type="application/ld+json"]'
  ].join(',');
  var ownedSelector = '.ageSpan,.imdb-age-film,#imdb-age-settings,#imdb-age-style';

  function isOwned(node) {
    var element = node.nodeType === 1 ? node : node.parentElement;
    return !!(element && element.closest(ownedSelector));
  }

  function relevantMutations(records) {
    return records.some(function (record) {
      if (isOwned(record.target)) return false;
      var changed = Array.from(record.addedNodes).concat(Array.from(record.removedNodes));
      if (changed.length && changed.every(isOwned)) return false;
      var target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (target && target.closest(relevantSelector)) return true;
      return changed.some(function (node) {
        return node.nodeType === 1 && !isOwned(node) &&
          (node.matches(relevantSelector) || node.querySelector(relevantSelector));
      });
    });
  }

  function queuePaint() {
    if (!pageReady || paintQueued) return;
    paintQueued = true;
    setTimeout(function () {
      paintQueued = false;
      paint();
    }, 250);
  }


  function start() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', start, { once: true });
      return;
    }
    queuePaint();
    new MutationObserver(function (records) {
      if (relevantMutations(records)) queuePaint();
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('load', function () {
      pageReady = true;
      queuePaint();
    }, { once: true });
    // Observe route changes without replacing functions owned by IMDb's router.
    window.addEventListener('popstate', queuePaint);
    if (window.navigation) window.navigation.addEventListener('navigatesuccess', queuePaint);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) queuePaint();
    });
    window.addEventListener('pageshow', queuePaint);
  }

  start();
})();
