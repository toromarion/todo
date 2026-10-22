import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoutine,normalizeRoutine,isRoutineDue,routineTask,updateRoutineHistory,orderRoutines,routineScheduleLabel} from '../dist/routine-model.js';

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

const at=(year,month,day,hour=0)=>new Date(year,month-1,day,hour).getTime();
test('weekly routines wait for the weekday, catch missed days and do not repeat after completion',()=>{
  const routine=createRoutine({name:'週の掃除',scheduleType:'weekly',weekday:1},{createdAt:at(2026,10,22)});
  assert.equal(isRoutineDue(routine,at(2026,10,25,23)),false);
  assert.equal(isRoutineDue(routine,at(2026,10,26)),true);
  assert.equal(isRoutineDue(routine,at(2026,10,28)),true);
  const completed=updateRoutineHistory(routine,at(2026,10,28,12));
  assert.equal(isRoutineDue(completed,at(2026,11,1)),false);
  assert.equal(isRoutineDue(completed,at(2026,11,2)),true);
  assert.equal(isRoutineDue(updateRoutineHistory(completed,completed.lastCompletedAt,true),at(2026,10,28)),true);
  assert.equal(routineScheduleLabel(routine),'毎週月曜日');
});
test('monthly routines handle short months, leap years, year boundaries and completion',()=>{
  const routine=createRoutine({name:'月末',scheduleType:'monthly',monthDay:31,targetList:'shopping'},{createdAt:at(2026,1,1)});
  assert.equal(isRoutineDue(routine,at(2026,1,30,23)),false);
  const january=updateRoutineHistory(routine,at(2026,1,31,12));
  assert.equal(isRoutineDue(january,at(2026,2,27,23)),false);
  assert.equal(isRoutineDue(january,at(2026,2,28)),true);
  const leap=updateRoutineHistory(routine,at(2028,1,31,12));
  assert.equal(isRoutineDue(leap,at(2028,2,28,23)),false);assert.equal(isRoutineDue(leap,at(2028,2,29)),true);
  const december=updateRoutineHistory(routine,at(2026,12,31,12));
  assert.equal(isRoutineDue(december,at(2027,1,30)),false);assert.equal(isRoutineDue(december,at(2027,1,31)),true);
  assert.equal(routineScheduleLabel(routine),'毎月31日');assert.equal(routineTask(routine).list,'shopping');
});
test('legacy routines remain intervals and invalid weekly/monthly values are rejected',()=>{
  const routine=normalizeRoutine({id:'legacy',name:'従来',frequencyDays:3,memo:'',history:[],createdAt:1});assert.equal(routine.scheduleType,'interval');
  for(const input of [{scheduleType:'weekly',weekday:7},{scheduleType:'monthly',monthDay:0},{scheduleType:'monthly',monthDay:32}])assert.throws(()=>createRoutine({name:'誤り',...input}));
});
