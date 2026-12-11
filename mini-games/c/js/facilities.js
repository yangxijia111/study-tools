(function (CL) {
  'use strict';

  // 设施只解释明确的操作字段，不解析或执行玩家提供的代码。
  const INT_MIN = -2147483648;
  const INT_MAX = 2147483647;
  const HISTORY_LIMIT = 30;
  const TRACE_LIMIT = 60;
  const RUN_LIMIT = 100;
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const groups = ['variables', 'conditions', 'loops', 'arrays', 'functions', 'pointers', 'strings'];
  const ids = Object.freeze(groups.flatMap(group => [1, 2, 3].map(rank => group + '-' + rank)));
  const known = id => typeof id === 'string' && ids.includes(id);
  const groupOf = id => id.slice(0, id.lastIndexOf('-'));
  const rankOf = id => Number(id.slice(-1));
  const copy = value => JSON.parse(JSON.stringify(value));
  const trusted = new WeakSet();
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  function seal(state) { freeze(state); trusted.add(state); return state; }
  function requireValue(test, message) { if (!test) throw new Error(message); }
  function int(value) { return Number.isInteger(value) && value >= INT_MIN && value <= INT_MAX; }
  function checked(value) {
    requireValue(int(value), '整数运算超出教学模型采用的有符号三十二位范围。');
    return value === 0 ? 0 : value;
  }
  const ops = ['=', '+=', '-=', '*=', '/=', '%='];
  const binaryOps = ['+', '-', '*', '/', '%'];
  const comparisons = ['<', '<=', '>', '>=', '==', '!='];
  function arithmetic(left, op, right) {
    requireValue(int(left) && int(right), '操作数必须是范围内的整数。');
    if (op === '/' || op === '%') {
      requireValue(right !== 0, '除数不能为零。');
      requireValue(!(left === INT_MIN && right === -1), '此次除法或余数运算会溢出。');
    }
    if (op === '+') return checked(left + right);
    if (op === '-') return checked(left - right);
    if (op === '*') return checked(left * right);
    if (op === '/') return checked(Math.trunc(left / right));
    if (op === '%') return checked(left % right);
    throw new Error('请选择支持的整数运算。');
  }
  function assignment(old, op, value) {
    requireValue(ops.includes(op), '请选择支持的赋值运算。');
    return op === '=' ? checked(value) : arithmetic(old, op[0], value);
  }
  function compare(a, op, b) {
    requireValue(comparisons.includes(op), '请选择支持的比较运算。');
    if (op === '<') return a < b;
    if (op === '<=') return a <= b;
    if (op === '>') return a > b;
    if (op === '>=') return a >= b;
    if (op === '==') return a === b;
    return a !== b;
  }
  function variable(vars, name) {
    requireValue(typeof name === 'string' && own(vars, name), '变量不在当前作用域内。');
    return vars[name];
  }
  // 右值是常量或当前作用域变量，可再与一个常量或变量做二元运算。
  function operand(vars, source, value, name) {
    requireValue(source === 'literal' || source === 'var', '数值来源必须选择常量或变量。');
    return source === 'literal' ? checked(value) : variable(vars, name);
  }
  function expression(vars, command) {
    const left = operand(vars, command.source, command.value, command.sourceVar);
    const leftCode = command.source === 'literal' ? String(left) : command.sourceVar;
    requireValue(command.calc === 'none' || binaryOps.includes(command.calc), '请选择右值表达式运算。');
    if (command.calc === 'none') return { value: left, code: leftCode };
    const right = operand(vars, command.rhsSource, command.rhsValue, command.rhsVar);
    return { value: arithmetic(left, command.calc, right), code: leftCode + ' ' + command.calc + ' ' + (command.rhsSource === 'literal' ? right : command.rhsVar) };
  }
  function trace(scene, line) {
    scene.trace.push(line);
    scene.trace = scene.trace.slice(-TRACE_LIMIT);
  }
  function move(scene, amount) {
    scene.vars.position = arithmetic(scene.vars.position, '+', amount);
    scene.route.push(scene.vars.position);
    scene.route = scene.route.slice(-TRACE_LIMIT);
  }
  function blank(vars) {
    return { vars, cells: [], cursor: null, pointers: {}, frame: null, config: null,
      active: false, ended: false, output: '', trace: [], route: [] };
  }
  function conditionConfig(rank) {
    const sensor = rank === 2 ? 'energy' : 'score';
    return { sensor, compare: rank === 3 ? '>' : '>=', rightSource: rank === 3 ? 'var' : 'literal', rightValue: rank === 2 ? 3 : 5,
      rightVar: rank === 3 ? 'threshold' : sensor, logic: rank === 2 ? '&&' : 'single',
      sensor2: rank === 2 ? 'key' : sensor, compare2: '==', rightSource2: 'literal', rightValue2: 1, rightVar2: sensor };
  }
  function loopConfig(rank) {
    return { start: rank === 1 ? 0 : rank === 2 ? 1 : 3, limit: rank === 2 ? 4 : rank === 1 ? 3 : 0,
      step: rank === 3 ? -1 : 1, compare: rank === 3 ? '>=' : '<', body: rank === 1 ? 'move' : 'sum', amount: 2 };
  }
  function functionConfig(rank) {
    const name = rank === 1 ? 'source' : rank === 2 ? 'value' : 'base';
    return { source: 'var', value: 0, sourceVar: name, target: rank === 3 ? 'first' : 'result' };
  }
  function initialScene(id) {
    const rank = rankOf(id);
    const group = groupOf(id);
    let scene;
    if (group === 'variables') {
      scene = blank(rank === 1 ? { charge: 4, reserve: 7, buffer: 0 } : rank === 2 ? { total: 17, size: 5, boxes: 0, left: 0 } : { dividend: -17, divisor: 5, quotient: 0, remainder: 0 });
    } else if (group === 'conditions') {
      scene = blank(rank === 1 ? { score: 6, gate: 0, position: 0 } : rank === 2 ? { energy: 4, key: 1, allowed: 0, emergency: -1, position: 0 } : { score: 10, threshold: 10, lane: 0, position: 0, approved: 0 });
      scene.config = conditionConfig(rank); scene.route = [0];
    } else if (group === 'loops') {
      const config = loopConfig(rank);
      scene = blank(rank === 1 ? { position: 0, i: config.start } : { sum: 0, i: config.start });
      scene.config = config;
      if (rank === 1) scene.route = [0];
    } else if (group === 'arrays') {
      scene = blank(rank === 2 ? { i: 0, sum: 0, value: 0, index: 0 } : { index: rank === 1 ? -1 : 3, value: 0 });
      scene.cells = rank === 1 ? [4, 7, 2, 9] : rank === 2 ? [2, 4, 6] : [8, 1, 5];
      if (rank === 2) scene.config = { start: 0, limit: 3, step: 1, delta: 1 };
    } else if (group === 'functions') {
      scene = blank(rank === 1 ? { source: 4, result: 0 } : rank === 2 ? { value: 5, result: 0 } : { base: 3, first: 0, second: 0 });
      scene.config = functionConfig(rank);
    } else if (group === 'pointers') {
      scene = blank(rank === 3 ? { fuel: 5, backup: 2 } : rank === 1 ? { a: 4, b: 9 } : { a: 6, b: 2 });
      scene.pointers = rank === 2 ? { p: null, q: null } : { p: null };
    } else {
      scene = blank(rank === 3 ? { length: 3, full: 0 } : { length: 0 });
      scene.cells = rank === 2 ? [67, 79, 68, 69, 0, 0] : rank === 1 ? [67, 65, 84, 0, 0, 0] : [67, 65, 84, 0, 0];
    }
    return scene;
  }
  function create(id) {
    if (!known(id)) throw new RangeError('未知的设施编号。');
    return seal({ version: 1, id, scene: initialScene(id), history: [] });
  }
  function assign(scene, command, vars) {
    const old = variable(vars, command.target);
    const right = expression(vars, command);
    const value = assignment(old, command.op, right.value);
    if (vars === scene.vars && command.target === 'position') move(scene, arithmetic(value, '-', old));
    else vars[command.target] = value;
    trace(scene, command.target + ' ' + command.op + ' ' + right.code + '; // 当前值为 ' + value);
  }
  function validateCondition(config, vars) {
    variable(vars, config.sensor); variable(vars, config.sensor2);
    requireValue(comparisons.includes(config.compare) && comparisons.includes(config.compare2), '比较运算无效。');
    requireValue(['single', '&&', '||', '!'].includes(config.logic), '逻辑运算无效。');
    operand(vars, config.rightSource, config.rightValue, config.rightVar);
    operand(vars, config.rightSource2, config.rightValue2, config.rightVar2);
    requireValue(int(config.rightValue) && int(config.rightValue2), '比较常量必须是整数。');
    variable(vars, config.rightVar); variable(vars, config.rightVar2);
  }
  const conditionKeys = ['sensor', 'compare', 'rightSource', 'rightValue', 'rightVar', 'logic', 'sensor2', 'compare2', 'rightSource2', 'rightValue2', 'rightVar2'];
  function selectKeys(command, keys) { return Object.fromEntries(keys.map(key => [key, command[key]])); }
  function conditions(scene, command, rank) {
    if (command.type === 'configure') {
      const config = selectKeys(command, conditionKeys);
      validateCondition(config, scene.vars); scene.config = config;
      trace(scene, '// 传感器比较与逻辑运算配置已更新。'); return true;
    }
    if (command.type === 'sense') {
      const allowed = rank === 2 ? ['energy', 'key'] : rank === 3 ? ['score', 'threshold'] : ['score'];
      requireValue(allowed.includes(command.target), '只能设置现场传感器。');
      scene.vars[command.target] = checked(command.value);
      trace(scene, command.target + ' = ' + command.value + ';'); return true;
    }
    if (command.type === 'branch') {
      const c = scene.config;
      const a = compare(scene.vars[c.sensor], c.compare, operand(scene.vars, c.rightSource, c.rightValue, c.rightVar));
      // 右侧比较没有副作用，并按逻辑运算的短路规则决定是否读取。
      const right = () => compare(scene.vars[c.sensor2], c.compare2, operand(scene.vars, c.rightSource2, c.rightValue2, c.rightVar2));
      const result = c.logic === 'single' ? a : c.logic === '!' ? !a : c.logic === '&&' ? a && right() : a || right();
      const target = rank === 1 ? 'gate' : rank === 2 ? 'allowed' : 'lane';
      scene.vars[target] = rank === 1 ? (result ? 1 : -1) : rank === 2 ? Number(result) : result ? 1 : 2;
      const first = c.sensor + ' ' + c.compare + ' ' + (c.rightSource === 'literal' ? c.rightValue : c.rightVar);
      const second = c.sensor2 + ' ' + c.compare2 + ' ' + (c.rightSource2 === 'literal' ? c.rightValue2 : c.rightVar2);
      const code = c.logic === 'single' ? first : c.logic === '!' ? '!(' + first + ')' : '(' + first + ') ' + c.logic + ' (' + second + ')';
      trace(scene, 'if (' + code + ') { ' + target + ' = ' + (rank === 1 ? 1 : 1) + '; } else { ' + target + ' = ' + (rank === 1 ? -1 : rank === 2 ? 0 : 2) + '; } // 实际走' + (result ? '真' : '假') + '分支');
      return true;
    }
    if (command.type === 'travel') {
      const target = rank === 1 ? 'gate' : rank === 2 ? 'allowed' : 'lane';
      move(scene, scene.vars[target]);
      trace(scene, 'position += ' + target + '; // 当前位置为 ' + scene.vars.position); return true;
    }
    if (command.type === 'consume') {
      const name = rank === 2 ? 'energy' : 'score';
      scene.vars[name] = arithmetic(scene.vars[name], '-', checked(command.amount));
      trace(scene, name + ' -= ' + command.amount + ';'); return true;
    }
    if (command.type === 'inspect' && rank > 1) {
      if (rank === 2) { scene.vars.emergency = Number(scene.vars.energy < 3 || scene.vars.key === 0); trace(scene, 'emergency = (energy < 3 || key == 0);'); }
      else { scene.vars.approved = Number(scene.vars.score >= 0 && scene.vars.score < scene.vars.threshold); trace(scene, 'approved = (score >= 0 && score < threshold);'); }
      return true;
    }
    return false;
  }
  const loopKeys = ['start', 'limit', 'step', 'compare', 'body', 'amount'];
  function validateLoop(config, rank) {
    requireValue([config.start, config.limit, config.step, config.amount].every(int), '循环参数必须是范围内的整数。');
    requireValue(comparisons.includes(config.compare), '循环比较运算无效。');
    requireValue((rank === 1 ? ['move', 'moveIndex'] : ['sum', 'add', 'set']).includes(config.body), '循环体类型无效。');
  }
  function loopCanStep(scene) { return scene.active && compare(scene.vars.i, scene.config.compare, scene.config.limit); }
  function loopStep(scene, rank) {
    if (!loopCanStep(scene)) return false;
    const c = scene.config;
    const i = scene.vars.i;
    const next = arithmetic(i, '+', c.step);
    if (rank === 1) move(scene, c.body === 'move' ? c.amount : i);
    else scene.vars.sum = c.body === 'set' ? i : arithmetic(scene.vars.sum, '+', c.body === 'sum' ? i : c.amount);
    scene.vars.i = next;
    scene.ended = !compare(next, c.compare, c.limit);
    const body = rank === 1 ? 'position += ' + (c.body === 'move' ? c.amount : 'i') : c.body === 'set' ? 'sum = i' : 'sum += ' + (c.body === 'sum' ? 'i' : c.amount);
    trace(scene, 'if (i ' + c.compare + ' ' + c.limit + ') { ' + body + '; i += ' + c.step + '; } // 本轮 i 为 ' + i + '，更新为 ' + next);
    return true;
  }
  function budget(command) {
    requireValue(Number.isInteger(command.budget) && command.budget >= 1 && command.budget <= RUN_LIMIT, '运行预算须为一至一百步。');
    return command.budget;
  }
  function loops(scene, command, rank) {
    if (command.type === 'configure') {
      const config = selectKeys(command, loopKeys); validateLoop(config, rank);
      scene.config = config; scene.vars.i = config.start; scene.active = true;
      scene.ended = !compare(config.start, config.compare, config.limit);
      trace(scene, 'i = ' + config.start + '; // 已配置循环；累计量保留。'); return true;
    }
    if (command.type === 'step') return loopStep(scene, rank);
    if (command.type === 'run') {
      const count = budget(command); let changed = false;
      for (let n = 0; n < count && loopCanStep(scene); n++) changed = loopStep(scene, rank) || changed;
      return changed;
    }
    return false;
  }
  function indexOf(scene, index) {
    requireValue(Number.isInteger(index) && index >= 0 && index < scene.cells.length, '数组下标越界，访问已被拦截。');
    return index;
  }
  function arrayCanStep(scene) { return scene.active && scene.vars.i < scene.config.limit; }
  function arrayStep(scene) {
    if (!arrayCanStep(scene)) return false;
    const i = indexOf(scene, scene.vars.i);
    const next = arithmetic(i, '+', scene.config.step);
    const value = arithmetic(scene.cells[i], '+', scene.config.delta);
    const sum = arithmetic(scene.vars.sum, '+', value);
    scene.cells[i] = value; scene.vars.sum = sum; scene.vars.value = value;
    scene.vars.index = i; scene.cursor = i; scene.vars.i = next; scene.ended = next >= scene.config.limit;
    trace(scene, 'a[' + i + '] += ' + scene.config.delta + '; sum += a[' + i + ']; i += ' + scene.config.step + ';'); return true;
  }
  function arrays(scene, command, rank) {
    if (command.type === 'select') {
      scene.vars.index = checked(command.index);
      scene.cursor = command.index >= 0 && command.index < scene.cells.length ? command.index : null;
      trace(scene, 'index = ' + command.index + '; // 设置整数索引本身不读取数组。'); return true;
    }
    if (command.type === 'read') {
      const i = indexOf(scene, command.index); variable(scene.vars, command.target);
      scene.vars.index = i; scene.vars[command.target] = scene.cells[i]; scene.cursor = i;
      if (rank === 2 && scene.active) scene.ended = scene.vars.i >= scene.config.limit;
      trace(scene, command.target + ' = a[' + i + '];'); return true;
    }
    if (command.type === 'write') {
      const i = indexOf(scene, command.index); const right = expression(scene.vars, command);
      scene.cells[i] = assignment(scene.cells[i], command.op, right.value); scene.vars.index = i; scene.cursor = i;
      trace(scene, 'a[' + i + '] ' + command.op + ' ' + right.code + ';'); return true;
    }
    if (rank === 2 && command.type === 'configure') {
      const c = selectKeys(command, ['start', 'limit', 'step', 'delta']);
      requireValue([c.start, c.limit, c.step, c.delta].every(int), '遍历参数必须是整数。');
      requireValue(c.start >= 0 && c.start <= scene.cells.length && c.limit >= 0 && c.limit <= scene.cells.length, '遍历起点和边界必须在数组容量之内。');
      requireValue(c.step > 0, '累加遍历使用正步长。');
      scene.config = c; scene.vars.i = c.start; scene.active = true; scene.ended = c.start >= c.limit;
      trace(scene, 'i = ' + c.start + '; // 遍历边界为 ' + c.limit + '，累计量保留。'); return true;
    }
    if (rank === 2 && command.type === 'step') return arrayStep(scene);
    if (rank === 2 && command.type === 'run') {
      const count = budget(command); let changed = false;
      for (let n = 0; n < count && arrayCanStep(scene); n++) changed = arrayStep(scene) || changed;
      return changed;
    }
    return false;
  }

  // 后续各类别也通过同一事务入口提交，失败时整条命令不改变状态。
  function dispatch(scene, command, id) {
    const group = groupOf(id); const rank = rankOf(id);
    if (group === 'variables' && command.type === 'assign') { assign(scene, command, scene.vars); return true; }
    if (group === 'conditions') return conditions(scene, command, rank);
    if (group === 'loops') return loops(scene, command, rank);
    if (group === 'arrays') return arrays(scene, command, rank);
    if (group === 'functions') return functions(scene, command, rank);
    if (group === 'pointers') return pointers(scene, command, rank);
    if (group === 'strings') return strings(scene, command, rank);
    return false;
  }
  function act(state, command) {
    try {
      if (!trusted.has(state)) {
        const restored = state && restore(state.id, state);
        if (!restored) return { state, status: 'blocked', message: '设施状态无效，请重新进入设施。' };
        state = restored;
      }
      if (!command || typeof command !== 'object' || Array.isArray(command) || typeof command.type !== 'string') return { state, status: 'blocked', message: '请提交包含明确类型的操作。' };
      if (command.type === 'reset') return { state: create(state.id), status: 'ok', message: '现场与历史已复位。' };
      if (command.type === 'undo') {
        if (!state.history.length) return { state, status: 'idle', message: '当前没有可撤销的操作。' };
        return { state: seal({ version: 1, id: state.id, scene: copy(state.history[state.history.length - 1]), history: copy(state.history.slice(0, -1)) }), status: 'ok', message: '已撤销上一步操作。' };
      }
      const scene = copy(state.scene);
      if (!dispatch(scene, command, state.id)) return { state, status: 'idle', message: '该操作当前不可执行，现场保持不变。' };
      const next = seal({ version: 1, id: state.id, scene, history: state.history.slice(-(HISTORY_LIMIT - 1)).concat([state.scene]) });
      return { state: next, status: 'ok', message: goal(next) ? '现场已达到设施目标。' : '操作已执行，请观察现场变化。' };
    } catch (error) {
      return { state, status: 'blocked', message: error instanceof Error ? error.message : '操作未执行，请检查输入。' };
    }
  }

  function validateFunction(config, vars) {
    requireValue(config.source === 'literal' || config.source === 'var', '实参来源必须是常量或变量。');
    checked(config.value); variable(vars, config.sourceVar); variable(vars, config.target);
  }
  function functionName(rank) { return rank === 1 ? 'add' : rank === 2 ? 'adjust' : 'twice'; }
  function callFunction(scene, config, rank) {
    requireValue(!scene.frame, '请先完成当前调用，再建立新的调用帧。');
    validateFunction(config, scene.vars);
    const value = operand(scene.vars, config.source, config.value, config.sourceVar);
    scene.config = config;
    scene.frame = { name: functionName(rank), pc: 0, vars: { [rank === 1 ? 'x' : rank === 2 ? 'value' : 'n']: value }, target: config.target };
    trace(scene, config.target + ' = ' + functionName(rank) + '(' + (config.source === 'literal' ? config.value : config.sourceVar) + '); // 已复制实参并进入调用帧，尚未返回。');
  }
  function functionReady(frame, rank) { return frame.pc === (rank === 1 ? 1 : rank === 2 ? 2 : 0); }
  function functionStep(scene, rank, mode) {
    if (!scene.frame) return false;
    const frame = scene.frame;
    const ready = functionReady(frame, rank);
    requireValue(mode !== 'body' || !ready, '函数体已经执行完毕，可以返回。');
    requireValue(mode !== 'return' || ready, '请先执行尚未完成的函数体语句。');
    if (ready) {
      const value = rank === 3 ? arithmetic(frame.vars.n, '*', 2) : rank === 1 ? frame.vars.x : frame.vars.value;
      scene.vars[frame.target] = value;
      trace(scene, 'return ' + (rank === 3 ? 'n * 2' : rank === 1 ? 'x' : 'value') + '; // 返回 ' + value + '，调用者的 ' + frame.target + ' 接收结果，局部帧销毁。');
      scene.frame = null;
    } else if (rank === 1) {
      frame.vars.x = arithmetic(frame.vars.x, '+', 3); frame.pc++;
      trace(scene, 'x += 3; // 只改变 add 的形参副本，当前 x 为 ' + frame.vars.x);
    } else if (frame.pc === 0) {
      frame.vars.local = arithmetic(frame.vars.value, '+', 2); frame.pc++;
      trace(scene, 'int local = value + 2; // adjust 中的局部变量为 ' + frame.vars.local);
    } else {
      frame.vars.value = arithmetic(frame.vars.local, '*', 2); frame.pc++;
      trace(scene, 'value = local * 2; // 仅更新 adjust 的同名形参，当前值为 ' + frame.vars.value);
    }
    return true;
  }
  function functions(scene, command, rank) {
    if (command.type === 'configure') {
      const config = selectKeys(command, ['source', 'value', 'sourceVar', 'target']);
      validateFunction(config, scene.vars); scene.config = config;
      trace(scene, '// 下次调用的实参来源和接收变量已配置。'); return true;
    }
    if (command.type === 'call') { callFunction(scene, selectKeys(command, ['source', 'value', 'sourceVar', 'target']), rank); return true; }
    if (['step', 'body', 'return'].includes(command.type)) return functionStep(scene, rank, command.type);
    if (command.type === 'assign') {
      requireValue(command.scope === 'caller' || command.scope === 'local', '请选择调用者或局部作用域。');
      requireValue(command.scope !== 'local' || scene.frame !== null, '当前不存在局部调用帧。');
      assign(scene, command, command.scope === 'caller' ? scene.vars : scene.frame.vars); return true;
    }
    if (command.type === 'run') {
      const count = budget(command);
      if (!scene.frame) callFunction(scene, copy(scene.config), rank);
      for (let n = 0; n < count && scene.frame; n++) functionStep(scene, rank, 'step');
      return true;
    }
    return false;
  }
  function pointerValue(scene, name) {
    requireValue(typeof name === 'string' && (own(scene.pointers, name) || (name === 'slot' && scene.frame)), '指针不在当前作用域内。');
    return name === 'slot' ? scene.frame.slot : scene.pointers[name];
  }
  function connectPointer(scene, name, target) {
    pointerValue(scene, name);
    requireValue(target === null || (typeof target === 'string' && own(scene.vars, target)), '接线必须指向仍然存在的整数对象或空引用。');
    if (name === 'slot') scene.frame.slot = target; else scene.pointers[name] = target;
  }
  function dereference(scene, name) {
    const target = pointerValue(scene, name);
    requireValue(target !== null, '空指针不能解引用，访问已被拦截。');
    variable(scene.vars, target); return target;
  }
  function pointerStep(scene, mode) {
    if (!scene.frame) return false;
    const frame = scene.frame;
    requireValue(mode !== 'body' || frame.pc === 0, '指针函数体已经完成，可以返回。');
    requireValue(mode !== 'return' || frame.pc === 1, '请先执行指针函数体。');
    if (frame.pc === 0) {
      const target = dereference(scene, 'slot');
      scene.vars[target] = arithmetic(scene.vars[target], '+', 3); frame.pc = 1;
      trace(scene, '*slot += 3; // 修改共享对象 ' + target + '，调用者指针接线保持独立。');
    } else { scene.frame = null; trace(scene, 'return; // boost 的局部指针副本已销毁。'); }
    return true;
  }
  function pointers(scene, command, rank) {
    if (command.type === 'connect') {
      const target = command.target === 'null' ? null : command.target;
      connectPointer(scene, command.pointer, target);
      trace(scene, command.pointer + ' = ' + (target === null ? '0' : '&' + target) + ';'); return true;
    }
    if (command.type === 'copy') {
      const target = pointerValue(scene, command.source); connectPointer(scene, command.pointer, target);
      trace(scene, command.pointer + ' = ' + command.source + '; // 复制目标引用，两条接线可分别改变。'); return true;
    }
    if (command.type === 'write') {
      const target = dereference(scene, command.pointer); const right = expression(scene.vars, command);
      scene.vars[target] = assignment(scene.vars[target], command.op, right.value);
      trace(scene, '*' + command.pointer + ' ' + command.op + ' ' + right.code + '; // 改变对象 ' + target); return true;
    }
    if (command.type === 'read') {
      const target = dereference(scene, command.pointer); variable(scene.vars, command.target);
      scene.vars[command.target] = scene.vars[target]; trace(scene, command.target + ' = *' + command.pointer + ';'); return true;
    }
    if (rank === 3 && command.type === 'call') {
      requireValue(!scene.frame, '请先完成当前 boost 调用。');
      const target = pointerValue(scene, command.pointer);
      scene.frame = { name: 'boost', pc: 0, vars: {}, slot: target };
      trace(scene, 'boost(' + command.pointer + '); // 指针值已复制到局部 slot，尚未执行函数体。'); return true;
    }
    if (rank === 3 && ['step', 'body', 'return'].includes(command.type)) return pointerStep(scene, command.type);
    if (rank === 3 && command.type === 'run') {
      const count = budget(command);
      if (!scene.frame) return false;
      for (let n = 0; n < count && scene.frame; n++) pointerStep(scene, 'step');
      return true;
    }
    return false;
  }
  function character(value) {
    if (value === '\\0' || value === '\u0000') return 0;
    requireValue(typeof value === 'string' && value.length === 1 && value.charCodeAt(0) <= 127, '请输入一个 ASCII 字符，或使用 \\0 写入零字符。');
    return value.charCodeAt(0);
  }
  function charCode(value) {
    if (value === 0) return "'\\0'";
    if (value === 39) return "'\\\''";
    if (value === 92) return "'\\\\'";
    return value < 32 || value === 127 ? "'\\" + value.toString(8).padStart(3, '0') + "'" : "'" + String.fromCharCode(value) + "'";
  }
  function stringLength(scene) {
    const end = scene.cells.indexOf(0);
    requireValue(end >= 0, '容量内没有零字符，字符串读取已被拦截；请先写入 \\0。'); return end;
  }
  function stringText(scene) { return scene.cells.slice(0, stringLength(scene)).map(value => String.fromCharCode(value)).join(''); }
  function strings(scene, command, rank) {
    if (command.type === 'write') {
      const index = indexOf(scene, command.index); const value = character(command.char);
      scene.cells[index] = value; scene.cursor = index;
      trace(scene, 'text[' + index + '] = ' + charCode(value) + ';'); return true;
    }
    if (command.type === 'broadcast') {
      scene.output = stringText(scene);
      trace(scene, 'printf("%s", text); // 在容量内首个零字符前结束，输出 ' + JSON.stringify(scene.output)); return true;
    }
    if (command.type === 'measure') {
      scene.vars.length = stringLength(scene); trace(scene, 'length = (int)strlen(text); // 长度为 ' + scene.vars.length); return true;
    }
    if (command.type === 'append') {
      const value = character(command.char); requireValue(value !== 0, '追加操作需要一个非零 ASCII 字符。');
      const length = stringLength(scene);
      requireValue(length + 1 < scene.cells.length, '剩余容量不足以同时保存字符和零字符，追加已被拦截。');
      scene.cells[length] = value; scene.cells[length + 1] = 0; scene.cursor = length;
      trace(scene, 'text[' + length + '] = ' + charCode(value) + '; text[' + (length + 1) + "] = '\\0';"); return true;
    }
    if (rank === 3 && command.type === 'inspect') {
      const length = stringLength(scene); scene.vars.full = Number(length + 1 >= scene.cells.length);
      trace(scene, 'full = ((int)strlen(text) + 1 >= ' + scene.cells.length + ');'); return true;
    }
    return false;
  }
  function goal(state) {
    if (!state || !known(state.id) || !state.scene || !state.scene.vars) return false;
    const s = state.scene; const v = s.vars; const rank = rankOf(state.id); const group = groupOf(state.id);
    if (group === 'variables') return rank === 1 ? v.charge === 10 && v.reserve === 10 && v.buffer === 3 : rank === 2 ? v.total === 17 && v.size === 5 && v.boxes === 3 && v.left === 2 : v.dividend === -17 && v.divisor === 5 && v.quotient === -3 && v.remainder === -2;
    if (group === 'conditions') return rank === 1 ? v.score === 4 && v.gate === 1 && v.position === 1 : rank === 2 ? v.energy === 3 && v.key === 1 && v.allowed === 1 && v.emergency === 0 && v.position === 1 : v.score === 9 && v.threshold === 10 && v.lane === 2 && v.position === 2 && v.approved === 1;
    if (group === 'loops') return s.active && s.ended && (rank === 1 ? v.position === 6 : v.sum === 6);
    if (group === 'arrays') return rank === 1 ? s.cells.join(',') === '4,7,9,9' && v.value === 9 && v.index === 3 : rank === 2 ? s.cells.join(',') === '3,5,7' && v.sum === 15 && s.ended : s.cells.join(',') === '10,1,5' && v.value === 10 && v.index === 0;
    if (group === 'functions') return !s.frame && (rank === 1 ? v.source === 5 && v.result === 7 : rank === 2 ? v.value === 5 && v.result === 14 : v.base === 6 && v.first === 6 && v.second === 12);
    if (group === 'pointers') return !s.frame && (rank === 1 ? v.a === 8 && v.b === 5 && s.pointers.p === 'b' : rank === 2 ? v.a === 13 && v.b === 4 && s.pointers.p === 'b' && s.pointers.q === 'a' : v.fuel === 8 && v.backup === 5 && s.pointers.p === 'backup');
    return rank === 1 ? s.output === 'BOT' && v.length === 3 && s.cells.slice(0, 4).join(',') === '66,79,84,0' : rank === 2 ? s.output === 'CO' && v.length === 2 && s.cells.slice(0, 5).join(',') === '67,79,0,69,0' : s.output === 'CATS' && v.length === 4 && v.full === 1 && s.cells.join(',') === '67,65,84,83,0';
  }
  // 先复制纯数据描述符，拒绝访问器、函数、循环引用和过大的存档，再校验每一张历史快照。
  function savedData(raw) {
    const seen = new Set(); let nodes = 0;
    function visit(value, depth) {
      requireValue(++nodes <= 30000 && depth <= 12, '存档结构过大。');
      if (value === null || typeof value === 'boolean') return value;
      if (typeof value === 'number') { requireValue(int(value), '存档整数越界。'); return value === 0 ? 0 : value; }
      if (typeof value === 'string') { requireValue(value.length <= 512, '存档文字过长。'); return value; }
      requireValue(value && typeof value === 'object' && !seen.has(value), '存档必须是无环的纯数据。');
      const proto = Object.getPrototypeOf(value);
      const array = Array.isArray(value);
      requireValue(array || proto === null || Object.getPrototypeOf(proto) === null, '存档包含不支持的对象。');
      seen.add(value);
      const descriptors = Object.getOwnPropertyDescriptors(value);
      requireValue(Reflect.ownKeys(value).every(key => typeof key === 'string'), '存档不能包含符号字段。');
      const result = array ? [] : Object.create(null);
      const keys = Object.keys(descriptors);
      requireValue(keys.length <= 65, '存档字段过多。');
      if (array) requireValue(value.length <= TRACE_LIMIT && keys.length === value.length + 1, '存档数组过长或含有空槽。');
      for (const key of keys) {
        if (array && key === 'length') continue;
        const descriptor = descriptors[key];
        requireValue(own(descriptor, 'value') && descriptor.enumerable && !['__proto__', 'constructor', 'prototype'].includes(key), '存档包含不安全的字段。');
        if (array) requireValue(/^(0|[1-9][0-9]*)$/.test(key) && Number(key) < value.length, '存档数组字段无效。');
        result[key] = visit(descriptor.value, depth + 1);
      }
      seen.delete(value); return result;
    }
    return visit(raw, 0);
  }
  function exact(value, keys) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => own(value, key));
  }
  function variableShape(vars, names) { return exact(vars, names) && names.every(name => int(vars[name])); }
  const sceneKeys = ['vars', 'cells', 'cursor', 'pointers', 'frame', 'config', 'active', 'ended', 'output', 'trace', 'route'];
  function validScene(id, s) {
    const base = initialScene(id); const group = groupOf(id); const rank = rankOf(id);
    requireValue(exact(s, sceneKeys) && variableShape(s.vars, Object.keys(base.vars)), '存档变量结构无效。');
    requireValue(Array.isArray(s.cells) && s.cells.length === base.cells.length && s.cells.every(value => int(value) && (group !== 'strings' || value >= 0 && value <= 127)), '存档数组容量或元素无效。');
    requireValue(s.cursor === null || Number.isInteger(s.cursor) && s.cursor >= 0 && s.cursor < s.cells.length, '存档数组游标越界。');
    requireValue(exact(s.pointers, Object.keys(base.pointers)) && Object.values(s.pointers).every(target => target === null || typeof target === 'string' && own(s.vars, target)), '存档指针引用无效。');
    requireValue(typeof s.active === 'boolean' && typeof s.ended === 'boolean', '存档运行标记无效。');
    requireValue(typeof s.output === 'string' && s.output.length <= (group === 'strings' ? s.cells.length - 1 : 0) && Array.from(s.output).every(char => char.charCodeAt(0) > 0 && char.charCodeAt(0) <= 127), '存档输出无效。');
    requireValue(Array.isArray(s.trace) && s.trace.length <= TRACE_LIMIT && s.trace.every(line => typeof line === 'string' && line.length <= 512 && !line.includes('\u0000')), '存档执行记录无效。');
    const robot = group === 'conditions' || group === 'loops' && rank === 1;
    requireValue(Array.isArray(s.route) && s.route.length <= TRACE_LIMIT && s.route.every(int) && (robot ? s.route.length > 0 && s.route[s.route.length - 1] === s.vars.position : s.route.length === 0), '存档路线无效。');
    if (group === 'conditions') { requireValue(exact(s.config, conditionKeys), '存档条件配置无效。'); validateCondition(s.config, s.vars); }
    else if (group === 'loops') {
      requireValue(exact(s.config, loopKeys), '存档循环配置无效。'); validateLoop(s.config, rank);
      requireValue(s.active ? s.ended === !compare(s.vars.i, s.config.compare, s.config.limit) : !s.ended && s.vars.i === s.config.start, '存档循环阶段无效。');
    } else if (group === 'arrays' && rank === 2) {
      requireValue(exact(s.config, ['start', 'limit', 'step', 'delta']) && Object.values(s.config).every(int), '存档遍历配置无效。');
      requireValue(s.config.start >= 0 && s.config.start <= s.cells.length && s.config.limit >= 0 && s.config.limit <= s.cells.length && s.config.step > 0, '存档遍历边界无效。');
      requireValue(s.active ? s.ended === (s.vars.i >= s.config.limit) : !s.ended, '存档遍历阶段无效。');
    } else if (group === 'functions') {
      requireValue(exact(s.config, ['source', 'value', 'sourceVar', 'target']), '存档实参配置无效。'); validateFunction(s.config, s.vars);
    } else requireValue(s.config === null, '存档包含多余配置。');
    if (group !== 'loops' && !(group === 'arrays' && rank === 2)) requireValue(!s.active && !s.ended, '存档包含多余运行阶段。');
    if (s.frame !== null) {
      if (group === 'functions') {
        const f = s.frame; const parameter = rank === 1 ? 'x' : rank === 2 ? 'value' : 'n';
        requireValue(exact(f, ['name', 'pc', 'vars', 'target']) && f.name === functionName(rank) && Number.isInteger(f.pc) && f.pc >= 0 && f.pc <= (rank === 1 ? 1 : rank === 2 ? 2 : 0) && own(s.vars, f.target), '存档函数帧无效。');
        requireValue(variableShape(f.vars, rank === 2 && f.pc > 0 ? [parameter, 'local'] : [parameter]), '存档局部作用域无效。');
      } else if (group === 'pointers' && rank === 3) {
        requireValue(exact(s.frame, ['name', 'pc', 'vars', 'slot']) && s.frame.name === 'boost' && [0, 1].includes(s.frame.pc) && exact(s.frame.vars, []) && (s.frame.slot === null || typeof s.frame.slot === 'string' && own(s.vars, s.frame.slot)), '存档指针参数帧无效。');
      } else requireValue(false, '当前设施不能含有调用帧。');
    }
    if (group === 'strings') requireValue(s.vars.length >= 0 && s.vars.length < s.cells.length && (rank !== 3 || [0, 1].includes(s.vars.full)), '存档字符串长度或容量标记无效。');
    return true;
  }
  function restore(id, raw) {
    if (!known(id)) return null;
    try {
      const state = savedData(raw);
      requireValue(exact(state, ['version', 'id', 'scene', 'history']) && state.version === 1 && state.id === id, '存档设施不匹配。');
      requireValue(Array.isArray(state.history) && state.history.length <= HISTORY_LIMIT, '存档撤销历史过长。');
      validScene(id, state.scene); state.history.forEach(scene => validScene(id, scene));
      return seal(copy(state));
    } catch (_) { return null; }
  }
  function literal(target, value, op) { return { type: 'assign', target, op: op || '=', source: 'literal', value, sourceVar: target, calc: 'none', rhsSource: 'literal', rhsValue: 0, rhsVar: target }; }
  function fromVar(target, name, calc, value, rhsVar) {
    return { type: 'assign', target, op: '=', source: 'var', value: 0, sourceVar: name, calc: calc || 'none', rhsSource: rhsVar ? 'var' : 'literal', rhsValue: value || 0, rhsVar: rhsVar || name };
  }
  function writeCommand(command, fields) {
    const result = { ...command, type: 'write', ...fields };
    delete result.target;
    return result;
  }
  function guide(id) {
    if (!known(id)) return [];
    const group = groupOf(id); const rank = rankOf(id);
    if (group === 'variables') {
      if (rank === 1) return [fromVar('charge', 'reserve'), fromVar('reserve', 'charge', '+', 3), fromVar('buffer', 'reserve', '-', 0, 'charge'), fromVar('charge', 'reserve')];
      if (rank === 2) return [fromVar('boxes', 'total', '/', 0, 'size'), fromVar('left', 'total', '%', 0, 'size'), fromVar('total', 'boxes', '*', 0, 'size'), { ...fromVar('total', 'left'), op: '+=' }];
      return [fromVar('quotient', 'dividend', '/', 0, 'divisor'), fromVar('remainder', 'dividend', '%', 0, 'divisor'), fromVar('dividend', 'quotient', '*', 0, 'divisor'), { ...fromVar('dividend', 'remainder'), op: '+=' }];
    }
    if (group === 'conditions') return [{ type: 'branch' }, { type: 'travel' }, { type: 'consume', amount: rank === 1 ? 2 : 1 }].concat(rank > 1 ? [{ type: 'inspect' }] : []);
    if (group === 'loops') return [{ type: 'configure', ...loopConfig(rank) }, { type: 'run', budget: 10 }];
    if (group === 'arrays') {
      const write = (index, value, op) => writeCommand(literal('value', value, op), { index });
      if (rank === 1) return [{ type: 'read', index: 2, target: 'value' }, writeCommand(fromVar('value', 'value', '+', 7), { index: 2 }), { type: 'read', index: 3, target: 'value' }];
      if (rank === 2) return [{ type: 'configure', start: 0, limit: 3, step: 1, delta: 1 }, { type: 'run', budget: 10 }];
      return [{ type: 'select', index: 2 }, { type: 'read', index: 2, target: 'value' }, write(0, 2, '+='), { type: 'read', index: 0, target: 'value' }];
    }
    if (group === 'functions') {
      const config = functionConfig(rank);
      const first = [{ type: 'call', ...config }, { type: 'run', budget: 10 }];
      if (rank === 1) return first.concat([{ ...literal('source', 1, '+='), scope: 'caller' }]);
      if (rank === 2) return first;
      return first.concat([{ type: 'call', source: 'var', value: 0, sourceVar: 'first', target: 'second' }, { type: 'run', budget: 10 }, { ...fromVar('base', 'second', '-', 0, 'first'), scope: 'caller' }]);
    }
    if (group === 'pointers') {
      const write = (pointer, value, op) => writeCommand(literal(rank === 3 ? 'fuel' : 'a', value, op), { pointer });
      const connect = (pointer, target) => ({ type: 'connect', pointer, target });
      if (rank === 1) return [connect('p', 'a'), write('p', 4, '+='), connect('p', 'b'), write('p', 4, '-=')];
      if (rank === 2) return [connect('p', 'a'), { type: 'copy', pointer: 'q', source: 'p' }, write('q', 11), writeCommand({ ...fromVar('a', 'b'), op: '+=' }, { pointer: 'p' }), connect('p', 'b'), write('p', 4)];
      return [connect('p', 'fuel'), { type: 'call', pointer: 'p' }, { type: 'run', budget: 10 }, connect('p', 'backup'), { type: 'call', pointer: 'p' }, { type: 'run', budget: 10 }];
    }
    if (rank === 1) return [{ type: 'write', index: 0, char: 'B' }, { type: 'write', index: 1, char: 'O' }, { type: 'broadcast' }, { type: 'measure' }];
    if (rank === 2) return [{ type: 'write', index: 2, char: '\\0' }, { type: 'measure' }, { type: 'broadcast' }];
    return [{ type: 'append', char: 'S' }, { type: 'broadcast' }, { type: 'measure' }, { type: 'inspect' }];
  }
  const titles = {
    variables: ['电量浮桥', '整箱补给', '负数账本'], conditions: ['通行闸门', '双重许可', '边界分流'],
    loops: ['三段轨道', '累计补给', '倒数边界'], arrays: ['定位与改写', '巡检累加', '边界修复'],
    functions: ['参数副本', '局部工作台', '返回接力'], pointers: ['对象接线', '共享目标', '引用补给'], strings: ['字符改装', '短波广播', '容量守门']
  };
  const objectives = {
    variables: ['让 charge、reserve 都为 10，buffer 为 3，修复浮桥。', '让 boxes 为 3、left 为 2、total 为 17、size 为 5，装好补给。', '让 quotient 为 -3、remainder 为 -2，dividend 为 -17、divisor 为 5。'],
    conditions: ['让机器人到 1，gate 为 1，score 为 4。', '让机器人到 1，energy 为 3、key 为 1、allowed 为 1、emergency 为 0。', '让机器人到 2，score 为 9、threshold 为 10、lane 为 2、approved 为 1。'],
    loops: ['配置循环，把机器人送到 6 并让循环结束。', '配置循环，让 sum 累计为 6 并结束。', '用可选择的起点、边界和步长累计为 6，并让循环结束。'],
    arrays: ['让 a 成为 {4,7,9,9}，index 为 3，value 为 9。', '让 a 成为 {3,5,7}，累计 sum 为 15，并结束遍历。', '安全把 a 改为 {10,1,5}，index 为 0，value 为 10。'],
    functions: ['让 source 为 5、result 为 7，并返回调用者。', '保持调用者 value 为 5，让 result 为 14，并返回调用者。', '让 first 为 6、second 为 12、base 为 6，所有调用均已返回。'],
    pointers: ['通过接线让 a 为 8、b 为 5，最终 p 指向 b。', '让 a 为 13、b 为 4，最终 p 指向 b、q 指向 a。', '让 fuel 为 8、backup 为 5，最终 p 指向 backup，函数已经返回。'],
    strings: ['广播 BOT，让 length 为 3，并保留容量内的零字符。', '在下标 2 提前终止，广播 CO，length 为 2，后面的 E 保留。', '在五格容量内得到并广播 CATS，length 为 4，full 为 1。']
  };
  const hints = {
    variables: '赋值只复制右侧当前值；可以自由选择对象、常量、变量和表达式。整数除法向零截断，余数与被除数同号。',
    conditions: '先设置传感器或比较配置，再执行实际分支；通行使用当前分支结果。边界比较与逻辑短路都按 C 语义执行。',
    loops: '配置初始化 i 并保留累计量；单步依次检查条件、执行循环体、更新 i。零步长也能实验，批量运行始终受预算限制。',
    arrays: '下标从零开始。整数索引可暂时越界，但实际读写必须在容量内；遍历先改元素，再累计新值。',
    functions: '实参在调用时复制到独立帧；单步可观察函数体与返回。可分别修改调用者和局部变量，返回值只写入选定接收对象。',
    pointers: '指针保存对象引用；复制后可产生别名，重接只改变当前指针。空指针可以保存和复制，不能解引用；指针形参也按值传递。',
    strings: '可向任意合法槽写 ASCII 字符或 \\0；广播和测长在首零停止。无终止符时拦截字符串读取，追加必须同时留出零字符容量。'
  };
  function numberField(name, label, value, min, max) {
    return { name, label, kind: 'number', value, min: min === undefined ? INT_MIN : min, max: max === undefined ? INT_MAX : max, step: 1 };
  }
  function selectField(name, label, value, options) {
    return { name, label, kind: 'select', value: String(value), options: options.map(item => typeof item === 'string' ? { value: item, label: '选择 ' + item } : { value: String(item.value), label: item.label }) };
  }
  function textField(name, label, value) { return { name, label, kind: 'text', value }; }
  function variableOptions(names) { return names.map(name => ({ value: name, label: '变量 ' + name })); }
  const sourceOptions = [{ value: 'literal', label: '整数常量' }, { value: 'var', label: '作用域内变量' }];
  const assignOptions = [{ value: '=', label: '直接赋值（=）' }, { value: '+=', label: '加后赋值（+=）' }, { value: '-=', label: '减后赋值（-=）' }, { value: '*=', label: '乘后赋值（*=）' }, { value: '/=', label: '整除后赋值（/=）' }, { value: '%=', label: '取余后赋值（%=）' }];
  const calcOptions = [{ value: 'none', label: '直接使用来源' }, { value: '+', label: '加法（+）' }, { value: '-', label: '减法（-）' }, { value: '*', label: '乘法（*）' }, { value: '/', label: '整数除法（/）' }, { value: '%', label: '余数（%）' }];
  const compareOptions = [{ value: '<', label: '小于（<）' }, { value: '<=', label: '小于等于（<=）' }, { value: '>', label: '大于（>）' }, { value: '>=', label: '大于等于（>=）' }, { value: '==', label: '等于（==）' }, { value: '!=', label: '不等于（!=）' }];
  function expressionFields(names, defaults) {
    const d = defaults || literal(names[0], 1);
    const options = variableOptions(names);
    return [selectField('op', '赋值方式', d.op, assignOptions), selectField('source', '左操作数来源', d.source, sourceOptions), numberField('value', '左操作数常量', d.value),
      selectField('sourceVar', '左操作数变量', d.sourceVar, options), selectField('calc', '右值表达式运算', d.calc, calcOptions), selectField('rhsSource', '右操作数来源', d.rhsSource, sourceOptions),
      numberField('rhsValue', '右操作数常量', d.rhsValue), selectField('rhsVar', '右操作数变量', d.rhsVar, options)];
  }
  function tool(type, title, button, fields) { return { type, title, button, fields: fields || [] }; }
  function runningTools() {
    return [tool('step', '逐句观察', '执行一步'), tool('run', '预算运行', '运行', [numberField('budget', '最多执行步数', 10, 1, RUN_LIMIT)])];
  }
  function callFields(scene) {
    const c = scene.config; const options = variableOptions(Object.keys(scene.vars));
    return [selectField('source', '实参来源', c.source, sourceOptions), numberField('value', '实参常量', c.value), selectField('sourceVar', '实参变量', c.sourceVar, options), selectField('target', '返回值接收变量', c.target, options)];
  }
  function toolsFor(state) {
    const s = state.scene; const group = groupOf(state.id); const rank = rankOf(state.id);
    const names = Object.keys(s.vars); const options = variableOptions(names); const c = s.config;
    const result = [];
    if (group === 'variables') result.push(tool('assign', '变量与表达式', '执行赋值', [selectField('target', '目标变量', names[0], options)].concat(expressionFields(names, rank === 1 ? fromVar('charge', 'reserve') : undefined))));
    if (group === 'conditions') {
      const sensors = rank === 2 ? ['energy', 'key'] : rank === 3 ? ['score', 'threshold'] : ['score'];
      result.push(tool('sense', '现场传感器', '设置传感器', [selectField('target', '传感器', sensors[0], variableOptions(sensors)), numberField('value', '传感器读数', s.vars[sensors[0]])]));
      result.push(tool('configure', '比较与逻辑配置', '应用条件', [
        selectField('sensor', '第一比较左侧变量', c.sensor, options), selectField('compare', '第一比较', c.compare, compareOptions), selectField('rightSource', '第一比较右侧来源', c.rightSource, sourceOptions), numberField('rightValue', '第一比较右侧常量', c.rightValue), selectField('rightVar', '第一比较右侧变量', c.rightVar, options),
        selectField('logic', '逻辑连接', c.logic, [{ value: 'single', label: '仅第一比较' }, { value: '&&', label: '逻辑与（&&）' }, { value: '||', label: '逻辑或（||）' }, { value: '!', label: '对第一比较取反（!）' }]),
        selectField('sensor2', '第二比较左侧变量', c.sensor2, options), selectField('compare2', '第二比较', c.compare2, compareOptions), selectField('rightSource2', '第二比较右侧来源', c.rightSource2, sourceOptions), numberField('rightValue2', '第二比较右侧常量', c.rightValue2), selectField('rightVar2', '第二比较右侧变量', c.rightVar2, options)
      ]));
      result.push(tool('branch', '执行配置好的条件', '运行实际分支'), tool('travel', '使用通路结果移动', '通行一次'), tool('consume', '通行消耗', '更新消耗', [numberField('amount', '扣减量', rank === 1 ? 2 : 1)]));
      if (rank > 1) result.push(tool('inspect', rank === 2 ? '检查紧急状态' : '检查积分区间', '执行检查'));
    }
    if (group === 'loops') {
      result.push(tool('configure', '装配循环轨道', '初始化循环', [numberField('start', '起点', c.start), numberField('limit', '终点边界', c.limit), numberField('step', '更新步长', c.step), selectField('compare', '循环比较', c.compare, compareOptions),
        selectField('body', '循环体', c.body, rank === 1 ? [{ value: 'move', label: '位置累加固定量' }, { value: 'moveIndex', label: '位置累加当前下标' }] : [{ value: 'sum', label: '累计当前下标' }, { value: 'add', label: '累计固定量' }, { value: 'set', label: '用当前下标覆盖累计量' }]), numberField('amount', '固定移动或累计量', c.amount)]));
      result.push(...runningTools());
    }
    if (group === 'arrays') {
      const defaultIndex = s.vars.index >= 0 && s.vars.index < s.cells.length ? s.vars.index : rank === 1 ? 2 : 0;
      result.push(tool('select', '索引变量', '设置索引', [numberField('index', '整数索引', s.vars.index)]));
      result.push(tool('read', '读取数组', '读取槽位', [numberField('index', '读取下标', defaultIndex), selectField('target', '接收变量', 'value', options)]));
      result.push(tool('write', '改写数组', '执行槽位赋值', [numberField('index', '写入下标', defaultIndex)].concat(expressionFields(names))));
      if (rank === 2) {
        result.push(tool('configure', '累计遍历', '初始化遍历', [numberField('start', '起点', c.start, 0, s.cells.length), numberField('limit', '结束边界（不包含）', c.limit, 0, s.cells.length), numberField('step', '更新步长', c.step, 1), numberField('delta', '先给每格增加', c.delta)]));
        result.push(...runningTools());
      }
    }
    if (group === 'functions') {
      result.push(tool('configure', '预设下次输入', '保存调用配置', callFields(s)), tool('call', '建立独立调用帧', '调用函数', callFields(s)), tool('body', '仅执行函数体语句', '执行一句函数体'), tool('return', '返回调用者', '执行返回'));
      result.push(...runningTools());
      const allNames = Array.from(new Set(names.concat(s.frame ? Object.keys(s.frame.vars) : [])));
      result.push(tool('assign', '作用域内自由赋值', '执行赋值', [selectField('scope', '作用域', 'caller', [{ value: 'caller', label: '调用者作用域' }, { value: 'local', label: '当前函数局部作用域' }]), selectField('target', '目标变量', names[0], variableOptions(allNames))].concat(expressionFields(allNames))));
    }
    if (group === 'pointers') {
      const pointerNames = Object.keys(s.pointers).concat(s.frame ? ['slot'] : []); const pointerOptions = pointerNames.map(name => ({ value: name, label: (name === 'slot' ? '形参指针 ' : '指针 ') + name }));
      result.push(tool('connect', '自由接线或重接', '更新指针目标', [selectField('pointer', '指针', 'p', pointerOptions), selectField('target', '目标对象', names[0], [{ value: 'null', label: '空指针（0）' }].concat(names.map(name => ({ value: name, label: '对象 ' + name + ' 的地址' })) ))]));
      result.push(tool('copy', '复制当前目标引用', '复制指针值', [selectField('pointer', '接收指针', rank === 2 ? 'q' : 'p', pointerOptions), selectField('source', '来源指针', 'p', pointerOptions)]));
      result.push(tool('write', '解引用改写对象', '执行间接赋值', [selectField('pointer', '解引用指针', 'p', pointerOptions)].concat(expressionFields(names))));
      result.push(tool('read', '解引用读取对象', '执行间接读取', [selectField('pointer', '解引用指针', 'p', pointerOptions), selectField('target', '接收变量', names[0], options)]));
      if (rank === 3) result.push(tool('call', '复制指针参数', '调用补给函数', [selectField('pointer', '实参指针', 'p', pointerOptions)]), tool('body', '执行指针函数体', '执行函数体'), tool('return', '销毁形参副本', '返回调用者'), ...runningTools());
    }
    if (group === 'strings') {
      result.push(tool('write', '自由改写字符槽位', '写入字符', [numberField('index', '写入下标', rank === 2 ? 2 : 0), textField('char', '单个 ASCII 字符或 \\0', rank === 2 ? '\\0' : 'B')]), tool('append', '检查容量后追加字符', '安全追加', [textField('char', '追加的 ASCII 字符', 'S')]), tool('broadcast', '按首个零字符广播', '广播当前字符串'), tool('measure', '测量当前字符串', '更新长度'));
      if (rank === 3) result.push(tool('inspect', '容量守门', '检查能否继续追加'));
    }
    result.push(tool('undo', '撤销操作', '撤销一步'), tool('reset', '复位设施', '重新开始'));
    return result;
  }
  function codeFor(state) {
    const s = state.scene; const group = groupOf(state.id); const rank = rankOf(state.id); const base = initialScene(state.id);
    const code = [];
    if (group === 'strings') code.push('#include <stdio.h>', '#include <string.h>');
    if (group === 'functions') code.push(...(rank === 1 ? ['int add(int x) {', '  x += 3;', '  return x;', '}'] : rank === 2 ? ['int adjust(int value) {', '  int local = value + 2;', '  value = local * 2;', '  return value;', '}'] : ['int twice(int n) {', '  return n * 2;', '}']));
    if (group === 'pointers' && rank === 3) code.push('void boost(int *slot) {', '  *slot += 3;', '}');
    code.push('// 初始现场');
    Object.entries(base.vars).forEach(([name, value]) => code.push('int ' + name + ' = ' + value + ';'));
    if (base.cells.length) code.push((group === 'strings' ? 'char text' : 'int a') + '[' + base.cells.length + '] = {' + base.cells.map(value => group === 'strings' ? charCode(value) : value).join(', ') + '};');
    Object.keys(base.pointers).forEach(name => code.push('int *' + name + ' = 0;'));
    if (group === 'loops') code.push('// 当前循环配置', 'for (i = ' + s.config.start + '; i ' + s.config.compare + ' ' + s.config.limit + '; i += ' + s.config.step + ') {',
      rank === 1 ? '  position += ' + (s.config.body === 'move' ? s.config.amount : 'i') + ';' : s.config.body === 'set' ? '  sum = i;' : '  sum += ' + (s.config.body === 'sum' ? 'i' : s.config.amount) + ';', '}');
    code.push('// 最近执行的语句与现场解释', ...s.trace, '// 当前整数对象：' + Object.entries(s.vars).map(([name, value]) => name + '=' + value).join('，'));
    if (s.frame) code.push('// 当前停留在 ' + s.frame.name + ' 调用帧，已执行函数体语句数为 ' + s.frame.pc + '。');
    return code;
  }
  function view(state) {
    const s = state.scene; const group = groupOf(state.id); const rank = rankOf(state.id);
    const vars = Object.entries(s.vars).map(([name, value]) => ({ name, value }));
    const frames = [];
    if (group === 'functions' || group === 'pointers' && rank === 3) frames.push({ name: 'main', vars: copy(vars) });
    if (s.frame) frames.push({ name: s.frame.name, vars: group === 'pointers' ? [{ name: 'slot', value: s.frame.slot === null ? '空指针' : '&' + s.frame.slot }] : Object.entries(s.frame.vars).map(([name, value]) => ({ name, value })) });
    const pointerList = Object.entries(s.pointers).map(([name, target]) => ({ name, target }));
    if (group === 'pointers' && s.frame) pointerList.push({ name: 'slot', target: s.frame.slot });
    const result = { title: titles[group][rank - 1], objective: objectives[group][rank - 1], hint: hints[group], vars,
      arrays: s.cells.length ? [{ name: group === 'strings' ? 'text' : 'a', values: s.cells.slice(), ...(s.cursor === null ? {} : { cursor: s.cursor }) }] : [],
      pointers: pointerList, frames, output: s.output, code: codeFor(state), tools: toolsFor(state), done: goal(state) };
    if (group === 'loops') result.canStep = loopCanStep(s);
    if (group === 'arrays' && rank === 2) result.canStep = arrayCanStep(s);
    if (group === 'functions' || group === 'pointers' && rank === 3) result.canStep = s.frame !== null;
    if (group === 'conditions' || group === 'loops' && rank === 1) result.robot = { position: s.vars.position, goal: group === 'loops' ? 6 : rank === 3 ? 2 : 1, route: s.route.slice() };
    return result;
  }
  CL.Facilities = Object.freeze({ ids, create, act, view, goal, restore, guide });
})(globalThis.CL = globalThis.CL || {});
