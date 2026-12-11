'use strict';
// 结构重建练习（每章 1 组）。必须能从记忆完成，并有依据和可核对反馈。
// kind：order 阶段排序 / outline 框架补全 / relations 补关系。
window.POLITICS_STRUCTURES = [
  {
    id: 'st-mg-01', chapterId: 'ch-mg-2', kind: 'order', title: '新民主主义革命理论框架重建',
    pointIds: ['mg-pt-guoqing', 'mg-pt-shidai', 'mg-pt-zongluxian', 'mg-pt-gangling', 'mg-pt-daolu', 'mg-pt-fabao'],
    instruction: '先不看书，按理论自身的逻辑顺序排列以下六个环节，并把每个环节对应的关键词拖放（或键盘选择）到位。',
    items: [
      { id: 'st-mg-01-a', label: '认清国情：半殖民地半封建社会与两对主要矛盾', order: 1 },
      { id: 'st-mg-01-b', label: '时代判断：十月革命与五四运动后进入新民主主义革命范畴', order: 2 },
      { id: 'st-mg-01-c', label: '学习概述（自写，非原文）：总路线按领导、人民大众、反帝反封建及反官僚资本、革命性质四栏整理', order: 3 },
      { id: 'st-mg-01-d', label: '基本纲领：各革命阶级联合专政＋节制资本与平均地权＋民族的科学的大众的文化', order: 4 },
      { id: 'st-mg-01-e', label: '革命道路：农村包围城市、武装夺取政权（土地革命、武装斗争、根据地三者结合）', order: 5 },
      { id: 'st-mg-01-f', label: '基本经验：统一战线、武装斗争、党的建设三大法宝', order: 6 },
    ],
    reference: [
      '正确顺序：国情→时代→总路线→纲领→道路→法宝。',
      '逻辑链：国情决定矛盾与对象动力（是什么社会）→时代决定革命性质归属（新在何处）→总路线凝练对象、动力、领导与性质→纲领规定政治经济文化蓝图→道路解决怎么走→法宝总结靠什么赢。',
      '常见错位：把"道路"排在"纲领"之前（道路是 1927—1930 年代探索成果，纲领是 1940 年系统表述，但理论叙述以总路线→纲领→道路→法宝为通行顺序——按教材结构记忆即可）。',
    ],
    sourceNature: 'original', sourceRefs: [{ sourceId: 'S9', locator: '毛概2023年版第二章三节结构；S1、S2、S3、S4' }], version: 'v1.0.0', status: 'published',
  },
  {
    id: 'st-xg-01', chapterId: 'ch-xg-2', kind: 'outline', title: '中国式现代化理论框架补全',
    pointIds: ['xg-pt-dingyi', 'xg-pt-tese', 'xg-pt-benzhi', 'xg-pt-yuanze'],
    instruction: '先不看书，在框架的空位处填入正确内容（每空一个短语或句子）。',
    blanks: [
      { id: 'st-xg-01-b1', cue: '中心任务：以＿＿＿＿全面推进中华民族伟大复兴', answer: '中国式现代化', alternates: [] },
      { id: 'st-xg-01-b2', cue: '定义：中国式现代化，是中国共产党领导的＿＿＿＿现代化，既有各国现代化的共同特征，更有基于自己国情的＿＿＿＿', answer: '社会主义；中国特色', alternates: [] },
      { id: 'st-xg-01-b3', cue: '五个特色之一（人口）：是＿＿＿＿巨大的现代化', answer: '人口规模', alternates: [] },
      { id: 'st-xg-01-b4', cue: '五个特色之二（分配）：是全体人民＿＿＿＿的现代化', answer: '共同富裕', alternates: [] },
      { id: 'st-xg-01-b5', cue: '五个特色之三（文明）：是物质文明和＿＿＿＿相协调的现代化', answer: '精神文明', alternates: [] },
      { id: 'st-xg-01-b6', cue: '五个特色之四（生态）：是人与自然＿＿＿＿的现代化', answer: '和谐共生', alternates: [] },
      { id: 'st-xg-01-b7', cue: '五个特色之五（道路）：是走＿＿＿＿道路的现代化', answer: '和平发展', alternates: [] },
      { id: 'st-xg-01-b8', cue: '本质要求第一项：坚持＿＿＿＿领导', answer: '中国共产党', alternates: [] },
      { id: 'st-xg-01-b9', cue: '本质要求末项：创造＿＿＿＿新形态', answer: '人类文明', alternates: [] },
      { id: 'st-xg-01-b10', cue: '战略安排第二步：从2035年到本世纪中叶把我国建成富强民主文明和谐＿＿＿＿的社会主义现代化强国', answer: '美丽', alternates: [] },
    ],
    reference: [
      '答案即各空 answer 字段；核对时注意限定词的完整（如"全体人民""走"）。',
      '框架记忆：中心任务（总起）→定义（是什么）→五个特色（什么样的）→本质要求（必须做到什么）→重大原则与战略安排（怎么干、何时达成）。',
      '常见错误：第 2 空漏"社会主义"；第 8 空写成"党的"而漏"中国"；第 10 空漏"美丽"。',
    ],
    sourceNature: 'original', sourceRefs: [{ sourceId: 'S5', locator: '报告第三部分' }], version: 'v1.0.0', status: 'published',
  },
];
