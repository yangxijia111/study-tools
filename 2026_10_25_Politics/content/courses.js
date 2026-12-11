'use strict';
// 课程与章节目录。status：ready 已制作可学习 / pending 待制作（目录中显示但不生成学习页）。
// 章节名与顺序依据高教社公开教材目录（来源 S9、S10），只核验结构；学习内容本身的依据见各考点来源。
window.POLITICS_COURSES = [
  {
    id: 'maodang',
    name: '毛泽东思想和中国特色社会主义理论体系概论',
    shortName: '毛概',
    textbookSourceId: 'S9',
    chapters: [
      { id: 'ch-mg-0', title: '导论 马克思主义中国化时代化的历史进程与理论成果', status: 'pending' },
      { id: 'ch-mg-1', title: '第一章 毛泽东思想及其历史地位', status: 'pending' },
      {
        id: 'ch-mg-2', title: '第二章 新民主主义革命理论', status: 'ready',
        sections: [
          { id: 'ch-mg-2-s1', title: '第一节 新民主主义革命理论形成的依据' },
          { id: 'ch-mg-2-s2', title: '第二节 新民主主义革命的总路线和基本纲领' },
          { id: 'ch-mg-2-s3', title: '第三节 新民主主义革命的道路和基本经验' },
        ],
      },
      { id: 'ch-mg-3', title: '第三章 社会主义改造理论', status: 'pending' },
      { id: 'ch-mg-4', title: '第四章 社会主义建设道路初步探索的理论成果', status: 'pending' },
      { id: 'ch-mg-5', title: '第五章 中国特色社会主义理论体系的形成发展', status: 'pending' },
      { id: 'ch-mg-6', title: '第六章 邓小平理论', status: 'pending' },
      { id: 'ch-mg-7', title: '第七章 "三个代表"重要思想', status: 'pending' },
      { id: 'ch-mg-8', title: '第八章 科学发展观', status: 'pending' },
      { id: 'ch-mg-9', title: '结束语 不断谱写马克思主义中国化时代化新篇章', status: 'pending' },
    ],
  },
  {
    id: 'xigai',
    name: '习近平新时代中国特色社会主义思想概论',
    shortName: '习概',
    textbookSourceId: 'S10',
    chapters: [
      { id: 'ch-xg-0', title: '导论', status: 'pending' },
      { id: 'ch-xg-1', title: '第一章 新时代坚持和发展中国特色社会主义', status: 'pending' },
      {
        id: 'ch-xg-2', title: '第二章 以中国式现代化全面推进中华民族伟大复兴', status: 'ready',
        sections: [
          { id: 'ch-xg-2-s1', title: '第一节 中华民族近代以来最伟大的梦想' },
          { id: 'ch-xg-2-s2', title: '第二节 中国式现代化是强国建设、民族复兴的唯一正确道路' },
          { id: 'ch-xg-2-s3', title: '第三节 推进中国式现代化行稳致远' },
        ],
      },
      { id: 'ch-xg-3', title: '第三章 坚持党的全面领导', status: 'pending' },
      { id: 'ch-xg-4', title: '第四章 坚持以人民为中心', status: 'pending' },
      { id: 'ch-xg-5', title: '第五章 全面深化改革开放', status: 'pending' },
      { id: 'ch-xg-6', title: '第六章 推动高质量发展', status: 'pending' },
      { id: 'ch-xg-7', title: '第七章 社会主义现代化建设的教育、科技、人才战略', status: 'pending' },
      { id: 'ch-xg-8', title: '第八章 发展全过程人民民主', status: 'pending' },
      { id: 'ch-xg-9', title: '第九章 全面依法治国', status: 'pending' },
      { id: 'ch-xg-10', title: '第十章 建设社会主义文化强国', status: 'pending' },
      { id: 'ch-xg-11', title: '第十一章 以保障和改善民生为重点加强社会建设', status: 'pending' },
      { id: 'ch-xg-12', title: '第十二章 建设社会主义生态文明', status: 'pending' },
      { id: 'ch-xg-13', title: '第十三章 维护和塑造国家安全', status: 'pending' },
      { id: 'ch-xg-14', title: '第十四章 建设巩固国防和强大人民军队', status: 'pending' },
      { id: 'ch-xg-15', title: '第十五章 坚持"一国两制"和推进祖国完全统一', status: 'pending' },
      { id: 'ch-xg-16', title: '第十六章 中国特色大国外交和推动构建人类命运共同体', status: 'pending' },
      { id: 'ch-xg-17', title: '第十七章 全面从严治党', status: 'pending' },
      { id: 'ch-xg-18', title: '结语', status: 'pending' },
    ],
  },
];
