import test from 'node:test';
import assert from 'node:assert/strict';
import {createTask, orderTasks, localDateValue, dueLabel} from '../dist/task-model.js';
test('date and time are preserved in local time and text stays plain',()=>{
  const task=createTask({name:'  買い物 <script>  ',date:'2028-02-29',time:'23:45',memo:'一行目\n二行目'});
  assert.equal(task.name,'買い物 <script>'); assert.equal(localDateValue(new Date(task.dueAt)),'2028-02-29');
  assert.equal(new Date(task.dueAt).getHours(),23); assert.equal(new Date(task.dueAt).getMinutes(),45); assert.equal(task.memo,'一行目\n二行目'); assert.equal(task.completedAt,null);
});
test('invalid, missing and oversized values cannot enter storage',()=>{
  const valid={name:'予定',date:'2026-09-13',time:'12:00'};
  for(const input of [null,{...valid,name:'  '},{...valid,name:'x'.repeat(201)},{...valid,date:'2026-02-29'},{...valid,date:'2026-13-01'},{...valid,time:'24:00'},{...valid,time:'12:60'},{...valid,time:''},{...valid,memo:42},{...valid,memo:'x'.repeat(10001)}]) assert.throws(()=>createTask(input));
});
test('unfinished tasks are sorted by deadline including time, without mutating stored order',()=>{
  const tasks=[{id:'later',dueAt:300,createdAt:1,completedAt:null},{id:'done',dueAt:1,createdAt:1,completedAt:50},{id:'earlier',dueAt:100,createdAt:2,completedAt:null}];
  assert.deepEqual(orderTasks(tasks).map(t=>t.id),['earlier','later']); assert.equal(tasks[0].id,'later');
  assert.deepEqual(orderTasks(tasks,true).map(t=>t.id),['done']);
  tasks[2].completedAt=100; assert.deepEqual(orderTasks(tasks,true).map(t=>t.id),['earlier','done']);
  tasks[2].completedAt=null; assert.equal(orderTasks(tasks)[0].id,'earlier');
});
test('date labels handle year boundaries and overdue deadlines',()=>{
  const now=new Date('2026-12-31T23:00:00');
  assert.match(dueLabel(new Date('2027-01-01T00:30:00').getTime(),now).text,/明日/);
  assert.equal(dueLabel(new Date('2026-12-31T22:00:00').getTime(),now).status,'overdue');
  assert.match(dueLabel(new Date('2028-01-01T10:00:00').getTime(),now).text,/2028/);
});
