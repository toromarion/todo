import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile,access} from 'node:fs/promises';
const source=await readFile(new URL('../dist/sw.js',import.meta.url),'utf8');
function setup(failingPath, redirectIndex = false) {
  const handlers={}, stores=new Map(), network=[]; let offline=false;
  const caches={keys:async()=>[...stores.keys()],delete:async name=>stores.delete(name),open:async name=>{if(!stores.has(name)) stores.set(name,new Map());const data=stores.get(name);return {put:async(key,value)=>data.set(typeof key==='string'?key:key.url,value),match:async key=>data.get(typeof key==='string'?key:key.url)};}};
  const context={URL,Request,Set,Promise,caches,self:{location:{href:'https://example.test/todo/sw.js'},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(name,fn)=>handlers[name]=fn},fetch:async request=>{network.push(request.url);if(offline||request.url.endsWith(failingPath||'NEVER')) throw Error('Network unavailable');return {ok:true,redirected:redirectIndex&&request.url.endsWith('/index.html'),url:request.url};}};
  vm.runInNewContext(source,context);
  return {stores,network,caches,handlers,setOffline:()=>{offline=true;},event:async(name,request)=>{let result;handlers[name]({request,waitUntil:p=>result=p,respondWith:p=>result=p});return await result;}};
}
test('all offline assets exist; manifest has standalone launch and install icons',async()=>{
  const env=setup(); await env.event('install');
  for(const url of env.network) { const path=new URL(url).pathname.replace('/todo/','')||'index.html'; await access(new URL('../dist/'+path,import.meta.url)); }
  const manifest=JSON.parse(await readFile(new URL('../dist/manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.display,'standalone'); assert.equal(manifest.start_url,'./'); assert.ok(manifest.icons.some(icon=>icon.sizes==='512x512'));
});
test('startup CSS and JavaScript are included in the first HTML response',async()=>{
  const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.match(html,/INLINE_STYLE_START/);assert.match(html,/INLINE_APP_START/);
  assert.doesNotMatch(html,/stylesheet" href="\.\/styles\.css/);assert.doesNotMatch(html,/script type="module" src="\.\/app\.js/);
});
test('offline navigation and every app asset are served without a network request',async()=>{
  const env=setup(); await env.event('install'); await env.event('activate');
  const calls=env.network.length; env.setOffline();
  const root=await env.event('fetch',{method:'GET',mode:'navigate',url:'https://example.test/todo/'}); assert.equal(root.url,'https://example.test/todo/');
  for(const url of [...env.network]) { const asset=await env.event('fetch',{method:'GET',mode:'cors',url}); assert.equal(asset.url,url); }
  assert.equal(env.network.length,calls);
});
test('failed shell download rejects installation; unrelated caches are retained',async()=>{
  const broken=setup('/todo/'); await assert.rejects(broken.event('install'));
  assert.equal([...broken.stores.values()][0].size,0);
  const env=setup(); await env.caches.open('other-app'); await env.caches.open('hibi-todo-shell-old'); await env.event('install'); await env.event('activate');
  assert.ok(env.stores.has('other-app')); assert.ok(!env.stores.has('hibi-todo-shell-old'));
});
test('non-GET and external requests are not intercepted',async()=>{
  const env=setup(); assert.equal(await env.event('fetch',{method:'POST',url:'https://example.test/todo/'}),undefined);
  assert.equal(await env.event('fetch',{method:'GET',url:'https://external.test/app.js'}),undefined);
});
test('hosting index redirect does not prevent installation or offline launches',async()=>{
  const env=setup(undefined,true);await env.event('install');await env.event('activate');
  const calls=env.network.length;env.setOffline();
  for(const path of ['', '?source=home', 'index.html']){
    const response=await env.event('fetch',{method:'GET',mode:'navigate',url:'https://example.test/todo/'+path});
    assert.equal(response.url,'https://example.test/todo/');
  }
  assert.equal(env.network.length,calls);
});
