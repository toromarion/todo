// Run with: node scripts/test-routine-shopping-wish-browser.mjs <playwright/index.mjs> <browser.exe>
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(process.argv[2])));
const root=resolve('dist');
const server=http.createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://localhost').pathname,file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(root))throw Error();res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':extname(file)==='.html'?'text/html':'text/plain');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({executablePath:process.argv[3],headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForFunction(()=>!document.querySelector('#add-task').disabled);

  await page.locator('#app-menu').click();await page.locator('#open-templates').click();await page.waitForFunction(()=>document.querySelector('#view-heading').textContent==='テンプレート');
  assert.equal(await page.locator('#view-heading').innerText(),'テンプレート');

  await page.locator('#app-menu').click();await page.locator('#open-routines').click();
  await page.waitForFunction(()=>document.querySelector('#view-heading').textContent==='ルーティーン');
  assert.equal(await page.locator('#view-heading').innerText(),'ルーティーン');
  await page.locator('#add-task').click();await page.locator('#routine-form [name="name"]').fill('ストレッチ');await page.locator('#routine-frequency').fill('1');await page.locator('#save-routine').click();
  await page.locator('.row-menu').click();assert.equal(await page.locator('#add-routine-task').innerText(),'Todoに追加');await page.locator('#add-routine-done').click();
  const today=await page.locator('#routine-completed-date').inputValue();assert.equal(today,new Date().toLocaleDateString('sv-SE'));
  await page.locator('#routine-done-form [name="name"]').fill('ストレッチ記録');await page.locator('#routine-done-form button[type="submit"]').click();
  await page.waitForFunction(()=>!document.querySelector('#routine-done-dialog').open);
  let state=await page.evaluate(async()=>{const db=await import('/db.js');return {tasks:await db.readTasks(),routine:(await db.readRoutines())[0]};});
  assert.ok(state.tasks.some(task=>task.name==='ストレッチ記録'&&task.completedAt));assert.equal(state.routine.history.length,1);assert.equal(state.routine.lastCompletedAt,state.routine.history[0]);

  await page.locator('#app-menu').click();await page.locator('#open-shopping-routines').click();
  await page.waitForFunction(()=>document.querySelector('#view-heading').textContent==='ルーティーン（買い物）');
  assert.equal(await page.locator('#view-heading').innerText(),'ルーティーン（買い物）');
  await page.locator('#add-task').click();await page.locator('#routine-form [name="name"]').fill('洗剤');await page.locator('#routine-frequency').fill('14');await page.locator('#save-routine').click();
  await page.locator('.row-menu').click();assert.equal(await page.locator('#add-routine-task').innerText(),'買い物に追加');await page.locator('#close-action').click();
  await page.evaluate(()=>location.hash='shopping');await page.waitForFunction(()=>document.querySelector('#task-filters').hidden===false);
  assert.equal(await page.locator('.routine-task').count(),1);await page.locator('[data-filter="routine"]').click();assert.equal(await page.locator('.routine-task').count(),1);await page.locator('[data-filter="other"]').click();assert.equal(await page.locator('.routine-task').count(),0);

  await page.locator('#app-menu').click();await page.locator('#open-wishes').click();await page.waitForFunction(()=>document.querySelector('#view-heading').textContent==='ほしいもの');assert.equal(await page.locator('#view-heading').innerText(),'ほしいもの');
  await page.locator('#add-task').click();await page.locator('#wish-form [name="name"]').fill('コーヒー豆');await page.locator('#wish-date').fill('2026-10-03');await page.locator('#wish-memo').fill('浅煎り');await page.locator('#save-wish').click();
  await page.waitForFunction(()=>!document.querySelector('#wish-dialog').open);
  await page.screenshot({path:'.sites-runtime/wishlist-mobile.png',fullPage:true});
  assert.equal(await page.locator('.wish-row').count(),1);await page.locator('.wish-row .check-task').click();assert.equal(await page.locator('#task-form [name="timing"]:checked').getAttribute('value'),'scheduled');assert.equal(await page.locator('#task-date').inputValue(),'2026-10-03');await page.locator('#save-task').click();
  await page.waitForFunction(()=>location.hash==='#wishes');state=await page.evaluate(async()=>{const db=await import('/db.js');return {tasks:await db.readTasks(),wishes:await db.readWishes()};});
  assert.ok(state.tasks.some(task=>task.name==='コーヒー豆'&&task.list==='shopping'&&task.dueAt));assert.equal(state.wishes.length,0);assert.equal(await page.locator('.wish-row').count(),0);
  assert.deepEqual(errors,[]);console.log('Headings, add-to-done, shopping routines, shopping filters, and wishlist flow OK');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
