// ==UserScript==
// @name          IMDb Person Ages
// @description   Show age at birth date and credits. Title pages show how long ago, plus ages already saved in this browser.
// @namespace     http://www.stewarts.org.uk
// @version       2.5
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
// Both GPL-3.0-or-later. This script does not download extra pages.

(function () {
  'use strict';

  var BIRTHS_KEY = 'imdb-age-births';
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

  function parseShownDate(text) {
    var raw = String(text || '');
    var iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    var monthFirst = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(raw);
    if (monthFirst && MONTHS[monthFirst[1].toLowerCase()] !== undefined) {
      return new Date(Number(monthFirst[3]), MONTHS[monthFirst[1].toLowerCase()], Number(monthFirst[2]));
    }
    var dayFirst = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(raw);
    if (dayFirst && MONTHS[dayFirst[2].toLowerCase()] !== undefined) {
      return new Date(Number(dayFirst[3]), MONTHS[dayFirst[2].toLowerCase()], Number(dayFirst[1]));
    }
    return null;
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

  function ensureStyle() {
    if (document.getElementById('imdb-age-style')) return;
    var s = document.createElement('style');
    s.id = 'imdb-age-style';
    s.textContent = [
      '.ageSpan{font-size:12px !important;line-height:16px !important;font-weight:700 !important;color:red !important;display:block !important;}',
      '.ageSpan.ageSpan-born{color:inherit !important;}',
      '.imdb-age-film{font-size:12px !important;line-height:normal !important;font-weight:700 !important;color:red !important;}'
    ].join('');
    (document.head || document.documentElement).appendChild(s);
  }

  function makeAgeSpan(birth, years) {
    var label;
    if (years instanceof Date) {
      label = String(fullYears(birth, years));
    } else {
      var match = String(years).match(/(\d{4})(?:\u2013|-)?(\d{4})?/);
      if (!match) return null;
      label = String(fullYears(birth, new Date(Number(match[1]), 0, 1)));
      if (match[2]) label += '-' + fullYears(birth, new Date(Number(match[2]), 0, 1));
    }
    var node = document.createElement('div');
    node.className = 'ageSpan';
    node.textContent = '(Age ' + label + ')';
    return node;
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
    for (var i = 0; i < dates.length; i++) {
      if (dates[i].querySelector('.ageSpan')) continue;
      var current = makeAgeSpan(birth, new Date());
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

  function filmYearText() {
    var titleMatch = document.title.match(/\((?:[^()]*)?(\d{4}(?:\s*[–-]\s*\d{4})?)\s*\)/);
    if (titleMatch && titleMatch[1]) return titleMatch[1];
    var list = filmMetaList();
    if (!list) return '';
    var release = list.querySelector('a[href*="/releaseinfo"]');
    var fromRelease = release && release.textContent.match(/(\d{4}(?:\s*[–-]\s*\d{4})?)/);
    if (fromRelease) return fromRelease[1];
    var items = list.querySelectorAll('li');
    for (var i = 0; i < items.length; i++) {
      var fromItem = items[i].textContent.match(/^(\d{4}(?:\s*[–-]\s*\d{4})?)$/);
      if (fromItem) return fromItem[1];
    }
    return '';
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
    var births = loadBirths();
    if (!Object.keys(births).length) return;
    var rows = document.querySelectorAll("[data-testid='title-cast-item'], .cast_list tr.odd, .cast_list tr.even");
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].querySelector('.ageSpan')) continue;
      var actor = rows[i].querySelector("[data-testid='title-cast-item__actor']") || rows[i].querySelector('a[href*="/name/nm"]');
      var who = actor && (actor.href || actor.getAttribute('href') || '').match(/\/name\/nm(\d+)/);
      var id = who && actorKey(who[1]);
      if (!id || !births[id]) continue;
      var birth = parseShownDate(births[id]);
      if (!birth) continue;
      var note = makeAgeSpan(birth, yearText);
      if (!note) continue;
      if (actor && actor.parentNode) actor.after(note);
      else {
        var links = rows[i].querySelectorAll('td > a, div > a');
        if (links[1]) links[1].after(note);
      }
    }
  }

  function paint() {
    try {
      if (/\/name\/nm\d+/.test(location.pathname)) showPersonAges();
      else if (/\/title\/tt\d+/.test(location.pathname)) showTitleAges();
    } catch (err) {
      console.error('IMDb Person Ages', err);
    }
  }

  var paintQueued = false;
  function queuePaint() {
    if (paintQueued) return;
    paintQueued = true;
    Promise.resolve().then(function () {
      paintQueued = false;
      paint();
    });
  }

  function hookHistory() {
    function wrap(type) {
      var orig = history[type];
      if (typeof orig !== 'function') return;
      history[type] = function () {
        var ret = orig.apply(this, arguments);
        queuePaint();
        return ret;
      };
    }
    wrap('pushState');
    wrap('replaceState');
    window.addEventListener('popstate', queuePaint);
  }

  function start() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', start, { once: true });
      return;
    }
    paint();
    new MutationObserver(queuePaint).observe(document.body, { childList: true, subtree: true });
    hookHistory();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) paint();
    });
    window.addEventListener('pageshow', paint);
  }

  start();
})();
