import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoutine,isRoutineDue,routineTask,updateRoutineHistory,orderRoutines} from '../dist/routine-model.js';

test('a routine with no completion is due immediately, then waits calendar days',()=>{
  const routine=createRoutine({name:'洗濯',frequencyDays:'2',memo:'ネットに入れる',history:[]});
  assert.equal(isRoutineDue(routine),true);
  const last=new Date(2026,8,22,23,50).getTime();
  const completed=updateRoutineHistory(routine,last);
  assert.equal(isRoutineDue(completed,new Date(2026,8,23,23,59).getTime()),false);
  assert.equal(isRoutineDue(completed,new Date(2026,8,24,0,0).getTime()),true);
  const task=routineTask(completed);
  assert.equal(task.routineId,routine.id);assert.equal(task.list,'todo');assert.equal(task.timing,'now');
  const shopping=createRoutine({name:'洗剤',frequencyDays:30,targetList:'shopping',history:[]});
  assert.equal(routineTask(shopping).list,'shopping');
});

test('only the latest ten completion dates are retained; undo recomputes the last date',()=>{
  const base=createRoutine({name:'掃除',frequencyDays:1,history:[]});
  let routine=base;for(let i=1;i<=11;i++)routine=updateRoutineHistory(routine,i*1000);
  assert.deepEqual(routine.history,[2000,3000,4000,5000,6000,7000,8000,9000,10000,11000]);
  assert.equal(routine.lastCompletedAt,11000);
  routine=updateRoutineHistory(routine,11000,true);
  assert.equal(routine.lastCompletedAt,10000);assert.equal(routine.history.length,9);
  assert.equal(updateRoutineHistory(base,1000,true).lastCompletedAt,null);
});

test('routine input is validated and manual ordering is preserved',()=>{
  assert.throws(()=>createRoutine({name:'',frequencyDays:1}),/タスク名/);
  assert.throws(()=>createRoutine({name:'掃除',frequencyDays:0}),/頻度/);
  assert.throws(()=>createRoutine({name:'掃除',frequencyDays:1.5}),/頻度/);
  const a={id:'a',createdAt:1},b={id:'b',createdAt:2};
  assert.deepEqual(orderRoutines([a,b],['b','a']).map(routine=>routine.id),['b','a']);
});
