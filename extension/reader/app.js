(function(){
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const samples={
answer:{title:'“Is this actually worth building?”',source:'A VERY FAMILIAR KIND OF ANSWER',question:'Could eye tracking make long AI answers easier to skim?',text:`There are several interesting ways to approach the relationship between attention and information on the internet. Most people already scan long responses for a few useful ideas before deciding what deserves a closer look. Build a reading lens that highlights the useful sentence in the paragraph you are looking at.

The temptation is to make the entire page smarter, with summaries, rewritten explanations, and a constantly changing layout. That can introduce more work for the reader because the words keep moving just as they start to make sense. Keep the original text still and change only its emphasis.

Eye tracking makes the interaction feel different because your attention becomes an input. A regular webcam can estimate a region of the screen after calibration. But it is not reliable enough to assume you know the exact word someone is reading. If calibration is poor, let the reader use their pointer instead.

There are several ways to decide which sentence should stand out. A local scoring system can look for actions, numbers, and qualifications without sending the text anywhere. Jev could choose among the original sentences when a user explicitly enables the cloud option. Neither method can prove that a highlighted claim is true.

The most useful next step is a small test with real reading tasks, rather than another long feature list. Ask five people to find an answer in the same passage, with and without the lens, and check whether they understood the caveat. If the lens feels distracting or slows them down, that is a reason to change the interaction.`},
article:{title:'A better relationship with the wall of text',source:'A SHORT ORIGINAL ESSAY',question:null,text:`The internet has become exceptionally good at producing text. Every question can become an essay, every meeting can become a transcript, and every notification can lead to another page. The scarce resource is the reader's attention.

We do not approach every paragraph with the same intention. Sometimes we want a decision, sometimes a number, and sometimes the one condition that changes everything. Useful emphasis should respond to what the reader is looking for.

A conventional summary gives you a new document to read. It can be useful, but it also separates a statement from its surrounding explanation. A reading lens can leave the original document in place and make one sentence easier to notice.

This comes with a responsibility. A highlighted number can look authoritative even when the underlying claim has no evidence. A qualification that begins with “unless” may matter more than the sentence that sounds most confident. Emphasis is a reading aid, not a credibility signal.

The goal is not to make people read every sentence faster. It is to help them choose where to slow down. Test whether readers answer questions more accurately and remember the limitations before claiming that a lens improves comprehension.`}
};
let sample='answer',custom=null,goal='answer',topic='',model=null,active=0,mode='pointer',paused=false,lens=true,pins=[],visits=[],candidate=-1,focusTimer=null,demoTimer=null,demoTick=0,cloudConfigured=false,cloudEnabled=false,requestGeneration=0,rankController=null,toastTimer=null,lastGazeAt=0,smoothPoint=null;
const extension=location.protocol==='chrome-extension:';
function toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,4200);}
function source(){return sample==='own'?custom:samples[sample];}
function render(reset=true){
clearCandidate();
const data=source();if(!data)return;
if(rankController)rankController.abort();requestGeneration++;
model=SkimCore.analyze(data.text,goal,topic);if(reset){active=0;visits=model.paragraphs.map(()=>0);pins=[];renderPins();}
active=Math.min(active,Math.max(0,model.paragraphs.length-1));
$('#document-title').textContent=data.title;$('#document-source').textContent=data.source;
$('#document-intro').hidden=!data.question;if(data.question)$('#document-intro p').textContent=data.question;
$('#sample-label').textContent=sample==='own'?'YOUR TEXT':'DEMO TEXT';$('#document-icon').textContent=sample==='article'?'¶':sample==='own'?'↳':'✳';
$$('.reader-tab').forEach(el=>{const on=el.dataset.sample===sample;el.classList.toggle('active',on);el.setAttribute('aria-selected',String(on));});
const container=$('#reader');container.replaceChildren();
model.paragraphs.forEach((p,i)=>{const block=document.createElement('section');block.className='paragraph';block.dataset.index=i;block.tabIndex=0;block.setAttribute('aria-label','Focus paragraph '+(i+1));
const num=document.createElement('span');num.className='paragraph-number';num.textContent=String(i+1).padStart(2,'0');num.setAttribute('aria-hidden','true');block.append(num);
const text=document.createElement('p');text.className='paragraph-text';let cursor=0;p.sentences.forEach(s=>{if(s.start>cursor)text.append(document.createTextNode(p.text.slice(cursor,s.start)));const span=document.createElement('span');span.className='sentence'+(s.id===p.pick.id?' picked':'');span.dataset.sentence=s.id;span.textContent=s.text;text.append(span);cursor=s.end;});if(cursor<p.text.length)text.append(document.createTextNode(p.text.slice(cursor)));block.append(text);container.append(block);
block.addEventListener('pointerenter',()=>{if(mode==='pointer'&&!paused)queueFocus(i,200);});block.addEventListener('pointerleave',()=>{if(mode==='pointer')clearCandidate();});
block.addEventListener('focus', () => {
  if (paused || mode === 'demo') return;
  if (i === active) clearCandidate();
  else setActive(i);
});
block.addEventListener('click', () => {
  if (mode !== 'pointer' || paused) return;
  // Focus or hover may already have counted this visit.
  if (i === active && visits[i] > 0) clearCandidate();
  else setActive(i);
});
});
$('#word-count').textContent=model.wordCount+' words · '+model.paragraphs.length+' paragraphs';
renderMap();setActive(active,false);setLens(lens);
}
function renderMap(){const map=$('#attention-map');map.replaceChildren();model.paragraphs.forEach((p,i)=>{const b=document.createElement('button');b.className='map-bar';b.setAttribute('aria-label','Focus paragraph '+(i+1));b.dataset.index=i;b.addEventListener('click',()=>{if(!paused){setActive(i);$$('.paragraph')[i].scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}});map.append(b);});}
function updateMap() {
  const max = Math.max(1, ...visits);
  $$('.map-bar').forEach((b, i) => {
    const current = i === active;
    b.classList.toggle('active', current);
    b.setAttribute('aria-current', String(current));
    b.classList.toggle('visited', (visits[i] || 0) > 0);
    b.style.height = (18 + (visits[i] || 0) / max * 38 + (current ? 8 : 0)) + 'px';
  });
  $('#region-label').textContent = 'Paragraph ' + String(active + 1).padStart(2, '0');
  $('#dwell-label').textContent = paused ? 'paused' : mode === 'demo' ? 'scripted' : 'focused';
}
function setActive(i,count=true){
  if(!model?.paragraphs[i])return;
  // A pending hover must not overwrite a newer paragraph selection.
  clearCandidate();
  const changed=i!==active;
  active=i;
  if(count)visits[i]=(visits[i]||0)+1;
  $$('.paragraph').forEach((el,j)=>{el.classList.toggle('active',j===i);el.setAttribute('aria-current',j===i?'true':'false');});
  updateMap();
  updateCard();
  if(cloudEnabled&&(changed||count))requestJev();
}
function isPinned(paragraph, text) {
  return pins.some(pin => pin.paragraph === paragraph && pin.text === text);
}
function updateCard(){const p=model?.paragraphs[active];if(!p)return;$('#picked-quote').textContent=p.pick?.text||'';$('#picked-tags').replaceChildren();for(const tag of p.pick?.tags||[]){const el=document.createElement('span');el.className='tag';el.textContent=tag;$('#picked-tags').append(el);}$('#selection-reason').textContent=p.pick?.reason||'';$('#pin-button').textContent=isPinned(active, p.pick?.text)?'✓ Sentence pinned':'⌑ Pin this sentence';}
function clearCandidate(){clearTimeout(focusTimer);focusTimer=null;candidate=-1;}
function queueFocus(i,delay){if(i===active){clearCandidate();return;}if(candidate===i)return;clearCandidate();candidate=i;focusTimer=setTimeout(()=>{if(!paused&&candidate===i)setActive(i);},delay);}
function setLens(on){lens=on;$('#lens-toggle').checked=on;$('#reader').classList.toggle('lens-on',on);$('#lens-state').textContent=paused?'ATTENTION PAUSED':on?'LENS IS ON':'ORIGINAL VIEW';}
function setMode(next){mode=next;$('#pointer-button').classList.toggle('active',next==='pointer');$('#pointer-button').setAttribute('aria-pressed',String(next==='pointer'));$('#camera-button').classList.toggle('active',next==='gaze');$('#camera-button').setAttribute('aria-pressed',String(next==='gaze'));
const labels={pointer:'Pointer mode',gaze:'Webcam gaze',demo:'Scripted demo'};$('#input-status').replaceChildren();const dot=document.createElement('span');dot.className='status-dot';$('#input-status').append(dot,document.createTextNode(paused?'Attention paused':labels[next]));
$('#mode-note').textContent=next==='gaze'?'Webcam estimates a region. Keep your head steady. Pause or recalibrate if it drifts.':next==='demo'?'A scripted tour of the interaction. This is simulated attention, not live eye tracking.':'Move over a paragraph and linger. The lens follows your pointer, not your eyes.';
$('#footer-status').textContent=(next==='gaze'?'Webcam gaze':next==='demo'?'Simulated attention':'Pointer input')+' · '+(cloudEnabled?'Jev enabled':'local decisions')+' · no recording';
if(next!=='gaze'){smoothPoint=null;$('#gaze-dot').hidden=next!=='demo';}updateMap();}
function pause(on){paused=on;clearCandidate();if(on){stopDemo();if(mode==='gaze'){gaze?.stop();setMode('pointer');toast('Camera stopped. Choose Webcam gaze to start again.');}$('#gaze-dot').hidden=true;if(rankController)rankController.abort();requestGeneration++;}document.body.classList.toggle('paused',on);$('#pause-button').textContent=on?'▷ Resume attention':'Ⅱ Pause attention';setLens(lens);setMode(mode);}
function stopDemo(resetMode=true){const wasDemo=mode==='demo';clearInterval(demoTimer);demoTimer=null;$('#demo-button').innerHTML='<span>▷</span> Play the 20-second demo';if(wasDemo&&resetMode){$('#gaze-dot').hidden=true;setMode('pointer');setLens(true);}}
function moveDot(x,y){const dot=$('#gaze-dot');dot.hidden=false;dot.style.left=x+'px';dot.style.top=y+'px';}
function playDemo(){if(mode==='demo'){stopDemo();return;}gaze?.stop();pause(false);stopDemo();cloudEnabled=false;$('#cloud-toggle').checked=false;sample='answer';goal='answer';topic='';$('#topic').value='';updateGoals();render();setMode('demo');setLens(false);$('#demo-button').innerHTML='<span>□</span> Stop the demo';demoTick=0;$('#mode-note').textContent='Scripted demo · first, the original response. Watch the same text get easier to scan.';$('.studio').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
function step(){demoTick++;if(demoTick===3){setLens(true);$('#mode-note').textContent='Scripted demo · the page stays still. Only the emphasis follows the simulated attention.';}
if(demoTick>=3){const idx=Math.min(model.paragraphs.length-1,Math.floor((demoTick-3)/3.4));if(idx!==active||demoTick===3){setActive(idx);$$('.paragraph')[idx].scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}const rect=$$('.paragraph')[idx].getBoundingClientRect();moveDot(rect.left+Math.min(rect.width*.6,280),rect.top+rect.height*.45);}
if(demoTick>=20){stopDemo();setLens(true);toast('That was simulated attention. Try your pointer, or calibrate your webcam.');}}
demoTimer=setInterval(step,1000);}
let gaze=null;
if(window.SkimGaze){gaze=SkimGaze.create({onPoint(point){if(mode!=='gaze'||paused)return;lastGazeAt=performance.now();if(!Number.isFinite(point.x)||!Number.isFinite(point.y))return;smoothPoint=smoothPoint?{x:smoothPoint.x*.72+point.x*.28,y:smoothPoint.y*.72+point.y*.28}:point;const{x,y}=smoothPoint;moveDot(x,y);const regions=$$('.paragraph');let next=-1;regions.forEach((el,i)=>{const r=el.getBoundingClientRect();if(x>=r.left-20&&x<=r.right+20&&y>=r.top&&y<=r.bottom)next=i;});if(next>=0)queueFocus(next,650);else clearCandidate();},onStatus(status){const state=status.state;$('#camera-button').disabled=['loading','starting'].includes(state);if(state==='tracking'||state==='ready'){pause(false);setMode('gaze');$('#mode-note').textContent='Calibration passed'+(Number.isFinite(status.errorPx)?' · median error '+Math.round(status.errorPx)+' px':'')+'. Regional estimates only. Recalibrate if you move.';lastGazeAt=performance.now();}else if(['error','failed','unavailable'].includes(state)){clearCandidate();$('#gaze-dot').hidden=true;setMode('pointer');toast(status.message||'Eye tracking unavailable. Pointer mode is ready.');}else if(['stopped','off'].includes(state)&&mode==='gaze'){setMode('pointer');$('#gaze-dot').hidden=true;}else if(status.message)$('#mode-note').textContent=status.message;}});}
setInterval(()=>{if(mode==='gaze'&&performance.now()-lastGazeAt>900){clearCandidate();$('#gaze-dot').hidden=true;$('#dwell-label').textContent='signal lost';}},450);
$('#camera-button').addEventListener('click',async()=>{if(extension){try{await chrome.tabs.create({url:'https://skim-attention-lab-anthony.aabdulnour01.chatgpt.site/lab.html'});}catch{toast('Open the webcam lab from the Skim popup. Your text is not transferred.');}return;}stopDemo();pause(false);if(!gaze){toast('Eye tracking did not load. Pointer mode is ready.');return;}try{await gaze.start();}catch{gaze.stop();setMode('pointer');toast('Camera unavailable. Your text is still usable in pointer mode.');}});
$('#pointer-button').addEventListener('click',()=>{gaze?.stop();stopDemo();pause(false);setMode('pointer');});
$('#demo-button').addEventListener('click',playDemo);$('#pause-button').addEventListener('click',()=>pause(!paused));$('#lens-toggle').addEventListener('change',e=>setLens(e.target.checked));
function updateGoals(){$$('.goal').forEach(el=>{const on=el.dataset.goal===goal;el.classList.toggle('active',on);el.setAttribute('aria-pressed',String(on));});}
$$('.goal').forEach(el=>el.addEventListener('click',()=>{goal=el.dataset.goal;updateGoals();render(false);if(cloudEnabled)requestJev();}));
let searchTimer;$('#topic').addEventListener('input',e=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{topic=e.target.value;render(false);if(cloudEnabled)requestJev();},250);});
$$('.reader-tab').forEach(el => el.addEventListener('click', () => {
  const next = el.dataset.sample;
  if (next === 'own') { openPaste(); return; }
  stopDemo();
  if (next === sample) return;
  sample = next;
  render();
}));
function openPaste(){stopDemo();gaze?.stop();clearCandidate();$('#paste-title').value=custom?.title||'';$('#paste-text').value=custom?.text||'';$('#paste-count').textContent=$('#paste-text').value.length.toLocaleString()+' / 24,000 characters';$('#paste-dialog').showModal();}
$('#paste-text').addEventListener('input',e=>$('#paste-count').textContent=e.target.value.length.toLocaleString()+' / 24,000 characters');
$('#paste-form').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#paste-text').value.trim();
  if (!text) {
    $('#paste-text').focus();
    return;
  }
  const documentChanged = sample !== 'own' || model?.text !== text;
  custom = {title: $('#paste-title').value.trim() || 'Your text, a little easier to scan', source: 'YOUR TEXT · LOCAL TO THIS TAB', question: null, text};
  sample = 'own';
  cloudEnabled = false;
  $('#cloud-toggle').checked = false;
  $('#paste-dialog').close();
  pause(false);
  setMode('pointer');
  render(documentChanged);
  toast('Your text is ready. Change the goal to change what stands out.');
});
$$('.dialog-close').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));$('.info-done').addEventListener('click',()=>$('#info-dialog').close());$$('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
$('#pin-button').addEventListener('click',()=>{const s=model?.paragraphs[active]?.pick;if(!s)return;if(isPinned(active, s.text)){toast('That sentence is already pinned.');return;}if(pins.length>=5){toast('Five pins is the limit. Remove one to add another.');return;}pins.push({text:s.text,paragraph:active});renderPins();updateCard();});
function renderPins(){const list=$('#pinned-list');list.replaceChildren();pins.forEach((p,i)=>{const el=document.createElement('div');el.className='pinned-item';el.textContent=p.text;const b=document.createElement('button');b.textContent='×';b.setAttribute('aria-label','Remove pinned sentence '+(i+1));b.addEventListener('click',()=>{pins.splice(i,1);renderPins();updateCard();(list.querySelectorAll('button')[Math.min(i,pins.length-1)]||$('#pin-button')).focus();});el.append(b);list.append(el);});$('#pin-count').textContent=pins.length+' / 5';$('#pins-empty').hidden=pins.length>0;$('#copy-pins').disabled=!pins.length;$('#download-pins').disabled=!pins.length;}
function pinnedText(){
  const title=source()?.title||'Reading notes';
  return title+'\nPinned with Skim Reading Lens\n\n'+pins.map((pin,i)=>
    (i+1)+'. [Paragraph '+(pin.paragraph+1)+']\n'+pin.text
  ).join('\n\n')+'\n\nExact source sentences. Read their original context; highlighting does not verify a claim.\n';
}
$('#copy-pins').addEventListener('click', async () => {
  if (!pins.length) return;
  // Switching documents replaces the list. Edits change its contents in place.
  const originalPins = pins;
  const text = pinnedText();
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(text);
  } catch {
    if (pins === originalPins && pins.length) {
      toast('Clipboard access was unavailable. Choose Download .txt to keep your pins.');
    }
    return;
  }
  if (pins !== originalPins || !pins.length) return;
  toast(text === pinnedText()
    ? 'Pinned sentences copied with the title and paragraph numbers.'
    : 'Copied an earlier version. Copy again to include your latest changes.');
});
$('#download-pins').addEventListener('click',()=>{
  if(!pins.length)return;
  let url;
  try{
    const blob=new Blob([pinnedText()],{type:'text/plain;charset=utf-8'});
    url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;link.download='skim-pinned-sentences.txt';
    document.body.append(link);link.click();link.remove();
    toast('Download requested. Your pins were not uploaded.');
  }catch{
    toast('The download could not start. Try Copy pins instead.');
  }finally{
    if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
});
$('#reset-button').addEventListener('click', () => {
  visits = model.paragraphs.map(() => 0);
  setActive(0, false);
  toast('Attention trail reset.');
});
document.addEventListener('keydown',e=>{if(e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,textarea,select,dialog,button,a,[contenteditable="true"]'))return;if(e.code==='Space'){e.preventDefault();if(!e.repeat)pause(!paused);}if(['ArrowLeft','ArrowRight'].includes(e.key)&&!paused){e.preventDefault();stopDemo();const delta=e.key==='ArrowRight'?1:-1;setActive((active+delta+model.paragraphs.length)%model.paragraphs.length);$$('.paragraph')[active].focus({preventScroll:true});$$('.paragraph')[active].scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}});
function info(kind){if(mode==='demo')stopDemo();const privacy=kind==='privacy';$('#info-title').textContent=privacy?'Small footprint. Clear limits.':'Your attention, with a little help.';$('#info-body').innerHTML=privacy?`<div class="info-grid"><div class="info-item"><strong>Your text</strong><p>Local mode processes text in this tab. It is not uploaded, saved to an account, or sent to an AI service. Pins disappear when you switch text or reload. You can deliberately copy or download them to keep a local note. Hosting access logs may still record a normal page visit.</p></div><div class="info-item"><strong>Your camera</strong><p>Camera access is optional. After you consent, the browser loads a pinned copy of WebGazer and its face model assets from this website. The website host receives ordinary asset requests. Camera frames and gaze coordinates are processed in your browser, with no recording or gaze export by Skim. Stop or switch to Pointer to release the camera.</p></div><div class="info-item"><strong>What the lens cannot tell you</strong><p>It does not know what you understand, prove that a claim is true, or reliably locate an exact word. A calibration score is a short sample, not an ongoing accuracy guarantee.</p></div><div class="info-item"><strong>Optional Jev</strong><p>The downloadable local server supports Jev when you provide your own server-side API key. Enabling it sends the current paragraph, goal, and focus words to TypeSafe. No webcam frames are sent. The hosted demo uses local selection.</p></div></div>`:`<div class="info-grid"><div class="info-item"><strong>1. Point, look, or use your keyboard</strong><p>Pointer mode is ready immediately. Webcam mode is an experiment: calibrate, pass an independent accuracy check, and keep your head steady. Arrow keys move through paragraphs.</p></div><div class="info-item"><strong>2. Tell the lens what matters</strong><p>Choose the answer, next steps, a catch, or key details. Add a focus word if you are hunting for something specific. Sentence selection changes with that goal.</p></div><div class="info-item"><strong>3. Keep the original context</strong><p>The lens emphasizes one exact sentence in the active paragraph. It never rewrites the source or moves the words. Pin up to five sentences or turn off emphasis to compare.</p></div><p class="measure-note">The demo tour uses simulated attention. The webcam path uses real estimates, but human accuracy has not been validated for your camera. No speed or comprehension improvement is claimed.</p></div>`;$('#info-dialog').showModal();}
$('#how-button').addEventListener('click',()=>info('how'));$('#privacy-button').addEventListener('click',()=>info('privacy'));
async function detectServer(){if(extension||!['localhost','127.0.0.1','[::1]'].includes(location.hostname))return;try{const r=await fetch('/api/status',{signal:AbortSignal.timeout(2000)});const data=await r.json();cloudConfigured=data.configured===true;if(cloudConfigured){$('#cloud-row').hidden=false;$('#engine-note').textContent='Local by default. Jev sends the focused paragraph and reading goal to TypeSafe when enabled.';}}catch{/* The static demo stays fully local. */}}
$('#cloud-toggle').addEventListener('change',e=>{cloudEnabled=e.target.checked;if(rankController)rankController.abort();requestGeneration++;if(cloudEnabled){toast('Jev enabled: the focused paragraph and goal will be sent to TypeSafe.');requestJev();}else{render(false);toast('Back to local sentence scoring.');}setMode(mode);});
async function requestJev(){if(!cloudConfigured||!cloudEnabled||paused)return;const p=model.paragraphs[active];if(!p||p.sentences.length<2)return;if(rankController)rankController.abort();rankController=new AbortController();const gen=++requestGeneration;const originalIndex=active;$('#selection-reason').textContent='Asking Jev to choose an original sentence…';try{const r=await fetch('/api/rank',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paragraphId:p.id,goal,topic,candidates:p.sentences.map(s=>({id:s.id,text:s.text}))}),signal:rankController.signal});const data=await r.json();if(!r.ok)throw Error(data.error||'Provider unavailable');if(gen!==requestGeneration||originalIndex!==active||!cloudEnabled)return;const found=p.sentences.find(s=>s.id===data.sentenceId);if(data.provider!=='jev'||!found)throw Error('Invalid selection');p.pick={...found,reason:'Jev selected this exact sentence. This is relevance, not factual verification.'};$$('.paragraph')[active].querySelectorAll('.sentence').forEach(el=>el.classList.toggle('picked',el.dataset.sentence===found.id));updateCard();}catch(e){if(e.name==='AbortError'||gen!==requestGeneration)return;$('#selection-reason').textContent='Jev unavailable or rate limited. Showing the local selection.';}}
async function importFromExtension() {
  if (!extension) return;
  const key = new URLSearchParams(location.hash.slice(1)).get('import');
  if (!key || !/^skim-import-[a-zA-Z0-9-]{1,100}$/.test(key)) return;
  const retry = 'Page import failed. Open Skim on the original page and try again.';
  try {
    const data = (await chrome.storage.session.get(key))[key];
    await chrome.storage.session.remove(key);
    history.replaceState(null, '', location.pathname);
    const text = typeof data?.text === 'string' ? data.text.slice(0, 24000) : '';
    if (!text.trim()) {
      toast(retry);
      return;
    }
    custom = {
      title: typeof data.title === 'string' ? data.title.slice(0, 100) : 'Imported page',
      source: 'IMPORTED FROM YOUR TAB · LOCAL COPY', question: null, text
    };
    sample = 'own';
    render();
    toast('Page imported. The original page is unchanged.');
  } catch {
    toast(retry);
  }
}
window.addEventListener('pagehide',()=>{gaze?.stop();stopDemo(false);rankController?.abort();});document.addEventListener('visibilitychange',()=>{if(document.hidden){if(mode==='gaze'){gaze?.stop();setMode('pointer');toast('Camera stopped while this tab was hidden.');}stopDemo();clearCandidate();}});window.addEventListener('resize',()=>{if(mode==='gaze'){gaze?.stop();setMode('pointer');toast('Window changed. Recalibrate before using gaze again.');}});
render();detectServer();importFromExtension();
if(extension){$('#camera-button small').textContent='Open separate lab';$('#engine-note').textContent='Local sentence scoring. No network requests from this reader.';$$('a[href^="downloads/"]').forEach(a=>{a.href='https://skim-attention-lab-anthony.aabdulnour01.chatgpt.site/'+a.getAttribute('href');a.target='_blank';a.rel='noopener noreferrer';});const link=$('.pill-link');link.href='https://skim-attention-lab-anthony.aabdulnour01.chatgpt.site/lab.html';link.textContent='Open webcam lab ↗';link.target='_blank';link.rel='noopener noreferrer';}
})();
