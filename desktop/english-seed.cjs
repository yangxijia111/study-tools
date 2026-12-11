'use strict';
// 原创示例文章：新数据目录首次创建 english.json 时播种，彻底删除后不会复活。
// 沿用固定 ID，兼容既有删除记录；正文与标题独立编写，用于阅读和词卡功能演示。
module.exports = [
  {
    id: 'a_sample_kindergarten',
    title: 'A Notice Board for the Kindergarten（示例文章）',
    tags: ['示例', '原创'],
    text: [
      'On Friday, I helped prepare a notice board for a small kindergarten. The board stood beside the front door. It had space for a weekly menu, a bus timetable, and short messages from families. My job was to make every notice easy to read.',
      'I printed the headings in large letters and left a clear space between each message. A photograph of the town showed two towers beside the river. We placed it at the bottom of the board, below a map of the nearby streets. The picture helped visitors find the right bus stop.',
      'Before lunch, a parent asked where to leave a note about a missing blue coat. I added an empty pocket with a simple label. Later, another parent used the pocket to return a pair of gloves. A small change had given the board a useful new purpose.',
      'At the end of the day, I saved a copy of the layout in my notebook. Next week, a different volunteer would update the notices. Clear headings and a few written instructions would help that person begin without having to guess.',
    ].join('\n\n'),
  },
];
