const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SkimCore = require('../dist/core.js');

// Run the reader's event handlers with local DOM and clipboard fixtures.
class Element extends EventTarget {
  children = [];
  dataset = {};
  style = {};
  value = '';
  classList = {toggle() {}};
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  close() {}
}

function setupReader() {
  const controls = new Map();
  function control(selector) {
    if (!controls.has(selector)) controls.set(selector, new Element());
    return controls.get(selector);
  }
  const tabs = ['answer', 'article', 'own'].map(sample => {
    const tab = control('#tab-' + sample);
    tab.dataset.sample = sample;
    return tab;
  });
  const document = Object.assign(new EventTarget(), {
    body: new Element(),
    querySelector: control,
    querySelectorAll(selector) {
      if (selector === '.reader-tab') return tabs;
      if (selector === '.paragraph') return control('#reader').children;
      if (selector === '.map-bar') return control('#attention-map').children;
      return [];
    },
    createElement: () => new Element(),
    createTextNode: text => text
  });
  const timers = new Map();
  let nextTimer = 0;
  function flushTimers() {
    for (const id of [...timers.keys()]) {
      const callback = timers.get(id);
      timers.delete(id);
      callback?.();
    }
  }
  let copied = '';
  const script = fs.readFileSync(path.join(__dirname, '../dist/app.js'), 'utf8');
  vm.runInNewContext(script, {
    document, SkimCore, window: new EventTarget(), matchMedia: () => ({matches: false}),
    location: {protocol: 'https:', hostname: 'example.test'},
    navigator: {clipboard: {writeText(text) { copied = text; }}},
    setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
    setInterval() {}, clearInterval() {}
  });

  return {control, document, flushTimers, clipboardText: () => copied};
}

test('pinning repeated text keeps each paragraph reference exactly once', () => {
  const {control, document, clipboardText} = setupReader();
  const sentence = 'Check the tide before leaving.';
  control('#paste-text').value = sentence + '\n\n' + sentence;
  control('#paste-form').dispatchEvent(new Event('submit'));
  const pin = control('#pin-button');
  pin.dispatchEvent(new Event('click'));
  document.querySelectorAll('.paragraph')[1].dispatchEvent(new Event('focus'));
  assert.match(pin.textContent, /Pin this sentence/);
  pin.dispatchEvent(new Event('click'));
  pin.dispatchEvent(new Event('click'));
  assert.equal(control('#pin-count').textContent, '2 / 5');
  control('#copy-pins').dispatchEvent(new Event('click'));
  assert.ok(clipboardText().includes('1. [Paragraph 1]\n' + sentence + '\n\n2. [Paragraph 2]\n' + sentence));
});

test('reselecting a sample keeps pins and reading position until the text changes', () => {
  const {control, document, clipboardText} = setupReader();
  for (const sample of ['answer', 'article']) {
    document.querySelectorAll('.paragraph')[1].dispatchEvent(new Event('focus'));
    const quote = control('#picked-quote').textContent;
    control('#pin-button').dispatchEvent(new Event('click'));

    control('#tab-' + sample).dispatchEvent(new Event('click'));
    assert.equal(control('#pin-count').textContent, '1 / 5');
    assert.equal(document.querySelectorAll('.paragraph')[1]['aria-current'], 'true');
    control('#copy-pins').dispatchEvent(new Event('click'));
    assert.ok(clipboardText().includes('[Paragraph 2]\n' + quote));

    const other = sample === 'answer' ? 'article' : 'answer';
    control('#tab-' + other).dispatchEvent(new Event('click'));
    assert.equal(control('#pin-count').textContent, '0 / 5');
    assert.equal(control('#copy-pins').disabled, true);
    assert.equal(document.querySelectorAll('.paragraph')[0]['aria-current'], 'true');
  }
});

test('renaming pasted text keeps its pins and replacing the text clears them', () => {
  const {control, clipboardText} = setupReader();
  const form = control('#paste-form');
  const sentence = 'Bring a spare lantern.';
  control('#paste-text').value = sentence;
  form.dispatchEvent(new Event('submit'));
  control('#pin-button').dispatchEvent(new Event('click'));

  control('#paste-title').value = 'Packing notes';
  form.dispatchEvent(new Event('submit'));
  assert.equal(control('#pin-count').textContent, '1 / 5');
  control('#copy-pins').dispatchEvent(new Event('click'));
  assert.ok(clipboardText().startsWith('Packing notes\nPinned with Skim Reading Lens\n\n1. [Paragraph 1]\n' + sentence));

  control('#paste-text').value = 'Check the map before leaving.';
  form.dispatchEvent(new Event('submit'));
  assert.equal(control('#pin-count').textContent, '0 / 5');
  assert.equal(control('#copy-pins').disabled, true);
});

test('an earlier hover cannot override keyboard focus or change which sentence is pinned', () => {
  const {control, document, flushTimers, clipboardText} = setupReader();
  control('#paste-text').value = 'Start here.\n\nFollow the path.\n\nCross the bridge.';
  control('#paste-form').dispatchEvent(new Event('submit'));
  const [start, path, bridge] = document.querySelectorAll('.paragraph');

  bridge.dispatchEvent(new Event('pointerenter'));
  start.dispatchEvent(new Event('focus'));
  flushTimers();
  assert.equal(start['aria-current'], 'true');

  bridge.dispatchEvent(new Event('pointerleave'));
  bridge.dispatchEvent(new Event('pointerenter'));
  path.dispatchEvent(new Event('focus'));
  flushTimers();
  assert.equal(control('#picked-quote').textContent, 'Follow the path.');
  assert.equal(path['aria-current'], 'true');
  control('#pin-button').dispatchEvent(new Event('click'));
  control('#copy-pins').dispatchEvent(new Event('click'));
  assert.ok(clipboardText().includes('[Paragraph 2]\nFollow the path.'));

  bridge.dispatchEvent(new Event('pointerleave'));
  bridge.dispatchEvent(new Event('pointerenter'));
  flushTimers();
  assert.equal(control('#picked-quote').textContent, 'Cross the bridge.');
});

test('holding Space toggles attention once per physical press', () => {
  const {control, document} = setupReader();
  const paragraph = document.querySelectorAll('.paragraph')[0];
  paragraph.closest = () => null;
  function pressSpace(repeat) {
    const event = Object.assign(new Event('keydown', {cancelable: true}), {code: 'Space', key: ' ', repeat});
    Object.defineProperty(event, 'target', {value: paragraph});
    document.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  }

  const pause = control('#pause-button');
  pressSpace(false);
  assert.match(pause.textContent, /Resume/);
  pressSpace(true);
  assert.match(pause.textContent, /Resume/);
  pressSpace(false);
  assert.match(pause.textContent, /Pause/);
  pressSpace(true);
  assert.match(pause.textContent, /Pause/);
});

test('Shift leaves selection and scrolling to the browser while plain arrows move focus', () => {
  const {control, document} = setupReader();
  const paragraphs = document.querySelectorAll('.paragraph');
  let focused = paragraphs[0];
  for (const paragraph of paragraphs) {
    paragraph.closest = () => null;
    paragraph.focus = () => { focused = paragraph; };
    paragraph.scrollIntoView = () => {};
  }
  function press(code, shiftKey) {
    const event = Object.assign(new Event('keydown', {cancelable: true}), {
      code, key: code === 'Space' ? ' ' : code, shiftKey
    });
    Object.defineProperty(event, 'target', {value: focused});
    document.dispatchEvent(event);
    return event.defaultPrevented;
  }

  for (const code of ['ArrowRight', 'ArrowLeft', 'Space']) {
    assert.equal(press(code, true), false, 'Shift+' + code);
    assert.equal(focused, paragraphs[0]);
    assert.equal(paragraphs[0]['aria-current'], 'true');
  }
  assert.equal(control('#dwell-label').textContent, 'focused');
  assert.equal(press('ArrowRight', false), true);
  assert.equal(focused, paragraphs[1]);
  assert.equal(press('ArrowLeft', false), true);
  assert.equal(focused, paragraphs[0]);
});
