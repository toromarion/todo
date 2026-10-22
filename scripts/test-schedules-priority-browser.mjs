// Isolated local profile; no user data is accessed.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(process.argv[2])));
const root=resolve('dist');
const server=http.createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname,file=resolve(root,'.'+(path==='/'?'/index.html':path));res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':extname(file)==='.html'?'text/html':'text/plain');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
  browser=await chromium.launch({executablePath:process.argv[3],headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForFunction(()=>!document.querySelector('#add-task').disabled);
  for(const list of ['todo','shopping']){
    await page.evaluate(list=>location.hash=list,list);
    await page.locator('#add-task').click();
    for(const timing of ['later','now','urgent']){
      await page.locator('#task-name').fill(`${list}-${timing}`);await page.locator(`#task-form [value="${timing}"]`).check();await page.locator('#save-task').click();await page.waitForFunction(()=>!document.querySelector('#save-task').disabled);
    }
    await page.locator('#task-dialog .close-task').first().click();
    assert.deepEqual(await page.locator('.task-name').allTextContents(),[`${list}-urgent`,`${list}-now`,`${list}-later`]);
    assert.equal(await page.locator('.urgent-task').count(),1);assert.equal(await page.locator('.later-task').count(),1);
    assert.notEqual(await page.locator('.urgent-task').evaluate(el=>getComputedStyle(el).backgroundColor),await page.locator('.later-task').evaluate(el=>getComputedStyle(el).backgroundColor));
  }
  for(const [view,kind] of [['routines','weekly'],['shopping-routines','monthly']]){
    await page.evaluate(view=>location.hash=view,view);await page.locator('#add-task').click();
    await page.locator('#routine-form [name="name"]').fill(kind);await page.locator('#routine-schedule-type').selectOption(kind);
    if(kind==='weekly')await page.locator('#routine-weekday').selectOption('1');else await page.locator('#routine-month-day').fill('31');
    await page.locator('#save-routine').click();await page.waitForFunction(()=>!document.querySelector('#routine-dialog').open);
    await page.locator('.task-title-button').click();assert.match(await page.locator('.routine-meta').innerText(),kind==='weekly'?/毎週月曜日/:/毎月31日/);
    await page.locator('.row-menu').click();await page.locator('#edit-item').click();assert.equal(await page.locator('#routine-schedule-type').inputValue(),kind);await page.locator('.close-routine').first().click();
  }
  await page.locator('#app-menu').click();const downloadEvent=page.waitForEvent('download');await page.locator('#export-csv').click();const download=await downloadEvent,csvPath=await download.path();
  const csv=await readFile(csvPath,'utf8');assert.match(csv,/schedule_type,weekday,month_day/);assert.match(csv,/weekly/);assert.match(csv,/monthly/);assert.match(csv,/urgent/);
  await page.locator('#csv-file').setInputFiles(csvPath);await page.waitForFunction(()=>document.querySelector('#toast-message').textContent.includes('インポートしました'));
  const state=await page.evaluate(async()=>{const db=await import('/db.js');return{tasks:await db.readTasks(),routines:await db.readRoutines()};});
  assert.equal(state.routines.filter(r=>r.scheduleType==='weekly'&&r.weekday===1).length,2);assert.equal(state.routines.filter(r=>r.scheduleType==='monthly'&&r.monthDay===31).length,2);assert.equal(state.tasks.filter(t=>t.timing==='urgent').length,4);
  await page.reload();await page.waitForFunction(()=>!document.querySelector('#add-task').disabled);await page.evaluate(()=>location.hash='todo');await page.waitForSelector('.urgent-task');
  assert.equal(await page.locator('.task-row').first().evaluate(el=>el.classList.contains('urgent-task')),true);assert.equal(await page.locator('.task-row').last().evaluate(el=>el.classList.contains('later-task')),true);
  assert.deepEqual(errors,[]);console.log('Mobile priority ordering/colors, weekly/monthly forms/edit, CSV round trip and reload persistence OK');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
