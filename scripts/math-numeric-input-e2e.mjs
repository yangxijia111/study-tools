import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {root,benchDir,inside,buildsReady,localEnv} from './lib.mjs';
import {waitForBoot} from './wait-for-boot.mjs';

// 本执行器只使用现有 Playwright Electron 集成；正式验收仅通过可见 GUI 操作。
const args=process.argv.slice(2);
for(const arg of args) if(arg!=='--preflight'&&!arg.startsWith('--run-id=')) throw new Error(`未知参数：${arg}`);
const ids=args.filter(arg=>arg.startsWith('--run-id='));
assert(ids.length<=1,'--run-id 只能指定一次');
const runId=ids[0]?.slice('--run-id='.length)??new Date().toISOString().replace(/\D/g,'');
assert(/^\d{17}$/.test(runId),'run-id 必须为 17 位时间戳');
const evidence=inside('artifacts','math-numeric-input',runId);
const profile=inside(evidence,'profile');
const temporary=inside(evidence,'tmp');
const launchArgs=[root,`--study-data=${path.relative(root,profile)}`];
if(args.includes('--preflight')){
 console.log(JSON.stringify({runId,evidence,profile,temporary,launchArgs,buildsPresent:buildsReady(),buildFreshnessVerified:false,desktopStarted:false},null,2));
 process.exit(0);
}
assert(buildsReady(),'请先等待主控确认本轮数学构建完成');
assert(!fs.existsSync(evidence),'必须使用全新证据目录，不得覆盖旧结果');
for(const folder of [evidence,profile,temporary]) fs.mkdirSync(folder,{recursive:true});
const env=localEnv({TEMP:temporary,TMP:temporary,TMPDIR:temporary,
 npm_config_cache:inside(evidence,'cache','npm'),npm_config_devdir:inside(evidence,'cache','node-gyp'),
 ELECTRON_CACHE:inside(evidence,'cache','electron'),ELECTRON_BUILDER_CACHE:inside(evidence,'cache','electron-builder'),
 PLAYWRIGHT_BROWSERS_PATH:inside(evidence,'cache','playwright')});
for(const key of ['TEMP','TMP','TMPDIR']) process.env[key]=temporary;
const require=createRequire(path.join(benchDir,'package.json'));
const qa=createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const {_electron}=qa('playwright');
const {expect}=qa('@playwright/test');
const checks=[];
const actions=[];
const observations=[];
const pageErrors=[];
const consoleErrors=[];
const logs=[];
let app;
let page;
let child;
let runtimePaths;
let applicationClosed=false;
let activeCheck='准备';
let lastObservation=null;

async function observe(name,target=page){
 const index=String(observations.length+1).padStart(3,'0');
 const file=path.join(evidence,`${index}-${name.replace(/[^\p{L}\p{N}-]/gu,'-')}.png`);
 const snapshot=[];
 for(const input of await target.locator('input[type="number"], input[type="range"]').all()){
  snapshot.push({label:await input.getAttribute('aria-label'),type:await input.getAttribute('type'),value:await input.inputValue(),
   min:await input.getAttribute('min'),max:await input.getAttribute('max'),step:await input.getAttribute('step')});
 }
 await target.screenshot({path:file});
 const record={name,url:target.url(),screenshot:file,inputs:snapshot};
 observations.push(record);lastObservation=record;
 return record;
}
async function action(name,operation,verify=async()=>{},target=page){
 if(!lastObservation||lastObservation.url!==target.url()) await observe(`${name}-前`,target);
 const record={name,check:activeCheck,before:lastObservation.screenshot};actions.push(record);
 try{
  await operation();
  record.after=(await observe(`${name}-后`,target)).screenshot;
  await verify();
 }catch(error){
  record.error=String(error.stack??error);
  try{record.after=(await observe(`${name}-异常`,target)).screenshot;}catch{}
  throw error;
 }
}
async function check(name,operation){
 activeCheck=name;const start=Date.now();const first=observations.length;
 try{await operation();checks.push({name,domPassed:true,durationMs:Date.now()-start,screenshots:observations.slice(first).map(item=>item.screenshot)});console.log(`DOM PASS ${name}`);return true;}
 catch(error){checks.push({name,domPassed:false,error:String(error.stack??error),screenshots:observations.slice(first).map(item=>item.screenshot)});console.error(`DOM FAIL ${name}: ${error.message}`);return false;}
}
const numeric=name=>page.getByRole('spinbutton',{name:`${name}数值`,exact:true});
const slider=name=>page.getByRole('slider',{name,exact:true});
async function fill(name,value){
 const input=numeric(name);const before=await input.boundingBox();
 await input.scrollIntoViewIfNeeded();const after=await input.boundingBox();
 if(!before||!after||before.x!==after.x||before.y!==after.y) await observe(`输入-${name}-滚动后初态`);
 await action(`输入-${name}-${value||'空'}`,()=>input.fill(value),()=>expect(input).toHaveValue(value));
}
async function press(name,key){await action(`按键-${name}-${key}`,()=>numeric(name).press(key));}
async function selectLesson(title,id){
 const catalog=page.locator('#course-catalog');
 if(!await catalog.isVisible()) await action('展开课程目录',()=>page.getByRole('button',{name:/更换知识点/}).click());
 await action(`搜索-${id}`,()=>page.getByRole('searchbox',{name:'搜索高数知识点',exact:true}).fill(title));
 const card=catalog.locator('button.lesson-card').filter({hasText:title});
 await expect(card).toHaveCount(1);
 await action(`选择-${id}`,()=>card.click(),()=>expect(page.getByTestId('lesson-guide')).toHaveAttribute('data-lesson-id',id));
}
async function mode(name){
 await action(`切换模式-${name}`,()=>page.getByRole('navigation',{name:'实验模式'}).getByRole('button',{name,exact:true}).click());
}

try{
 app=await _electron.launch({executablePath:require('electron'),args:launchArgs,cwd:root,env,timeout:45000});
 child=app.process();
 child.stdout?.on('data',chunk=>logs.push(chunk.toString()));
 child.stderr?.on('data',chunk=>logs.push(chunk.toString()));
 const watch=target=>{
  target.setDefaultTimeout(7000);
  target.on('pageerror',error=>pageErrors.push({check:activeCheck,url:target.url(),message:error.message}));
  target.on('console',message=>{if(message.type()==='error')consoleErrors.push({check:activeCheck,url:target.url(),message:message.text()});});
 };
 app.context().on('page',watch);for(const target of app.context().pages()) watch(target);
 runtimePaths=await app.evaluate(({app})=>Object.fromEntries(['appData','userData','sessionData','temp','downloads','crashDumps'].map(key=>[key,app.getPath(key)])));
 assert.deepEqual(Object.fromEntries(Object.entries(runtimePaths).map(([key,value])=>[key,path.resolve(value)])),{
  appData:profile,userData:path.join(profile,'browser'),sessionData:path.join(profile,'browser'),
  temp:path.join(profile,'tmp'),downloads:path.join(profile,'exports'),crashDumps:path.join(profile,'crashes'),
 });
 const hub=await waitForBoot(app,45000);
 // 准备阶段未预置数学状态，也未执行任何被测输入行为。
 console.log('环境准备完成，正式测试开始。独立 profile 已验证，后续仅通过可见 GUI 进行交互。');
 await observe('工作台入口',hub);
 const opened=await check('可见数学入口与积分课程',async()=>{
  const card=hub.locator('.module-card').filter({has:hub.getByRole('heading',{name:'数学实验室',exact:true})});
  await action('打开二维数学',()=>card.getByRole('button',{name:'章节与二维实验',exact:true}).click(),async()=>{},hub);
  await expect.poll(()=>app.context().pages().some(target=>target.url().startsWith('study://math/'))).toBe(true);
  page=app.context().pages().find(target=>target.url().startsWith('study://math/'));
  assert(page,'未出现数学页面');
  await expect(page.getByRole('button',{name:'按章节学习',exact:true})).toBeVisible({timeout:30000});
  await expect.poll(async()=>{const bounds=await page.locator('html').boundingBox();return bounds?.width??0;},{timeout:30000}).toBeGreaterThan(0);
  await observe('二维初始');
  await selectLesson('把曲线下面分成小矩形','integral-riemann');
  await expect(numeric('积分起点 a')).toHaveValue('0');
  await expect(numeric('积分终点 b')).toHaveValue('2');
  await expect(numeric('积分分割数 n')).toHaveValue('4');
 });
 if(opened){
  await check('积分 a b n 精确输入与即时读数',async()=>{
   await fill('积分起点 a','-1.25');await expect(slider('积分起点 a')).toHaveValue('-1.25');
   await fill('积分终点 b','1.25');await expect(slider('积分终点 b')).toHaveValue('1.25');
   await fill('积分分割数 n','4');
   await action('中点取样键盘选择',()=>page.getByRole('combobox',{name:'积分取样方式'}).press('End'));
   await expect(page.getByLabel('黎曼和',{exact:true})).toHaveText('1.2207031');
  });
  await check('滑块键盘与鼠标拖动仍即时同步',async()=>{
   const range=slider('积分分割数 n');
   const before=Number(await range.inputValue());
   await action('分割滑块键盘右移',()=>range.press('ArrowRight'));
   await expect(numeric('积分分割数 n')).toHaveValue(String(before+1));
   await range.scrollIntoViewIfNeeded();await observe('拖动前可见滑块');
   const box=await range.boundingBox();assert(box,'滑块无可见位置');
   await action('鼠标拖动积分分割滑块',async()=>{
    await page.mouse.move(box.x+box.width*0.3,box.y+box.height/2);await page.mouse.down();
    await page.mouse.move(box.x+box.width*0.55,box.y+box.height/2,{steps:5});await page.mouse.up();
   });
   const actual=await range.inputValue();assert.notEqual(actual,String(before+1));
   await expect(numeric('积分分割数 n')).toHaveValue(actual);assert(Number.isInteger(Number(actual)));
  });
  await check('空草稿恢复与积分边界钳制',async()=>{
   const accepted=await numeric('积分起点 a').inputValue();
   await fill('积分起点 a','');await expect(slider('积分起点 a')).toHaveValue(accepted);
   await action('失焦恢复空起点',()=>numeric('积分终点 b').click());await expect(numeric('积分起点 a')).toHaveValue(accepted);
   await fill('积分终点 b','12');await press('积分终点 b','Enter');await expect(numeric('积分终点 b')).toHaveValue('10');
   await fill('积分分割数 n','4.7');await press('积分分割数 n','Enter');await expect(numeric('积分分割数 n')).toHaveValue('5');
   await fill('积分分割数 n','9999');await press('积分分割数 n','Enter');await expect(numeric('积分分割数 n')).toHaveValue('200');
  });
  await check('Escape 取消、交换与本课重置同步',async()=>{
   const accepted=await numeric('积分起点 a').inputValue();
   await fill('积分起点 a','42');await press('积分起点 a','Escape');await expect(numeric('积分起点 a')).toHaveValue(accepted);
   await fill('积分起点 a','0.35');await fill('积分终点 b','1.25');
   const sum=Number(await page.getByLabel('黎曼和',{exact:true}).innerText());
   await action('交换积分方向',()=>page.getByRole('button',{name:'交换积分方向',exact:true}).click());
   await expect(numeric('积分起点 a')).toHaveValue('1.25');await expect(numeric('积分终点 b')).toHaveValue('0.35');
   assert(Math.abs(Number(await page.getByLabel('黎曼和',{exact:true}).innerText())+sum)<1e-6);
   await action('重置积分课程',()=>page.getByRole('button',{name:'重置本课实验',exact:true}).click());
   await expect(numeric('积分起点 a')).toHaveValue('0');await expect(numeric('积分终点 b')).toHaveValue('2');await expect(numeric('积分分割数 n')).toHaveValue('4');
  });
  await check('切换课程同步 a b n',async()=>{
   await selectLesson('积分是 0，面积也一定是 0 吗？','integral-signed-area');
   await expect(numeric('积分起点 a')).toHaveValue('-1');await expect(numeric('积分终点 b')).toHaveValue('1');await expect(numeric('积分分割数 n')).toHaveValue('8');
  });
  await check('函数参数直接输入非刻度小数',async()=>{
   await selectLesson('拖动参数，读懂函数图像','function-parameters');
   await fill('参数 a','2.35');await expect(slider('参数 a')).toHaveValue('2.35');
  });
  await check('导数和极限直接输入实际距离',async()=>{
   await mode('导数');await fill('观察点 x0','1.25');await fill('减小 Delta x','0.003');
   assert(Math.abs(Number(await slider('减小 Delta x').inputValue())+Math.log10(0.003))<1e-10);
   await action('导数换左侧',()=>page.getByRole('button',{name:'切换到左侧',exact:true}).click());
   await expect(numeric('减小 Delta x')).toHaveValue('0.003');
   await mode('极限');await fill('极限接近程度','0.003');
   assert(Math.abs(Number(await slider('极限接近程度').inputValue())+Math.log10(0.003))<1e-10);
  });
  await check('Taylor 与 Newton 整数及小数输入',async()=>{
   await mode('Taylor');await fill('Taylor 展开中心','0.25');await fill('Taylor 阶数','4');await expect(slider('Taylor 阶数')).toHaveValue('4');
   await mode('Newton');await fill('Newton 初始值','2.35');await expect(slider('Newton 初始值')).toHaveValue('2.35');
   await fill('Newton 迭代步数','3');await action('Newton 增加一步',()=>page.getByRole('button',{name:'增加一步',exact:true}).click());
   await expect(numeric('Newton 迭代步数')).toHaveValue('4');
  });
  await check('小窗口二维控件可见且无页面横向溢出',async()=>{
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,700));
   await observe('二维小窗口');
   await expect(numeric('Newton 初始值')).toBeVisible();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'二维页面横向溢出');
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));
   await observe('二维恢复窗口');
  });
  await check('三维曲面和空间坐标精确输入',async()=>{
   await action('打开三维空间',()=>page.getByRole('link',{name:/打开三维空间实验室/}).click());
   await expect(page.getByRole('heading',{name:'三维空间实验室',exact:true})).toBeVisible();
   await expect(page.locator('.space-canvas canvas')).toBeVisible();
   await fill('曲面参数','2.35');await expect(slider('曲面参数')).toHaveValue('2.35');await expect(page.getByLabel('曲面方程',{exact:true})).toContainText('5.52');
   await fill('空间点 x','-1.25');await expect(slider('空间点 x')).toHaveValue('-1.25');await expect(page.getByLabel('空间点坐标',{exact:true})).toContainText('(-1.25,');
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,700));
   await numeric('空间点 x').scrollIntoViewIfNeeded();await observe('三维小窗口');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'三维页面横向溢出');
  });
 }
}catch(error){checks.push({name:activeCheck,domPassed:false,error:String(error.stack??error)});}
finally{
 if(app){
  try{await app.close();await expect.poll(()=>child.exitCode!==null||child.signalCode!==null).toBe(true);applicationClosed=child.exitCode===0&&child.signalCode===null;}
  catch(error){checks.push({name:'关闭隔离应用',domPassed:false,error:String(error.stack??error)});}
 }
 let residual=null;
 try{
  const command='$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process | Where-Object { $_.Name -match "^(electron|study-tools|学习工作台)(\\.exe)?$" } | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
  const query=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:20000,windowsHide:true,env});
  assert.equal(query.status,0,query.stderr);const decoded=query.stdout.trim()?JSON.parse(query.stdout.replace(/^\uFEFF/,'')):[];
  const processes=Array.isArray(decoded)?decoded:[decoded];const needle=profile.toLowerCase().replaceAll('\\','/');
  residual=processes.filter(item=>item.ProcessId===child?.pid||String(item.CommandLine??'').toLowerCase().replaceAll('\\','/').includes(needle));
 }catch(error){logs.push(`隔离进程查询失败：${error.stack??error}`);}
 const result={runId,evidence,profile,setup:{freshProfile:true,seededMathState:false,runtimePaths},checks,actions,observations,
  visualReviewRequired:true,visualReviewCompleted:false,pageErrors,consoleErrors,
  applicationClosed,exitCode:child?.exitCode??null,signal:child?.signalCode??null,residual};
 fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify(result,null,2));
 fs.writeFileSync(path.join(evidence,'electron.log'),logs.join(''));
 const failed=checks.some(item=>!item.domPassed)||pageErrors.length>0||consoleErrors.length>0||!applicationClosed||!Array.isArray(residual)||residual.length>0;
 console.log(JSON.stringify({evidence,checks:checks.length,domPassed:checks.filter(item=>item.domPassed).length,pageErrors,consoleErrors,applicationClosed,residual,visualReviewRequired:true},null,2));
 if(failed) process.exitCode=1;
}
