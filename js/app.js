/*
 * Gut Log — a private, on-device tracker for bowel movements, food, drinks,
 * stress and sleep, with a simple "possible food triggers" analysis.
 *
 * Data model (stored in localStorage under STORE_KEY):
 *   { version: 1, entries: Entry[], settings: {...}, learnedTags: {item: tag[]} }
 *
 * Every entry has an id, a `type`, a `ts` (ISO string) and createdAt/updatedAt.
 *
 *   'bm'    { bristol (1-7, or 0 = gas only, no stool), pain (0-10), urgency (0-3), abnormalities: string[],
 *             color: string|null, notes }
 *   'meal'  { mealType, items: string[] (lowercase), tags: string[], portion, notes }
 *   'drink' { drink (DRINKS id), oz: number, notes }
 *   'day'   { date: 'YYYY-MM-DD', stress (1-5)|null, sleepHours|null,
 *             sleepQuality (1-5)|null, notes }  — one per day, id 'day-YYYY-MM-DD'
 *   'infusion' { med (INFUSION_MEDS id), medName (for 'other'), dose, location,
 *             nextDue: 'YYYY-MM-DD'|null, notes }
 *   'cramp' { severity (0-10)|null, duration (minutes)|null, location|null, notes }
 */
(function () {
  'use strict';

  const STORE_KEY = 'gutlog.v1';
  const THEME_KEY = 'gutlog.theme';
  const RANGE_KEY = 'gutlog.range';
  const HOUR = 3600000;
  const DEFAULT_WINDOW = { windowStart: 2, windowEnd: 24 };

  // ---------- Reference data ----------

  const BRISTOL = [
    { n: 1, name: 'Separate hard lumps', short: 'Hard lumps', desc: 'Hard lumps, like nuts — hard to pass', group: 'Constipated' },
    { n: 2, name: 'Lumpy sausage', desc: 'Sausage-shaped but lumpy', group: 'Constipated' },
    { n: 3, name: 'Cracked sausage', desc: 'Sausage with cracks on the surface', group: 'Typical' },
    { n: 4, name: 'Smooth snake', desc: 'Smooth and soft, like a snake', group: 'Typical' },
    { n: 5, name: 'Soft blobs', desc: 'Soft blobs with clear-cut edges', group: 'Loose' },
    { n: 6, name: 'Mushy', desc: 'Fluffy, ragged pieces — mushy', group: 'Loose' },
    { n: 7, name: 'Watery', desc: 'Watery, no solid pieces — entirely liquid', group: 'Loose' }
  ];

  const URGENCY = ['None', 'Some', 'Urgent', 'Accident'];

  const ABNORMALITIES = [
    { id: 'blood_bright', label: 'Bright red blood', flag: true, blood: true },
    { id: 'blood_dark', label: 'Dark / maroon blood', flag: true, blood: true },
    { id: 'black_tarry', label: 'Black / tarry', flag: true, blood: true },
    { id: 'mucus', label: 'Mucus' },
    { id: 'pus', label: 'Pus', flag: true },
    { id: 'undigested', label: 'Undigested food' },
    { id: 'greasy', label: 'Greasy / floating' },
    { id: 'foul', label: 'Unusually foul smell' },
    { id: 'straining', label: 'Straining' },
    { id: 'incomplete', label: 'Felt incomplete' },
    { id: 'gas', label: 'Lots of gas' }
  ];
  const ABN_BY_ID = Object.fromEntries(ABNORMALITIES.map(a => [a.id, a]));

  const COLORS = [
    { id: 'brown', label: 'Brown', hex: '#6b4226' },
    { id: 'light_brown', label: 'Light brown', hex: '#a0703f' },
    { id: 'dark_brown', label: 'Dark brown', hex: '#3e2412' },
    { id: 'yellow', label: 'Yellow', hex: '#d4b020' },
    { id: 'green', label: 'Green', hex: '#4f7a2a' },
    { id: 'red', label: 'Red', hex: '#b3261e' },
    { id: 'black', label: 'Black', hex: '#111111' },
    { id: 'pale', label: 'Pale / clay', hex: '#d8cfb8' }
  ];
  const COLOR_BY_ID = Object.fromEntries(COLORS.map(c => [c.id, c]));

  const PAIN_WORDS = ['None', 'Minimal', 'Mild', 'Mild', 'Moderate', 'Moderate', 'Moderate', 'Severe', 'Severe', 'Very severe', 'Worst'];

  // Simple illustrations of each Bristol type (viewBox 0 0 100 40).
  const BRISTOL_SVG = {
    1: '<circle cx="16" cy="21" r="7"/><circle cx="34" cy="18" r="6"/><circle cx="50" cy="23" r="7"/><circle cx="67" cy="18" r="6"/><circle cx="84" cy="22" r="7"/>',
    2: '<circle cx="20" cy="21" r="10"/><circle cx="33" cy="18" r="10"/><circle cx="46" cy="22" r="10"/><circle cx="59" cy="18" r="10"/><circle cx="72" cy="22" r="10"/><circle cx="83" cy="19" r="9"/>',
    3: '<rect x="8" y="11" width="84" height="18" rx="9"/><path class="crack" d="M24 11l3 6M38 11l-2 5M52 11l3 7M66 11l-3 5M78 12l2 5M30 29l2-5M58 29l-3-5"/>',
    4: '<path class="snake" d="M10 24c10-14 22-14 32-4s22 10 32-2 14-6 16-2"/>',
    5: '<ellipse cx="20" cy="22" rx="12" ry="9"/><ellipse cx="49" cy="20" rx="13" ry="10"/><ellipse cx="78" cy="22" rx="12" ry="9"/>',
    6: '<path d="M8 26c2-8 8-7 10-11 3-5 9-3 11 0 3-4 10-5 12 0 3-3 9-2 10 3 3-3 10-2 11 3 4-2 9 0 10 4 3 0 8 3 7 8-3 4-9 2-12 3-5 2-10 0-14 1-6 1-10-1-15 0-6 1-10-1-15 0-6 1-12 1-15-1z"/>',
    7: '<path class="water" d="M6 26c6-6 14-8 26-6s18 6 30 2 22-6 32 0c4 3 0 8-8 8H14c-8 0-11-1-8-4z"/><circle cx="30" cy="16" r="2.5"/><circle cx="62" cy="15" r="2"/>'
  };

  // A trip that was just gas counts as a bowel movement with Bristol type 0.
  const GAS = 0;
  const isStool = e => e.bristol >= 1;
  BRISTOL_SVG[GAS] = '<g class="gas"><circle cx="28" cy="24" r="8"/><circle cx="48" cy="16" r="10"/><circle cx="70" cy="24" r="8"/></g>';
  const typeLabel = n => (n === GAS ? 'Gas only' : `Type ${n}`);
  const typePhrase = n => (n === GAS ? 'gas only' : `type ${n}`);
  const typeName = n => (n === GAS ? 'No stool, just gas' : BRISTOL[n - 1].name);

  function bristolSvg(n) {
    return '<svg class="stool" viewBox="0 0 100 40" aria-hidden="true">' + BRISTOL_SVG[n] + '</svg>';
  }

  const MEAL_TYPES = [
    { id: 'breakfast', label: 'Breakfast' },
    { id: 'lunch', label: 'Lunch' },
    { id: 'dinner', label: 'Dinner' },
    { id: 'snack', label: 'Snack' }
  ];
  const MEAL_BY_ID = Object.fromEntries(MEAL_TYPES.map(m => [m.id, m]));

  const PORTIONS = [
    { id: 'small', label: 'Small' },
    { id: 'normal', label: 'Normal' },
    { id: 'large', label: 'Large' }
  ];

  // Tags with keywords used to auto-tag typed foods. Keywords match whole
  // words (with an optional plural "s"/"es"), so "tea" won't match "steak".
  const FOOD_TAGS = [
    { id: 'dairy', label: 'Dairy', kw: ['milk', 'cheese', 'yogurt', 'yoghurt', 'ice cream', 'cream', 'butter', 'latte', 'cappuccino', 'pizza', 'mac and cheese', 'queso', 'alfredo', 'milkshake', 'custard', 'pudding', 'whey', 'cheesecake', 'quesadilla', 'nachos', 'lasagna', 'cheeseburger', 'frappuccino', 'kefir'] },
    { id: 'gluten', label: 'Gluten / wheat', kw: ['bread', 'toast', 'pasta', 'spaghetti', 'noodle', 'pizza', 'bagel', 'sandwich', 'burger', 'cheeseburger', 'bun', 'wrap', 'cracker', 'cereal', 'cookie', 'cake', 'muffin', 'pancake', 'waffle', 'donut', 'doughnut', 'pretzel', 'croissant', 'beer', 'wheat', 'barley', 'rye', 'couscous', 'biscuit', 'pie', 'ramen', 'sub', 'pastry', 'breaded', 'lasagna', 'mac and cheese', 'dumpling', 'flour tortilla', 'brownie', 'quesadilla'] },
    { id: 'fiber', label: 'High fiber / raw veg', kw: ['salad', 'broccoli', 'cauliflower', 'cabbage', 'kale', 'spinach', 'lettuce', 'raw', 'bran', 'oat', 'oatmeal', 'whole wheat', 'whole grain', 'brown rice', 'quinoa', 'nut', 'almond', 'peanut', 'walnut', 'cashew', 'seed', 'chia', 'flax', 'popcorn', 'corn', 'apple', 'pear', 'berry', 'strawberry', 'strawberries', 'blueberry', 'blueberries', 'raspberry', 'raspberries', 'prune', 'celery', 'carrot', 'brussels sprout', 'asparagus', 'vegetable', 'veggie', 'coleslaw', 'granola', 'trail mix', 'artichoke'] },
    { id: 'legumes', label: 'Beans / legumes', kw: ['bean', 'lentil', 'chickpea', 'hummus', 'pea', 'edamame', 'tofu', 'falafel', 'refried beans', 'burrito', 'dal'] },
    { id: 'onion_garlic', label: 'Onion / garlic', kw: ['onion', 'garlic', 'shallot', 'leek', 'scallion', 'salsa', 'marinara', 'guacamole', 'onion rings'] },
    { id: 'spicy', label: 'Spicy', kw: ['spicy', 'hot sauce', 'chili', 'chilli', 'jalapeno', 'jalapeño', 'sriracha', 'curry', 'buffalo', 'cajun', 'wings', 'tabasco', 'hot cheetos', 'kimchi', 'hot wings', 'pepper flakes', 'habanero', 'vindaloo', 'szechuan'] },
    { id: 'fatty', label: 'Fried / fatty', kw: ['fried', 'fries', 'fry', 'burger', 'cheeseburger', 'bacon', 'sausage', 'pizza', 'wings', 'nugget', 'chips', 'donut', 'doughnut', 'cheesesteak', 'gravy', 'alfredo', 'mayo', 'tempura', 'fast food', 'onion rings', 'hot dog', 'pepperoni', 'fried chicken', 'nachos', 'quesadilla', 'ice cream', 'milkshake', 'cheesecake', 'ribs', 'brisket', 'avocado'] },
    { id: 'red_meat', label: 'Red meat', kw: ['beef', 'steak', 'burger', 'cheeseburger', 'pork', 'lamb', 'ham', 'bacon', 'sausage', 'pepperoni', 'meatball', 'brisket', 'ribs', 'hot dog', 'salami', 'chorizo', 'veal', 'cheesesteak', 'meatloaf', 'pulled pork', 'lasagna'] },
    { id: 'processed', label: 'Processed', kw: ['hot dog', 'deli', 'salami', 'pepperoni', 'bacon', 'ham', 'sausage', 'nugget', 'chips', 'frozen', 'instant', 'ramen', 'fast food', 'candy', 'soda', 'spam', 'jerky', 'lunch meat', 'cereal', 'hot pocket', 'cheetos', 'doritos', 'pop tart', 'lunchable'] },
    { id: 'sugar', label: 'Sugar / sweeteners', kw: ['candy', 'chocolate', 'cake', 'cookie', 'donut', 'doughnut', 'ice cream', 'soda', 'juice', 'sugar', 'sweet', 'dessert', 'pastry', 'syrup', 'honey', 'gum', 'sugar free', 'sugar-free', 'diet soda', 'sorbitol', 'xylitol', 'energy drink', 'gatorade', 'pie', 'brownie', 'muffin', 'jam', 'jelly', 'milkshake', 'frappuccino', 'pop tart', 'cheesecake', 'smoothie'] },
    { id: 'caffeine', label: 'Caffeine', kw: ['coffee', 'espresso', 'latte', 'cappuccino', 'tea', 'cola', 'coke', 'pepsi', 'mountain dew', 'dr pepper', 'energy drink', 'red bull', 'monster', 'matcha', 'cold brew', 'frappuccino', 'americano', 'mocha'] },
    { id: 'alcohol', label: 'Alcohol', kw: ['beer', 'wine', 'vodka', 'whiskey', 'whisky', 'rum', 'tequila', 'gin', 'cocktail', 'margarita', 'hard seltzer', 'cider', 'sake', 'champagne', 'mimosa', 'alcohol', 'bourbon', 'ipa', 'lager', 'seltzer'] }
  ];
  const TAG_BY_ID = Object.fromEntries(FOOD_TAGS.map(t => [t.id, t]));
  const TAG_MATCHERS = FOOD_TAGS.map(t => ({
    id: t.id,
    re: new RegExp('(^|[^a-z])(' + t.kw.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(s|es)?([^a-z]|$)')
  }));

  const DRINKS = [
    { id: 'water', label: 'Water', tags: [] },
    { id: 'coffee', label: 'Coffee', tags: ['caffeine'] },
    { id: 'tea', label: 'Tea', tags: ['caffeine'] },
    { id: 'soda', label: 'Soda', tags: ['sugar', 'caffeine'] },
    { id: 'diet_soda', label: 'Diet soda', tags: ['sugar', 'caffeine'] },
    { id: 'juice', label: 'Juice', tags: ['sugar'] },
    { id: 'milk', label: 'Milk', tags: ['dairy'] },
    { id: 'alcohol', label: 'Alcohol', tags: ['alcohol'] },
    { id: 'sports', label: 'Sports / electrolyte', tags: ['sugar'] },
    { id: 'energy', label: 'Energy drink', tags: ['caffeine', 'sugar'] },
    { id: 'smoothie', label: 'Smoothie / shake', tags: ['sugar'] },
    { id: 'other', label: 'Other', tags: [] }
  ];
  const DRINK_BY_ID = Object.fromEntries(DRINKS.map(d => [d.id, d]));
  const OZ_PRESETS = [8, 12, 16, 20, 32];

  const STRESS = ['Very low', 'Low', 'Medium', 'High', 'Very high'];
  const SLEEP_Q = ['Terrible', 'Poor', 'OK', 'Good', 'Great'];

  const CRAMP_DURATIONS = [
    { id: 5, label: 'A few min' },
    { id: 15, label: '15 min' },
    { id: 30, label: '30 min' },
    { id: 60, label: '1 hour' },
    { id: 120, label: '2+ hours' }
  ];
  const CRAMP_LOCATIONS = [
    { id: 'lower_right', label: 'Lower right' },
    { id: 'lower_left', label: 'Lower left' },
    { id: 'lower_middle', label: 'Lower middle' },
    { id: 'navel', label: 'Around belly button' },
    { id: 'upper', label: 'Upper belly' },
    { id: 'all_over', label: 'All over' }
  ];
  const CRAMP_LOC_BY_ID = Object.fromEntries(CRAMP_LOCATIONS.map(l => [l.id, l]));
  const durationText = m => (m >= 120 ? '2+ hours' : m >= 60 ? '1 hour' : m ? `${m} min` : '');

  const INFUSION_MEDS = [
    { id: 'infliximab', label: 'Infliximab (Remicade, Inflectra…)' },
    { id: 'vedolizumab', label: 'Vedolizumab (Entyvio)' },
    { id: 'ustekinumab', label: 'Ustekinumab (Stelara)' },
    { id: 'risankizumab', label: 'Risankizumab (Skyrizi)' },
    { id: 'mirikizumab', label: 'Mirikizumab (Omvoh)' },
    { id: 'guselkumab', label: 'Guselkumab (Tremfya)' },
    { id: 'iron', label: 'Iron infusion' },
    { id: 'other', label: 'Other' }
  ];
  const INF_BY_ID = Object.fromEntries(INFUSION_MEDS.map(m => [m.id, m]));
  // Short display name, e.g. "Entyvio" or "Infliximab".
  function infName(e) {
    if (e.med === 'other') return e.medName || 'Infusion';
    const m = INF_BY_ID[e.med];
    if (!m) return 'Infusion';
    const brand = m.label.match(/\(([^,)…]+)/);
    return brand ? brand[1] : m.label;
  }

  const ICONS = {
    meal: '<svg class="entry-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.5 1-4 3.5-4 7v3h4"/></svg>',
    drink: '<svg class="entry-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12l-1.5 16a1.5 1.5 0 0 1-1.5 1.3H9a1.5 1.5 0 0 1-1.5-1.3L6 4zM6.7 10h10.6"/></svg>',
    day: '<svg class="entry-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    infusion: '<svg class="entry-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2h8M10 2v3M14 2v3M7 5h10v8a5 5 0 0 1-10 0zM12 18v4M10 9h4"/></svg>',
    cramp: '<svg class="entry-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h3l2-5 3 10 3-8 2 3h5"/></svg>',
    event: '<svg class="entry-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>'
  };

  // Calendar events (appointments, tests, meds, trips). Colors live in CSS (.ev-<id>).
  const EVENT_KINDS = [
    { id: 'appt', label: 'Appointment' },
    { id: 'test', label: 'Test / procedure' },
    { id: 'meds', label: 'Meds / pharmacy' },
    { id: 'other', label: 'Other' }
  ];
  const EVENT_KIND_BY_ID = Object.fromEntries(EVENT_KINDS.map(k => [k.id, k]));

  // ---------- Storage ----------

  function emptyStore() {
    return { version: 1, entries: [], settings: { ...DEFAULT_WINDOW }, learnedTags: {} };
  }

  // In the Android app, the native side keeps a mirror of the store in the
  // app's private files (included in Android's own backups).
  const NATIVE = window.GutLogAndroid || null;

  function parseStore(raw) {
    try {
      const data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.entries) ? data : null;
    } catch (e) { return null; }
  }

  function loadStore() {
    try {
      let raw = localStorage.getItem(STORE_KEY);
      if (NATIVE) {
        // Use whichever copy was saved most recently.
        const mirror = NATIVE.restore();
        const a = parseStore(raw), b = parseStore(mirror);
        if (b && (!a || (b.savedAt || 0) > (a.savedAt || 0))) raw = mirror;
      }
      if (!raw) return emptyStore();
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.entries)) return emptyStore();
      data.settings = { ...DEFAULT_WINDOW, ...(data.settings || {}) };
      data.learnedTags = data.learnedTags || {};
      return data;
    } catch (e) {
      console.error('Could not read saved data', e);
      return emptyStore();
    }
  }

  function saveStore() {
    try {
      store.savedAt = Date.now();
      const json = JSON.stringify(store);
      let ok = false;
      try { localStorage.setItem(STORE_KEY, json); ok = true; } catch (e) { if (!NATIVE) throw e; }
      if (NATIVE) { NATIVE.persist(json); ok = true; sendWidgetSummary(); }
      if (ok) scheduleBackup();
      return ok;
    } catch (e) {
      console.error(e);
      toast('Could not save — storage may be full or blocked.');
      return false;
    }
  }

  function prefGet(key, fallback) {
    try { return localStorage.getItem(key) ?? fallback; } catch (e) { return fallback; }
  }
  function prefSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  let store = loadStore();

  const byNewest = (a, b) => b.ts.localeCompare(a.ts);
  function entriesOf(type) {
    return store.entries.filter(e => e.type === type).sort(byNewest);
  }
  const bmEntries = () => entriesOf('bm');

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function getWindow() {
    const s = store.settings || DEFAULT_WINDOW;
    return { start: s.windowStart, end: s.windowEnd };
  }

  // ---------- Helpers ----------

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const pad = n => String(n).padStart(2, '0');
  function toLocalInput(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function dayKey(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function dateFromKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  function startOfDay(d) {
    const x = new Date(d); x.setHours(0, 0, 0, 0); return x;
  }
  function fmtTime(d) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  function fmtDayHeading(d) {
    const today = startOfDay(new Date());
    const diff = Math.round((today - startOfDay(d)) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
  }
  function fmtShortDate(d) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  const round1 = n => Math.round(n * 10) / 10;
  const pct = r => Math.round(100 * r) + '%';
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function normFood(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  let toastTimer;
  // A short tap of the phone's vibration motor when something is saved.
  function buzz() {
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* not supported */ }
  }

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function hasBlood(e) {
    return (e.abnormalities || []).some(a => ABN_BY_ID[a] && ABN_BY_ID[a].blood);
  }

  // What counts as a "problem" bowel movement for trigger analysis.
  const PROBLEMS = [
    { id: 'loose', label: 'Loose (6–7)', test: e => e.bristol >= 6 },
    { id: 'pain', label: 'Pain 4+', test: e => (e.pain || 0) >= 4 },
    { id: 'bloodMucus', label: 'Blood / mucus', test: e => hasBlood(e) || (e.abnormalities || []).includes('mucus') },
    { id: 'urgency', label: 'Urgent / accident', test: e => (e.urgency || 0) >= 2 }
  ];
  const isProblem = e => PROBLEMS.some(p => p.test(e));

  // Foods & drinks (not water) eaten within the reaction window before `ts`.
  function intakeBefore(ts) {
    const { start, end } = getWindow();
    const t = new Date(ts).getTime();
    return store.entries
      .filter(e => (e.type === 'meal' || (e.type === 'drink' && e.drink !== 'water')))
      .filter(e => { const dt = t - new Date(e.ts).getTime(); return dt >= start * HOUR && dt <= end * HOUR; })
      .sort(byNewest);
  }
  function intakeNames(e) {
    return e.type === 'meal' ? (e.items || []) : [(DRINK_BY_ID[e.drink] || DRINK_BY_ID.other).label.toLowerCase()];
  }

  // ---------- Navigation ----------

  let currentView = 'today';
  let lastMain = 'today';      // the tab to go back to from Settings
  let calView = 'month';       // Calendar tab: month grid or list (the old History)
  let insMode = 'overview';    // Insights tab: overview or food triggers
  const MAIN_VIEWS = ['today', 'calendar', 'insights'];
  function showView(name) {
    // History and Triggers now live inside Calendar and Insights.
    if (name === 'history') { calView = 'list'; name = 'calendar'; }
    if (name === 'triggers') { insMode = 'triggers'; name = 'insights'; }
    currentView = name;
    if (MAIN_VIEWS.includes(name)) lastMain = name;
    document.body.dataset.view = name;
    closeAddSheet();
    if (name !== 'calendar') closeCalSheet();
    $$('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + name));
    $$('.tab').forEach(t => {
      const on = t.dataset.view === name;
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    if (name === 'today') renderToday();
    if (name === 'report') renderReport();
    if (name === 'calendar') renderCalendar();
    if (name === 'insights') renderInsights();
    if (name === 'settings') { renderSettings(); renderSampleCard(); drawInfSchedule(); }
    if (name === 'log') refreshLogExtras();
    window.scrollTo(0, 0);
  }

  // ---------- Log forms ----------

  const forms = {
    bm: $('#bm-form'),
    meal: $('#meal-form'),
    drink: $('#drink-form'),
    day: $('#day-form'),
    infusion: $('#infusion-form'),
    cramp: $('#cramp-form'),
    event: $('#event-form')
  };
  const TITLES = {
    bm: ['Log a bowel movement', 'Edit bowel movement'],
    meal: ['Log food', 'Edit food'],
    drink: ['Log a drink', 'Edit drink'],
    day: ['Daily check-in', 'Edit check-in'],
    infusion: ['Log an infusion', 'Edit infusion'],
    cramp: ['Log cramping', 'Edit cramping'],
    event: ['Add an event', 'Edit event']
  };
  const SAVE_LABELS = { bm: 'Save entry', meal: 'Save food', drink: 'Save drink', day: 'Save check-in', infusion: 'Save infusion', cramp: 'Save cramping', event: 'Save event' };
  let logType = 'bm';
  const form = forms.bm;
  // Where to go after saving, deleting or cancelling a form opened from the calendar.
  let returnTo = null;
  function leaveLog(fallback) {
    const to = returnTo || fallback;
    returnTo = null;
    showView(to);
  }

  function radios(name, options, checkedId) {
    return options.map(o => `
      <label><input type="radio" name="${name}" value="${o.id}" ${String(o.id) === String(checkedId) ? 'checked' : ''}><span>${esc(o.label)}</span></label>`).join('');
  }
  const checkedVal = (f, name) => (f.querySelector(`input[name="${name}"]:checked`) || {}).value;
  function setRadio(f, name, value) {
    $$(`input[name="${name}"]`, f).forEach(i => { i.checked = value != null && i.value === String(value); });
  }

  function setLogType(type) {
    logType = type;
    setRadio($('#log-switch'), 'logtype', type);
    Object.entries(forms).forEach(([t, f]) => f.classList.toggle('hidden', t !== type));
    $('#log-title').textContent = TITLES[type][forms[type].elements.id.value ? 1 : 0];
  }

  function setEditing(type, editing) {
    const f = forms[type];
    $('.btn-save', f).textContent = editing ? 'Save changes' : SAVE_LABELS[type];
    $('.btn-cancel', f).classList.toggle('hidden', !editing);
    $('.btn-delete', f).classList.toggle('hidden', !editing);
    if (type === logType) $('#log-title').textContent = TITLES[type][editing ? 1 : 0];
  }

  function resetForm(type = 'bm') {
    const f = forms[type];
    f.reset();
    f.elements.id.value = '';
    setEditing(type, false);
    ({ bm: resetBm, meal: resetMeal, drink: resetDrink, day: resetDay, infusion: resetInfusion, cramp: resetCramp, event: resetEvent })[type]();
  }
  const resetAllForms = () => Object.keys(forms).forEach(resetForm);

  function fillForm(entry) {
    const type = entry.type;
    if (!forms[type]) return;
    resetForm(type);
    forms[type].elements.id.value = entry.id;
    ({ bm: fillBm, meal: fillMeal, drink: fillDrink, day: fillDay, infusion: fillInfusion, cramp: fillCramp, event: fillEvent })[type](entry);
    setEditing(type, true);
    setLogType(type);
  }

  function readWhen(input) {
    const when = input.value ? new Date(input.value) : new Date();
    if (isNaN(when)) { toast('That date/time doesn’t look right.'); return null; }
    return when;
  }

  function saveEntry(f, data, msg) {
    const now = new Date().toISOString();
    const id = f.elements.id.value || data.id;
    const existing = id && store.entries.findIndex(e => e.id === id);
    if (id && existing >= 0) {
      store.entries[existing] = { ...store.entries[existing], ...data, updatedAt: now };
    } else {
      store.entries.push({ id: id || uid(), createdAt: now, ...data, updatedAt: now });
    }
    if (!saveStore()) return false;
    buzz();
    const wasEditing = !!f.elements.id.value;
    if (quickMode && f.dataset.type === 'bm') {
      endQuickMode();
      resetForm('bm');
      if (NATIVE) NATIVE.quickDone(`Saved ${typePhrase(data.bristol)} at ${fmtTime(new Date(data.ts))}`);
      return true;
    }
    toast(wasEditing ? 'Changes saved' : msg);
    resetForm(f.dataset.type);
    leaveLog(f.dataset.type === 'event' ? 'calendar' : wasEditing && f.dataset.type !== 'day' ? 'history' : 'today');
    return true;
  }

  function onDelete(ev) {
    const f = ev.target.closest('form');
    const id = f.elements.id.value;
    if (!id) return;
    if (!confirm('Delete this entry? This can’t be undone.')) return;
    store.entries = store.entries.filter(e => e.id !== id);
    saveStore();
    toast('Entry deleted');
    resetForm(f.dataset.type);
    leaveLog(f.dataset.type === 'event' ? 'calendar' : 'history');
  }

  // Things on the log screen that depend on other entries.
  function refreshLogExtras() {
    updateBeforeFood();
    updateTodayFluids();
    refreshFoodSuggestions();
  }

  // --- Bowel movement ---

  function buildBmForm() {
    $('#bristol-grid').innerHTML = BRISTOL.concat([{ n: GAS, desc: 'Just gas, no stool' }]).map(b => `
      <label class="bristol-opt">
        <input type="radio" name="bristol" value="${b.n}" aria-label="${typeLabel(b.n)}: ${esc(b.desc)}">
        <span class="bristol-card">
          ${bristolSvg(b.n)}
          <span class="bt-num">${typeLabel(b.n)}</span>
          <span class="bt-desc">${esc(b.desc)}</span>
        </span>
      </label>`).join('');

    $('#urgency-group').innerHTML = radios('urgency', URGENCY.map((u, i) => ({ id: i, label: u })), 0);

    $('#abn-group').innerHTML = ABNORMALITIES.map(a => `
      <label class="${a.flag ? 'flag' : ''}"><input type="checkbox" name="abn" value="${a.id}"><span>${esc(a.label)}</span></label>`).join('');

    $('#color-group').innerHTML = COLORS.map(c => `
      <label><input type="radio" name="color" value="${c.id}"><span><i class="color-dot" style="background:${c.hex}"></i>${esc(c.label)}</span></label>`).join('');
    makeDeselectable($$('#color-group input'));

    $('#bristol-grid').addEventListener('change', updateBristolHint);
    $('#f-pain').addEventListener('input', updatePainOut);
    $('#f-when').addEventListener('change', updateBeforeFood);
    form.addEventListener('submit', onSubmitBm);
  }

  // Allow deselecting an optional radio by tapping it again.
  function makeDeselectable(inputs) {
    inputs.forEach(input => {
      input.addEventListener('pointerdown', () => { input.dataset.wasChecked = input.checked ? '1' : ''; });
      input.addEventListener('click', () => {
        if (input.dataset.wasChecked) { input.checked = false; input.dataset.wasChecked = ''; }
      });
    });
  }

  function updatePainOut() {
    const v = Number($('#f-pain').value);
    $('#pain-out').textContent = `${v} · ${PAIN_WORDS[v]}`;
  }

  function updateBristolHint() {
    const sel = form.querySelector('input[name="bristol"]:checked');
    const hint = $('#bristol-hint');
    if (!sel) { hint.textContent = 'Tap the type that best matches.'; return; }
    if (Number(sel.value) === GAS) { hint.textContent = 'Gas only — counts as a bowel movement, with no stool type.'; return; }
    const b = BRISTOL[Number(sel.value) - 1];
    hint.textContent = `Type ${b.n} — ${b.name}. Usually considered: ${b.group.toLowerCase()}.`;
  }

  // Shows what was eaten/drunk in the reaction window before this BM.
  function updateBeforeFood() {
    const box = $('#bm-before-food');
    const when = $('#f-when').value ? new Date($('#f-when').value) : new Date();
    if (isNaN(when) || !store.entries.some(e => e.type === 'meal' || e.type === 'drink')) { box.classList.add('hidden'); return; }
    const { start, end } = getWindow();
    const intake = intakeBefore(when);
    box.classList.remove('hidden');
    box.innerHTML = `<h3>Eaten ${start}–${end} h before this</h3>` + (intake.length
      ? `<ul class="intake-list">${intake.map(e => `<li><span>${esc(fmtShortDate(new Date(e.ts)))} ${esc(fmtTime(new Date(e.ts)))}</span> ${esc(intakeNames(e).join(', '))}</li>`).join('')}</ul>`
      : '<p>Nothing logged in that window.</p>');
  }

  function resetBm() {
    $('#f-when').value = toLocalInput(new Date());
    updatePainOut();
    updateBristolHint();
    updateBeforeFood();
  }

  function fillBm(entry) {
    $('#f-when').value = toLocalInput(new Date(entry.ts));
    setRadio(form, 'bristol', entry.bristol);
    $('#f-pain').value = entry.pain ?? 0;
    setRadio(form, 'urgency', entry.urgency ?? 0);
    (entry.abnormalities || []).forEach(a => {
      const cb = form.querySelector(`input[name="abn"][value="${a}"]`);
      if (cb) cb.checked = true;
    });
    if (entry.color) setRadio(form, 'color', entry.color);
    $('#f-notes').value = entry.notes || '';
    updatePainOut();
    updateBristolHint();
    updateBeforeFood();
  }

  function onSubmitBm(ev) {
    ev.preventDefault();
    const bristol = checkedVal(form, 'bristol');
    if (!bristol) {
      toast('Pick a Bristol stool type first.');
      $('#bristol-grid').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const when = readWhen($('#f-when'));
    if (!when) return;
    saveEntry(form, {
      type: 'bm',
      ts: when.toISOString(),
      bristol: Number(bristol),
      pain: Number($('#f-pain').value),
      urgency: Number(checkedVal(form, 'urgency') || 0),
      abnormalities: $$('input[name="abn"]:checked', form).map(i => i.value),
      color: checkedVal(form, 'color') || null,
      notes: $('#f-notes').value.trim()
    }, 'Bowel movement saved');
  }

  // --- Food ---

  let mealItems = [];
  let tagOverrides = {}; // tag id -> true/false when the user taps a tag

  function autoTagsFor(item) {
    if (store.learnedTags[item]) return store.learnedTags[item];
    return TAG_MATCHERS.filter(m => m.re.test(item)).map(m => m.id);
  }
  function autoTags() {
    const set = new Set();
    mealItems.forEach(i => autoTagsFor(i).forEach(t => set.add(t)));
    return set;
  }

  function defaultMealType(d) {
    const h = d.getHours() + d.getMinutes() / 60;
    if (h >= 5 && h < 10.5) return 'breakfast';
    if (h >= 11 && h < 14.5) return 'lunch';
    if (h >= 17 && h < 21) return 'dinner';
    return 'snack';
  }

  function foodFrequency() {
    const counts = new Map();
    entriesOf('meal').forEach(m => (m.items || []).forEach(i => counts.set(i, (counts.get(i) || 0) + 1)));
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }

  function buildMealForm() {
    const f = forms.meal;
    $('#mealtype-group').innerHTML = radios('mealType', MEAL_TYPES, 'snack');
    $('#portion-group').innerHTML = radios('portion', PORTIONS, 'normal');
    $('#tag-group').innerHTML = FOOD_TAGS.map(t => `
      <label><input type="checkbox" name="tag" value="${t.id}"><span>${esc(t.label)}</span></label>`).join('');

    const input = $('#f-food-input');
    const add = () => {
      input.value.split(',').map(normFood).filter(Boolean).forEach(addMealItem);
      input.value = '';
      renderMealItems();
    };
    $('#btn-add-food').addEventListener('click', () => { add(); input.focus(); });
    input.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); add(); }
    });
    // Picking from the suggestion list adds it straight away.
    input.addEventListener('input', ev => {
      if (ev.inputType === 'insertReplacementText' || (ev.inputType == null && input.value)) {
        const v = normFood(input.value);
        if ($$('#food-suggest option').some(o => o.value === v)) add();
      }
    });

    $('#food-items').addEventListener('click', ev => {
      const b = ev.target.closest('[data-remove]');
      if (!b) return;
      mealItems = mealItems.filter(i => i !== b.dataset.remove);
      renderMealItems();
    });
    $('#food-frequent').addEventListener('click', ev => {
      const b = ev.target.closest('[data-add]');
      if (!b) return;
      addMealItem(b.dataset.add);
      renderMealItems();
    });
    $('#tag-group').addEventListener('change', ev => {
      tagOverrides[ev.target.value] = ev.target.checked;
    });
    $('#f-meal-when').addEventListener('change', () => {
      if (!f.elements.id.value) {
        const d = new Date($('#f-meal-when').value);
        if (!isNaN(d)) setRadio(f, 'mealType', defaultMealType(d));
      }
    });
    f.addEventListener('submit', onSubmitMeal);
  }

  function addMealItem(item) {
    if (item && !mealItems.includes(item)) mealItems.push(item);
  }

  function renderMealItems() {
    $('#food-items').innerHTML = mealItems.map(i => `
      <button type="button" class="item-chip selected" data-remove="${esc(i)}" aria-label="Remove ${esc(i)}">${esc(i)}<span aria-hidden="true">×</span></button>`).join('');
    const auto = autoTags();
    $$('#tag-group input').forEach(cb => {
      cb.checked = tagOverrides[cb.value] ?? auto.has(cb.value);
    });
    refreshFoodSuggestions();
  }

  function refreshFoodSuggestions() {
    const freq = foodFrequency();
    $('#food-suggest').innerHTML = freq.slice(0, 300).map(([i]) => `<option value="${esc(i)}">`).join('');
    const top = freq.filter(([i]) => !mealItems.includes(i)).slice(0, 12);
    $('#food-frequent-wrap').classList.toggle('hidden', !top.length);
    $('#food-frequent').innerHTML = top.map(([i]) => `<button type="button" class="item-chip" data-add="${esc(i)}">+ ${esc(i)}</button>`).join('');
  }

  function resetMeal() {
    const now = new Date();
    $('#f-meal-when').value = toLocalInput(now);
    setRadio(forms.meal, 'mealType', defaultMealType(now));
    setRadio(forms.meal, 'portion', 'normal');
    mealItems = [];
    tagOverrides = {};
    renderMealItems();
  }

  function fillMeal(entry) {
    $('#f-meal-when').value = toLocalInput(new Date(entry.ts));
    setRadio(forms.meal, 'mealType', entry.mealType || 'snack');
    setRadio(forms.meal, 'portion', entry.portion || 'normal');
    mealItems = (entry.items || []).slice();
    // Keep the saved tags exactly as they were.
    tagOverrides = Object.fromEntries(FOOD_TAGS.map(t => [t.id, (entry.tags || []).includes(t.id)]));
    renderMealItems();
    $('#f-meal-notes').value = entry.notes || '';
  }

  function onSubmitMeal(ev) {
    ev.preventDefault();
    const f = forms.meal;
    const pending = normFood($('#f-food-input').value);
    if (pending) { pending.split(',').map(normFood).filter(Boolean).forEach(addMealItem); $('#f-food-input').value = ''; renderMealItems(); }
    if (!mealItems.length) {
      toast('Add at least one food.');
      $('#f-food-input').focus();
      return;
    }
    const when = readWhen($('#f-meal-when'));
    if (!when) return;
    const tags = $$('#tag-group input:checked').map(i => i.value);
    // Remember the tags chosen for a single food so it's tagged the same next time.
    if (mealItems.length === 1) store.learnedTags[mealItems[0]] = tags;
    saveEntry(f, {
      type: 'meal',
      ts: when.toISOString(),
      mealType: checkedVal(f, 'mealType') || 'snack',
      items: mealItems.slice(),
      tags,
      portion: checkedVal(f, 'portion') || 'normal',
      notes: $('#f-meal-notes').value.trim()
    }, 'Food saved');
  }

  // --- Drink ---

  function lastDrink(kind) {
    return entriesOf('drink').find(d => !kind || d.drink === kind);
  }

  function buildDrinkForm() {
    const f = forms.drink;
    $('#drink-group').innerHTML = radios('drink', DRINKS, 'water');
    $('#oz-group').innerHTML = radios('ozPreset', OZ_PRESETS.map(o => ({ id: o, label: o + ' oz' })), 8);
    $('#drink-group').addEventListener('change', ev => {
      const prev = lastDrink(ev.target.value);
      if (prev && prev.oz) setOz(prev.oz);
    });
    $('#oz-group').addEventListener('change', ev => { $('#f-drink-oz').value = ev.target.value; });
    $('#f-drink-oz').addEventListener('input', () => setRadio(f, 'ozPreset', Number($('#f-drink-oz').value)));
    f.addEventListener('submit', onSubmitDrink);
  }

  function setOz(oz) {
    $('#f-drink-oz').value = oz;
    setRadio(forms.drink, 'ozPreset', oz);
  }

  function updateTodayFluids() {
    const todayKey = dayKey(new Date());
    const today = entriesOf('drink').filter(d => dayKey(new Date(d.ts)) === todayKey);
    const total = today.reduce((s, d) => s + (d.oz || 0), 0);
    const water = today.filter(d => d.drink === 'water').reduce((s, d) => s + (d.oz || 0), 0);
    $('#today-fluids').innerHTML = today.length
      ? `Today so far: <b>${round1(total)} oz</b> total · ${round1(water)} oz water`
      : 'No drinks logged today yet.';
  }

  function resetDrink() {
    $('#f-drink-when').value = toLocalInput(new Date());
    const prev = lastDrink();
    setRadio(forms.drink, 'drink', prev ? prev.drink : 'water');
    setOz(prev && prev.oz ? prev.oz : 8);
    updateTodayFluids();
  }

  function fillDrink(entry) {
    $('#f-drink-when').value = toLocalInput(new Date(entry.ts));
    setRadio(forms.drink, 'drink', entry.drink);
    setOz(entry.oz || 0);
    $('#f-drink-notes').value = entry.notes || '';
  }

  function onSubmitDrink(ev) {
    ev.preventDefault();
    const f = forms.drink;
    const drink = checkedVal(f, 'drink');
    if (!drink) { toast('Pick a drink.'); return; }
    const oz = Number($('#f-drink-oz').value);
    if (!(oz > 0)) { toast('Enter an amount in oz.'); $('#f-drink-oz').focus(); return; }
    const when = readWhen($('#f-drink-when'));
    if (!when) return;
    saveEntry(f, {
      type: 'drink',
      ts: when.toISOString(),
      drink,
      oz,
      notes: $('#f-drink-notes').value.trim()
    }, `${DRINK_BY_ID[drink].label} saved`);
  }

  // --- Daily check-in ---

  function buildDayForm() {
    const f = forms.day;
    $('#stress-group').innerHTML = radios('stress', STRESS.map((s, i) => ({ id: i + 1, label: s })), null);
    $('#sleepq-group').innerHTML = radios('sleepQ', SLEEP_Q.map((s, i) => ({ id: i + 1, label: s })), null);
    makeDeselectable($$('#stress-group input, #sleepq-group input'));
    $('#f-day-date').addEventListener('change', () => loadDay($('#f-day-date').value));
    $$('[data-step]', f).forEach(b => b.addEventListener('click', () => {
      const input = $('#f-sleep-hours');
      const v = Math.min(16, Math.max(0, (Number(input.value) || 7) + Number(b.dataset.step)));
      input.value = v;
    }));
    f.addEventListener('submit', onSubmitDay);
  }

  // Selecting a date loads that day's check-in if there is one.
  function loadDay(key) {
    const existing = key && store.entries.find(e => e.type === 'day' && e.date === key);
    if (existing) { fillForm(existing); return; }
    const f = forms.day;
    f.reset();
    f.elements.id.value = '';
    $('#f-day-date').value = key || dayKey(new Date());
    setEditing('day', false);
  }

  function resetDay() {
    $('#f-day-date').value = dayKey(new Date());
    const existing = store.entries.find(e => e.type === 'day' && e.date === dayKey(new Date()));
    if (existing) {
      // Today's check-in already exists: show it so it can be updated.
      forms.day.elements.id.value = existing.id;
      fillDay(existing);
      setEditing('day', true);
    }
  }

  function fillDay(entry) {
    $('#f-day-date').value = entry.date;
    setRadio(forms.day, 'stress', entry.stress);
    $('#f-sleep-hours').value = entry.sleepHours ?? '';
    setRadio(forms.day, 'sleepQ', entry.sleepQuality);
    $('#f-day-notes').value = entry.notes || '';
  }

  function onSubmitDay(ev) {
    ev.preventDefault();
    const f = forms.day;
    const date = $('#f-day-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('Pick a day.'); return; }
    const stress = checkedVal(f, 'stress');
    const sleepQ = checkedVal(f, 'sleepQ');
    const hoursRaw = $('#f-sleep-hours').value;
    const sleepHours = hoursRaw === '' ? null : Number(hoursRaw);
    if (!stress && !sleepQ && sleepHours == null && !$('#f-day-notes').value.trim()) {
      toast('Fill in at least one thing.');
      return;
    }
    if (sleepHours != null && (isNaN(sleepHours) || sleepHours < 0 || sleepHours > 24)) { toast('Sleep hours should be 0–24.'); return; }
    // One check-in per day: the id is derived from the date.
    const id = 'day-' + date;
    const oldId = f.elements.id.value;
    if (oldId && oldId !== id) store.entries = store.entries.filter(e => e.id !== oldId);
    f.elements.id.value = store.entries.some(e => e.id === id) ? id : '';
    saveEntry(f, {
      id,
      type: 'day',
      date,
      ts: dateFromKey(date).toISOString(),
      stress: stress ? Number(stress) : null,
      sleepHours,
      sleepQuality: sleepQ ? Number(sleepQ) : null,
      notes: $('#f-day-notes').value.trim()
    }, 'Check-in saved');
  }

  // ---------- Today (home) ----------
  //
  // A date strip, an inline bowel movement logger (tap a Bristol type, add
  // details, Log) and the day's food, fluids and check-in.

  const Q_DETAILS = [
    { id: 'urgent', label: 'Urgent', urgency: 2 },
    { id: 'accident', label: 'Accident', urgency: 3 },
    { id: 'blood_bright', label: 'Bright red blood', flag: true },
    { id: 'blood_dark', label: 'Dark blood', flag: true },
    { id: 'black_tarry', label: 'Black / tarry', flag: true },
    { id: 'mucus', label: 'Mucus' }
  ];
  const SHORT_NAMES = ['Hard lumps', 'Lumpy sausage', 'Cracked sausage', 'Smooth snake', 'Soft blobs', 'Mushy', 'Watery'];
  const Q_GAS = 8; // the quick picker's value for "gas only" (0 means nothing picked)
  const shortName = n => (n === GAS || n === Q_GAS ? 'Gas only' : SHORT_NAMES[n - 1]);
  const ICON = {
    bowel: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
    food: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.5 1-4 3.5-4 7v3h4"/></svg>',
    drink: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg>',
    mood: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    infusion: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2h8M10 2v3M14 2v3M7 5h10v8a5 5 0 0 1-10 0zM12 18v4M10 9h4"/></svg>',
    cramp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h3l2-5 3 10 3-8 2 3h5"/></svg>',
    event: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
    doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/></svg>'
  };

  let selDay = dayKey(new Date());
  const quick = { type: 0, details: new Set(), pain: 0 };

  const isToday = key => key === dayKey(new Date());
  const entriesOnDay = (key, type) => store.entries
    .filter(e => (!type || e.type === type) && (e.type === 'day' ? e.date === key : dayKey(new Date(e.ts)) === key))
    .sort((a, b) => a.ts.localeCompare(b.ts));

  // The time to use for an entry logged now on the selected day.
  function timeOnSelDay() {
    const now = new Date();
    if (isToday(selDay)) return now;
    const d = dateFromKey(selDay);
    d.setHours(now.getHours(), now.getMinutes(), 0, 0);
    return d;
  }

  function addEntry(data, msg) {
    const now = new Date().toISOString();
    store.entries.push({ id: uid(), createdAt: now, updatedAt: now, ...data });
    if (!saveStore()) { store.entries.pop(); return false; }
    buzz();
    toast(msg);
    if (currentView === 'calendar') renderCalendar();
    else if (currentView === 'insights') renderInsights();
    else renderToday();
    return true;
  }

  function dayStatus(bms) {
    if (!bms.length) return null;
    if (bms.some(e => hasBlood(e) || (e.abnormalities || []).includes('pus'))) return ['alert', 'Blood noted'];
    if (bms.length >= 6 || bms.some(e => e.bristol >= 6 || (e.urgency || 0) >= 2 || (e.pain || 0) >= 7)) return ['watch', 'Watch'];
    return ['ok', 'Normal'];
  }

  function renderDateStrip() {
    const today = startOfDay(new Date());
    const days = [];
    for (let i = 6; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); days.push(d); }
    $('#date-strip').innerHTML = days.map(d => {
      const k = dayKey(d);
      const bms = entriesOnDay(k, 'bm');
      const dot = bms.length ? `<i class="${bms.some(hasBlood) ? 'flag' : ''}"></i>` : '';
      return `<button type="button" role="tab" class="day-pill ${k === selDay ? 'sel' : ''}" aria-selected="${k === selDay}" data-day="${k}">
        <b>${d.getDate()}</b><small>${isToday(k) ? 'Today' : esc(d.toLocaleDateString([], { weekday: 'short' }))}</small>${dot}</button>`;
    }).join('');
  }

  function renderToday() {
    if (currentView !== 'today') return;
    renderDateStrip();
    const d = dateFromKey(selDay);
    $('#today-title').textContent = (isToday(selDay) ? 'Today, ' : d.toLocaleDateString([], { weekday: 'long' }) + ', ') +
      d.toLocaleDateString([], { day: 'numeric', month: 'long' });

    const bms = entriesOnDay(selDay, 'bm');
    const meals = entriesOnDay(selDay, 'meal');
    const drinks = entriesOnDay(selDay, 'drink');
    const check = entriesOnDay(selDay, 'day')[0];
    const status = dayStatus(bms);
    const last = bms[bms.length - 1];
    const when = timeOnSelDay();
    const oz = drinks.reduce((s, x) => s + (x.oz || 0), 0);
    const water = drinks.filter(x => x.drink === 'water').reduce((s, x) => s + (x.oz || 0), 0);

    $('#today').innerHTML = `
      ${glanceChips()}

      <div class="card logger">
        <div class="logger-head">
          <div class="bm-count"><b>${bms.length}</b> ${bms.length === 1 ? 'bowel movement' : 'bowel movements'} ${isToday(selDay) ? 'today' : 'this day'}</div>
          ${status ? `<span class="status-pill ${status[0]}">${status[1]}</span>` : ''}
        </div>
        <p class="bm-last">${last ? `Last: ${esc(fmtTime(new Date(last.ts)))} · <span>${typeLabel(last.bristol)}</span>` : 'Tap a type to log one.'}</p>

        <div class="qtypes" role="group" aria-label="Bristol type">
          ${BRISTOL.map(b => `
            <button type="button" class="qtype" data-qtype="${b.n}" aria-pressed="${quick.type === b.n}" aria-label="Type ${b.n}: ${esc(b.desc)}">
              <span class="qicon">${bristolSvg(b.n)}</span><small>${SHORT_NAMES[b.n - 1]}</small>
            </button>`).join('')}
            <button type="button" class="qtype" data-qtype="${Q_GAS}" aria-pressed="${quick.type === Q_GAS}" aria-label="Gas only, no stool">
              <span class="qicon">${bristolSvg(GAS)}</span><small>Gas only</small>
            </button>
        </div>

        ${quick.type ? `<div class="qchips">
          ${Q_DETAILS.map(q => `<button type="button" class="qchip ${q.flag ? 'flag' : ''}" data-qdetail="${q.id}" aria-pressed="${quick.details.has(q.id)}">${q.label}</button>`).join('')}
        </div>
        <label class="qpain">Pain <input type="range" min="0" max="10" step="1" value="${quick.pain}" id="q-pain" aria-label="Pain 0 to 10"><output id="q-pain-out">${quick.pain} · ${PAIN_WORDS[quick.pain]}</output></label>
        ${isToday(selDay) ? '' : `<p class="past-note">Logging for ${esc(d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))} at ${esc(fmtTime(when))}. Use More details to change the time.</p>`}
        <div class="qlog">
          <span class="qsel">${quick.type === Q_GAS ? '<b>Gas only</b> · no stool' : quick.type ? `<b>Type ${quick.type}</b> · ${SHORT_NAMES[quick.type - 1]}` : 'Pick a type'}</span>
          <button type="button" class="link" id="q-more">More details</button>
          <button type="button" class="btn-log" id="q-log">Log</button>
        </div>` : ''}
      </div>

      <div class="card">
        <div class="card-head"><h3>Day log</h3></div>
        ${dayTimeline()}
      </div>`;
  }

  // One row of small chips summing up the day; each opens what it describes.
  function glanceChips() {
    const cramps = entriesOnDay(selDay, 'cramp');
    const meals = entriesOnDay(selDay, 'meal').length;
    const oz = entriesOnDay(selDay, 'drink').reduce((s, x) => s + (x.oz || 0), 0);
    const check = entriesOnDay(selDay, 'day')[0];
    const chips = [
      `<button type="button" class="glance-chip" data-open="cramp"><b>${cramps.length}</b> cramping</button>`,
      `<button type="button" class="glance-chip" data-open="meal"><b>${meals}</b> ${meals === 1 ? 'meal' : 'meals'}</button>`,
      `<button type="button" class="glance-chip" data-add-sheet="drink"><b>${round1(oz)}</b> oz fluids</button>`,
      `<button type="button" class="glance-chip" data-open="day">${check && (check.stress || check.sleepHours != null)
        ? [check.stress ? `Stress <b>${esc(STRESS[check.stress - 1].toLowerCase())}</b>` : '', check.sleepHours != null ? `slept <b>${check.sleepHours} h</b>` : ''].filter(Boolean).join(' · ')
        : 'Check-in'}</button>`
    ];
    const st = infusionStatus();
    if (st && st.daysTo != null) {
      const late = st.daysTo < 0, soon = st.daysTo <= 7;
      const txt = late ? `Infusion <b>overdue ${plural(-st.daysTo, 'day')}</b>` : st.daysTo === 0 ? 'Infusion <b>today</b>' : `Infusion in <b>${plural(st.daysTo, 'day')}</b>`;
      chips.push(`<button type="button" class="glance-chip inf ${late ? 'late' : soon ? 'soon' : ''}" data-open="infusion">${txt}</button>`);
    }
    const today = dayKey(new Date());
    const next = entriesOf('event').filter(e => isKeyStr(e.date) && (e.endDate || e.date) >= today && e.date <= addDaysKey(today, 14))
      .sort((x, y) => x.ts.localeCompare(y.ts))[0];
    if (next) {
      const n = Math.max(0, daysBetween(today, next.date));
      const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : dateFromKey(next.date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
      chips.push(`<button type="button" class="glance-chip" data-goto="calendar"><i class="ev-dot ev-${esc((EVENT_KIND_BY_ID[next.kind] || EVENT_KIND_BY_ID.other).id)}"></i><b>${esc(next.title || 'Event')}</b> ${esc(when)}</button>`);
    }
    return `<div class="glance" role="group" aria-label="This day at a glance">${backupChip()}${chips.join('')}</div>`;
  }

  function dayTimeline() {
    const items = entriesOnDay(selDay).filter(e => e.type !== 'day' && e.type !== 'event');
    const events = entriesOf('event').filter(e => isKeyStr(e.date) && e.date <= selDay && (e.endDate || e.date) >= selDay);
    if (!items.length && !events.length) return '<p class="muted">Everything you log for this day shows up here. Tap an item to edit it.</p>';
    const evRows = events.map(e => `<li><span class="t">${esc(e.endDate ? 'All day' : eventWhen(e))}</span><button type="button" data-edit="${esc(e.id)}"><i class="ev-dot ev-${esc((EVENT_KIND_BY_ID[e.kind] || EVENT_KIND_BY_ID.other).id)}"></i><b>${esc(e.title || 'Event')}</b></button></li>`).join('');
    return `<ul class="mini-list">${evRows}${items.map(e => {
      let text;
      if (e.type === 'bm') {
        const extra = [e.pain ? `pain ${e.pain}` : '', e.urgency >= 2 ? URGENCY[e.urgency].toLowerCase() : '',
          ...(e.abnormalities || []).map(a => ABN_BY_ID[a] ? ABN_BY_ID[a].label.toLowerCase() : '')].filter(Boolean);
        text = `<b>${typeLabel(e.bristol)}</b>${isStool(e) ? ` · ${SHORT_NAMES[e.bristol - 1]}` : ''}${extra.length ? ` · ${esc(extra.join(', '))}` : ''}`;
      } else if (e.type === 'meal') text = `<b>${esc((MEAL_BY_ID[e.mealType] || MEAL_BY_ID.snack).label)}</b> · ${esc((e.items || []).join(', '))}`;
      else if (e.type === 'infusion') text = `<b>Infusion</b> · ${esc(infName(e))}${e.dose ? ` · ${esc(e.dose)}` : ''}`;
      else if (e.type === 'cramp') text = `<b>Cramping</b>${e.severity != null ? ` · ${e.severity}/10` : ''}${e.duration ? ` · ${esc(durationText(e.duration))}` : ''}`;
      else text = `<b>${esc((DRINK_BY_ID[e.drink] || DRINK_BY_ID.other).label)}</b> · ${round1(e.oz || 0)} oz`;
      return `<li><span class="t">${esc(fmtTime(new Date(e.ts)))}</span><button type="button" data-edit="${esc(e.id)}">${text}</button></li>`;
    }).join('')}</ul>`;
  }

  function quickEntry() {
    const urgency = quick.details.has('accident') ? 3 : quick.details.has('urgent') ? 2 : 0;
    return {
      type: 'bm',
      ts: timeOnSelDay().toISOString(),
      bristol: quick.type === Q_GAS ? GAS : quick.type,
      pain: quick.pain,
      urgency,
      abnormalities: Q_DETAILS.filter(q => !q.urgency && quick.details.has(q.id)).map(q => q.id),
      color: null,
      notes: ''
    };
  }

  function resetQuick() {
    quick.type = 0;
    quick.details.clear();
    quick.pain = 0;
  }

  // Open a full form, dated on the selected day.
  function openLog(type) {
    Object.keys(forms).forEach(t => { if (forms[t].elements.id.value && t !== 'day') resetForm(t); });
    resetForm(type);
    if (!isToday(selDay)) {
      const when = toLocalInput(timeOnSelDay());
      if (type === 'bm') { $('#f-when').value = when; updateBeforeFood(); }
      if (type === 'meal') { $('#f-meal-when').value = when; setRadio(forms.meal, 'mealType', defaultMealType(timeOnSelDay())); }
      if (type === 'drink') $('#f-drink-when').value = when;
      if (type === 'infusion') $('#f-inf-when').value = when;
      if (type === 'cramp') $('#f-cramp-when').value = when;
      if (type === 'event') $('#f-ev-date').value = selDay;
      if (type === 'day') loadDay(selDay);
    }
    setLogType(type);
    showView('log');
  }

  function bindToday() {
    $('#date-strip').addEventListener('click', ev => {
      const b = ev.target.closest('[data-day]');
      if (!b) return;
      selDay = b.dataset.day;
      renderToday();
    });

    const root = $('#today');
    root.addEventListener('click', ev => {
      const t = ev.target.closest('[data-qtype]');
      if (t) { const n = Number(t.dataset.qtype); quick.type = quick.type === n ? 0 : n; return renderToday(); }
      const q = ev.target.closest('[data-qdetail]');
      if (q) {
        const id = q.dataset.qdetail;
        if (quick.details.has(id)) quick.details.delete(id);
        else {
          quick.details.add(id);
          if (id === 'urgent') quick.details.delete('accident');
          if (id === 'accident') quick.details.delete('urgent');
        }
        return renderToday();
      }
      if (ev.target.closest('#q-log')) {
        if (!quick.type) return;
        const data = quickEntry();
        if (addEntry(data, `Logged ${typePhrase(data.bristol)} at ${fmtTime(new Date(data.ts))}`)) { resetQuick(); renderToday(); }
        return;
      }
      if (ev.target.closest('#q-more')) {
        const data = quickEntry();
        openLog('bm');
        $('#f-when').value = toLocalInput(new Date(data.ts));
        if (quick.type) setRadio(form, 'bristol', data.bristol);
        $('#f-pain').value = data.pain;
        setRadio(form, 'urgency', data.urgency);
        data.abnormalities.forEach(a => { const cb = form.querySelector(`input[name="abn"][value="${a}"]`); if (cb) cb.checked = true; });
        updatePainOut(); updateBristolHint(); updateBeforeFood();
        resetQuick();
        return;
      }
      const open = ev.target.closest('[data-open]');
      if (open) return openLog(open.dataset.open);
      const sheetBtn = ev.target.closest('[data-add-sheet]');
      if (sheetBtn) openAddSheet(sheetBtn.dataset.addSheet);
    });
    root.addEventListener('input', ev => {
      if (ev.target.id !== 'q-pain') return;
      quick.pain = Number(ev.target.value);
      $('#q-pain-out').textContent = `${quick.pain} · ${PAIN_WORDS[quick.pain]}`;
    });
  }

  // --- Cramping ---

  function updateCrampOut() {
    const v = Number($('#f-cramp-sev').value);
    $('#cramp-sev-out').textContent = `${v} · ${PAIN_WORDS[v]}`;
  }

  function buildCrampForm() {
    const f = forms.cramp;
    $('#cramp-dur-group').innerHTML = radios('crampDur', CRAMP_DURATIONS, null);
    $('#cramp-loc-group').innerHTML = radios('crampLoc', CRAMP_LOCATIONS, null);
    makeDeselectable($$('#cramp-dur-group input, #cramp-loc-group input'));
    $('#f-cramp-sev').addEventListener('input', updateCrampOut);
    f.addEventListener('submit', onSubmitCramp);
  }

  function resetCramp() {
    $('#f-cramp-when').value = toLocalInput(new Date());
    $('#f-cramp-sev').value = 5;
    updateCrampOut();
  }

  function fillCramp(entry) {
    $('#f-cramp-when').value = toLocalInput(new Date(entry.ts));
    $('#f-cramp-sev').value = entry.severity ?? 5;
    setRadio(forms.cramp, 'crampDur', entry.duration);
    setRadio(forms.cramp, 'crampLoc', entry.location);
    $('#f-cramp-notes').value = entry.notes || '';
    updateCrampOut();
  }

  function onSubmitCramp(ev) {
    ev.preventDefault();
    const f = forms.cramp;
    const when = readWhen($('#f-cramp-when'));
    if (!when) return;
    const dur = checkedVal(f, 'crampDur');
    saveEntry(f, {
      type: 'cramp',
      ts: when.toISOString(),
      severity: Number($('#f-cramp-sev').value),
      duration: dur ? Number(dur) : null,
      location: checkedVal(f, 'crampLoc') || null,
      notes: $('#f-cramp-notes').value.trim()
    }, 'Cramping saved');
  }

  const crampEntries = () => entriesOf('cramp');

  // --- Infusion ---

  function addWeeks(d, w) { const x = new Date(d); x.setDate(x.getDate() + 7 * w); return x; }
  const SCHEDULES = [4, 6, 8, 12];
  // The usual gap between infusions, in weeks (Settings → Infusion schedule).
  const infWeeks = () => (store.settings && store.settings.infusionWeeks) || 8;
  // When an interval button is selected, the next date follows the infusion date.
  function updateInfNext() {
    const w = Number(checkedVal(forms.infusion, 'infInterval'));
    const when = $('#f-inf-when').value ? new Date($('#f-inf-when').value) : new Date();
    if (w && !isNaN(when)) $('#f-inf-next').value = dayKey(addWeeks(when, w));
  }

  function buildInfusionForm() {
    const f = forms.infusion;
    $('#inf-med-group').innerHTML = radios('infMed', INFUSION_MEDS, null);
    $('#inf-med-group').addEventListener('change', () => {
      $('#f-inf-other').classList.toggle('hidden', checkedVal(f, 'infMed') !== 'other');
    });
    $('#inf-interval').addEventListener('change', updateInfNext);
    $('#f-inf-when').addEventListener('change', updateInfNext);
    $('#f-inf-next').addEventListener('input', () => setRadio(f, 'infInterval', null));
    f.addEventListener('submit', onSubmitInfusion);
  }

  // New infusions default to the last one's medication, dose and place, and
  // to the usual schedule for the next date.
  function resetInfusion() {
    const f = forms.infusion;
    const now = new Date();
    $('#f-inf-when').value = toLocalInput(now);
    const prev = entriesOf('infusion')[0];
    setRadio(f, 'infMed', prev ? prev.med : null);
    $('#f-inf-other').value = prev && prev.med === 'other' ? prev.medName || '' : '';
    $('#f-inf-other').classList.toggle('hidden', !(prev && prev.med === 'other'));
    $('#f-inf-dose').value = prev ? prev.dose || '' : '';
    $('#f-inf-where').value = prev ? prev.location || '' : '';
    setRadio(f, 'infInterval', infWeeks());
    updateInfNext();
    $('#inf-sched-note').textContent = `schedule: every ${infWeeks()} weeks`;
  }

  function fillInfusion(entry) {
    const f = forms.infusion;
    $('#f-inf-when').value = toLocalInput(new Date(entry.ts));
    setRadio(f, 'infMed', entry.med);
    $('#f-inf-other').value = entry.medName || '';
    $('#f-inf-other').classList.toggle('hidden', entry.med !== 'other');
    $('#f-inf-dose').value = entry.dose || '';
    $('#f-inf-where').value = entry.location || '';
    $('#f-inf-next').value = entry.nextDue || '';
    setRadio(f, 'infInterval', null);
    $('#f-inf-notes').value = entry.notes || '';
  }

  function onSubmitInfusion(ev) {
    ev.preventDefault();
    const f = forms.infusion;
    const med = checkedVal(f, 'infMed');
    if (!med) { toast('Pick the medication.'); return; }
    const medName = $('#f-inf-other').value.trim();
    if (med === 'other' && !medName) { toast('Enter the medication name.'); $('#f-inf-other').focus(); return; }
    const when = readWhen($('#f-inf-when'));
    if (!when) return;
    const next = $('#f-inf-next').value;
    if (next && dateFromKey(next) <= startOfDay(when)) { toast('The next infusion should be after this one.'); return; }
    saveEntry(f, {
      type: 'infusion',
      ts: when.toISOString(),
      med,
      medName: med === 'other' ? medName : '',
      dose: $('#f-inf-dose').value.trim(),
      location: $('#f-inf-where').value.trim(),
      nextDue: next || null,
      notes: $('#f-inf-notes').value.trim()
    }, 'Infusion saved');
  }

  // Latest infusion and when the next one is due.
  function infusionStatus() {
    const list = entriesOf('infusion');
    if (!list.length) return null;
    const last = list[0];
    const today = startOfDay(new Date());
    const due = last.nextDue ? dateFromKey(last.nextDue) : addWeeks(startOfDay(new Date(last.ts)), infWeeks());
    const daysTo = due ? Math.round((startOfDay(due) - today) / 86400000) : null;
    const daysSince = Math.round((today - startOfDay(new Date(last.ts))) / 86400000);
    const upcoming = [1, 2].map(k => addWeeks(due, k * infWeeks()));
    return { last, due, daysTo, daysSince, count: list.length, upcoming };
  }

  // Compare the first 2 weeks after each infusion with the last 2 weeks
  // before the next one ("wearing off"), over complete cycles.
  function infusionCycles() {
    const inf = entriesOf('infusion').slice().reverse();
    const bms = bmEntries();
    if (inf.length < 2 || !bms.length) return null;
    const firstBm = startOfDay(new Date(bms[bms.length - 1].ts));
    const win = (from, days) => {
      const to = new Date(from); to.setDate(to.getDate() + days);
      const items = bms.filter(e => { const t = new Date(e.ts); return t >= from && t < to; });
      const bucketDays = new Set(items.filter(hasBlood).map(e => dayKey(new Date(e.ts)))).size;
      return { days, n: items.length, loose: items.filter(e => e.bristol >= 6).length,
        pain: items.reduce((s, e) => s + (e.pain || 0), 0), bloodDays: bucketDays };
    };
    const early = [], late = [];
    for (let i = 0; i + 1 < inf.length; i++) {
      const a = startOfDay(new Date(inf[i].ts)), b = startOfDay(new Date(inf[i + 1].ts));
      const gap = Math.round((b - a) / 86400000);
      if (gap < 21 || a < firstBm) continue;
      const e0 = new Date(a); e0.setDate(e0.getDate() + 1);
      const l0 = new Date(b); l0.setDate(l0.getDate() - 14);
      early.push(win(e0, 14));
      late.push(win(l0, 14));
    }
    if (!early.length) return null;
    const sum = arr => arr.reduce((acc, w) => ({ days: acc.days + w.days, n: acc.n + w.n, loose: acc.loose + w.loose, pain: acc.pain + w.pain, bloodDays: acc.bloodDays + w.bloodDays }), { days: 0, n: 0, loose: 0, pain: 0, bloodDays: 0 });
    const E = sum(early), L = sum(late);
    const fmt = W => ({ perDay: W.n / W.days, loosePerDay: W.loose / W.days, pain: W.n ? W.pain / W.n : 0, bloodDays: W.bloodDays });
    return { cycles: early.length, early: fmt(E), late: fmt(L) };
  }

  function cycleRows(c) {
    const row = (label, a, b, digits = 1) => `<div class="cycle-row"><span>${label}</span><b>${digits ? round1(a) : a}</b><b>${digits ? round1(b) : b}</b></div>`;
    return `<div class="cycle-row cycle-head"><span></span><span>Weeks 1–2 after</span><span>Last 2 weeks before next</span></div>
      ${row('Bowel movements / day', c.early.perDay, c.late.perDay)}
      ${row('Liquid (6–7) / day', c.early.loosePerDay, c.late.loosePerDay)}
      ${row('Average pain', c.early.pain, c.late.pain)}
      ${row('Days with blood', c.early.bloodDays, c.late.bloodDays, 0)}`;
  }

  function isWearingOff(c) {
    return c.late.loosePerDay > c.early.loosePerDay * 1.3 + 0.2 || c.late.perDay > c.early.perDay * 1.3 + 0.3 || c.late.bloodDays > c.early.bloodDays + 1;
  }

  function wearingOffNote(c) {
    return isWearingOff(c)
      ? 'Symptoms were worse in the weeks before the next infusion than just after one. That pattern is sometimes called "wearing off" and is worth mentioning to your doctor.'
      : 'Symptoms were about the same early and late in the cycle.';
  }

  // --- Calendar event ---

  function buildEventForm() {
    $('#ev-kind-group').innerHTML = radios('evKind', EVENT_KINDS, 'appt');
    forms.event.addEventListener('submit', onSubmitEvent);
  }

  function resetEvent() {
    $('#f-ev-date').value = dayKey(new Date());
    setRadio(forms.event, 'evKind', 'appt');
  }

  function fillEvent(entry) {
    $('#f-ev-title').value = entry.title || '';
    setRadio(forms.event, 'evKind', EVENT_KIND_BY_ID[entry.kind] ? entry.kind : 'other');
    $('#f-ev-date').value = entry.date || '';
    $('#f-ev-time').value = entry.time || '';
    $('#f-ev-end').value = entry.endDate || '';
    $('#f-ev-notes').value = entry.notes || '';
  }

  function onSubmitEvent(ev) {
    ev.preventDefault();
    const f = forms.event;
    const title = $('#f-ev-title').value.trim();
    if (!title) { toast('Give the event a name.'); $('#f-ev-title').focus(); return; }
    const date = $('#f-ev-date').value;
    if (!isKeyStr(date)) { toast('Pick a date.'); $('#f-ev-date').focus(); return; }
    const time = /^\d{2}:\d{2}$/.test($('#f-ev-time').value) ? $('#f-ev-time').value : '';
    let end = $('#f-ev-end').value;
    if (end && !isKeyStr(end)) end = '';
    if (end && end < date) { toast('The end date should be on or after the start.'); return; }
    if (end && daysBetween(date, end) > 366) { toast('Events can last up to a year.'); return; }
    const when = dateFromKey(date);
    when.setHours(time ? Number(time.slice(0, 2)) : 0, time ? Number(time.slice(3)) : 0, 0, 0);
    saveEntry(f, {
      type: 'event',
      ts: when.toISOString(),
      date,
      endDate: end && end !== date ? end : null,
      time,
      title: title.slice(0, 80),
      kind: checkedVal(f, 'evKind') || 'other',
      notes: $('#f-ev-notes').value.trim()
    }, 'Event saved');
  }

  const isKeyStr = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
  const daysBetween = (a, b) => Math.round((dateFromKey(b) - dateFromKey(a)) / 86400000);
  function addDaysKey(k, n) { const d = dateFromKey(k); d.setDate(d.getDate() + n); return dayKey(d); }
  function fmtClock(hhmm) {
    const d = new Date(2000, 0, 1, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)));
    return fmtTime(d);
  }
  function eventWhen(e) {
    if (e.endDate) return `${fmtShortDate(dateFromKey(e.date))} – ${fmtShortDate(dateFromKey(e.endDate))}`;
    return e.time ? fmtClock(e.time) : 'All day';
  }
  function eventHtml(e) {
    const kind = EVENT_KIND_BY_ID[e.kind] || EVENT_KIND_BY_ID.other;
    return entryShell(e, ICONS.event, e.title || 'Event', `<span class="entry-meta"><i class="ev-dot ev-${esc(kind.id)}"></i>${esc(kind.label)}</span>`, eventWhen(e));
  }

  // ---------- The + sheet ----------
  //
  // One place to add anything. Cramping and drinks save right in the sheet;
  // everything else opens its full form.

  const ADD_TILES = [
    { id: 'bm', label: 'Bowel', icon: ICON.bowel },
    { id: 'cramp', label: 'Cramping', icon: ICON.cramp },
    { id: 'meal', label: 'Food', icon: ICON.food },
    { id: 'drink', label: 'Drink', icon: ICON.drink },
    { id: 'day', label: 'Check-in', icon: ICON.mood },
    { id: 'infusion', label: 'Infusion', icon: ICON.infusion },
    { id: 'event', label: 'Event', icon: ICON.event }
  ];
  const QUICK_DRINKS = ['water', 'coffee', 'tea', 'sports', 'juice', 'soda'];
  let quickDrink = 'water';

  // Quick entries made from Today follow its selected day; from other tabs, now.
  const quickWhen = () => (currentView === 'today' ? timeOnSelDay() : new Date());

  function addSheetHtml(panel) {
    const head = (title, back) => `<div class="sheet-grab" aria-hidden="true"></div>
      <div class="sheet-head">${back ? '<button type="button" class="icon-btn plain" data-panel="" aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' : ''}
        <h3 id="add-sheet-title">${title}</h3>
        <button type="button" class="icon-btn plain" data-sheet-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
    if (panel === 'cramp') {
      return `${head('Cramping', true)}
        <p class="muted">How bad is it right now?</p>
        <div class="quick-row">${[['Mild', 3], ['Moderate', 5], ['Severe', 8]].map(([l, v]) => `<button type="button" class="quick-btn" data-qcramp="${v}">${l}<small>${v}/10</small></button>`).join('')}</div>
        <button type="button" class="link-inline sheet-more" data-full="cramp">More details (time, how long, where)</button>`;
    }
    if (panel === 'drink') {
      return `${head('Drink', true)}
        <div class="quick-chips" role="radiogroup" aria-label="Drink">${QUICK_DRINKS.map(id => `<button type="button" class="qchip" role="radio" data-qdrink="${id}" aria-checked="${quickDrink === id}" aria-pressed="${quickDrink === id}">${esc(DRINK_BY_ID[id].label)}</button>`).join('')}</div>
        <p class="muted" style="margin-top:14px">Tap an amount to save it.</p>
        <div class="quick-row">${OZ_PRESETS.map(oz => `<button type="button" class="quick-btn" data-qoz="${oz}">${oz}<small>oz</small></button>`).join('')}</div>
        <button type="button" class="link-inline sheet-more" data-full="drink">Other drink or amount</button>`;
    }
    return `${head('Add', false)}
      <div class="add-tiles">${ADD_TILES.map(t => `<button type="button" class="add-tile t-${t.id}" data-tile="${t.id}">${t.icon}<span>${t.label}</span></button>`).join('')}</div>`;
  }

  function openAddSheet(panel = '') {
    const sh = $('#add-sheet');
    $('#add-body').innerHTML = addSheetHtml(panel);
    if (!sh.open) { if (sh.showModal) sh.showModal(); else sh.setAttribute('open', ''); }
  }
  function closeAddSheet() {
    const sh = $('#add-sheet');
    if (!sh || !sh.open) return false;
    if (sh.close) sh.close(); else sh.removeAttribute('open');
    return true;
  }

  // Open a full form from the sheet. From the calendar, events go on the chosen day.
  function openFull(type) {
    closeAddSheet();
    if (type === 'event' && currentView === 'calendar') { addEventOn(calSel); return; }
    if (currentView !== 'today') selDay = dayKey(new Date());
    openLog(type);
  }

  function bindAddSheet() {
    const sh = $('#add-sheet');
    sh.addEventListener('click', ev => {
      if (ev.target === sh || ev.target.closest('[data-sheet-close]')) { closeAddSheet(); return; }
      const panel = ev.target.closest('[data-panel]');
      if (panel) { $('#add-body').innerHTML = addSheetHtml(panel.dataset.panel); return; }
      const tile = ev.target.closest('[data-tile]');
      if (tile) {
        const t = tile.dataset.tile;
        if (t === 'cramp' || t === 'drink') $('#add-body').innerHTML = addSheetHtml(t);
        else openFull(t);
        return;
      }
      const full = ev.target.closest('[data-full]');
      if (full) { openFull(full.dataset.full); return; }
      const cr = ev.target.closest('[data-qcramp]');
      if (cr) {
        const sev = Number(cr.dataset.qcramp);
        closeAddSheet();
        addEntry({ type: 'cramp', ts: quickWhen().toISOString(), severity: sev, duration: null, location: null, notes: '' }, `Cramping logged (${sev}/10)`);
        return;
      }
      const dk = ev.target.closest('[data-qdrink]');
      if (dk) {
        quickDrink = dk.dataset.qdrink;
        $$('[data-qdrink]', sh).forEach(b => { const on = b === dk; b.setAttribute('aria-checked', String(on)); b.setAttribute('aria-pressed', String(on)); });
        return;
      }
      const oz = ev.target.closest('[data-qoz]');
      if (oz) {
        const n = Number(oz.dataset.qoz);
        closeAddSheet();
        addEntry({ type: 'drink', ts: quickWhen().toISOString(), drink: quickDrink, oz: n, notes: '' }, `${DRINK_BY_ID[quickDrink].label} · ${n} oz saved`);
      }
    });
  }

  // ---------- Calendar ----------
  //
  // A month grid: events (multi-day ones as bars across the week), logged
  // infusions, the next infusions due, and a dot for how each day went.

  let calMonth = null; // first day of the shown month
  let calSel = dayKey(new Date());

  function calItems(from, to) {
    // Every item that touches [from, to], as { key, start, end, cls, label, id, multi, time }.
    const items = [];
    entriesOf('event').forEach(e => {
      if (!isKeyStr(e.date)) return;
      const end = isKeyStr(e.endDate) && e.endDate > e.date ? e.endDate : e.date;
      if (end < from || e.date > to) return;
      const kind = EVENT_KIND_BY_ID[e.kind] ? e.kind : 'other';
      items.push({ start: e.date, end, cls: 'ev-' + kind, label: e.title || 'Event', id: e.id, multi: end !== e.date, time: e.time || '' });
    });
    entriesOf('infusion').forEach(e => {
      const k = dayKey(new Date(e.ts));
      if (k >= from && k <= to) items.push({ start: k, end: k, cls: 'ev-inf', label: infName(e), id: e.id, multi: false, time: '' });
    });
    const st = infusionStatus();
    if (st && st.due) {
      [st.due, ...st.upcoming].forEach((d, i) => {
        const k = dayKey(d);
        if (k >= from && k <= to) items.push({ start: k, end: k, cls: 'ev-due', label: i ? 'Infusion' : 'Infusion due', id: null, multi: false, time: '' });
      });
    }
    return items;
  }

  function renderCalendar() {
    if (!calMonth) { const t = new Date(); calMonth = new Date(t.getFullYear(), t.getMonth(), 1, 12); }
    const list = calView === 'list';
    setRadio($('#cal-mode'), 'calmode', calView);
    $('#view-calendar').classList.toggle('list-mode', list);
    $('#cal-month').classList.toggle('hidden', list);
    $('#cal-list').classList.toggle('hidden', !list);
    if (list) {
      $('#calendar-title').textContent = 'Everything logged';
      renderHistory();
      return;
    }
    const y = calMonth.getFullYear(), mo = calMonth.getMonth();
    const today = dayKey(new Date());
    $('#calendar-title').innerHTML = `${esc(calMonth.toLocaleDateString([], { month: 'long' }))}<small>${y}</small>`;
    const thisMonth = new Date().getFullYear() === y && new Date().getMonth() === mo;
    $('#btn-cal-today').classList.toggle('hidden', thisMonth);

    const first = new Date(y, mo, 1, 12);
    const gridStart = dayKey(new Date(y, mo, 1 - first.getDay(), 12));
    const last = new Date(y, mo + 1, 0, 12);
    const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
    const gridEnd = addDaysKey(gridStart, weeks * 7 - 1);
    const items = calItems(gridStart, gridEnd);

    // Bowel movements and cramping by day, for the two bubbles.
    const bmsByDay = new Map(), crampsByDay = new Map();
    store.entries.forEach(e => {
      const map = e.type === 'bm' ? bmsByDay : e.type === 'cramp' ? crampsByDay : null;
      if (!map) return;
      const k = dayKey(new Date(e.ts));
      if (k < gridStart || k > gridEnd) return;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(e);
    });

    const MAX_ROWS = 3;
    const heads = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => `<div class="mc-wd" aria-hidden="true">${d}</div>`).join('');
    let html = '';
    for (let w = 0; w < weeks; w++) {
      const wStart = addDaysKey(gridStart, w * 7), wEnd = addDaysKey(wStart, 6);
      // Multi-day bars get a fixed lane for the whole week so they line up.
      const bars = items.filter(it => it.multi && it.start <= wEnd && it.end >= wStart)
        .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
      const lanes = [];
      bars.forEach(b => {
        const s = b.start < wStart ? wStart : b.start, e = b.end > wEnd ? wEnd : b.end;
        let lane = lanes.findIndex(l => l.every(o => o.e < s || o.s > e));
        if (lane < 0) { lane = lanes.length; lanes.push([]); }
        lanes[lane].push({ s, e });
        b.lane = lane;
      });
      for (let i = 0; i < 7; i++) {
        const k = addDaysKey(wStart, i);
        const dt = dateFromKey(k);
        const rows = [];
        const usedLanes = bars.filter(b => b.start <= k && b.end >= k);
        const nLanes = usedLanes.length ? Math.max(...usedLanes.map(b => b.lane)) + 1 : 0;
        for (let l = 0; l < nLanes; l++) {
          const b = usedLanes.find(x => x.lane === l);
          if (!b) { rows.push('<span class="mc-chip gap" aria-hidden="true"></span>'); continue; }
          const contL = b.start < k && i > 0, contR = b.end > k && i < 6;
          const showLabel = b.start === k || i === 0;
          rows.push(`<span class="mc-chip ${b.cls}${contL ? ' cont-l' : ''}${contR ? ' cont-r' : ''}">${showLabel ? esc(b.label) : '&nbsp;'}</span>`);
        }
        items.filter(it => !it.multi && it.start === k)
          .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'))
          .forEach(it => rows.push(`<span class="mc-chip ${it.cls}">${esc(it.label)}</span>`));
        const visible = rows.length > MAX_ROWS ? rows.slice(0, MAX_ROWS - 1) : rows;
        const more = rows.length - visible.length;
        const st = dayStatus(bmsByDay.get(k) || []);
        const n = (bmsByDay.get(k) || []).length;
        const nc = (crampsByDay.get(k) || []).length;
        const label = `${dt.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}${n ? `, ${plural(n, 'bowel movement')}` : ''}${nc ? `, ${plural(nc, 'cramping episode')}` : ''}${rows.length ? `, ${plural(rows.length, 'item')}` : ''}`;
        const badges = (st ? `<span class="mc-gut ${st[0]}" title="${esc(st[1])}">${n}</span>` : '') + (nc ? `<span class="mc-gut cramp" title="Cramping">${nc}</span>` : '');
        html += `<button type="button" class="mc-day${dt.getMonth() !== mo ? ' out' : ''}${k === today ? ' today' : ''}${k === calSel ? ' sel' : ''}" data-cday="${k}" aria-label="${esc(label)}" aria-pressed="${k === calSel}">
          <span class="mc-top"><span class="mc-num">${dt.getDate()}</span>${badges ? `<span class="mc-badges">${badges}</span>` : ''}</span>
          ${visible.join('')}${more ? `<span class="mc-more">+${more} more</span>` : ''}
        </button>`;
      }
    }
    $('#mcal').innerHTML = `<div class="mc-grid">${heads}${html}</div>`;
    $('#mcal-legend').innerHTML = `<span><i class="mc-gut ok"></i>Normal day</span><span><i class="mc-gut watch"></i>Watch</span><span><i class="mc-gut alert"></i>Blood</span><span><i class="mc-gut cramp"></i>Cramping</span><span class="muted">Numbers are how many bowel movements and cramping episodes that day.</span>`;
    if ($('#cal-sheet').open) renderCalDay();
  }

  function renderCalDay() {
    const k = calSel;
    const d = dateFromKey(k);
    const items = calItems(k, k);
    const events = entriesOf('event').filter(e => isKeyStr(e.date) && e.date <= k && (e.endDate || e.date) >= k)
      .sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.ts.localeCompare(b.ts));
    const infusions = entriesOf('infusion').filter(e => dayKey(new Date(e.ts)) === k);
    const due = items.find(it => it.cls === 'ev-due');
    const bms = entriesOnDay(k, 'bm');
    const cramps = entriesOnDay(k, 'cramp');
    const st = dayStatus(bms);
    const future = k > dayKey(new Date());
    const gut = [];
    if (bms.length) {
      gut.push(plural(bms.length, 'time'));
      const maxPain = Math.max(...bms.map(e => e.pain || 0));
      if (maxPain) gut.push(`pain up to ${maxPain}/10`);
      const loose = bms.filter(e => e.bristol >= 6).length;
      if (loose) gut.push(`${loose} liquid`);
      if (bms.some(hasBlood)) gut.push('blood');
    }
    const cr = [];
    if (cramps.length) {
      cr.push(plural(cramps.length, 'episode'));
      const rated = cramps.filter(e => e.severity != null);
      if (rated.length) cr.push(`worst ${Math.max(...rated.map(e => e.severity))}/10`);
      const mins = cramps.reduce((s, e) => s + (e.duration || 0), 0);
      if (mins) cr.push(`${durationText(mins)} total`);
    }
    $('#cal-day').innerHTML = `<div class="cal-day-card">
      <div class="sheet-grab" aria-hidden="true"></div>
      <div class="card-head"><h3 id="cal-sheet-title">${esc(fmtDayHeading(d))}</h3>${st ? `<span class="status-pill ${st[0]}">${esc(st[1])}</span>` : ''}
        <button type="button" class="icon-btn plain sheet-close" data-sheet-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      ${events.map(eventHtml).join('')}
      ${infusions.map(infusionHtml).join('')}
      ${due ? `<p class="muted cal-due"><i class="ev-dot ev-due"></i>${esc(due.label)} (every ${infWeeks()} weeks)</p>` : ''}
      ${!events.length && !infusions.length && !due ? '<p class="muted">Nothing planned.</p>' : ''}
      ${future ? '' : `<div class="cal-gut">
        <p><span class="mc-gut ${st ? st[0] : 'none'}">${bms.length}</span><b>Bowel</b>${gut.length ? esc(gut.join(' · ')) : 'nothing logged'}</p>
        <p><span class="mc-gut ${cramps.length ? 'cramp' : 'none'}">${cramps.length}</span><b>Cramping</b>${cr.length ? esc(cr.join(' · ')) : 'none logged'}</p>
      </div>`}
      <div class="row-actions">
        <button type="button" class="chip-btn accent" id="btn-cal-add-day">+ Add event</button>
        ${future ? '' : `<button type="button" class="chip-btn" data-cal-open="${k}">Open in Today</button>`}
      </div>
    </div>`;
  }

  function openCalSheet() {
    renderCalDay();
    const sh = $('#cal-sheet');
    if (sh.open) return;
    if (sh.showModal) sh.showModal(); else sh.setAttribute('open', '');
  }
  function closeCalSheet() {
    const sh = $('#cal-sheet');
    if (!sh || !sh.open) return false;
    if (sh.close) sh.close(); else sh.removeAttribute('open');
    return true;
  }

  function shiftMonth(n) {
    calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1, 12);
    const t = new Date();
    calSel = calMonth.getFullYear() === t.getFullYear() && calMonth.getMonth() === t.getMonth() ? dayKey(t) : dayKey(calMonth);
    renderCalendar();
  }

  function addEventOn(k) {
    selDay = k;
    openLog('event');
    $('#f-ev-date').value = k;
    returnTo = 'calendar';
  }

  function bindCalendar() {
    $('#btn-cal-prev').addEventListener('click', () => shiftMonth(-1));
    $('#btn-cal-next').addEventListener('click', () => shiftMonth(1));
    $('#btn-cal-today').addEventListener('click', () => { calMonth = null; calSel = dayKey(new Date()); renderCalendar(); });
    $('#cal-mode').addEventListener('change', ev => { calView = ev.target.value; renderCalendar(); });
    $('#mcal').addEventListener('click', ev => {
      const b = ev.target.closest('[data-cday]');
      if (!b) return;
      calSel = b.dataset.cday;
      const d = dateFromKey(calSel);
      if (d.getMonth() !== calMonth.getMonth()) calMonth = new Date(d.getFullYear(), d.getMonth(), 1, 12);
      renderCalendar();
      openCalSheet();
    });
    const sheet = $('#cal-sheet');
    sheet.addEventListener('click', ev => {
      // A tap on the dimmed backdrop lands on the dialog itself.
      if (ev.target === sheet || ev.target.closest('[data-sheet-close]')) { closeCalSheet(); return; }
      if (ev.target.closest('#btn-cal-add-day')) { closeCalSheet(); addEventOn(calSel); return; }
      const open = ev.target.closest('[data-cal-open]');
      if (open) { closeCalSheet(); selDay = open.dataset.calOpen; showView('today'); return; }
      // Editing from here comes back to the calendar (the document handler opens the form).
      if (ev.target.closest('[data-edit]')) { closeCalSheet(); returnTo = 'calendar'; }
    });
    // Swipe between months.
    let x0 = null, y0 = null;
    $('#mcal').addEventListener('touchstart', ev => { x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; }, { passive: true });
    $('#mcal').addEventListener('touchend', ev => {
      if (x0 == null) return;
      const dx = ev.changedTouches[0].clientX - x0, dy = ev.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) shiftMonth(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  // ---------- History ----------

  let historyFilter = 'all';

  function renderHistory() {
    const list = $('#history-list');
    const entries = store.entries
      .filter(e => historyFilter === 'all' || e.type === historyFilter)
      .filter(e => ['bm', 'meal', 'drink', 'day', 'infusion', 'cramp'].includes(e.type))
      .sort(byNewest);
    if (!entries.length) {
      list.innerHTML = `<div class="empty"><p>${historyFilter === 'all' ? 'No entries yet.' : 'Nothing of this kind logged yet.'}</p><button class="btn btn-primary" data-goto="today">Log something</button></div>`;
      return;
    }
    const groups = new Map();
    entries.forEach(e => {
      const k = e.type === 'day' ? e.date : dayKey(new Date(e.ts));
      if (!groups.has(k)) groups.set(k, { date: dateFromKey(k), items: [] });
      groups.get(k).items.push(e);
    });

    const hasFood = store.entries.some(e => e.type === 'meal' || e.type === 'drink');
    list.innerHTML = Array.from(groups.values()).map(g => {
      // Check-ins sit at the top of their day.
      g.items.sort((a, b) => ((b.type === 'day') - (a.type === 'day')) || byNewest(a, b));
      const bms = g.items.filter(e => e.type === 'bm');
      const meals = g.items.filter(e => e.type === 'meal').length;
      const oz = g.items.filter(e => e.type === 'drink').reduce((s, d) => s + (d.oz || 0), 0);
      const summary = [];
      if (bms.length) summary.push(`${plural(bms.length, 'BM')} · avg pain ${round1(bms.reduce((s, e) => s + (e.pain || 0), 0) / bms.length)}`);
      if (meals) summary.push(plural(meals, 'meal'));
      if (oz) summary.push(`${round1(oz)} oz`);
      return `
      <div class="day-group">
        <div class="day-head"><h3>${esc(fmtDayHeading(g.date))}</h3><span>${summary.join(' · ')}</span></div>
        ${g.items.map(e => entryHtml(e, hasFood)).join('')}
      </div>`;
    }).join('');
  }

  function entryHtml(e, hasFood) {
    if (e.type === 'meal') return mealHtml(e);
    if (e.type === 'drink') return drinkHtml(e);
    if (e.type === 'day') return dayHtml(e);
    if (e.type === 'infusion') return infusionHtml(e);
    if (e.type === 'cramp') return crampHtml(e);
    return bmHtml(e, hasFood);
  }

  function entryShell(e, icon, title, body, time) {
    return `
      <button class="entry entry-${e.type}" data-edit="${esc(e.id)}" aria-label="Edit ${esc(title)}">
        ${icon}
        <span class="entry-main">
          <span class="entry-title">${esc(title)}</span>
          ${body}
          ${e.notes ? `<span class="entry-notes">${esc(e.notes)}</span>` : ''}
        </span>
        <span class="entry-time">${time ? esc(time) : ''}</span>
      </button>`;
  }

  function bmHtml(e, hasFood) {
    const tags = [];
    (e.abnormalities || []).forEach(a => {
      const def = ABN_BY_ID[a];
      if (def) tags.push(`<span class="tag ${def.flag ? 'flag' : ''}">${esc(def.label)}</span>`);
    });
    if (e.color && COLOR_BY_ID[e.color]) {
      const c = COLOR_BY_ID[e.color];
      tags.push(`<span class="tag"><i class="color-dot" style="background:${c.hex}"></i>${esc(c.label)}</span>`);
    }
    const meta = [`Pain ${e.pain}/10`];
    if (e.urgency) meta.push(URGENCY[e.urgency]);
    let before = '';
    if (hasFood) {
      const names = [...new Set(intakeBefore(e.ts).flatMap(intakeNames))];
      const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ` +${names.length - 4} more` : '');
      before = `<span class="entry-food">${names.length ? `Ate before: ${esc(shown)}` : 'Nothing logged in the hours before'}</span>`;
    }
    return entryShell(e, bristolSvg(e.bristol), isStool(e) ? `Type ${e.bristol} · ${typeName(e.bristol)}` : 'Gas only · no stool',
      `<span class="entry-meta">${meta.join(' · ')}</span>
       ${tags.length ? `<span class="tags">${tags.join('')}</span>` : ''}${before}`,
      fmtTime(new Date(e.ts)));
  }

  function mealHtml(e) {
    const tags = (e.tags || []).map(t => TAG_BY_ID[t] ? `<span class="tag">${esc(TAG_BY_ID[t].label)}</span>` : '').join('');
    const title = (MEAL_BY_ID[e.mealType] || MEAL_BY_ID.snack).label + (e.portion && e.portion !== 'normal' ? ` · ${e.portion} portion` : '');
    return entryShell(e, ICONS.meal, title,
      `<span class="entry-meta">${esc((e.items || []).join(', '))}</span>${tags ? `<span class="tags">${tags}</span>` : ''}`,
      fmtTime(new Date(e.ts)));
  }

  function drinkHtml(e) {
    const d = DRINK_BY_ID[e.drink] || DRINK_BY_ID.other;
    return entryShell(e, ICONS.drink, `${d.label} · ${round1(e.oz || 0)} oz`, '', fmtTime(new Date(e.ts)));
  }

  function crampHtml(e) {
    const bits = [e.severity != null ? `Severity ${e.severity}/10` : '', durationText(e.duration),
      e.location && CRAMP_LOC_BY_ID[e.location] ? CRAMP_LOC_BY_ID[e.location].label : ''].filter(Boolean);
    return entryShell(e, ICONS.cramp, 'Cramping', `<span class="entry-meta">${esc(bits.join(' · '))}</span>`, fmtTime(new Date(e.ts)));
  }

  function infusionHtml(e) {
    const bits = [e.dose, e.location, e.nextDue ? `next due ${fmtShortDate(dateFromKey(e.nextDue))}` : ''].filter(Boolean);
    return entryShell(e, ICONS.infusion, `Infusion · ${infName(e)}`, `<span class="entry-meta">${esc(bits.join(' · '))}</span>`, fmtTime(new Date(e.ts)));
  }

  function dayHtml(e) {
    const bits = [];
    if (e.stress) bits.push(`Stress: ${STRESS[e.stress - 1]}`);
    if (e.sleepHours != null) bits.push(`Slept ${e.sleepHours} h`);
    if (e.sleepQuality) bits.push(`Sleep: ${SLEEP_Q[e.sleepQuality - 1]}`);
    return entryShell(e, ICONS.day, 'Daily check-in', `<span class="entry-meta">${esc(bits.join(' · '))}</span>`, '');
  }

  // ---------- Insights ----------

  const RANGES = [
    { id: '1', label: 'Today', days: 1 },
    { id: '7', label: '7 days', days: 7 },
    { id: '30', label: '30 days', days: 30 },
    { id: '90', label: '90 days', days: 90 },
    { id: 'all', label: 'All time', days: Infinity }
  ];
  let rangeId = prefGet(RANGE_KEY, '7');
  if (!RANGES.some(r => r.id === rangeId)) rangeId = '7';

  const TIME_OF_DAY = [
    { label: 'Night (12–6am)', from: 0 },
    { label: 'Morning (6am–12)', from: 6 },
    { label: 'Afternoon (12–6pm)', from: 12 },
    { label: 'Evening (6pm–12)', from: 18 }
  ];

  function buildRangeGroup() {
    $('#range-group').innerHTML = RANGES.map(r => `
      <label><input type="radio" name="range" value="${r.id}" ${r.id === rangeId ? 'checked' : ''}><span>${r.label}</span></label>`).join('');
    $('#range-group').addEventListener('change', ev => {
      rangeId = ev.target.value;
      prefSet(RANGE_KEY, rangeId);
      renderInsights();
    });
  }

  // Number of days in the range that you've actually been logging, so days
  // before your first entry don't drag averages down.
  function trackedSpan(rangeDays) {
    const all = bmEntries();
    if (!all.length) return { days: Math.min(rangeDays, 1), clipped: false };
    const first = startOfDay(new Date(all[all.length - 1].ts));
    const sinceFirst = Math.round((startOfDay(new Date()) - first) / 86400000) + 1;
    return { days: Math.max(1, Math.min(rangeDays, sinceFirst)), clipped: sinceFirst < rangeDays && rangeDays !== Infinity, first };
  }

  function computeDays(days) {
    const today = startOfDay(new Date());
    const start = new Date(today); start.setDate(start.getDate() - (days - 1));
    const buckets = [];
    const byKey = {};
    for (let i = 0; i < days; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const b = { date: d, key: dayKey(d), items: [] };
      buckets.push(b); byKey[b.key] = b;
    }
    const inRange = bmEntries().filter(e => new Date(e.ts) >= start);
    crampEntries().filter(e => new Date(e.ts) >= start).forEach(e => {
      const b = byKey[dayKey(new Date(e.ts))];
      if (b) (b.cramps = b.cramps || []).push(e);
    });
    inRange.forEach(e => {
      const b = byKey[dayKey(new Date(e.ts))];
      if (b) b.items.push(e);
    });
    buckets.forEach(b => {
      b.count = b.items.length;
      b.avgPain = b.count ? round1(b.items.reduce((s, e) => s + (e.pain || 0), 0) / b.count) : null;
      b.maxPain = b.count ? Math.max(...b.items.map(e => e.pain || 0)) : null;
      const stool = b.items.filter(isStool);
      b.avgBristol = stool.length ? round1(stool.reduce((s, e) => s + e.bristol, 0) / stool.length) : null;
      b.blood = b.items.some(hasBlood);
    });
    return { buckets, entries: inRange };
  }

  function renderInsights() {
    const trig = insMode === 'triggers';
    setRadio($('#ins-mode'), 'insmode', insMode);
    $('#ins-overview').classList.toggle('hidden', trig);
    $('#triggers').classList.toggle('hidden', !trig);
    if (trig) { lastBuckets = null; renderTriggers(); return; }
    const range = RANGES.find(r => r.id === rangeId);
    const span = trackedSpan(range.days);
    const D = span.days;
    const { buckets, entries } = computeDays(D);
    const root = $('#insights');
    const periodText = range.days === 1 ? 'today' : range.days === Infinity ? 'yet' : `in the last ${range.days} days`;

    if (!entries.length) {
      root.innerHTML = `<div class="empty"><p>No bowel movements ${periodText}.</p><button class="btn btn-primary" data-goto="today">Log one</button></div>`;
      lastBuckets = null;
      return;
    }

    const n = entries.length;
    const multiDay = D > 1;
    const avgPerDay = round1(n / D);
    const maxInDay = Math.max(...buckets.map(b => b.count));
    const stoolEntries = entries.filter(isStool);
    const gasCount = n - stoolEntries.length;
    const avgBristol = stoolEntries.length ? round1(stoolEntries.reduce((s, e) => s + e.bristol, 0) / stoolEntries.length) : '–';
    const avgPain = round1(entries.reduce((s, e) => s + (e.pain || 0), 0) / n);
    const maxPain = Math.max(...entries.map(e => e.pain || 0));
    const typeCounts = [0, 0, 0, 0, 0, 0, 0];
    stoolEntries.forEach(e => typeCounts[e.bristol - 1]++);
    const mode = stoolEntries.length ? typeCounts.indexOf(Math.max(...typeCounts)) + 1 : '–';
    const looseShare = stoolEntries.length ? Math.round(100 * entries.filter(e => e.bristol >= 6).length / stoolEntries.length) : 0;

    // Count of days on which at least one entry matches.
    const daysWith = pred => buckets.filter(b => b.items.some(pred)).length;
    const bloodDays = daysWith(hasBlood);
    const painDays = daysWith(e => e.pain >= 1);
    const has = id => e => (e.abnormalities || []).includes(id);

    const dayRows = [
      { label: 'Any pain (1+)', count: painDays },
      { label: 'Moderate pain (4+)', count: daysWith(e => e.pain >= 4) },
      { label: 'Severe pain (7+)', count: daysWith(e => e.pain >= 7) },
      { label: 'Blood', count: bloodDays, flag: true },
      { label: 'Mucus', count: daysWith(has('mucus')) },
      { label: 'Urgent / accident', count: daysWith(e => e.urgency >= 2) },
      { label: 'Accident', count: daysWith(e => e.urgency === 3) },
      { label: 'Loose (type 6–7)', count: daysWith(e => e.bristol >= 6) },
      { label: 'Hard (type 1–2)', count: daysWith(e => isStool(e) && e.bristol <= 2) },
      { label: 'Gas only', count: daysWith(e => e.bristol === GAS) },
      { label: 'No BM that day', count: buckets.filter(b => !b.count).length }
    ];
    const typeDayRows = BRISTOL.map(b => ({ label: `${b.n} · ${b.short || b.name}`, count: daysWith(e => e.bristol === b.n) }));

    const todCounts = TIME_OF_DAY.map((t, i) => ({
      label: t.label,
      count: entries.filter(e => {
        const h = new Date(e.ts).getHours();
        return h >= t.from && h < (TIME_OF_DAY[i + 1] ? TIME_OF_DAY[i + 1].from : 24);
      }).length
    }));

    const abnCounts = ABNORMALITIES.map(a => ({ label: a.label, count: entries.filter(has(a.id)).length }))
      .filter(a => a.count > 0)
      .sort((a, b) => b.count - a.count);

    const lastTs = new Date(entries[0].ts);
    const ofDays = `of ${D} day${D === 1 ? '' : 's'}`;

    const cr = buckets.flatMap(b => b.cramps || []);
    const cyc = infusionCycles();
    const typeMix = (() => {
      const g = [['Hard (1–2)', typeCounts[0] + typeCounts[1], 'var(--series-hard)'], ['Typical (3–4)', typeCounts[2] + typeCounts[3], 'var(--series-typical)'], ['Loose (5–7)', typeCounts[4] + typeCounts[5] + typeCounts[6], 'var(--series-loose)']];
      return `<div class="stack-bar">${g.filter(x => x[1]).map(x => `<span style="width:${100 * x[1] / (stoolEntries.length || 1)}%;background:${x[2]}" title="${x[0]}: ${x[1]}"></span>`).join('')}</div>
        <div class="stack-legend">${g.map(x => `<span><i style="background:${x[2]}"></i>${x[0]}: ${Math.round(100 * x[1] / (stoolEntries.length || 1))}%</span>`).join('')}</div>${gasCount ? `<p class="hint" style="margin-top:6px">Plus ${plural(gasCount, 'gas-only trip')} (no stool).</p>` : ''}
        <p class="hint card-hint" style="margin-top:12px">Number of bowel movements of each type.</p>
        ${hbars(BRISTOL.map((b, i) => ({ label: `${b.n} · ${b.short || b.name}`, count: typeCounts[i] })).concat(gasCount ? [{ label: 'Gas only', count: gasCount }] : []))}`;
    })();
    // A collapsible section; the summary line carries the one fact worth seeing folded.
    const fold = (title, body, sub = '') => `<details class="fold"><summary><span>${title}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</summary><div class="fold-body">${body}</div></details>`;
    const crampFold = () => {
      const rated = cr.filter(e => e.severity != null);
      const avg = rated.length ? round1(rated.reduce((s, e) => s + e.severity, 0) / rated.length) : '–';
      const locs = CRAMP_LOCATIONS.map(l => ({ label: l.label, count: cr.filter(e => e.location === l.id).length })).filter(l => l.count);
      return fold('Cramping', `<div class="cramp-sum"><b>${cr.length}</b><span class="muted">${plural(cr.length, 'episode')} on ${plural(buckets.filter(b => (b.cramps || []).length).length, 'day')} · average severity ${avg}/10 · worst ${rated.length ? Math.max(...rated.map(e => e.severity)) : '–'}/10</span></div>
        ${locs.length ? `<h4 class="subhead">Where</h4>${hbars(locs)}` : ''}`, plural(cr.length, 'episode'));
    };
    const food = foodDrinkCard(buckets);

    root.innerHTML = `
      ${span.clipped || range.days === Infinity ? `<p class="hint range-note">Covering ${D} day${D === 1 ? '' : 's'} since your first entry on ${esc(span.first.toLocaleDateString())}.</p>` : ''}
      ${headlineStats(D)}
      ${bowelSummaryCard(entries, multiDay)}

      ${fold('Pain &amp; symptoms', `
        <div class="tiles">
          <div class="tile"><div class="tile-label">Avg Bristol type</div><div class="tile-value">${avgBristol}</div><div class="tile-sub">most often type ${mode} · ${looseShare}% type 6–7</div></div>
          <div class="tile"><div class="tile-label">Avg pain</div><div class="tile-value">${avgPain}</div><div class="tile-sub">peak ${maxPain}/10</div></div>
          ${multiDay ? `<div class="tile"><div class="tile-label">Days with pain</div><div class="tile-value">${painDays}</div><div class="tile-sub">${ofDays}</div></div>` : ''}
        </div>
        ${multiDay ? `<h4 class="subhead">Days with…</h4><p class="hint card-hint">How many of the ${D} days had at least one bowel movement with each.</p>${hbars(dayRows, { max: D, outOf: D })}
          <h4 class="subhead">Average pain per day</h4><div class="chart-wrap" data-chart="pain"></div>` : ''}
        <h4 class="subhead">Abnormalities</h4>${abnCounts.length ? hbars(abnCounts) : '<p class="muted">None recorded in this period.</p>'}`, `peak pain ${maxPain}/10`)}

      ${cr.length ? crampFold() : ''}

      ${cyc ? fold('Infusion cycle', `<p class="muted">Averaged over ${plural(cyc.cycles, 'complete cycle')}.</p>${cycleRows(cyc)}<p class="fine-print">${esc(wearingOffNote(cyc))}</p>`, isWearingOff(cyc) ? 'worse before the next one' : '') : ''}

      ${food ? fold('Food &amp; drinks', food) : ''}

      ${fold('Stool types', typeMix, `${looseShare}% loose`)}

      ${fold('Time of day', hbars(todCounts))}

      ${multiDay ? fold('Daily table', `<div class="table-scroll"><table class="daily-table">
          <thead><tr><th>Date</th><th>BMs</th><th>Avg type</th><th>Avg pain</th><th>Max pain</th><th>Blood</th></tr></thead>
          <tbody>${buckets.slice().reverse().map(b => `<tr><td>${esc(fmtShortDate(b.date))}</td><td>${b.count}</td><td>${b.avgBristol ?? '–'}</td><td>${b.avgPain ?? '–'}</td><td>${b.maxPain ?? '–'}</td><td>${b.blood ? 'Yes' : ''}</td></tr>`).join('')}</tbody>
        </table></div>`) : ''}

      <button type="button" class="doc-link" data-goto="report">${ICON.doc}<b>Doctor report</b><span aria-hidden="true">›</span></button>`;

    lastBuckets = multiDay ? buckets : null;
    drawCharts();
  }

  // Meals and fluids over the same days as the rest of Insights.
  function foodDrinkCard(buckets) {
    const from = buckets[0].date.getTime();
    const inRange = e => new Date(e.ts).getTime() >= from;
    const meals = entriesOf('meal').filter(inRange);
    const drinks = entriesOf('drink').filter(inRange);
    if (!meals.length && !drinks.length) return '';
    const drinkDays = new Set(drinks.map(d => dayKey(new Date(d.ts)))).size;
    const total = drinks.reduce((s, d) => s + (d.oz || 0), 0);
    const water = drinks.filter(d => d.drink === 'water').reduce((s, d) => s + (d.oz || 0), 0);
    const mealDays = new Set(meals.map(m => dayKey(new Date(m.ts)))).size;
    return `
      <div class="card">
        <h3>Food &amp; drink</h3>
        <div class="mini-stats">
          <div><b>${meals.length}</b><span>meals logged${mealDays ? ` · ${round1(meals.length / mealDays)}/day` : ''}</span></div>
          <div><b>${drinkDays ? round1(total / drinkDays) : 0} oz</b><span>fluids per day${drinkDays ? ` (${plural(drinkDays, 'day')} logged)` : ''}</span></div>
          <div><b>${drinkDays ? round1(water / drinkDays) : 0} oz</b><span>water per day</span></div>
        </div>
        <button class="btn btn-ghost link-btn" data-goto="triggers">See possible food triggers →</button>
      </div>`;
  }

  // ---------- Insights: summary card, calendar, line chart ----------

  function timeAgo(ts) {
    const mins = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000));
    if (mins < 60) return mins <= 1 ? 'just now' : `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 36) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
    const days = Math.round(hrs / 24);
    if (days < 14) return `${days} days ago`;
    const wks = Math.round(days / 7);
    if (wks < 9) return `${wks} wk${wks === 1 ? '' : 's'} ago`;
    return `on ${fmtShortDate(new Date(ts))}`;
  }

  function lastNotedRows() {
    const all = bmEntries(); // newest first
    const find = pred => all.find(pred);
    const rows = [
      ['blood', 'Blood', find(hasBlood)],
      ['urg', 'Urgency', find(e => (e.urgency || 0) >= 2)],
      ['mucus', 'Mucus', find(e => (e.abnormalities || []).includes('mucus'))]
    ];
    return `<div class="last-rows">${rows.map(([cls, label, e]) =>
      `<div class="last-row ${cls}"><i></i>${e ? `${label} last noted <b>${esc(timeAgo(e.ts))}</b>` : `No ${label.toLowerCase()} logged`}</div>`).join('')}</div>`;
  }

  // The headline: bowel movements a day, liquid stools a day and days with
  // blood, each against the same number of days before.
  function headlineStats(D) {
    const cur = periodStats(periodBuckets(D));
    const prev = periodStats(periodBuckets(D, D));
    const hasPrev = prev.n > 0;
    const whole = v => (v > 0 && Math.round(v) === 0 ? '<1' : String(Math.round(v)));
    const count = v => String(v);
    const change = (a, b, fmt) => {
      if (!hasPrev) return '';
      if (fmt(a) === fmt(b)) return '<span class="chg same">same as before</span>';
      const up = a > b;
      return `<span class="chg ${up ? 'worse' : 'better'}">${up ? '↑' : '↓'} from ${esc(fmt(b))}</span>`;
    };
    const one = D === 1;
    return `<div class="headline">
      <div class="hl"><b>${esc(whole(cur.perDay))}</b><span>${one ? 'bowel movements today' : 'bowel movements a day'}</span>${change(cur.perDay, prev.perDay, whole)}</div>
      <div class="hl"><b>${esc(whole(cur.loosePerDay))}</b><span>${one ? 'liquid (6–7) today' : 'liquid (6–7) a day'}</span>${change(cur.loosePerDay, prev.loosePerDay, whole)}</div>
      <div class="hl ${cur.bloodDays ? 'alert' : ''}"><b>${cur.bloodDays}</b><span>${one ? 'days with blood' : `of ${D} days with blood`}</span>${change(cur.bloodDays, prev.bloodDays, count)}</div>
    </div>`;
  }

  // The one chart Insights leads with.
  function bowelSummaryCard(entries, multiDay) {
    return `
      <div class="card">
        <div class="card-head"><h3>${multiDay ? 'Bowel movements per day' : 'Today'}</h3><span class="muted">${entries.length} total</span></div>
        ${multiDay ? `${entriesOf('infusion').length ? '<p class="hint card-hint">▼ marks an infusion</p>' : ''}<div class="chart-box"><div class="chart-wrap" data-chart="countline"></div></div>` : ''}
        ${lastNotedRows()}
      </div>`;
  }

  function lineChart(width, buckets, valueOf) {
    const W = Math.max(260, width);
    const H = 140;
    const m = { top: 14, right: 8, bottom: 22, left: 24 };
    const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
    const vals = buckets.map(b => valueOf(b) || 0);
    const ticks = niceTicks(Math.max(2, Math.ceil(Math.max(...vals))), true);
    const max = ticks[ticks.length - 1];
    const step = buckets.length > 1 ? iw / (buckets.length - 1) : iw;
    const x = i => m.left + i * step;
    const y = v => m.top + ih - (v / max) * ih;

    let s = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bowel movements per day">`;
    ticks.forEach(t => {
      s += `<line class="${t === 0 ? 'baseline' : 'gridline'}" x1="${m.left}" x2="${W - m.right}" y1="${y(t)}" y2="${y(t)}"/>`;
      s += `<text x="${m.left - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
    });
    const pts = vals.map((v, i) => `${x(i)},${y(v)}`);
    s += `<path class="area" d="M${x(0)},${y(0)}L${pts.join('L')}L${x(vals.length - 1)},${y(0)}Z"/>`;
    s += `<path class="line" d="M${pts.join('L')}"/>`;
    const labelEvery = Math.ceil(buckets.length / 5);
    buckets.forEach((b, i) => {
      if ((i % labelEvery === 0 && buckets.length - 1 - i >= labelEvery * 0.85) || i === buckets.length - 1) {
        s += `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === buckets.length - 1 ? 'end' : 'middle'}">${esc(fmtShortDate(b.date))}</text>`;
      }
      if (b.blood) s += `<circle class="flag-dot" cx="${x(i)}" cy="${y(vals[i])}" r="4.5"/>`;
    });
    const infDays = new Set(entriesOf('infusion').map(e => dayKey(new Date(e.ts))));
    buckets.forEach((b, i) => {
      if (!infDays.has(b.key)) return;
      s += `<line class="inf-mark" x1="${x(i)}" x2="${x(i)}" y1="${m.top}" y2="${m.top + ih}"/><path class="inf-tag" d="M${x(i) - 5},${m.top - 9}h10l-5,7z"><title>Infusion</title></path>`;
    });
    s += `<line class="hover-line" x1="0" x2="0" y1="${m.top}" y2="${m.top + ih}" visibility="hidden"/>`;
    buckets.forEach((b, i) => {
      s += `<rect class="hit" data-i="${i}" data-x="${x(i)}" x="${x(i) - step / 2}" y="${m.top}" width="${Math.max(step, 6)}" height="${ih}"/>`;
    });
    return s + '</svg>';
  }

  // Horizontal bars. With `outOf`, values read "3/7" and bars scale to that total.
  function hbars(rows, opts = {}) {
    const max = Math.max(1, opts.max ?? Math.max(...rows.map(r => r.count)));
    return rows.map(r => {
      const val = opts.outOf ? `${r.count}/${opts.outOf}` : r.count;
      const pct = opts.outOf ? ` (${Math.round(100 * r.count / opts.outOf)}%)` : '';
      return `
      <div class="hbar-row${opts.outOf ? ' wide-val' : ''}" title="${esc(r.label)}: ${val}${pct}">
        <span class="hbar-label">${esc(r.label)}</span>
        <span class="hbar-track"><span class="hbar-fill${r.flag ? ' flag' : ''}" style="display:block;width:${r.count ? (100 * r.count / max) : 0}%"></span></span>
        <span class="hbar-val">${val}</span>
      </div>`;
    }).join('');
  }

  let lastBuckets = null;
  function drawCharts() {
    if (!lastBuckets || currentView !== 'insights') return;
    $$('#insights .chart-wrap').forEach(wrap => {
      const kind = wrap.dataset.chart;
      if (kind === 'countline') {
        wrap.innerHTML = lineChart(wrap.clientWidth, lastBuckets, b => b.count);
      } else if (kind === 'count') {
        wrap.innerHTML = barChart(wrap.clientWidth, lastBuckets, b => b.count, { integer: true, flags: true });
      } else {
        wrap.innerHTML = barChart(wrap.clientWidth, lastBuckets, b => b.avgPain, { max: 10 });
      }
      bindChartHover(wrap, kind);
    });
  }

  // Single-series daily bar chart with 4px rounded tops anchored to the baseline.
  function barChart(width, buckets, valueOf, opts) {
    const W = Math.max(260, width);
    const H = 150;
    const m = { top: opts.flags ? 14 : 8, right: 4, bottom: 22, left: 26 };
    const iw = W - m.left - m.right;
    const ih = H - m.top - m.bottom;
    const vals = buckets.map(valueOf);
    let max = opts.max ?? Math.max(1, ...vals.map(v => v || 0));
    if (opts.integer) max = Math.max(2, Math.ceil(max));
    const ticks = niceTicks(max, opts.integer);
    max = ticks[ticks.length - 1];

    const step = iw / buckets.length;
    const gap = Math.min(2, step * 0.25);
    const bw = Math.max(1, step - gap);
    const y = v => m.top + ih - (v / max) * ih;

    let s = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily bar chart">`;
    ticks.forEach(t => {
      const ty = y(t);
      s += `<line class="${t === 0 ? 'baseline' : 'gridline'}" x1="${m.left}" x2="${W - m.right}" y1="${ty}" y2="${ty}"/>`;
      s += `<text x="${m.left - 6}" y="${ty + 4}" text-anchor="end">${t}</text>`;
    });

    // x labels: pick ~5 evenly spaced dates
    const labelEvery = Math.ceil(buckets.length / 5);
    buckets.forEach((b, i) => {
      const x = m.left + i * step;
      const v = vals[i];
      if (i % labelEvery === 0 || i === buckets.length - 1) {
        if (i === buckets.length - 1 || buckets.length - 1 - i >= labelEvery * 0.6) {
          s += `<text x="${x + step / 2}" y="${H - 6}" text-anchor="middle">${esc(fmtShortDate(b.date))}</text>`;
        }
      }
      // invisible full-column hit target (bigger than the mark)
      s += `<rect class="hit" data-i="${i}" x="${x}" y="${m.top}" width="${step}" height="${ih}"/>`;
      if (v) {
        const top = y(v);
        const h = m.top + ih - top;
        const r = Math.min(4, bw / 2, h);
        const x0 = x + gap / 2, x1 = x0 + bw, yb = m.top + ih;
        s += `<path class="bar" data-i="${i}" d="M${x0},${yb}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x1 - r}Q${x1},${top} ${x1},${top + r}V${yb}Z"/>`;
      }
      if (opts.flags && b.blood) {
        const cy = v ? y(v) - 7 : m.top + ih - 7;
        s += `<circle class="flag-dot" cx="${x + step / 2}" cy="${Math.max(5, cy)}" r="4.5"/>`;
      }
    });
    s += '</svg>';
    return s;
  }

  function niceTicks(max, integer) {
    if (integer) {
      const stepT = max <= 4 ? 1 : max <= 10 ? 2 : Math.ceil(max / 5);
      const top = Math.ceil(max / stepT) * stepT;
      const out = [];
      for (let t = 0; t <= top; t += stepT) out.push(t);
      return out;
    }
    if (max === 10) return [0, 5, 10];
    return [0, max / 2, max].map(round1);
  }

  function bindChartHover(wrap, kind) {
    const tip = $('#tooltip');
    const svg = wrap.querySelector('svg');
    if (!svg) return;
    const show = ev => {
      const t = ev.target.closest('[data-i]');
      if (!t) return hide();
      const b = lastBuckets[Number(t.dataset.i)];
      $$('.bar.hover', svg).forEach(x => x.classList.remove('hover'));
      const bar = svg.querySelector(`.bar[data-i="${t.dataset.i}"]`);
      if (bar) bar.classList.add('hover');
      const lines = [`<b>${esc(fmtShortDate(b.date))}</b>`];
      const cross = svg.querySelector('.hover-line');
      if (cross) { cross.setAttribute('x1', t.dataset.x); cross.setAttribute('x2', t.dataset.x); cross.setAttribute('visibility', 'visible'); }
      if (kind === 'count' || kind === 'countline') {
        lines.push(`${b.count} BM${b.count === 1 ? '' : 's'}${b.avgBristol != null ? ` · avg type ${b.avgBristol}` : ''}`);
        if (b.blood) lines.push('Blood noted');
        if (entriesOf('infusion').some(e => dayKey(new Date(e.ts)) === b.key)) lines.push('Infusion');
      } else {
        lines.push(b.count ? `Avg pain <b>${b.avgPain}</b>/10` : 'No entries');
      }
      tip.innerHTML = lines.join('<br>');
      tip.classList.add('show');
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = ev.clientX + 12, yPos = ev.clientY - th - 12;
      if (x + tw > window.innerWidth - 8) x = ev.clientX - tw - 12;
      if (yPos < 8) yPos = ev.clientY + 16;
      tip.style.left = Math.max(8, x) + 'px';
      tip.style.top = yPos + 'px';
    };
    const hide = () => {
      tip.classList.remove('show');
      const cross = svg.querySelector('.hover-line');
      if (cross) cross.setAttribute('visibility', 'hidden');
      $$('.bar.hover', svg).forEach(x => x.classList.remove('hover'));
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', hide);
  }

  // ---------- Triggers ----------
  //
  // For each food, tag and drink, compare bowel movements that happened within
  // the reaction window after eating it ("after") with all other bowel
  // movements in the same period ("other times"). A BM counts as a problem if
  // it was loose, painful (4+), had blood/mucus, or was urgent.

  const MIN_TIMES = 3;      // eaten at least this often to judge
  const MIN_BMS = 3;        // and at least this many BMs on each side
  const TRIGGER_DIFF = 0.15; // problem rate at least 15 points higher
  const FINE_DIFF = 0.05;
  const GOAL_FOOD_DAYS = 14;

  function rates(bms) {
    const n = bms.length;
    const r = { n, any: n ? bms.filter(isProblem).length / n : 0 };
    PROBLEMS.forEach(p => { r[p.id] = n ? bms.filter(p.test).length / n : 0; });
    return r;
  }

  function analyzeTriggers() {
    const { start, end } = getWindow();
    const intake = store.entries.filter(e => e.type === 'meal' || (e.type === 'drink' && e.drink !== 'water'));
    if (!intake.length) return null;

    // Exposure keys -> list of times eaten.
    const exposures = new Map();
    const expose = (key, label, kind, t) => {
      if (!exposures.has(key)) exposures.set(key, { key, label, kind, times: [] });
      exposures.get(key).times.push(t);
    };
    intake.forEach(e => {
      const t = new Date(e.ts).getTime();
      const keys = new Map();
      if (e.type === 'meal') {
        (e.items || []).forEach(i => keys.set('f:' + i, [cap(i), 'food']));
        (e.tags || []).forEach(tag => TAG_BY_ID[tag] && keys.set('t:' + tag, [TAG_BY_ID[tag].label, 'tag']));
      } else {
        const d = DRINK_BY_ID[e.drink] || DRINK_BY_ID.other;
        if (d.id !== 'other') keys.set('f:' + d.label.toLowerCase(), [d.label, 'food']);
        d.tags.forEach(tag => keys.set('t:' + tag, [TAG_BY_ID[tag].label, 'tag']));
      }
      keys.forEach(([label, kind], key) => expose(key, label, kind, t));
    });

    // Only judge BMs from the period when food was being logged.
    const times = intake.map(e => new Date(e.ts).getTime());
    const from = Math.min(...times) + start * HOUR;
    const to = Math.min(Date.now(), Math.max(...times) + end * HOUR);
    const bms = bmEntries().map(e => ({ ...e, t: new Date(e.ts).getTime() })).filter(e => e.t >= from && e.t <= to);
    const foodDays = new Set(intake.map(e => dayKey(new Date(e.ts)))).size;

    const results = [];
    exposures.forEach(x => {
      const after = [], other = [];
      bms.forEach(bm => {
        const hit = x.times.some(t => { const dt = bm.t - t; return dt >= start * HOUR && dt <= end * HOUR; });
        (hit ? after : other).push(bm);
      });
      const ra = rates(after), ro = rates(other);
      const diff = ra.any - ro.any;
      const timesEaten = x.times.length;
      const followed = x.times.filter(t => bms.some(bm => {
        const dt = bm.t - t;
        return dt >= start * HOUR && dt <= end * HOUR && isProblem(bm);
      })).length;
      let status = 'unclear';
      if (timesEaten < MIN_TIMES || ra.n < MIN_BMS || ro.n < MIN_BMS) status = 'early';
      else if (diff >= TRIGGER_DIFF) status = 'trigger';
      else if (diff <= FINE_DIFF && timesEaten >= 5) status = 'fine';
      results.push({ ...x, timesEaten, followed, after: ra, other: ro, diff, status });
    });
    results.sort((a, b) => b.diff - a.diff || b.timesEaten - a.timesEaten);

    return { start, end, bms, baseline: rates(bms), foodDays, intakeCount: intake.length, results };
  }

  function confidence(r) {
    if (r.timesEaten >= 10 && r.after.n >= 8) return ['Stronger pattern', 'conf-high'];
    if (r.timesEaten >= 5) return ['Some evidence', 'conf-mid'];
    return ['Early signal', 'conf-low'];
  }

  function compareBars(aLabel, a, bLabel, b) {
    return `
      <div class="cmp">
        <div class="cmp-row"><span class="cmp-label">${esc(aLabel)}</span><span class="cmp-track"><span class="cmp-fill" style="width:${100 * a}%"></span></span><span class="cmp-val">${pct(a)}</span></div>
        <div class="cmp-row"><span class="cmp-label">${esc(bLabel)}</span><span class="cmp-track"><span class="cmp-fill base" style="width:${100 * b}%"></span></span><span class="cmp-val">${pct(b)}</span></div>
      </div>`;
  }

  function triggerCard(r, win) {
    const [confLabel, confCls] = confidence(r);
    const worse = PROBLEMS.filter(p => r.after[p.id] > r.other[p.id] + 0.001)
      .map(p => `${p.label}: ${pct(r.after[p.id])} vs ${pct(r.other[p.id])}`);
    return `
      <div class="trigger-card">
        <div class="trigger-head">
          <h4>${esc(r.label)}${r.kind === 'tag' ? ' <span class="kind">tag</span>' : ''}</h4>
          <span class="conf ${confCls}">${confLabel}</span>
        </div>
        <p class="trigger-meta">Had ${plural(r.timesEaten, 'time')} · ${plural(r.after.n, 'BM')} within ${win}</p>
        ${compareBars('After', r.after.any, 'Other times', r.other.any)}
        ${worse.length ? `<p class="trigger-why">${esc(worse.join(' · '))}</p>` : ''}
      </div>`;
  }

  function renderTriggers() {
    const root = $('#triggers');
    const a = analyzeTriggers();
    const win = (() => { const w = getWindow(); return `${w.start}–${w.end} h`; })();

    if (!a) {
      root.innerHTML = `
        <div class="empty">
          <p>Log what you eat and drink, and this tab will show which foods tend to come before bad bowel movements.</p>
          <button class="btn btn-primary" data-goto-log="meal">Log food</button>
        </div>
        ${connectionsCard()}`;
      return;
    }

    const triggers = a.results.filter(r => r.status === 'trigger');
    const fine = a.results.filter(r => r.status === 'fine');
    const early = a.results.filter(r => r.status === 'early');
    const judged = a.results.filter(r => r.status !== 'early');
    const progress = Math.min(1, a.foodDays / GOAL_FOOD_DAYS);

    root.innerHTML = `
      ${mealJournalCard(a, win)}
      ${connectionsCard()}

      <div class="card">
        <details class="more-detail">
          <summary>How this works &amp; details ›</summary>
          <p>Each food is compared by looking at bowel movements <b>${win} after</b> you had it versus all your other bowel movements. A bowel movement counts as a <b>problem</b> if it was loose (type 6–7), pain 4+, had blood or mucus, or was urgent.</p>
          <p class="baseline">Overall: <b>${pct(a.baseline.any)}</b> of ${plural(a.baseline.n, 'bowel movement')} while logging food had a problem.</p>
          ${triggers.map(r => triggerCard(r, win)).join('')}
        </details>
      </div>

      ${early.length ? `
      <div class="card">
        <h3>Not enough data yet</h3>
        <p class="hint card-hint">Had fewer than ${MIN_TIMES} times, or not enough bowel movements to compare.</p>
        <div class="item-chips static">${early.slice().sort((x, y) => y.timesEaten - x.timesEaten).slice(0, 40).map(r => `<span class="item-chip">${esc(r.label)} <small>${r.timesEaten}×</small></span>`).join('')}</div>
      </div>` : ''}

      ${judged.length ? `
      <div class="card">
        <details class="table-view">
          <summary>All foods &amp; tags compared</summary>
          <table>
            <thead><tr><th>Food / tag</th><th>Had</th><th>BMs after</th><th>Problem after</th><th>Other times</th></tr></thead>
            <tbody>${judged.map(r => `<tr><td>${esc(r.label)}${r.kind === 'tag' ? ' (tag)' : ''}</td><td>${r.timesEaten}</td><td>${r.after.n}</td><td>${pct(r.after.any)}</td><td>${pct(r.other.any)}</td></tr>`).join('')}</tbody>
          </table>
        </details>
      </div>` : ''}

      <div class="card subtle">
        <h3>Keep in mind</h3>
        <p class="hint">These are patterns, not proof. During a flare almost everything can look like a trigger, and foods you often eat together (like pizza and soda) get linked together. Change the ${win} window in Settings if your reactions are usually faster or slower.</p>
      </div>`;
  }

  // ---------- Triggers: summary chips and connections ----------

  function mealJournalCard(a, win) {
    const meals = entriesOf('meal').length;
    const fine = a.results.filter(r => r.status === 'fine' && r.kind === 'food').slice(0, 12);
    const watch = a.results.filter(r => r.status === 'trigger');
    const progress = Math.min(1, a.foodDays / GOAL_FOOD_DAYS);
    const often = r => r.followed / r.timesEaten >= 0.5 ? 'Often' : 'Sometimes';
    return `
      <div class="card">
        <div class="card-head"><span class="card-icon food">${ICON.food}</span><h3>Meal journal insights<br><small class="muted">Based on everything you've logged</small></h3></div>
        <div class="meta-chips"><span>${plural(meals, 'meal')}</span><span>${plural(a.foodDays, 'day')} logged</span><span>${win} window</span></div>
        <div class="group-label good">👍 Well-tolerated</div>
        ${fine.length ? fine.map(r => `<span class="food-chip good">${esc(r.label)} <small>${r.timesEaten}×</small></span>`).join('')
          : '<p class="muted">Foods you\'ve had 5+ times without more problems than usual show up here.</p>'}
        <div class="group-label watch">⚠️ Foods to watch</div>
        ${watch.length ? watch.map(r => `<span class="food-chip watch">${esc(r.label)}${r.kind === 'tag' ? ' <small>(tag)</small>' : ''} <span class="tag-often">${often(r)}</span> <small>${r.followed} of ${r.timesEaten}</small></span>`).join('')
          : '<p class="muted">Nothing stands out yet.</p>'}
        <p class="fine-print">"Foods to watch" were followed by a problem bowel movement (loose, pain 4+, blood/mucus or urgent) within ${win} more often than usual. "2 of 3" means 2 of the 3 times you had it. Everyone is different — use this as a guide, not a rule.</p>
        ${progress < 1 ? `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${GOAL_FOOD_DAYS}" aria-valuenow="${a.foodDays}"><span style="width:${100 * progress}%"></span></div>
          <p class="hint">Results get more trustworthy after about ${GOAL_FOOD_DAYS} days of food logging.</p>` : ''}
      </div>`;
  }

  function strength(diff) {
    if (diff >= 0.35) return ['strong', 'Strong connection'];
    if (diff >= 0.2) return ['moderate', 'Moderate connection'];
    if (diff >= 0.1) return ['mild', 'Mild connection'];
    return ['none', 'No clear connection'];
  }

  // Compare how often `outcome` happens with and without `cond`.
  function connection(items, cond, outcome) {
    const yes = items.filter(x => cond(x) === true), no = items.filter(x => cond(x) === false);
    if (yes.length < MIN_BMS || no.length < MIN_BMS) return null;
    const ry = yes.filter(outcome).length / yes.length, rn = no.filter(outcome).length / no.length;
    return { ry, rn, ny: yes.length, nn: no.length, diff: ry - rn };
  }

  function connectionsCard() {
    const checkins = new Map(entriesOf('day').map(d => [d.date, d]));
    const bms = bmEntries();
    const withDay = bms.map(bm => ({ bm, day: checkins.get(dayKey(new Date(bm.ts))) }));
    const rows = [
      {
        a: 'High stress', b: 'Problem BMs',
        c: connection(withDay, x => (x.day && x.day.stress ? x.day.stress >= 4 : null), x => isProblem(x.bm)),
        text: c => `On high-stress days, ${pct(c.ry)} of bowel movements had a problem vs ${pct(c.rn)} on other days.`
      },
      {
        a: 'Poor sleep', b: 'Problem BMs',
        c: connection(withDay, x => {
          const d = x.day;
          if (!d || (d.sleepHours == null && !d.sleepQuality)) return null;
          return (d.sleepHours != null && d.sleepHours < 6) || (d.sleepQuality != null && d.sleepQuality <= 2);
        }, x => isProblem(x.bm)),
        text: c => `After poor sleep, ${pct(c.ry)} of bowel movements had a problem vs ${pct(c.rn)} otherwise.`
      },
      {
        a: 'Pain 4+', b: 'Urgency',
        c: connection(bms, e => (e.pain || 0) >= 4, e => (e.urgency || 0) >= 2),
        text: c => `When pain is 4+, ${pct(c.ry)} of bowel movements are urgent vs ${pct(c.rn)} with less pain.`
      },
      {
        a: 'Loose stool', b: 'Pain 4+',
        c: connection(bms, e => e.bristol >= 6, e => (e.pain || 0) >= 4),
        text: c => `Loose bowel movements came with pain 4+ ${pct(c.ry)} of the time vs ${pct(c.rn)} for others.`
      }
    ];
    return `
      <div class="card">
        <div class="card-head"><span class="card-icon mood">${ICON.mood}</span><h3>Symptom connections<br><small class="muted">Patterns in your data</small></h3></div>
        ${rows.map(r => {
          if (!r.c) return `<div class="conn"><div class="conn-pair"><span class="a">${r.a}</span><span class="arrow">↔</span><span class="b">${r.b}</span></div><p class="muted">Not enough data yet${r.a === 'High stress' || r.a === 'Poor sleep' ? ' — rate stress and sleep in the Today check-in' : ''}.</p></div>`;
          const [cls, label] = strength(r.c.diff);
          return `<div class="conn"><div class="conn-pair"><span class="a">${r.a}</span><span class="arrow">↔</span><span class="b">${r.b}</span></div>
            <p>${esc(r.text(r.c))}</p><span class="conn-strength ${cls}">${label}</span></div>`;
        }).join('')}
        <p class="fine-print">These are patterns in your personal data, not medical advice.</p>
      </div>`;
  }

  // ---------- Doctor report ----------

  const REPORT_RANGES = [{ id: '14', label: '14 days', days: 14 }, { id: '30', label: '30 days', days: 30 }, { id: '90', label: '90 days', days: 90 }];
  let reportRange = '30';


  // The report itself is drawn by js/report.js (GutLogReport) from a plain
  // data model built here, so the same model can travel in a share link.

  const NOTES_KEY = 'gutlog.reportNotes';
  const NAME_KEY = 'gutlog.reportName';
  const SHARE_PUBLIC = 'https://bergie15.github.io/crohns-tracker/share.html';
  const EXPIRY_KEY = 'gutlog.shareExpiryDays';
  // 0 = never. The date travels inside the (encrypted) report, and the viewer
  // refuses to show the report after it: a courtesy lock, since anyone with the
  // link and passcode technically holds the data.
  const SHARE_EXPIRY = [1, 2, 3, 4, 5, 6, 7].map(d => ({ id: d, label: d === 1 ? '1 day' : `${d} days` }));
  const shareExpiryDays = () => { const v = Number(pref(EXPIRY_KEY) || 7); return SHARE_EXPIRY.some(o => o.id === v) ? v : 7; };

  // Buckets for `days` days ending `endOffset` days before today.
  function periodBuckets(days, endOffset = 0) {
    const end = startOfDay(new Date()); end.setDate(end.getDate() - endOffset);
    const start = new Date(end); start.setDate(start.getDate() - (days - 1));
    const byKey = {}, buckets = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const b = { date: d, key: dayKey(d), items: [] };
      buckets.push(b); byKey[b.key] = b;
    }
    bmEntries().forEach(e => { const b = byKey[dayKey(new Date(e.ts))]; if (b) b.items.push(e); });
    return buckets;
  }

  function periodStats(buckets) {
    const items = buckets.flatMap(b => b.items);
    const keys = new Set(buckets.map(b => b.key));
    const cramps = crampEntries().filter(e => keys.has(dayKey(new Date(e.ts))));
    const rated = cramps.filter(e => e.severity != null);
    const D = buckets.length;
    const has = id => e => (e.abnormalities || []).includes(id);
    const daysWith = pred => buckets.filter(b => b.items.some(pred)).length;
    const n = items.length;
    const r2 = v => Math.round(v * 100) / 100;
    return {
      n,
      perDay: r2(n / D),
      loosePerDay: r2(items.filter(e => e.bristol >= 6).length / D),
      looseShare: r2(n ? items.filter(e => e.bristol >= 6).length / n : 0),
      bloodDays: daysWith(hasBlood),
      bloodTimes: items.filter(hasBlood).length,
      bright: items.filter(has('blood_bright')).length,
      dark: items.filter(has('blood_dark')).length,
      urgent: items.filter(e => (e.urgency || 0) >= 2).length,
      accidents: items.filter(e => e.urgency === 3).length,
      night: items.filter(e => new Date(e.ts).getHours() < 6).length,
      nightDays: daysWith(e => new Date(e.ts).getHours() < 6),
      avgPain: r2(n ? items.reduce((s, e) => s + (e.pain || 0), 0) / n : 0),
      severeDays: daysWith(e => (e.pain || 0) >= 7),
      mucus: items.filter(has('mucus')).length,
      black: items.filter(has('black_tarry')).length,
      pus: items.filter(has('pus')).length,
      hard: items.filter(e => isStool(e) && e.bristol <= 2).length,
      gas: items.filter(e => e.bristol === GAS).length,
      typical: items.filter(e => e.bristol === 3 || e.bristol === 4).length,
      soft: items.filter(e => e.bristol === 5).length,
      loose: items.filter(e => e.bristol >= 6).length,
      cramps: cramps.length,
      crampDays: new Set(cramps.map(e => dayKey(new Date(e.ts)))).size,
      crampAvg: rated.length ? r2(rated.reduce((s, e) => s + e.severity, 0) / rated.length) : 0,
      crampSevere: rated.filter(e => e.severity >= 7).length
    };
  }

  function pref(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }

  // Everything the report shows, as plain data. Returns { empty: message } when
  // there's nothing to report.
  function reportModel() {
    const range = REPORT_RANGES.find(r => r.id === reportRange);
    const all = bmEntries();
    if (!all.length) return { empty: 'No bowel movements logged yet.' };
    // Only compare days since logging began, so unlogged days don't look like good days.
    const firstDay = startOfDay(new Date(all[all.length - 1].ts));
    const logged = bs => bs.filter(b => b.date >= firstDay);
    const cur = logged(periodBuckets(range.days, 0));
    const prev = logged(periodBuckets(range.days, range.days));
    const c = periodStats(cur);
    if (!c.n) return { empty: `No bowel movements in the last ${range.days} days.` };
    const hasPrev = prev.length >= 7;
    const showPrev = range.days <= 30 && hasPrev;
    const r2 = v => Math.round(v * 100) / 100;
    const chartFrom = showPrev ? prev[0].date : cur[0].date;
    const infusions = entriesOf('infusion');

    let inf = null;
    const st = infusionStatus();
    if (st) {
      const cyc = infusionCycles();
      const round = w => ({ perDay: r2(w.perDay), loosePerDay: r2(w.loosePerDay), pain: r2(w.pain), bloodDays: w.bloodDays });
      inf = {
        name: infName(st.last),
        dose: st.last.dose || '',
        last: dayKey(new Date(st.last.ts)),
        due: st.due ? dayKey(st.due) : null,
        daysTo: st.daysTo,
        inPeriod: infusions.filter(e => new Date(e.ts) >= cur[0].date).map(e => dayKey(new Date(e.ts))).reverse(),
        cyc: cyc ? { cycles: cyc.cycles, early: round(cyc.early), late: round(cyc.late), worse: isWearingOff(cyc) } : null
      };
    }

    const trig = analyzeTriggers();
    const watch = trig ? trig.results.filter(r => r.status === 'trigger').slice(0, 5).map(r => [r.label, r.followed, r.timesEaten]) : [];
    const fine = trig ? trig.results.filter(r => r.status === 'fine' && r.kind === 'food').slice(0, 8).map(r => r.label) : [];
    const checks = entriesOf('day').filter(d => dateFromKey(d.date) >= cur[0].date);
    const avgOf = k => { const v = checks.map(x => x[k]).filter(x => x != null); return v.length ? r2(v.reduce((s, x) => s + x, 0) / v.length) : null; };

    return {
      v: 1,
      gen: dayKey(new Date()),
      name: pref(NAME_KEY).trim(),
      range: range.days,
      from: cur[0].key,
      days: cur.length,
      prevDays: prev.length,
      hasPrev,
      c,
      p: hasPrev ? periodStats(prev) : null,
      lastBlood: (() => { const e = cur.flatMap(b => b.items).filter(hasBlood).sort(byNewest)[0]; return e ? dayKey(new Date(e.ts)) : null; })(),
      daily: cur.map(b => [
        b.items.length,
        b.items.filter(e => e.bristol >= 6).length,
        b.items.some(hasBlood) ? 1 : 0,
        b.items.filter(e => (e.urgency || 0) >= 2).length,
        b.items.filter(e => new Date(e.ts).getHours() < 6).length,
        b.items.length ? Math.max(...b.items.map(e => e.pain || 0)) : 0
      ]),
      prevDaily: showPrev ? prev.map(b => [b.items.length, b.items.filter(e => e.bristol >= 6).length, b.items.some(hasBlood) ? 1 : 0]) : null,
      infDays: infusions.filter(e => new Date(e.ts) >= chartFrom).map(e => dayKey(new Date(e.ts))),
      inf,
      food: watch.length || fine.length ? { watch, fine, win: [getWindow().start, getWindow().end] } : null,
      checks: checks.length ? { n: checks.length, stress: avgOf('stress'), sleep: avgOf('sleepHours'), quality: avgOf('sleepQuality') } : null,
      notes: pref(NOTES_KEY)
    };
  }

  function reportHtml(opts) {
    const m = reportModel();
    return m.empty ? `<div class="empty"><p>${esc(m.empty)}</p></div>` : GutLogReport.render(m, opts);
  }

  function ensureReportCss() {
    if (document.getElementById('rpt-css')) return;
    const st = document.createElement('style');
    st.id = 'rpt-css';
    st.textContent = GutLogReport.CSS;
    document.head.appendChild(st);
  }

  function renderReport() {
    ensureReportCss();
    $('#report-range').innerHTML = radios('reportRange', REPORT_RANGES, reportRange);
    $('#f-report-notes').value = pref(NOTES_KEY);
    $('#f-report-name').value = pref(NAME_KEY);
    $('#report').innerHTML = reportHtml();
    $('#share-expiry-group').innerHTML = radios('shareExpiry', SHARE_EXPIRY, shareExpiryDays());
    resetShareResult();
  }

  function saveReportFile() {
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bowel symptom summary</title><style>body{margin:24px auto;padding:0 12px;background:#fff}${GutLogReport.CSS}.rpt details>*{display:block}</style></head><body>${reportHtml({ openDetails: true })}</body></html>`;
    download(`gut-log-report-${dayKey(new Date())}.html`, html, 'text/html');
  }

  // ---------- Share link ----------

  function shareBase() {
    // The Android app runs from a private address, so it links to the public site.
    if (/^https?:$/.test(location.protocol) && location.hostname !== 'appassets.androidplatform.net') {
      return new URL('share.html', location.href).href.split('#')[0];
    }
    return SHARE_PUBLIC;
  }

  function resetShareResult() {
    $('#share-result').classList.add('hidden');
    $('#f-share-link').value = '';
    if (!$('#f-share-pass').value) $('#f-share-pass').value = GutLogReport.suggestPasscode();
  }

  async function createShareLink() {
    const m = reportModel();
    if (m.empty) { toast(m.empty); return; }
    const usePass = $('#f-share-protect').checked;
    const pass = $('#f-share-pass').value.trim();
    if (usePass && pass.replace(/[\s-]/g, '').length < 10) { toast('Use a passcode of at least 10 characters, or tap New code.'); $('#f-share-pass').focus(); return; }
    const btn = $('#btn-share-create');
    btn.disabled = true;
    btn.textContent = 'Creating link…';
    const days = shareExpiryDays();
    const now = Date.now();
    m.shared = now;
    m.exp = days ? endOfDayAfter(now, days) : null;
    try {
      const link = `${shareBase()}#${await GutLogReport.encode(m, usePass ? pass : '')}`;
      $('#f-share-link').value = link;
      const expires = m.exp ? `Expires ${esc(new Date(m.exp).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }))}.` : 'Never expires.';
      $('#share-pass-note').innerHTML = (usePass
        ? `Tell your doctor the passcode separately (in person or by phone): <b>${esc(pass)}</b>`
        : 'Anyone with this link can see the report.') + ` ${expires}`;
      $('#share-result').classList.remove('hidden');
      $('#btn-share-send').classList.toggle('hidden', !(NATIVE && NATIVE.shareText) && !navigator.share);
    } catch (e) {
      console.error(e);
      toast('Couldn’t create the link on this device.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create link';
    }
  }

  // The end of the day `days` days from now, so "7 days" covers a full week.
  function endOfDayAfter(ms, days) {
    const d = new Date(ms);
    d.setDate(d.getDate() + days);
    d.setHours(23, 59, 59, 999);
    return d.getTime();
  }

  async function copyShareLink() {
    const input = $('#f-share-link');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch (e) {
      input.select();
      document.execCommand('copy');
    }
    toast('Link copied');
  }

  function sendShareLink() {
    const link = $('#f-share-link').value;
    const text = `My bowel symptom summary: ${link}`;
    if (NATIVE && NATIVE.shareText) NATIVE.shareText(text);
    else if (navigator.share) navigator.share({ title: 'Bowel symptom summary', text: 'My bowel symptom summary', url: link }).catch(() => {});
  }

  // ---------- Sample data (for trying the app out) ----------

  function hasRealEntries() { return store.entries.some(e => !e.sample); }
  function hasSample() { return store.entries.some(e => e.sample); }

  function renderSampleCard() {
    const card = $('#sample-card');
    const show = hasSample() || !hasRealEntries();
    card.classList.toggle('hidden', !show);
    if (!show) return;
    $('#sample-text').textContent = hasSample()
      ? 'Sample entries (two months) are loaded so you can explore. Remove them before logging for real — your own entries are kept.'
      : 'Load two months of made-up entries to see how Today, Insights, Triggers and the doctor report look.';
    $('#btn-sample').textContent = hasSample() ? 'Remove sample data' : 'Load sample data';
  }

  function toggleSample() {
    if (hasSample()) {
      store.entries = store.entries.filter(e => !e.sample);
      saveStore();
      toast('Sample data removed');
    } else {
      let seed = 7;
      const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
      const day0 = startOfDay(new Date()).getTime();
      const H = HOUR, add = e => store.entries.push({ id: uid(), sample: true, notes: '', createdAt: '', updatedAt: '', ...e });
      const iso = t => new Date(t).toISOString();
      const menus = [
        [['oatmeal', 'banana'], ['fiber']], [['eggs', 'toast'], ['gluten']], [['chicken', 'rice'], []],
        [['mac and cheese'], ['dairy', 'gluten']], [['salmon', 'rice'], []], [['spicy curry', 'rice'], ['spicy']],
        [['ice cream'], ['dairy', 'sugar']], [['turkey sandwich'], ['gluten', 'processed']], [['pasta', 'salad'], ['gluten', 'fiber']]
      ];
      for (let d = 64; d >= 0; d--) {
        const base = day0 - d * 86400000;
        const dinner = menus[3 + ((d * 5) % 6)];
        add({ type: 'meal', ts: iso(base + 8 * H), mealType: 'breakfast', items: menus[d % 2][0], tags: menus[d % 2][1], portion: 'normal' });
        add({ type: 'meal', ts: iso(base + 12.5 * H), mealType: 'lunch', items: menus[2][0], tags: [], portion: 'normal' });
        if (d > 0) add({ type: 'meal', ts: iso(base + 18.5 * H), mealType: 'dinner', items: dinner[0], tags: dinner[1], portion: 'normal' });
        add({ type: 'drink', ts: iso(base + 7.5 * H), drink: 'coffee', oz: 12 });
        add({ type: 'drink', ts: iso(base + 13 * H), drink: 'water', oz: 16 + Math.round(r() * 3) * 8 });
        const flare = d >= 6 && d <= 20;
        const nBm = (flare ? 3 : 1) + Math.floor(r() * 2);
        for (let k = 0; k < nBm; k++) {
          const t = base + (7 + k * 4.5 + r()) * H;
          if (t > Date.now()) continue;
          const yday = menus[3 + (((d + 1) * 5) % 6)][1].includes('dairy');
          const bad = (k === 0 && yday && r() < (d > 30 ? 0.45 : 0.85)) || (flare && r() < 0.6) || r() < 0.06;
          const abn = [];
          if (bad && r() < (flare ? 0.45 : 0.15)) abn.push(r() < 0.75 ? 'blood_bright' : 'blood_dark');
          if (bad && r() < 0.5) abn.push('mucus');
          if (flare && k === 0 && r() < 0.3) add({ type: 'bm', ts: iso(base + (2 + r() * 3) * H), bristol: 6 + Math.floor(r() * 2), pain: 5, urgency: 2, abnormalities: [], color: null });
          if (r() < (flare ? 0.25 : 0.08)) add({ type: 'bm', ts: iso(t - 0.7 * H), bristol: GAS, pain: flare ? 3 : 1, urgency: flare ? 2 : 1, abnormalities: [], color: null });
          if (bad && r() < 0.6) add({ type: 'cramp', ts: iso(t - 0.4 * H), severity: 4 + Math.floor(r() * 5), duration: [15, 30, 60][Math.floor(r() * 3)], location: r() < 0.65 ? 'lower_right' : 'navel' });
          add({ type: 'bm', ts: iso(t), bristol: bad ? 6 + Math.floor(r() * 2) : 3 + Math.floor(r() * 2), pain: bad ? 4 + Math.floor(r() * 4) : Math.floor(r() * 3),
            urgency: bad ? 2 + (r() < 0.1 ? 1 : 0) : 0, abnormalities: abn, color: null });
        }
        if (d > 0) {
          const k = dayKey(new Date(base + 12 * H));
          if (!store.entries.some(e => e.type === 'day' && e.date === k)) {
            add({ id: 'day-' + k, type: 'day', date: k, ts: iso(base + 12 * H), stress: flare ? 4 + Math.floor(r() * 2) : 1 + Math.floor(r() * 3),
              sleepHours: flare ? 5 + Math.floor(r() * 2) : 7 + Math.floor(r() * 2), sleepQuality: flare ? 2 : 3 + Math.floor(r() * 2) });
          }
        }
      }
      [62, 6].forEach(d => {
        const t = day0 - d * 86400000 + 10 * H;
        const next = new Date(t); next.setDate(next.getDate() + 56);
        add({ type: 'infusion', ts: iso(t), med: 'vedolizumab', medName: '', dose: '300 mg', location: 'Infusion center', nextDue: dayKey(next) });
      });
      const evAt = (offset, title, kind, time = '', len = 0) => {
        const k = dayKey(new Date(day0 + offset * 86400000 + 12 * H));
        const t = dateFromKey(k);
        if (time) t.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0); else t.setHours(0, 0, 0, 0);
        add({ type: 'event', ts: iso(t), date: k, endDate: len ? addDaysKey(k, len) : null, time, title, kind });
      };
      evAt(-13, 'GI follow-up', 'appt', '09:30');
      evAt(-1, 'Blood work', 'test', '08:00');
      evAt(2, 'Pick up meds', 'meds');
      evAt(5, 'GI visit', 'appt', '10:15');
      evAt(9, 'Fecal calprotectin', 'test');
      evAt(12, 'Trip', 'other', '', 3);
      evAt(20, 'Refill budesonide', 'meds');
      saveStore();
      toast('Sample data loaded');
    }
    renderSampleCard();
    renderSettings();
  }

  // ---------- Automatic backup (Android) ----------
  //
  // The user picks a file once (Google Drive works: the Drive app uploads it).
  // After that the app overwrites it a little after each save, and on opening
  // when the last backup is more than a day old. Optionally the file is locked
  // with a passcode, using the same encryption as share links.

  const BACKUP_KEY = 'gutlog.backup';
  const BACKUP_FILE = 'gut-log-backup.json';
  const canBackup = () => !!(NATIVE && NATIVE.writeBackup);
  let backupTimer = null;
  let backupRunning = false;

  function backupState() {
    try { return JSON.parse(localStorage.getItem(BACKUP_KEY)) || {}; } catch (e) { return {}; }
  }
  function setBackupState(patch) {
    const next = { ...backupState(), ...patch };
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
    return next;
  }

  async function backupText(st) {
    if (!(st.lock && st.pass)) return JSON.stringify(store);
    const payload = (await GutLogReport.encode(store, st.pass));
    return JSON.stringify({ format: 'gut-log-backup', version: 1, encrypted: true, created: new Date().toISOString(), payload });
  }

  async function runBackup(manual) {
    const st = backupState();
    if (!canBackup() || !st.on || backupRunning) return;
    clearTimeout(backupTimer);
    backupTimer = null;
    backupRunning = true;
    try {
      const err = NATIVE.writeBackup(await backupText(st));
      setBackupState(err ? { lastErr: err } : { lastOk: Date.now(), lastErr: '' });
      if (manual) toast(err || 'Backed up');
    } catch (e) {
      console.error(e);
      setBackupState({ lastErr: 'Couldn’t make the backup.' });
      if (manual) toast('Couldn’t make the backup.');
    } finally {
      backupRunning = false;
      if (currentView === 'settings') renderBackup();
      if (currentView === 'today') renderToday();
    }
  }

  // After a save, wait a little so several entries in a row make one backup.
  function scheduleBackup() {
    if (!canBackup() || !backupState().on) return;
    clearTimeout(backupTimer);
    backupTimer = setTimeout(() => runBackup(false), 15000);
  }
  function flushBackup() { if (backupTimer) runBackup(false); }
  function backupIfStale() {
    const st = backupState();
    if (st.on && (!st.lastOk || Date.now() - st.lastOk > 20 * HOUR)) runBackup(false);
  }

  // Today shows a chip when backups need attention.
  function backupChip() {
    if (!canBackup()) return '';
    const st = backupState();
    if (st.on) {
      if (st.lastErr) return '<button type="button" class="glance-chip inf late" data-goto="settings">Backup <b>not working</b></button>';
      if (st.lastOk && Date.now() - st.lastOk > 7 * 24 * HOUR) return '<button type="button" class="glance-chip inf late" data-goto="settings">Backup <b>overdue</b></button>';
      return '';
    }
    return store.entries.filter(e => !e.sample).length >= 20 ? '<button type="button" class="glance-chip inf soon" data-goto="settings">Set up <b>backup</b></button>' : '';
  }

  function renderBackup() {
    if (!canBackup()) return;
    const st = backupState();
    const on = !!st.on;
    const when = t => {
      const d = new Date(t);
      return (dayKey(d) === dayKey(new Date()) ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric' })) + ' at ' + fmtTime(d);
    };
    $('#backup-status').innerHTML = on
      ? `Saving to <b>${esc(NATIVE.backupTarget() || 'your backup file')}</b>${st.lock ? ', locked with a passcode' : ''}.<br>${st.lastOk ? `Last backup: ${esc(when(st.lastOk))}.` : 'No backup yet.'}`
      : 'Off. Choose a file once, and Gut Log keeps it up to date after you log. Pick <b>Google Drive</b> in the save screen so the copy is safe if you lose your phone.';
    $('#backup-error').textContent = on && st.lastErr ? st.lastErr : '';
    $('#backup-error').classList.toggle('hidden', !(on && st.lastErr));
    $('#btn-backup-choose').textContent = on ? 'Change file' : 'Choose where to save';
    $('#btn-backup-choose').classList.toggle('btn-primary', !on);
    $('#btn-backup-now').classList.toggle('hidden', !on);
    $('#btn-backup-off').classList.toggle('hidden', !on);
    $('#f-backup-lock').checked = !!st.lock;
    $('#backup-pass-row').classList.toggle('hidden', !st.lock);
    if (st.lock && document.activeElement !== $('#f-backup-pass')) $('#f-backup-pass').value = st.pass || '';
  }

  function bindBackup() {
    if (!canBackup()) return;
    document.documentElement.classList.add('can-backup');
    $('#btn-backup-choose').addEventListener('click', () => NATIVE.chooseBackupFile(BACKUP_FILE));
    $('#btn-backup-now').addEventListener('click', () => runBackup(true));
    $('#btn-backup-off').addEventListener('click', () => {
      if (!confirm('Turn off automatic backup? The last backup file stays where it is.')) return;
      NATIVE.clearBackupTarget();
      setBackupState({ on: false, lastErr: '' });
      renderBackup();
    });
    $('#f-backup-lock').addEventListener('change', ev => {
      if (ev.target.checked) {
        const pass = backupState().pass || GutLogReport.suggestPasscode();
        setBackupState({ lock: true, pass });
        toast('Write the passcode down. A locked backup can’t be opened without it.');
      } else {
        setBackupState({ lock: false, pass: '' });
      }
      renderBackup();
      runBackup(false);
    });
    $('#f-backup-pass').addEventListener('change', ev => {
      const pass = ev.target.value.trim();
      if (pass.replace(/[\s-]/g, '').length < 10) { toast('Use at least 10 characters, or tap New code.'); renderBackup(); return; }
      setBackupState({ pass });
      runBackup(false);
    });
    $('#btn-backup-pass-new').addEventListener('click', () => {
      setBackupState({ pass: GutLogReport.suggestPasscode() });
      renderBackup();
      runBackup(false);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushBackup(); else backupIfStale(); });
    backupIfStale();
  }

  // Called by the Android app once the user has picked (or cancelled) a file.
  function backupChosen(ok) {
    if (!ok) { toast('No file chosen.'); return; }
    setBackupState({ on: true, lastErr: '' });
    renderBackup();
    runBackup(true);
  }

  // ---------- Settings / data ----------

  function buildThemeGroup() {
    const cur = prefGet(THEME_KEY, 'system');
    $('#theme-group').innerHTML = radios('theme', [{ id: 'system', label: 'System' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }], cur);
    $('#theme-group').addEventListener('change', ev => {
      prefSet(THEME_KEY, ev.target.value);
      applyTheme();
    });
  }

  function applyTheme() {
    const t = prefGet(THEME_KEY, 'system');
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
  }

  function buildInfSchedule() {
    const el = $('#inf-schedule');
    const draw = () => { el.innerHTML = radios('infSchedule', SCHEDULES.map(w => ({ id: w, label: `Every ${w} weeks` })), infWeeks()); };
    draw();
    el.addEventListener('change', ev => {
      store.settings.infusionWeeks = Number(ev.target.value);
      if (saveStore()) toast(`Infusion schedule: every ${store.settings.infusionWeeks} weeks`);
    });
    return draw;
  }
  let drawInfSchedule = () => {};

  function buildWindowSettings() {
    const onChange = () => {
      const s = Number($('#f-win-start').value), e = Number($('#f-win-end').value);
      if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e > 72 || s >= e) {
        toast('Use a start of 0+ hours, an end up to 72, and start before end.');
        renderSettings();
        return;
      }
      store.settings.windowStart = s;
      store.settings.windowEnd = e;
      if (saveStore()) toast(`Window set to ${s}–${e} hours after eating`);
    };
    $('#f-win-start').addEventListener('change', onChange);
    $('#f-win-end').addEventListener('change', onChange);
    $('#btn-win-reset').addEventListener('click', () => {
      Object.assign(store.settings, DEFAULT_WINDOW);
      saveStore();
      renderSettings();
      toast('Window reset to 2–24 hours');
    });
  }

  function renderSettings() {
    const counts = ['bm', 'meal', 'drink', 'day', 'infusion', 'cramp'].map(t => entriesOf(t).length);
    const all = store.entries.slice().sort(byNewest);
    $('#data-summary').textContent = all.length
      ? `${counts[0]} bowel movements, ${counts[1]} meals, ${counts[2]} drinks, ${counts[3]} check-ins, ${counts[4]} infusions, ${counts[5]} cramping episodes — from ${new Date(all[all.length - 1].ts).toLocaleDateString()} to ${new Date(all[0].ts).toLocaleDateString()}.`
      : 'No entries yet.';
    renderBackup();
    const w = getWindow();
    $('#f-win-start').value = w.start;
    $('#f-win-end').value = w.end;
  }

  function download(filename, text, type) {
    if (NATIVE) { NATIVE.saveFile(filename, type, text); return; }
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJson() {
    download(`gut-log-backup-${dayKey(new Date())}.json`, JSON.stringify(store, null, 2), 'application/json');
  }

  function csvCell(v) {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCsv() {
    const header = ['type', 'date', 'time', 'bristol_type', 'bristol_description', 'pain_0_10', 'urgency', 'abnormalities', 'color',
      'meal', 'foods', 'food_tags', 'portion', 'drink', 'amount_oz', 'stress_1_5', 'sleep_hours', 'sleep_quality_1_5',
      'infusion_medication', 'infusion_dose', 'infusion_location', 'next_infusion_due',
      'cramp_severity_0_10', 'cramp_duration_min', 'cramp_location', 'event_title', 'event_kind', 'event_end_date', 'notes'];
    const TYPE_NAMES = { bm: 'bowel movement', meal: 'food', drink: 'drink', day: 'check-in', infusion: 'infusion', cramp: 'cramping', event: 'event' };
    const rows = store.entries.filter(e => TYPE_NAMES[e.type]).sort((a, b) => a.ts.localeCompare(b.ts)).map(e => {
      const d = new Date(e.ts);
      const row = {
        type: TYPE_NAMES[e.type],
        date: e.type === 'day' || e.type === 'event' ? e.date : dayKey(d),
        time: e.type === 'day' ? '' : e.type === 'event' ? e.time || '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`,
        notes: e.notes
      };
      if (e.type === 'bm') Object.assign(row, {
        bristol_type: isStool(e) ? e.bristol : 'gas only', bristol_description: isStool(e) ? BRISTOL[e.bristol - 1].desc : 'Just gas, no stool', pain_0_10: e.pain,
        urgency: URGENCY[e.urgency || 0],
        abnormalities: (e.abnormalities || []).map(a => ABN_BY_ID[a] ? ABN_BY_ID[a].label : a).join('; '),
        color: e.color && COLOR_BY_ID[e.color] ? COLOR_BY_ID[e.color].label : ''
      });
      if (e.type === 'meal') Object.assign(row, {
        meal: (MEAL_BY_ID[e.mealType] || {}).label, foods: (e.items || []).join('; '),
        food_tags: (e.tags || []).map(t => TAG_BY_ID[t] ? TAG_BY_ID[t].label : t).join('; '), portion: e.portion
      });
      if (e.type === 'drink') Object.assign(row, { drink: (DRINK_BY_ID[e.drink] || {}).label, amount_oz: e.oz });
      if (e.type === 'day') Object.assign(row, { stress_1_5: e.stress, sleep_hours: e.sleepHours, sleep_quality_1_5: e.sleepQuality });
      if (e.type === 'cramp') Object.assign(row, { cramp_severity_0_10: e.severity, cramp_duration_min: e.duration, cramp_location: e.location && CRAMP_LOC_BY_ID[e.location] ? CRAMP_LOC_BY_ID[e.location].label : '' });
      if (e.type === 'event') Object.assign(row, { event_title: e.title, event_kind: (EVENT_KIND_BY_ID[e.kind] || EVENT_KIND_BY_ID.other).label, event_end_date: e.endDate || '' });
      if (e.type === 'infusion') Object.assign(row, { infusion_medication: infName(e), infusion_dose: e.dose, infusion_location: e.location, next_infusion_due: e.nextDue || '' });
      return header.map(h => csvCell(row[h])).join(',');
    });
    download(`gut-log-${dayKey(new Date())}.csv`, [header.join(','), ...rows].join('\n'), 'text/csv');
  }

  function isValidEntry(e) {
    if (!e || typeof e.id !== 'string' || typeof e.type !== 'string' || typeof e.ts !== 'string' || isNaN(new Date(e.ts))) return false;
    if (e.type === 'bm') return Number.isInteger(e.bristol) && e.bristol >= GAS && e.bristol <= 7;
    if (e.type === 'meal') return Array.isArray(e.items);
    if (e.type === 'drink') return typeof e.drink === 'string';
    if (e.type === 'day') return typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date);
    if (e.type === 'infusion') return typeof e.med === 'string';
    if (e.type === 'event') return isKeyStr(e.date) && typeof e.title === 'string' && (e.endDate == null || isKeyStr(e.endDate));
    if (e.type === 'cramp') return e.severity == null || (Number.isInteger(e.severity) && e.severity >= 0 && e.severity <= 10);
    return true; // unknown future types are kept as-is
  }

  function importJson(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      let data;
      try { data = JSON.parse(reader.result); } catch (e) { toast('That file isn’t valid JSON.'); return; }
      if (data && data.format === 'gut-log-backup' && data.encrypted) {
        const pass = prompt('This backup is locked. Enter its passcode:');
        if (!pass) return;
        try {
          data = await GutLogReport.decodeData(String(data.payload || ''), pass.trim());
        } catch (e) {
          toast(e.message === 'passcode' ? 'That passcode doesn’t open this backup.' : 'This backup file looks damaged.');
          return;
        }
      }
      const incoming = Array.isArray(data) ? data : data && data.entries;
      if (!Array.isArray(incoming)) { toast('No entries found in that file.'); return; }
      const valid = incoming.filter(isValidEntry);
      const byId = new Map(store.entries.map(e => [e.id, e]));
      let added = 0, updated = 0;
      valid.forEach(e => {
        const existing = byId.get(e.id);
        if (!existing) { byId.set(e.id, e); added++; }
        else if ((e.updatedAt || '') > (existing.updatedAt || '')) { byId.set(e.id, e); updated++; }
      });
      store.entries = Array.from(byId.values());
      // Keep this device's learned food tags, but pick up any new ones.
      if (data && data.learnedTags && typeof data.learnedTags === 'object') {
        store.learnedTags = { ...data.learnedTags, ...store.learnedTags };
      }
      if (saveStore()) {
        toast(`Imported: ${added} new, ${updated} updated${valid.length < incoming.length ? `, ${incoming.length - valid.length} skipped` : ''}.`);
        renderSettings();
        refreshLogExtras();
      }
    };
    reader.readAsText(file);
  }

  function clearAll() {
    if (!store.entries.length) { toast('Nothing to delete.'); return; }
    if (!confirm(`Delete all ${store.entries.length} entries? Download a backup first if you might want them later.`)) return;
    if (!confirm('Are you sure? This permanently erases your log on this device.')) return;
    store = { ...emptyStore(), settings: store.settings };
    saveStore();
    resetAllForms();
    renderSettings();
    toast('All entries deleted');
  }

  // ---------- Widget quick log (Android) ----------
  //
  // Tapping a Bristol type on the home-screen widget opens the app here with
  // the type and the exact time of the tap. After Save (or Cancel) the app
  // goes back to the home screen.

  let quickMode = false;

  // From the widget's "More…" button: carries over whatever was selected.
  function quickLog(bristol, ts, pain, urgency, abnormalities, color) {
    const n = Number(bristol);
    const when = new Date(Number(ts) || Date.now());
    resetForm('bm');
    setLogType('bm');
    showView('log');
    $('#f-when').value = toLocalInput(when);
    if (n >= 1 && n <= 7) setRadio(form, 'bristol', n);
    if (n === Q_GAS) setRadio(form, 'bristol', GAS);
    $('#f-pain').value = Math.min(10, Math.max(0, Number(pain) || 0));
    setRadio(form, 'urgency', [0, 1, 2, 3].includes(Number(urgency)) ? Number(urgency) : 0);
    String(abnormalities || '').split(',').filter(Boolean).forEach(a => {
      const cb = form.querySelector(`input[name="abn"][value="${a}"]`);
      if (cb) cb.checked = true;
    });
    if (COLOR_BY_ID[color]) setRadio(form, 'color', color);
    updatePainOut();
    updateBristolHint();
    updateBeforeFood();
    quickMode = true;
    const banner = $('#quick-banner');
    banner.innerHTML = `<b>${n >= 1 && n <= 7 ? `Type ${n} at ` : n === Q_GAS ? 'Gas only at ' : 'At '}${esc(fmtTime(when))}</b> — add any details, then Save.`;
    banner.classList.remove('hidden');
    $('.btn-cancel', form).classList.remove('hidden');
    $('#f-pain').closest('.field').scrollIntoView({ block: 'start' });
  }

  function endQuickMode() {
    if (!quickMode) return;
    quickMode = false;
    $('#quick-banner').classList.add('hidden');
    if (!form.elements.id.value) $('.btn-cancel', form).classList.add('hidden');
  }

  // Entries logged on the widget wait in the native app until picked up here.
  // Pick up what the home-screen widgets logged (or undid) while the app was closed.
  function syncWidget() {
    if (!NATIVE || !NATIVE.takePending) return;
    let changed = false;
    let incoming = [];
    try { incoming = JSON.parse(NATIVE.takePending() || '[]'); } catch (e) { incoming = []; }
    if (Array.isArray(incoming) && incoming.length) {
      const have = new Set(store.entries.map(e => e.id));
      const fresh = incoming.filter(e => isValidEntry(e) && !have.has(e.id));
      if (fresh.length) {
        store.entries.push(...fresh);
        if (!saveStore()) return;
        changed = true;
      }
      // Only now that they're saved can the widget's copies go.
      NATIVE.ackPending(JSON.stringify(incoming.map(e => e && e.id).filter(Boolean)));
    }
    // Entries undone on a widget after the app had already saved them.
    if (NATIVE.takeDeleted) {
      let gone = [];
      try { gone = JSON.parse(NATIVE.takeDeleted() || '[]'); } catch (e) { gone = []; }
      if (Array.isArray(gone) && gone.length) {
        const ids = new Set(gone);
        const before = store.entries.length;
        store.entries = store.entries.filter(e => !(ids.has(e.id) && e.source === 'widget'));
        if (store.entries.length !== before) {
          if (!saveStore()) return;
          changed = true;
        }
        NATIVE.ackDeleted(JSON.stringify(gone));
      }
    }
    sendWidgetSummary();
    if (!changed) return;
    if (currentView === 'calendar') renderCalendar();
    if (currentView === 'insights') renderInsights();
    if (currentView === 'log') refreshLogExtras();
    if (currentView === 'today') renderToday();
  }

  // The widgets' header shows the next infusion and appointment; they can't
  // work those out themselves, so the app sends them whenever data changes.
  function sendWidgetSummary() {
    if (!NATIVE || !NATIVE.setSummary) return;
    const st = infusionStatus();
    const today = dayKey(new Date());
    const events = entriesOf('event')
      .filter(e => isKeyStr(e.date) && (e.endDate || e.date) >= today)
      .sort((x, y) => x.ts.localeCompare(y.ts))
      .slice(0, 5)
      .map(e => ({ date: e.date, endDate: e.endDate || '', time: e.time || '', title: String(e.title || 'Event').slice(0, 40) }));
    try { NATIVE.setSummary(JSON.stringify({ infDue: st && st.due ? dayKey(st.due) : '', events })); } catch (e) { /* older app */ }
  }

  // Android back button: close a pop-up, or step back to the previous screen,
  // before leaving the app. Returns whether it handled it.
  function back() {
    if (closeAddSheet() || closeCalSheet()) return true;
    if (currentView === 'log') { $('#btn-log-back').click(); return true; }
    if (currentView === 'settings') { showView(lastMain); return true; }
    if (currentView === 'report') { showView('insights'); return true; }
    if (currentView !== 'today') { showView('today'); return true; }
    return false;
  }
  window.GutLog = { quickLog, syncWidget, back, backupChosen };

  // ---------- Init ----------

  function init() {
    applyTheme();
    buildBmForm();
    buildMealForm();
    buildDrinkForm();
    buildDayForm();
    buildInfusionForm();
    buildCrampForm();
    buildEventForm();
    drawInfSchedule = buildInfSchedule();
    buildRangeGroup();
    buildThemeGroup();
    buildWindowSettings();
    resetAllForms();
    setLogType('bm');
    bindToday();
    bindCalendar();

    $('#btn-log-back').addEventListener('click', () => {
      const editing = Object.keys(forms).some(t => t !== 'day' && forms[t].elements.id.value);
      endQuickMode();
      Object.keys(forms).forEach(t => { if (forms[t].elements.id.value && t !== 'day') resetForm(t); });
      leaveLog(editing ? 'history' : 'today');
    });
    $('#report-range').addEventListener('change', ev => { reportRange = ev.target.value; renderReport(); });

    let reportTimer;
    [['#f-report-notes', NOTES_KEY], ['#f-report-name', NAME_KEY]].forEach(([sel, key]) => {
      $(sel).addEventListener('input', ev => {
        try { localStorage.setItem(key, ev.target.value); } catch (e) { /* ignore */ }
        resetShareResult();
        clearTimeout(reportTimer);
        reportTimer = setTimeout(() => { $('#report').innerHTML = reportHtml(); }, 400);
      });
    });
    $('#f-share-protect').addEventListener('change', ev => {
      $('#share-pass-row').classList.toggle('hidden', !ev.target.checked);
      resetShareResult();
    });
    $('#f-share-pass').addEventListener('input', () => $('#share-result').classList.add('hidden'));
    $('#btn-share-new-pass').addEventListener('click', () => { $('#f-share-pass').value = GutLogReport.suggestPasscode(); resetShareResult(); });
    $('#btn-share-create').addEventListener('click', createShareLink);
    $('#share-expiry-group').addEventListener('change', ev => {
      try { localStorage.setItem(EXPIRY_KEY, ev.target.value); } catch (e) { /* ignore */ }
      resetShareResult();
    });
    $('#btn-share-copy').addEventListener('click', copyShareLink);
    $('#btn-share-send').addEventListener('click', sendShareLink);
    $('#btn-report-print').addEventListener('click', () => window.print());
    $('#btn-report-save').addEventListener('click', saveReportFile);
    $('#btn-sample').addEventListener('click', toggleSample);
    // Charts inside a folded section are drawn when it opens.
    $('#insights').addEventListener('toggle', drawCharts, true);
    $('#ins-mode').addEventListener('change', ev => { insMode = ev.target.value; renderInsights(); });
    $('#btn-settings-back').addEventListener('click', () => showView(lastMain));
    $('#fab').addEventListener('click', () => openAddSheet());
    bindAddSheet();
    bindBackup();

    $('#log-switch').addEventListener('change', ev => {
      // Switching type drops any half-finished edit.
      Object.keys(forms).forEach(t => { if (forms[t].elements.id.value && t !== 'day') resetForm(t); });
      setLogType(ev.target.value);
      refreshLogExtras();
    });
    $$('.btn-now').forEach(b => b.addEventListener('click', () => {
      const input = document.getElementById(b.dataset.for);
      input.value = toLocalInput(new Date());
      input.dispatchEvent(new Event('change'));
    }));
    $$('.btn-cancel').forEach(b => b.addEventListener('click', () => {
      resetForm(b.closest('form').dataset.type);
      if (quickMode) {
        endQuickMode();
        if (NATIVE) NATIVE.quickDone('');
        return;
      }
      leaveLog(b.closest('form').dataset.type === 'event' ? 'calendar' : 'history');
    }));
    $$('.btn-delete').forEach(b => b.addEventListener('click', onDelete));
    $('#history-filter').addEventListener('change', ev => {
      historyFilter = ev.target.value;
      renderHistory();
    });

    $$('.tab').forEach(t => t.addEventListener('click', () => {
      endQuickMode();
      returnTo = null;
      if (t.dataset.view === 'log') Object.keys(forms).forEach(type => { if (forms[type].elements.id.value && type !== 'day') resetForm(type); });
      showView(t.dataset.view);
    }));
    document.addEventListener('click', ev => {
      const go = ev.target.closest('[data-goto]');
      if (go) showView(go.dataset.goto);
      const goLog = ev.target.closest('[data-goto-log]');
      if (goLog) openLog(goLog.dataset.gotoLog);
      const edit = ev.target.closest('[data-edit]');
      if (edit) {
        const entry = store.entries.find(e => e.id === edit.dataset.edit);
        if (entry) { fillForm(entry); showView('log'); }
      }
    });

    $('#btn-export-json').addEventListener('click', exportJson);
    $('#btn-export-csv').addEventListener('click', exportCsv);
    $('#f-import').addEventListener('change', ev => {
      const f = ev.target.files[0];
      if (f) importJson(f);
      ev.target.value = '';
    });
    $('#btn-clear').addEventListener('click', clearAll);

    let resizeTimer;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawCharts, 150); });
    window.addEventListener('scroll', () => $('#tooltip').classList.remove('show'), { passive: true });

    // Keep data in sync when other tabs (or the installed app) change it.
    window.addEventListener('storage', ev => {
      if (ev.key !== STORE_KEY) return;
      store = loadStore();
      if (currentView === 'calendar') renderCalendar();
      if (currentView === 'insights') renderInsights();
      if (currentView === 'log') refreshLogExtras();
      if (currentView === 'today') renderToday();
    });

    // Ask the browser not to evict our data under storage pressure.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    if (NATIVE) {
      document.documentElement.classList.add('native');
      syncWidget();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) syncWidget(); });
    } else if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registration failed', err));
    }
    showView('today');
  }

  init();
})();
