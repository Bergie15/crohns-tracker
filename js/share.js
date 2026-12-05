/*
 * Shared report viewer: reads the report from the URL fragment (see
 * js/report.js), asks for the passcode if it's protected, and draws it.
 * Nothing here reads or writes the app's own stored data.
 */
(function () {
  'use strict';

  const $ = sel => document.querySelector(sel);
  const R = window.GutLogReport;
  const fragment = location.hash.slice(1);

  const css = document.createElement('style');
  css.textContent = R.CSS;
  document.head.appendChild(css);

  function status(text) { $('#status').textContent = text; }

  const fmtDate = ms => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  const isTime = v => typeof v === 'number' && isFinite(v) && v > 0;

  function show(model) {
    // Links can carry an expiry date (sealed inside the encrypted report).
    if (isTime(model.exp) && Date.now() > model.exp) {
      $('#report').innerHTML = '';
      $('#pass-form').hidden = true;
      $('#actions').hidden = true;
      status(`This report expired on ${fmtDate(model.exp)}. Ask the patient for a new link.`);
      return;
    }
    const line = document.createElement('p');
    line.className = 'shared-line';
    line.textContent = [isTime(model.shared) ? `Shared ${fmtDate(model.shared)}` : '',
      isTime(model.exp) ? `expires ${fmtDate(model.exp)}` : 'no expiry date'].filter(Boolean).join(' · ');
    $('#report').innerHTML = R.render(model);
    $('#report').prepend(line);
    $('#pass-form').hidden = true;
    $('#actions').hidden = false;
    status('');
  }

  function fail(err) {
    if (err && err.message === 'browser') status('This browser is too old to open the report. Try an up-to-date Chrome, Safari, Edge or Firefox.');
    else status('This link is incomplete or damaged. Ask for a new link.');
  }

  async function open(passcode) {
    const btn = $('#pass-form button');
    if (passcode) { btn.disabled = true; btn.textContent = 'Unlocking…'; }
    try {
      show(await R.decode(fragment, passcode));
    } catch (err) {
      if (err && err.message === 'passcode') {
        $('#pass-error').hidden = false;
        $('#pass').select();
        return;
      }
      $('#pass-form').hidden = true;
      fail(err);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Open report';
    }
  }

  $('#btn-print').addEventListener('click', () => window.print());

  if (!fragment) {
    status('This link is missing its report. Ask for a new link.');
  } else if (R.needsPasscode(fragment)) {
    status('');
    $('#pass-form').hidden = false;
    $('#pass').focus();
    $('#pass-form').addEventListener('submit', ev => {
      ev.preventDefault();
      $('#pass-error').hidden = true;
      open($('#pass').value.trim());
    });
  } else {
    open('');
  }
})();
