// Run with: node scripts/test-schedule-browser.mjs <playwright/index.mjs> <browser> [screenshot dir]
// Isolated local profile; no user data is accessed. Gestures are sent as real touch input.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(process.argv[2])));
const root=resolve('dist'),shots=process.argv[4];
const server=http.createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname,file=resolve(root,'.'+(path==='/'?'/index.html':path));res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':extname(file)==='.html'?'text/html':'text/plain');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
  browser=await chromium.launch({executablePath:process.argv[3],headless:true});
  const context=await browser.newContext({viewport:{width:390,height:760},isMobile:true,hasTouch:true,serviceWorkers:'block',locale:'ja-JP',timezoneId:'Asia/Tokyo'});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(5000);page.on('pageerror',error=>errors.push(error.message));
  const url=`http://127.0.0.1:${server.address().port}/`,cdp=await context.newCDPSession(page);
  const shot=async name=>{if(shots)await page.screenshot({path:resolve(shots,`${name}.png`)});};
  const open=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);};
  const stored=()=>page.evaluate(async()=>{const db=await import('/db.js');return await db.readTasks();});
  const task=async name=>(await stored()).find(item=>item.name===name);
  const block=name=>page.locator('.sc-block',{hasText:name});
  const when=name=>block(name).locator('small').textContent();
  const box=locator=>locator.first().boundingBox();
  const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
  const swipe=async(x,y,dx,dy,{hold=0,name=''}={})=>{await touch('touchStart',x,y);if(hold)await page.waitForTimeout(hold);for(let step=1;step<=12;step++){await touch('touchMove',x+dx*step/12,y+dy*step/12);await page.waitForTimeout(16);}if(name)await shot(name);await touch('touchEnd');await page.waitForTimeout(420);};

  // 準備：やること3件、買い物1件、期限つき1件。
  await page.goto(url);await page.waitForFunction(()=>!document.querySelector('#add-task').disabled);
  const due=await page.evaluate(()=>{const day=new Date();day.setDate(day.getDate()+1);return `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;});
  await page.evaluate(async due=>{
    const db=await import('/db.js'),{createTask}=await import('/task-model.js');let createdAt=1;
    for(const input of [{name:'掃除',timing:'now'},{name:'電話 <b>',timing:'urgent'},{name:'読書',timing:'later'},{name:'洗剤',timing:'now',list:'shopping'},{name:'書類',timing:'scheduled',date:due,time:'17:00'}])await db.addTask(createTask(input,{createdAt:createdAt++}));
  },due);
  await page.reload();await page.waitForFunction(()=>!document.querySelector('#add-task').disabled&&document.querySelectorAll('.task-row').length===4);
  assert.equal(await page.locator('.schedule-line').count(),0);await shot('list-before');

  // 日の画面：明日へ移動し、未定の一覧と期限を確認。
  await open('schedule');await page.locator('[data-sc-act="next"]').tap();
  assert.match(await page.locator('.sc-foot-heading strong').textContent(),/5件/);assert.match(await page.locator('.sc-dues').textContent(),/期限 17:00.*書類/);
  assert.deepEqual(await page.locator('.sc-chip b').allTextContents(),['電話 <b>','掃除','書類','読書','洗剤']);await shot('day-empty');

  // 軽く押すと9:00以降の空き時間に入る。引っぱると指の位置に置ける。
  await page.locator('.sc-chip',{hasText:'掃除'}).tap();await block('掃除').waitFor();assert.equal(await when('掃除'),'9:00–9:30');await shot('selected');
  let r=await box(block('掃除').locator('.sc-edge-bottom'));await swipe(r.x+60,r.y+15,0,72,{name:'resizing'});assert.equal(await when('掃除'),'9:00–10:30');
  r=await box(block('掃除').locator('.sc-edge-top'));await swipe(r.x+60,r.y+15,0,36);assert.equal(await when('掃除'),'9:30–10:30');
  r=await box(block('掃除').locator('.sc-grip'));await swipe(r.x+20,r.y+30,0,72);assert.equal(await when('掃除'),'10:30–11:30');
  r=await box(block('掃除').locator('.sc-text'));await swipe(r.x+60,r.y+30,0,-36,{hold:350});assert.equal(await when('掃除'),'10:00–11:00');
  assert.deepEqual((await task('掃除')).schedule,{date:due,start:600,minutes:60});
  const before=await page.locator('.sc-scroll').evaluate(item=>item.scrollTop);r=await box(block('掃除').locator('.sc-text'));await swipe(r.x+60,r.y+40,0,-90);
  assert.ok(await page.locator('.sc-scroll').evaluate(item=>item.scrollTop)>before+40);assert.equal(await when('掃除'),'10:00–11:00');
  await page.locator('[data-sc-act="unselect"]').tap();
  r=await box(page.locator('.sc-chip'));await swipe(r.x+60,r.y+30,30,-170,{name:'placing'});await block('電話').waitFor();
  assert.equal(await block('電話').locator('b').textContent(),'電話 <b>');assert.equal((await task('電話 <b>')).schedule.minutes,30);assert.equal((await task('電話 <b>')).schedule.start%15,0);
  // タイムラインの外で離すと置かれない。
  await page.locator('[data-sc-act="unselect"]').tap();r=await box(page.locator('.sc-chip',{hasText:'書類'}));await swipe(r.x+20,r.y+30,0,-20);assert.equal((await task('書類')).schedule,undefined);

  // 時間を外す → 元に戻す。削除 → 元に戻す。
  await block('電話').locator('.sc-text').tap();await page.locator('[data-sc-act="unschedule"]').tap();await page.waitForFunction(()=>document.querySelectorAll('.sc-block').length===1);assert.equal((await task('電話 <b>')).schedule,undefined);
  await page.locator('#toast-action').tap();await block('電話').waitFor();
  await block('電話').locator('.sc-text').tap();await page.locator('[data-sc-act="delete"]').tap();await page.waitForFunction(()=>document.querySelectorAll('.sc-block').length===1);assert.equal(await task('電話 <b>'),undefined);
  await page.locator('#toast-action').tap();await block('電話').waitFor();assert.ok((await task('電話 <b>')).schedule);

  // 完了は灰色で残り、「済」にも出る。もう一度押すと戻る。
  await block('掃除').locator('.sc-check').tap();await page.locator('.sc-block.sc-done').waitFor();assert.ok((await task('掃除')).completedAt);await shot('done');
  await block('掃除').locator('.sc-check').tap();await page.waitForFunction(()=>!document.querySelector('.sc-block.sc-done'));assert.equal((await task('掃除')).completedAt,null);

  // 空いている時間を押して、新しいタスクを追加。
  await page.locator('.sc-scroll').evaluate(item=>{item.scrollTop=14*72;});await page.waitForTimeout(100);r=await box(page.locator('.sc-scroll'));
  await page.touchscreen.tap(200,r.y+12+20);assert.equal(await page.locator('#slot-title').textContent(),'14:00 に入れる');await shot('slot');
  await page.locator('[data-sc-list="shopping"]').tap();await page.locator('.sc-new input').fill('牛乳');await page.locator('.sc-new button').tap();await block('牛乳').waitFor();
  const milk=await task('牛乳');assert.equal(milk.list,'shopping');assert.deepEqual(milk.schedule,{date:due,start:840,minutes:30});

  // 別の日へ移す。
  const later=await page.evaluate(async due=>(await import('/schedule-model.js')).shiftDate(due,1),due);
  await page.locator('.sc-move-date').fill(later);await page.waitForFunction(()=>document.querySelectorAll('.sc-block').length===1);assert.equal((await task('牛乳')).schedule.date,later);

  // 月の画面：点と一覧。一覧から日へ。
  await page.locator('[data-sc-act="unselect"]').tap();await page.locator('[data-sc-mode="month"]').tap();await page.locator(`[data-sc-date="${due}"]`).tap();
  assert.equal(await page.locator(`[data-sc-date="${due}"] .sc-dots s`).count(),2);assert.equal(await page.locator('.sc-agenda button').count(),2);await shot('month');
  await page.locator('.sc-agenda button',{hasText:'掃除'}).tap();await page.locator('.sc-panel').waitFor();assert.match(await page.locator('.sc-panel').textContent(),/掃除.*10:00–11:00.*1時間/);

  // 一覧には配置した時間が出る。編集しても時間は消えない。
  await open('todo');assert.equal(await page.locator('.task-row',{hasText:'掃除'}).locator('.schedule-line').textContent(),'明日 10:00–11:00');await shot('list');
  await page.locator('.task-row',{hasText:'掃除'}).locator('.task-title-button').dispatchEvent('contextmenu');await page.locator('#edit-item').tap();await page.locator('#task-name').fill('大掃除');await page.locator('#save-task').tap();await page.waitForFunction(()=>!document.querySelector('#task-dialog').open);
  assert.deepEqual((await task('大掃除')).schedule,{date:due,start:600,minutes:60});

  // CSV：書き出して読み込むと、配置した時間も戻る。3列が無い以前のCSVも読める。
  const importCsv=async text=>{await page.locator('#csv-file').setInputFiles({name:'todo.csv',mimeType:'text/csv',buffer:Buffer.from(text)});};
  await page.locator('#app-menu').tap();const waiting=page.waitForEvent('download');await page.locator('#export-csv').tap();const csv=await readFile(await (await waiting).path(),'utf8');
  const lines=csv.split('\r\n');assert.ok(lines[0].endsWith(',schedule_type,weekday,month_day,schedule_date,schedule_start,schedule_minutes'));assert.ok(lines.find(line=>line.includes('大掃除')).endsWith(`,${due},10:00,60`));assert.ok(lines.find(line=>line.includes('読書')).endsWith(',,,,,,'));
  if(shots)await writeFile(resolve(shots,'export.csv'),csv);
  await importCsv(csv);await page.waitForFunction(()=>document.querySelectorAll('.task-row').length===8);
  assert.equal((await stored()).filter(item=>item.name==='大掃除'&&item.schedule?.start===600&&item.schedule.date===due).length,2);
  const count=(await stored()).length;await importCsv('record_type,id,name,memo,timing,due_at,list,created_at,completed_at,routine_id\r\ntask,x,以前のCSV,,now,,todo,1,,');await page.waitForFunction(()=>document.body.textContent.includes('以前のCSV'));
  assert.equal((await stored()).length,count+1);assert.equal((await task('以前のCSV')).schedule,undefined);

  // 昨日に置いたまま終わっていないタスクは、未定の一覧に戻ってくる。再起動しても残る。
  await page.evaluate(async due=>{const db=await import('/db.js'),{shiftDate}=await import('/schedule-model.js'),item=(await db.readTasks()).find(task=>task.name==='読書');await db.setTaskSchedule(item.id,{date:shiftDate(due,-2),start:600,minutes:30});},due);
  await page.reload();await open('schedule');await page.waitForFunction(()=>/の残り/.test(document.querySelector('.sc-tray')?.textContent||''));await shot('today');
  await page.locator('[data-sc-act="next"]').tap();assert.equal(await page.locator('.sc-block',{hasText:'大掃除'}).count(),2);await shot('overlap');

  for(const size of [{width:360,height:640},{width:1280,height:800}]){await page.setViewportSize(size);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await shot(`size-${size.width}`);}
  assert.deepEqual(errors,[]);console.log('Schedule: place, move, resize, scroll, undo, complete, delete, slot, month, list label, edit, CSV round trip and old CSV OK');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
