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
 *   'day'   { date: 'YYYY-MM-DD', stress (1-5)|null, notes }  — one per day,
 *             id 'day-YYYY-MM-DD' (shown as "Stress")
 * Older backups may also hold 'meal' and 'drink' entries and sleep fields on
 * 'day'; they're kept and exported but no longer shown.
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
    { id: 'blood_bowl', label: 'Blood in the bowl', flag: true, blood: true, where: 'In the bowl' },
    { id: 'blood_paper', label: 'Blood on toilet paper', flag: true, blood: true, where: 'On toilet paper' },
    { id: 'blood_stool', label: 'Blood on / in stool', flag: true, blood: true, where: 'On / in stool' },
    { id: 'blood_mucus', label: 'Bloody mucus', flag: true, blood: true, where: 'In mucus' },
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
  const BLOOD_WHERE = ABNORMALITIES.filter(a => a.where);
  const BLOOD_COLOR = ['blood_bright', 'blood_dark', 'black_tarry'];
  const hasMucus = e => (e.abnormalities || []).some(a => a === 'mucus' || a === 'blood_mucus');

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

  const STRESS = ['Very low', 'Low', 'Medium', 'High', 'Very high'];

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

  // ---------- Navigation ----------

  let currentView = 'today';
  let lastMain = 'today';      // the tab to go back to from Settings
  let calView = 'month';       // Calendar tab: month grid or list (the old History)
  const MAIN_VIEWS = ['today', 'calendar', 'insights', 'foods'];
  function showView(name) {
    // History and Triggers now live inside Calendar and Insights.
    if (name === 'history') { calView = 'list'; name = 'calendar'; }
    if (name === 'triggers') name = 'foods';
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
    if (name === 'foods') renderFoods();
    if (name === 'insights') renderInsights();
    if (name === 'settings') { renderSettings(); renderSampleCard(); drawInfSchedule(); }
    window.scrollTo(0, 0);
  }

  // ---------- Log forms ----------

  const forms = {
    bm: $('#bm-form'),
    day: $('#day-form'),
    infusion: $('#infusion-form'),
    cramp: $('#cramp-form'),
    event: $('#event-form')
  };
  const TITLES = {
    bm: ['Log a bowel movement', 'Edit bowel movement'],
    day: ['Stress', 'Edit stress'],
    infusion: ['Log an infusion', 'Edit infusion'],
    cramp: ['Log cramping', 'Edit cramping'],
    event: ['Add an event', 'Edit event']
  };
  const SAVE_LABELS = { bm: 'Save entry', day: 'Save stress', infusion: 'Save infusion', cramp: 'Save cramping', event: 'Save event' };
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
    ({ bm: resetBm, day: resetDay, infusion: resetInfusion, cramp: resetCramp, event: resetEvent })[type]();
  }
  const resetAllForms = () => Object.keys(forms).forEach(resetForm);

  function fillForm(entry) {
    const type = entry.type;
    if (!forms[type]) return;
    resetForm(type);
    forms[type].elements.id.value = entry.id;
    ({ bm: fillBm, day: fillDay, infusion: fillInfusion, cramp: fillCramp, event: fillEvent })[type](entry);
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

    const abnChip = (a, label) => `
      <label class="${a.flag ? 'flag' : ''}"><input type="checkbox" name="abn" value="${a.id}"><span>${esc(label || a.label)}</span></label>`;
    $('#blood-where-group').innerHTML = BLOOD_WHERE.map(a => abnChip(a, a.where)).join('');
    $('#blood-color-group').innerHTML = BLOOD_COLOR.map(id => abnChip(ABN_BY_ID[id], ({ blood_bright: 'Bright red', blood_dark: 'Dark / maroon', black_tarry: 'Black / tarry stool' })[id])).join('');
    $('#abn-group').innerHTML = ABNORMALITIES.filter(a => !a.blood).map(a => abnChip(a)).join('');

    $('#color-group').innerHTML = COLORS.map(c => `
      <label><input type="radio" name="color" value="${c.id}"><span><i class="color-dot" style="background:${c.hex}"></i>${esc(c.label)}</span></label>`).join('');
    makeDeselectable($$('#color-group input'));

    $('#bristol-grid').addEventListener('change', updateBristolHint);
    $('#f-pain').addEventListener('input', updatePainOut);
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

  function resetBm() {
    $('#f-when').value = toLocalInput(new Date());
    updatePainOut();
    updateBristolHint();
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

  // --- Stress (one per day) ---

  function buildDayForm() {
    $('#stress-group').innerHTML = radios('stress', STRESS.map((x, i) => ({ id: i + 1, label: x })), null);
    makeDeselectable($$('#stress-group input'));
    $('#f-day-date').addEventListener('change', () => loadDay($('#f-day-date').value));
    forms.day.addEventListener('submit', onSubmitDay);
  }

  // Selecting a date loads that day's stress rating if there is one.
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
      // Today's rating already exists: show it so it can be updated.
      forms.day.elements.id.value = existing.id;
      fillDay(existing);
      setEditing('day', true);
    }
  }

  function fillDay(entry) {
    $('#f-day-date').value = entry.date;
    setRadio(forms.day, 'stress', entry.stress);
    $('#f-day-notes').value = entry.notes || '';
  }

  // Save a day's stress (1-5), keeping anything else already on that day.
  function setStress(date, stress, notes) {
    const id = 'day-' + date;
    const now = new Date().toISOString();
    const existing = store.entries.find(e => e.id === id);
    if (existing) Object.assign(existing, { stress, updatedAt: now }, notes == null ? {} : { notes });
    else store.entries.push({ id, type: 'day', date, ts: dateFromKey(date).toISOString(), stress, notes: notes || '', createdAt: now, updatedAt: now });
    return saveStore();
  }

  function onSubmitDay(ev) {
    ev.preventDefault();
    const f = forms.day;
    const date = $('#f-day-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('Pick a day.'); return; }
    const stress = checkedVal(f, 'stress');
    if (!stress && !$('#f-day-notes').value.trim()) { toast('Pick a stress level.'); return; }
    // One per day: the id is derived from the date.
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
      notes: $('#f-day-notes').value.trim()
    }, 'Stress saved');
  }

  // ---------- Today (home) ----------
  //
  // A date strip, a row of chips for the day, an inline bowel movement logger
  // (tap a Bristol type, add details, Log) and the day's timeline.

  const Q_DETAILS = [
    { id: 'urgent', label: 'Urgent', urgency: 2 },
    { id: 'accident', label: 'Accident', urgency: 3 },
    { id: 'mucus', label: 'Mucus' },
    { id: 'blood', label: 'Blood', flag: true, toggle: true }
  ];
  const Q_BLOOD_WHERE = [['blood_bowl', 'Bowl'], ['blood_paper', 'Toilet paper'], ['blood_stool', 'Stool'], ['blood_mucus', 'Mucus']];
  const Q_BLOOD_COLOR = [['blood_bright', 'Bright red'], ['blood_dark', 'Dark'], ['black_tarry', 'Black / tarry']];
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
    const status = dayStatus(bms);
    const last = bms[bms.length - 1];
    const when = timeOnSelDay();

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
        ${quick.details.has('blood') ? `<div class="qblood">
          <div class="qblood-row"><span>Where</span><div class="qchips">${Q_BLOOD_WHERE.map(([id, l]) => `<button type="button" class="qchip flag" data-qdetail="${id}" aria-pressed="${quick.details.has(id)}">${l}</button>`).join('')}</div></div>
          <div class="qblood-row"><span>Color</span><div class="qchips">${Q_BLOOD_COLOR.map(([id, l]) => `<button type="button" class="qchip flag" data-qdetail="${id}" aria-pressed="${quick.details.has(id)}">${l}</button>`).join('')}</div></div>
        </div>` : ''}
        <label class="qpain">Pain <input type="range" min="0" max="10" step="1" value="${quick.pain}" id="q-pain" aria-label="Pain 0 to 10"><output id="q-pain-out">${quick.pain} · ${PAIN_WORDS[quick.pain]}</output></label>
        ${isToday(selDay) ? '' : `<p class="past-note">Logging for ${esc(d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))} at ${esc(fmtTime(when))}. Use More details to change the time.</p>`}
        <div class="qlog">
          <span class="qsel">${quick.type === Q_GAS ? '<b>Gas only</b> · no stool' : quick.type ? `<b>Type ${quick.type}</b> · ${SHORT_NAMES[quick.type - 1]}` : 'Pick a type'}</span>
          <button type="button" class="link" id="q-more">More details</button>
          <button type="button" class="btn-log" id="q-log">Log</button>
        </div>` : ''}
      </div>

      ${stressCard()}

      <div class="card">
        <div class="card-head"><h3>Day log</h3></div>
        ${dayTimeline()}
      </div>`;
  }

  // One row of small chips summing up the day; each opens what it describes.
  function glanceChips() {
    const cramps = entriesOnDay(selDay, 'cramp');
    const chips = [
      `<button type="button" class="glance-chip" data-open="cramp"><b>${cramps.length}</b> cramping</button>`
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

  // A slider for the day's stress (1 very low – 5 very high); saves when let go.
  function stressCard() {
    const cur = (entriesOnDay(selDay, 'day')[0] || {}).stress;
    return `<div class="card stress-card${cur ? '' : ' unset'}">
      <div class="stress-head"><label for="q-stress" class="label">Stress ${isToday(selDay) ? 'today' : 'this day'}</label><output id="q-stress-out">${cur ? esc(STRESS[cur - 1]) : 'Not set · slide to rate'}</output></div>
      <input type="range" id="q-stress" min="1" max="5" step="1" value="${cur || 3}" aria-valuetext="${cur ? esc(STRESS[cur - 1]) : 'Not set'}">
      <div class="stress-ends" aria-hidden="true"><span>Very low</span><span>Very high</span></div>
    </div>`;
  }

  function dayTimeline() {
    const items = entriesOnDay(selDay).filter(e => e.type === 'bm' || e.type === 'cramp' || e.type === 'infusion');
    const events = entriesOf('event').filter(e => isKeyStr(e.date) && e.date <= selDay && (e.endDate || e.date) >= selDay);
    if (!items.length && !events.length) return '<p class="muted">Everything you log for this day shows up here. Tap an item to edit it.</p>';
    const evRows = events.map(e => `<li><span class="t">${esc(e.endDate ? 'All day' : eventWhen(e))}</span><button type="button" data-edit="${esc(e.id)}"><i class="ev-dot ev-${esc((EVENT_KIND_BY_ID[e.kind] || EVENT_KIND_BY_ID.other).id)}"></i><b>${esc(e.title || 'Event')}</b></button></li>`).join('');
    return `<ul class="mini-list">${evRows}${items.map(e => {
      let text;
      if (e.type === 'bm') {
        const extra = [e.pain ? `pain ${e.pain}` : '', e.urgency >= 2 ? URGENCY[e.urgency].toLowerCase() : '',
          ...(e.abnormalities || []).map(a => ABN_BY_ID[a] ? ABN_BY_ID[a].label.toLowerCase() : '')].filter(Boolean);
        text = `<b>${typeLabel(e.bristol)}</b>${isStool(e) ? ` · ${SHORT_NAMES[e.bristol - 1]}` : ''}${extra.length ? ` · ${esc(extra.join(', '))}` : ''}`;
      } else if (e.type === 'infusion') text = `<b>Infusion</b> · ${esc(infName(e))}${e.dose ? ` · ${esc(e.dose)}` : ''}`;
      else text = `<b>Cramping</b>${e.severity != null ? ` · ${e.severity}/10` : ''}${e.duration ? ` · ${esc(durationText(e.duration))}` : ''}`;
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
      abnormalities: [...quick.details].filter(id => ABN_BY_ID[id] && (id === 'mucus' || quick.details.has('blood'))),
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
      if (type === 'bm') $('#f-when').value = when;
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
        if (quick.details.has(id)) {
          quick.details.delete(id);
          if (id === 'blood') [...Q_BLOOD_WHERE, ...Q_BLOOD_COLOR].forEach(([b]) => quick.details.delete(b));
        } else {
          quick.details.add(id);
          if (id === 'urgent') quick.details.delete('accident');
          if (id === 'accident') quick.details.delete('urgent');
        }
        return renderToday();
      }
      if (ev.target.closest('#q-log')) {
        if (!quick.type) return;
        if (quick.details.has('blood') && !Q_BLOOD_WHERE.some(([b]) => quick.details.has(b)) && !Q_BLOOD_COLOR.some(([b]) => quick.details.has(b))) {
          toast('Tap where you saw the blood.');
          return;
        }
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
        updatePainOut(); updateBristolHint();
        resetQuick();
        return;
      }
      const open = ev.target.closest('[data-open]');
      if (open) return openLog(open.dataset.open);
      const sheetBtn = ev.target.closest('[data-add-sheet]');
      if (sheetBtn) openAddSheet(sheetBtn.dataset.addSheet);
    });
    root.addEventListener('change', ev => {
      if (ev.target.id !== 'q-stress') return;
      const v = Number(ev.target.value);
      if (setStress(selDay, v)) { buzz(); toast(`Stress: ${STRESS[v - 1].toLowerCase()}`); renderToday(); }
    });
    root.addEventListener('input', ev => {
      if (ev.target.id === 'q-stress') {
        const v = Number(ev.target.value);
        $('#q-stress-out').textContent = STRESS[v - 1];
        ev.target.setAttribute('aria-valuetext', STRESS[v - 1]);
        ev.target.closest('.stress-card').classList.remove('unset');
        return;
      }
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
  // One place to add anything. Cramping and stress save right in the sheet;
  // everything else opens its full form.

  const ADD_TILES = [
    { id: 'bm', label: 'Bowel', icon: ICON.bowel },
    { id: 'cramp', label: 'Cramping', icon: ICON.cramp },
    { id: 'day', label: 'Stress', icon: ICON.mood },
    { id: 'infusion', label: 'Infusion', icon: ICON.infusion },
    { id: 'event', label: 'Event', icon: ICON.event }
  ];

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
    if (panel === 'day') {
      const cur = (entriesOnDay(dayKey(quickWhen()), 'day')[0] || {}).stress;
      return `${head('Stress', true)}
        <p class="muted">How stressed are you today?</p>
        <div class="quick-row stress-row">${STRESS.map((x, i) => `<button type="button" class="quick-btn${cur === i + 1 ? ' on' : ''}" data-qstress="${i + 1}">${esc(x)}</button>`).join('')}</div>
        <button type="button" class="link-inline sheet-more" data-full="day">Another day, or add a note</button>`;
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
        if (t === 'cramp' || t === 'day') $('#add-body').innerHTML = addSheetHtml(t);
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
      const st = ev.target.closest('[data-qstress]');
      if (st) {
        const v = Number(st.dataset.qstress);
        closeAddSheet();
        if (setStress(dayKey(quickWhen()), v)) {
          buzz();
          toast(`Stress: ${STRESS[v - 1].toLowerCase()}`);
          if (currentView === 'calendar') renderCalendar();
          else if (currentView === 'insights') renderInsights();
          else renderToday();
        }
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
      .filter(e => ['bm', 'day', 'infusion', 'cramp'].includes(e.type) && (e.type !== 'day' || e.stress))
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

    list.innerHTML = Array.from(groups.values()).map(g => {
      // Stress sits at the top of its day.
      g.items.sort((a, b) => ((b.type === 'day') - (a.type === 'day')) || byNewest(a, b));
      const bms = g.items.filter(e => e.type === 'bm');
      const summary = [];
      if (bms.length) summary.push(`${plural(bms.length, 'BM')} · avg pain ${round1(bms.reduce((s, e) => s + (e.pain || 0), 0) / bms.length)}`);
      return `
      <div class="day-group">
        <div class="day-head"><h3>${esc(fmtDayHeading(g.date))}</h3><span>${summary.join(' · ')}</span></div>
        ${g.items.map(entryHtml).join('')}
      </div>`;
    }).join('');
  }

  function entryHtml(e) {
    if (e.type === 'day') return dayHtml(e);
    if (e.type === 'infusion') return infusionHtml(e);
    if (e.type === 'cramp') return crampHtml(e);
    return bmHtml(e);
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

  function bmHtml(e) {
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
    return entryShell(e, bristolSvg(e.bristol), isStool(e) ? `Type ${e.bristol} · ${typeName(e.bristol)}` : 'Gas only · no stool',
      `<span class="entry-meta">${meta.join(' · ')}</span>
       ${tags.length ? `<span class="tags">${tags.join('')}</span>` : ''}`,
      fmtTime(new Date(e.ts)));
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
    return entryShell(e, ICONS.day, `Stress: ${STRESS[e.stress - 1] || '–'}`, '', '');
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
      ['mucus', 'Mucus', find(hasMucus)]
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

  // ---------- Flare foods ----------
  //
  // A plain list of foods that bother you during a flare, kept with your data
  // (so it's in backups) and printed on the doctor report.

  // Foods commonly reported to bother people with Crohn's during a flare,
  // grouped so holiday meals are easy to plan around. Each has a short reason.
  // `month`/`day` mark when a holiday group is suggested first (the group
  // opens automatically from 3 weeks before until the day after).
  // Gentler picks for each group: low in fiber, fat and spice (the usual
  // low-residue advice during a flare).
  const EASY_COOKOUT = [['Grilled chicken breast', 'lean'], ['Turkey burger on a white bun', 'lean, low fiber'],
    ['Plain potatoes, no skin', 'low fiber'], ['Pasta salad, light dressing', 'low fiber'], ['Seedless melon', 'soft fruit'],
    ['Water or sports drink', 'hydration']];
  const EASIER = {
    everyday: [['White rice', 'low fiber'], ['White bread or toast', 'low fiber'], ['Plain pasta', 'low fiber'],
      ['Eggs', 'gentle protein'], ['Baked chicken, turkey or fish', 'lean'], ['Bananas', 'soft fruit'],
      ['Applesauce', 'no skin'], ['Cooked, peeled carrots', 'soft vegetable'], ['Potatoes, no skin', 'low fiber'],
      ['Oatmeal', 'soluble fiber'], ['Smooth peanut butter', 'no chunks'], ['Lactose-free milk', 'no lactose'],
      ['Broth or clear soup', 'hydration'], ['Canned peaches or pears', 'soft, peeled']],
    thanksgiving: [['White-meat turkey, no skin', 'lean'], ['Plain mashed potatoes', 'low fiber'], ['Plain dinner roll', 'low fiber'],
      ['Cooked carrots', 'soft vegetable'], ['Roasted squash', 'soft vegetable'], ['Cranberry jelly, smooth', 'no skins'],
      ['Angel food cake', 'low fat']],
    christmas: [['Roast turkey or chicken', 'lean'], ['Baked fish', 'lean'], ['White rice or plain potatoes', 'low fiber'],
      ['Peeled roasted carrots', 'soft vegetable'], ['Plain dinner roll', 'low fiber'], ['Angel food cake', 'low fat'],
      ['Sparkling water with cranberry', 'no alcohol']],
    newyear: [['Shrimp cocktail', 'lean'], ['Chicken skewers', 'lean'], ['Pretzels or crackers', 'low fiber'],
      ['Mocktail or sparkling water', 'no alcohol'], ['White rice', 'low fiber']],
    superbowl: [['Baked chicken tenders', 'not fried'], ['Pretzels', 'low fat'], ['Sliders on white buns', 'low fiber'],
      ['Crackers with turkey', 'lean'], ['Mild dips, small portion', 'less spice']],
    valentines: [['Grilled fish', 'lean'], ['Plain pasta or risotto', 'low fiber'], ['Sorbet', 'no dairy'],
      ['Angel food cake', 'low fat'], ['Mocktail', 'no alcohol']],
    stpatricks: [['Boiled potatoes, no skin', 'low fiber'], ['Cooked carrots', 'soft vegetable'], ['Lean roast beef', 'leaner'],
      ['White bread', 'low fiber']],
    easter: [['Roast turkey or chicken', 'lean'], ['Plain eggs', 'gentle protein'], ['Mashed potatoes', 'low fiber'],
      ['Cooked carrots', 'soft vegetable'], ['Plain rolls', 'low fiber'], ['Angel food cake', 'low fat']],
    cinco: [['Plain white rice', 'low fiber'], ['Grilled chicken', 'lean'], ['Soft flour tortillas', 'low fiber'],
      ['Mild, no-spice fillings', 'less spice'], ['Mocktail', 'no alcohol']],
    memorial: EASY_COOKOUT, july4: EASY_COOKOUT, labor: EASY_COOKOUT,
    halloween: [['Pretzels', 'low fat'], ['Plain marshmallows', 'low fat'], ['A few regular candies, not sugar-free', 'no sugar alcohols']],
    birthday: [['Angel food cake', 'low fat'], ['Sorbet', 'no dairy'], ['Plain pasta', 'low fiber'], ['Grilled chicken', 'lean'],
      ['Sparkling water', 'no alcohol']]
  };
  let foodQuery = '';

  // Look a food up across every group and the person's own list.
  function checkFood(q) {
    const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const nq = norm(q);
    if (nq.length < 2) return [];
    const words = nq.split(' ').filter(w => w.length > 2);
    const hit = name => { const n = norm(name); return n.includes(nq) || (words.length && words.every(w => n.includes(w.replace(/s$/, '')))); };
    const out = new Map();
    avoidFoods().forEach(f => { if (hit(f)) out.set(f.toLowerCase(), { name: f, kind: 'never', why: "you've found you can't tolerate it" }); });
    flareFoods().forEach(f => { if (hit(f) && !out.has(f.toLowerCase())) out.set(f.toLowerCase(), { name: f, kind: 'mine', why: 'bothers you in a flare' }); });
    FLARE_GROUPS.forEach(g => {
      g.foods.forEach(([f, why]) => { const k = f.toLowerCase(); if (hit(f) && !out.has(k)) out.set(k, { name: f, kind: 'hold', why, group: g.label }); });
      (EASIER[g.id] || []).forEach(([f, why]) => { const k = f.toLowerCase(); if (hit(f) && !out.has(k)) out.set(k, { name: f, kind: 'ok', why, group: g.label }); });
    });
    return [...out.values()].slice(0, 10);
  }

  function renderFoodCheck() {
    const box = $('#food-check-results');
    if (!foodQuery.trim()) { box.innerHTML = ''; return; }
    const res = checkFood(foodQuery);
    const TAG = { never: ["Can't tolerate", 'bad'], mine: ['Your flare list', 'warn'], hold: ['Hold off in a flare', 'warn'], ok: ['Usually easier', 'good'] };
    box.innerHTML = res.length
      ? res.map(r => `<li><div><strong>${esc(r.name)}</strong><span class="food-idea-why">${esc(r.why)}${r.group && r.group !== 'Everyday' ? ' · ' + esc(r.group) : ''}</span></div><span class="food-tag ${TAG[r.kind][1]}">${TAG[r.kind][0]}</span></li>`).join('')
      : `<li class="empty-row">Not in the guide. If you're unsure, try a small portion when you're doing well, and add it to your list if it bothers you.</li>`;
  }

  const COOKOUT = [
    ['Burgers and hot dogs', 'fat, processed'], ['Corn on the cob', 'hard to digest'], ['Baked beans', 'gas, sugar'],
    ['Coleslaw', 'raw cabbage, mayo'], ['Potato salad', 'mayo, fat'], ['BBQ ribs and sauce', 'fat, sugar, spice'],
    ['Watermelon', 'fructose'], ['Beer', 'alcohol, gas'] ];
  const FLARE_GROUPS = [
    { id: 'everyday', label: 'Everyday', foods: [
      ['Dairy', 'lactose'], ['Spicy food', 'irritates the gut'], ['Fried or fatty food', 'high fat'],
      ['Popcorn', 'hard to digest'], ['Nuts and seeds', 'rough fiber'], ['Raw vegetables', 'rough fiber'],
      ['Salad', 'rough fiber'], ['Corn', 'hard to digest'], ['Beans and lentils', 'gas'],
      ['Broccoli and cabbage', 'gas'], ['Onions and garlic', 'gas'], ['Fruit skins', 'rough fiber'],
      ['Dried fruit', 'fiber and sugar'], ['Whole grains', 'fiber'], ['Coffee', 'caffeine'],
      ['Alcohol', 'irritates the gut'], ['Fizzy drinks', 'gas'], ['Red meat', 'high fat'],
      ['Processed meat', 'fat and salt'], ['Sugary food', 'sugar'], ['Sugar-free sweets', 'sugar alcohols'] ] },
    { id: 'thanksgiving', label: 'Thanksgiving', when: thanksgiving, foods: [
      ['Stuffing', 'onion, celery, fat'], ['Gravy', 'high fat'], ['Green bean casserole', 'cream, fried onions'],
      ['Mashed potatoes with butter and cream', 'dairy, fat'], ['Sweet potato casserole', 'sugar, butter'],
      ['Cranberry sauce', 'sugar, skins'], ['Corn casserole', 'corn, dairy'], ['Turkey skin', 'high fat'],
      ['Brussels sprouts', 'gas'], ['Pecan pie', 'nuts, sugar'], ['Pumpkin pie', 'dairy, spice'],
      ['Buttered rolls', 'fat'], ['Wine', 'alcohol'] ] },
    { id: 'christmas', label: 'Christmas', when: y => new Date(y, 11, 25), foods: [
      ['Eggnog', 'dairy, fat, alcohol'], ['Glazed ham', 'fat, salt, sugar'], ['Prime rib', 'high fat'],
      ['Cheese board', 'dairy, fat'], ['Christmas cookies', 'butter, sugar'], ['Fruitcake', 'dried fruit, nuts'],
      ['Chocolate', 'fat, caffeine'], ['Candy canes and peppermint', 'sugar'], ['Roasted chestnuts and nuts', 'rough fiber'],
      ['Brussels sprouts', 'gas'], ['Creamed spinach', 'dairy, fat'], ['Mulled wine', 'alcohol, spice'],
      ['Hot chocolate', 'dairy, sugar'] ] },
    { id: 'newyear', label: "New Year's", when: y => new Date(y + 1, 0, 1), foods: [
      ['Champagne', 'alcohol, bubbles'], ['Cocktails', 'alcohol, sugar'], ['Black-eyed peas', 'gas'],
      ['Cabbage and sauerkraut', 'gas'], ['Pork and sausage', 'high fat'], ['Party dips', 'dairy, fat'],
      ['Chips', 'fried'] ] },
    { id: 'superbowl', label: 'Game day', when: superBowl, foods: [
      ['Chicken wings', 'fried, spicy'], ['Chili', 'beans, spice'], ['Nachos', 'cheese, fried'],
      ['Queso and cheese dip', 'dairy, fat'], ['Pizza', 'dairy, fat'], ['Chips and salsa', 'fried, spicy'],
      ['Beer', 'alcohol, gas'] ] },
    { id: 'easter', label: 'Easter', when: easter, foods: [
      ['Ham', 'fat, salt'], ['Deviled eggs', 'fat, spice'], ['Scalloped potatoes', 'dairy, fat'],
      ['Chocolate eggs', 'fat, sugar'], ['Jelly beans and Peeps', 'sugar'], ['Hot cross buns', 'dried fruit'],
      ['Carrot cake', 'nuts, sugar'] ] },
    { id: 'memorial', label: 'Memorial Day', when: y => nthWeekday(y, 4, 1, -1), foods: COOKOUT },
    { id: 'july4', label: '4th of July', when: y => new Date(y, 6, 4), foods: COOKOUT.concat([['Red, white and blue desserts', 'sugar, dye']]) },
    { id: 'labor', label: 'Labor Day', when: y => nthWeekday(y, 8, 1, 1), foods: COOKOUT },
    { id: 'valentines', label: "Valentine's Day", when: y => new Date(y, 1, 14), foods: [
      ['Chocolate', 'fat, caffeine'], ['Candy hearts', 'sugar'], ['Rich dinner out', 'fat, cream sauces'],
      ['Steak', 'high fat'], ['Cheesecake', 'dairy, fat'], ['Red wine', 'alcohol'], ['Champagne', 'alcohol, bubbles'],
      ['Chocolate-covered strawberries', 'seeds, fat'] ] },
    { id: 'stpatricks', label: "St. Patrick's Day", when: y => new Date(y, 2, 17), foods: [
      ['Corned beef', 'fat, salt'], ['Cabbage', 'gas'], ['Irish soda bread', 'raisins, seeds'],
      ['Shepherd\'s pie', 'fat'], ['Beer', 'alcohol, gas'], ['Irish whiskey', 'alcohol'], ['Green-dyed sweets', 'sugar, dye'] ] },
    { id: 'cinco', label: 'Cinco de Mayo', when: y => new Date(y, 4, 5), foods: [
      ['Tacos', 'spice, fat'], ['Refried beans', 'gas, fat'], ['Salsa and hot sauce', 'spicy'],
      ['Guacamole', 'fat, onion'], ['Chips', 'fried'], ['Queso', 'dairy, fat'], ['Margaritas', 'alcohol, sugar'] ] },
    { id: 'birthday', label: 'Birthday', foods: [
      ['Birthday cake', 'butter, sugar'], ['Frosting', 'fat, sugar'], ['Ice cream', 'dairy, fat'],
      ['Pizza', 'dairy, fat'], ['Party snacks and chips', 'fried, salt'], ['Soda', 'gas, sugar'],
      ['Restaurant dinner', 'rich sauces, fat'], ['Cocktails', 'alcohol, sugar'] ] },
    { id: 'halloween', label: 'Halloween', when: y => new Date(y, 9, 31), foods: [
      ['Candy', 'sugar'], ['Sugar-free candy', 'sugar alcohols'], ['Chocolate bars', 'fat, caffeine'],
      ['Caramel apples', 'sugar, skins'], ['Candy corn', 'sugar'], ['Pumpkin seeds', 'rough fiber'] ] }
  ];

  function thanksgiving(y) { const d = new Date(y, 10, 1); d.setDate(1 + (4 - d.getDay() + 7) % 7 + 21); return d; }
  function superBowl(y) { const d = new Date(y + 1, 1, 1); d.setDate(1 + (7 - d.getDay()) % 7 + 7); return d; }
  // nth weekday (0 = Sunday) of a month; n = -1 means the last one.
  function nthWeekday(y, month, weekday, n) {
    if (n < 0) { const d = new Date(y, month + 1, 0); d.setDate(d.getDate() - (d.getDay() - weekday + 7) % 7); return d; }
    const d = new Date(y, month, 1); d.setDate(1 + (weekday - d.getDay() + 7) % 7 + 7 * (n - 1)); return d;
  }
  function easter(y) { // Anonymous Gregorian algorithm
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, (h + l - 7 * m + 114) % 31 + 1);
  }

  // Days until a holiday group's next date (yesterday counts as -1).
  function daysUntil(g) {
    const today = startOfDay(new Date()), y = today.getFullYear();
    let best = Infinity;
    for (const yr of [y - 1, y, y + 1]) {
      const diff = Math.round((startOfDay(g.when(yr)) - today) / 86400000);
      if (diff >= -1 && diff < best) best = diff;
    }
    return best;
  }
  // Everyday and Birthday first, then holidays in the order they come up.
  function orderedGroups() {
    const fixed = FLARE_GROUPS.filter(g => !g.when);
    const dated = FLARE_GROUPS.filter(g => g.when).map(g => ({ g, d: daysUntil(g) })).sort((a, b) => a.d - b.d);
    return { list: fixed.concat(dated.map(x => x.g)), soon: dated.length && dated[0].d <= 21 ? dated[0].g.id : 'everyday' };
  }
  let foodGroup = null;

  function flareFoods() {
    const list = store.settings && Array.isArray(store.settings.flareFoods) ? store.settings.flareFoods : null;
    if (list) return list.filter(f => typeof f === 'string' && f.trim());
    // Carry over the list typed on the report screen in the previous version.
    return pref(FOODS_KEY).split(/[,\n]/).map(f => f.trim()).filter(Boolean)
      .map(f => f.charAt(0).toUpperCase() + f.slice(1));
  }

  // Foods the person can't tolerate at any time (separate from flare foods).
  function avoidFoods() {
    const list = store.settings && Array.isArray(store.settings.cantTolerate) ? store.settings.cantTolerate : [];
    return list.filter(f => typeof f === 'string' && f.trim());
  }

  const FOOD_LISTS = {
    flare: { get: flareFoods, key: 'flareFoods' },
    avoid: { get: avoidFoods, key: 'cantTolerate' }
  };

  function setFoodList(kind, list) {
    store.settings[FOOD_LISTS[kind].key] = list;
    return saveStore();
  }

  function addFoods(kind, text) {
    const have = new Set(FOOD_LISTS[kind].get().map(f => f.toLowerCase()));
    const fresh = String(text).split(/[,\n]/).map(f => f.trim().slice(0, 60)).filter(f => f && !have.has(f.toLowerCase()))
      .map(f => f.charAt(0).toUpperCase() + f.slice(1));
    if (!fresh.length) return false;
    return setFoodList(kind, FOOD_LISTS[kind].get().concat([...new Set(fresh)]));
  }

  function foodListHtml(kind, list, empty) {
    return list.length
      ? list.map((f, i) => `<li><span>${esc(f)}</span><button type="button" class="icon-btn plain" data-food-remove="${i}" data-kind="${kind}" aria-label="Remove ${esc(f)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('')
      : `<li class="empty-row">${empty}</li>`;
  }

  function renderFoods() {
    const list = flareFoods(), avoid = avoidFoods();
    const have = new Set(list.map(f => f.toLowerCase()));
    const never = new Set(avoid.map(f => f.toLowerCase()));
    $('#foods-list').innerHTML = foodListHtml('flare', list, 'No foods yet. Add the ones that bother you during a flare.');
    $('#avoid-list').innerHTML = foodListHtml('avoid', avoid, "No foods yet. Add ones you've found you can't tolerate.");
    const ordered = orderedGroups();
    const firstRender = !foodGroup;
    if (!foodGroup) foodGroup = ordered.soon;
    const group = FLARE_GROUPS.find(g => g.id === foodGroup) || FLARE_GROUPS[0];
    $('#foods-groups').innerHTML = ordered.list.map(g =>
      `<button type="button" class="seg-pill${g.id === group.id ? ' on' : ''}" data-food-group="${g.id}" aria-pressed="${g.id === group.id}">${esc(g.label)}</button>`).join('');
    $('#foods-ideas').innerHTML = group.foods.map(([f, why]) => have.has(f.toLowerCase()) || never.has(f.toLowerCase())
      ? `<div class="food-idea on"><span class="food-idea-name">✓ ${esc(f)}</span><span class="food-idea-why">${never.has(f.toLowerCase()) ? "can't tolerate" : 'on your flare list'}</span></div>`
      : `<button type="button" class="food-idea" data-food-add="${esc(f)}" aria-label="Add ${esc(f)} to your list"><span class="food-idea-name">+ ${esc(f)}</span><span class="food-idea-why">${esc(why)}</span></button>`).join('');
    $('#foods-easier').innerHTML = (EASIER[group.id] || []).map(([f, why]) =>
      `<div class="food-idea easy"><span class="food-idea-name">${esc(f)}</span><span class="food-idea-why">${esc(why)}</span></div>`).join('');
    renderFoodCheck();
    if (firstRender) { const on = $('#foods-groups .seg-pill.on'); if (on) $('#foods-groups').scrollLeft = on.offsetLeft - $('#foods-groups').offsetLeft - 4; }
  }

  function bindFoods() {
    [['#foods-form', '#f-food-new', 'flare'], ['#avoid-form', '#f-avoid-new', 'avoid']].forEach(([form, field, kind]) => {
      $(form).addEventListener('submit', ev => {
        ev.preventDefault();
        const input = $(field);
        if (!input.value.trim()) { input.focus(); return; }
        if (addFoods(kind, input.value)) { buzz(); input.value = ''; renderFoods(); } else toast('Already on that list.');
      });
    });
    $('#f-food-check').addEventListener('input', ev => { foodQuery = ev.target.value; renderFoodCheck(); });
    $('#view-foods').addEventListener('click', ev => {
      const rm = ev.target.closest('[data-food-remove]');
      if (rm) {
        const kind = rm.dataset.kind === 'avoid' ? 'avoid' : 'flare';
        const list = FOOD_LISTS[kind].get().slice();
        const [gone] = list.splice(Number(rm.dataset.foodRemove), 1);
        if (setFoodList(kind, list)) { toast(`Removed ${gone}`); renderFoods(); }
        return;
      }
      const grp = ev.target.closest('[data-food-group]');
      if (grp) { foodGroup = grp.dataset.foodGroup; renderFoods(); return; }
      const add = ev.target.closest('[data-food-add]');
      if (add && addFoods('flare', add.dataset.foodAdd)) { buzz(); renderFoods(); }
    });
  }

  // ---------- Doctor report ----------

  const REPORT_RANGES = [{ id: '14', label: '14 days', days: 14 }, { id: '30', label: '30 days', days: 30 }, { id: '90', label: '90 days', days: 90 }];
  let reportRange = '30';


  // The report itself is drawn by js/report.js (GutLogReport) from a plain
  // data model built here.

  const NOTES_KEY = 'gutlog.reportNotes';
  const NAME_KEY = 'gutlog.reportName';
  const FOODS_KEY = 'gutlog.reportFoods'; // older versions kept the flare foods here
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
      tod: [[6, 12], [12, 18], [18, 24], [0, 6]].map(([from, to]) => items.filter(e => { const h = new Date(e.ts).getHours(); return h >= from && h < to; }).length),
      avgPain: r2(n ? items.reduce((s, e) => s + (e.pain || 0), 0) / n : 0),
      severeDays: daysWith(e => (e.pain || 0) >= 7),
      mucus: items.filter(hasMucus).length,
      bloodWhere: BLOOD_WHERE.map(a => [a.where.toLowerCase(), items.filter(has(a.id)).length]).filter(w => w[1]),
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
    const r2 = v => Math.round(v * 100) / 100;
    const infusions = entriesOf('infusion');
    // Cramping episodes per day, for the chart's cramping row.
    const crampDays = new Map();
    crampEntries().forEach(e => { const k = dayKey(new Date(e.ts)); crampDays.set(k, (crampDays.get(k) || 0) + 1); });
    const crampsOn = k => crampDays.get(k) || 0;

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
        b.items.length ? Math.max(...b.items.map(e => e.pain || 0)) : 0,
        b.items.filter(hasMucus).length,
        crampsOn(b.key),
        b.items.slice().sort((x, y) => x.ts.localeCompare(y.ts)).map(e => e.bristol)
      ]),
      infDays: infusions.filter(e => new Date(e.ts) >= cur[0].date).map(e => dayKey(new Date(e.ts))),
      inf,
      foods: flareFoods(),
      avoid: avoidFoods(),
      checks: checks.some(d => d.stress) ? { n: checks.filter(d => d.stress).length, stress: avgOf('stress') } : null,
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
  }

  // ---------- Save as PDF ----------
  //
  // The report as a stand-alone, letter-size page with the period and page
  // numbers in the footer. In the Android app it goes to Android's print
  // screen; in a browser, to the browser's print dialog. Either way, choose
  // "Save as PDF".

  function reportDocument() {
    const m = reportModel();
    if (m.empty) return null;
    const fmt = k => dateFromKey(k).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    const period = `${fmt(m.from)} – ${fmt(addDaysKey(m.from, m.days - 1))}`;
    const title = `Bowel symptom summary ${m.gen}`;
    const page = `@page { size: letter; margin: 14mm 12mm 16mm;
      @bottom-left { content: "Gut Log · ${period}"; font: 9px system-ui, sans-serif; color: #6f818b; }
      @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9px system-ui, sans-serif; color: #6f818b; } }`;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>${page} html { -webkit-print-color-adjust: exact; print-color-adjust: exact; } body { margin: 0; background: #fff; }
      ${GutLogReport.CSS} .rpt { border: 0; padding: 0; max-width: none; } .rpt details > * { display: block; } .rpt summary { list-style: none; }</style>
      </head><body>${GutLogReport.render(m, { openDetails: true })}</body></html>`;
    return { html, title };
  }

  function savePdf() {
    const doc = reportDocument();
    if (!doc) { toast('Nothing to report yet.'); return; }
    if (NATIVE && NATIVE.printHtml) { NATIVE.printHtml(doc.html, doc.title); return; }
    const old = $('#print-frame');
    if (old) old.remove();
    const frame = document.createElement('iframe');
    frame.id = 'print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { window.print(); }
    };
    frame.srcdoc = doc.html;
    document.body.appendChild(frame);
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
      for (let d = 64; d >= 0; d--) {
        const base = day0 - d * 86400000;
        const flare = d >= 6 && d <= 20;
        const nBm = (flare ? 3 : 1) + Math.floor(r() * 2);
        for (let k = 0; k < nBm; k++) {
          const t = base + (7 + k * 4.5 + r()) * H;
          if (t > Date.now()) continue;
          const bad = (flare && r() < 0.6) || r() < 0.1;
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
            add({ id: 'day-' + k, type: 'day', date: k, ts: iso(base + 12 * H), stress: flare ? 4 + Math.floor(r() * 2) : 1 + Math.floor(r() * 3) });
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
  // with a passcode (PBKDF2-SHA-256 and AES-256-GCM, from js/report.js).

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

  function renderSettings() {
    const counts = ['bm', 'day', 'infusion', 'cramp'].map(t => entriesOf(t).length);
    const all = store.entries.slice().sort(byNewest);
    $('#data-summary').textContent = all.length
      ? `${counts[0]} bowel movements, ${counts[1]} stress ratings, ${counts[2]} infusions, ${counts[3]} cramping episodes — from ${new Date(all[all.length - 1].ts).toLocaleDateString()} to ${new Date(all[0].ts).toLocaleDateString()}.`
      : 'No entries yet.';
    renderBackup();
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
      const have = new Map(store.entries.map(e => [e.id, e]));
      const fresh = incoming.filter(e => isValidEntry(e) && !have.has(e.id));
      // Stress set on the widget for a day that already has a rating updates it.
      const updates = incoming.filter(e => isValidEntry(e) && e.type === 'day' && have.has(e.id) && Number.isInteger(e.stress));
      updates.forEach(e => Object.assign(have.get(e.id), { stress: e.stress, updatedAt: e.updatedAt || new Date().toISOString() }));
      if (fresh.length || updates.length) {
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
    buildDayForm();
    buildInfusionForm();
    buildCrampForm();
    buildEventForm();
    drawInfSchedule = buildInfSchedule();
    buildRangeGroup();
    buildThemeGroup();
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
        clearTimeout(reportTimer);
        reportTimer = setTimeout(() => { $('#report').innerHTML = reportHtml(); }, 400);
      });
    });
    $('#btn-report-pdf').addEventListener('click', savePdf);
    $('#btn-sample').addEventListener('click', toggleSample);
    // Charts inside a folded section are drawn when it opens.
    $('#insights').addEventListener('toggle', drawCharts, true);
    $('#btn-settings-back').addEventListener('click', () => showView(lastMain));
    $('#fab').addEventListener('click', () => openAddSheet());
    bindAddSheet();
    bindFoods();
    bindBackup();

    $('#log-switch').addEventListener('change', ev => {
      // Switching type drops any half-finished edit.
      Object.keys(forms).forEach(t => { if (forms[t].elements.id.value && t !== 'day') resetForm(t); });
      setLogType(ev.target.value);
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
      if (currentView === 'foods') renderFoods();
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
