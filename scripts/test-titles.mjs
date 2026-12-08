import fs from 'node:fs/promises';
import ts from 'typescript';
import assert from 'node:assert/strict';
const index=JSON.parse(await fs.readFile('lib/titles-zh.json','utf8'));
const source=await fs.readFile('lib/titles.ts','utf8');
let code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
code=code.replace(/import stored from ['"]\.\/titles-zh\.json['"];?/, 'const stored='+JSON.stringify(index)+';');
const api=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const p={appid:412830,name:'STEINS;GATE',source_hash:'unchanged'};
assert.equal(api.displayName(p),'命运石之门');assert.equal(api.originalName(p),'STEINS;GATE');assert.equal(p.source_hash,'unchanged');assert.equal(p.name,'STEINS;GATE');
assert.equal(api.chineseTitle(p).kind,'常用中文译名');
assert.equal(api.displayName({appid:-1,name:'Original title'}),'Original title');assert.equal(api.originalName({appid:-1,name:'Original title'}),'');
assert.equal(api.displayName({appid:-1,name:'Original title',name_zh:'中文名'}),'中文名');assert.equal(api.chineseTitle({appid:-1,name:'Original title',name_zh:'中文名'}).kind,'中文名（来源待补）');
for(const entry of Object.values(index)){assert.match(entry.name,/[\u4e00-\u9fff]/);assert.match(entry.source_url,/^https:\/\//);}
console.log('PASS: Chinese preference, original-name fallback, source labels, and no source-data mutation; '+Object.keys(index).length+' title entries');
