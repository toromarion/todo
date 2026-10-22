export function routineHistory(values) {
  return (Array.isArray(values) ? values : [])
    .filter(value => Number.isFinite(value) && value > 0)
    .sort((a,b) => a-b).slice(-10);
}

export function createRoutine(input, existing = {}) {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if (input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  const scheduleType = input.scheduleType || 'interval';
  if (!['interval','weekly','monthly'].includes(scheduleType)) throw new Error('繰り返し方を選んでください。');
  const frequencyDays = Number(input.frequencyDays ?? existing.frequencyDays ?? 1);
  const weekday = Number(input.weekday ?? existing.weekday ?? 0), monthDay = Number(input.monthDay ?? existing.monthDay ?? 1);
  if (scheduleType === 'interval' && (!Number.isSafeInteger(frequencyDays) || frequencyDays < 1 || frequencyDays > 3650)) throw new Error('頻度は1～3650日で入力してください。');
  if (scheduleType === 'weekly' && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)) throw new Error('曜日を選んでください。');
  if (scheduleType === 'monthly' && (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31)) throw new Error('毎月の日付は1～31日で入力してください。');
  if (input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  const history = routineHistory(input.history ?? existing.history);
  return {
    id: existing.id || crypto.randomUUID(), name: input.name.trim(), frequencyDays, scheduleType, weekday, monthDay,
    memo: input.memo || '', history, lastCompletedAt: history.at(-1) ?? null,
    targetList: input.targetList === 'shopping' ? 'shopping' : input.targetList === 'todo' ? 'todo' : existing.targetList === 'shopping' ? 'shopping' : 'todo',
    createdAt: Number.isFinite(existing.createdAt) ? existing.createdAt : Date.now()
  };
}

export function normalizeRoutine(routine) {
  return createRoutine({...routine,targetList:routine?.targetList === 'shopping' ? 'shopping' : 'todo'},routine);
}

export function isRoutineDue(routine, now = Date.now()) {
  if (routine?.scheduleType === 'weekly' || routine?.scheduleType === 'monthly') {
    const today = new Date(now), start = new Date(routine.createdAt);
    const createdDay = new Date(start.getFullYear(),start.getMonth(),start.getDate()).getTime();
    let due;
    if (routine.scheduleType === 'weekly') {
      if (!Number.isInteger(routine.weekday) || routine.weekday < 0 || routine.weekday > 6) return false;
      due = new Date(today.getFullYear(),today.getMonth(),today.getDate());
      due.setDate(due.getDate() - (due.getDay()-routine.weekday+7)%7);
    } else {
      if (!Number.isInteger(routine.monthDay) || routine.monthDay < 1 || routine.monthDay > 31) return false;
      const inMonth = (year,month) => new Date(year,month,Math.min(routine.monthDay,new Date(year,month+1,0).getDate()));
      due = inMonth(today.getFullYear(),today.getMonth());
      if (due.getTime() > now) due = inMonth(today.getFullYear(),today.getMonth()-1);
    }
    return due.getTime() >= createdDay && (!Number.isFinite(routine.lastCompletedAt) || routine.lastCompletedAt < due.getTime());
  }
  if (!Number.isSafeInteger(routine?.frequencyDays) || routine.frequencyDays < 1) return false;
  if (!Number.isFinite(routine.lastCompletedAt)) return true;
  const last = new Date(routine.lastCompletedAt);
  const due = new Date(last.getFullYear(), last.getMonth(), last.getDate());
  due.setDate(due.getDate() + routine.frequencyDays);
  return now >= due.getTime();
}

export function routineScheduleLabel(routine) {
  if (routine.scheduleType === 'weekly') return `毎週${'日月火水木金土'[routine.weekday]}曜日`;
  if (routine.scheduleType === 'monthly') return `毎月${routine.monthDay}日`;
  return `${routine.frequencyDays}日ごと`;
}

export function routineTask(routine, now = Date.now()) {
  return {id:crypto.randomUUID(),routineId:routine.id,name:routine.name,memo:routine.memo,
    timing:'now',dueAt:null,list:routine.targetList === 'shopping' ? 'shopping' : 'todo',createdAt:now,completedAt:null};
}

export function updateRoutineHistory(routine, completedAt, undo = false) {
  const history = routineHistory(routine.history);
  if (undo) {
    const index = history.lastIndexOf(completedAt);
    if (index !== -1) history.splice(index, 1);
  } else if (Number.isFinite(completedAt)) history.push(completedAt);
  const latest = routineHistory(history);
  return {...routine,history:latest,lastCompletedAt:latest.at(-1) ?? null};
}

export function orderRoutines(routines, manualOrder = []) {
  const positions = new Map(manualOrder.map((id,index) => [id,index]));
  return [...routines].sort((a,b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity)
    || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}
