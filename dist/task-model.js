import {normalizeSchedule} from './schedule-model.js';

export function localDateValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

export function normalizeTask(task) {
  const timing = ['urgent','now','scheduled','later'].includes(task?.timing) ? task.timing : Number.isFinite(task?.dueAt) ? 'scheduled' : 'later';
  const {schedule:savedSchedule,...rest} = task || {}, schedule = normalizeSchedule(savedSchedule);
  return {...rest, ...(schedule?{schedule}:{}), timing, dueAt: timing === 'scheduled' && Number.isFinite(task?.dueAt) ? task.dueAt : null, list: task?.list === 'shopping' ? 'shopping' : 'todo'};
}

function dueFromInput(input) {
  if(typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || typeof input.time !== 'string' || !/^\d{2}:\d{2}$/.test(input.time)) throw new Error('期限の日付と時刻を入力してください。');
  const due = new Date(`${input.date}T${input.time}:00`);
  if(!Number.isFinite(due.getTime()) || localDateValue(due) !== input.date || `${String(due.getHours()).padStart(2,'0')}:${String(due.getMinutes()).padStart(2,'0')}` !== input.time) throw new Error('有効な期限の日付と時刻を入力してください。');
  return due.getTime();
}

export function createTask(input, existing = {}) {
  if(!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if(input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  if(!['urgent','now','scheduled','later'].includes(input.timing)) throw new Error('「緊急」「すぐ」「期限」「あとで」のいずれか1つを選んでください。');
  if(input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  const dueAt = input.timing === 'scheduled' ? dueFromInput(input) : null;
  return {
    id: existing.id || crypto.randomUUID(), name: input.name.trim(), memo: input.memo || '', timing: input.timing,
    dueAt, list: input.list === 'shopping' ? 'shopping' : existing.list === 'shopping' ? 'shopping' : 'todo',
    createdAt: Number.isFinite(existing.createdAt) ? existing.createdAt : Date.now(), completedAt: existing.completedAt ?? null,
    ...(existing.routineId ? {routineId:existing.routineId} : {}),
    ...(normalizeSchedule(existing.schedule) ? {schedule:normalizeSchedule(existing.schedule)} : {})
  };
}

export function createTemplate(input, existing = {}) {
  if(!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if(input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  if(input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  return {id:existing.id || crypto.randomUUID(), name:input.name.trim(), memo:input.memo || '', createdAt:Number.isFinite(existing.createdAt)?existing.createdAt:Date.now()};
}

function applyManualOrder(items,manualOrder) {
  if(!Array.isArray(manualOrder)||!manualOrder.length)return items;
  const positions=new Map(manualOrder.map((id,index)=>[id,index]));
  return [...items].sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity));
}

export function insertTaskOrder(currentOrder,id,timing) {
  const remaining=(Array.isArray(currentOrder)?currentOrder:[]).filter(item=>item!==id);
  return timing==='urgent'||timing==='now'?[id,...remaining]:[...remaining,id];
}

export function mergeVisibleOrder(savedOrder,visibleOrder) {
  const visible=[...new Set(Array.isArray(visibleOrder)?visibleOrder:[])],visibleSet=new Set(visible),saved=[...new Set(Array.isArray(savedOrder)?savedOrder:[])];
  let index=0;const merged=saved.map(id=>visibleSet.has(id)?visible[index++]:id);
  return [...merged,...visible.slice(index)];
}

export function orderTasks(tasks, completed = false, list = 'todo', manualOrder = []) {
  const normalized = tasks.map(normalizeTask).filter(task => Boolean(task.completedAt) === completed && (completed || task.list === list));
  const ordered=normalized.sort((a,b) => {
    if(completed) return b.completedAt-a.completedAt || a.createdAt-b.createdAt || a.id.localeCompare(b.id);
    const rank = {urgent:-1,now:0,scheduled:1,later:2};
    return rank[a.timing]-rank[b.timing] || (a.timing === 'scheduled' ? a.dueAt-b.dueAt : a.createdAt-b.createdAt) || a.id.localeCompare(b.id);
  });
  if(completed)return ordered;
  const tier = task => task.timing === 'urgent' ? 0 : task.timing === 'later' ? 2 : 1;
  return applyManualOrder(ordered,manualOrder).sort((a,b)=>tier(a)-tier(b));
}

export function orderTemplates(templates,manualOrder=[]) { return applyManualOrder([...templates].sort((a,b) => a.createdAt-b.createdAt || a.id.localeCompare(b.id)),manualOrder); }

export function dueLabel(timestamp, now = new Date()) {
  const due = new Date(timestamp), today = localDateValue(due) === localDateValue(now), tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate()+1);
  const isTomorrow = localDateValue(due) === localDateValue(tomorrow);
  const day = today ? '今日' : isTomorrow ? '明日' : new Intl.DateTimeFormat('ja-JP',{year:due.getFullYear()===now.getFullYear()?undefined:'numeric',month:'numeric',day:'numeric',weekday:'short'}).format(due);
  const time = new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',hour12:false}).format(due);
  return {text:`${day} ${time}`,status:timestamp < now.getTime()?'overdue':today?'today-due':''};
}
