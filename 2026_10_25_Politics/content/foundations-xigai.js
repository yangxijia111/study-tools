'use strict';
// 习概第一章基础学习单元：依据已读取的官方报告原创整理，非教材全文、非真题。
// 本文件在原有内容之后加载；项目学习单元不冒充教材的原节标题。
(() => {
  const chapterId = 'ch-xg-1';
  const version = 'v1.1.0';
  const source = (locator) => ({ sourceId: 'S16', locator });
  const refs = (locator) => [source(locator)];
  const section = (number) => `${chapterId}-s${number}`;
  const metadata = { sourceStatus: 'verified', teacherReview: null, examFit: 'general', version };
  const practiceMetadata = { sourceNature: 'original', version, status: 'published' };

  window.POLITICS_SOURCES.push({
    id: 'S16', kind: 'authority',
    title: '习近平：决胜全面建成小康社会 夺取新时代中国特色社会主义伟大胜利——在中国共产党第十九次全国代表大会上的报告',
    publisher: '新华社（中国政府网刊载）',
    url: 'https://www.gov.cn/zhuanti/2017-10/27/content_5234876.htm',
    edition: '党的十九大报告（2017年10月18日）',
    accessedRanges: [
      '第一部分后半：新时代的历史方位、社会主要矛盾变化、两个没有变和基本路线',
      '第二部分：中国特色社会主义的道路、理论体系、制度、文化及其作用',
      '第三部分：四个自信、十四条基本方略及基本理论、基本路线、基本方略的收束段',
    ],
    verifiedOn: '2026-11-26', status: 'verified',
    note: '来源核对状态和日期沿用历史记录，不表示本次核读或转载授权。历史制作阶段记录通过 WebFetch 读取中国政府网正文并定向核对上述段落。报告日2017-10-18，网页刊载2017-10-27 19:30，两者分别记录。只据正文支持的论断原创整理，不将第二部分的四项根本成就直接改题为“改革开放以来一切成绩和进步的根本原因”。未核验独立开放转载许可，不复制整篇；来源核对不等于教师审校或当年广东考试范围确认。',
  });

  const points = [
    {
      id: 'xg-found-road', sectionId: section(1), title: '中国特色社会主义：道路、理论、制度与文化',
      tags: ['中国特色社会主义', '道路', '理论体系', '制度', '文化'], prerequisiteIds: [],
      sourceRefs: refs('第二部分，关于中国特色社会主义道路、理论体系、制度、文化的集中论述'),
      learnQuestion: '道路、理论体系、制度和文化各自发挥什么作用？为什么不能把它们当成四个互相替代的答案？',
      keyPoints: [
        { ...source('第二部分，中国特色社会主义四方面成就段'), text: '报告从道路、理论体系、制度、文化四方面说明中国特色社会主义的支撑；四者共同服务于发展，不能只保留其中一项。' },
        { ...source('第二部分，同段对四者作用的区分'), text: '区分作用时，道路对应实现目标的路径，理论体系提供行动指导，制度提供保障，文化提供精神力量。' },
      ],
      explanation: [
        '「原创解释」同一个建设任务可以分别问“沿什么方向走、依据什么认识行动、靠哪些制度运行、由什么精神力量支撑”。四个问题相互联系，却不是同一个问题的四种近义说法。',
        '「来源边界」本点训练的是报告对四个方面及其作用的区分，不把这个段落扩写成任意带有“根本原因”的设问；遇到不同论断，应另核原文。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：学习小组把一份发展方案拆成实施路径、理论理由、制度安排与文化动员四栏。分类有助于理解四个层面，不能把这份虚构方案当作实际政策成效证据。' },
      relations: { relatedIds: ['xg-found-confidence', 'xg-found-line'], notes: '先区分四个方面及作用，再学习四个自信；不要把“道路”与“基本路线”仅因字面相近而混用。' },
      recall: [
        { id: 'xg-found-road-r1', kind: 'recall', question: '分别说出道路、理论体系、制度、文化的作用。', reference: ['道路回答发展路径，理论体系提供行动指导，制度提供保障，文化提供精神力量；四者相互联系。（S16第二部分）'], hints: ['先把四个名词列全。', '分别对应路径、指导、保障、精神。', '不要把理论指导与制度保障互换。'], commonMisses: ['漏掉文化', '把四者都笼统解释为发展道路'] },
        { id: 'xg-found-road-r2', kind: 'explain', question: '为什么“只要制度完善，就不再需要理论指导和文化支撑”的说法不成立？', reference: ['它把不同作用误当成替代关系。制度安排不能替代理论对实践的指导，也不能替代文化提供的精神力量；四方面需要联系起来理解。'], hints: ['找出“只要……就不再需要”的推断。', '说明三者回答的问题不同。', '用“相互联系但不能替代”组织结论。'], commonMisses: ['只作判断不解释', '把关系说成彼此孤立'] },
      ],
    },
    {
      id: 'xg-found-era', sectionId: section(2), title: '新时代：发展新的历史方位',
      tags: ['新时代', '历史方位', '历史连续性'], prerequisiteIds: ['xg-found-road'],
      sourceRefs: refs('第一部分，进入新时代的历史方位及其意义段'),
      learnQuestion: '“进入新时代”是怎样的历史方位判断？它是否意味着社会制度或初级阶段已经改变？',
      keyPoints: [
        { ...source('第一部分，新时代历史方位段'), text: '党的十九大报告将中国特色社会主义进入新时代确定为我国发展新的历史方位。这是对发展所处方位的判断。' },
        { ...source('第一部分，主要矛盾变化后的两个没有变段'), text: '理解新时代须同时保留历史连续性：新的历史方位不等于宣布社会主义初级阶段已经结束。' },
      ],
      explanation: ['「原创解释」“新”强调发展进入新的历史方位，不是把此前道路、制度和国情一笔勾销。作答时先说明“什么发生变化”，再说明“哪些基本判断仍须坚持”。', '「易混提醒」历史方位、社会主要矛盾、社会所处阶段是不同层次。它们相互联系，但不能由其中一个词直接推出另一个层次完全改变。'],
      example: { kind: 'teaching', text: '原创教学情境：同学把“进入新时代”抄成“已经越过初级阶段”。检查这张卡片时，应指出他把历史方位判断改成了发展阶段结论，两者不能直接画等号。' },
      relations: { relatedIds: ['xg-found-contradiction', 'xg-found-unchanged'], notes: '形成“历史方位—主要矛盾的变化—基本国情仍须坚持”的完整认识。' },
      recall: [
        { id: 'xg-found-era-r1', kind: 'recall', question: '党的十九大报告对我国发展新的历史方位作出什么判断？', reference: ['中国特色社会主义进入新时代，这是我国发展新的历史方位。（S16第一部分）'], hints: ['回答的是“历史方位”。', '主语是中国特色社会主义。', '关键判断是“进入新时代”。'], commonMisses: ['答成2022年的中心任务', '把新时代理解为更换社会制度'] },
        { id: 'xg-found-era-r2', kind: 'explain', question: '如何反驳“进入新时代，所以初级阶段已经结束”的推断？', reference: ['新时代是新的历史方位，不是初级阶段结束的判断。报告明确要求，在主要矛盾变化后仍把握初级阶段这一基本国情。'], hints: ['先区分历史方位与发展阶段。', '联系“两个没有变”。', '指出题目跨越了判断层次。'], commonMisses: ['只重复新时代三个字', '否认发展变化本身'] },
      ],
    },
    {
      id: 'xg-found-contradiction', sectionId: section(2), title: '社会主要矛盾变化：需要与发展的对应',
      tags: ['社会主要矛盾', '美好生活', '不平衡不充分'], prerequisiteIds: ['xg-found-era'],
      sourceRefs: refs('第一部分，我国社会主要矛盾转化及人民需要扩展段'),
      learnQuestion: '新时代我国社会主要矛盾是什么？为什么不能把人民需要只理解为收入增长？',
      keyPoints: [
        { ...source('第一部分，社会主要矛盾的表述'), text: '社会主要矛盾的一方是人民日益增长的美好生活需要，另一方是不平衡不充分的发展；回答时要把两方完整对应。' },
        { ...source('第一部分，人民美好生活需要的具体说明'), text: '美好生活需要涉及物质文化生活，也涉及民主、法治、公平、正义、安全、环境等方面，不能缩减成单一收入指标。' },
      ],
      explanation: ['「原创解释」“不充分”提示发展仍有不足，“不平衡”提示地区、领域或群体之间存在差异。这里的解释用于理解关键词，不能把任意社会现象都机械归为同一种矛盾。', '「作答方法」先给主要矛盾的规范两端，再结合题中确有的材料解释对应关系。材料没提供的事实不要补造。'],
      example: { kind: 'teaching', text: '原创教学情境：某虚构社区收入提高，但公共服务可及性与环境质量仍有不足。分析时可联系美好生活需要的多方面性，而不能据此推断全国或任何真实地区的具体统计结论。' },
      relations: { relatedIds: ['xg-found-unchanged', 'xg-pt-renwu'], notes: '矛盾变化提示工作着力点，不等于基本国情改变；与第二章现代化任务衔接时应保留不同问题的层次。' },
      recall: [
        { id: 'xg-found-contradiction-r1', kind: 'recall', question: '完整写出新时代我国社会主要矛盾的两方。', reference: ['人民日益增长的美好生活需要和不平衡不充分的发展之间的矛盾。（S16第一部分）'], hints: ['先写人民需要，再写发展。', '需要前是“日益增长的”，发展前有两个限定。', '两个限定是“不平衡”“不充分”。'], commonMisses: ['漏不平衡或不充分', '仍使用旧表述作新时代答案'] },
        { id: 'xg-found-contradiction-r2', kind: 'explain', question: '为什么仅用收入增长衡量美好生活需要的满足情况不够？', reference: ['报告对需要的说明并不限于经济收入，还包括民主、法治、公平、正义、安全、环境等；只看收入会遗漏这些维度。'], hints: ['考虑物质之外的需要。', '回忆公平、安全、环境等方面。', '结论指向“不能缩成单一指标”。'], commonMisses: ['把收入说成毫不重要', '只有例子而没有理论联系'] },
      ],
    },
    {
      id: 'xg-found-unchanged', sectionId: section(2), title: '两个没有变：阶段与国际地位',
      tags: ['两个没有变', '社会主义初级阶段', '发展中国家'], prerequisiteIds: ['xg-found-contradiction'],
      sourceRefs: refs('第一部分，主要矛盾变化不改变历史阶段的论述'),
      learnQuestion: '主要矛盾变化后，哪两个基本判断没有变？如何把变化与没有变联系起来？',
      keyPoints: [
        { ...source('第一部分，两个没有变段'), text: '我国仍处于并将长期处于社会主义初级阶段，这一基本国情没有变。' },
        { ...source('第一部分，同段国际地位判断'), text: '我国是世界最大发展中国家，这一国际地位没有变。应将它与初级阶段的基本国情分别记忆。' },
      ],
      explanation: ['「原创解释」“变化”与“没有变”分别回答不同问题。主要矛盾变化要求调整认识与工作重点，长期阶段判断则约束目标和政策不能脱离实际。两方面并不互相取消。', '「易错提醒」不要把“两个没有变”写成“主要矛盾没有变”。也不要把最大发展中国家的国际地位，误写成已经成为发达国家。'],
      example: { kind: 'teaching', text: '原创教学情境：一份学习提纲正确写出主要矛盾的新表述，却据此删掉“初级阶段”。修订时应把新矛盾与长期阶段并列，而不是二选一。' },
      relations: { relatedIds: ['xg-found-era', 'xg-found-line'], notes: '历史方位、社会主要矛盾、基本国情和国际地位应分别识别；基本路线的理解也要联系初级阶段。' },
      recall: [
        { id: 'xg-found-unchanged-r1', kind: 'recall', question: '两个没有变分别是什么？', reference: ['仍处于并将长期处于社会主义初级阶段的基本国情没有变；世界最大发展中国家的国际地位没有变。（S16第一部分）'], hints: ['一项谈国内所处阶段。', '另一项谈国际地位。', '关键词：社会主义初级阶段、世界最大发展中国家。'], commonMisses: ['把国际地位当成发展阶段', '遗漏“长期”限定'] },
        { id: 'xg-found-unchanged-r2', kind: 'explain', question: '“主要矛盾已经变化”与“基本国情没有变”是否互相矛盾？为什么？', reference: ['不矛盾，两个判断处于不同层次。既要回应主要矛盾的新变化，也要从初级阶段的实际出发，不能用一方取消另一方。'], hints: ['比较两个判断的问题范围。', '一个讲主要矛盾，一个讲长期阶段。', '分别说明忽略变化、忽略国情的偏差。'], commonMisses: ['强行把两者归为非此即彼', '为了维护没有变而否认主要矛盾转化'] },
      ],
    },
    {
      id: 'xg-found-confidence', sectionId: section(3), title: '四个自信及其联系',
      tags: ['四个自信', '文化自信', '理论与实践'], prerequisiteIds: ['xg-found-road'],
      sourceRefs: refs('第三部分，坚定道路自信、理论自信、制度自信、文化自信的论述；第二部分四者作用'),
      learnQuestion: '四个自信有哪些？为什么坚定自信不等于拒绝学习或停止改革？',
      keyPoints: [
        { ...source('第三部分，八个明确后的相关表述'), text: '四个自信分别指道路自信、理论自信、制度自信、文化自信；不能把其中某一项替换为其他词。' },
        { ...source('第三部分，坚持全面深化改革及坚持新发展理念等基本方略'), text: '同一报告同时强调自信、改革和发展，理解自信不能推导出停止改革或拒绝吸收有益经验。' },
      ],
      explanation: ['「原创解释」自信与学习不是互斥选项。能说明坚持的依据，也能识别实践中的问题并推进改进，才没有把自信误解为固步自封。', '「答题提示」清单题先保证四项准确；辨析题再解释题目究竟把自信同什么错误结论连接起来，不能只重抄清单。'],
      example: { kind: 'teaching', text: '原创教学情境：一名同学认为“有制度自信就不用改进制度”。辨析这句话时，可联系报告同时部署全面深化改革，指出其把坚持与完善割裂。' },
      relations: { relatedIds: ['xg-found-road', 'xg-found-line'], notes: '四个自信对应中国特色社会主义的四个方面，不等同于“基本理论、基本路线、基本方略”这三个不同概念。' },
      recall: [
        { id: 'xg-found-confidence-r1', kind: 'recall', question: '不看提示，列出四个自信。', reference: ['道路自信、理论自信、制度自信、文化自信。（S16第三部分）'], hints: ['回忆中国特色社会主义的四个方面。', '前三个是道路、理论、制度。', '第四个是文化；不要换成一般能力或经济指标。'], commonMisses: ['漏文化自信', '把道路自信写成路线自信'] },
        { id: 'xg-found-confidence-r2', kind: 'explain', question: '“坚定制度自信意味着不再需要改革”的说法错在哪里？', reference: ['把坚持与完善割裂。报告同时强调自信与全面深化改革，坚定制度自信不能推出制度无需完善。'], hints: ['寻找“意味着”后的推断。', '联系坚持全面深化改革。', '结论是坚持与完善相联系。'], commonMisses: ['只答错误不解释', '反过来把改革理解为否定一切既有制度'] },
      ],
    },
    {
      id: 'xg-found-line', sectionId: section(3), title: '基本路线与基本方略：概念不要混用',
      tags: ['基本路线', '基本理论', '基本方略', '一个中心两个基本点'], prerequisiteIds: ['xg-found-unchanged'],
      sourceRefs: refs('第一部分基本路线段；第三部分十四条基本方略及收束段'),
      learnQuestion: '一个中心、两个基本点分别是什么？基本路线与基本方略为什么不能直接画等号？',
      keyPoints: [
        { ...source('第一部分，党的基本路线段'), text: '理解基本路线要抓住以经济建设为中心、坚持四项基本原则、坚持改革开放，并联系初级阶段的基本国情。' },
        { ...source('第三部分，十四条基本方略后的收束段'), text: '报告要求贯彻党的基本理论、基本路线、基本方略，并将第三部分的十四条坚持概括为新时代坚持和发展中国特色社会主义的基本方略。' },
      ],
      explanation: ['「原创解释」“一个中心、两个基本点”帮助记忆基本路线的核心内容，不等于基本路线完整表述只剩这几个字。遇到要求完整表述的题目，应另按完整要求作答。', '「分类方法」基本理论、基本路线与基本方略相互联系，但不是数量不同的同一张清单；十四条坚持也不能替换“四个自信”的四项内容。'],
      example: { kind: 'teaching', text: '原创教学情境：学习卡片甲问“两个基本点”，乙问“十四条坚持属于什么”。甲应答四项基本原则与改革开放，乙应答基本方略；两卡不能只因都含“基本”就合并。' },
      relations: { relatedIds: ['xg-found-confidence', 'xg-found-unchanged'], notes: '练习先识别题干问基本路线的核心内容还是基本方略，避免用相关但不对应的清单作答。' },
      recall: [
        { id: 'xg-found-line-r1', kind: 'recall', question: '一个中心、两个基本点各是什么？', reference: ['以经济建设为中心；坚持四项基本原则，坚持改革开放。这是基本路线的核心内容，不能代替其完整表述。（S16第一部分）'], hints: ['中心回答集中力量做什么。', '两个基本点分别涉及政治原则和发展动力。', '关键词：经济建设、四项基本原则、改革开放。'], commonMisses: ['把两个基本点写成民主和法治', '把核心内容冒充完整表述'] },
        { id: 'xg-found-line-r2', kind: 'explain', question: '为什么不能用四个自信直接回答“基本方略包括哪些坚持”？', reference: ['四个自信与基本方略回答不同问题。报告的四个自信是道路、理论、制度、文化；十四条坚持属于基本方略，应先识别题干概念后作答。'], hints: ['先找题干关键词“方略”。', '比较四项与十四条分别指什么。', '不要把数量或相关性当成同义关系。'], commonMisses: ['只按清单长度猜测', '认为四个自信不重要或与方略无关'] },
      ],
    },
  ].map((point) => ({ ...point, chapterId, ...metadata }));
  window.POLITICS_POINTS_XIGAI.push(...points);

  const option = (key, text, correct, why) => ({ key, text, correct, why });
  const question = (number, pointId, type, goal, difficulty, stem, options, explain, locator) => ({
    id: `q-xg-found-${String(number).padStart(2, '0')}`, chapterId, pointIds: [pointId], type, goal, difficulty,
    stem, options, explain, sourceRefs: refs(locator), ...practiceMetadata,
  });
  window.POLITICS_QUESTIONS_XIGAI.push(
    question(1, 'xg-found-road', 'single', 'memory', 1, '在十九大报告对中国特色社会主义四个方面作用的论述中，提供行动指导的是（　）。', [
      option('A', '道路', false, '道路回答实现目标的路径，本题问行动指导。'),
      option('B', '理论体系', true, '理论体系提供行动指导，与题干所问对应。'),
      option('C', '制度', false, '制度侧重保障，不能同理论指导互换。'),
      option('D', '文化', false, '文化侧重精神力量，不能取代理论体系的这一作用。'),
    ], '先识别题干问路径、指导、保障还是精神力量，再匹配概念。', '第二部分，中国特色社会主义四方面作用段'),
    question(2, 'xg-found-road', 'single', 'transfer', 2, '原创学习情境：同学把发展方案的制度安排与精神动员放进同一栏，认为二者可以完全替代。最恰当的修订是（　）。', [
      option('A', '只保留制度安排，删除文化支撑', false, '把制度保障扩成唯一作用，遗漏精神支撑。'),
      option('B', '只保留文化动员，制度自然形成', false, '文化作用不能替代制度保障。'),
      option('C', '分别识别制度保障与文化支撑，再说明二者联系', true, '既区分作用又保留联系，符合本点学习目标。'),
      option('D', '四个方面意思完全相同，任写一个即可', false, '四者并非同义词。'),
    ], '情境为原创分类训练，不描述任何真实项目。联系不能代替概念区分。', '第二部分，制度与文化的不同作用'),
    question(3, 'xg-found-era', 'single', 'memory', 1, '党的十九大报告所作出的我国发展新的历史方位判断是（　）。', [
      option('A', '中国特色社会主义进入新时代', true, '这是报告对新历史方位的明确判断。'),
      option('B', '我国已经越过社会主义初级阶段', false, '报告并未宣布初级阶段结束。'),
      option('C', '我国已经成为发达国家', false, '与报告关于发展中国家国际地位的判断不符。'),
      option('D', '我国不再存在发展不充分问题', false, '报告的主要矛盾判断恰包括发展不充分。'),
    ], '历史方位、发展阶段、国际地位属于不同层次，不能替换。', '第一部分，新时代历史方位段'),
    question(4, 'xg-found-era', 'single', 'discriminate', 2, '对“进入新时代”的理解，正确的是（　）。', [
      option('A', '此前形成的发展道路因此全部失效', false, '新方位并不等于否定历史连续性。'),
      option('B', '社会主义初级阶段从此结束', false, '混淆了新的历史方位与长期所处阶段。'),
      option('C', '基本国情判断可以不再考虑', false, '报告要求牢牢把握基本国情。'),
      option('D', '把握新的历史方位，同时坚持对基本国情的清醒认识', true, '把变化与没有变放在不同层次联系起来。'),
    ], '辨析时避免把“新”解释成一切基本判断都已改变。', '第一部分，新时代及两个没有变段'),
    question(5, 'xg-found-contradiction', 'single', 'memory', 1, '新时代我国社会主要矛盾中，与人民美好生活需要相对应的发展状况是（　）。', [
      option('A', '完全均衡且已经充分的发展', false, '取消了报告指出的现实矛盾。'),
      option('B', '不平衡不充分的发展', true, '两个限定都应保留。'),
      option('C', '仅仅收入增长速度不足', false, '将发展问题缩减成单一收入指标。'),
      option('D', '人民需要没有发生任何变化', false, '没有回答题干的发展一方，也否定了需要的扩展。'),
    ], '规范表述须完整对应需要一方和发展一方，不能漏掉“不平衡”或“不充分”。', '第一部分，主要矛盾转化段'),
    question(6, 'xg-found-contradiction', 'single', 'transfer', 2, '原创情境：某虚构社区收入提高后，居民仍希望改善公共服务、公平和环境。合适的分析是（　）。', [
      option('A', '收入提高就等于所有需要均已满足', false, '把美好生活需要缩成收入一项。'),
      option('B', '这些诉求证明物质需要完全不重要', false, '需要扩展并不取消物质需要。'),
      option('C', '美好生活需要有多个方面，应结合材料分析发展短板', true, '既考虑多方面需要，也不超出材料证据。'),
      option('D', '凭此一例即可计算全国公共服务水平', false, '虚构情境既无全国统计样本，也不能证明真实成效。'),
    ], '材料训练要在确有事实范围内建立理论联系，不能由局部或虚构情境编造总体结论。', '第一部分，美好生活需要多方面扩展段'),
    question(7, 'xg-found-unchanged', 'multi', 'memory', 1, '依据十九大报告，“两个没有变”包括（多选）。', [
      option('A', '仍处于并将长期处于社会主义初级阶段的基本国情', true, '这是基本国情一项。'),
      option('B', '社会主要矛盾仍保持原来的表述', false, '主要矛盾已发生转化，不属于没有变。'),
      option('C', '世界最大发展中国家的国际地位', true, '这是国际地位一项。'),
      option('D', '人民需要永远局限于单一物质指标', false, '与报告对需要扩展的分析不符。'),
    ], '本题完整命中A、C才正确，注意主要矛盾变化与两项基本判断并存。', '第一部分，两个没有变段'),
    question(8, 'xg-found-unchanged', 'single', 'discriminate', 2, '“基本国情没有变，所以社会主要矛盾也没有变化。”这一推断的主要问题是（　）。', [
      option('A', '两个没有变的内容太多', false, '条目多少不是逻辑问题。'),
      option('B', '基本国情没有变本身就是错误判断', false, '基本国情没有变是报告明确坚持的判断。'),
      option('C', '社会主要矛盾与发展阶段没有任何联系', false, '二者有关联，但不能等同；完全割裂同样错误。'),
      option('D', '把不同层次的判断等同，否定了报告指出的矛盾转化', true, '保留长期阶段判断不等于否认主要矛盾变化。'),
    ], '既不能混同两个层次，也不能把它们割裂成毫无关系。', '第一部分，主要矛盾变化不改变历史阶段段'),
    question(9, 'xg-found-confidence', 'multi', 'memory', 1, '下列属于四个自信的有（多选）。', [
      option('A', '道路自信', true, '属于四个自信。'),
      option('B', '理论自信', true, '属于四个自信。'),
      option('C', '制度自信', true, '属于四个自信。'),
      option('D', '文化自信', true, '属于四个自信；本题四项都应选择。'),
    ], '多选题不预设必有干扰项；本题完整答案为A、B、C、D。', '第三部分，四个自信表述'),
    question(10, 'xg-found-confidence', 'single', 'discriminate', 2, '“坚定制度自信，就没有必要进一步改革完善制度。”正确的辨析是（　）。', [
      option('A', '正确，自信意味着拒绝一切改变', false, '把自信误解成停止完善。'),
      option('B', '错误，坚持制度自信与推进改革完善并不矛盾', true, '报告同时强调自信和全面深化改革。'),
      option('C', '错误，因为改革要求否定全部既有制度', false, '改革完善不等于全盘否定。'),
      option('D', '无法判断，因为报告完全没有谈改革', false, '报告的基本方略包含坚持全面深化改革。'),
    ], '理解坚持与完善的关系，避免在两种绝对化结论中二选一。', '第三部分，四个自信与坚持全面深化改革'),
    question(11, 'xg-found-line', 'single', 'memory', 1, '基本路线核心内容中的“两个基本点”是（　）。', [
      option('A', '坚持四项基本原则、坚持改革开放', true, '与一个中心共同构成基本路线的核心内容。'),
      option('B', '坚持经济建设、坚持文化建设', false, '以经济建设为中心属于一个中心，不能这样替换两个基本点。'),
      option('C', '道路自信、理论自信', false, '属于四个自信的部分内容，概念错位。'),
      option('D', '基本国情、国际地位', false, '属于两个没有变涉及的判断层次，不是两个基本点。'),
    ], '核心内容不等于完整表述，作答应先核对题干要求。', '第一部分，党的基本路线段'),
    question(12, 'xg-found-line', 'multi', 'discriminate', 2, '关于基本理论、基本路线、基本方略，正确的有（多选）。', [
      option('A', '三者相互联系，不能因都含“基本”就视为同义词', true, '报告并列强调三者，应区分而联系理解。'),
      option('B', '十九大报告第三部分的十四条坚持属于基本方略', true, '报告在十四条之后作出这一概括。'),
      option('C', '一个中心、两个基本点就是四个自信的另一种叫法', false, '基本路线的核心内容与四个自信不是同一清单。'),
      option('D', '贯彻基本路线仍须联系社会主义初级阶段的基本国情', true, '报告强调牢牢把握基本国情与坚持基本路线。'),
    ], '答案A、B、D；每项均需对准各自的概念层次，不能用相关词替换题干所问。', '第一部分基本路线；第三部分十四条基本方略后的收束段'),
  );

  window.POLITICS_SHORTANSWERS.push(
    {
      id: 'sa-xg-found-01', chapterId, pointIds: ['xg-found-contradiction', 'xg-found-unchanged'], type: 'discriminate', goal: 'discriminate', difficulty: 2,
      stem: '辨析：“我国社会主要矛盾已经转化，因此我国已经不再处于社会主义初级阶段。”',
      trainingPoints: ['判断', '主要矛盾的新表述', '基本国情', '两个层次的联系'],
      reference: ['该说法错误，把社会主要矛盾与长期发展阶段等同。', '主要矛盾是人民日益增长的美好生活需要和不平衡不充分的发展之间的矛盾。', '矛盾变化没有改变对历史阶段的判断，仍须把握初级阶段的基本国情与最大发展中国家的国际地位。', '因此，既要回应新的需要和发展短板，也不能脱离长期国情提出超阶段结论。'],
      commonMisses: ['只判错不解释层次', '用两个没有变否定主要矛盾变化', '把没有变写成没有发展'],
      sourceRefs: refs('第一部分，主要矛盾及两个没有变段'), ...practiceMetadata,
    },
    {
      id: 'sa-xg-found-02', chapterId, pointIds: ['xg-found-road', 'xg-found-confidence', 'xg-found-line'], type: 'short-answer', goal: 'explain', difficulty: 2,
      stem: '请说明四个自信的内容，并区分它们与“一个中心、两个基本点”所回答的问题。',
      trainingPoints: ['四项完整', '基本路线核心内容', '概念区分', '联系与不能替代'],
      reference: ['四个自信是道路自信、理论自信、制度自信、文化自信。', '一个中心是以经济建设为中心；两个基本点是坚持四项基本原则和坚持改革开放，属于基本路线的核心内容。', '两组概念相互联系，但前者指向中国特色社会主义四个方面的自信，后者是基本路线核心内容的概括，不能相互替代。', '若题目要求基本路线完整表述，不能只写核心内容。'],
      commonMisses: ['漏掉文化自信', '把道路与路线仅因字面相近混同', '把核心内容当成完整表述'],
      sourceRefs: refs('第一部分基本路线；第二、三部分四个方面及四个自信'), ...practiceMetadata,
    },
  );
  window.POLITICS_CONTRASTS.push({
    id: 'ct-xg-found-01', chapterId, pointIds: ['xg-found-contradiction', 'xg-found-unchanged'], title: '主要矛盾的变化与两个没有变',
    concepts: ['主要矛盾变化', '两个没有变'],
    dimensions: [
      { name: '回答问题', values: { '主要矛盾变化': '人民需要与发展状况之间的主要矛盾如何表述', '两个没有变': '基本国情与国际地位如何判断' } },
      { name: '核心内容', values: { '主要矛盾变化': '美好生活需要与不平衡不充分的发展', '两个没有变': '社会主义初级阶段；世界最大发展中国家' } },
      { name: '理解要求', values: { '主要矛盾变化': '回应需要扩展与发展短板', '两个没有变': '不脱离长期阶段和实际国情' } },
      { name: '常见误读', values: { '主要矛盾变化': '据此误判初级阶段已经结束', '两个没有变': '据此误判主要矛盾也没有变化' } },
    ],
    practice: { question: '“既然两个没有变，就不必研究主要矛盾的新变化。”请判断并说明理由。', reference: ['错误，两个判断处于不同层次。基本国情和国际地位没有变，不取消主要矛盾的转化；分析现实既要回应新变化，也要立足长期国情。'] },
    sourceRefs: refs('第一部分，主要矛盾变化及两个没有变段'), ...practiceMetadata,
  });
  window.POLITICS_STRUCTURES.push({
    id: 'st-xg-found-01', chapterId, kind: 'outline', title: '新时代与基本路线：关键概念补全',
    pointIds: ['xg-found-era', 'xg-found-contradiction', 'xg-found-unchanged', 'xg-found-confidence', 'xg-found-line'],
    instruction: '先从记忆填入每空对应的关键词，再对照反馈。每空只对应一个概念。',
    blanks: [
      { id: 'st-xg-found-b1', cue: '我国发展新的历史方位：中国特色社会主义进入＿＿＿＿', answer: '新时代', alternates: [] },
      { id: 'st-xg-found-b2', cue: '主要矛盾的发展一方：＿＿＿＿的发展', answer: '不平衡不充分', alternates: ['不平衡、不充分'] },
      { id: 'st-xg-found-b3', cue: '基本国情：仍处于并将长期处于社会主义＿＿＿＿', answer: '初级阶段', alternates: [] },
      { id: 'st-xg-found-b4', cue: '四个自信：道路、理论、制度、＿＿＿＿自信', answer: '文化', alternates: [] },
      { id: 'st-xg-found-b5', cue: '基本路线的一个中心：以＿＿＿＿为中心', answer: '经济建设', alternates: [] },
      { id: 'st-xg-found-b6', cue: '两个基本点：坚持四项基本原则、坚持＿＿＿＿', answer: '改革开放', alternates: [] },
    ],
    reference: ['依次为：新时代；不平衡不充分；初级阶段；文化；经济建设；改革开放。', '这些空分别对应历史方位、主要矛盾、基本国情、自信与基本路线，不能因同处第一章而互换。'],
    sourceRefs: refs('第一部分，新时代/主要矛盾/基本国情/基本路线；第三部分四个自信'), ...practiceMetadata,
  });

  const course = window.POLITICS_COURSES.find((item) => item.id === 'xigai');
  const chapter = course.chapters.find((item) => item.id === chapterId);
  Object.assign(chapter, {
    status: 'ready',
    sections: [
      { id: section(1), title: '项目学习单元一：中国特色社会主义的四个方面' },
      { id: section(2), title: '项目学习单元二：新时代、主要矛盾与基本国情' },
      { id: section(3), title: '项目学习单元三：自信与基本路线' },
    ],
  });
})();
