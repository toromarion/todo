import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSchedule,shiftDate,spanLabel,durationLabel,shortDateLabel,scheduledOn,needsSchedule,layoutSchedule,freeStart,dragSchedule,scheduleCells,scheduleFromCells} from '../dist/schedule-model.js';
import {createTask,normalizeTask} from '../dist/task-model.js';

const at=(id,start,minutes,date='2026-12-25',more={})=>({id,createdAt:1,completedAt:null,schedule:{date,start,minutes},...more});

test('schedule must be a real date and fit inside one day',()=>{
  assert.deepEqual(normalizeSchedule({date:'2028-02-29',start:0,minutes:1440,extra:1}),{date:'2028-02-29',start:0,minutes:1440});
  for(const value of [undefined,null,{},{date:'2026-02-29',start:0,minutes:30},{date:'2026-12-25',start:1430,minutes:30},{date:'2026-12-25',start:-15,minutes:30},{date:'2026-12-25',start:60,minutes:0},{date:'2026-12-25',start:'60',minutes:30}])assert.equal(normalizeSchedule(value),null);
});
test('editing a task keeps its schedule; invalid saved schedules are dropped',()=>{
  const schedule={date:'2026-12-25',start:600,minutes:45};
  const edited=createTask({name:'新しい名前',timing:'later'},{id:'a',createdAt:1,schedule});
  assert.deepEqual(edited.schedule,schedule);
  assert.deepEqual(normalizeTask(edited).schedule,schedule);
  assert.ok(!('schedule' in createTask({name:'A',timing:'now'})));
  assert.ok(!('schedule' in normalizeTask({id:'a',name:'A',timing:'now',schedule:{date:'x'}})));
});
test('dates and labels',()=>{
  assert.equal(shiftDate('2026-12-31',1),'2027-01-01');assert.equal(shiftDate('2026-03-01',-1),'2026-02-28');
  assert.equal(spanLabel({start:545,minutes:75}),'9:05–10:20');
  assert.deepEqual([15,60,90].map(durationLabel),['15分','1時間','1時間30分']);
  assert.deepEqual(['2026-12-31','2027-01-01','2026-12-05','2027-02-03'].map(date=>shortDateLabel(date,'2026-12-31')),['今日','明日','12/5','2027/2/3']);
});
test('a day lists its tasks by time; unfinished past tasks return to the waiting list',()=>{
  const late=at('late',900,30),early=at('early',540,30),past=at('past',540,30,'2026-12-24'),next=at('next',540,30,'2026-12-26');
  assert.deepEqual(scheduledOn([late,past,early,next],'2026-12-25').map(task=>task.id),['early','late']);
  const waiting=(task,date='2026-12-25')=>needsSchedule(task,date,'2026-12-25');
  assert.equal(waiting({id:'none',completedAt:null}),true);assert.equal(waiting(past),true);
  assert.equal(waiting(past,'2026-12-24'),false);assert.equal(waiting(early),false);assert.equal(waiting(next),false);
  assert.equal(waiting({...past,completedAt:5}),false);assert.equal(waiting({id:'done',completedAt:5}),false);
});
test('overlapping tasks share the width; touching tasks do not',()=>{
  const layout=layoutSchedule([at('a',540,60),at('b',570,60),at('c',600,30),at('d',630,30),at('e',720,30)]);
  assert.deepEqual(Object.fromEntries(layout),{a:{column:0,columns:2},b:{column:1,columns:2},c:{column:0,columns:2},d:{column:0,columns:1},e:{column:0,columns:1}});
});
test('free start skips occupied time and stays inside the day',()=>{
  assert.equal(freeStart([],541),555);
  assert.equal(freeStart([at('a',540,60),at('b',600,15)],540),615);
  assert.equal(freeStart([],1439),1410);assert.equal(freeStart([at('a',1380,60)],1385),1395);
});
test('dragging snaps to 15 minutes, keeps a minimum length and stays inside the day',()=>{
  const schedule={date:'2026-12-25',start:600,minutes:60};
  assert.deepEqual(dragSchedule(schedule,'move',622),{...schedule,start:615});
  assert.equal(dragSchedule(schedule,'move',-50).start,0);assert.equal(dragSchedule(schedule,'move',1500).start,1380);
  assert.deepEqual(dragSchedule(schedule,'top',570),{...schedule,start:570,minutes:90});
  assert.deepEqual(dragSchedule(schedule,'top',900),{...schedule,start:645,minutes:15});
  assert.equal(dragSchedule(schedule,'bottom',100).minutes,15);assert.equal(dragSchedule(schedule,'bottom',2000).minutes,840);
});
test('CSV cells round trip, accept spreadsheet rewrites, and reject broken values',()=>{
  const schedule={date:'2026-01-05',start:545,minutes:30};
  assert.deepEqual(scheduleCells(schedule),['2026-01-05','9:05',30]);assert.deepEqual(scheduleCells(undefined),[]);
  assert.deepEqual(scheduleFromCells('2026-01-05','9:05','30'),schedule);assert.deepEqual(scheduleFromCells('2026/1/5','09:05:00','30'),schedule);
  assert.equal(scheduleFromCells('','',''),null);
  for(const cells of [['2026-01-05','',''],['2026-02-30','9:00','30'],['2026-01-05','9:75','30'],['2026-01-05','23:45','30'],['2026-01-05','9:00','']])assert.throws(()=>scheduleFromCells(...cells),/スケジュール/);
});
