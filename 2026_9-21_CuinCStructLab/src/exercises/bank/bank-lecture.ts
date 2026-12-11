import type { Exercise } from '../types';

/** 根据课堂主题新编的练习，保留原题库与作答记录的 ID。 */
export const LECTURE_BANK: Exercise[] = [
  { id: 'ch01-q81', chapter: 1, knowledgePoint: '10.08 数据结构三要素', difficulty: 1, type: 'single', question: '线性表采用顺序存储或链式存储，主要改变的是哪一方面？', options: [{ id: 'A', text: '逻辑上的一对一关系' }, { id: 'B', text: '存储结构' }, { id: 'C', text: '数据元素的含义' }, { id: 'D', text: '线性表是否有限' }], answer: { type: 'single', value: 'B' }, explanation: '逻辑结构保持线性关系，具体存储可以连续，也可以通过指针连接。', tags: ['课堂笔记', '10.08', '逻辑结构', '存储结构'], errorCategory: 'concept' },
  { id: 'ch01-q82', chapter: 1, knowledgePoint: '10.09 辅助空间', difficulty: 2, type: 'judge', question: '递归 sum(n)=n+sum(n−1)，每层只使用常量个局部变量，因此辅助空间为 O(1)。', answer: { type: 'judge', value: false }, explanation: '最多同时保存约 n 层调用栈，辅助空间为 O(n)。', tags: ['课堂笔记', '10.09', '递归', '空间复杂度'], errorCategory: 'complexity' },
  { id: 'ch02-q81', chapter: 2, knowledgePoint: '10.10 插入移动次数', difficulty: 1, type: 'fill', question: '长度 n=6 的顺序表在第 i=3 位插入，C 下标 pos=2。需要移动多少个原元素？', answer: { type: 'text', value: ['4', '4个'] }, explanation: '移动 n−i+1=6−3+1=4 个，从原下标 5 开始向右复制，直到原下标 2。', tags: ['课堂笔记', '10.10', '位序', '搬移'], errorCategory: 'boundary' },
  { id: 'ch02-q82', chapter: 2, knowledgePoint: '10.10 删除平均移动次数', difficulty: 2, type: 'fill', question: '长度 n=7，所有合法删除位置等概率。平均移动几个元素？', answer: { type: 'text', value: ['3', '3个'] }, explanation: '平均移动 (n−1)/2=3。各位置分别移动 6、5、4、3、2、1、0 个。', tags: ['课堂笔记', '10.10', '平均移动次数'], errorCategory: 'complexity' },
  { id: 'ch03-q81', chapter: 3, knowledgePoint: '10.13 插入接线顺序', difficulty: 2, type: 'single', question: 'p.next 原来指向 B。在执行 s.next=p.next 后、p.next=s 前，哪条描述正确？', options: [{ id: 'A', text: 'p.next 与 s.next 都指向 B' }, { id: 'B', text: 'p.next 已指向 s' }, { id: 'C', text: 'B 已被释放' }, { id: 'D', text: 's.next 指向 s' }], answer: { type: 'single', value: 'A' }, explanation: '第一条赋值只写 s.next；旧的 p→B 连线保留到第二条赋值。', tags: ['课堂笔记', '10.13', '指针', '中间状态'], errorCategory: 'pointer' },
  { id: 'ch03-q82', chapter: 3, knowledgePoint: '10.13 脱链与释放', difficulty: 2, type: 'judge', question: 'q=p.next；p.next=q.next 执行完后，q 已脱链但尚未释放，局部指针 q 仍保存目标结点地址。', answer: { type: 'judge', value: true }, explanation: '修改前驱 next 只改变连接；free(q) 才归还目标结点的内存。', tags: ['课堂笔记', '10.13', '脱链', 'free'], errorCategory: 'memory' },
  { id: 'ch04-q81', chapter: 4, knowledgePoint: '10.14 双链表尾结点删除', difficulty: 2, type: 'single', question: '双链表删除尾结点 q 时，哪一步应因 q.next==NULL 而跳过？', options: [{ id: 'A', text: '前驱的 next 改为 NULL' }, { id: 'B', text: 'q.next.prior=q.prior' }, { id: 'C', text: 'free(q)' }, { id: 'D', text: '保存 q 的地址' }], answer: { type: 'single', value: 'B' }, explanation: '不能访问 NULL 的 prior。仍应修改前驱的 next 并在最后释放 q。', tags: ['课堂笔记', '10.14', 'NULL', '双链表'], errorCategory: 'boundary' },
  { id: 'ch05-q81', chapter: 5, knowledgePoint: '10.15 合法出栈次序', difficulty: 2, type: 'fill', question: '互异元素 1、2、3 按此顺序入栈，允许入栈和出栈交错，共有多少种合法出栈次序？', answer: { type: 'text', value: ['5', '5种'] }, explanation: 'Catalan 数 C(6,3)/4=5，不能出 3、1、2，因为 3 先出后 2 挡在 1 上面。', tags: ['课堂笔记', '10.15', '栈', 'Catalan'], errorCategory: 'concept' },
  { id: 'ch05-q82', chapter: 5, knowledgePoint: '10.16 top 指向下一空槽', difficulty: 1, type: 'single', question: 'top 指向下一空槽且初值 0，正确的出栈核心顺序是？', options: [{ id: 'A', text: '读取 data[top]，再 top++' }, { id: 'B', text: '先 --top，再读取 data[top]' }, { id: 'C', text: '先 ++top，再读取 data[top]' }, { id: 'D', text: 'top 始终不变' }], answer: { type: 'single', value: 'B' }, explanation: '先判空；top 当前是空槽，必须先回退到最后一个有效元素。', tags: ['课堂笔记', '10.16', 'top', '栈顶约定'], errorCategory: 'boundary' },
  { id: 'ch06-q81', chapter: 6, knowledgePoint: '10.16 循环队列回绕', difficulty: 2, type: 'fill', question: '留一空位的循环队列 m=5，front=3、rear=1，当前有几个有效元素？', answer: { type: 'text', value: ['3', '3个'] }, explanation: '(rear−front+m)%m=(1−3+5)%5=3，对应下标 3、4、0。', tags: ['课堂笔记', '10.16', '队列', '回绕'], errorCategory: 'boundary' },
  {
    id: 'ch06-q82', chapter: 6, knowledgePoint: '10.16 循环队列回绕', difficulty: 2, type: 'single',
    question: '循环队列的存储数组 length=7，下标从 0 开始，采用留一空位法。front 指向队头元素，rear 指向下一次入队的槽位，初始 front=1、rear=6。每次入队先检查 (rear+1)%length==front，队满则失败且状态不变；否则写入 data[rear]，再令 rear=(rear+1)%length。依次尝试两次入队，期间不出队。成功次数及最终状态是？',
    options: [
      { id: 'A', text: '成功 2 次，front=1，rear=1，有效元素 7 个' },
      { id: 'B', text: '成功 1 次，front=1，rear=0，有效元素 6 个' },
      { id: 'C', text: '成功 0 次，front=1，rear=6，有效元素 5 个' },
      { id: 'D', text: '成功 1 次，front=2，rear=0，有效元素 5 个' },
    ],
    answer: { type: 'single', value: 'B' },
    explanation: '初始有效元素数为 (6−1+7)%7=5，位于下标 1、2、3、4、5；rear=6 是下一次入队槽位。第一次检查 (6+1)%7=0，不等于 front=1，因此写入下标 6，再将 rear 回绕为 0，front 仍为 1，有效元素增至 6 个，达到留一空位法的上限。第二次检查 (0+1)%7=1，等于 front，队满而入队失败，数组和指针均保持不变。因此只成功 1 次，最终 front=1、rear=0、有效元素 6 个。',
    tags: ['项目自编', '10.16', '队列', '回绕', '队满'], errorCategory: 'boundary',
  },
  { id: 'ch07-q81', chapter: 7, knowledgePoint: '10.19 子串计数的前提', difficulty: 2, type: 'judge', question: '串 aaa 的不同内容的非空子串有 3×4/2=6 种。', answer: { type: 'judge', value: false }, explanation: '按起止位置有 6 个；不同内容只有 a、aa、aaa 三种。公式不能直接计算去重后的数量。', tags: ['课堂笔记', '10.19', '子串', '去重'], errorCategory: 'concept' },
  { id: 'ch07-q82', chapter: 7, knowledgePoint: '10.20 BF 的下标与位序', difficulty: 1, type: 'fill', question: '在 acababca 中匹配 abc，首次出现的 C 下标是几？', answer: { type: 'text', value: ['4'] }, explanation: '下标 4 对应第 5 位。每次失配把本趟起点后移一位。', tags: ['课堂笔记', '10.20', 'BF', '位序'], errorCategory: 'boundary' },
  { id: 'ch07-q83', chapter: 7, knowledgePoint: '10.20 二维数组行优先', difficulty: 2, type: 'fill', question: 'C 数组 int a[4][5] 按行优先，每元素 4 字节。a[2][3] 相对首地址偏移多少字节？', answer: { type: 'text', value: ['52', '52字节'] }, explanation: '元素偏移 2×5+3=13，字节偏移 13×4=52；它是第 14 个元素。', tags: ['课堂笔记', '10.20', '数组地址', '行优先'], errorCategory: 'boundary' },
  { id: 'ch07-q84', chapter: 7, knowledgePoint: '10.21 三元组存储空间', difficulty: 2, type: 'fill', question: '100×90 稀疏矩阵有 9 个非零元。每个整数 2 字节，三元组加上行数、列数和非零元数表头，共需多少字节？', answer: { type: 'text', value: ['60', '60字节'] }, explanation: '(9×3+3)×2=60；不能漏掉 3 个整数的表头。', tags: ['课堂笔记', '10.21', '矩阵', '三元组'], errorCategory: 'memory' },
  { id: 'ch07-q85', chapter: 7, knowledgePoint: '10.22 Head 与 Tail', difficulty: 2, type: 'fill', question: 'A=(a,(b,c))，Tail(A) 是什么？', answer: { type: 'text', value: ['((b,c))', '((b，c))'] }, explanation: '剩下的唯一元素是子表 (b,c)，Tail 必须再保留外层表括号，因此是 ((b,c))。', tags: ['课堂笔记', '10.22', '广义表', 'Tail'], errorCategory: 'concept' },
  { id: 'ch08-q81', chapter: 8, knowledgePoint: '10.23 二叉树性质', difficulty: 2, type: 'fill', question: '非空二叉树有 12 个叶子、共 30 个结点，度为 1 的结点有几个？', answer: { type: 'text', value: ['7', '7个'] }, explanation: 'n₂=n₀−1=11，n₁=30−12−11=7；用 n₁+2n₂=29 条边再核验。', tags: ['课堂笔记', '10.23', '二叉树', '度'], errorCategory: 'concept' },
];
