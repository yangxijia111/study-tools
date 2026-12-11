(function (CL) {
  'use strict';

  const stations = [
    { id: 'variables', title: '变量工作台', subtitle: '赋值、整数除法与余数', icon: 'V', accent: '#eb9d38' },
    { id: 'conditions', title: '条件闸门', subtitle: '比较、逻辑与分支', icon: '?', accent: '#e27b64' },
    { id: 'loops', title: '循环轨道', subtitle: '起点、条件、步长与累计', icon: 'L', accent: '#d7b64c' },
    { id: 'arrays', title: '数组仓库', subtitle: '下标、读写与合法边界', icon: '[]', accent: '#60ae98' },
    { id: 'functions', title: '函数工坊', subtitle: '值传递、局部变量与返回', icon: 'f', accent: '#699acb' },
    { id: 'pointers', title: '指针接线台', subtitle: '取地址、解引用与对象引用', icon: '&', accent: '#a290ce' },
    { id: 'strings', title: '字符串终端', subtitle: 'ASCII 字符、终止符与容量', icon: 'Aa', accent: '#cf86a4' }
  ];

  function mission(stationId, rank, title, brief, goal, concept, code, question, options, answer, explanation) {
    return { id: stationId + '-' + rank, stationId, title, rank, brief, goal, concept, code,
      review: { question, options, answer, explanation } };
  }

  const missions = [
    mission('variables', 1, '电量搬运', '把数值写进三个独立变量，观察每次赋值后的内存。', '依次完成四次赋值，让电量和备用量得到新的数值。', '赋值复制右侧当前的值，后续修改不会自动同步。', [
      'int charge = 4;', 'int reserve = 7;', 'int buffer = 0;',
      'charge = reserve;', 'reserve = charge + 3;', 'buffer = reserve - charge;', 'charge += buffer;'
    ], '执行 charge = reserve 后，两个变量是否成为同一个对象？', ['是，后续修改会同步', '否，只复制当时的数值', '只有数值相等时才会同步'], 1, '赋值复制数值。charge 和 reserve 仍然各自保存自己的值。'),
    mission('variables', 2, '整箱分配', '把物资按固定箱容量分配，再用商和余数重建原数。', '计算整箱数、余数并重建物资总数。', '正整数除法得到整箱数，余数表示未装满一箱的部分。', [
      'int total = 17, size = 5;', 'int boxes = 0, left = 0;', 'boxes = total / size;',
      'left = total % size;', 'total = boxes * size;', 'total += left;'
    ], '17 / 5 在两个操作数都是 int 时的结果是什么？', ['3.4', '4', '3'], 2, '整数除法的结果仍为整数，17 / 5 得到 3，17 % 5 得到 2。'),
    mission('variables', 3, '负数账本', '按照 C 的整数规则处理一笔负数记录。', '计算负数的商和余数，验证重建等式。', 'C99 及之后的整数除法向零截断；非零余数与被除数同号。', [
      'int dividend = -17, divisor = 5;', 'int quotient = 0, remainder = 0;',
      'quotient = dividend / divisor;', 'remainder = dividend % divisor;',
      'dividend = quotient * divisor;', 'dividend += remainder;'
    ], '-17 % 5 的结果是什么？', ['-2', '2', '3'], 0, '-17 / 5 向零截断为 -3，因此 -17 = (-3) * 5 + (-2)。本关不涉及除零或溢出。'),
    mission('conditions', 1, '通行闸门', '执行比较并打开对应闸门，随后移动机器人。', '选择实际执行的分支，并完成位置与积分的更新。', '关系表达式产生 0 或 1，if 根据条件选择一条分支。', [
      'int score = 6;', 'int gate = 0, position = 0;', 'if (score >= 5) {', '  gate = 1;',
      '} else {', '  gate = -1;', '}', 'position += gate;', 'score -= 2;'
    ], 'score 恰好等于 5 时，score >= 5 是否为真？', ['为真', '为假', '取决于前一次比较'], 0, '>= 包含相等的情况，因此边界值 5 也能通过。'),
    mission('conditions', 2, '双重许可', '同时检查能量和钥匙，再检查是否需要紧急处理。', '执行逻辑与、逻辑或，并移动到获得许可的位置。', '&& 要求两侧都为真，|| 只要一侧为真；逻辑结果为 0 或 1。', [
      'int energy = 4, key = 1;', 'int allowed = 0, emergency = -1, position = 0;',
      'allowed = (energy >= 3 && key == 1);', 'energy -= 1;',
      'emergency = (energy < 3 || key == 0);', 'position += allowed;'
    ], '逻辑或 a || b 何时为假？', ['任意一侧为假', '两侧都为假', '两侧都为真'], 1, '逻辑或只有两侧都为假时才得到 0。本关表达式没有求值副作用。'),
    mission('conditions', 3, '边界分流', '区分大于和大于等于，验证相等时的分支。', '分流、移动、扣减积分，再检查区间。', '严格比较不包含边界；区间检查需要把两个比较用 && 连接。', [
      'int score = 10, threshold = 10;', 'int lane = 0, position = 0, approved = 0;',
      'if (score > threshold) {', '  lane = 1;', '} else {', '  lane = 2;', '}',
      'position += lane;', 'score -= 1;', 'approved = (score >= 0 && score < threshold);'
    ], 'score == threshold 时，score > threshold 会走哪一条分支？', ['if 分支', 'else 分支', '两条分支都执行'], 1, '相等不满足严格大于，所以只执行 else 分支。'),
    mission('loops', 1, '三段轨道', '先装配循环参数，再逐轮驱动机器人。', '设置从 0 开始、i < 3、步长为 1 的循环，完成三次移动。', 'for 先初始化，每轮检查条件，执行循环体，最后执行步进。', [
      'int position = 0;', 'int start = 0, limit = 3, step = 1;', 'int i = start;',
      'for (; i < limit; i += step) {', '  position += 2;', '}'
    ], 'for (int i = 0; i < 3; i++) 执行循环体几次？', ['2 次', '3 次', '4 次'], 1, '进入循环体时的 i 依次为 0、1、2；i 为 3 时条件为假。'),
    mission('loops', 2, '累计补给', '配置循环，并把每一轮的 i 累计到 sum。', '累计 1、2、3，观察 i 和 sum 分别变化。', '累计量保留上一轮结果；循环变量与累计量是两个不同对象。', [
      'int sum = 0;', 'int start = 1, limit = 4, step = 1;', 'int i = start;',
      'for (; i < limit; i += step) {', '  sum += i;', '}'
    ], 'sum += i 表示什么？', ['sum 每次都被 i 覆盖', '把当前 i 加到原来的 sum', '把 i 增加 sum'], 1, '复合赋值在这里相当于 sum = sum + i。'),
    mission('loops', 3, '倒数边界', '用负步长倒数，留意 >= 包含的最后一轮。', '设置从 3 到 0 的倒数循环，并完成四轮累计。', '循环方向要与条件相配；加上 0 的一轮仍会执行步进。', [
      'int sum = 0;', 'int start = 3, limit = 0, step = -1;', 'int i = start;',
      'for (; i >= limit; i += step) {', '  sum += i;', '}'
    ], 'i 从 3 倒数且条件为 i >= 0，循环体执行几次？', ['3 次', '4 次', '0 次'], 1, '3、2、1、0 都满足条件。最后一轮虽然 sum 不变，循环仍然发生并结束。'),
    mission('arrays', 1, '定位与改写', '点击合法数组槽位，读取并修改其中的元素。', '先修改下标 2，再读取最后一个合法槽位。', '数组下标从 0 开始；读取复制数值，写入改变对应元素。', [
      'int a[4] = {4, 7, 2, 9};', 'int index = -1, value = 0;', 'index = 2;',
      'value = a[index];', 'a[index] = value + 7;', 'index = 3;', 'value = a[index];'
    ], 'a 有 4 个元素时，最后一个合法下标是多少？', ['4', '3', '取决于元素值'], 1, '合法下标是 0、1、2、3。下标 4 不能用于读写这个数组。'),
    mission('arrays', 2, '巡检累加', '每轮点击 i 对应的槽位使它加一，再累计更新后的元素。', '完成三个槽位的修改和求和。', '循环中的数组访问必须保证 0 <= i < 元素个数。', [
      'int a[3] = {2, 4, 6};', 'int sum = 0, i = 0;', 'for (; i < 3; i++) {',
      '  a[i] += 1;', '  sum += a[i];', '}'
    ], '先执行 a[i] += 1，再执行 sum += a[i]，累计的是哪个值？', ['修改前的值', '修改后的值', '下标 i'], 1, '两个语句按顺序执行，因此累计更新后的数组元素。'),
    mission('arrays', 3, '边界修复', '索引目前等于数组长度，必须先修复，才能读取。', '修复索引、读取元素，再安全修改第一个元素。', '越界访问不会被执行；长度本身不是合法元素下标。', [
      'int a[3] = {8, 1, 5};', 'int index = 3, value = 0;', 'index = 2;',
      'value = a[index];', 'index = 0;', 'a[index] += 2;', 'value = a[index];'
    ], '能否通过读取 a[3] 获取三元素数组的末尾元素？', ['可以', '不可以，必须先改为合法下标', '只读不写就可以'], 1, 'a[3] 已经越界。模型会拒绝该操作，不会读取或写入不存在的元素。'),
    mission('functions', 1, '参数副本', '把调用者的值复制到形参，修改局部副本，再接收返回值。', '完成一次函数调用，并继续修改调用者变量。', 'C 按值传递参数；形参与调用者变量相互独立。', [
      'int add(int x) {', '  x += 3;', '  return x;', '}', 'int source = 4;',
      'int result = 0;', 'result = add(source);', 'source += 1;'
    ], '在 add 中改变 x，会不会直接改变 source？', ['会', '不会，x 是参数副本', '只在返回之前会'], 1, '调用时复制 source 的值。返回值写入 result，不会自动回写 source。'),
    mission('functions', 2, '局部工作台', '调用帧里有形参和局部变量，调用者保留自己的同名变量。', '建立调用帧、计算局部变量并返回结果。', '不同函数作用域中的同名变量不是同一个对象。', [
      'int adjust(int value) {', '  int local = value + 2;', '  value = local * 2;',
      '  return value;', '}', 'int value = 5, result = 0;', 'result = adjust(value);'
    ], 'adjust 的形参 value 变成 14 后，调用者的 value 是多少？', ['14', '7', '5'], 2, '形参在独立调用帧中。调用者的 value 始终为 5，result 接收返回的 14。'),
    mission('functions', 3, '返回接力', '把第一次返回值作为下一次调用的实参。', '依次完成两次调用，再计算调用者的最终值。', 'return 把结果交给调用处，每次调用都会建立新的形参副本。', [
      'int twice(int n) {', '  return n * 2;', '}', 'int base = 3, first = 0, second = 0;',
      'first = twice(base);', 'second = twice(first);', 'base = second - first;'
    ], '第二次 twice 调用的形参 n 从哪里获得初值？', ['上次形参留下的值', '本次实参 first 的当前值', '自动恢复为 0'], 1, '每次调用都复制本次实参的当前值。两次调用帧独立存在。'),
    mission('pointers', 1, '对象接线', '把指针接到对象，再通过解引用修改目标。', '依次连接 a 和 b，并分别修改所指对象。', '&a 取得对象地址；*p 访问 p 当前所指对象。模型用对象引用模拟，不表示实际字节地址。', [
      'int a = 4, b = 9;', 'int *p = 0;', 'p = &a;', '*p += 4;', 'p = &b;', '*p -= 4;'
    ], '执行 p = &b 后，*p 修改哪个对象？', ['a', 'b', '指针 p 本身'], 1, 'p 保存的目标已经换成 b，解引用读写的是 b。对象接线不假定 int 的字节数。'),
    mission('pointers', 2, '共享目标', '把两个指针连接到同一对象，再只改变其中一条连接。', '观察别名写入，并验证重接 p 不会重接 q。', '复制指针值会共享目标；后来重接某个指针不会改变另一个指针。', [
      'int a = 6, b = 2;', 'int *p = 0, *q = 0;', 'p = &a;', 'q = p;', '*q = 11;',
      '*p += b;', 'p = &b;', '*p = 4;'
    ], 'p 和 q 都指向 a，随后 p = &b，q 仍指向哪里？', ['a', 'b', '空目标'], 0, 'q 保存自己的指针值，改变 p 的目标不会改变 q 的目标。'),
    mission('pointers', 3, '引用补给', '把指针值传入函数，通过形参指针修改调用者的对象。', '给两个不同对象各补给一次，并观察调用帧中的指针。', '指针参数也按值传递，但复制后的指针仍指向原对象。这里不进行地址数值运算。', [
      'void boost(int *slot) {', '  *slot += 3;', '}', 'int fuel = 5, backup = 2;',
      'int *p = 0;', 'p = &fuel;', 'boost(p);', 'p = &backup;', 'boost(p);'
    ], 'boost 的 slot 是指针副本，为什么还能改变 fuel？', ['C 自动改成按引用传参', '副本仍然指向同一个 fuel 对象', '因为所有局部变量都共享内存'], 1, '参数仍按值传递。复制的是指针值，*slot 因而访问调用者的同一个对象。'),
    mission('strings', 1, '字符改装', '按本关明确采用的 ASCII 编码修改字符数组。', '改写两个字符、找到终止符并计算可见长度。', 'C 字符串保存在字符数组中，首个值为 0 的字符结束字符串。', [
      '#include <stdio.h>', '#include <string.h>',
      "char text[6] = {'C', 'A', 'T', '\\0', '\\0', '\\0'};", 'int length = 0;', "text[0] = 'B';",
      "text[1] = 'O';", 'printf("%s", text);', 'length = (int)strlen(text);'
    ], '字符串终止符 \\0 是哪一个值？', ['ASCII 字符数字 0，即 48', '数值 0', '数组最后一个非零值'], 1, '\\0 表示零字符，其数值是 0，区别于字符 \'0\' 的 ASCII 值 48。'),
    mission('strings', 2, '提前终止', '在中间放入零字符，再恢复字符，观察长度改变。', '把字符串缩短，再恢复原内容并输出。', '字符串在第一个零字符停止，后面的数组槽位仍然存在。', [
      '#include <stdio.h>', '#include <string.h>',
      "char text[6] = {'C', 'O', 'D', 'E', '\\0', '\\0'};", 'int length = 0;',
      "text[2] = '\\0';", 'length = (int)strlen(text);', "text[2] = 'D';",
      'length = (int)strlen(text);', 'printf("%s", text);'
    ], '把 text[2] 改成 \\0 后，text[3] 的 E 是否被删除？', ['被删除', '仍在数组中，但不再属于当前可见字符串', '自动移动到下标 2'], 1, '写入零字符只改变指定元素；后方槽位仍保留，只是字符串读取提前停止。'),
    mission('strings', 3, '容量守门', '追加一个字符并保留终止符，随后判断还能否继续追加。', '安全得到 CATS，计算长度并拒绝超出容量的追加。', '容量包含终止符空间；追加一个字符还必须给新的零字符留下位置。', [
      '#include <stdio.h>', '#include <string.h>',
      "char text[5] = {'C', 'A', 'T', '\\0', '\\0'};", 'int length = 3, full = 0;',
      "text[length] = 'S';", "text[length + 1] = '\\0';", 'printf("%s", text);',
      'length = (int)strlen(text);', 'if (length + 1 < 5) {', "  text[length] = '!';",
      "  text[length + 1] = '\\0';", '} else {', '  full = 1;', '}'
    ], '容量为 5 的字符数组最多能保存几个 ASCII 字符组成的 C 字符串？', ['5 个', '4 个', '6 个'], 1, '必须至少留一个元素保存零字符，所以最多保存 4 个非零 ASCII 字符。')
  ];

  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.keys(value).forEach(function (key) { freeze(value[key]); });
      Object.freeze(value);
    }
    return value;
  }

  const byId = Object.create(null);
  missions.forEach(function (item) { byId[item.id] = item; });
  CL.Curriculum = freeze({ stations, missions, get: function (id) { return byId[id] || null; } });
})(globalThis.CL = globalThis.CL || {});
