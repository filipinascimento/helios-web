import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const [beforeFile,afterFile]=process.argv.slice(2);
if(!afterFile)throw Error('Usage: node benchmark-svg-metadata.mjs BASELINE_RENDERER CANDIDATE_RENDERER');
const {SvgLabelRenderer:Before}=await import(pathToFileURL(path.resolve(beforeFile)));
const {SvgLabelRenderer:After}=await import(pathToFileURL(path.resolve(afterFile)));
class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.attributes = new Map();
    this.attributeWrites = new Map();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.datasetWrites = 0;
    this.dataset = new Proxy({}, { set: (target, key, value) => {
      this.datasetWrites++; target[key] = value; return true;
    } });
    this.replaceChildrenCalls = 0;
    this.textContent = '';
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    this.attributeWrites.set(name, (this.attributeWrites.get(name) ?? 0) + 1);
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(child) {
    child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...children) {
    this.replaceChildrenCalls += 1;
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    for (const child of children) this.appendChild(child);
  }

  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }
}

function createFakeDocument() {
  return {
    createElementNS(_namespace, tagName) {
      return new FakeElement(tagName);
    },
    createElement(tagName) {
      const element = new FakeElement(tagName);
      if (tagName === 'canvas') element.getContext = () => null;
      return element;
    },
  };
}

function entry(overrides = {}) {
  return {
    identityEpoch: 1,
    id: 7,
    state: 'visible',
    x: 100,
    y: 50,
    opacity: 1,
    fontSizePx: 12,
    lineHeightPx: 15,
    widthPx: 80,
    heightPx: 15,
    lines: ['Tracked label'],
    ...overrides,
  };
}


globalThis.document=createFakeDocument();
const before=new Before(new FakeElement('svg')),after=new After(new FakeElement('svg'));
const snapshot=node=>({tag:node.tagName,attributes:[...node.attributes].sort(([a],[b])=>a.localeCompare(b)),
  dataset:{...node.dataset},style:{...node.style},text:node.textContent,children:node.children.map(snapshot)});
let seed=441002;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
for(let frame=0;frame<400;frame++){
  const config={fontFamily:frame%7?'Arial':'serif',fill:frame%3?'#fff':'#f00',outlineWidth:frame%4,fontSizeScale:1};
  const entries=Array.from({length:30+frame%91},(_,id)=>entry({id: id+Math.floor(frame/9),identityEpoch:Math.floor(frame/77),
    anchorX:frame+id*3,anchorY:frame-id*4,x:frame+id*3+20,y:frame-id*4-10,
    offset:{x:20,y:-10},opacity:random(),lines:frame%5?['Label '+id]:['First','second'],
    labelStyle:frame%4===0?{fontFamily:'serif',fontWeight:'bold',fill:'#f00',outlineWidth:3}:null}));
  const diagnostics={tickNow:frame*16.7,targetCount:120,displayedCount:entries.length,
    targetCoverage:random(),occupancy:random(),requestId:frame%9,layoutActive:frame%4===0,
    staleDropReason:frame%3?'':'motion',failureReason:frame%11?'':'test',transitionWakeAt:frame%6?null:frame+120};
  for(const renderer of [before,after]){renderer.render(entries,config);renderer.setDiagnostics(diagnostics);}
  assert.deepEqual(snapshot(after.group),snapshot(before.group),`exact DOM metadata and style frame ${frame}`);
}
for(const renderer of [before,after]){renderer.clear();renderer.render([entry({anchorX:100,anchorY:50,offset:{x:2,y:3}})]);renderer.setDiagnostics({tickNow:0});}
const writes=renderer=>({attributes:[...renderer.group.children[0].attributeWrites.values()].reduce((a,b)=>a+b,0),diagnostics:renderer.group.datasetWrites});
const starts={before:writes(before),after:writes(after)};
for(let i=1;i<=120;i++)for(const renderer of [before,after]){
  renderer.render([entry({anchorX:100+i,anchorY:50+i,x:102+i,y:53+i,offset:{x:2,y:3}})]);
  renderer.setDiagnostics({tickNow:i});
}
assert.deepEqual(snapshot(after.group),snapshot(before.group));
const counts={};for(const [side,renderer]of [['before',before],['after',after]]){
  const end=writes(renderer);counts[side]={attributes:end.attributes-starts[side].attributes,diagnostics:end.diagnostics-starts[side].diagnostics};
}
assert.equal(counts.after.diagnostics,120);assert.equal(counts.before.diagnostics,4320);
assert(counts.after.attributes<counts.before.attributes);
console.log(JSON.stringify({parityFrames:400,steadyMotionFrames:120,counts},null,2));
