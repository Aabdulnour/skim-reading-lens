const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze,splitSentences,LIMIT}=require('../dist/core.js');
test('selected text and offsets are exact substrings, including negation and decimals',()=>{
const text='The cost is $15.50 per month. Do not launch unless the tests pass. Keep the caveat.';
const result=analyze(text,'caveat');const p=result.paragraphs[0];assert.equal(p.pick.text,'Do not launch unless the tests pass.');
for(const s of p.sentences)assert.equal(p.text.slice(s.start,s.end),s.text);
assert.ok(p.sentences.some(s=>s.text.includes('$15.50')));
});
test('goals select meaningfully different original sentences',()=>{const t='Use the basic plan for a small test. However, it does not include offline mode. The plan costs $15.50 per month.';assert.equal(analyze(t,'action').paragraphs[0].pick.text,'Use the basic plan for a small test.');assert.equal(analyze(t,'caveat').paragraphs[0].pick.text,'However, it does not include offline mode.');assert.equal(analyze(t,'evidence').paragraphs[0].pick.text,'The plan costs $15.50 per month.');});
test('focus words change selection without generating text',()=>{const t='The camera stays in the browser. The local server can enable Jev for sentence selection.';assert.match(analyze(t,'answer','camera browser').paragraphs[0].pick.text,/camera/);});
test('source markup remains literal input to the selector',()=>{const t='<script>alert(1)</script> is literal text. Never execute pasted content.';const r=analyze(t,'caveat');assert.ok(r.text.includes('<script>'));assert.ok(t.includes(r.paragraphs[0].pick.text));});
test('paragraphs stay in source order and blank input is safe',()=>{assert.equal(analyze(' \n ').paragraphs.length,0);const r=analyze('First paragraph.\n\nSecond paragraph.');assert.deepEqual(r.paragraphs.map(p=>p.text),['First paragraph.','Second paragraph.']);});
test('large input is bounded and has no invalid sentence offsets',()=>{const r=analyze(('A bounded sentence about the camera.\n\n').repeat(2000));assert.ok(r.text.length<=LIMIT);assert.ok(r.paragraphs.length<=80);for(const p of r.paragraphs)for(const s of p.sentences)assert.equal(p.text.slice(s.start,s.end),s.text);});
test('single sentence does not require an AI choice',()=>{const r=analyze('Keep the original wording.');assert.equal(r.paragraphs[0].sentences.length,1);assert.equal(r.paragraphs[0].pick.text,'Keep the original wording.');});
test('non-Latin text is retained without claiming language understanding',()=>{const t='هذا نص عربي. لا تحذف السياق.';const r=analyze(t);assert.equal(r.text,t);assert.ok(t.includes(r.paragraphs[0].pick.text));});

test('paragraph cap merges overflow without losing source content',()=>{const t=Array.from({length:100},(_,i)=>'Unique passage '+i+'.').join('\n\n');const r=analyze(t);assert.equal(r.paragraphs.length,80);assert.ok(r.paragraphs.at(-1).text.includes('Unique passage 99.'));});

test('a paragraph about a constructor still selects the requested caveat', () => {
  const caveat = 'However, you must keep the original value.';
  const text = 'The constructor accepts one optional argument. ' + caveat;
  const [paragraph] = analyze(text, 'caveat').paragraphs;
  assert.ok(paragraph.sentences.every(sentence => Number.isFinite(sentence.score)));
  assert.equal(paragraph.pick.text, caveat);
});

test('caveat selection preserves straight and curly apostrophes in contractions', () => {
  for (const contraction of ["can't", "can’t", "don't", "shouldn’t", "won’t"]) {
    const warning = `You ${contraction} recover a deleted document.`;
    const text = 'This guide describes the tools available for editing documents. ' + warning;
    const [paragraph] = analyze(text, 'caveat').paragraphs;
    assert.equal(paragraph.pick.text, warning);
    assert.equal(text.slice(paragraph.pick.start, paragraph.pick.end), warning);
  }
});

test('fallback segmentation preserves prices, domains, closing quotes and source offsets', t => {
  const original = Intl.Segmenter;
  t.after(() => { Intl.Segmenter = original; });
  Intl.Segmenter = undefined;
  const sentences = [
    'Access costs $15.50 per month.',
    'Visit example.com for the full offer.',
    'The sign reads “Stop!”',
    'The note asks "Ready?"',
    '“Wait!” she called.',
    'Terms apply'
  ];
  const text = sentences.join('  ');
  const parts = splitSentences(text);
  assert.deepEqual(parts.map(part => part.text), sentences);
  for (const part of parts) assert.equal(text.slice(part.start, part.end), part.text);
});

test('accented focus words match across Unicode forms and keep source offsets', () => {
  for (const [sourceForm, focusForm] of [['NFC', 'NFD'], ['NFD', 'NFC']]) {
    const expected = 'The café serves breakfast every single morning.'.normalize(sourceForm);
    const text = 'The cafe serves breakfast every single morning. ' + expected;
    const focus = 'CAFÉ'.normalize(focusForm);
    const {pick} = analyze(text, 'answer', focus).paragraphs[0];
    assert.equal(pick.text, expected);
    assert.equal(text.slice(pick.start, pick.end), expected);
  }
});

test('focus words match straight and curly apostrophes without changing the selected text', () => {
  for (const [source, focus] of [["children’s", "children's"], ["children's", "children’s"]]) {
    const expected = 'The ' + source + ' entrance opens at noon every day.';
    const text = 'The main entrance opens at noon every day. ' + expected;
    const {pick} = analyze(text, 'answer', focus).paragraphs[0];
    assert.equal(pick.text, expected);
    assert.equal(text.slice(pick.start, pick.end), expected);
  }
});

test('focus words match standard and non-breaking hyphens while preserving source text', () => {
  for (const hyphen of ['\u2010', '\u2011']) {
    const variant = 'Wi' + hyphen + 'Fi';
    for (const [source, focus] of [[variant, 'wi-fi'], ['Wi-Fi', variant]]) {
      const expected = 'The hotel offers ' + source + ' to all guests.';
      const text = 'The lounge serves breakfast every weekday morning. ' + expected;
      const result = analyze(text, 'answer', focus);
      const {pick} = result.paragraphs[0];
      assert.equal(pick.text, expected);
      assert.equal(text.slice(pick.start, pick.end), expected);
      assert.equal(result.wordCount, 14);
      assert.equal(result.focusWords, 7);
    }
  }
});

test('combining marks stay with their words in reader and focus counts', () => {
  for (const text of ['हिन्दी भाषा', 'Café-menu opens'.normalize('NFD')]) {
    const result = analyze(text);
    assert.equal(result.wordCount, 2);
    assert.equal(result.focusWords, 2);
    assert.equal(result.paragraphs[0].pick.text, text);
  }
});

test('evidence mode selects quantities written with Unicode decimal digits', () => {
  for (const quantity of ['24', '٢٤', '२४', '２４']) {
    const detail = 'The tank holds ' + quantity + ' liters.';
    const text = 'The tank sits on a shelf in the workshop. ' + detail;
    const {pick} = analyze(text, 'evidence').paragraphs[0];
    assert.equal(pick.text, detail);
    assert.ok(pick.tags.includes('Detail'));
    assert.equal(text.slice(pick.start, pick.end), detail);
  }
});

test('numbered list items keep separate paragraph references across digit scripts', () => {
  for (const [first, second] of [['1.', '2)'], ['١.', '٢)'], ['९.', '१०)']]) {
    const items = [
      first + ' Measure the shelf.',
      second + ' Cut the board to\n٢.٥ meters.'
    ];
    const result = analyze(items.join('\n'));
    assert.deepEqual(result.paragraphs.map(p => p.text), items);
  }
});

test('multiword cues tolerate varying spaces without changing source offsets', () => {
  for (const [goal, expected] of [
    ['caveat', 'Access works only\u00a0if approval arrives.'],
    ['caveat', 'There is no  guarantee of delivery.'],
    ['action', 'The next\tstep is a review.']
  ]) {
    const text = 'The team meets in the library every Monday. ' + expected;
    const {pick} = analyze(text, goal).paragraphs[0];
    assert.equal(pick.text, expected);
    assert.equal(text.slice(pick.start, pick.end), expected);
  }
});
