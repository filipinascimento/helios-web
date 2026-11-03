// Freeze one independent experiment. Never imports it into production.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const [baseline,output,variant]=process.argv.slice(2);
assert(['audit-array','audit-bitmap','svg','placement-selected-spring'].includes(variant),
  'Usage: node prepare-candidate.mjs BASELINE_SRC NEW_OUTPUT_SRC audit-array|audit-bitmap|svg|placement-selected-spring');
await fs.mkdir(output); // Refuse overwrites.
await fs.cp(baseline,output,{recursive:true});
if(variant==='placement-selected-spring'){
  const file=path.join(output,'labels/LabelPlacementTracker.js');
  let source=await fs.readFile(file,'utf8');
  const patch=JSON.parse(await fs.readFile(new URL('./experiments/placement-selected-spring.patch.json',import.meta.url),'utf8'));
  assert.equal(source.split(patch.old).length,2,'Placement source changed; inspect before adapting');
  assert.equal(source.split(patch.anchor).length,2,'Placement anchor changed; inspect before adapting');
  source=source.replace(patch.old,patch.new).replace(patch.anchor,patch.insert+patch.anchor);
  await fs.writeFile(file,source);
}else if(variant.startsWith('audit-')){
  const file=path.join(output,'labels/LabelSystem.js');
  let source=await fs.readFile(file,'utf8');
  const previous=`    for (let left = 0; left < projectedResidents.length; left += 1) {
      const a = projectedResidents[left];
      for (let right = left + 1; right < projectedResidents.length; right += 1) {
        const b = projectedResidents[right];
        if (!labelRectanglesConflict(a.rect, b.rect, clearancePx)) continue;`;
  assert.equal(source.split(previous).length,2,'Audit source changed; inspect before adapting');
  source="import { labelConflictPairs } from './labelConflictPairs.js';\n"+source.replace(previous,
`    const conflictPairs = labelConflictPairs(projectedResidents, clearancePx);
    for (let left = 0; left < projectedResidents.length; left += 1) {
      const a = projectedResidents[left];
      for (const right of conflictPairs[left]) {
        const b = projectedResidents[right];`);
  await fs.writeFile(file,source);
  await fs.copyFile(new URL(`./experiments/labelConflictPairs-${variant.slice(6)}.js`,import.meta.url),
    path.join(output,'labels/labelConflictPairs.js'));
}else{
  const file=path.join(output,'labels/SvgLabelRenderer.js');
  let source=await fs.readFile(file,'utf8');
  let start=source.indexOf('    this.group.dataset.labelTargetCount =');
  let end=source.indexOf('\n  }\n\n  createSnapshot',start);
  assert(start>=0&&end>start,'Diagnostics source changed');
  const fields=[...source.slice(start,end).matchAll(/    this\.group\.dataset\.(\w+) = ([\s\S]*?);/g)];
  assert.equal(fields.length,36,'Diagnostic field contract changed');
  const block='    const next = {\n'+fields.map(([,key,value])=>`      ${key}: ${value.trim()},\n`).join('')+`    };
    const previous = this._diagnosticValues;
    for (const key of Object.keys(next)) {
      if (!previous || previous[key] !== next[key]) this.group.dataset[key] = next[key];
    }
    this._diagnosticValues = next;`;
  source=source.slice(0,start)+block+source.slice(end);
  start=source.indexOf('    const geometryValue =');end=source.indexOf('    const fontSizeValue =',start);
  assert(start>=0&&end>start,'Geometry metadata source changed');
  const geometry=[['anchorX','data-anchor-x'],['anchorY','data-anchor-y'],['offsetX','data-offset-x'],['offsetY','data-offset-y']]
    .map(([key,attribute])=>`    const ${key}Value = Number.isFinite(${key}) ? ${key}.toFixed(3) : 'nan';
    if (signatures.${key} !== ${key}Value) {
      signatures.${key} = ${key}Value;
      node.setAttribute('${attribute}', ${key}Value);
    }
`).join('');
  source=source.slice(0,start)+geometry+source.slice(end);await fs.writeFile(file,source);
}
console.log(`Prepared ${variant} from ${baseline} in ${output}; production unchanged.`);
