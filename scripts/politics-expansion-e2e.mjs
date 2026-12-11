import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {root,benchDir,inside,buildsReady,localEnv} from './lib.mjs';
import {waitForBoot} from './wait-for-boot.mjs';

// 政治扩充桌面验收：准备阶段仅给独立考点安排到期；正式阶段全部交互走可见 GUI。
const args=process.argv.slice(2);
for(const arg of args) if(arg!=='--preflight'&&!arg.startsWith('--run-id=')) throw new Error(`未知参数：${arg}`);
const ids=args.filter(arg=>arg.startsWith('--run-id='));
assert(ids.length<=1,'--run-id 只能指定一次');
const runId=ids[0]?.slice('--run-id='.length)??new Date().toISOString().replace(/\D/g,'');
assert(/^\d{17}$/.test(runId),'run-id 必须为17位时间戳');
const evidence=inside('artifacts','politics-expansion',runId);
const profile=inside(evidence,'profile');
const temporary=inside(evidence,'tmp');
const politicsDir=inside('2026_10_25_Politics');
const baseFiles=['sources.js','courses.js','exam-config.js','points-maodang.js','points-xigai.js','questions-maodang.js','questions-xigai.js','shortanswers.js','materials.js','contrasts.js','structures.js','foundations-maodang.js','foundations-xigai.js'];
const expansionFiles=['expansion-maodang.js','expansion-xigai.js'];
const requiredFiles=[...baseFiles,...expansionFiles].map(file=>inside(politicsDir,'content',file));
const launchArgs=[root,`--study-data=${path.relative(root,profile)}`];
if(args.includes('--preflight')){
 console.log(JSON.stringify({runId,evidence,profile,temporary,launchArgs,buildsPresent:buildsReady(),
  missingSources:requiredFiles.filter(file=>!fs.existsSync(file)),desktopStarted:false,formalTestingStarted:false},null,2));
 process.exit(0);
}
assert(buildsReady(),'工作台静态产物缺失，请由主控确认构建');
assert(!fs.existsSync(evidence),'必须使用全新证据目录，不得覆盖旧结果');
for(const file of requiredFiles) assert(fs.existsSync(file),`扩充尚未交付：${file}`);
const require=createRequire(path.join(benchDir,'package.json'));
const qa=createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const {_electron}=qa('playwright');
const {expect}=qa('@playwright/test');
const {createPoliticsStore}=require(inside('desktop/politics-store.cjs'));
const window={};const context=vm.createContext({window});
for(const file of baseFiles) vm.runInContext(fs.readFileSync(inside(politicsDir,'content',file),'utf8'),context,{filename:file});
const beforeExpansion=JSON.parse(JSON.stringify(window));
for(const file of expansionFiles) vm.runInContext(fs.readFileSync(inside(politicsDir,'content',file),'utf8'),context,{filename:file});
const content=JSON.parse(JSON.stringify(window));
const chapters=content.POLITICS_COURSES.flatMap(course=>course.chapters.map(chapter=>({...chapter,courseId:course.id})));
const previousReady=new Set(beforeExpansion.POLITICS_COURSES.flatMap(course=>course.chapters).filter(chapter=>chapter.status==='ready').map(chapter=>chapter.id));
const addedChapters=chapters.filter(chapter=>chapter.status==='ready'&&!previousReady.has(chapter.id));
assert.equal(addedChapters.length,25,'本批应新增25个可学目录项');
const points=[...content.POLITICS_POINTS_MAODANG,...content.POLITICS_POINTS_XIGAI];
const questions=[...content.POLITICS_QUESTIONS_MAODANG,...content.POLITICS_QUESTIONS_XIGAI];
const scenarios=content.POLITICS_COURSES.map(course=>{
 const courseChapters=addedChapters.filter(chapter=>chapter.courseId===course.id);
 const chapter=courseChapters.find(item=>item.id.endsWith('-3'))??courseChapters[0];
 const chapterPoints=points.filter(point=>point.chapterId===chapter.id);
 assert(chapterPoints.length>=2,`${chapter.id} 需要分别用于首学与独立闭卷的两个考点`);
 return {courseId:course.id,chapter,learnPoint:chapterPoints[0],reviewPoint:chapterPoints[1]};
});
for(const folder of [evidence,profile,temporary]) fs.mkdirSync(folder,{recursive:true});
const env=localEnv({TEMP:temporary,TMP:temporary,TMPDIR:temporary,
 npm_config_cache:inside(evidence,'cache','npm'),npm_config_devdir:inside(evidence,'cache','node-gyp'),
 ELECTRON_CACHE:inside(evidence,'cache','electron'),ELECTRON_BUILDER_CACHE:inside(evidence,'cache','electron-builder'),
 PLAYWRIGHT_BROWSERS_PATH:inside(evidence,'cache','playwright')});
for(const key of ['TEMP','TMP','TMPDIR']) process.env[key]=temporary;
const protectedFiles=[...requiredFiles,inside(politicsDir,'app.js'),inside(politicsDir,'index.html'),inside(politicsDir,'style.css'),
 inside('desktop/politics-store.cjs'),inside('desktop/politics-preload.cjs'),
 ...['politics-content.test.cjs','politics-learning.test.cjs','politics-draft-session.test.cjs','politics-store.test.cjs'].map(file=>inside('tests',file)),
 ...['politics-expansion-e2e.mjs','politics-e2e.mjs','lib.mjs','wait-for-boot.mjs'].map(file=>inside('scripts',file))];
const hashes=()=>Object.fromEntries(protectedFiles.map(file=>[path.relative(root,file),createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
const beforeHashes=hashes();
const storeFile=inside(profile,'politics','politics.json');
const readStore=()=>JSON.parse(fs.readFileSync(storeFile,'utf8'));
const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);
const seedStore=createPoliticsStore({dataDir:inside(profile,'politics'),now:()=>yesterday});
for(const {reviewPoint} of scenarios) await seedStore.schedulePoint({pointId:reviewPoint.id,days:1,reason:'隔离验收准备：只安排到期，不预置回答或评级'});
const seeded=readStore();
assert.deepEqual(seeded.recallAnswers,[]);assert.deepEqual(seeded.quizAnswers,[]);assert.deepEqual(seeded.reviewLog,{});
for(const state of Object.values(seeded.pointStates)){
 assert.equal(state.readingDone,false);assert.equal(state.recallDone,false);assert.equal(state.review.lastResult,null);
}
fs.writeFileSync(path.join(evidence,'setup.json'),JSON.stringify({seededDueOnly:true,
 seededPointIds:scenarios.map(item=>item.reviewPoint.id),seededRecallAnswers:0,seededQuizAnswers:0,seededRatings:0,
 noFirstLearnCompleted:true,addedChapters:addedChapters.map(({id})=>id),beforeHashes},null,2));
const checks=[];const actions=[];const observations=[];const pageErrors=[];const consoleErrors=[];const logs=[];
let app;let page;let child;let runtimePaths;let applicationClosed=false;let activeCheck='准备';let lastObservation;

async function observe(name,target=page){
 const file=path.join(evidence,`${String(observations.length+1).padStart(3,'0')}-${name.replace(/[^\p{L}\p{N}-]/gu,'-')}.png`);
 const body=await target.locator('body').innerText();
 const tabs=app.context().pages().filter(item=>!item.isClosed()).map(item=>item.url());
 await target.screenshot({path:file});
 const record={name,check:activeCheck,url:target.url(),tabs,screenshot:file,body};
 observations.push(record);lastObservation=record;return record;
}
async function action(name,operation,verify=async()=>{},target=page){
 if(!lastObservation||lastObservation.url!==target.url()) await observe(`${name}-前`,target);
 const record={name,check:activeCheck,before:lastObservation.screenshot,target:target.url()};actions.push(record);
 try{
  assert(app.context().pages().includes(target)&&!target.isClosed(),'当前目标必须为实际存在的页面');
  await operation();await verify();record.after=(await observe(`${name}-后`,target)).screenshot;
 }catch(error){record.error=String(error.stack??error);try{record.after=(await observe(`${name}-异常`,target)).screenshot;}catch{}throw error;}
}
async function check(name,operation){
 activeCheck=name;const started=Date.now();const first=observations.length;
 try{await observe(`${name}-初态`);await operation();checks.push({name,domPassed:true,durationMs:Date.now()-started,screenshots:observations.slice(first).map(item=>item.screenshot)});console.log(`DOM PASS ${name}`);return true;}
 catch(error){try{await observe(`${name}-失败`);}catch{}checks.push({name,domPassed:false,error:String(error.stack??error),screenshots:observations.slice(first).map(item=>item.screenshot)});console.error(`DOM FAIL ${name}: ${error.message}`);return false;}
}
async function tab(name){await action(`切换-${name}`,()=>page.locator('.po-tabs').getByRole('button',{name,exact:true}).click());}
async function openChapter(chapter){
 await tab('系统学习');
 const course=content.POLITICS_COURSES.find(item=>item.id===chapter.courseId);
 const heading=page.getByRole('heading',{level:2,name:`${course.name}（${course.shortName}）`,exact:true});
 await expect(heading).toHaveCount(1);
 const card=heading.locator('xpath=following-sibling::div[1]').locator('.po-card').filter({has:page.getByRole('heading',{name:chapter.title,exact:true})});
 await expect(card).toHaveCount(1);
 await action(`打开-${chapter.id}`,()=>card.getByRole('button',{name:'进入章节',exact:true}).click(),()=>expect(page.locator('#view h1')).toHaveText(chapter.title));
}
async function openPoint(point){
 const card=page.locator('.po-grid article').filter({has:page.getByRole('heading',{name:point.title,exact:true})});
 await action(`打开-${point.id}`,()=>card.click(),()=>expect(page.locator('#view h1')).toHaveText(point.title));
}
const today=(days=0)=>{const date=new Date();date.setDate(date.getDate()+days);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;};
async function locked(point){
 await expect(page.locator('#view h1')).toHaveText(`闭卷复测 · ${point.title}`);
 await expect(page.getByTestId('review-answer')).toHaveCount(point.recall.length);
 await expect(page.getByTestId('review-reference')).toBeHidden();await expect(page.getByTestId('review-reference')).toBeEmpty();
 await expect(page.locator('#view .po-ref, #view .po-compare')).toHaveCount(0);
 await expect(page.locator('[data-testid^="review-grade-"]')).toHaveCount(0);
 const text=await page.locator('#view').textContent();
 for(const line of point.recall.flatMap(item=>[...item.reference,...item.commonMisses])) assert(!text.includes(line),`闭卷提交前泄露参考：${point.id}`);
}

try{
 app=await _electron.launch({executablePath:require('electron'),args:launchArgs,cwd:root,env,timeout:45000});child=app.process();
 child.stdout?.on('data',chunk=>logs.push(chunk.toString()));child.stderr?.on('data',chunk=>logs.push(chunk.toString()));
 const watch=target=>{target.setDefaultTimeout(7000);target.on('pageerror',error=>pageErrors.push({check:activeCheck,url:target.url(),message:error.message}));target.on('console',message=>{if(message.type()==='error')consoleErrors.push({check:activeCheck,url:target.url(),message:message.text()});});};
 app.context().on('page',watch);for(const target of app.context().pages()) watch(target);
 runtimePaths=await app.evaluate(({app})=>Object.fromEntries(['appData','userData','sessionData','temp','downloads','crashDumps'].map(key=>[key,app.getPath(key)])));
 assert.deepEqual(Object.fromEntries(Object.entries(runtimePaths).map(([key,value])=>[key,path.resolve(value)])),{
  appData:profile,userData:path.join(profile,'browser'),sessionData:path.join(profile,'browser'),temp:path.join(profile,'tmp'),downloads:path.join(profile,'exports'),crashDumps:path.join(profile,'crashes'),
 });
 const hub=await waitForBoot(app,45000);page=hub;
 console.log('环境准备完成，正式测试开始。仅预置两个到期安排，无预存回答、首学完成或评级；后续只操作可见GUI。');
 const opened=await check('工作台可见政治入口',async()=>{
  const card=hub.locator('.module-card').filter({has:hub.getByRole('heading',{name:'政治理论',exact:true})});
  await action('进入政治学习空间',()=>card.getByRole('button',{name:/进入学习空间/}).click(),async()=>{},hub);
  await expect.poll(()=>app.context().pages().some(target=>target.url().startsWith('study://politics/'))).toBe(true);
  page=app.context().pages().find(target=>target.url().startsWith('study://politics/'));
  await expect(page.locator('#view h1')).toHaveText('政治理论 · 学习首页',{timeout:30000});
  await expect.poll(async()=>{const bounds=await page.locator('html').boundingBox();return bounds?.width??0;},{timeout:30000}).toBeGreaterThan(0);
  await observe('政治首页');
  const summary=page.getByTestId('home-content-coverage');
  await expect(summary).toContainText(`已开放章节目录项 ${chapters.length}/${chapters.length}`);
  await expect(summary).toContainText(`当前可学考点 ${points.length} 个`);await expect(summary).toContainText(`客观题 ${questions.length} 道`);
  await expect(summary).toContainText('内容开放不等于教材全覆盖或考试覆盖');
 });
 if(opened){
  for(const chapter of addedChapters) await check(`新增章节可打开-${chapter.id}`,async()=>{
   await openChapter(chapter);const chapterPoints=points.filter(point=>point.chapterId===chapter.id);
   await expect(page.locator('.po-grid .po-card')).toHaveCount(chapterPoints.length);
   for(const section of chapter.sections) await expect(page.getByRole('heading',{level:2,name:section.title,exact:true})).toBeVisible();
   await expect(page.getByTestId('chapter-progress')).toContainText(`0/${chapterPoints.length}`);
   await observe(`章节已打开-${chapter.id}`);
  });
  for(const scenario of scenarios){
   const {chapter,learnPoint,reviewPoint,courseId}=scenario;
   await check(`新增章首学与配套练习闭环-${courseId}`,async()=>{
    await openChapter(chapter);await openPoint(learnPoint);
    await expect(page.locator('.po-keypoint .po-locator').first()).toContainText(learnPoint.keyPoints[0].sourceId);
    await expect(page.getByTestId('point-finish')).toHaveCount(0);
    for(const [index,recall] of learnPoint.recall.entries()){
     const card=page.locator(`#recall-${recall.id}`);
     await expect(card.locator('.po-compare')).toHaveCount(0);
     await action(`首学作答-${recall.id}`,()=>card.locator('textarea').first().fill(`独立学习回答${index+1}：${learnPoint.title}，说明核心概念并与相关条件区分。`));
     await action(`首学提交-${recall.id}`,()=>card.getByRole('button',{name:'提交回答',exact:true}).click(),()=>expect(card.locator('.po-compare')).toBeVisible());
    }
    await action(`标记阅读-${learnPoint.id}`,()=>page.getByTestId('point-reading-done').click(),()=>expect(page.getByTestId('point-finish')).toBeVisible());
    await action(`完成首学-${learnPoint.id}`,()=>page.getByTestId('point-finish').click(),()=>expect(page.getByTestId('point-finished')).toBeVisible());
    const learned=readStore();assert.equal(learned.pointStates[learnPoint.id].readingDone,true);assert.equal(learned.pointStates[learnPoint.id].recallDone,true);
    assert.equal(learned.pointStates[learnPoint.id].review.due,today(1));
    const recalls=learned.recallAnswers.filter(item=>item.pointId===learnPoint.id);assert.equal(recalls.length,learnPoint.recall.length);
    for(const record of recalls){assert.equal(record.mode,'first');assert.equal(record.contentVersion,'v1.1.0');}
    await action(`配套练习-${learnPoint.id}`,()=>page.getByTestId('point-practice').click(),()=>expect(page.locator('#quiz-filter-point')).toHaveValue(learnPoint.id));
    const question=questions.find(item=>item.pointIds.includes(learnPoint.id));assert(question);
    const quiz=page.locator(`#quiz-${question.id}`);await expect(quiz).toBeVisible();
    for(const option of question.options.filter(item=>item.correct)) await action(`选择-${question.id}-${option.key}`,()=>quiz.locator(`input[value="${option.key}"]`).check());
    const before=readStore().quizAnswers;
    await action(`练习提交-${question.id}`,()=>quiz.getByTestId('quiz-submit').click(),()=>expect(quiz.getByTestId('quiz-verdict')).toContainText('判定：正确'));
    const after=readStore();assert.equal(after.quizAnswers.length,before.length+1);assert.deepEqual(after.quizAnswers.slice(0,before.length),before);
    assert.equal(after.quizAnswers.at(-1).questionId,question.id);assert.equal(after.quizAnswers.at(-1).correct,true);
    // 既有界面用判定替换提交按钮；按钮移除且选项锁定，不能再次提交同一次作答。
    await expect(quiz.getByTestId('quiz-submit')).toHaveCount(0);await expect(quiz.getByTestId('quiz-save-status')).toHaveText('本次作答已保存。');
    for(const input of await quiz.locator('input').all()) await expect(input).toBeDisabled();
    assert.deepEqual(readStore().quizAnswers,after.quizAnswers,'显示已保存结果与锁定控件不能再次追加作答');await observe(`首学练习完成-${courseId}`);
   });
   await check(`新增章独立闭卷与排期闭环-${courseId}`,async()=>{
    await tab('闭卷复习');
    const entry=page.getByTestId('review-start').filter({hasText:'闭卷复测'}).and(page.locator(`[data-point-id="${reviewPoint.id}"]`));
    await action(`开始闭卷-${reviewPoint.id}`,()=>entry.click(),()=>locked(reviewPoint));
    const baseline=readStore();
    await action(`空答拦截-${reviewPoint.id}`,()=>page.getByTestId('review-submit-all').click(),()=>expect(page.getByTestId('review-save-status')).toContainText('请完成所有回忆回答'));
    await locked(reviewPoint);assert.deepEqual(readStore().recallAnswers,baseline.recallAnswers);
    for(const [index,recall] of reviewPoint.recall.entries()) await action(`闭卷填写-${recall.id}`,()=>page.getByTestId('review-answer').nth(index).fill(`闭卷独立回答${index+1}：${reviewPoint.title}；依据问题区分条件与结论。`));
    await locked(reviewPoint);
    await action(`提交闭卷-${reviewPoint.id}`,()=>page.getByTestId('review-submit-all').click(),()=>expect(page.getByTestId('review-reference')).toBeVisible());
    const submitted=readStore();const newRecords=submitted.recallAnswers.slice(baseline.recallAnswers.length);
    assert.equal(newRecords.length,reviewPoint.recall.length);
    assert.deepEqual(submitted.recallAnswers.slice(0,baseline.recallAnswers.length),baseline.recallAnswers);
    for(const record of newRecords){assert.equal(record.pointId,reviewPoint.id);assert.equal(record.mode,'delayed');assert.equal(record.contentVersion,'v1.1.0');assert.equal(record.hintLevel,0);assert.equal(record.cantAnswer,false);}
    await expect(page.getByTestId('review-reference').locator('.po-ref')).toHaveCount(reviewPoint.recall.length);
    for(const recall of reviewPoint.recall) for(const line of recall.reference) await expect(page.getByTestId('review-reference')).toContainText(line);
    assert.deepEqual(submitted.reviewLog,baseline.reviewLog);assert.deepEqual(submitted.pointStates[reviewPoint.id].review,baseline.pointStates[reviewPoint.id].review);
    await observe(`闭卷已对照-${courseId}`);
    await action(`闭卷反馈-${reviewPoint.id}`,()=>page.getByTestId('review-grade-remember').click(),()=>expect(page.getByTestId('review-due')).toContainText(today(3)));
    const graded=readStore();assert.equal(graded.pointStates[reviewPoint.id].review.box,1);assert.equal(graded.pointStates[reviewPoint.id].review.lastResult,'remember');assert.equal(graded.pointStates[reviewPoint.id].review.due,today(3));
    assert.equal(graded.reviewLog[today()],(baseline.reviewLog[today()]??0)+1);
    await expect(page.getByTestId('review-grade-remember')).toBeDisabled();
    await action(`返回闭卷队列-${reviewPoint.id}`,()=>page.getByRole('button',{name:'返回队列继续复习',exact:true}).click());
    await expect(page.locator(`[data-testid="review-start"][data-point-id="${reviewPoint.id}"]`)).toHaveCount(0);
    await observe(`闭卷排期完成-${courseId}`);
   });
  }
  await check('旧章节练习与来源继续可用',async()=>{
   const chapter=chapters.find(item=>item.id==='ch-mg-2');await openChapter(chapter);
   await expect(page.locator('.po-grid .po-card')).toHaveCount(13);
   const point=points.find(item=>item.id==='mg-pt-guoqing');await openPoint(point);
   await expect(page.locator('.po-keypoint .po-locator').first()).toContainText('S1');
   await action('旧考点配套练习',()=>page.getByTestId('point-practice').click());
   const quiz=page.locator('#quiz-q-mg-001');await expect(quiz).toBeVisible();
   await action('旧题选择A',()=>quiz.locator('input[value="A"]').check());
   await action('旧题提交',()=>quiz.getByTestId('quiz-submit').click(),()=>expect(quiz.getByTestId('quiz-verdict')).toContainText('判定：正确'));
   assert(readStore().quizAnswers.some(item=>item.questionId==='q-mg-001'&&item.correct));await observe('旧章节回归完成');
  });
 }
}catch(error){checks.push({name:activeCheck,domPassed:false,error:String(error.stack??error)});console.error(error);}
finally{
 if(app) try{await app.close();await expect.poll(()=>child.exitCode!==null||child.signalCode!==null).toBe(true);applicationClosed=child.exitCode===0&&child.signalCode===null;}catch(error){checks.push({name:'关闭隔离应用',domPassed:false,error:String(error.stack??error)});}
 let residual=null;
 try{
  const command='$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process | Where-Object { $_.Name -match "^(electron|study-tools|学习工作台)(\\.exe)?$" } | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
  const query=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:20000,windowsHide:true,env});
  assert.equal(query.status,0,query.stderr);const decoded=query.stdout.trim()?JSON.parse(query.stdout.replace(/^\uFEFF/,'')):[];const processes=Array.isArray(decoded)?decoded:[decoded];
  const needle=profile.toLowerCase().replaceAll('\\','/');const relative=path.relative(root,profile).toLowerCase().replaceAll('\\','/');
  residual=processes.filter(item=>item.ProcessId===child?.pid||[needle,relative].some(value=>String(item.CommandLine??'').toLowerCase().replaceAll('\\','/').includes(value)));
 }catch(error){logs.push(`隔离进程查询失败：${error.stack??error}`);}
 const afterHashes=hashes();const integrity=JSON.stringify(beforeHashes)===JSON.stringify(afterHashes);
 const result={runId,evidence,profile,setup:{freshProfile:true,seededDueOnly:true,seededPointIds:scenarios.map(item=>item.reviewPoint.id),runtimePaths},
  checks,actions,observations,pageErrors,consoleErrors,visualReviewRequired:true,visualReviewCompleted:false,
  beforeHashes,afterHashes,integrity,applicationClosed,exitCode:child?.exitCode??null,signal:child?.signalCode??null,residual};
 fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify(result,null,2));fs.writeFileSync(path.join(evidence,'electron.log'),logs.join(''));
 const failed=checks.some(item=>!item.domPassed)||pageErrors.length>0||consoleErrors.length>0||!applicationClosed||!Array.isArray(residual)||residual.length>0||!integrity;
 console.log(JSON.stringify({evidence,checks:checks.length,domPassed:checks.filter(item=>item.domPassed).length,pageErrors,consoleErrors,applicationClosed,residual,integrity,visualReviewRequired:true},null,2));
 if(failed) process.exitCode=1;
}
