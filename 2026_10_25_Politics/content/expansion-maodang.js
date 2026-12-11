'use strict';
// 毛概未发布章节的原创最小学习闭环：只追加新来源、考点与练习，不改旧数组内容。
// 沿用既有来源记录独立归纳；网页不是教材，不复制整本或大段教材，也不代表教师审校或当年考试适配。
// 本文件由主控在既有内容数组加载后挂载；单独执行会因缺少数组而明确报错。
(function () {
  const names = [
    'POLITICS_SOURCES', 'POLITICS_POINTS_MAODANG', 'POLITICS_QUESTIONS_MAODANG',
    'POLITICS_SHORTANSWERS', 'POLITICS_CONTRASTS', 'POLITICS_STRUCTURES',
    'POLITICS_MATERIALS', 'POLITICS_COURSES', 'POLITICS_POINTS_XIGAI', 'POLITICS_QUESTIONS_XIGAI',
  ];
  names.forEach(function (name) {
    if (!Array.isArray(window[name])) throw new Error('毛概扩充单元要求先加载数组：' + name);
  });

  const sourceMeta = {
    teacherReview: null,
    examFit: 'general',
    version: 'v1.1.0',
    sourceStatus: 'verified',
    status: 'published',
  };
  const questionMeta = {
    sourceNature: 'original',
    version: 'v1.1.0',
    status: 'published',
  };
  const sourceRef = function (sourceId, locator) {
    return [{ sourceId: sourceId, locator: locator }];
  };
  const refs = function (sourceId, locator) {
    return sourceRef(sourceId, locator);
  };
  const recallPair = function (id, recallQuestion, recallReference, explainQuestion, explainReference) {
    return [
      {
        id: id + '-r1', kind: 'recall', question: recallQuestion,
        reference: [recallReference],
        hints: ['先回忆本点的核心限定词，再组织完整句子。', '回答时同时写出事实与它所回答的问题。'],
        commonMisses: ['只写关键词而不说明关系', '把本点与相邻章节概念混用'],
      },
      {
        id: id + '-r2', kind: 'explain', question: explainQuestion,
        reference: [explainReference],
        hints: ['先判断题干的层次，再补出官方原文支持的理由。', '结尾说明为什么不能作绝对化理解。'],
        commonMisses: ['只作判断不解释', '把历史事实改写成未经来源支持的结论'],
      },
    ];
  };
  const makePoint = function (item) {
    return Object.assign({}, sourceMeta, item);
  };
  const makeQuestion = function (id, chapterId, pointIds, stem, options, explain, sourceId, locator) {
    return Object.assign({}, questionMeta, {
      id: id,
      chapterId: chapterId,
      pointIds: pointIds,
      type: 'single',
      goal: 'memory',
      difficulty: 1,
      stem: stem,
      options: options,
      explain: explain,
      sourceRefs: refs(sourceId, locator),
    });
  };
  const makeShort = function (id, chapterId, pointIds, type, stem, trainingPoints, reference, sourceId, locator) {
    return Object.assign({}, questionMeta, {
      id: id,
      chapterId: chapterId,
      pointIds: pointIds,
      type: type,
      goal: type === 'discriminate' ? 'discriminate' : 'explain',
      difficulty: 2,
      stem: stem,
      trainingPoints: trainingPoints,
      reference: reference,
      commonMisses: ['只列结论而没有展开依据', '把项目原创归纳写成官方原文或考试标准答案'],
      sourceRefs: refs(sourceId, locator),
    });
  };
  const option = function (key, text, correct, why) {
    return { key: key, text: text, correct: correct, why: why };
  };

  const sources = [
    {
      id: 'MGX-DECISION-2021', kind: 'authority',
      title: '中共中央关于党的百年奋斗重大成就和历史经验的决议',
      publisher: '中国共产党第十九届中央委员会第六次全体会议；共产党员网刊载，新华社发布',
      url: 'https://www.12371.cn/2021/11/16/ARTI1637053281483114.shtml',
      edition: '2021年11月11日中国共产党第十九届中央委员会第六次全体会议通过',
      accessedRanges: [
        '序言：总结历史的意义、四个历史时期及两份历史决议',
        '第一部分“夺取新民主主义革命伟大胜利”：毛泽东思想与中华人民共和国成立相关段落',
        '第二部分“完成社会主义革命和推进社会主义建设”：制度变革、建设成就及探索曲折相关段落',
        '第三部分“进行改革开放和社会主义现代化建设”：第1—8段，含改革开放、邓小平理论、“三个代表”重要思想、科学发展观及中国特色社会主义理论体系；另核读“党始终强调，治国必先治党”段（正文行167）',
        '第五、六部分：百年奋斗的历史意义和历史经验，重点含第六部分（三）理论创新、（四）独立自主（正文行257—258）',
        '第七部分第4段及决议结尾：继续推进理论和实践发展的论述',
      ],
      verifiedOn: '2026-12-03', status: 'verified',
      note: '来源核对状态和日期沿用历史记录，不表示本次核读或转载授权。历史制作阶段记录核读所列官方网页正文并据段落定位核对事实。只作短小事实依据，讲解和练习均为项目原创；网页不是教材，未取得或核实独立转载授权，不推定开放许可，未经教师审校和当年考试范围适配。',
    },
    {
      id: 'MGX-DECISION-1981', kind: 'authority',
      title: '关于建国以来党的若干历史问题的决议',
      publisher: '中国共产党第十一届中央委员会第六次全体会议；共产党员网刊载，页尾来源中国政府网',
      url: 'https://www.12371.cn/2021/11/09/ARTI1636454249781129.shtml',
      edition: '1981年6月27日中国共产党第十一届中央委员会第六次全体会议一致通过',
      accessedRanges: [
        '“建国三十二年历史的基本估计”第（6）—（8）条：历史阶段基本估计',
        '“基本完成社会主义改造的七年”第（9）—（15）条：过渡时期、社会主义改造、《论十大关系》及中共八大判断',
        '“开始全面建设社会主义的十年”第（16）—（18）条：建设成就、曲折及调整',
        '“文化大革命”的十年第（24）条：民主法制与领导制度的历史教训',
        '“毛泽东同志的历史地位和毛泽东思想”第（27）—（31）条：历史评价、思想形成发展、主要内容、活的灵魂和科学评价',
        '“团结起来，为建设社会主义现代化强国而奋斗”第（35）条：历史经验与现代化建设要求',
      ],
      verifiedOn: '2026-12-03', status: 'verified',
      note: '来源核对状态和日期沿用历史记录，不表示本次核读或转载授权。历史制作阶段记录核读全文页面并重点核对所列条款。讲解和题目为项目原创归纳，不复制整篇或大段原文；网页不是教材，未经教师审校和当年考试范围适配，不宣称完整覆盖教材。',
    },
  ];

  const points = [
    makePoint({
      id: 'mg-expand-intro-history', chapterId: 'ch-mg-0', sectionId: 'mg-expand-section-0-1',
      title: '导论一：马克思主义中国化时代化的历史进程',
      tags: ['历史进程', '理论成果', '实践基础'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-2021', '序言第1—4段；第一至第四部分相关历史阶段段落'),
      learnQuestion: '为什么理论成果要放在党的百年奋斗实践和历史进程中理解？',
      keyPoints: [
        { text: '党的百年奋斗经历新民主主义革命、社会主义革命和建设、改革开放和社会主义现代化建设、新时代等历史阶段，各阶段的实践推进都伴随理论探索和成果积累。', sourceId: 'MGX-DECISION-2021', locator: '序言第1—4段及第一至第四部分' },
        { text: '马克思主义中国化时代化不是把既有结论机械移植到中国，而是把马克思主义基本原理同中国具体实际、同中华优秀传统文化相结合，在实践中推进理论创新。', sourceId: 'MGX-DECISION-2021', locator: '第六部分（三）坚持理论创新（正文行257）' },
        { text: '不同理论成果具有各自形成的历史条件和回答的时代课题，应按历史阶段联系起来学习，不能割裂阶段、也不能用后来的概念替换前一阶段的具体语境。', sourceId: 'MGX-DECISION-2021', locator: '序言及第一至第四部分相关段落；阶段联系为项目原创归纳' },
      ],
      explanation: [
        '原创解释：把理论成果放回“实践任务—问题意识—经验总结—理论创新”的链条，能避免只背人名和结论。四个历史阶段不是互相隔绝的标签，而是前后承接、不断推进的历史过程。',
        '原创解释：时代化强调理论要面对新的实践课题；这不意味着否定已有成果，而是要求在坚持基本立场的同时，以新的实践检验和发展认识。',
      ],
      example: { kind: 'teaching', text: '原创虚构学习任务：小组把四个历史阶段做成时间轴，每一段只填写“遇到的问题、形成的理论成果、对后续的影响”三栏。此方法训练不等同于官方教材目录。' },
      relations: { relatedIds: ['mg-expand-intro-innovation'], notes: '先建立历史阶段坐标，再理解理论创新如何由实践问题推动。' },
      recall: recallPair('mg-expand-intro-history', '党的百年奋斗可以按哪些历史阶段理解？', '可按新民主主义革命、社会主义革命和建设、改革开放和社会主义现代化建设、新时代等阶段把握；各阶段既有不同任务，也有理论探索和成果积累。（MGX-DECISION-2021，序言及相关部分）', '为什么不能把马克思主义中国化时代化理解为简单照搬既有结论？', '理论要同中国具体实际和新的时代课题结合，在实践中总结经验、推进创新；机械照搬既忽略具体条件，也无法解释理论成果随实践发展的过程。（MGX-DECISION-2021，第一至第四部分及第七部分第4段）'),
    }),
    makePoint({
      id: 'mg-expand-intro-innovation', chapterId: 'ch-mg-0', sectionId: 'mg-expand-section-0-2',
      title: '导论二：理论创新与实践发展的统一',
      tags: ['理论创新', '实践检验', '历史经验'], prerequisiteIds: ['mg-expand-intro-history'],
      sourceRefs: refs('MGX-DECISION-2021', '序言第1—4段；第五、六部分及第七部分第4段、全文结尾'),
      learnQuestion: '怎样理解理论创新来自实践又反过来指导实践？',
      keyPoints: [
        { text: '总结党的历史不是为了停留在过去，而是为了统一认识、增强斗争力量、推进新的实践，并从历史经验中获得继续前进的依据。', sourceId: 'MGX-DECISION-2021', locator: '序言第1—4段' },
        { text: '理论创新要坚持马克思主义基本立场观点方法，同时研究新的现实问题、深化规律认识，把正确认识转化为推进事业的思想力量。', sourceId: 'MGX-DECISION-2021', locator: '第五、六部分关于理论创新经验；第七部分第4段' },
        { text: '坚持和发展是统一的：坚持不是停留在原有表述上，发展也不是割断历史，而是在实践中继承正确成果、回答新问题。', sourceId: 'MGX-DECISION-2021', locator: '第七部分第4段及全文结尾；统一关系为项目原创归纳' },
      ],
      explanation: [
        '原创解释：历史决议的“总结”具有面向未来的功能。复习时可用“回望历史—提炼经验—校准方向—解决新问题”四步理解，而非把历史总结当成静态知识清单。',
        '原创解释：遇到“坚持还是创新”的二选一题，应先检查是否把两者人为对立。真正的理论发展既要有连续性，也要有对新实践的解释力。',
      ],
      example: { kind: 'teaching', text: '原创虚构学习任务：同学把旧结论用于分析新案例，再记录哪些条件发生变化、哪些原则仍需坚持。案例只用于训练方法，不代表任何现实政策判断。' },
      relations: { relatedIds: ['mg-expand-intro-history', 'mg-expand-end-practice'], notes: '与导论历史进程相连，并为结束语的继续推进理论作准备。' },
      recall: recallPair('mg-expand-intro-innovation', '总结党的历史的现实目的是什么？', '总结历史是为了统一全党认识、增强前进力量、推进新的实践；不是为了停留在过去。（MGX-DECISION-2021，序言第1—4段）', '“坚持理论”与“推进理论创新”是否相互矛盾？', '不矛盾。坚持要求守住正确立场观点方法，创新要求面对新实践和新课题发展认识；割裂二者才会导致机械照搬或否定历史。（MGX-DECISION-2021，第七部分第4段及全文结尾）'),
    }),

    makePoint({
      id: 'mg-expand-reform-transition', chapterId: 'ch-mg-3', sectionId: 'mg-expand-section-3-1',
      title: '第三章一：社会主义改造与社会制度确立',
      tags: ['过渡时期', '社会主义改造', '制度确立'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-1981', '“建国三十二年历史的基本估计”第6—7条；“基本完成社会主义改造的七年”第9—12条'),
      learnQuestion: '如何把握从新民主主义社会向社会主义社会过渡的历史任务和结果？',
      keyPoints: [
        { text: '新中国成立后，党领导人民进行社会改革和社会主义改造，推动生产资料所有制等方面发生深刻变化，社会主义基本制度逐步建立。', sourceId: 'MGX-DECISION-1981', locator: '“建国三十二年历史的基本估计”第6—7条；“基本完成社会主义改造的七年”第9—12条' },
        { text: '到1956年，社会主义改造在全国绝大部分地区基本完成，社会主义制度在我国基本建立，社会发展进入新的阶段。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第9—12条' },
        { text: '评价社会主义改造既要看到制度变革的历史意义，也要注意决议所指出的推进过急、工作粗糙等偏差，不能用单一结论替代具体分析。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第12条；评价边界为项目原创归纳' },
      ],
      explanation: [
        '原创解释：本点的时间线可拆成“新中国成立—过渡时期总路线和改造—1956年基本完成—进入社会主义建设阶段”。“基本完成”描述阶段性结果，不表示所有建设问题已经自动解决。',
        '原创解释：历史评价要同时处理成就和偏差。只写制度确立而不提决议指出的工作偏差，或只写偏差而否定制度变革意义，都是把复杂历史压成单向判断。',
      ],
      example: { kind: 'teaching', text: '原创虚构时间线练习：学习小组把“制度变革的结果”和“推进过程中的偏差”放在两条平行线上，要求每个判断都注明是结果评价还是过程评价。' },
      relations: { relatedIds: ['mg-expand-reform-method'], notes: '先掌握制度变革的历史结果，再分析改造方式和评价方法。' },
      recall: recallPair('mg-expand-reform-transition', '社会主义改造基本完成的重要时间和历史结果是什么？', '1956年，社会主义改造在全国绝大部分地区基本完成，社会主义制度在我国基本建立，社会进入新的发展阶段。（MGX-DECISION-1981，“基本完成社会主义改造的七年”第9—12条）', '为什么评价社会主义改造不能只写“成功”或只写“有偏差”？', '决议既记载制度变革的历史意义，也指出推进过急、工作粗糙等偏差；科学评价应区分制度结果与具体工作方法，避免以偏概全。（MGX-DECISION-1981，“基本完成社会主义改造的七年”第12条）'),
    }),
    makePoint({
      id: 'mg-expand-reform-method', chapterId: 'ch-mg-3', sectionId: 'mg-expand-section-3-2',
      title: '第三章二：改造道路、历史经验与阶段衔接',
      tags: ['改造道路', '历史经验', '阶段衔接'], prerequisiteIds: ['mg-expand-reform-transition'],
      sourceRefs: refs('MGX-DECISION-1981', '“基本完成社会主义改造的七年”第9—12条、第15条'),
      learnQuestion: '社会主义改造怎样与生产发展和社会主义建设阶段衔接起来？',
      keyPoints: [
        { text: '社会主义改造不是脱离生产发展的孤立行动，而是同过渡时期的社会经济变化、国家建设任务和制度安排联系在一起。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第9—12条；联系关系为项目原创归纳' },
        { text: '社会主义基本制度建立后，党对国内主要矛盾和发展生产力任务作出新的判断，建设重点转向发展经济、推进工业化和社会主义建设。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第15条' },
        { text: '阶段转换不等于问题全部消失：制度建立为建设提供前提，同时要求在新的历史条件下探索适合中国情况的建设道路。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第15条；“基本完成社会主义改造的七年”第13条' },
      ],
      explanation: [
        '原创解释：答“改造意义”时应写出制度变革与后续建设的衔接，而不是把改造仅理解为所有制变化。制度确立之后，发展生产力和探索建设道路成为新的实践课题。',
        '原创解释： “基本制度建立”是历史阶段判断，不是“所有矛盾终结”的同义词；学习时要把制度基础、主要矛盾和建设任务分层作答。',
      ],
      example: { kind: 'teaching', text: '原创虚构框架练习：把“制度基础”“主要矛盾判断”“建设任务”画成三层，逐层写出它们的先后与联系。' },
      relations: { relatedIds: ['mg-expand-reform-transition', 'mg-expand-explore-road'], notes: '制度确立后的建设道路探索承接本点。' },
      recall: recallPair('mg-expand-reform-method', '社会主义基本制度建立后，党面临的建设重点是什么？', '在基本制度建立后，党对国内主要矛盾和发展生产力任务作出新的判断，建设重点转向发展经济、推进工业化和社会主义建设。（MGX-DECISION-1981，“基本完成社会主义改造的七年”第15条）', '为什么说制度建立是新阶段的起点而不是全部任务的终点？', '制度建立提供了新的社会基础，但发展生产力、处理新矛盾、探索符合中国国情的建设道路仍是新的实践任务；阶段转换与继续探索相统一。（MGX-DECISION-1981，“基本完成社会主义改造的七年”第15条、“基本完成社会主义改造的七年”第13条）'),
    }),

    makePoint({
      id: 'mg-expand-explore-road', chapterId: 'ch-mg-4', sectionId: 'mg-expand-section-4-1',
      title: '第四章一：社会主义建设道路的初步探索',
      tags: ['建设道路', '十大关系', '中国国情'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-1981', '“基本完成社会主义改造的七年”第13条；“开始全面建设社会主义的十年”第16条'),
      learnQuestion: '初步探索建设道路的基本着眼点是什么？',
      keyPoints: [
        { text: '以《论十大关系》等探索为代表，党开始注意从中国实际出发，努力探索适合我国情况的社会主义建设道路。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第13条' },
        { text: '探索涉及经济、政治、文化等多方面建设问题，既要借鉴经验，又不能简单照搬别国模式。', sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第13条；“开始全面建设社会主义的十年”第16条；概括为项目原创归纳' },
        { text: '这一时期取得工业、农业、科技等建设成就，为后来发展积累了物质基础、经验和制度条件。', sourceId: 'MGX-DECISION-1981', locator: '“开始全面建设社会主义的十年”第16条' },
      ],
      explanation: [
        '原创解释： “初步探索”并不等于没有成果，也不等于已经形成完备道路。它同时包含探索性、成就和未完成性三个维度。',
        '原创解释：题目问“基本着眼点”时，应突出立足中国实际、探索自己的建设道路，而不是把某一项具体政策当作全部理论。',
      ],
      example: { kind: 'teaching', text: '原创虚构课堂练习：将“立足国情”“借鉴经验”“取得成就”“仍需探索”四张卡片组成一段解释，训练同时容纳成就和未完成性的表达。' },
      relations: { relatedIds: ['mg-expand-explore-lesson'], notes: '道路探索与人民内部矛盾、曲折教训共同构成初步探索的理解框架。' },
      recall: recallPair('mg-expand-explore-road', '《论十大关系》在建设道路探索中说明了什么方向？', '它体现了党从中国实际出发，努力探索适合我国情况的社会主义建设道路。（MGX-DECISION-1981，“基本完成社会主义改造的七年”第13条）', '“初步探索”是否意味着这一时期只有失误、没有成就？', '不是。决议既记载探索中的曲折，也肯定工业、农业、科技等建设成就；“初步”表示探索性和未完成性，不是否定全部成果。（MGX-DECISION-1981，“开始全面建设社会主义的十年”第16—18条）'),
    }),
    makePoint({
      id: 'mg-expand-explore-lesson', chapterId: 'ch-mg-4', sectionId: 'mg-expand-section-4-2',
      title: '第四章二：正确处理人民内部矛盾与探索教训',
      tags: ['人民内部矛盾', '曲折', '历史教训'], prerequisiteIds: ['mg-expand-explore-road'],
      sourceRefs: refs('MGX-DECISION-1981', '“开始全面建设社会主义的十年”第16—18条；“文化大革命”的十年第24条；“团结起来，为建设社会主义现代化强国而奋斗”第35条'),
      learnQuestion: '怎样从探索曲折中理解正确处理人民内部矛盾和坚持民主法制的要求？',
      keyPoints: [
        { text: '社会主义社会仍有矛盾，必须区分不同性质的矛盾，正确处理人民内部矛盾，改善政治生活和建设环境。', sourceId: 'MGX-DECISION-1981', locator: '“开始全面建设社会主义的十年”第16条' },
        { text: '决议记载了反右扩大化、大跃进、公社化和其他探索曲折，指出对形势判断、阶级斗争和经济规律认识等方面存在偏差。', sourceId: 'MGX-DECISION-1981', locator: '“开始全面建设社会主义的十年”第17—18条' },
        { text: '历史教训要求尊重经济规律、发展社会主义民主和法制、坚持集体领导并防止个人权力过度集中；这些是对后续实践的经验性要求。', sourceId: 'MGX-DECISION-1981', locator: '“文化大革命”的十年第24条；“团结起来，为建设社会主义现代化强国而奋斗”第35条' },
      ],
      explanation: [
        '原创解释： “矛盾”不自动等于“敌我斗争”。科学分析要先判断矛盾性质，再选择相应方法；这是本点最重要的层次区分。',
        '原创解释：学习历史教训不是简单罗列事件，而是把事件与制度、方法、规律认识联系起来，说明为什么需要民主法制、集体领导和尊重经济规律。',
      ],
      example: { kind: 'teaching', text: '原创虚构辨析：小组把“不同意见”“生产指标未达成”“破坏制度的行为”列为三类情形，先讨论性质再讨论方法；情境不对应任何现实事件。' },
      relations: { relatedIds: ['mg-expand-explore-road', 'mg-expand-reform-method'], notes: '与建设道路和制度阶段衔接，突出探索经验的连续性。' },
      recall: recallPair('mg-expand-explore-lesson', '正确处理人民内部矛盾的基本前提是什么？', '要承认社会主义社会仍有矛盾，并区分不同性质的矛盾，采取相应方法，改善政治生活和建设环境。（MGX-DECISION-1981，“开始全面建设社会主义的十年”第16条）', '从建设探索曲折中可以提炼哪些方法性教训？', '应尊重经济规律，发展社会主义民主和法制，坚持集体领导，防止个人权力过度集中，并对复杂形势作具体分析。（MGX-DECISION-1981，“开始全面建设社会主义的十年”第17—18条、“文化大革命”的十年第24条、“团结起来，为建设社会主义现代化强国而奋斗”第35条）'),
    }),

    makePoint({
      id: 'mg-expand-theory-formation', chapterId: 'ch-mg-5', sectionId: 'mg-expand-section-5-1',
      title: '第五章一：中国特色社会主义理论体系的形成发展',
      tags: ['理论体系', '改革开放', '形成发展'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第1—8段'),
      learnQuestion: '改革开放以来的理论成果怎样共同构成中国特色社会主义理论体系？',
      keyPoints: [
        { text: '1978年党的十一届三中全会实现党和国家工作重心的历史性转移，开启改革开放和社会主义现代化建设新时期。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第1—2段' },
        { text: '改革开放和社会主义现代化建设新时期，围绕社会主义建设、党的建设和发展等重大问题形成了邓小平理论、“三个代表”重要思想、科学发展观等理论成果。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第3—7段' },
        { text: '中国特色社会主义理论体系是改革开放以来党的理论创新成果的系统概括，体现了理论成果之间既一脉相承又与时俱进。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第7段（正文行161）；“一脉相承、与时俱进”为项目原创归纳' },
      ],
      explanation: [
        '原创解释：章节标题中的“形成发展”要求同时回答起点、阶段成果和整体关系。不能只列三个名称，也不能把每个成果孤立成互不相干的思想。',
        '原创解释：理论体系是对改革开放以来理论成果的整体理解，不等于抹平各成果的历史条件和具体回答的问题。',
      ],
      example: { kind: 'teaching', text: '原创虚构时间轴：用“历史转折—主要课题—理论回答—后续影响”四列整理改革开放以来理论成果，避免只按人名背诵。' },
      relations: { relatedIds: ['mg-expand-theory-tasks'], notes: '先理解理论体系总览，再分辨不同成果回答的时代课题。' },
      recall: recallPair('mg-expand-theory-formation', '改革开放以来形成发展的重要理论成果有哪些？', '重要理论成果包括邓小平理论、“三个代表”重要思想和科学发展观，它们共同纳入中国特色社会主义理论体系的形成发展过程。（MGX-DECISION-2021，第三部分第3—8段）', '为什么不能把中国特色社会主义理论体系理解为几个互不联系的名称？', '这些成果都来自改革开放和现代化建设实践，分别回答不同阶段的重大课题，又在基本立场和发展方向上相互衔接，构成整体理论创新过程。（MGX-DECISION-2021，第三部分第1—8段）'),
    }),
    makePoint({
      id: 'mg-expand-theory-tasks', chapterId: 'ch-mg-5', sectionId: 'mg-expand-section-5-2',
      title: '第五章二：理论成果与时代课题',
      tags: ['时代课题', '理论创新', '改革开放'], prerequisiteIds: ['mg-expand-theory-formation'],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第3—8段'),
      learnQuestion: '为什么理论成果要同各阶段的时代课题联系起来理解？',
      keyPoints: [
        { text: '改革开放新时期的理论探索，围绕什么是社会主义、怎样建设社会主义，建设什么样的党、怎样建设党，实现什么样的发展、怎样发展等重大问题展开。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第3—7段' },
        { text: '理论成果的名称、形成时间和主要回答的问题有差别，学习时既要把握各自重点，也要看到共同服务于中国特色社会主义实践。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第3—8段；归纳关系为项目原创' },
        { text: '时代课题变化不等于基本方向改变；理论创新是在坚持中国特色社会主义道路和社会主义方向基础上的继续发展。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第1—8段；关系表述为项目原创归纳' },
      ],
      explanation: [
        '原创解释：用“问题”而非只用“人物”做索引，可以减少理论成果之间的张冠李戴。答题时应先回应题干问的是建设、党的建设还是发展，再调用相应成果。',
        '原创解释：题目若把“与时俱进”说成“可以任意改变根本方向”，应指出它把理论创新和方向原则割裂了。',
      ],
      example: { kind: 'teaching', text: '原创虚构分类练习：把三张问题卡分别放入“建设社会主义”“建设党”“发展”栏，再写出它们共同指向的实践背景。' },
      relations: { relatedIds: ['mg-expand-theory-formation', 'mg-expand-deng'], notes: '邓小平理论作为具体成果由本点的时代课题框架引出。' },
      recall: recallPair('mg-expand-theory-tasks', '改革开放以来理论创新主要围绕哪些重大课题展开？', '主要围绕什么是社会主义、怎样建设社会主义，建设什么样的党、怎样建设党，实现什么样的发展、怎样发展等重大问题展开。（MGX-DECISION-2021，第三部分第3—7段）', '时代课题变化是否意味着中国特色社会主义方向可以任意改变？', '不意味着。课题变化要求理论回答新的实践问题，但理论创新仍在中国特色社会主义道路和社会主义方向上推进；把课题变化等同于方向改变是绝对化误读。（MGX-DECISION-2021，第三部分第1—8段）'),
    }),

    makePoint({
      id: 'mg-expand-deng', chapterId: 'ch-mg-6', sectionId: 'mg-expand-section-6-1',
      title: '第六章一：邓小平理论的实践主题',
      tags: ['邓小平理论', '改革开放', '社会主义建设'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第1—3段、第7段（正文行161）'),
      learnQuestion: '如何把握邓小平理论形成发展的历史条件和实践主题？',
      keyPoints: [
        { text: '党的十一届三中全会实现工作重心转移，作出实行改革开放的历史性决策，开创了中国特色社会主义。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第1—3段' },
        { text: '邓小平理论围绕什么是社会主义、怎样建设社会主义这一根本问题，推进社会主义建设和改革开放实践。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第3段' },
        { text: '邓小平理论是中国特色社会主义理论体系的重要组成部分，既立足当时中国实际，也为后续理论创新和实践发展提供基础。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第3段、第7段（正文行161）；基础关系为项目原创归纳' },
      ],
      explanation: [
        '原创解释：回答本章不宜只写“改革开放很重要”，还要说明理论所面对的根本问题以及它与中国特色社会主义开创之间的关系。',
        '原创解释： “开创”是历史贡献判断，不等于后续理论和实践不再发展；理论体系的形成发展正体现了连续性。',
      ],
      example: { kind: 'teaching', text: '原创虚构答题训练：用“历史转折、改革开放、根本问题、理论贡献”四个关键词写成一段80字以内的概括，不要求复述教材。' },
      relations: { relatedIds: ['mg-expand-deng-method'], notes: '实践主题与社会主义本质、初级阶段、改革开放方法相互支撑。' },
      recall: recallPair('mg-expand-deng', '党的十一届三中全会在理论与实践进程中的关键意义是什么？', '它实现党和国家工作重心的历史性转移，作出实行改革开放的历史性决策，开启改革开放和社会主义现代化建设新时期，并开创中国特色社会主义。（MGX-DECISION-2021，第三部分第1—3段）', '为什么说邓小平理论不能只被概括成“改革开放口号”？', '它围绕什么是社会主义、怎样建设社会主义这一根本问题形成系统理论，是中国特色社会主义理论体系的重要组成部分；改革开放是实践主题，不是对理论内容的全部替代。（MGX-DECISION-2021，第三部分第3段、第7段（正文行161））'),
    }),
    makePoint({
      id: 'mg-expand-deng-method', chapterId: 'ch-mg-6', sectionId: 'mg-expand-section-6-2',
      title: '第六章二：改革开放与社会主义现代化建设的方法要求',
      tags: ['改革开放', '现代化', '实践方法'], prerequisiteIds: ['mg-expand-deng'],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第1—3段、第7段（正文行161）；第五、六部分相关经验'),
      learnQuestion: '怎样理解改革开放是社会主义现代化建设的实践推进，而不是脱离社会主义方向的另起炉灶？',
      keyPoints: [
        { text: '改革开放同社会主义现代化建设相联系，是在新的历史条件下解放和发展社会生产力、推进国家发展的实践选择。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第1—3段；实践联系为项目原创归纳' },
        { text: '改革开放的实践推进需要坚持正确方向、尊重人民主体地位，并在不断解决现实问题中完善认识和制度安排。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第1—8段；方法表述为项目原创归纳' },
        { text: '评价改革开放成就要结合历史转折、现代化建设和理论创新整体观察，不能把“改革”解释成否定一切既有基础，也不能把“开放”解释成照搬外来模式。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第1—8段；辨析归纳为项目原创' },
      ],
      explanation: [
        '原创解释：这组概念的关键是“方向与方法”同时出现。改革回答如何完善和发展，开放回答如何利用有利条件，二者都要立足中国实际。',
        '原创解释：选择题中的“全盘否定”“完全照搬”通常是绝对化干扰项，应回到改革开放的历史背景和实践目的判断。',
      ],
      example: { kind: 'teaching', text: '原创虚构辨析：某小组把“改革=推倒重来、开放=完全照搬”写在海报上，另一组要求补上历史基础、人民立场和自主判断三个限定。' },
      relations: { relatedIds: ['mg-expand-deng', 'mg-expand-theory-tasks'], notes: '把邓小平理论的根本问题落实到改革开放实践的理解。' },
      recall: recallPair('mg-expand-deng-method', '改革开放与社会主义现代化建设是什么关系？', '改革开放是推进社会主义现代化建设的重要实践选择，二者在历史转折后相互联系、相互推进；改革开放不是脱离社会主义方向的另起炉灶。（MGX-DECISION-2021，第三部分第1—3段）', '“改革就是否定过去，开放就是照搬外来模式”的说法错在哪里？', '改革是在既有实践基础上解决新问题、完善发展，开放要求利用有利条件并保持自主判断；把二者绝对化，既否定历史连续性，也忽略中国实际。（MGX-DECISION-2021，第三部分第1—8段）'),
    }),

    makePoint({
      id: 'mg-expand-three-represents', chapterId: 'ch-mg-7', sectionId: 'mg-expand-section-7-1',
      title: '第七章一：“三个代表”重要思想的形成与理论课题',
      tags: ['三个代表', '改革开放', '党的建设'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第4段（正文行158）'),
      learnQuestion: '“三个代表”重要思想在什么历史条件下形成，深化了对哪些问题的认识？',
      keyPoints: [
        { text: '党的十三届四中全会以后，在坚持党的基本理论、基本路线，推进改革开放和社会主义现代化建设的进程中，形成了“三个代表”重要思想。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第4段（正文行158）' },
        { text: '这一时期加深了对什么是社会主义、怎样建设社会主义和建设什么样的党、怎样建设党的认识，社会主义建设与党的建设相互联系。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第4段（正文行158）' },
        { text: '决议将这一时期的理论和实践贡献概括为成功把中国特色社会主义推向二十一世纪。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第4段（正文行158）' },
      ],
      explanation: [
        '原创解释：本点按“历史条件—深化认识—理论成果—历史贡献”理解形成过程。党的建设课题与社会主义建设课题相联系，不能将二者割裂。',
        '原创解释：邓小平理论的历史贡献重在成功开创中国特色社会主义；本阶段重在把中国特色社会主义推向二十一世纪，两个阶段前后承接。',
      ],
      example: { kind: 'teaching', text: '假设情境：同学整理改革开放时间轴，将“成功开创”和“推向二十一世纪”误贴到同一阶段。小组根据各阶段的实践任务重新配对，说明继承发展的关系。' },
      relations: { relatedIds: ['mg-expand-three-party'], notes: '从形成与课题进入同一时期改革发展和党的建设的实践联系。' },
      recall: recallPair('mg-expand-three-represents', '“三个代表”重要思想形成于哪个历史阶段，深化了哪些问题的认识？', '党的十三届四中全会以后形成，深化了对什么是社会主义、怎样建设社会主义和建设什么样的党、怎样建设党的认识。（MGX-DECISION-2021，第三部分第4段）', '为什么不能把这一时期的党的建设同社会主义建设割裂？', '决议把两组问题的认识深化与改革开放实践一并记述，党的建设服务于社会主义建设，二者共同推动中国特色社会主义发展。（MGX-DECISION-2021，第三部分第4段；联系解释为原创归纳）'),
    }),
    makePoint({
      id: 'mg-expand-three-party', chapterId: 'ch-mg-7', sectionId: 'mg-expand-section-7-2',
      title: '第七章二：改革发展与党的建设新的伟大工程',
      tags: ['党的建设', '市场经济', '基本经济制度'], prerequisiteIds: ['mg-expand-three-represents'],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第4段（正文行158）'),
      learnQuestion: '这一时期的改革发展与党的建设有哪些相互联系的推进？',
      keyPoints: [
        { text: '这一时期确立社会主义市场经济体制的改革目标和基本框架，开创全面改革开放新局面。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第4段（正文行158）' },
        { text: '确立社会主义初级阶段公有制为主体、多种所有制经济共同发展的基本经济制度，以及按劳分配为主体、多种分配方式并存的分配制度。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第4段（正文行158）' },
        { text: '推进党的建设新的伟大工程，同坚持基本理论、基本路线和推进改革发展联系在一起。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第4段（正文行158）；联系解释为原创归纳' },
      ],
      explanation: [
        '原创解释：市场经济体制、基本经济制度和分配制度分属不同层次。判断选项时，先辨别题干问的是资源配置体制、所有制结构还是分配结构。',
        '原创解释：党的建设并非与经济社会发展平行而互不相干的事项；提高领导和执政能力，是推进改革发展所需的组织保障。',
      ],
      example: { kind: 'teaching', text: '假设情境：复习卡将“公有制为主体”填入市场经济体制栏，将“按劳分配为主体”填入所有制栏。请按体制、所有制、分配三个层次重新整理。' },
      relations: { relatedIds: ['mg-expand-three-represents', 'mg-expand-theory-tasks'], notes: '将理论课题与改革发展、党的建设的历史实践联系起来。' },
      recall: recallPair('mg-expand-three-party', '这一时期确立了怎样的基本经济制度和分配制度？', '确立公有制为主体、多种所有制经济共同发展的基本经济制度，以及按劳分配为主体、多种分配方式并存的分配制度。（MGX-DECISION-2021，第三部分第4段）', '为什么不能把市场经济体制、所有制结构和分配制度混为一谈？', '市场经济体制涉及资源配置和经济运行，所有制结构涉及经济成分，分配制度涉及收入分配；三者联系紧密，但回答的问题和概念层次不同。（MGX-DECISION-2021，第三部分第4段；层次分析为原创归纳）'),
    }),

    makePoint({
      id: 'mg-expand-science-development', chapterId: 'ch-mg-8', sectionId: 'mg-expand-section-8-1',
      title: '第八章一：科学发展观的实践课题',
      tags: ['科学发展观', '发展问题', '人民立场'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第5段（正文行159）'),
      learnQuestion: '科学发展观主要回应什么实践课题？',
      keyPoints: [
        { text: '科学发展观是在改革开放和社会主义现代化建设实践中形成的理论成果，围绕实现什么样的发展、怎样发展等重大问题展开。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段（正文行159）' },
        { text: '科学发展观强调发展问题要从实际出发，不能把单纯速度或片面指标等同于完整的发展要求。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段（正文行159）；解释为项目原创归纳' },
        { text: '理解科学发展观要把发展目标、发展方式和人民利益联系起来，不能割裂经济社会各方面的协调关系。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段（正文行159）；联系为项目原创归纳' },
      ],
      explanation: [
        '原创解释：考点的“科学”不是给发展加一个形容词，而是要求回答发展为了什么、依靠什么、怎样更协调地推进。',
        '原创解释：选择题若把发展窄化为单一速度指标，通常忽略了理论所回应的整体性和人民立场，需要回到“实现什么样的发展、怎样发展”这一课题。',
      ],
      example: { kind: 'teaching', text: '原创虚构指标练习：小组同时查看项目的产出、参与者获得感和长期影响，讨论为什么不能只看一个短期数字。' },
      relations: { relatedIds: ['mg-expand-science-coordination'], notes: '实践课题是总领，协调可持续与人民立场是进一步展开。' },
      recall: recallPair('mg-expand-science-development', '科学发展观主要回答什么重大问题？', '主要回答实现什么样的发展、怎样发展等重大问题，是改革开放和现代化建设实践中的理论成果。（MGX-DECISION-2021，第三部分第5段（正文行159））', '为什么把发展只理解为速度会缩小科学发展观的内涵？', '发展还涉及发展方式、发展质量、社会协调和人民利益等方面；只看速度无法回答“什么样的发展、怎样发展”的完整课题。（MGX-DECISION-2021，第三部分第5段（正文行159））'),
    }),
    makePoint({
      id: 'mg-expand-science-coordination', chapterId: 'ch-mg-8', sectionId: 'mg-expand-section-8-2',
      title: '第八章二：全面协调可持续的发展理解',
      tags: ['全面协调', '可持续', '统筹兼顾'], prerequisiteIds: ['mg-expand-science-development'],
      sourceRefs: refs('MGX-DECISION-2021', '第三部分第5段（正文行159）；第五、六部分相关经验'),
      learnQuestion: '如何避免把科学发展观理解成只重某一个领域或某一个时期的增长？',
      keyPoints: [
        { text: '科学发展观要求发展不能只看一个领域、一个地区或一个时期的数量变化，而要联系经济社会各方面和长远条件作整体观察。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段（正文行159）；整体观察为项目原创归纳' },
        { text: '全面、协调、可持续体现了对发展结构、发展关系和发展后劲的关注，要求在实践中统筹兼顾、改善短板。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段（正文行159）；概念解释为项目原创归纳' },
        { text: '科学发展观属于中国特色社会主义理论体系的重要成果，学习它要联系其形成的时代课题和实践条件，而不是脱离历史语境孤立背诵。', sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段及第7段（正文行159、161）' },
      ],
      explanation: [
        '原创解释： “全面、协调、可持续”可以分别理解为看全局、处理关系、顾及长远；这是项目的记忆辅助，不是把三词改写成官方定义。',
        '原创解释：历史语境决定理论问题的具体指向。把任何后来概念直接倒灌到当时，或把项目辅助例子写成原文，都会损失答题准确性。',
      ],
      example: { kind: 'teaching', text: '原创虚构规划练习：为一个校园项目同时写短期产出、不同群体影响和长期维护方案，用来理解统筹兼顾，不对应现实政策。' },
      relations: { relatedIds: ['mg-expand-science-development', 'mg-expand-theory-formation'], notes: '与理论体系总览相连，说明科学发展观的时代课题和理论位置。' },
      recall: recallPair('mg-expand-science-coordination', '“全面、协调、可持续”在本学习单元中分别提示什么？', '全面提示要看整体和多方面，协调提示要处理发展关系和结构，持续提示要关注长期条件与发展后劲；这些词语的释义为原创记忆辅助；“以人为本、全面协调可持续发展”是决议明确记述的要求。（MGX-DECISION-2021，第三部分第5段（正文行159））', '为什么学习科学发展观要联系形成的时代条件？', '理论成果是在特定实践中回答现实问题的，联系时代条件才能理解它为什么强调发展方式、结构关系和长期性，避免把概念变成脱离语境的口号。（MGX-DECISION-2021，第三部分第5段及第7段（正文行159、161））'),
    }),

    makePoint({
      id: 'mg-expand-end-practice', chapterId: 'ch-mg-9', sectionId: 'mg-expand-section-9-1',
      title: '结束语一：从历史经验走向新的实践',
      tags: ['历史经验', '继续前进', '理论实践'], prerequisiteIds: [],
      sourceRefs: refs('MGX-DECISION-2021', '序言；第五、六部分；第七部分第4段及全文结尾'),
      learnQuestion: '为什么结束语要把历史总结落到新的实践和新的奋斗？',
      keyPoints: [
        { text: '总结党的百年奋斗重大成就和历史经验，目的在于从历史中看清过去、把握现在、开创未来，统一认识并凝聚继续前进的力量。', sourceId: 'MGX-DECISION-2021', locator: '序言第1—4段' },
        { text: '历史经验不是脱离现实的固定口号，需要在新的实践中运用、检验和发展，转化为推进事业的行动和方法。', sourceId: 'MGX-DECISION-2021', locator: '第五、六部分及第七部分第4段；转化表述为项目原创归纳' },
        { text: '继续前进既要求坚持正确方向，也要求增强问题意识、研究新情况、解决新问题，体现马克思主义中国化时代化的连续推进。', sourceId: 'MGX-DECISION-2021', locator: '第七部分第4段及全文结尾' },
      ],
      explanation: [
        '原创解释：结束语不是新增一张“口号卡”，而是把前面各章连接成行动逻辑：历史经验提供方向，新的实践提出问题，理论创新帮助解决问题。',
        '原创解释： “坚持经验”与“研究新问题”并不冲突；前者防止失去根本，后者防止机械套用。',
      ],
      example: { kind: 'teaching', text: '原创虚构复习任务：每名同学从一个历史经验出发，写出它面对新学习任务时需要保留的原则和需要重新检验的做法。' },
      relations: { relatedIds: ['mg-expand-end-innovation', 'mg-expand-intro-innovation'], notes: '与导论的理论创新相呼应，形成从历史进程到未来实践的闭环。' },
      recall: recallPair('mg-expand-end-practice', '总结党的历史经验的现实落点是什么？', '落点是统一认识、凝聚力量、把握现在、开创未来，并把历史经验用于新的实践和新的奋斗。（MGX-DECISION-2021，序言及全文结尾）', '为什么历史经验不能被当成脱离条件的固定答案？', '经验要在新的实践中运用和检验，需结合新情况推进理论和方法发展；脱离条件机械套用会违背马克思主义实事求是的要求。（MGX-DECISION-2021，第七部分第4段及全文结尾）'),
    }),
    makePoint({
      id: 'mg-expand-end-innovation', chapterId: 'ch-mg-9', sectionId: 'mg-expand-section-9-2',
      title: '结束语二：不断推进马克思主义中国化时代化',
      tags: ['中国化时代化', '理论创新', '历史主动'], prerequisiteIds: ['mg-expand-end-practice'],
      sourceRefs: refs('MGX-DECISION-2021', '第五、六部分关于理论创新的经验；第七部分第4段及全文结尾'),
      learnQuestion: '怎样在坚持马克思主义基本立场观点方法的同时推进理论创新？',
      keyPoints: [
        { text: '推进马克思主义中国化时代化，要坚持马克思主义指导地位，把基本原理同中国具体实际和时代特征结合起来。', sourceId: 'MGX-DECISION-2021', locator: '第五、六部分关于理论创新的经验；第七部分第4段' },
        { text: '理论创新要从实际出发，研究现实问题、总结实践经验、深化规律认识，使理论保持解释现实和指导实践的力量。', sourceId: 'MGX-DECISION-2021', locator: '第七部分第4段；“研究现实问题”组织为项目原创归纳' },
        { text: '理论创新不是否定既有成果，而是在坚持基本立场观点方法、总结实践经验的基础上，回答时代之问和人民之问。', sourceId: 'MGX-DECISION-2021', locator: '第六部分（三）坚持理论创新（正文行257）；关系解释为原创归纳' },
      ],
      explanation: [
        '原创解释：本点可用“立场不变、问题更新、实践检验、理论发展”四步复习。四步同时出现，才不会把创新写成任意改写，也不会把坚持写成拒绝发展。',
        '原创解释：理论不是静止的结论库。新的实践提出问题，理论研究形成认识，实践检验再促使认识完善，体现理论与实践相互促进。',
      ],
      example: { kind: 'teaching', text: '原创虚构方法卡：面对新问题，先列基本立场，再列事实材料，提出解释假设，最后用实践结果修正。该卡是学习方法，不是官方流程。' },
      relations: { relatedIds: ['mg-expand-end-practice', 'mg-expand-intro-history'], notes: '与导论历史进程和结束语实践落点形成首尾呼应。' },
      recall: recallPair('mg-expand-end-innovation', '推进马克思主义中国化时代化要坚持什么、结合什么？', '要坚持马克思主义指导地位和基本立场观点方法，把它同中国具体实际、时代特征和新的实践结合起来，推动理论创新。（MGX-DECISION-2021，第五、六部分及第七部分第4段）', '为什么理论创新不等于任意提出新说法？', '理论创新必须以现实问题和实践经验为基础，接受实践检验并保持与基本立场方法的联系；脱离实际的主观想象无法代替理论与实践的相互促进。（MGX-DECISION-2021，第六部分（三）坚持理论创新；第七部分第4段）'),
    }),
  ];

  const thirdPointSpecs = [
    {
      id: 'mg-expand-intro-stages', chapterId: 'ch-mg-0', sectionId: 'mg-expand-section-0-3',
      title: '导论三：独立自主与学习借鉴', tags: ['独立自主', '中国实际', '借鉴经验'], prerequisiteIds: ['mg-expand-intro-history'],
      sourceId: 'MGX-DECISION-2021', locator: '第六部分（四）坚持独立自主（正文行258）',
      learnQuestion: '走自己的路与学习借鉴国外有益经验是什么关系？',
      facts: ['独立自主要求把国家和民族发展放在自己力量的基点上，中国的事情由中国人民自己作主张、自己来处理。', '坚持独立自主同时要虚心学习借鉴国外有益经验；借鉴经验与照搬外国模式有区别。'],
      explain: '原创解释：自主选择是立足点，学习借鉴是获得经验的方法。根据本国条件作出判断，才能把有益经验转化为适合自己的做法。',
      example: '假设情境：某学习小组借鉴外校学习方法，先调查本组基础再调整计划。直接复制时间表与结合实际改进，体现了两种不同的借鉴方式。',
      recallQuestion: '独立自主要求把国家和民族发展放在什么基点上？', recallAnswer: '放在自己力量的基点上，中国的事情由中国人民自己作主张、自己来处理。',
      explainQuestion: '坚持独立自主是否意味着拒绝学习国外经验？', explainAnswer: '不意味着。独立自主要求自主判断，也要求虚心学习借鉴国外有益经验；反对的是依赖外部力量和照搬外国模式。',
      quiz: ['独立自主与学习借鉴国外有益经验的关系是（　）。', '坚持自主判断，同时虚心学习有益经验', [
        ['独立自主就是拒绝一切外部经验', '错误。决议同时强调虚心学习借鉴国外有益经验。'],
        ['借鉴经验就必须照搬外国模式', '错误。借鉴需要立足本国实际，不能用照搬代替自主判断。'],
        ['国家发展只需依赖外部力量', '错误。独立自主要求把发展放在自己力量的基点上。'],
      ]],
    },
    {
      id: 'mg-expand-reform-general-line', chapterId: 'ch-mg-3', sectionId: 'mg-expand-section-3-3',
      title: '第三章三：过渡时期总路线与改造任务', tags: ['过渡时期', '工业化', '三大改造'], prerequisiteIds: ['mg-expand-reform-transition'],
      sourceId: 'MGX-DECISION-1981', locator: '“基本完成社会主义改造的七年”第11—12条（正文行118—123）',
      learnQuestion: '过渡时期总路线包含哪些相互联系的任务？',
      facts: ['过渡时期总路线把逐步实现国家的社会主义工业化，同逐步实现对农业、手工业、资本主义工商业的社会主义改造联系起来。', '改造依据不同经济成分采取过渡形式：资本主义工商业采用国家资本主义等形式，农业合作化遵循自愿互利、典型示范和国家帮助的原则。'],
      explain: '原创解释：工业化涉及生产力发展，社会主义改造涉及生产关系变革。不能只记改造对象而遗漏工业化，也不能把不同对象的改造方式互相替换。',
      example: '假设情境：同学把过渡时期总路线缩写成“只改变所有制”。请补上工业化任务，再按农业与资本主义工商业区分相应的改造形式。',
      recallQuestion: '过渡时期总路线将哪一建设任务同哪三方面的改造联系起来？', recallAnswer: '将社会主义工业化同对农业、手工业和资本主义工商业的社会主义改造联系起来。',
      explainQuestion: '为什么不能把过渡时期总路线理解成只改变所有制？', explainAnswer: '总路线同时包含社会主义工业化和社会主义改造，体现生产发展与制度变革的联系，不能只保留其中一方面。',
      quiz: ['过渡时期总路线的任务组合是（　）。', '社会主义工业化与对农业、手工业、资本主义工商业的社会主义改造', [
        ['只发展工业，不涉及生产关系变革', '错误。遗漏对农业、手工业和资本主义工商业的社会主义改造。'],
        ['只进行所有制改造，不包含工业化', '错误。社会主义工业化是总路线的重要任务。'],
        ['把所有改造对象都统一当成资本主义工商业', '错误。改造对象及其过渡形式有区别。'],
      ]],
    },
    {
      id: 'mg-expand-explore-achievements', chapterId: 'ch-mg-4', sectionId: 'mg-expand-section-4-3',
      title: '第四章三：尊重经济规律与综合平衡', tags: ['综合平衡', '经济规律', '建设规模'], prerequisiteIds: ['mg-expand-explore-road'],
      sourceId: 'MGX-DECISION-1981', locator: '“开始全面建设社会主义的十年”第16条（正文行129）',
      learnQuestion: '建设规模、国力、人民生活和各项经济条件应怎样协调？',
      facts: ['建设探索积累了发展商品生产、遵守价值规律、做好综合平衡等认识。', '决议记述计划指标必须切合实际、建设规模必须同国力相适应、人民生活和国家建设必须兼顾，以及物资、财政、信贷平衡等要求。'],
      explain: '原创解释：积极建设要有客观条件支撑。综合平衡不是停止发展，而是同时考虑资源、财政、生产和生活条件，避免只追求规模而忽视可行性。',
      example: '假设情境：一个公共建设计划只提高工程数量，却没有核对材料、资金和日常服务需求。请列出制定计划前需要补充平衡的条件。',
      recallQuestion: '制定建设计划应处理好哪些关系？', recallAnswer: '指标与实际、规模与国力、人民生活与国家建设，以及物资、财政、信贷等条件之间的关系。',
      explainQuestion: '为什么尊重经济规律不能被理解为消极停止建设？', explainAnswer: '尊重规律要求使建设计划符合条件，做好综合平衡以提高建设成效；它反对脱离实际，不是否定建设本身。',
      quiz: ['下列哪项体现建设探索中关于综合平衡的认识？', '建设规模与国力相适应，兼顾人民生活和国家建设', [
        ['指标越高越好，无需核对现实条件', '错误。计划指标必须切合实际。'],
        ['只考虑建设规模，不考虑物资和财政', '错误。遗漏综合平衡所需的资源与资金条件。'],
        ['为了保持平衡，永久停止生产建设', '错误。综合平衡服务于建设发展，不等于停止建设。'],
      ]],
    },
    {
      id: 'mg-expand-theory-mapping', chapterId: 'ch-mg-5', sectionId: 'mg-expand-section-5-3',
      title: '第五章三：思想解放与理论创新', tags: ['思想解放', '理论创新', '实践发展'], prerequisiteIds: ['mg-expand-theory-tasks'],
      sourceId: 'MGX-DECISION-2021', locator: '第三部分第7段（正文行161）',
      learnQuestion: '思想解放和理论创新怎样推动改革开放新局面？',
      facts: ['开创改革开放和社会主义现代化建设新局面，需要以理论创新引领事业发展，反对思想僵化和一切从本本出发。', '从新的实践和时代特征出发坚持和发展马克思主义，对建设中国特色社会主义的一系列基本问题作出回答，形成中国特色社会主义理论体系。'],
      explain: '原创解释：思想解放使认识能够回应新情况，理论创新则把实践中的认识上升为对道路、阶段、任务和动力等问题的回答。只追求说法新颖不能代替这一过程。',
      example: '假设情境：研讨小组面对新的资料仍只重复旧笔记。请说明应如何调查实际、比较原判断的适用条件，再形成有依据的新认识。',
      recallQuestion: '决议为什么强调以理论创新引领事业发展？', recallAnswer: '改革开放实践提出新的问题，思想僵化会阻碍发展，需要从新的实践和时代特征出发坚持和发展马克思主义。',
      explainQuestion: '理论创新是否可以脱离建设中国特色社会主义的具体问题？', explainAnswer: '不可以。理论创新要回答发展道路、发展阶段、根本任务、发展动力等具体问题，形成能够指导实践的认识。',
      quiz: ['改革开放以来理论创新的重要实践要求是（　）。', '从新的实践和时代特征出发，回答建设中国特色社会主义的基本问题', [
        ['一切从本本出发，拒绝现实检验', '错误。决议批评思想僵化，强调从新的实践出发。'],
        ['只更换理论名称，不研究实践问题', '错误。理论创新要回答道路、阶段、任务等实质问题。'],
        ['否定所有既有成果才能创新', '错误。坚持和发展马克思主义具有继承性。'],
      ]],
    },
    {
      id: 'mg-expand-deng-origin', chapterId: 'ch-mg-6', sectionId: 'mg-expand-section-6-3',
      title: '第六章三：初级阶段基本路线与现代化战略', tags: ['初级阶段', '基本路线', '三步走'], prerequisiteIds: ['mg-expand-deng'],
      sourceId: 'MGX-DECISION-2021', locator: '第三部分第3段（正文行157）',
      learnQuestion: '邓小平理论如何把中国实际、发展方向与现代化步骤联系起来？',
      facts: ['邓小平理论深刻揭示社会主义本质，确立社会主义初级阶段基本路线，强调走自己的路、建设中国特色社会主义。', '制定到二十一世纪中叶分三步走、基本实现社会主义现代化的发展战略，把长期目标与阶段推进联系起来。'],
      explain: '原创解释：基本路线与发展战略回答的问题不同：前者体现基本方向和总体要求，后者安排实现现代化的步骤。阶段安排必须从中国实际出发。',
      example: '假设情境：同学将“走什么道路”和“按什么步骤实现目标”记在同一栏。请按方向与步骤重新整理，说明二者为什么联系紧密又不能互换。',
      recallQuestion: '决议记述邓小平理论确立了哪条基本路线，制定了怎样的发展战略？', recallAnswer: '确立社会主义初级阶段基本路线，制定到二十一世纪中叶分三步走、基本实现社会主义现代化的发展战略。',
      explainQuestion: '为什么要区分基本路线与现代化发展战略？', explainAnswer: '基本路线与总体方向要求相联系，发展战略与目标和推进步骤相联系；区分层次才能准确理解二者如何共同指导现代化建设。',
      quiz: ['决议记述邓小平理论制定的现代化发展战略是（　）。', '到二十一世纪中叶分三步走、基本实现社会主义现代化', [
        ['不设阶段、一次完成所有现代化任务', '错误。决议明确记述分三步走的发展战略。'],
        ['以社会主义改造基本完成代替现代化目标', '错误。所有制改造的阶段结果与现代化建设目标不同。'],
        ['只有长期口号，没有推进步骤', '错误。三步走体现了阶段推进。'],
      ]],
    },
    {
      id: 'mg-expand-three-formation', chapterId: 'ch-mg-7', sectionId: 'mg-expand-section-7-3',
      title: '第七章三：执政党建设的两大历史性课题', tags: ['党的建设', '执政能力', '拒腐防变'], prerequisiteIds: ['mg-expand-three-party'],
      sourceId: 'MGX-DECISION-2021', locator: '第三部分“党始终强调，治国必先治党”段（正文行167）',
      learnQuestion: '改革开放时期党的建设需要解决哪两大历史性课题？',
      facts: ['改革开放时期党的建设要解决提高党的领导水平和执政水平、提高拒腐防变和抵御风险能力这两大历史性课题。', '党的建设以执政能力建设和先进性建设为主线，加强同人民群众的联系，改进作风，推进党风廉政建设和反腐败斗争。'],
      explain: '原创解释：两大课题既涉及把事业领导好的能力，也涉及保持自身健康和应对风险的能力，不能只保留其中一面。',
      example: '假设情境：一份基层工作改进清单只有业务培训，没有群众反馈与廉洁制度。请从两大课题出发补足另一类能力建设。',
      recallQuestion: '党的建设的两大历史性课题是什么？', recallAnswer: '提高党的领导水平和执政水平，提高拒腐防变和抵御风险能力。',
      explainQuestion: '为什么不能用业务能力建设替代全部党的建设？', explainAnswer: '领导和执政能力是一方面，拒腐防变、抵御风险以及保持同群众联系也是重要方面，需要统筹推进。',
      quiz: ['改革开放时期党的建设的两大历史性课题包括（　）。', '提高领导和执政水平，提高拒腐防变和抵御风险能力', [
        ['只增加组织数量，不关注领导和执政能力', '错误。遗漏提高领导水平和执政水平的课题。'],
        ['只提高业务能力，不需拒腐防变', '错误。遗漏拒腐防变和抵御风险能力。'],
        ['只关注经济指标，党的建设与实践无关', '错误。党的建设服务并保障党和人民事业发展。'],
      ]],
    },
    {
      id: 'mg-expand-science-content', chapterId: 'ch-mg-8', sectionId: 'mg-expand-section-8-3',
      title: '第八章三：以人为本与保障改善民生', tags: ['以人为本', '民生', '公平正义'], prerequisiteIds: ['mg-expand-science-development'],
      sourceId: 'MGX-DECISION-2021', locator: '第三部分第5段（正文行159）',
      learnQuestion: '科学发展观为什么要把发展与人民利益、民生和公平联系起来？',
      facts: ['科学发展观强调坚持以人为本、全面协调可持续发展。', '这一时期着力保障和改善民生、促进社会公平正义，在全面建设小康社会进程中推进实践创新、理论创新和制度创新。'],
      explain: '原创解释：以人为本要求关注发展的人民立场，保障和改善民生使这一立场体现为实际行动；不能只用产出数量评价全部发展。',
      example: '假设情境：两项发展方案产出相近，但在公共服务可达性、困难群体受益和长期维护上有差别。请说明为什么还需要比较这些方面。',
      recallQuestion: '决议记述科学发展观强调哪些发展要求？', recallAnswer: '强调坚持以人为本、全面协调可持续发展，并着力保障和改善民生、促进社会公平正义。',
      explainQuestion: '为什么产出相近的方案仍需要比较民生和公平影响？', explainAnswer: '发展不仅涉及数量，还涉及人民是否受益、不同方面是否协调，比较民生和公平影响有助于体现以人为本的要求。',
      quiz: ['科学发展观强调以人为本，要求发展实践重视（　）。', '保障和改善民生、促进社会公平正义', [
        ['只看短期产出，不看人民是否受益', '错误。忽略以人为本的人民立场。'],
        ['只追求局部增长，不看整体协调', '错误。忽略全面协调可持续发展的要求。'],
        ['将发展与人民生活完全分离', '错误。民生改善与发展实践紧密联系。'],
      ]],
    },
    {
      id: 'mg-expand-end-continuation', chapterId: 'ch-mg-9', sectionId: 'mg-expand-section-9-3',
      title: '结束语三：两个结合与实践检验', tags: ['两个结合', '实践检验', '理论发展'], prerequisiteIds: ['mg-expand-end-innovation'],
      sourceId: 'MGX-DECISION-2021', locator: '第六部分（三）坚持理论创新（正文行257）',
      learnQuestion: '两个结合与实践检验怎样共同推动理论创新？',
      facts: ['推进理论创新要把马克思主义基本原理同中国具体实际相结合、同中华优秀传统文化相结合。', '坚持实践是检验真理的唯一标准、一切从实际出发，及时回答时代之问和人民之问，以新的理论指导新的实践。'],
      explain: '原创解释：两个结合说明理论发展的现实和文化基础，实践检验使认识能够校正和完善；二者共同防止脱离实际的机械套用。',
      example: '假设情境：小组解释一种社会现象，先调查实际条件并考察文化背景，再用后续观察检验解释。请说明为什么不能只凭一句抽象口号下结论。',
      recallQuestion: '理论创新中的两个结合是什么？', recallAnswer: '把马克思主义基本原理同中国具体实际相结合、同中华优秀传统文化相结合。',
      explainQuestion: '为什么理论创新还要坚持实践检验？', explainAnswer: '理论不是教条，需要在实践中检验和发展，才能回应新问题并指导新的实践，防止主观判断脱离实际。',
      quiz: ['推进理论创新时，“两个结合”指的是把基本原理（　）。', '同中国具体实际、同中华优秀传统文化相结合', [
        ['同任何现成结论机械拼接', '错误。结合需要面对中国实际和文化条件，不能机械拼接。'],
        ['同脱离实际的主观想象相结合', '错误。理论创新要从实际出发并接受实践检验。'],
        ['同拒绝变化的固定模板相结合', '错误。理论必须随实践发展而发展。'],
      ]],
    },
  ];
  thirdPointSpecs.forEach(function (spec) {
    points.push(makePoint({
      id: spec.id, chapterId: spec.chapterId, sectionId: spec.sectionId,
      title: spec.title, tags: spec.tags, prerequisiteIds: spec.prerequisiteIds,
      sourceRefs: refs(spec.sourceId, spec.locator), learnQuestion: spec.learnQuestion,
      keyPoints: spec.facts.map(function (text) { return { text: text, sourceId: spec.sourceId, locator: spec.locator }; }),
      explanation: [spec.explain], example: { kind: 'teaching', text: spec.example },
      relations: { relatedIds: spec.prerequisiteIds, notes: '从本章前两点进入具体概念与实践要求。' },
      recall: recallPair(spec.id, spec.recallQuestion, spec.recallAnswer + '（' + spec.sourceId + '，' + spec.locator + '）', spec.explainQuestion, spec.explainAnswer + '（' + spec.sourceId + '，' + spec.locator + '；解释为原创归纳）'),
    }));
  });

  const questions = [
    // 导论
    makeQuestion('mg-expand-q-001', 'ch-mg-0', ['mg-expand-intro-history'], '理解马克思主义中国化时代化历史进程，首先应把理论成果放在什么背景中考察？', [
      option('A', '党的百年奋斗实践和不同历史阶段的具体任务', true, '正确。理论成果是在具体历史阶段的实践中形成和发展的。'),
      option('B', '脱离历史条件的固定名词表', false, '错误。只背名词会失去理论成果的形成条件和问题意识。'),
      option('C', '只看某一位人物的个人经历', false, '错误。理论成果与党的集体实践和历史进程相联系，不能缩为个人传记。'),
      option('D', '只看教材章节数量，不看原文事实', false, '错误。章节目录只能组织学习，不能替代事实依据。'),
    ], '理论成果应与历史阶段、实践任务和问题意识联系起来理解；本题选A。', 'MGX-DECISION-2021', '序言及第一至第四部分'),
    makeQuestion('mg-expand-q-002', 'ch-mg-0', ['mg-expand-intro-history', 'mg-expand-intro-innovation'], '关于马克思主义中国化时代化，下列理解正确的是（　）。', [
      option('A', '把既有结论原样移植到任何条件', false, '错误。忽略中国具体实际和时代课题。'),
      option('B', '在坚持基本立场方法的同时结合实际推进理论创新', true, '正确。体现坚持、实践和创新的统一。'),
      option('C', '只要出现新问题就可以否定全部历史成果', false, '错误。新实践要求发展认识，不等于割断历史。'),
      option('D', '理论成果一旦形成就不再接受实践检验', false, '错误。理论要在实践中运用、检验和发展。'),
    ], '中国化时代化既反对机械照搬，也反对割断历史，核心是把基本原理同具体实践结合。', 'MGX-DECISION-2021', '第一至第四部分及第七部分第4段'),
    makeQuestion('mg-expand-q-003', 'ch-mg-0', ['mg-expand-intro-innovation'], '下列哪项不属于总结党的历史的现实目的（　）。', [
      option('A', '把所有历史条件冻结为永远不变的答案', true, '正确。历史经验要在新的实践中运用和发展，不能冻结为脱离条件的固定答案。'),
      option('B', '统一认识并凝聚前进力量', false, '错误。这是总结历史的现实功能。'),
      option('C', '把历史经验用于新的实践', false, '错误。这是总结历史面向未来的落点。'),
      option('D', '从历史中把握现在、开创未来', false, '错误。这是序言所强调的面向未来功能。'),
    ], '历史总结面向现实与未来；把历史条件冻结成永远不变的答案，不属于总结历史的现实目的。', 'MGX-DECISION-2021', '序言：总结历史的意义'),
    makeQuestion('mg-expand-q-004', 'ch-mg-0', ['mg-expand-intro-innovation'], '“坚持理论”与“推进理论创新”的关系是（　）。', [
      option('A', '二者相互排斥，只能选择其一', false, '错误。把坚持和发展人为对立。'),
      option('B', '坚持正确立场方法，并在新实践中发展认识', true, '正确。体现连续性与创新性的统一。'),
      option('C', '创新意味着否定全部已有成果', false, '错误。理论创新以继承正确成果为基础。'),
      option('D', '坚持意味着逐字照搬所有旧结论', false, '错误。机械照搬不符合实践发展的要求。'),
    ], '坚持和发展统一于新的实践，是本单元的核心理解。', 'MGX-DECISION-2021', '第七部分第4段及全文结尾'),
    // 第三章
    makeQuestion('mg-expand-q-005', 'ch-mg-3', ['mg-expand-reform-transition'], '社会主义改造在全国绝大部分地区基本完成的时间是（　）。', [
      option('A', '1949年', false, '错误。1949年是中华人民共和国成立，不是社会主义改造基本完成的时间。'),
      option('B', '1956年', true, '正确。决议以1956年概括社会主义改造基本完成。'),
      option('C', '1978年', false, '错误。1978年是改革开放新时期的重要历史转折。'),
      option('D', '1981年', false, '错误。1981年是历史决议通过年份。'),
    ], '1956年是社会主义改造基本完成、社会主义制度基本建立的重要节点。', 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第9—12条'),
    makeQuestion('mg-expand-q-006', 'ch-mg-3', ['mg-expand-reform-transition', 'mg-expand-reform-method'], '评价社会主义改造较为完整的做法是（　）。', [
      option('A', '只写制度变革意义，不看过程偏差', false, '错误。遗漏决议对推进过急、工作粗糙等问题的记载。'),
      option('B', '只写工作偏差，从而否定制度基本建立', false, '错误。以过程问题否定历史结果。'),
      option('C', '同时说明制度变革意义和具体工作中的偏差', true, '正确。体现具体、全面的历史评价。'),
      option('D', '把改造等同于所有建设任务全部完成', false, '错误。制度建立后仍有新的建设任务。'),
    ], '历史评价应同时把握制度结果和过程方法，不能以偏概全。', 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第9—15条'),
    makeQuestion('mg-expand-q-007', 'ch-mg-3', ['mg-expand-reform-method'], '社会主义基本制度建立后，新的实践重点是（　）。', [
      option('A', '发展生产力并推进社会主义建设', true, '正确。决议记载八大对主要矛盾和发展生产力任务的判断。'),
      option('B', '认为社会矛盾已经全部消失', false, '错误。制度建立不等于矛盾和建设任务消失。'),
      option('C', '停止探索建设道路', false, '错误。新的阶段仍需探索适合中国情况的道路。'),
      option('D', '回到新民主主义革命阶段', false, '错误。社会发展阶段已发生变化。'),
    ], '制度确立后，发展生产力和探索建设道路成为新的历史任务。', 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第15条、“基本完成社会主义改造的七年”第13条'),
    makeQuestion('mg-expand-q-008', 'ch-mg-3', ['mg-expand-reform-transition', 'mg-expand-reform-method'], '关于“基本完成”的理解正确的是（　）。', [
      option('A', '表示相关制度变革达到阶段性历史结果', true, '正确。“基本完成”是阶段性判断。'),
      option('B', '表示此后所有社会问题自动解决', false, '错误。制度建立后仍有建设和发展任务。'),
      option('C', '表示过程中的偏差不需再分析', false, '错误。历史评价仍需具体分析过程。'),
      option('D', '表示不需要推进生产力发展', false, '错误。发展生产力是新的重要任务。'),
    ], '“基本完成”既说明制度阶段结果，又保留对后续建设任务的开放性。', 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第12条、第15条'),
    // 第四章
    makeQuestion('mg-expand-q-009', 'ch-mg-4', ['mg-expand-explore-road'], '《论十大关系》在社会主义建设史上的主要意义是（　）。', [
      option('A', '体现从中国实际出发探索建设道路', true, '正确。决议以此概括初步探索方向。'),
      option('B', '说明中国已经形成完备建设道路', false, '错误。决议使用“探索”语境，不能过度推论。'),
      option('C', '证明可以完全照搬外国模式', false, '错误。探索强调符合中国情况。'),
      option('D', '只讨论军事问题，与建设无关', false, '错误。其定位是社会主义建设道路探索。'),
    ], '《论十大关系》提示了立足国情探索建设道路的方向，但不应被夸大为全部理论。', 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第13条'),
    makeQuestion('mg-expand-q-010', 'ch-mg-4', ['mg-expand-explore-road', 'mg-expand-explore-lesson'], '关于社会主义建设道路初步探索，下列说法正确的是（　）。', [
      option('A', '既有建设成就，也有曲折和教训', true, '正确。决议同时记述成就与曲折。'),
      option('B', '只有曲折，没有任何建设成就', false, '错误。忽略工业、农业、科技等成就。'),
      option('C', '有成就就说明所有方法都正确', false, '错误。成就不能替代对方法和偏差的分析。'),
      option('D', '探索意味着不能借鉴任何经验', false, '错误。关键是立足国情而非拒绝交流。'),
    ], '初步探索要同时看到成就、探索性和曲折，不能单向度评价。', 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第13条；“开始全面建设社会主义的十年”第16—18条'),
    makeQuestion('mg-expand-q-011', 'ch-mg-4', ['mg-expand-explore-lesson'], '正确处理人民内部矛盾首先要求（　）。', [
      option('A', '承认社会主义社会仍有矛盾并区分性质', true, '正确。性质判断是选择方法的前提。'),
      option('B', '把一切不同意见都视为敌我矛盾', false, '错误。混淆不同性质矛盾。'),
      option('C', '只要出现矛盾就停止建设', false, '错误。矛盾需要分析和处理，不是停止实践的理由。'),
      option('D', '用单一指标代替具体分析', false, '错误。违背具体问题具体分析。'),
    ], '区分矛盾性质、采取相应方法，是理解人民内部矛盾问题的关键。', 'MGX-DECISION-1981', '“开始全面建设社会主义的十年”第16条'),
    makeQuestion('mg-expand-q-012', 'ch-mg-4', ['mg-expand-explore-lesson'], '下列哪项不属于从建设探索曲折中提炼的方法性教训（　）。', [
      option('A', '尊重经济规律', false, '错误。本项属于决议总结的教训方向。'),
      option('B', '发展社会主义民主和法制', false, '错误。本项属于决议总结的要求。'),
      option('C', '坚持集体领导并防止权力过度集中', false, '错误。本项属于历史教训。'),
      option('D', '用单一经验替代对复杂形势的具体分析', true, '正确。本项是需要避免的错误方法。'),
    ], 'D描述的是应避免的做法，其他三项是从决议相关段落归纳的教训方向。', 'MGX-DECISION-1981', '“开始全面建设社会主义的十年”第17—18条、“文化大革命”的十年第24条、“团结起来，为建设社会主义现代化强国而奋斗”第35条'),
    // 第五章
    makeQuestion('mg-expand-q-013', 'ch-mg-5', ['mg-expand-theory-formation'], '中国特色社会主义理论体系的形成发展主要发生在（　）。', [
      option('A', '改革开放和社会主义现代化建设新时期', true, '正确。决议第三部分以此为历史背景展开。'),
      option('B', '与中国实践无关的抽象讨论中', false, '错误。理论成果来自改革开放和现代化建设实践。'),
      option('C', '只有新民主主义革命时期', false, '错误。混淆历史阶段。'),
      option('D', '只有社会主义改造基本完成以前', false, '错误。忽略改革开放新时期。'),
    ], '理论体系是在改革开放和现代化建设实践中形成发展的整体成果。', 'MGX-DECISION-2021', '第三部分第1—8段'),
    makeQuestion('mg-expand-q-014', 'ch-mg-5', ['mg-expand-theory-formation', 'mg-expand-theory-tasks'], '关于邓小平理论、“三个代表”重要思想和科学发展观的关系，正确的是（　）。', [
      option('A', '各自回答不同阶段课题，同时共同构成理论创新过程', true, '正确。体现差异与联系的统一。'),
      option('B', '三者内容完全相同，可以互换名称', false, '错误。各自形成条件和主要课题不同。'),
      option('C', '后一成果出现就意味着前一成果失效', false, '错误。理论发展具有继承性。'),
      option('D', '三者都与改革开放实践无关', false, '错误。历史背景正是改革开放和现代化建设。'),
    ], '理论成果各有重点但前后相承，不能互相替换或互相否定。', 'MGX-DECISION-2021', '第三部分第3—8段'),
    makeQuestion('mg-expand-q-015', 'ch-mg-5', ['mg-expand-theory-tasks'], '学习理论成果时按“时代课题”建立索引的好处是（　）。', [
      option('A', '有助于区分各成果回答的问题并理解其联系', true, '正确。避免只按人名机械记忆。'),
      option('B', '可以不用记理论成果名称', false, '错误。索引不能替代基本事实记忆。'),
      option('C', '可以把所有历史阶段压成一个结论', false, '错误。忽略阶段差异。'),
      option('D', '可以证明理论不需要实践检验', false, '错误。理论仍需联系实践。'),
    ], '时代课题是理解理论成果的辅助框架，不替代成果名称、历史条件和实践依据。', 'MGX-DECISION-2021', '第三部分第3—8段'),
    makeQuestion('mg-expand-q-016', 'ch-mg-5', ['mg-expand-theory-formation', 'mg-expand-theory-tasks'], '“时代课题变化，所以中国特色社会主义基本方向也可以任意改变。”这一说法（　）。', [
      option('A', '正确，理论创新就是任意变化', false, '错误。把创新等同于无条件改变方向。'),
      option('B', '错误，课题变化要求发展认识但不等于割断方向', true, '正确。课题与方向属于不同层次。'),
      option('C', '正确，因为历史经验全部过时', false, '错误。理论发展具有继承性。'),
      option('D', '无法判断，因为来源没有讲理论成果', false, '错误。来源明确记述改革开放以来理论成果及其历史背景。'),
    ], '时代课题推动理论发展，但不能据此推出任意改变中国特色社会主义方向。', 'MGX-DECISION-2021', '第三部分第1—8段'),
    // 第六章
    makeQuestion('mg-expand-q-017', 'ch-mg-6', ['mg-expand-deng'], '邓小平理论围绕的根本问题是（　）。', [
      option('A', '什么是社会主义、怎样建设社会主义', true, '正确。与决议第三部分相关概括一致。'),
      option('B', '只研究中国古代文化', false, '错误。与理论形成的实践课题不符。'),
      option('C', '只研究国际关系而不研究国内建设', false, '错误。缩小理论实践主题。'),
      option('D', '只研究如何进行历史总结', false, '错误。混淆邓小平理论与历史决议的功能。'),
    ], '该根本问题把改革开放时期的社会主义建设实践和理论创新联系起来。', 'MGX-DECISION-2021', '第三部分第3段'),
    makeQuestion('mg-expand-q-018', 'ch-mg-6', ['mg-expand-deng', 'mg-expand-deng-method'], '十一届三中全会后的历史转折与邓小平理论的关系是（　）。', [
      option('A', '转折开启改革开放实践，理论在实践课题中形成发展', true, '正确。体现实践与理论的关系。'),
      option('B', '转折后理论不再需要发展', false, '错误。后续仍有新的理论成果。'),
      option('C', '理论与改革开放完全无关', false, '错误。历史背景关系密切。'),
      option('D', '改革开放意味着否定全部历史基础', false, '错误。把改革绝对化。'),
    ], '历史转折提供实践背景，理论成果在回答改革开放和建设问题中形成发展。', 'MGX-DECISION-2021', '第三部分第1—3段、第7段（正文行161）'),
    makeQuestion('mg-expand-q-019', 'ch-mg-6', ['mg-expand-deng-method'], '关于改革开放，下列说法正确的是（　）。', [
      option('A', '是在社会主义现代化建设实践中的重要实践选择', true, '正确。符合第三部分历史叙述及项目归纳。'),
      option('B', '等同于推倒重来', false, '错误。忽略历史连续性。'),
      option('C', '等同于完全照搬外来模式', false, '错误。忽略中国实际和自主判断。'),
      option('D', '意味着发展方向不再需要坚持', false, '错误。改革开放不等于放弃方向。'),
    ], '改革开放要联系历史基础、社会主义方向和中国实际，不能作绝对化解释。', 'MGX-DECISION-2021', '第三部分第1—3段'),
    makeQuestion('mg-expand-q-020', 'ch-mg-6', ['mg-expand-deng', 'mg-expand-deng-method'], '评价改革开放历史贡献时，较为科学的做法是（　）。', [
      option('A', '结合历史转折、现代化建设和理论创新整体观察', true, '正确。避免只看一个方面。'),
      option('B', '只看短期单项指标', false, '错误。缺少历史和整体视角。'),
      option('C', '只用后来的概念替代当时语境', false, '错误。容易造成时代错置。'),
      option('D', '只背结论不说明实践背景', false, '错误。缺少理论联系实际。'),
    ], '科学评价要把历史背景、实践成就和理论发展联系起来。', 'MGX-DECISION-2021', '第三部分第1—8段'),
    // 第七章
    makeQuestion('mg-expand-q-021', 'ch-mg-7', ['mg-expand-three-represents'], '“三个代表”重要思想形成于哪一历史阶段？', [
      option('A', '新民主主义革命开始以前', false, '错误。这一理论成果形成于改革开放和社会主义现代化建设时期。'),
      option('B', '社会主义改造基本完成以前', false, '错误。1956年的阶段结果与这一理论成果形成的历史阶段不同。'),
      option('C', '党的十三届四中全会以后', true, '正确。决议第三部分第4段以此为该阶段叙述的起点。'),
      option('D', '中华人民共和国成立以前', false, '错误。混淆了革命时期与改革开放时期。'),
    ], '决议在党的十三届四中全会以后的历史实践中记述“三个代表”重要思想的形成。', 'MGX-DECISION-2021', '第三部分第4段（正文行158）'),
    makeQuestion('mg-expand-q-022', 'ch-mg-7', ['mg-expand-three-represents', 'mg-expand-three-party'], '“三个代表”重要思想重点回答的重大问题是（　）。', [
      option('A', '建设什么样的党、怎样建设党', true, '正确。与决议第三部分对该理论成果的概括相符。'),
      option('B', '只回答如何进行土地改革', false, '错误。超出本理论成果的核心课题。'),
      option('C', '只回答如何进行军事战略部署', false, '错误。不是该点的主要时代课题。'),
      option('D', '只回答历史决议何时通过', false, '错误。把文献日期问题替代理论课题。'),
    ], '本题考查理论成果与时代课题的对应关系，核心是党的建设问题。', 'MGX-DECISION-2021', '第三部分第4段'),
    makeQuestion('mg-expand-q-023', 'ch-mg-7', ['mg-expand-three-party'], '这一时期确立的基本经济制度是（　）。', [
      option('A', '按劳分配为主体、多种分配方式并存', false, '错误。这是分配制度，题干问的是基本经济制度。'),
      option('B', '公有制为主体、多种所有制经济共同发展', true, '正确。回答了社会主义初级阶段的所有制结构。'),
      option('C', '以单一所有制替代所有其他经济成分', false, '错误。遗漏多种所有制经济共同发展。'),
      option('D', '以所有制名称代替经济体制改革目标', false, '错误。所有制结构和经济体制属于不同概念层次。'),
    ], '基本经济制度考查所有制结构；按劳分配为主体的表述属于分配制度。', 'MGX-DECISION-2021', '第三部分第4段（正文行158）'),
    makeQuestion('mg-expand-q-024', 'ch-mg-7', ['mg-expand-three-represents', 'mg-expand-three-party'], '决议怎样概括这一时期推进改革发展和党的建设的历史贡献？', [
      option('A', '完成了新民主主义革命', false, '错误。新民主主义革命胜利属于此前的历史阶段。'),
      option('B', '开始全面建设社会主义以前的准备', false, '错误。混淆了改革开放时期与社会主义改造时期。'),
      option('C', '使社会主义建设不再需要理论创新', false, '错误。理论仍随实践继续发展。'),
      option('D', '成功把中国特色社会主义推向二十一世纪', true, '正确。这是决议对该阶段历史贡献的概括。'),
    ], '改革发展与党的建设共同推进，这一时期的历史贡献是把中国特色社会主义推向二十一世纪。', 'MGX-DECISION-2021', '第三部分第4段（正文行158）'),
    // 第八章
    makeQuestion('mg-expand-q-025', 'ch-mg-8', ['mg-expand-science-development'], '科学发展观主要回答的重大问题是（　）。', [
      option('A', '实现什么样的发展、怎样发展', true, '正确。是决议对其时代课题的概括。'),
      option('B', '什么是社会主义、怎样建设社会主义', false, '错误。该表述对应另一理论成果的根本问题。'),
      option('C', '建设什么样的党、怎样建设党', false, '错误。该表述对应“三个代表”重要思想的重点课题。'),
      option('D', '只研究历史文献版本', false, '错误。混淆文献学问题与发展课题。'),
    ], '科学发展观的课题索引是“实现什么样的发展、怎样发展”。', 'MGX-DECISION-2021', '第三部分第5段（正文行159）'),
    makeQuestion('mg-expand-q-026', 'ch-mg-8', ['mg-expand-science-development', 'mg-expand-science-coordination'], '把发展只理解为单一速度指标，主要问题在于（　）。', [
      option('A', '忽略发展方式、结构关系和人民利益等整体要求', true, '正确。缩小了发展课题。'),
      option('B', '说明发展已经完全没有问题', false, '错误。单一指标不能得出此结论。'),
      option('C', '说明不需要关注长期条件', false, '错误。忽略可持续维度。'),
      option('D', '说明理论成果与实践无关', false, '错误。恰恰需要联系实践课题。'),
    ], '科学发展观要求整体理解发展目标、方式、关系和长期性，不能用单一速度代替。', 'MGX-DECISION-2021', '第三部分第5段（正文行159）'),
    makeQuestion('mg-expand-q-027', 'ch-mg-8', ['mg-expand-science-coordination'], '“全面、协调、可持续”作为学习辅助，可以分别提示（　）。', [
      option('A', '看全局、处理关系、关注长远', true, '正确。这是本项目的原创记忆辅助。'),
      option('B', '只重数量、只重局部、只重当下', false, '错误。与三者的学习指向相反。'),
      option('C', '分别等同于三个历史年份', false, '错误。概念不是年份清单。'),
      option('D', '分别替代三个理论成果的名称', false, '错误。记忆辅助不能替代理论事实。'),
    ], 'A是项目原创的辅助理解，不把辅助口诀冒充官方原文。', 'MGX-DECISION-2021', '第三部分第5段（正文行159）'),
    makeQuestion('mg-expand-q-028', 'ch-mg-8', ['mg-expand-science-development', 'mg-expand-science-coordination'], '假设某地的建设方案提高短期产出，却长期忽视公共服务和资源承载条件。从科学发展观出发，最需要作何调整？', [
      option('A', '只要产出增长，其他方面无需纳入评价', false, '错误。将发展片面地等同于单一短期指标。'),
      option('B', '取消一切建设活动，完全放弃发展', false, '错误。协调发展要求改进发展方式，不是否定发展。'),
      option('C', '把人民生活、各方面协调和长期条件一并纳入方案', true, '正确。体现以人为本、全面协调可持续发展的要求。'),
      option('D', '以更高的短期指标代替对问题的分析', false, '错误。提高指标不能自动解决结构失衡和长期约束。'),
    ], '情境为原创假设。发展应兼顾人民利益、经济社会协调和长期条件，不能以短期增长遮蔽其他问题。', 'MGX-DECISION-2021', '第三部分第5段（正文行159）'),
    // 结束语
    makeQuestion('mg-expand-q-029', 'ch-mg-9', ['mg-expand-end-practice'], '总结党的历史经验的现实落点是（　）。', [
      option('A', '统一认识、凝聚力量并开创未来', true, '正确。符合序言关于总结历史意义的概括。'),
      option('B', '停留在过去，不再面对新问题', false, '错误。总结历史面向新的实践。'),
      option('C', '把所有经验变成脱离条件的固定答案', false, '错误。忽略实践发展。'),
      option('D', '只做文献记忆，不服务现实实践', false, '错误。缩小历史总结的功能。'),
    ], '历史总结具有面向现实和未来的功能，不能被理解成静态背诵。', 'MGX-DECISION-2021', '序言第1—4段、全文结尾'),
    makeQuestion('mg-expand-q-030', 'ch-mg-9', ['mg-expand-end-practice', 'mg-expand-end-innovation'], '“坚持历史经验”与“研究新情况”之间的关系是（　）。', [
      option('A', '坚持正确成果，同时在新实践中检验和发展认识', true, '正确。体现继承与创新统一。'),
      option('B', '坚持就意味着拒绝任何新问题', false, '错误。把坚持僵化。'),
      option('C', '研究新情况就必须否定全部历史', false, '错误。把创新绝对化。'),
      option('D', '二者完全没有联系', false, '错误。历史经验正是新实践的重要依据。'),
    ], '历史经验提供方向和依据，新实践提出新的问题，二者通过理论发展连接。', 'MGX-DECISION-2021', '第五、六部分及第七部分第4段'),
    makeQuestion('mg-expand-q-031', 'ch-mg-9', ['mg-expand-end-innovation'], '推进马克思主义中国化时代化的基本方法是（　）。', [
      option('A', '坚持基本立场方法并同中国实际和时代特征结合', true, '正确。体现来源所述理论创新经验。'),
      option('B', '把马克思主义原理与中国实际完全分开', false, '错误。违背结合要求。'),
      option('C', '只依据个人直觉提出结论', false, '错误。缺少实践和规律认识。'),
      option('D', '把创新理解为没有证据边界的任意改写', false, '错误。理论创新需要实践基础和证据边界。'),
    ], '中国化时代化要求坚持指导地位、联系实际、研究新问题并推进理论发展。', 'MGX-DECISION-2021', '第五、六部分及第七部分第4段'),
    makeQuestion('mg-expand-q-032', 'ch-mg-9', ['mg-expand-end-practice', 'mg-expand-end-innovation'], '马克思主义理论是行动指南而非教条，这要求我们（　）。', [
      option('A', '不问条件地套用所有历史结论', false, '错误。教条化套用忽视了实践条件的变化。'),
      option('B', '从实际出发，结合新实践发展认识并指导行动', true, '正确。体现理论与实践相互促进、理论随实践发展的要求。'),
      option('C', '将经验总结与现实问题完全分开', false, '错误。历史经验需要在新的实践中运用和发展。'),
      option('D', '凡是新说法都无需实践检验', false, '错误。理论创新仍须坚持实践检验。'),
    ], '决议在“坚持理论创新”中强调理论不是教条、实践是检验真理的唯一标准，应以新的理论指导新的实践。', 'MGX-DECISION-2021', '第六部分（三）坚持理论创新（正文行257）'),
  ];

  thirdPointSpecs.forEach(function (spec, index) {
    const answers = [[spec.quiz[1], '正确。' + spec.facts.join(''), true]]
      .concat(spec.quiz[2].map(function (item) { return [item[0], item[1], false]; }));
    const options = answers.map(function (item, offset) {
      return option('ABCD'[(offset + index) % 4], item[0], item[2], item[1]);
    }).sort(function (a, b) { return a.key.localeCompare(b.key); });
    questions.push(makeQuestion('mg-expand-q-' + String(33 + index).padStart(3, '0'),
      spec.chapterId, [spec.id], spec.quiz[0], options,
      spec.facts.join('') + ' ' + spec.explain, spec.sourceId, spec.locator));
  });

  const shortanswers = [
    makeShort('mg-expand-sa-001', 'ch-mg-0', ['mg-expand-intro-history', 'mg-expand-intro-innovation'], 'short-answer', '简述为什么要把马克思主义中国化时代化放在党的百年奋斗历史进程中理解。', ['历史阶段与实践任务', '理论成果的形成发展', '坚持与创新的统一'], [
      '党的百年奋斗经历多个历史阶段，各阶段面临的实践任务不同，也形成了相应理论成果。',
      '马克思主义中国化时代化要求把基本原理同中国具体实际和时代特征结合，在实践中总结经验、推进创新。',
      '把理论放回历史进程，有助于理解成果之间的继承发展关系，避免只背人名、割裂阶段或机械照搬。',
      '以上为项目原创组织方式，不是官方教材或阅卷标准。',
    ], 'MGX-DECISION-2021', '序言及第一至第四部分、第七部分第4段'),
    makeShort('mg-expand-sa-002', 'ch-mg-3', ['mg-expand-reform-transition', 'mg-expand-reform-method'], 'discriminate', '辨析：“社会主义改造基本完成后，社会主义建设中的所有矛盾和任务就都已经解决。”', ['判断错误', '1956年阶段性结果', '制度建立与建设任务区分', '历史评价具体全面'], [
      '该说法错误。“基本完成”说明1956年社会主义改造在全国绝大部分地区完成、社会主义制度基本建立，是阶段性历史结果。',
      '制度建立并不等于所有社会矛盾和建设任务自动消失，决议接着记载了对主要矛盾、发展生产力和社会主义建设任务的新判断。',
      '评价改造既要肯定制度变革的历史意义，也要具体分析推进过急、工作粗糙等偏差。',
      '因此，制度确立是新阶段的起点，仍需探索符合中国情况的建设道路；参考为原创训练要点。',
    ], 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第9—15条'),
    makeShort('mg-expand-sa-003', 'ch-mg-4', ['mg-expand-explore-road', 'mg-expand-explore-lesson'], 'short-answer', '简述社会主义建设道路初步探索的基本着眼点、成就和历史教训。', ['立足中国实际', '建设成就', '人民内部矛盾', '民主法制与经济规律'], [
      '基本着眼点是从中国实际出发，探索适合我国情况的社会主义建设道路，不能简单照搬别国模式。',
      '这一时期在工业、农业、科技等方面取得建设成就，为后续发展积累物质技术基础、骨干力量和经验。',
      '同时要正视探索中的曲折，正确区分和处理不同性质的矛盾，不能把人民内部矛盾当作敌我矛盾处理。',
      '历史教训包括尊重经济规律、发展社会主义民主法制、坚持集体领导并防止权力过度集中。',
    ], 'MGX-DECISION-1981', '“基本完成社会主义改造的七年”第13条；“开始全面建设社会主义的十年”第16—18条；“团结起来，为建设社会主义现代化强国而奋斗”第35条'),
    makeShort('mg-expand-sa-004', 'ch-mg-5', ['mg-expand-theory-formation', 'mg-expand-theory-tasks'], 'short-answer', '说明中国特色社会主义理论体系中不同理论成果的差异与联系。', ['形成背景', '时代课题', '理论成果差异', '继承与发展'], [
      '改革开放和社会主义现代化建设新时期形成了邓小平理论、“三个代表”重要思想、科学发展观等理论成果。',
      '它们分别围绕社会主义建设、党的建设、发展等重大问题回答不同阶段的实践课题，各自有形成的历史条件和重点。',
      '不同成果不能互换名称，也不能因后续成果形成就否定前一成果。',
      '各成果来自共同的改革开放实践，形成前后相承、不断发展的理论创新过程。',
    ], 'MGX-DECISION-2021', '第三部分第3—5段及第7段（正文行157—159、161）'),
    makeShort('mg-expand-sa-005', 'ch-mg-6', ['mg-expand-deng', 'mg-expand-deng-method'], 'short-answer', '简述邓小平理论形成的历史背景、根本问题及其与改革开放的关系。', ['十一届三中全会转折', '改革开放', '根本问题', '方向与实践'], [
      '党的十一届三中全会实现工作中心战略转移，开启改革开放和社会主义现代化建设新时期。',
      '以邓小平同志为主要代表的中国共产党人总结新中国成立以来的经验，围绕什么是社会主义、怎样建设社会主义这一根本问题，创立邓小平理论。',
      '改革开放为理论创新提供实践基础，理论回答中国特色社会主义建设的一系列基本问题，为实践提供指导。',
      '改革开放与坚持社会主义方向、走自己的路相联系，不能解释成推倒重来或照搬外国模式。',
    ], 'MGX-DECISION-2021', '第三部分第2—3段及第7段；第六部分（四）坚持独立自主'),
    makeShort('mg-expand-sa-006', 'ch-mg-7', ['mg-expand-three-represents', 'mg-expand-three-party'], 'short-answer', '简述“三个代表”重要思想形成的历史背景、理论课题及该时期的实践推进。', ['形成阶段', '社会主义建设与党的建设', '改革与制度建设', '推向二十一世纪'], [
      '党的十三届四中全会以后，在坚持基本理论、基本路线，推进改革开放的历史实践中，形成了“三个代表”重要思想。',
      '这一时期加深了对什么是社会主义、怎样建设社会主义和建设什么样的党、怎样建设党的认识。',
      '确立社会主义市场经济体制改革目标和基本框架，确立社会主义初级阶段的基本经济制度和分配制度，推进党的建设新的伟大工程。',
      '理论创新、改革发展与党的建设相互联系，成功把中国特色社会主义推向二十一世纪。',
    ], 'MGX-DECISION-2021', '第三部分第4段（正文行158）'),
    makeShort('mg-expand-sa-007', 'ch-mg-8', ['mg-expand-science-development', 'mg-expand-science-coordination'], 'short-answer', '说明科学发展观主要回答的时代课题及其对发展提出的要求。', ['实现什么样的发展、怎样发展', '以人为本', '全面协调可持续', '发展方式与人民利益'], [
      '党的十六大以后，在全面建设小康社会进程中，科学发展观回答新形势下实现什么样的发展、怎样发展等重大问题。',
      '决议明确记述其强调坚持以人为本、全面协调可持续发展，并着力保障和改善民生、促进社会公平正义。',
      '发展不能只看单一速度或短期数量，还要联系发展方式、人民利益、各方面协调和长期条件。',
      '“看整体、处理关系、关注长远”可帮助记忆全面协调可持续的含义；这一口诀是教学辅助，原文概念本身属于官方表述。',
    ], 'MGX-DECISION-2021', '第三部分第5段（正文行159）'),
    makeShort('mg-expand-sa-008', 'ch-mg-9', ['mg-expand-end-practice', 'mg-expand-end-innovation'], 'short-answer', '简述如何在新的实践中坚持和发展马克思主义中国化时代化。', ['历史经验面向未来', '坚持基本立场方法', '两个结合', '实践检验与理论创新'], [
      '总结历史经验是为了统一认识、凝聚力量、把握现在和开创未来，而不是停留在过去。',
      '要坚持马克思主义基本立场观点方法，把基本原理同中国具体实际、同中华优秀传统文化相结合。',
      '要从实际出发，研究现实问题、总结实践经验、深化规律认识，以实践检验并发展理论。',
      '坚持与创新相统一，既不能割断历史，也不能机械照搬，以新的理论指导新的实践。',
    ], 'MGX-DECISION-2021', '第六部分（三）坚持理论创新；第七部分第4段（正文行257、270）'),
  ];

  const course = window.POLITICS_COURSES.find(function (item) { return item.id === 'maodang'; });
  if (!course) throw new Error('毛概扩充单元未找到课程 maodang');
  const chapterIds = ['ch-mg-0', 'ch-mg-3', 'ch-mg-4', 'ch-mg-5', 'ch-mg-6', 'ch-mg-7', 'ch-mg-8', 'ch-mg-9'];
  const chapterPlans = chapterIds.map(function (chapterId) {
    const matches = course.chapters.filter(function (item) { return item.id === chapterId; });
    if (matches.length !== 1 || matches[0].status !== 'pending') {
      throw new Error('毛概扩充单元只允许发布唯一待制作章节：' + chapterId);
    }
    const chapterPoints = points.filter(function (item) { return item.chapterId === chapterId; });
    return {
      chapter: matches[0],
      sections: chapterPoints.map(function (point) {
        return { id: point.sectionId, title: point.title, kind: 'project-unit' };
      }),
    };
  });
  const sections = chapterPlans.flatMap(function (plan) { return plan.sections; });
  const recalls = points.flatMap(function (point) { return point.recall; });
  const oldPoints = window.POLITICS_POINTS_MAODANG.concat(window.POLITICS_POINTS_XIGAI);
  const oldChapters = window.POLITICS_COURSES.flatMap(function (item) { return item.chapters; });
  const existingIds = new Set(names.flatMap(function (name) { return window[name]; })
    .concat(oldChapters, oldChapters.flatMap(function (chapter) { return chapter.sections || []; }),
      oldPoints.flatMap(function (point) { return point.recall || []; }))
    .map(function (item) { return item.id; }));
  const additions = [
    ['POLITICS_SOURCES', sources], ['POLITICS_POINTS_MAODANG', points],
    ['POLITICS_QUESTIONS_MAODANG', questions], ['POLITICS_SHORTANSWERS', shortanswers],
  ];
  const batchIds = new Set();
  additions.flatMap(function (entry) { return entry[1]; }).concat(sections, recalls).forEach(function (item) {
    if (!item || !/^[a-zA-Z0-9][a-zA-Z0-9-]{1,40}$/.test(item.id)) {
      throw new Error('毛概扩充单元存在非法 ID');
    }
    if (existingIds.has(item.id) || batchIds.has(item.id)) {
      throw new Error('毛概扩充单元 ID 重复：' + item.id);
    }
    batchIds.add(item.id);
  });
  const allPoints = new Map(oldPoints.concat(points).map(function (point) { return [point.id, point]; }));
  const sourceIds = new Set(window.POLITICS_SOURCES.concat(sources).map(function (source) { return source.id; }));
  const sectionChapters = new Map(chapterPlans.flatMap(function (plan) {
    return plan.sections.map(function (section) { return [section.id, plan.chapter.id]; });
  }));
  function nonEmpty(value) { return typeof value === 'string' && value.trim().length > 0; }
  function checkRefs(item) {
    if (!Array.isArray(item.sourceRefs) || !item.sourceRefs.length || item.sourceRefs.some(function (ref) {
      return !sourceIds.has(ref.sourceId) || !nonEmpty(ref.locator);
    })) throw new Error('毛概扩充单元来源引用无效：' + item.id);
  }
  if (points.length !== 24 || questions.length !== 40 || recalls.length !== 48 || shortanswers.length !== 8) {
    throw new Error('毛概扩充单元内容数量不完整');
  }
  points.forEach(function (point) {
    checkRefs(point);
    if (sectionChapters.get(point.sectionId) !== point.chapterId || !nonEmpty(point.learnQuestion) ||
        !point.keyPoints.length || !point.explanation.length || !nonEmpty(point.example.text)) {
      throw new Error('毛概扩充单元考点字段不完整：' + point.id);
    }
    point.keyPoints.forEach(function (item) {
      if (!nonEmpty(item.text) || !sourceIds.has(item.sourceId) || !nonEmpty(item.locator)) {
        throw new Error('毛概扩充单元要点来源无效：' + point.id);
      }
    });
    point.prerequisiteIds.concat(point.relations.relatedIds).forEach(function (id) {
      if (!allPoints.has(id)) throw new Error('毛概扩充单元考点关联悬空：' + id);
    });
    if (!point.recall.some(function (item) { return item.kind === 'recall'; }) ||
        !point.recall.some(function (item) { return item.kind === 'explain' || item.kind === 'discriminate'; })) {
      throw new Error('毛概扩充单元闭卷类型不完整：' + point.id);
    }
    point.recall.forEach(function (item) {
      if (!nonEmpty(item.question) || item.hints.length < 2 || !item.reference.length || !item.commonMisses.length ||
          [item.hints, item.reference, item.commonMisses].some(function (list) { return !list.every(nonEmpty); })) {
        throw new Error('毛概扩充单元闭卷字段不完整：' + item.id);
      }
    });
    if (!questions.some(function (item) { return item.pointIds.includes(point.id); })) {
      throw new Error('毛概扩充单元考点缺客观题覆盖：' + point.id);
    }
  });
  questions.concat(shortanswers).forEach(function (item) {
    checkRefs(item);
    if (!nonEmpty(item.stem) || !item.pointIds.length || item.pointIds.some(function (id) {
      return allPoints.get(id)?.chapterId !== item.chapterId;
    })) throw new Error('毛概扩充单元题目考点引用无效：' + item.id);
  });
  questions.forEach(function (item) {
    if (item.options.map(function (entry) { return entry.key; }).join('') !== 'ABCD' ||
        item.options.filter(function (entry) { return entry.correct; }).length !== 1 ||
        item.options.some(function (entry) { return !nonEmpty(entry.text) || !nonEmpty(entry.why); }) ||
        !nonEmpty(item.explain)) throw new Error('毛概扩充单元客观题不完整：' + item.id);
  });
  shortanswers.forEach(function (item) {
    if (!['short-answer', 'discriminate'].includes(item.type) || !Array.isArray(item.reference) ||
        item.reference.length < 3 || !item.reference.every(nonEmpty)) {
      throw new Error('毛概扩充单元短答字段不完整：' + item.id);
    }
  });
  chapterPlans.forEach(function (plan) {
    const chapter = plan.chapter;
    if (plan.sections.length !== 3 || questions.filter(function (item) { return item.chapterId === chapter.id; }).length < 4 ||
        !shortanswers.some(function (item) { return item.chapterId === chapter.id; })) {
      throw new Error('毛概扩充单元章节内容不完整：' + chapter.id);
    }
    ['status', 'sections'].forEach(function (key) {
      const descriptor = Object.getOwnPropertyDescriptor(chapter, key);
      if (descriptor ? !descriptor.writable : !Object.isExtensible(chapter)) {
        throw new Error('毛概扩充单元章节不可写：' + chapter.id);
      }
    });
  });
  additions.forEach(function (entry) {
    const list = window[entry[0]];
    if (Object.isSealed(list) || !Object.isExtensible(list) || !Object.getOwnPropertyDescriptor(list, 'length').writable) {
      throw new Error('毛概扩充单元数组不可追加：' + entry[0]);
    }
  });

  // 完成整批内容、跨课程 ID 和可写性预检后，才追加数据和开放章节。
  additions.forEach(function (entry) {
    Array.prototype.push.apply(window[entry[0]], entry[1]);
  });
  chapterPlans.forEach(function (plan) {
    Object.assign(plan.chapter, { status: 'ready', sections: plan.sections });
  });
})();
