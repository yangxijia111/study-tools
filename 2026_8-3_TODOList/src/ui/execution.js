'use strict';

const PlanTemplates = {
  project: ['明确交付要求', '完成初稿或原型', '检查与修改', '提交成果'],
  exam: ['梳理范围与薄弱点', '分专题练习', '模拟与纠错', '考前整理'],
  competition: ['核对规则与报名', '完成方案', '制作与测试', '整理材料并提交']
};
let executionDraft = null;
function planElement(id) { return document.getElementById('execution-plan-' + id); }
function openExecutionPlan(goalId) {
  const goal = DB.deadlines.find(item => item.id === goalId);
  if (!goal || goal.status !== 'active') return;
  executionDraft = { goalId, expectedRaw: DB._lastRaw, generated: false,
    rows: DB.goalProgress(goalId).tasks.filter(task => task.status === 'active' && !task.frozen && !TaskDates.pending(task))
      .map(task => ({ taskId: task.id, title: task.title, minutes: task.estimatedMinutes || 0, date: task.dueDate, locked: !!task.planLocked })) };
  planElement('goal').textContent = `${goal.title} · 截止 ${goal.targetDate} ${goal.targetTime || '23:59'}（草案安排到日）`;
  planElement('start').value = getTodayStr();
  planElement('start').min = getTodayStr();
  planElement('capacity').value = DB.settings.dailyWorkloadLimit || 360;
  planElement('unscheduled').checked = false;
  planElement('feedback').textContent = '补齐步骤和剩余工时后生成草案。周期事项及未录入清单的时间请先从每日可用分钟数中扣除。';
  planElement('loads').textContent = '';
  document.getElementById('btn-apply-execution-plan').disabled = true;
  for (const key of ['start','capacity']) planElement(key).oninput = invalidateExecutionPlan;
  document.getElementById('btn-plan-step').onclick = () => {
    executionDraft.rows.push({title:'',minutes:0,date:null}); invalidateExecutionPlan(); renderExecutionRows();
  };
  document.getElementById('btn-plan-template').onclick = () => {
    for (const title of PlanTemplates[planElement('template').value] || PlanTemplates.project) executionDraft.rows.push({title,minutes:0,date:null});
    invalidateExecutionPlan(); renderExecutionRows();
  };
  document.getElementById('btn-generate-plan').onclick = generateExecutionPlan;
  document.getElementById('btn-apply-execution-plan').onclick = applyExecutionPlan;
  document.getElementById('btn-close-execution-plan').onclick = closeExecutionPlan;
  document.getElementById('execution-plan-backdrop').onclick = closeExecutionPlan;
  renderExecutionRows();
  planElement('overlay').style.display = 'flex';
  planElement('start').focus();
}
function closeExecutionPlan() {
  if (DB._inFlight) return;
  planElement('overlay').style.display = 'none';
  executionDraft = null;
}
function invalidateExecutionPlan() {
  if (executionDraft) executionDraft.generated = false;
  document.getElementById('btn-apply-execution-plan').disabled = true;
  planElement('feedback').textContent = '步骤或可用时间已变化，请重新生成草案。';
  planElement('loads').textContent = '';
}
function renderExecutionRows() {
  const list = planElement('rows'); list.innerHTML = '';
  executionDraft.rows.forEach((row,index) => {
    const el=document.createElement('div'); el.className='execution-step';
    const existing=DB.tasks.find(task=>task.id===row.taskId);
    el.innerHTML=`<strong>步骤 ${index+1}${row.locked ? ' · 日期已锁定' : ''}</strong>
      <label>动作<input data-field="title" value="${escapeHtml(row.title)}" class="detail-select" /></label>
      <label>剩余分钟<input data-field="minutes" type="number" min="1" max="1440" value="${row.minutes || ''}" class="detail-date-input" /></label>
      <label>草案计划日<input data-field="date" type="date" value="${row.date || ''}" ${row.locked ? 'disabled' : ''} class="detail-date-input" /></label>
      <span>原计划：${escapeHtml(existing?.dueDate || '未安排')}；期限：${escapeHtml(existing?.deadlineAt || DB.deadlines.find(g=>g.id===executionDraft.goalId).targetDate)}</span>
      <div class="planning-controls"><button class="ghost-btn" data-move="-1" ${index===0?'disabled':''}>上移</button><button class="ghost-btn" data-move="1" ${index===executionDraft.rows.length-1?'disabled':''}>下移</button><button class="ghost-btn" data-remove title="${row.taskId ? '仅从草案移出，保留原任务及原有安排' : '删除尚未保存的草案步骤'}">${row.taskId ? '移出草案' : '删除步骤'}</button></div>`;
    for(const field of ['title','minutes','date']) el.querySelector(`[data-field="${field}"]`).oninput=event=>{
      row[field]=field==='minutes'?Number(event.target.value):event.target.value || (field==='date'?null:'');
      if(field==='date' && executionDraft.generated) validateExecutionDraft(); else invalidateExecutionPlan();
    };
    el.querySelector('[data-remove]').onclick=()=>{executionDraft.rows.splice(index,1);invalidateExecutionPlan();renderExecutionRows();};
    el.querySelectorAll('[data-move]').forEach(button=>button.onclick=()=>{
      const other=index+Number(button.dataset.move);
      [executionDraft.rows[index],executionDraft.rows[other]]=[executionDraft.rows[other],executionDraft.rows[index]];
      invalidateExecutionPlan();renderExecutionRows();
    });
    list.appendChild(el);
  });
}
function executionPlanArgs() {
  return [DB.deadlines.find(goal=>goal.id===executionDraft.goalId), executionDraft.rows, DB.tasks, planElement('start').value, Number(planElement('capacity').value)];
}
function generateExecutionPlan() {
  try {
    const args=executionPlanArgs();
    if(args[3]<getTodayStr()) throw new Error('开始日期不能早于今天');
    const plan=ExecutionPlan.build(...args);
    executionDraft.rows=plan.rows;
    executionDraft.generated=true;
    renderExecutionRows();validateExecutionDraft();
  } catch(error) { invalidateExecutionPlan();planElement('feedback').textContent=error.message; }
}
function validateExecutionDraft() {
  try {
    const plan=ExecutionPlan.validate(...executionPlanArgs());
    const missing=plan.rows.filter(row=>!row.date).length;
    planElement('feedback').textContent=`草案共 ${plan.rows.length} 步，${missing} 步未排入。${missing?'请拆小、调整可用时间，或勾选保留为待安排任务。':'可逐项改日期，确认后应用。'}`;
    planElement('loads').innerHTML=Object.entries(plan.loads).filter(([,minutes])=>minutes).map(([date,minutes])=>`<div>${date} · ${minutes} / ${plan.capacity} 分钟（含已有任务）</div>`).join('');
    document.getElementById('btn-apply-execution-plan').disabled=false;
    return true;
  } catch(error) { planElement('feedback').textContent=error.message;document.getElementById('btn-apply-execution-plan').disabled=true;return false; }
}
async function applyExecutionPlan() {
  if(!executionDraft?.generated || DB._inFlight || !validateExecutionDraft()) return;
  try {
    const count=await DB.write('applyExecutionPlan',executionDraft.goalId,executionDraft.rows,planElement('start').value,Number(planElement('capacity').value),executionDraft.expectedRaw,planElement('unscheduled').checked);
    closeExecutionPlan();renderTasks();updateBadges();showToast(`已保存 ${count} 个步骤的安排`,'success');
  } catch(error) { planElement('feedback').textContent=error.message; }
}
