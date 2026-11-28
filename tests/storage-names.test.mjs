// toromarion.github.io は他のアプリ（kakeibo、practice-app など）と同じオリジンを共有する。
// 保存領域の名前と Service Worker の担当範囲が、他のアプリとぶつからないことを確かめる。
// 名前を変えると利用者の端末にあるデータが見えなくなるので、このテストで固定する。
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const read=path=>readFile(new URL(`../dist/${path}`,import.meta.url),'utf8');
const ORIGIN='https://toromarion.github.io';

test('storage names start with the repository name "todo/"',async()=>{
  const [db,app,html,sw]=await Promise.all([read('db.js'),read('app.js'),read('index.html'),read('sw.js')]);
  for(const source of [db,html])assert.match(source,/^const DB_NAME = 'todo\/data';$/m);
  for(const source of [app,html]){
    assert.match(source,/^const SNAPSHOT_KEY='todo\/fast-start-v1';$/m);
    assert.match(source,/new BroadcastChannel\('todo\/changes'\)/);
    assert.doesNotMatch(source,/hibi-todo/);
  }
  assert.match(sw,/^const PREFIX = 'todo\/sw-';$/m);
  assert.doesNotMatch(sw,/hibi-todo/);
});

function setup(){
  const handlers={},stores=new Map(),network=[];
  const caches={
    keys:async()=>[...stores.keys()],
    delete:async name=>stores.delete(name),
    open:async name=>{if(!stores.has(name))stores.set(name,new Map());const data=stores.get(name);return {put:async(key,value)=>data.set(typeof key==='string'?key:key.url,value),match:async key=>data.get(typeof key==='string'?key:key.url)};},
    match:async()=>{throw new Error('他のアプリのキャッシュまで探す caches.match は使わない');}
  };
  const self={location:{href:`${ORIGIN}/todo/sw.js`},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(name,fn)=>handlers[name]=fn};
  const fetch=async request=>{network.push(request.url);return {ok:true,redirected:false,url:request.url};};
  return {handlers,stores,network,caches,self,fetch};
}

test('service worker keeps other apps\' caches and only deletes its own old ones',async()=>{
  const env=setup();
  vm.runInNewContext(await read('sw.js'),{URL,Request,Set,Promise,caches:env.caches,self:env.self,fetch:env.fetch});
  const others=['kakeibo/sw-v15','practice-app/sw-0123456789abcd','another-app-cache','hibi-todo-shell-v21','todo-other/sw-v1'];
  for(const name of others)env.stores.set(name,new Map());
  env.stores.set('todo/sw-v1',new Map());
  let pending;env.handlers.install({waitUntil:p=>pending=p});await pending;
  env.handlers.activate({waitUntil:p=>pending=p});await pending;
  const own=[...env.stores.keys()].filter(name=>name.startsWith('todo/sw-'));
  assert.equal(own.length,1);
  assert.ok(env.stores.get(own[0]).has(`${ORIGIN}/todo/`));
  for(const name of others)assert.ok(env.stores.has(name),`${name} must be kept`);
});

test('service worker only handles URLs under /todo/ on its own origin',async()=>{
  const env=setup();
  vm.runInNewContext(await read('sw.js'),{URL,Request,Set,Promise,caches:env.caches,self:env.self,fetch:env.fetch});
  let pending;env.handlers.install({waitUntil:p=>pending=p});await pending;
  const fetchEvent=(url,mode='navigate',method='GET')=>{let handled;env.handlers.fetch({request:{url,mode,method},respondWith:p=>handled=p});return handled;};
  for(const url of [`${ORIGIN}/`,`${ORIGIN}/kakeibo/`,`${ORIGIN}/practice-app/`,`${ORIGIN}/practice-app/sw.js`,`${ORIGIN}/todo-other/`,'https://example.com/todo/'])
    assert.equal(fetchEvent(url),undefined,`${url} must not be intercepted`);
  assert.equal(fetchEvent(`${ORIGIN}/todo/`,'navigate','POST'),undefined);
  assert.equal((await fetchEvent(`${ORIGIN}/todo/`)).url,`${ORIGIN}/todo/`);
});

test('app registers the service worker with a relative path and scope',async()=>{
  const [app,manifest]=await Promise.all([read('app.js'),read('manifest.webmanifest')]);
  assert.match(app,/navigator\.serviceWorker\.register\('\.\/sw\.js',\{scope:'\.\/'\}\)/);
  const parsed=JSON.parse(manifest);
  for(const key of ['id','start_url','scope'])assert.equal(parsed[key],'./');
  for(const icon of parsed.icons)assert.ok(icon.src.startsWith('./'));
});
