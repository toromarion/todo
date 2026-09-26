export function routineHistory(values) {
  return (Array.isArray(values) ? values : [])
    .filter(value => Number.isFinite(value) && value > 0)
    .sort((a,b) => a-b).slice(-10);
}

export function createRoutine(input, existing = {}) {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if (input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  const frequencyDays = Number(input.frequencyDays);
  if (!Number.isSafeInteger(frequencyDays) || frequencyDays < 1 || frequencyDays > 3650) throw new Error('頻度は1～3650日で入力してください。');
  if (input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  const history = routineHistory(input.history ?? existing.history);
  return {
    id: existing.id || crypto.randomUUID(), name: input.name.trim(), frequencyDays,
    memo: input.memo || '', history, lastCompletedAt: history.at(-1) ?? null,
    targetList: input.targetList === 'shopping' ? 'shopping' : input.targetList === 'todo' ? 'todo' : existing.targetList === 'shopping' ? 'shopping' : 'todo',
    createdAt: Number.isFinite(existing.createdAt) ? existing.createdAt : Date.now()
  };
}

export function normalizeRoutine(routine) {
  return createRoutine({...routine,targetList:routine?.targetList === 'shopping' ? 'shopping' : 'todo'},routine);
}

export function isRoutineDue(routine, now = Date.now()) {
  if (!Number.isSafeInteger(routine?.frequencyDays) || routine.frequencyDays < 1) return false;
  if (!Number.isFinite(routine.lastCompletedAt)) return true;
  const last = new Date(routine.lastCompletedAt);
  const due = new Date(last.getFullYear(), last.getMonth(), last.getDate());
  due.setDate(due.getDate() + routine.frequencyDays);
  return now >= due.getTime();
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
