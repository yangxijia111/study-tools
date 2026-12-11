'use strict';
// 毛概第一章基础学习单元：沿用既有来源记录的自写学习概述，非决议原文。
// 本文件必须在现有 content 数组加载完毕后、app.js 之前执行；只追加，不重建原数组。
// 非真题，非官方教材复刻；项目学习单元标题不冒充教材原节标题。
// verified 仅表示知识陈述已对照列明的原文，不表示教师审校或当年考试适配。
(function () {
  const names = [
    'POLITICS_SOURCES', 'POLITICS_POINTS_MAODANG', 'POLITICS_QUESTIONS_MAODANG',
    'POLITICS_SHORTANSWERS', 'POLITICS_CONTRASTS', 'POLITICS_STRUCTURES',
    'POLITICS_MATERIALS', 'POLITICS_COURSES',
  ];
  names.forEach(function (name) {
    if (!Array.isArray(window[name])) throw new Error('毛概基础单元要求先加载数组：' + name);
  });
  const course = window.POLITICS_COURSES.find(function (item) { return item.id === 'maodang'; });
  const chapter = course && course.chapters.find(function (item) { return item.id === 'ch-mg-1'; });
  if (!chapter) throw new Error('毛概基础单元未找到章节 ch-mg-1');
  const meta = {
    version: 'v1.1.0', teacherReview: null, examFit: 'general', sourceStatus: 'verified',
    sourceNature: 'original', status: 'published',
  };
  const refs = function (locator) { return [{ sourceId: 'S13', locator: locator }]; };
  const sources = [
    {
      id: 'S12', kind: 'authority',
      title: '中共中央关于党的百年奋斗重大成就和历史经验的决议',
      publisher: '中共中央；新华社发布，共产党员网刊载',
      url: 'https://www.12371.cn/2021/11/16/ARTI1637053281483114.shtml',
      edition: '2021年11月11日中国共产党第十九届中央委员会第六次全体会议通过',
      accessedRanges: [
        '第一部分“夺取新民主主义革命伟大胜利”中，以“以毛泽东同志为主要代表的中国共产党人”开头、论述创立毛泽东思想的段落',
        '第二部分“完成社会主义革命和推进社会主义建设”中关于建设实践丰富发展毛泽东思想及紧随其后的思想性质、活的灵魂、第一次历史性飞跃段落',
        '第三部分“进行改革开放和社会主义现代化建设”中关于1981年历史决议科学评价的段落',
      ],
      verifiedOn: '2026-11-26', status: 'verified',
      note: '来源核对状态和日期沿用历史记录，不表示本次核读或转载授权。网页发布时间2021-11-16 17:08，来源栏新华社；文件通过日期2021-11-11，两者有别。历史制作阶段记录通过WebFetch读取所列正文段落，核对创立与发展、活的灵魂三项和历史地位；不以本篇证明“集体智慧的结晶”措辞（该项另据S13）。仅作事实依据，讲解与题目为原创归纳，不复制整篇或大段原文；未取得或核实独立转载授权，不推定开放许可。非官方教材和考试要求。',
    },
    {
      id: 'S13', kind: 'authority',
      title: '关于建国以来党的若干历史问题的决议',
      publisher: '中国共产党第十一届中央委员会第六次全体会议；共产党员网刊载，页尾来源中国政府网',
      url: 'https://www.12371.cn/2021/11/09/ARTI1636454249781129.shtml',
      edition: '1981年6月27日中国共产党第十一届中央委员会第六次全体会议一致通过',
      accessedRanges: [
        '第七部分“毛泽东同志的历史地位和毛泽东思想”第（27）条：总体历史评价',
        '第（28）条：思想性质、形成发展、集体智慧及其他领导人贡献',
        '第（29）条（一）至（六）：六方面主要内容',
        '第（30）条总起及（一）至（三）：活的灵魂及实事求是、群众路线、独立自主的含义',
        '第（31）条：长期指导意义、继承发展及正确区分毛泽东思想与晚年错误',
      ],
      verifiedOn: '2026-11-26', status: 'verified',
      note: '来源核对状态和日期沿用历史记录，不表示本次核读或转载授权。网页发布时间2021-11-09 18:56，页面来源中国政府网；原决议通过日期1981-06-27。历史制作阶段记录通过WebFetch读取全文页面并重点核对第（27）—（31）条，非仅搜索摘要。2021-10-21的候选页ARTI1634810771670415是介绍文章，未当作决议原文。本单元不据这些条款补写未核验的七大确立指导地位结论。只取短小概念并原创归纳，未取得或核实独立转载授权，不推定开放许可，不作官方教材复刻。',
    },
  ];
  const points = [
    {
      id: 'mg-found-development', chapterId: 'ch-mg-1', sectionId: 'ch-mg-1-found-s1',
      title: '形成与发展：在中国革命和建设实践中探索',
      tags: ['形成发展', '理论联系实际', '成熟'], prerequisiteIds: [],
      sourceRefs: refs('第（28）条关于发展、成熟和继续发展的段落'),
      learnQuestion: '毛泽东思想怎样在实践中逐步发展？为什么不能把成熟理解为此后不再发展？',
      keyPoints: [
        { text: '毛泽东思想在把马克思列宁主义同中国实际结合、反对教条主义的实践探索中逐步发展。', sourceId: 'S13', locator: '第（28）条前半段' },
        { text: '土地革命战争后期和抗日战争时期，经过系统总结多方面经验，毛泽东思想得到系统整理并走向成熟。', sourceId: 'S13', locator: '第（28）条关于系统总结经验和达到成熟的段落' },
        { text: '解放战争时期和中华人民共和国成立以后，毛泽东思想继续得到发展；成熟不是理论探索的终止。', sourceId: 'S13', locator: '第（28）条后半段；末句为基于发展过程的原创归纳' },
      ],
      explanation: [
        '原创解释：将形成发展理解为“遇到中国问题—结合实际探索—总结经验—接受实践检验—继续发展”，比只背一个时间标签更能说明理论来源。这个学习链是项目归纳，不是决议原句。',
        '原创解释：成熟描述的是理论体系发展到一定阶段，并不表示以后发生的事情都不能改变认识；决议接着记载后续发展，正好排除了“成熟等于封闭”的误读。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：学习小组将研究报告初步成型标为“成熟”，随后又补入新调查。甲认为两者矛盾，乙认为成熟后仍可发展。此例只类比“体系形成不等于停止探索”，不把学生报告等同于历史理论成果。' },
      relations: { relatedIds: ['mg-found-definition', 'mg-found-truth'], notes: '先理解理论如何产生，再判断其科学内涵；实事求是连接形成过程与认识方法。' },
      recall: [
        { id: 'mg-found-development-r1', kind: 'recall', question: '依1981年决议，哪一阶段的经验总结使毛泽东思想走向成熟？此后是否继续发展？', reference: ['土地革命战争后期和抗日战争时期，系统总结经验使毛泽东思想得到系统整理并走向成熟；解放战争和中华人民共和国成立以后继续发展。（S13，第28条）'], hints: ['先分开“成熟”和“继续发展”。', '成熟阶段包括土地革命战争后期与抗日战争时期。', '完整回答：两阶段走向成熟；解放战争和新中国成立后继续发展。'], commonMisses: ['只写抗日战争时期而漏掉土地革命战争后期', '把成熟说成此后停止发展'] },
        { id: 'mg-found-development-r2', kind: 'explain', question: '为什么说毛泽东思想不是把外国经验原样搬到中国？', reference: ['它是在把马克思列宁主义同中国实际结合、反对教条主义的探索中逐步发展起来的；系统总结中国实践经验是其发展和成熟的重要环节。（S13，第28条）'], hints: ['抓住“理论”和“实际”怎样相结合。', '对照：照搬经验与总结中国实践不是一回事。', '组织为：基本原理作指导—结合中国实际—总结经验发展理论。'], commonMisses: ['否认马克思列宁主义的指导作用', '只说有创新而不说明实践与反教条主义'] },
      ],
    },
    {
      id: 'mg-found-definition', chapterId: 'ch-mg-1', sectionId: 'ch-mg-1-found-s1',
      title: '科学内涵：理论与实践相结合、实践检验、集体智慧',
      tags: ['科学内涵', '集体智慧', '实践检验'], prerequisiteIds: ['mg-found-development'],
      sourceRefs: refs('第（28）条关于思想性质、正确理论原则和集体智慧的论述'),
      learnQuestion: '怎样从理论来源、实践检验和创造主体三方面理解毛泽东思想？',
      keyPoints: [
        { text: '毛泽东思想是马克思列宁主义在中国的运用和发展，是马克思列宁主义同中国实际相结合的理论成果。', sourceId: 'S13', locator: '第（28）条关于运用、发展及结合的论述' },
        { text: '这一科学思想体系包含经实践检验、关于中国革命和建设的正确理论原则与经验总结，不能把毛泽东个人全部言论都直接等同于该体系。', sourceId: 'S13', locator: '第（28）条；第（31）条关于区分晚年错误的论述' },
        { text: '毛泽东思想是中国共产党集体智慧的结晶；毛泽东作出了主要贡献，其他重要领导人也对其形成和发展作出了贡献。', sourceId: 'S13', locator: '第（28）条末段' },
      ],
      explanation: [
        '原创解释：命名与创造主体是两个问题。以毛泽东命名体现其主要贡献，不等于排除其他领导人和全党实践的贡献。回答时把“主要代表”和“集体智慧”一起保留。',
        '原创解释：科学体系不是个人言论全集。将某句话纳入理解时，要看它与整个理论体系、具体历史条件和实践检验的关系，而不是只凭署名作判断。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：同学制作知识图，将中心人物写为毛泽东，又在旁边标出党的集体探索。另一同学想删去旁支，理由是理论用个人姓名命名。正确修订应保留主要贡献与集体智慧两个层次；此情境为虚构练习。' },
      relations: { relatedIds: ['mg-found-development', 'mg-found-status'], notes: '科学内涵说明“是什么”；科学评价说明“如何对待个人贡献、错误和理论体系”。' },
      recall: [
        { id: 'mg-found-definition-r1', kind: 'recall', question: '概括毛泽东思想科学内涵的三个观察角度。', reference: ['理论关系：马克思列宁主义在中国的运用和发展、与中国实际相结合；实践属性：经实践检验的正确理论原则与经验总结；创造主体：中国共产党集体智慧，毛泽东作出主要贡献。（S13，第28条）'], hints: ['依次想：从哪里来、如何检验、谁共同创造。', '对应三个词：结合、实践、集体。', '把马克思列宁主义与中国实际、正确理论原则与经验总结、集体智慧各展开一句。'], commonMisses: ['漏掉“经实践检验”与“正确”', '把集体智慧误写成只有一个人创造'] },
        { id: 'mg-found-definition-r2', kind: 'explain', question: '“集体智慧的结晶”是否否定毛泽东的主要贡献？请说明。', reference: ['不否定。毛泽东作出主要贡献与其他重要领导人、全党共同探索的贡献并不排斥；决议既肯定其主要贡献，又明确集体智慧属性。（S13，第28条）'], hints: ['区分“主要”和“唯一”。', '一个层次说明代表性贡献，另一个说明集体创造。', '结论：主要贡献不等于唯一贡献；集体智慧不等于抹去主要贡献。'], commonMisses: ['只答集体创造，未回应主要贡献', '把两种表述设成非此即彼'] },
      ],
    },
    {
      id: 'mg-found-content', chapterId: 'ch-mg-1', sectionId: 'ch-mg-1-found-s2',
      title: '主要内容：六方面理论构成体系',
      tags: ['主要内容', '六方面', '理论体系'], prerequisiteIds: ['mg-found-definition'],
      sourceRefs: refs('第（29）条（一）至（六）'),
      learnQuestion: '1981年决议从哪六方面展开毛泽东思想的主要内容？它与活的灵魂有什么区别？',
      keyPoints: [
        { text: '六方面为：新民主主义革命；社会主义革命和社会主义建设；革命军队的建设和军事战略；政策和策略；思想政治工作和文化工作；党的建设。', sourceId: 'S13', locator: '第（29）条（一）至（六）的分项标题' },
        { text: '六方面覆盖革命、建设、军事、策略、思想文化与党的建设等问题，不能只用新民主主义革命概括全部内容。', sourceId: 'S13', locator: '第（29）条（一）至（六）；分类关系为原创归纳' },
        { text: '主要内容是多领域的理论展开；活的灵魂是贯穿其中的立场、观点和方法，两个层次不能互换清单。', sourceId: 'S13', locator: '第（29）条与第（30）条总起段' },
      ],
      explanation: [
        '原创解释：可以用“革命建设两大题，军事实践与政策，思想文化和建党”帮助检索六方面；这是记忆线索，正式回答仍应写出各方面名称，尤其保留“社会主义革命和社会主义建设”两项内容。',
        '原创解释：体系像一组相互关联的问题，活的灵魂像研究这些问题时贯穿使用的方法。分类比喻用于理解，不是将两者割裂；它们属于同一思想体系的不同观察层次。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：教师给出“怎样联系群众”“如何建设人民军队”“怎样加强党的思想建设”三张卡片。后两张可分别放到军事与党的建设方面；第一张提示群众路线这一贯穿方法，不宜把它当作第七项主要内容。' },
      relations: { relatedIds: ['mg-found-truth', 'mg-found-mass-independence', 'mg-found-definition'], notes: '本点列领域；后两点解释贯穿六方面的立场、观点和方法。' },
      recall: [
        { id: 'mg-found-content-r1', kind: 'recall', question: '依1981年决议写出毛泽东思想主要内容的六个方面。', reference: ['新民主主义革命；社会主义革命和社会主义建设；革命军队的建设和军事战略；政策和策略；思想政治工作和文化工作；党的建设。（S13，第29条）'], hints: ['按“两大革命建设问题＋四方面”回想。', '后四项依次涉及军事、策略、思想文化、建党。', '检查是否保留“社会主义革命和社会主义建设”“思想政治工作和文化工作”的完整搭配。'], commonMisses: ['漏社会主义建设', '漏政策和策略', '将活的灵魂三项混入六方面'] },
        { id: 'mg-found-content-r2', kind: 'explain', question: '为什么“毛泽东思想只包括新民主主义革命理论”不成立？', reference: ['新民主主义革命理论是重要组成部分，但决议还系统列出社会主义革命和建设、军事、政策策略、思想文化、党的建设等内容，形成相互联系的体系。（S13，第29条）'], hints: ['先肯定其属于体系，再指出“只”缩小范围。', '至少补出社会主义革命和建设，以及一个其他方面。', '结尾回到六方面共同构成主要内容，不能以局部代整体。'], commonMisses: ['为了否定“只包括”而否认新民主主义革命理论的重要性', '只说内容丰富却举不出其他方面'] },
      ],
    },
    {
      id: 'mg-found-truth', chapterId: 'ch-mg-1', sectionId: 'ch-mg-1-found-s2',
      title: '活的灵魂之一：实事求是与实践检验',
      tags: ['活的灵魂', '实事求是', '调查研究'], prerequisiteIds: ['mg-found-content'],
      sourceRefs: refs('第（30）条总起段及（一）实事求是'),
      learnQuestion: '实事求是为什么既反对照搬书本，也反对凭个人感觉判断？',
      keyPoints: [
        { text: '毛泽东思想活的灵魂包括实事求是、群众路线、独立自主三个基本方面。', sourceId: 'S13', locator: '第（30）条总起段' },
        { text: '实事求是要求从实际出发，将理论同实际联系起来，以实践检验认识；分析和解决问题要注意具体条件和具体矛盾。', sourceId: 'S13', locator: '第（30）条（一）' },
        { text: '调查研究和实践检验，使运用理论既有客观依据，又能根据新的实践纠正认识，而不是把个别经验或既有结论绝对化。', sourceId: 'S13', locator: '第（30）条（一）；为原创归纳' },
      ],
      explanation: [
        '原创解释：“实际”不是一个人的感受，而是需要调查的客观情况；“理论联系实际”也不是丢掉理论。因此，调查、运用理论、检验与修正应连起来讲。',
        '原创解释：把别处做法原样搬来，忽视了条件差别；只凭一时感觉行动，又缺少客观依据。两种做法看似相反，都没有认真完成从实际出发和实践检验的要求。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：班级准备调整复习时间。一组直接照搬外班安排，一组只凭组长感觉，第三组先调查本班作息、结合学习规律拟方案，再试行并根据反馈调整。第三组体现的是实事求是的方法训练；此为虚构课堂例子，不是历史事实。' },
      relations: { relatedIds: ['mg-found-development', 'mg-found-mass-independence'], notes: '与形成发展呼应；实事求是、群众路线和独立自主在方法上相互联系，不能互相取代。' },
      recall: [
        { id: 'mg-found-truth-r1', kind: 'recall', question: '写出活的灵魂三方面，并用一句话说明实事求是的要求。', reference: ['三方面为实事求是、群众路线、独立自主；实事求是要求从实际出发，理论联系实际，让实践检验认识，并具体分析解决问题。（S13，第30条）'], hints: ['先背三项，再只展开第一项。', '实事求是连起：实际、理论、实践。', '完整表达要包含从实际出发、理论联系实际、实践检验。'], commonMisses: ['把三大法宝当活的灵魂', '实事求是只答“诚实”，漏认识方法'] },
        { id: 'mg-found-truth-r2', kind: 'explain', question: '“只要调查了，就可以不运用理论，也不检验方案结果。”错在哪里？', reference: ['调查是了解实际的重要环节，但不能代替理论分析和实践检验。实事求是要求把这些环节联系起来，根据实践结果继续修正认识。（S13，第30条第一方面）'], hints: ['找到题目省略的两个环节。', '已有调查，缺理论联系和实践检验。', '按“肯定调查作用—指出并非全部—补上分析检验修正”组织。'], commonMisses: ['把调查研究说成无用', '只指出缺理论，未指出缺实践检验'] },
      ],
    },
    {
      id: 'mg-found-mass-independence', chapterId: 'ch-mg-1', sectionId: 'ch-mg-1-found-s2',
      title: '活的灵魂之二、三：群众路线与独立自主',
      tags: ['群众路线', '独立自主', '自力更生'], prerequisiteIds: ['mg-found-truth'],
      sourceRefs: refs('第（30）条（二）群众路线、（三）独立自主'),
      learnQuestion: '群众路线如何避免简单照单全收？独立自主为什么不排斥借鉴和帮助？',
      keyPoints: [
        { text: '群众路线要求一切为了群众、一切依靠群众，从群众中来、到群众中去；领导要汇集、整理群众意见，再回到群众实践中检验。', sourceId: 'S13', locator: '第（30）条（二）' },
        { text: '从群众中来不等于照单全收，需将分散意见进行分析、集中，再指导实践、接受检验。', sourceId: 'S13', locator: '第（30）条（二）关于集中起来又坚持下去的领导方法；为原创归纳' },
        { text: '独立自主要求从本国实际出发、依靠自己的力量探索道路；同时要学习外国有益经验、争取外部帮助，尊重各国人民自主选择。', sourceId: 'S13', locator: '第（30）条（三）' },
      ],
      explanation: [
        '原创解释：群众路线既回答为了谁、依靠谁，也回答意见怎样转化为行动。若只有收集而没有分析、实践和反馈，就没有走完“来—去”的过程。',
        '原创解释：独立自主的重点是自主判断与立足自身，学习借鉴的重点是吸收有益经验。自主选择学什么、怎样用，恰能把两者结合，而不是以封闭代替独立。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：学生组织改进自习室。先听取不同使用者意见，分析后试行并收集反馈，体现群众路线的方法训练；借鉴其他学校方案但按本校条件自主调整，类比独立自主与学习借鉴的统一。校园情境不替代历史概念本身。' },
      relations: { relatedIds: ['mg-found-truth', 'mg-found-status'], notes: '三方面共同构成活的灵魂；用群众路线与独立自主的具体要求理解理论的持续指导价值。' },
      recall: [
        { id: 'mg-found-mass-independence-r1', kind: 'recall', question: '群众路线的基本要求是什么？“从群众中来、到群众中去”是否只是收集意见？', reference: ['一切为了群众、一切依靠群众，从群众中来、到群众中去；不只是收集，还要分析集中意见，回到群众实践中实行和检验，并继续完善。（S13，第30条第二方面）'], hints: ['先想目的和力量，再想领导方法。', '四个分句：为了、依靠、从中来、到中去。', '方法链补全：收集—分析集中—实践—检验完善。'], commonMisses: ['漏“一切为了群众”这一目的', '把群众路线等同于简单服从所有意见'] },
        { id: 'mg-found-mass-independence-r2', kind: 'explain', question: '为什么“独立自主就是不学习外国经验、不接受帮助”是误读？', reference: ['独立自主强调自主探索和主要依靠自身力量，不排斥学习有益经验、争取帮助；应立足本国条件自主判断并吸收，而不能照搬，也不能封闭。（S13，第30条第三方面）'], hints: ['把自主判断与拒绝交往分开。', '想一想“主要依靠自身”是否等于“绝不接受外部帮助”。', '结论须兼顾：立足自身、自主探索；学习借鉴、争取帮助。'], commonMisses: ['只讲开放而漏自主探索', '把借鉴写成照搬'] },
      ],
    },
    {
      id: 'mg-found-status', chapterId: 'ch-mg-1', sectionId: 'ch-mg-1-found-s3',
      title: '历史地位与科学评价：坚持、区分、发展',
      tags: ['历史地位', '第一次历史性飞跃', '科学评价'], prerequisiteIds: ['mg-found-definition', 'mg-found-mass-independence'],
      sourceRefs: [
        { sourceId: 'S12', locator: '第二部分毛泽东思想性质及“第一次历史性飞跃”段' },
        { sourceId: 'S13', locator: '第（27）条、第（31）条' },
      ],
      learnQuestion: '如何把握毛泽东思想的历史地位，并正确处理毛泽东个人的贡献、错误与科学思想体系的关系？',
      keyPoints: [
        { text: '2021年决议将毛泽东思想评价为马克思主义中国化的第一次历史性飞跃，强调其对中国革命和建设的指导意义。', sourceId: 'S12', locator: '第二部分关于毛泽东思想性质与历史性飞跃的段落' },
        { text: '1981年决议从毛泽东一生的整体作评价，肯定其历史功绩居首位、错误居第二位，同时明确指出其晚年严重错误。', sourceId: 'S13', locator: '第（27）条' },
        { text: '必须把毛泽东思想的科学体系同毛泽东晚年错误区别开来；既不能因错误全盘否定思想体系，也不能把其一切言论当作不可改变的答案。', sourceId: 'S13', locator: '第（31）条关于两种错误态度的论述' },
        { text: '坚持毛泽东思想需要运用其立场、观点和方法研究新情况、解决新问题，并在实践中继续发展。', sourceId: 'S13', locator: '第（31）条中后段' },
      ],
      explanation: [
        '原创解释：历史地位判断关注理论与实践的贡献；对错误作具体分析关注事实与责任。把科学思想体系和错误区分开，才能既保留正确成果，又真正吸取教训。',
        '原创解释：坚持不等于逐字套用旧结论。若忽略新条件、拒绝实践检验，反而偏离实事求是的方法；运用和发展与科学评价相互联系。',
      ],
      example: { kind: 'teaching', text: '原创教学情境：讨论中甲认为“有晚年错误，全部理论都应抛弃”，乙认为“既有历史贡献，每句话都永远正确”。请分别指出两人的推理跨越：前者把个人错误扩大为全盘否定，后者把贡献扩大为一切言论绝对正确。此为虚构辨析，不是历史人物原话。' },
      relations: { relatedIds: ['mg-found-definition', 'mg-found-truth', 'mg-found-development'], notes: '以科学内涵界定评价对象，以实事求是作评价方法，以在实践中发展作学习落点。' },
      recall: [
        { id: 'mg-found-status-r1', kind: 'recall', question: '2021年决议怎样概括毛泽东思想在马克思主义中国化进程中的地位？', reference: ['实现了马克思主义中国化的第一次历史性飞跃；其指导中国革命和建设的作用应结合具体实践理解。（S12，第二部分相关段落）'], hints: ['关键词是“历史性飞跃”。', '补出限定：马克思主义中国化、第一次。', '完整表达应有“第一次历史性飞跃”，不要把它写成唯一或最终成果。'], commonMisses: ['漏“第一次”', '扩大为中国化已经终结、以后无需发展'] },
        { id: 'mg-found-status-r2', kind: 'explain', question: '科学评价须避免哪两种相反的错误态度？正确做法是什么？', reference: ['避免因毛泽东晚年错误而全盘否定毛泽东思想，也避免将其一切言论绝对化并继续坚持错误。正确做法是区分科学思想体系与晚年错误，全面评价历史贡献与错误，在新实践中运用并发展正确思想。（S13，第27、31条）'], hints: ['一种是全部抛弃，另一种是全部照搬。', '中间关键动作：把科学思想体系与晚年错误区别开。', '组织：分别指出两种错误—作出区分—说明坚持并发展的实践要求。'], commonMisses: ['只批评一种错误', '把区分说成不承认错误', '只讲继承不讲实践发展'] },
      ],
    },
  ].map(function (item) { return Object.assign({}, meta, item); });
  const questions = [
    {
      id: 'q-mg-found-01', type: 'single', pointIds: ['mg-found-development'], goal: 'memory', difficulty: 1,
      stem: '依1981年决议，毛泽东思想经系统总结经验而走向成熟的重要阶段是（　）。',
      options: [
        { key: 'A', text: '土地革命战争后期和抗日战争时期', correct: true, why: '正确。第28条将这一时期的系统经验总结与走向成熟联系起来。' },
        { key: 'B', text: '只在中华人民共和国成立以后', correct: false, why: '错误。把成熟推迟到新中国成立后，忽略了决议记述的此前发展阶段。' },
        { key: 'C', text: '只要接受外国经验便自然成熟，无须中国实践', correct: false, why: '错误。缺少中国实践的探索和系统总结，背离结合实际的形成过程。' },
        { key: 'D', text: '成熟不存在发展过程，只是一次命名', correct: false, why: '错误。决议明确叙述了逐步发展、系统整理和成熟的过程。' },
      ],
      explain: '成熟来自对革命实践经验的系统总结，不能把命名或后续发展阶段替代为其成熟过程。', sourceRefs: refs('第（28）条'),
    },
    {
      id: 'q-mg-found-02', type: 'single', pointIds: ['mg-found-development'], goal: 'explain', difficulty: 2,
      stem: '关于毛泽东思想“成熟”与“发展”的关系，下列理解正确的是（　）。',
      options: [
        { key: 'A', text: '成熟后理论内容不再可能发展', correct: false, why: '错误。把成熟误解为封闭，与后续继续发展的记载不符。' },
        { key: 'B', text: '解放战争和新中国成立后的发展，否定其此前已经成熟', correct: false, why: '错误。继续发展与体系成熟并不矛盾。' },
        { key: 'C', text: '成熟后仍在解放战争和新中国成立后的实践中继续发展', correct: true, why: '正确。符合第28条对发展过程的叙述。' },
        { key: 'D', text: '理论只要成熟，就不必接受实践检验', correct: false, why: '错误。成熟不取消实践检验的要求。' },
      ],
      explain: '“成熟”是发展阶段的描述，不是拒绝新实践和新经验的理由。', sourceRefs: refs('第（28）条及第（31）条'),
    },
    {
      id: 'q-mg-found-03', type: 'single', pointIds: ['mg-found-definition'], goal: 'discriminate', difficulty: 2,
      stem: '下列关于毛泽东主要贡献与集体智慧关系的表述，正确的是（　）。',
      options: [
        { key: 'A', text: '既然以毛泽东命名，就不能说是集体智慧', correct: false, why: '错误。命名不排斥党的集体创造和其他领导人的贡献。' },
        { key: 'B', text: '主要贡献与集体智慧可以同时成立', correct: true, why: '正确。第28条同时肯定毛泽东主要贡献和党的集体智慧。' },
        { key: 'C', text: '集体智慧意味着无人作出主要贡献', correct: false, why: '错误。把共同创造与贡献无差别混为一谈。' },
        { key: 'D', text: '个人全部言论都属于科学思想体系', correct: false, why: '错误。第31条要求区分科学体系与晚年错误。' },
      ],
      explain: '要把“主要代表”的历史贡献与“集体智慧”的形成属性联系起来，不能相互否定。', sourceRefs: refs('第（28）条、第（31）条'),
    },
    {
      id: 'q-mg-found-04', type: 'multi', pointIds: ['mg-found-definition'], goal: 'memory', difficulty: 2,
      stem: '理解毛泽东思想的科学内涵，应把握的方面有（多选）。',
      options: [
        { key: 'A', text: '马克思列宁主义在中国的运用和发展', correct: true, why: '正确。说明理论的来源与发展关系。' },
        { key: 'B', text: '经实践检验的正确理论原则与经验总结', correct: true, why: '正确。实践检验和正确性是科学体系的重要限定。' },
        { key: 'C', text: '中国共产党集体智慧的结晶', correct: true, why: '正确。说明创造主体不只限于个人。' },
        { key: 'D', text: '只要出自毛泽东个人，不论对错都属于这一科学体系', correct: false, why: '错误。抹掉科学体系与个人错误的边界。' },
      ],
      explain: '答案ABC分别从理论关系、实践属性和创造主体概括；D违背科学评价要求。', sourceRefs: refs('第（28）条、第（31）条'),
    },
    {
      id: 'q-mg-found-05', type: 'single', pointIds: ['mg-found-content'], goal: 'memory', difficulty: 1,
      stem: '下列哪组内容属于1981年决议第29条列出的主要内容方面（　）？',
      options: [
        { key: 'A', text: '实事求是、群众路线、独立自主', correct: false, why: '错误。这组是活的灵魂三方面，不是第29条六方面的分类名称。' },
        { key: 'B', text: '只有新民主主义革命，不包括建设', correct: false, why: '错误。决议另列社会主义革命和社会主义建设等方面。' },
        { key: 'C', text: '只有军事，不包括思想文化和党的建设', correct: false, why: '错误。把体系缩减为军事，遗漏第29条第五、第六方面。' },
        { key: 'D', text: '政策和策略；思想政治工作和文化工作；党的建设', correct: true, why: '正确。分别对应第29条第四、第五、第六方面。' },
      ],
      explain: '主要内容讲领域，活的灵魂讲贯穿的立场、观点和方法；还须避免以一方面代替全部。', sourceRefs: refs('第（29）条、第（30）条总起段'),
    },
    {
      id: 'q-mg-found-06', type: 'multi', pointIds: ['mg-found-content'], goal: 'memory', difficulty: 2,
      stem: '以下属于1981年决议第29条六方面主要内容的有（多选）。',
      options: [
        { key: 'A', text: '社会主义革命和社会主义建设', correct: true, why: '正确。对应第二方面，不能只记革命而漏建设。' },
        { key: 'B', text: '革命军队的建设和军事战略', correct: true, why: '正确。对应第三方面。' },
        { key: 'C', text: '以独立自主替代六方面全部理论内容', correct: false, why: '错误。独立自主是活的灵魂之一，不能替代主要内容。' },
        { key: 'D', text: '党的建设', correct: true, why: '正确。对应第六方面。' },
      ],
      explain: '答案ABD。独立自主贯穿体系，但不能以一种方法替代体系的多方面理论展开。', sourceRefs: refs('第（29）条（二）（三）（六）；第（30）条'),
    },
    {
      id: 'q-mg-found-07', type: 'single', pointIds: ['mg-found-truth'], goal: 'transfer', difficulty: 2,
      stem: '原创教学情境：班级制定复习方案。哪种做法最符合实事求是的方法要求（　）？',
      options: [
        { key: 'A', text: '直接照搬别班时间表，不调查本班情况', correct: false, why: '错误。忽略具体条件差异。' },
        { key: 'B', text: '只凭组长感觉，不收集实际信息', correct: false, why: '错误。把个人感受等同于客观实际。' },
        { key: 'C', text: '调查本班情况，结合学习规律试行，再根据实践反馈调整', correct: true, why: '正确。把实际调查、理论运用和实践检验结合。' },
        { key: 'D', text: '调查后即认定方案永远正确，不再检验', correct: false, why: '错误。调查不能代替后续实践检验和修正。' },
      ],
      explain: '情境为原创方法练习。实事求是不等于照搬、凭感觉或只调查不检验。', sourceRefs: refs('第（30）条（一）'),
    },
    {
      id: 'q-mg-found-08', type: 'multi', pointIds: ['mg-found-truth', 'mg-found-mass-independence'], goal: 'memory', difficulty: 1,
      stem: '毛泽东思想活的灵魂包括（多选）。',
      options: [
        { key: 'A', text: '实事求是', correct: true, why: '正确。对应从实际出发、理论联系实际和实践检验。' },
        { key: 'B', text: '群众路线', correct: true, why: '正确。对应为了群众、依靠群众及从群众中来、到群众中去。' },
        { key: 'C', text: '照搬外国经验', correct: false, why: '错误。照搬忽视本国实际，与独立自主相违背。' },
        { key: 'D', text: '独立自主', correct: true, why: '正确。强调根据本国实际自主探索、立足自身力量。' },
      ],
      explain: '答案ABD。三方面是贯穿体系的立场、观点和方法，不是机械套用现成经验。', sourceRefs: refs('第（30）条总起及（一）至（三）'),
    },
    {
      id: 'q-mg-found-09', type: 'single', pointIds: ['mg-found-mass-independence'], goal: 'transfer', difficulty: 2,
      stem: '原创教学情境：学生组织收集自习室改进意见。下列哪一步体现“从群众中来、到群众中去”的完整方法（　）？',
      options: [
        { key: 'A', text: '不作分析，把互相矛盾的意见同时执行', correct: false, why: '错误。收集后还要分析集中，不能简单照单全收。' },
        { key: 'B', text: '只收集意见，收完即结束', correct: false, why: '错误。缺少回到实践中实行、检验的过程。' },
        { key: 'C', text: '替使用者决定一切，不听他们意见', correct: false, why: '错误。缺少从群众中来的环节。' },
        { key: 'D', text: '听取意见、分析集中、组织试行，并根据使用者的实践反馈完善', correct: true, why: '正确。贯通意见形成、实行和检验的循环。' },
      ],
      explain: '此为原创方法类比。群众路线既有目的和依靠力量，也有领导方法，不能简化为收集意见。', sourceRefs: refs('第（30）条（二）'),
    },
    {
      id: 'q-mg-found-10', type: 'single', pointIds: ['mg-found-mass-independence'], goal: 'discriminate', difficulty: 2,
      stem: '关于独立自主，下列理解正确的是（　）。',
      options: [
        { key: 'A', text: '从本国实际出发自主探索，同时学习有益经验、争取帮助', correct: true, why: '正确。自主探索与合理借鉴、争取帮助相统一。' },
        { key: 'B', text: '只要学习外国，就不可能独立自主', correct: false, why: '错误。把学习借鉴与自主判断错误对立。' },
        { key: 'C', text: '主要依靠自身力量意味着拒绝一切外部帮助', correct: false, why: '错误。把主要依靠歪曲为绝对排斥。' },
        { key: 'D', text: '不必考虑本国条件，完整复制他国道路', correct: false, why: '错误。否定根据本国实际探索的要求。' },
      ],
      explain: '独立自主反对照搬，也不等于封闭；关键是根据自身条件掌握自主判断和探索的主动。', sourceRefs: refs('第（30）条（三）'),
    },
    {
      id: 'q-mg-found-11', type: 'single', pointIds: ['mg-found-status'], goal: 'memory', difficulty: 1,
      stem: '2021年历史决议对毛泽东思想在马克思主义中国化进程中的地位作出的概括是（　）。',
      options: [
        { key: 'A', text: '它意味着此后无需再发展马克思主义', correct: false, why: '错误。把历史贡献误解为理论发展的终点。' },
        { key: 'B', text: '实现了马克思主义中国化的第一次历史性飞跃', correct: true, why: '正确。与第二部分相关评价相符。' },
        { key: 'C', text: '它只是一组个人随想，不构成理论成果', correct: false, why: '错误。否定其科学理论与经验总结的体系性质。' },
        { key: 'D', text: '它只有革命时期的意义，建设时期完全无关', correct: false, why: '错误。两份决议均讨论其在建设实践中的发展和作用。' },
      ],
      explain: '“第一次历史性飞跃”表明历史贡献，不表明马克思主义中国化进程已经结束。',
      sourceRefs: [{ sourceId: 'S12', locator: '第二部分关于毛泽东思想历史性飞跃的段落' }],
    },
    {
      id: 'q-mg-found-12', type: 'multi', pointIds: ['mg-found-status', 'mg-found-definition'], goal: 'discriminate', difficulty: 2,
      stem: '依1981年决议，对待毛泽东与毛泽东思想应采取的科学态度有（多选）。',
      options: [
        { key: 'A', text: '肯定历史贡献，同时如实分析晚年错误', correct: true, why: '正确。全面评价不能只见一面。' },
        { key: 'B', text: '区分科学思想体系与毛泽东晚年错误', correct: true, why: '正确。第31条明确作出这一区分。' },
        { key: 'C', text: '将毛泽东每一句话视为任何条件下都不变的答案', correct: false, why: '错误。把个人言论绝对化，背离实践检验和具体分析。' },
        { key: 'D', text: '运用其立场、观点和方法研究新情况，在实践中继续发展', correct: true, why: '正确。坚持与发展不能割裂。' },
      ],
      explain: '答案ABD。科学评价同时反对全盘否定和言论绝对化，落点是具体分析、继承和发展。', sourceRefs: refs('第（27）条、第（31）条'),
    },
  ].map(function (item) { return Object.assign({}, meta, { chapterId: 'ch-mg-1' }, item); });
  const shortanswers = [
    {
      id: 'sa-mg-found-01', type: 'short-answer', chapterId: 'ch-mg-1',
      pointIds: ['mg-found-truth', 'mg-found-mass-independence'], goal: 'explain', difficulty: 2,
      stem: '简述毛泽东思想活的灵魂的三个基本方面，并各说明一项实践要求。',
      trainingPoints: ['三方面完整', '从实际出发与实践检验', '目的、依靠力量与群众方法', '自主探索与学习借鉴相统一'],
      reference: [
        '三个基本方面为实事求是、群众路线、独立自主。',
        '实事求是：调查了解实际，把理论同具体问题结合，让实践检验和修正认识。',
        '群众路线：一切为了群众、一切依靠群众，从群众中来、到群众中去；分析集中群众意见，回到实践中实行与检验。',
        '独立自主：从本国实际出发、立足自身力量探索道路，同时吸收有益经验、争取外部帮助，避免照搬和封闭。',
        '以上为项目原创组织方式，允许符合原理的不同表述；不是官方评分标准。',
      ],
      commonMisses: ['只列三项而没有实践要求', '群众路线只答收集意见', '独立自主等同于拒绝帮助'],
      sourceRefs: refs('第（30）条总起及（一）至（三）'),
    },
    {
      id: 'sa-mg-found-02', type: 'discriminate', chapterId: 'ch-mg-1',
      pointIds: ['mg-found-definition', 'mg-found-status'], goal: 'discriminate', difficulty: 2,
      stem: '辨析：“毛泽东晚年有严重错误，因此毛泽东思想的全部内容都不再有指导意义；若要坚持毛泽东思想，就必须接受毛泽东所有言论。”',
      trainingPoints: ['指出两端推论均错误', '个人与科学思想体系的区分', '历史贡献与错误的全面评价', '在新实践中运用和发展'],
      reference: [
        '两种推论都不成立：前者由个人晚年错误推到全盘否定，后者由坚持科学体系推到个人言论绝对化。',
        '毛泽东思想包含经实践检验的正确理论原则和经验总结，是党的集体智慧，不能等同于毛泽东个人全部言论。',
        '应如实肯定毛泽东的主要历史贡献，也明确分析其晚年严重错误，把科学思想体系与错误区分开。',
        '坚持毛泽东思想要运用其立场、观点和方法研究新情况、解决新问题，在实践中继续发展，而非照搬所有旧结论。',
        '本参考为原创辨析训练要点，不是官方阅卷标准。',
      ],
      commonMisses: ['只纠正一个推论', '把区分误写为否认晚年错误', '只列历史地位而未回应两端推理错误'],
      sourceRefs: refs('第（27）条、第（28）条、第（31）条'),
    },
  ].map(function (item) { return Object.assign({}, meta, item); });
  const contrasts = [Object.assign({}, meta, {
    id: 'ct-mg-found-01', chapterId: 'ch-mg-1',
    pointIds: ['mg-found-content', 'mg-found-truth', 'mg-found-mass-independence'],
    title: '主要内容与活的灵魂：领域和贯穿方法',
    concepts: ['主要内容', '活的灵魂'],
    dimensions: [
      { name: '观察层次', values: { '主要内容': '理论对革命和建设等多领域问题的展开', '活的灵魂': '贯穿各组成部分的立场、观点和方法' } },
      { name: '本单元据原文列举', values: { '主要内容': '新民主主义革命；社会主义革命和建设；军队建设和军事战略；政策和策略；思想政治与文化工作；党的建设', '活的灵魂': '实事求是、群众路线、独立自主' } },
      { name: '原文定位', values: { '主要内容': '1981年决议第29条六方面', '活的灵魂': '1981年决议第30条总起及三方面' } },
      { name: '常见误读', values: { '主要内容': '只剩新民主主义革命理论，或把三项方法当全部内容', '活的灵魂': '误当成另一组互不相干的具体领域，或用三大法宝替换' } },
    ],
    practice: {
      question: '判断并说明理由：“独立自主属于活的灵魂，所以可以用它替代军队建设、党的建设等主要内容。”',
      reference: ['错误。独立自主是贯穿体系的立场、观点和方法之一；军事和党的建设等是不同领域的理论内容。方法与领域有关联，但不能互换清单或相互替代。（S13，第29—30条）'],
    },
    sourceRefs: refs('第（29）条、第（30）条'),
  })];
  const structures = [Object.assign({}, meta, {
    id: 'st-mg-found-01', chapterId: 'ch-mg-1', kind: 'outline', title: '毛泽东思想基础框架重建',
    pointIds: points.map(function (item) { return item.id; }),
    instruction: '先独立补全，再查看参考。这是项目学习框架，不是教材原节目录，也不要求把理论发展排成机械时间表。',
    blanks: [
      { id: 'st-mg-found-01-b1', cue: '成熟阶段：土地革命战争后期和＿＿＿＿时期', answer: '抗日战争', alternates: ['抗战'] },
      { id: 'st-mg-found-01-b2', cue: '创造主体：毛泽东思想是中国共产党＿＿＿＿的结晶', answer: '集体智慧', alternates: [] },
      { id: 'st-mg-found-01-b3', cue: '主要内容六方面中的第二方面：社会主义革命和＿＿＿＿', answer: '社会主义建设', alternates: [] },
      { id: 'st-mg-found-01-b4', cue: '活的灵魂：实事求是、＿＿＿＿、独立自主', answer: '群众路线', alternates: [] },
      { id: 'st-mg-found-01-b5', cue: '历史地位：马克思主义中国化的＿＿＿＿历史性飞跃', answer: '第一次', alternates: [] },
      { id: 'st-mg-found-01-b6', cue: '科学评价：把毛泽东思想的科学体系与毛泽东＿＿＿＿区别开来', answer: '晚年错误', alternates: ['晚年的错误'] },
    ],
    reference: [
      '依次为：抗日战争；集体智慧；社会主义建设；群众路线；第一次；晚年错误。',
      '项目框架：实践中的形成发展—科学内涵—主要内容—贯穿方法—历史地位—科学评价与继续发展。',
      '回看自己的答案，重点检查成熟是否等于终止、集体智慧是否排除主要贡献、科学体系是否等于个人所有言论。',
    ],
    sourceRefs: [
      { sourceId: 'S13', locator: '第（28）—（31）条' },
      { sourceId: 'S12', locator: '第二部分毛泽东思想历史地位段' },
    ],
  })];
  const materials = [Object.assign({}, meta, {
    id: 'mat-mg-found-01', chapterId: 'ch-mg-1',
    pointIds: ['mg-found-truth', 'mg-found-mass-independence'], difficulty: 2,
    title: '原创材料训练：一份自习室方案如何形成',
    material: {
      kind: 'teaching',
      text: '原创虚构教学情境，非历史材料、非政策案例：某校学生组织想改进自习室安排。甲建议把外校方案原样照搬，乙认为只听组长意见即可。小组最终先调查不同使用者的时间需求，把分散意见分析集中，结合本校空间条件提出试行方案；同时参考外校经验，但自主取舍。试行后，他们再听取使用者反馈并调整安排。',
    },
    questions: [
      {
        id: 'mat-mg-found-01-q1', prompt: '从材料中分别找出体现实事求是、群众路线与独立自主的方法环节，并说明联系。',
        guided: {
          stepEvidence: '圈出调查本校情况、分析集中意见、参考外校但自主取舍、试行反馈四处证据。',
          stepTheory: '选择实事求是、群众路线、独立自主；概念根据S13第30条，而不是把校园情境当作历史证据。',
          stepLink: '调查与试行反馈连接实际和实践检验；集中意见再回到使用者实践体现来与去；自主取舍连接立足自身和学习借鉴。',
          stepCompose: '按“具体材料环节—对应概念—说明理由”各写一句，再说明三方面能够在同一实践中相互联系。',
        },
        reference: [
          '调查本校条件并通过试行反馈调整，体现从实际出发和实践检验，联系实事求是。',
          '听取使用者意见、分析集中、再实行并反馈，体现从群众中来、到群众中去的领导方法。',
          '学习外校经验但按本校条件自主取舍，说明独立自主与有益借鉴可以统一。',
          '甲忽视条件差别，乙缺少对使用者意见的了解；三方面相互联系，不能把某个词机械对应成唯一标签。参考为原创方法训练，不是官方评分标准。',
        ],
        commonIssues: ['只背概念不找证据', '把听取意见等同于照单全收', '把独立自主写成禁止借鉴', '把虚构校园例子写成真实历史事件'],
      },
    ],
    independent: {
      prompt: '撤去提示：请自编一个不含真实个人信息的校园学习情境，分别说明照搬、只凭个人感觉、拒绝所有借鉴有什么问题，并提出完整改进过程。',
      note: '来源核对状态和日期沿用历史记录，不表示本次核读或转载授权。独立作答后按“实际依据—意见集中—自主选择—实践检验”自评；例子须标明原创虚构，不要求调查或记录真实学习数据。',
    },
    sourceRefs: refs('第（30）条（一）至（三）；理论依据，材料本身为原创虚构'),
  })];
  const additions = [
    ['POLITICS_SOURCES', sources], ['POLITICS_POINTS_MAODANG', points],
    ['POLITICS_QUESTIONS_MAODANG', questions], ['POLITICS_SHORTANSWERS', shortanswers],
    ['POLITICS_CONTRASTS', contrasts], ['POLITICS_STRUCTURES', structures],
    ['POLITICS_MATERIALS', materials],
  ];
  // 写入前检查全部新增顶层ID，避免依赖不全或ID冲突时只写入一部分。
  const seen = new Set();
  additions.forEach(function (entry) {
    window[entry[0]].forEach(function (item) {
      if (item && item.id) seen.add(item.id);
    });
  });
  additions.forEach(function (entry) {
    entry[1].forEach(function (item) {
      if (seen.has(item.id)) throw new Error('毛概基础单元ID重复：' + item.id);
      seen.add(item.id);
    });
  });
  additions.forEach(function (entry) { window[entry[0]].push.apply(window[entry[0]], entry[1]); });
  Object.assign(chapter, {
    status: 'ready', version: 'v1.1.0', teacherReview: null, examFit: 'general',
    sections: [
      { id: 'ch-mg-1-found-s1', title: '项目学习单元一 形成与发展', kind: 'project-unit' },
      { id: 'ch-mg-1-found-s2', title: '项目学习单元二 主要内容与活的灵魂', kind: 'project-unit' },
      { id: 'ch-mg-1-found-s3', title: '项目学习单元三 历史地位与科学评价', kind: 'project-unit' },
    ],
  });
})();
