export function createWish(input, existing = {}) {
  if(!input || typeof input.name !== 'string' || !input.name.trim())throw new Error('タスク名を入力してください。');
  if(input.name.trim().length > 200)throw new Error('タスク名は200文字以内で入力してください。');
  if(input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000))throw new Error('メモは10,000文字以内で入力してください。');
  if(!['date','sale','considering'].includes(input.buyTiming))throw new Error('買うタイミングを選んでください。');
  let buyDate=null;
  if(input.buyTiming==='date'){
    if(typeof input.buyDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(input.buyDate))throw new Error('日付を入力してください。');
    const date=new Date(`${input.buyDate}T12:00:00`);
    if(!Number.isFinite(date.getTime())||`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`!==input.buyDate)throw new Error('有効な日付を入力してください。');
    buyDate=input.buyDate;
  }
  return {id:existing.id||crypto.randomUUID(),name:input.name.trim(),memo:input.memo||'',buyTiming:input.buyTiming,buyDate,createdAt:Number.isFinite(existing.createdAt)?existing.createdAt:Date.now()};
}

export function orderWishes(wishes,manualOrder=[]){
  const positions=new Map(manualOrder.map((id,index)=>[id,index]));
  return [...wishes].sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity)||a.createdAt-b.createdAt||a.id.localeCompare(b.id));
}
