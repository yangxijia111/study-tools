// 公开版示例：本次为演示认义、拼写与复习流程新编写的基础词释义。
(() => {
  "use strict";
  const pairs = [
    ["apple", "苹果这种水果"], ["bread", "烘焙的面包"], ["rice", "米饭或稻米"], ["milk", "牛奶"],
    ["water", "水"], ["tea", "茶饮"], ["egg", "鸡蛋"], ["cheese", "奶酪"],
    ["salt", "食盐"], ["sugar", "糖"], ["bowl", "碗"], ["plate", "盘子"],
    ["cup", "杯子"], ["spoon", "勺子"], ["fork", "餐叉"], ["knife", "刀具"],
    ["table", "桌子"], ["chair", "椅子"], ["kitchen", "厨房"], ["meal", "一餐饭"],
    ["book", "书本"], ["page", "书页"], ["pen", "钢笔或签字笔"], ["pencil", "铅笔"],
    ["paper", "纸张"], ["desk", "书桌"], ["school", "学校"], ["class", "一节课"],
    ["teacher", "教师"], ["student", "学生"], ["question", "问题"], ["answer", "答案"],
    ["read", "阅读文字"], ["write", "书写文字"], ["learn", "学习知识"], ["study", "研读或学习"],
    ["listen", "注意听"], ["speak", "说话"], ["count", "数出数量"], ["draw", "画图"],
    ["sun", "太阳"], ["moon", "月亮"], ["star", "星星"], ["sky", "天空"],
    ["cloud", "云"], ["rain", "雨"], ["snow", "雪"], ["wind", "风"],
    ["tree", "树木"], ["leaf", "叶片"], ["flower", "花朵"], ["grass", "草"],
    ["river", "河流"], ["lake", "湖泊"], ["sea", "海洋"], ["hill", "小山"],
    ["stone", "石块"], ["sand", "沙子"], ["soil", "土壤"], ["seed", "种子"],
    ["cat", "猫"], ["dog", "狗"], ["bird", "鸟"], ["fish", "鱼"],
    ["horse", "马"], ["cow", "母牛或奶牛"], ["sheep", "绵羊"], ["goat", "山羊"],
    ["duck", "鸭子"], ["hen", "母鸡"], ["rabbit", "兔子"], ["mouse", "老鼠"],
    ["bear", "熊"], ["fox", "狐狸"], ["lion", "狮子"], ["tiger", "老虎"],
    ["wolf", "狼"], ["deer", "鹿"], ["bee", "蜜蜂"], ["ant", "蚂蚁"],
    ["red", "红色的"], ["blue", "蓝色的"], ["green", "绿色的"], ["yellow", "黄色的"],
    ["black", "黑色的"], ["white", "白色的"], ["big", "体积大的"], ["small", "体积小的"],
    ["long", "长度大的"], ["short", "长度小的"], ["hot", "温度高的"], ["cold", "温度低的"],
    ["new", "新的"], ["old", "旧的或年老的"], ["clean", "干净的"], ["dirty", "脏的"],
    ["fast", "速度快的"], ["slow", "速度慢的"], ["happy", "感到高兴的"], ["sad", "感到难过的"],
    ["walk", "步行"], ["run", "跑步"], ["jump", "跳跃"], ["sit", "坐下"],
    ["stand", "站立"], ["open", "打开"], ["close", "关上"], ["give", "给予"],
    ["take", "拿取"], ["bring", "带来"], ["help", "提供帮助"], ["wait", "等待"],
    ["start", "开始"], ["stop", "停止"], ["look", "看"], ["find", "找到"],
    ["make", "制作"], ["play", "玩耍"], ["sleep", "睡觉"], ["wake", "醒来"]
  ];
  const content = {
    meta: { title: "基础英语示例词库（120词）", count: pairs.length, pageCount: 1, importVersion: 1,
      idPrefix: "sample-exam-", isExample: true,
      source: "2026-12-11 为公开演示新编写的基础词释义；未摘录词表或词典。",
      notes: "仅供功能演示，不是考纲、考试词表或完整词典；未提供音标。" },
    words: pairs.map(([en, zh], index) => ({ id: "sample-exam-" + String(index + 1).padStart(4, "0"),
      number: index + 1, page: 1, en, ipa: "", pos: "", zh, answers: [en], sourceText: "公开版自写示例" }))
  };
  if (typeof module !== "undefined" && module.exports) module.exports = content;
  else globalThis.WORDWILD_EXAM_CONTENT = content;
})();
