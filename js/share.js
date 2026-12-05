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

  function show(model) {
    $('#report').innerHTML = R.render(model);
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
