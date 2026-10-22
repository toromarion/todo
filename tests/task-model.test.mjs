import test from 'node:test';
import assert from 'node:assert/strict';
import {createTask,createTemplate,normalizeTask,orderTasks,orderTemplates,insertTaskOrder,mergeVisibleOrder,localDateValue,dueLabel} from '../dist/task-model.js';

test('scheduled task preserves local date and time',()=>{
  const task=createTask({name:'  買い物 <script>  ',timing:'scheduled',date:'2028-02-29',time:'23:45',memo:'一行目\n二行目',list:'shopping'});
  assert.equal(task.name,'買い物 <script>');assert.equal(task.list,'shopping');assert.equal(localDateValue(new Date(task.dueAt)),'2028-02-29');assert.equal(new Date(task.dueAt).getHours(),23);assert.equal(task.memo,'一行目\n二行目');
});

test('now and later tasks require no deadline',()=>{
  assert.equal(createTask({name:'今する',timing:'now'}).dueAt,null);
  assert.equal(createTask({name:'後でする',timing:'later'}).dueAt,null);
});

test('the same template content creates a new task id every time',()=>{
  const input={name:'繰り返すタスク',memo:'同じ内容',timing:'now'};
  const first=createTask(input),second=createTask(input);
  assert.notEqual(first.id,second.id);assert.equal(first.name,second.name);
});

test('exactly one valid timing and valid fields are required',()=>{
  const valid={name:'予定',timing:'scheduled',date:'2026-09-14',time:'12:00'};
  for(const input of [null,{name:'予定'},{...valid,timing:'other'},{...valid,name:'  '},{...valid,name:'x'.repeat(201)},{...valid,date:'2026-02-29'},{...valid,time:'24:00'},{...valid,memo:42}])assert.throws(()=>createTask(input));
});

test('unfinished order is now, scheduled, later and scoped by list',()=>{
  const tasks=[
    {id:'later2',timing:'later',dueAt:null,list:'todo',createdAt:4,completedAt:null},{id:'date2',timing:'scheduled',dueAt:300,list:'todo',createdAt:1,completedAt:null},
    {id:'now2',timing:'now',dueAt:null,list:'todo',createdAt:3,completedAt:null},{id:'now1',timing:'now',dueAt:null,list:'todo',createdAt:2,completedAt:null},
    {id:'date1',timing:'scheduled',dueAt:100,list:'todo',createdAt:5,completedAt:null},{id:'later1',timing:'later',dueAt:null,list:'todo',createdAt:1,completedAt:null},
    {id:'shop',timing:'now',dueAt:null,list:'shopping',createdAt:1,completedAt:null}
  ];
  assert.deepEqual(orderTasks(tasks).map(t=>t.id),['now1','now2','date1','date2','later1','later2']);
  assert.deepEqual(orderTasks(tasks,false,'shopping').map(t=>t.id),['shop']);
});

test('completed tasks combine both lists and newest completion first',()=>{
  const tasks=[{id:'a',timing:'now',list:'todo',createdAt:1,completedAt:20},{id:'b',timing:'later',list:'shopping',createdAt:2,completedAt:40}];
  assert.deepEqual(orderTasks(tasks,true).map(t=>t.id),['b','a']);
});

test('manual order is preserved in the middle while later tasks stay last',()=>{
  const tasks=[{id:'a',timing:'now',list:'todo',createdAt:1,completedAt:null},{id:'b',timing:'later',list:'todo',createdAt:2,completedAt:null},{id:'c',timing:'scheduled',dueAt:3,list:'todo',createdAt:3,completedAt:null}];
  assert.deepEqual(orderTasks(tasks,false,'todo',['b','a']).map(t=>t.id),['a','c','b']);
  assert.deepEqual(orderTasks(tasks,false,'todo',['missing','a']).map(t=>t.id),['a','c','b']);
});

test('urgent is always first and later last in both lists, including legacy manual order',()=>{
  for(const list of ['todo','shopping']){
    const tasks=['later','now','urgent','scheduled'].map((timing,i)=>({id:timing,timing,list,createdAt:i+1,dueAt:timing==='scheduled'?100:null,completedAt:null}));
    assert.deepEqual(orderTasks(tasks,false,list,['later','now','urgent','scheduled']).map(task=>task.id),['urgent','now','scheduled','later']);
    const task=createTask({name:'緊急',timing:'urgent',list});assert.equal(normalizeTask(task).timing,'urgent');assert.equal(task.dueAt,null);
  }
});

test('new immediate tasks go first while dated and later tasks go last',()=>{
  assert.deepEqual(insertTaskOrder(['a','b'],'new','now'),['new','a','b']);
  assert.deepEqual(insertTaskOrder(['a','b'],'new','scheduled'),['a','b','new']);
  assert.deepEqual(insertTaskOrder(['a','b'],'new','later'),['a','b','new']);
});

test('reordering visible tasks keeps completed task positions available for undo',()=>{
  assert.deepEqual(mergeVisibleOrder(['a','done','b'],['b','a']),['b','done','a']);
});

test('legacy task becomes a scheduled todo',()=>{assert.deepEqual(normalizeTask({id:'old',dueAt:123}).timing,'scheduled');assert.equal(normalizeTask({id:'old',dueAt:123}).list,'todo');});
test('date label marks overdue without adding overdue wording',()=>{const info=dueLabel(new Date('2026-12-31T22:00:00').getTime(),new Date('2026-12-31T23:00:00'));assert.equal(info.status,'overdue');assert.doesNotMatch(info.text,/期限超過/);});
test('templates validate and support a saved manual order',()=>{const a=createTemplate({name:'A',memo:'m'},{id:'a',createdAt:2}),b=createTemplate({name:'B'},{id:'b',createdAt:1});assert.deepEqual(orderTemplates([a,b]).map(t=>t.id),['b','a']);assert.deepEqual(orderTemplates([a,b],['a','b']).map(t=>t.id),['a','b']);assert.throws(()=>createTemplate({name:' '}));});
