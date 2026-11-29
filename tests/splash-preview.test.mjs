import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('branding images use the same immutable URLs in HTML and the offline app shell',async()=>{
 const html=await readFile('dist/index.html','utf8'),sw=await readFile('dist/sw.js','utf8');
 const {buildId}=JSON.parse(await readFile('dist/version.json','utf8'));
 for(const name of ['logo.png','penguins.webp','pwa-192.png','pwa-512.png']){
  const url=`./assets/${name}?v=${buildId}`;
  assert.ok(html.includes(url),`HTML must request the precached ${name}`);
  assert.ok(sw.includes(url),`Offline installation must include ${name}`);
  assert.ok((await readFile('dist/assets/'+name)).length>1000,`${name} is missing or empty`);
 }
});
