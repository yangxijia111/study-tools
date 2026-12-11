'use strict';
// 考试配置：只登记已经正式核验的事实，未核验字段保持 null，不用往年规则自动填充下一年。
window.POLITICS_EXAM_CONFIG = {
  region: '广东省',
  examType: '普通高等学校专升本（专插本）统一考试',
  subject: '政治理论',
  // 目标年份：内容为通用学习内容；当年正式范围未核验前，考试适用状态均为 year-pending。
  targetYear: null,
  verifiedFacts: [
    {
      year: 2026,
      sourceId: 'S8',
      facts: '2026年政治理论为公共课之一；公共课每科考试时长120分钟、卷面满分100分。',
      verifiedOn: '2026-10-24',
    },
  ],
  // 以下字段在取得当年《专业目录及考试要求》原文前保持 null（待核验），界面上须如实显示"待核验"。
  pendingItems: [
    { key: '指定教材版本', value: null, note: '需当年《专业目录及考试要求》确认；本模块课程结构参考高教社2023年版公开目录，不等于指定版本。' },
    { key: '题型与分值结构', value: null, note: '未取得可核对的当年正式题型分值表，不以网络转录为准。' },
    { key: '时政考察时间窗', value: null, note: '需当年正式要求确认。' },
    { key: '2027年及以后考试要求', value: null, note: '截至2026-10-25未检索到可核验的2027年正式文件。' },
  ],
  contentApplicability: {
    // 本模块两章内容的考试适用状态：通用学习参考（通用学习参考 / year-pending / confirmed / not-applicable）。
    state: 'general',
    statement: '本模块当前内容为通用学习参考：考点依据权威原文（毛泽东著作、党的二十大报告、习近平总书记重要讲话）编写，可用于课程学习；是否覆盖某一年广东专升本的正式考试范围，需以当年正式发布的《专业目录及考试要求》为据，尚未核验。',
  },
};
