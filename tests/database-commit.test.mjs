import test from 'node:test';
import assert from 'node:assert/strict';

// A controllable IDB boundary verifies acknowledgement and abort behavior.
// Actual Safari/IndexedDB persistence is covered by the manual device checklist.
let current, readResult;
const operations=[];
const store={
  add:value=>operations.push(['add',value]),
  delete:key=>operations.push(['delete',key]),
  put:value=>operations.push(['put',value]),
  get:()=>{const request={result:readResult};queueMicrotask(()=>request.onsuccess?.());return request;}
};
globalThis.indexedDB={open:()=>{const request={result:{transaction:stores=>{current={stores,objectStore:()=>store,abort:()=>queueMicrotask(()=>current.onabort())};return current;}}};queueMicrotask(()=>request.onsuccess());return request;}};
const db=await import('../dist/db.js');
await db.openDatabase();
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('creation only resolves on commit, with draft removal in the same transaction',async()=>{
  operations.length=0;let acknowledged=false;
  const saved=db.addTask({id:'one'},true).then(()=>acknowledged=true);
  await tick(); assert.equal(acknowledged,false); assert.deepEqual(current.stores,['tasks','meta']);
  assert.deepEqual(operations,[['add',{id:'one'}],['delete','draft']]);
  current.oncomplete();await saved;assert.equal(acknowledged,true);
});
test('quota/transaction failure rejects instead of reporting successful storage',async()=>{
  const saved=db.saveDraft({name:'入力を保持'});await tick();
  const failed=assert.rejects(saved,/Quota exceeded/); current.error=new Error('Quota exceeded');current.onabort();await failed;
});
test('completion is returned only after commit and a missing record aborts',async()=>{
  readResult={id:'one',name:'タスク',completedAt:null};
  let acknowledged=false;const completedAt=new Date('2026-09-20T12:00:00').getTime();const saved=db.setTaskCompleted('one',true,completedAt).then(value=>{acknowledged=true;return value;});
  await tick();assert.equal(acknowledged,false);current.oncomplete();const updated=await saved;assert.equal(updated.completedAt,completedAt);assert.equal(updated.name,'タスク');
  readResult=undefined;await assert.rejects(db.setTaskCompleted('missing',true));
});
test('import only inserts records and cannot overwrite existing ids',async()=>{
  operations.length=0;
  const saved=db.importRecords({tasks:[{id:'new-task'}],templates:[{id:'new-template'}]});await tick();
  assert.deepEqual(current.stores,['tasks','templates']);assert.deepEqual(operations,[['add',{id:'new-task'}],['add',{id:'new-template'}]]);
  current.oncomplete();await saved;
});
test('display order is stored in local metadata',async()=>{
  operations.length=0;const value={todo:['b','a'],shopping:['s'],templates:['t']};
  const saved=db.saveDisplayOrder(value);await tick();assert.deepEqual(operations,[['put',{key:'display-order',value}]]);current.oncomplete();await saved;
});
test('a new task and its display order commit together',async()=>{
  operations.length=0;const value={todo:['new','old'],shopping:[],templates:[]};
  const saved=db.addTask({id:'new'},false,value);await tick();assert.deepEqual(current.stores,['tasks','meta']);assert.deepEqual(operations,[['add',{id:'new'}],['put',{key:'display-order',value}]]);current.oncomplete();await saved;
});
test('adding a wish to shopping commits the task, wish removal and display order together',async()=>{
  operations.length=0;const value={todo:[],shopping:['task-from-wish'],templates:[]};
  const saved=db.addTaskFromWish({id:'task-from-wish'},'wish-one',value);await tick();
  assert.deepEqual(current.stores,['tasks','wishes','meta']);
  assert.deepEqual(operations,[['add',{id:'task-from-wish'}],['delete','wish-one'],['put',{key:'display-order',value}]]);
  current.oncomplete();await saved;
});
test('scheduling changes only the schedule of the latest stored task',async()=>{
  operations.length=0;const schedule={date:'2026-12-25',start:600,minutes:30};readResult={id:'one',name:'別の画面で編集済み',completedAt:5};
  const saved=db.setTaskSchedule('one',schedule);await tick();assert.deepEqual(operations,[['put',{...readResult,schedule}]]);current.oncomplete();assert.deepEqual((await saved).schedule,schedule);
  operations.length=0;readResult={id:'one',name:'A',schedule};const removed=db.setTaskSchedule('one',null);await tick();assert.deepEqual(operations,[['put',{id:'one',name:'A'}]]);current.oncomplete();await removed;
  readResult=undefined;const missing=db.setTaskSchedule('gone',schedule);await assert.rejects(missing);
});
test('restoring a deleted routine task replaces an automatic duplicate',async()=>{
  operations.length=0;store.getAll=()=>{const request={result:[{id:'auto',routineId:'r',completedAt:null},{id:'done',routineId:'r',completedAt:5},{id:'other',completedAt:null}]};queueMicrotask(()=>request.onsuccess());return request;};
  const task={id:'mine',routineId:'r',completedAt:null},saved=db.restoreTask(task);await tick();assert.deepEqual(operations,[['delete','auto'],['put',task]]);current.oncomplete();await saved;
});
