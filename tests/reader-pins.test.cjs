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

test('pinning repeated text keeps each paragraph reference exactly once', () => {
  const controls = new Map();
  function control(selector) {
    if (!controls.has(selector)) controls.set(selector, new Element());
    return controls.get(selector);
  }
  const document = Object.assign(new EventTarget(), {
    body: new Element(),
    querySelector: control,
    querySelectorAll(selector) {
      if (selector === '.paragraph') return control('#reader').children;
      if (selector === '.map-bar') return control('#attention-map').children;
      return [];
    },
    createElement: () => new Element(),
    createTextNode: text => text
  });
  let copied = '';
  const script = fs.readFileSync(path.join(__dirname, '../dist/app.js'), 'utf8');
  vm.runInNewContext(script, {
    document, SkimCore, window: new EventTarget(),
    location: {protocol: 'https:', hostname: 'example.test'},
    navigator: {clipboard: {writeText(text) { copied = text; }}},
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}
  });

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
  assert.ok(copied.includes('1. [Paragraph 1]\n' + sentence + '\n\n2. [Paragraph 2]\n' + sentence));
});
