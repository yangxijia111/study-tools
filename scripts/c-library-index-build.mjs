// 学习资料库全库编目：读取分学科 catalog.json，逐页生成专题索引 index.json。
// 用法：
//   node scripts/c-library-index-build.mjs                              # C 语言（默认，写 .study-tools-data/c-library/index.json）
//   node scripts/c-library-index-build.mjs --subject 数据结构 --catalog=... --out=...
// 逐页指令表 TABLE 是人工审读结果：页码 -> [主题, 类型] 或 [主题, 类型, 摘录]；
// 一页多个独立要点可拆条：[[主题, 类型], [主题, 类型, 摘录], [主题, 类型, 摘录, 备注], ...]；
// 第 4 元素「备注」用于标记疑似资料错误（照录来源并提示待复核，阅读器以 ⚠ 显示）；
// 'skip' 表示无实质正文（仅水印/页脚），'review' 表示需人工查看（疑似纯图示页）。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { inside } from './lib.mjs';

// ============================= C 语言 =============================
const C_TOPICS = {
  'main-entry': { label: 'main 函数与程序结构', group: '入门与环境' },
  'c-features': { label: '语言特点与起源', group: '入门与环境' },
  'chapter-guide': { label: '章节框架与学习指南', group: '入门与环境' },
  'comments': { label: '注释规范与常见写错', group: '入门与环境' },
  'build-flow': { label: '编译执行流程（编辑/编译/链接/运行）', group: '入门与环境' },
  'algorithm': { label: '算法特性与结构化程序设计', group: '入门与环境' },
  'dev-env': { label: 'Dev-C++ 环境与第一个程序', group: '入门与环境' },
  'warning-error': { label: '警告与错误的区别', group: '入门与环境' },
  'source-file': { label: '源程序与源文件的区别', group: '入门与环境' },
  'headers-main': { label: '头文件包含与 main 返回值', group: '入门与环境' },
  'data-types': { label: '数据类型与字节长度', group: '基础数据' },
  'int-literals': { label: '整型常量的进制与后缀', group: '基础数据' },
  'real-literals': { label: '实型常量的两种形式', group: '基础数据' },
  'char-ascii': { label: '字符常量、ASCII 与转义字符', group: '基础数据' },
  'string-literal': { label: '字符串常量与结束标志', group: '基础数据' },
  'complement': { label: '补码与负数存储', group: '基础数据' },
  'var-memory': { label: '变量存储原理与内存单元', group: '基础数据' },
  'int-vars': { label: '整型变量分类与取值范围', group: '基础数据' },
  'char-var': { label: '字符型数据与字符变量', group: '基础数据' },
  'char-overflow': { label: 'char 类型与变量溢出', group: '基础数据' },
  'float-data': { label: '浮点型数据与精度', group: '基础数据' },
  'const-var': { label: '常变量 const 与符号常量', group: '基础数据' },
  'identifiers': { label: '标识符与关键字', group: '基础数据' },
  'var-def': { label: '变量定义与随机初值', group: '基础数据' },
  'op-precedence': { label: '运算符优先级与 sizeof', group: '运算符与表达式' },
  'arith-ops': { label: '算术运算符与求余', group: '运算符与表达式' },
  'inc-dec': { label: '自增自减前置与后置', group: '运算符与表达式' },
  'type-convert': { label: '混合运算、整除陷阱与类型转换', group: '运算符与表达式' },
  'type-cast': { label: '强制类型转换', group: '运算符与表达式' },
  'math-expr': { label: '数学代数式转 C 表达式', group: '运算符与表达式' },
  'comma-expr': { label: '逗号表达式', group: '运算符与表达式' },
  'assign-expr': { label: '赋值表达式与复合赋值', group: '运算符与表达式' },
  'c-statements': { label: 'C 语句与复合语句', group: '语句与输入输出' },
  'printf': { label: 'printf 格式字符与输出宽度', group: '语句与输入输出' },
  'scanf': { label: 'scanf 输入格式与缓冲区', group: '语句与输入输出' },
  'putchar-getchar': { label: 'putchar 与 getchar', group: '语句与输入输出' },
  'relational': { label: '关系运算符与关系表达式', group: '流程控制' },
  'logical': { label: '逻辑运算符与短路求值', group: '流程控制' },
  'if-statement': { label: 'if 分支结构（单/双/多分支）', group: '流程控制' },
  'if-nesting': { label: 'if 嵌套与 else 配对', group: '流程控制' },
  'bitwise': { label: '按位运算符与移位', group: '流程控制' },
  'conditional': { label: '条件表达式 ?:', group: '流程控制' },
  'switch': { label: 'switch 语句与 case 穿透', group: '流程控制' },
  'while-loop': { label: 'while、do-while 与 goto 循环', group: '流程控制' },
  'for-loop': { label: 'for 循环与表达式省略', group: '流程控制' },
  'loop-compare': { label: '三种循环的比较与选择', group: '流程控制' },
  'loop-nesting': { label: '循环嵌套', group: '流程控制' },
  'break-continue': { label: 'break 与 continue', group: '流程控制' },
  'flowchart': { label: '流程图与 N-S 图', group: '流程控制' },
  'array-1d': { label: '一维数组定义、引用与初始化', group: '数组与字符串' },
  'array-address': { label: '数组名与首地址', group: '数组与字符串' },
  'array-algorithms': { label: '数组经典算法（打擂台/冒泡/逆序/复制）', group: '数组与字符串' },
  'array-2d': { label: '二维数组定义与初始化', group: '数组与字符串' },
  'array-2d-algo': { label: '二维数组算法（转置/对角线/最值）', group: '数组与字符串' },
  'char-array': { label: '字符数组与字符串存储', group: '数组与字符串' },
  'puts-gets': { label: 'puts 与 gets 的空格差异', group: '数组与字符串' },
  'string-funcs': { label: 'strcpy/strcat/strcmp/strlen', group: '数组与字符串' },
  'func-def': { label: '函数定义与调用', group: '函数' },
  'func-params': { label: '形参实参与传值调用', group: '函数' },
  'func-return': { label: '函数返回值与 return', group: '函数' },
  'func-declare': { label: '函数声明', group: '函数' },
  'func-nesting': { label: '函数嵌套调用', group: '函数' },
  'recursion': { label: '递归调用与终止条件', group: '函数' },
  'var-scope': { label: '变量作用域（局部/全局）', group: '函数' },
  'static-var': { label: 'static 静态局部变量', group: '函数' },
  'extern-var': { label: 'extern 与全局变量作用域扩展', group: '函数' },
  'pointer-def': { label: '指针定义、解引用与指针大小', group: '指针' },
  'wild-pointer': { label: '野指针', group: '指针' },
  'pointer-swap': { label: '指针作参数与两数交换', group: '指针' },
  'pointer-array': { label: '指针与一维数组', group: '指针' },
  'pointer-arith': { label: '指针运算与 *p++ 组合', group: '指针' },
  'array-as-arg': { label: '数组名作函数参数（地址传递）', group: '指针' },
  'array-2d-pointer': { label: '二维数组与普通指针', group: '指针' },
  'row-pointer': { label: '行指针（数组指针）', group: '指针' },
  'pointer-string': { label: '指针与字符串处理', group: '指针' },
  'func-pointer': { label: '函数指针', group: '指针' },
  'pointer-array2': { label: '指针数组与二级指针', group: '指针' },
  'struct-def': { label: '结构体定义、初始化与成员引用', group: '构造类型与预处理' },
  'struct-array': { label: '结构体数组', group: '构造类型与预处理' },
  'struct-pointer': { label: '结构体指针与 -> 运算符', group: '构造类型与预处理' },
  'union': { label: '共用体', group: '构造类型与预处理' },
  'enum': { label: '枚举类型', group: '构造类型与预处理' },
  'typedef': { label: 'typedef 类型别名', group: '构造类型与预处理' },
  'macro-define': { label: '宏定义与符号常量', group: '构造类型与预处理' },
  'exercise-sets': { label: '课后习题集与答案', group: '综合习题' },
};

// 内容完全相同的 PDF 只编目一次：别名 -> 正主文件名（对象哈希必须一致）。
const C_ALIASES = { '+9.15.pdf': '+9.12.pdf' };

// 指定摘录（首批 10 条人工确认 + 本次复核修订），逐字保留。
const C_OVERRIDES = {
  '+9.16.pdf': { 4: '66L 与66 数值大小完全一致，差异仅在内存占用和类型属性' },
  '+9.21.pdf': { 9: '例如char c = 512;算法是512-n*256（n=1,2,3,4···），直到差值在char 类型范围为止' },
  '+9.23.pdf': { 3: '“/”的两侧出现小数出结果才是小数，1/2 结果为0' },
  '+9.27.pdf': { 4: '再求a+=-90，等价a=a+(-90)，此时“=”右侧的a 不是10，而是-90，结果为a=-90+(-90)，为-180' },
  '+9.28.pdf': { 5: '如果输入没有加“a=”或者“,”或者“b=”其中的一项，是无法正确的给变量输入正确的值【常考，易错】' },
  '+10.5.pdf': { 7: '一定要注意else 总是与它前面最近的且未配对的if 进行配对，和代码的缩进问题没有任何关系' },
  '+10.7.pdf': { 4: "1.char ch = 'a'; 2.switch(ch) { 3. case 97:case 'b':printf(\"12\"); 4. case 'x':case 'z':printf(\"34\"); 5. default:printf(\"56\"); 6.} 输出结果：123456。" },
  '+10.10.pdf': {
    // e134 修复：拆条，各取支撑自身要点的摘录（break 例题 / continue 讲解）
    4: '输出结果：0 1 2 0 1 2 0 分析：此时一定要明确break 属于哪个循环，通过观察我们发现它属于第6 行代码循环的 内嵌语句。如果执行break 语句，它只能结束当前循环，而不是退出整个循环（就近原则）。',
  },
  '+10.15.pdf': { 4: '不难发现，n 个数会发生n-1 趟的比较，第x 趟会比较n-x 次' },
  '+10.22.pdf': { 7: '参数传递方式为：传值调用。传值调用是单向赋值，fun 里的a 和b 变化不会影响到main 函数的x 和y' },
  '+9.22.pdf': {
    // e042 修复：原摘录只取优先级表开头，不支持标题中的 sizeof；改为覆盖表头到 sizeof 行
    4: '优先级 运算符 含义 运算对象数量 结合方向 ( ) 圆括号 从左至右 1 [ ] 下标运算符 ——— -> 指向结构体成员运算符 . 结构体成员运算符 ! 逻辑非运算符 ~ 按位取反运算符 ++ 自增运算符 -- 自减运算符 1 单目运算符 从右至左 2 - 负号运算符 (类型) 强制类型转换运算符 * 指针运算符 & 取地址运算符 sizeof 长度运算符',
    // e043 修复：本页重点在 sizeof 运算符，摘录改取 sizeof 小节
    5: '1.sizeof 运算符（sizeof 也是关键字） 判断数据类型或者表达式长度的运算符，单位是字节，描述数据类型或表达式在内存所占字节的大小',
  },
  '10.27.pdf': { 3: '指针变量在定义时如果未初始化，其值是随机的，意味着指针变量指向了一个不确定的地址，若引用，结果是不可知的' },
};

const C_TABLE = {
  '复习计划.pdf': {},
  '+9.12.pdf': {
    1: ['main-entry', '例题'],
    2: [['main-entry', '讲解', '一个程序，就像一个“美图工程”为了让“图片更美”，可以把功能分工合作，如下图： 左图结构：一个程序由多个源文件组成'], ['source-file', '讲解', '源程序和源文件的区别 项目 概念层次 内容 文件表现 源程序 抽象 实现完整功能的全部代码 可能包含多个“.c”文件 源文件 具体 存放代码的单个文件 一个“.c”文件']],
    3: [['comments', '讲解', '注释（了解） 1.注释一般用于解释代码的含义。 ①注释的作用是帮助程序员阅读程序。 ②程序遇到注释直接跳过，不会编译'], ['comments', '讲解', '2.单行注释 “//”开头的为单行注释，编译器不会对后面的文字进行编译或检查。而是把注释当成空 格去操作，C 语言中，也不会对空格进行编译。']],
    4: ['comments', '易错点'], 5: ['build-flow', '讲解'],
    6: ['algorithm', '讲解'], 7: ['algorithm', '例题'],
  },
  '+9.14.pdf': {
    1: 'review', 2: ['chapter-guide', '讲解'], 3: ['c-features', '讲解'],
    4: ['dev-env', '讲解'], 5: ['dev-env', '讲解'], 6: ['dev-env', '讲解'],
    7: ['dev-env', '讲解'], 8: ['dev-env', '例题'], 9: ['dev-env', '例题'],
    // e016 修复：拆条——头文件包含一条、int main 含义一条，各取对应摘录
    10: [
      ['headers-main', '讲解', '2.#include<stdio.h>和#include"stdio.h"的区别 它们都是用来包含头文件的指令，但区别主要在于编译器搜索头文件的路径方式不同'],
      ['headers-main', '讲解', '3.int main( )的含义 ①main(．．．．．)．函数是程序的入口．．．．．．．．，在C 语言中，每个程序有且仅有一个主函数，名字为main( )。'],
    ],
    11: ['headers-main', '讲解'],
  },
  '+9.15.pdf': {}, // 别名，页状态继承 +9.12.pdf
  '+9.16.pdf': {
    1: ['chapter-guide', '讲解'], 2: ['data-types', '讲解'], 3: ['data-types', '讲解'],
    4: ['int-literals', '讲解'], 5: ['real-literals', '讲解'],
  },
  '+9.17.pdf': { 1: ['char-ascii', '讲解'], 2: ['char-ascii', '讲解'] },
  '+9.20.pdf': {
    1: ['char-ascii', '讲解'], 2: ['char-ascii', '讲解'], 3: ['char-ascii', '讲解'],
    4: ['string-literal', '讲解'], 6: ['macro-define', '讲解'],
  },
  '+9.21.pdf': {
    1: ['var-memory', '讲解'], 2: ['complement', '讲解'], 3: ['complement', '例题'],
    4: ['int-vars', '讲解'], 5: ['int-vars', '讲解'], 6: ['int-vars', '讲解'],
    7: ['char-var', '讲解'], 8: ['char-overflow', '讲解'],
    9: [
      ['char-overflow', '例题', '若一个很大的数赋值给变量c，如何算出变量c 的实际值呢？例如char c = 512;算法是512-n*256（n=1,2,3,4···），直到差值在char 类型范围为止。'],
      ['warning-error', '讲解', 'C 语言的两种提示（了解） 1.警告（Warning），其实变量溢出编译器就会有警告提示。在执行右图时，编译器提示 [Warning] overflow in implicit constant conversion [-Woverflow]（警告，隐式常量转换中溢出）'],
    ],
  },
  '+9.22.pdf': {
    1: [['identifiers', '讲解', '标识符（了解） 在编写C 语言代码时，需要遵循一定的规则，代码是由标识符、关键字、运算符、分隔 符、常量、注释符等组成的。 1.分隔符'], ['float-data', '讲解', '浮点型数据（了解） 包括float（单精度浮点型）、double（双精度浮点型）、long double（长双精度浮点型）。 float 一般占用4 个字节，double 一般占用8 个字节。']],
    2: [['var-def', '讲解', '定义变量（了解） 我们以int 类型为例：'], ['const-var', '讲解', '常变量const（了解） 本知识点在部分考试地区可能不涉及，请考生参考具体考纲。如果考纲有明确要求，建议 学习相关内容。']],
    3: ['var-def', '讲解'],
    4: ['op-precedence', '讲解'], 5: ['op-precedence', '讲解'],
    6: ['arith-ops', '讲解'],
    8: ['inc-dec', '讲解'], 9: ['inc-dec', '例题'],
  },
  '+9.23.pdf': {
    1: ['inc-dec', '例题'],
    2: [['op-precedence', '讲解', '相同优先级：按照运算符的结合方向处理，比如5+6-2，+和-的优先级均为4，我们就按 照“从左至右”的结合顺序进行结合，相当于（5+6）-2，可以理解为“值-2”。 2.不同类型数据的混合运算'], ['type-convert', '讲解', '2.不同类型数据的混合运算（了解） C 语言常有整型、浮点型、字符型的数据进行混合运算，我们总结以下3 大规律：']],
    3: [
      ['type-convert', '易错点', '例1： C 语言表达式30+2.5*3-1/2 的结果为什么不是37.0 而是37.5？其实原理很简单“/”的两侧出现小数出结果才是小数，1/2 结果为0'],
      ['type-cast', '讲解', '强制类型转换（理解） 在不同数据类型的运算中，数据可能会自动发生类型转换。有时候需要特定类型的数值，但又不改变其原始数据类型，这时可以通过强制类型转换来实现。一般形式为：(类型) (表达式)，运算符优先级为2。'],
    ],
    4: ['math-expr', '讲解'], 5: ['comma-expr', '讲解'],
    6: ['comma-expr', '易错点'], 7: ['comma-expr', '例题'],
  },
  '+9.27.pdf': {
    1: ['assign-expr', '讲解'], 2: ['assign-expr', '讲解'], 3: ['assign-expr', '易错点'],
    4: [
      ['assign-expr', '例题', '②再求a+=-90，等价a=a+(-90)，此时“=”右侧的a 不是10，而是-90，结果为a=-90+(-90)，为-180。'],
      ['exercise-sets', '例题', '1. 以下字符组合不是保留关键字的是（ ）。 A.Double B.struct C.static D.sizeof'],
    ],
    5: ['exercise-sets', '例题'], 6: ['exercise-sets', '例题'],
    7: ['exercise-sets', '例题'], 8: ['exercise-sets', '例题'],
    9: [['chapter-guide', '讲解', '第3 章顺序结构程序设计 知识框架 学习指南 本章是C 语言的必考篇章，常出现在基础题型中。'], ['c-statements', '讲解', 'C 语句（了解） 在第一章我们介绍了C 程序是由源程序文件组成，源程序文件包含了函数，而函数中 包含了可以执行的语句，这些语句完成相应的功能。']],
    10: ['c-statements', '讲解'],
    11: [['c-statements', '讲解', '①占位符：在需要语句但暂时没有实际操作时使用。 1.if (condition) 2. ; // 当条件为真时，不执行任何操作 3.else 4. printf("Condition '], ['printf', '讲解', '格式输出函数 1.格式控制字符串 printf 函数来源于stdio.h（标准输入输出头文件），其名称是由“print”（打印）和“format”（格 式）两个词的缩写组成的。']],
    12: ['printf', '讲解'], 13: ['printf', '讲解'],
  },
  '+9.28.pdf': {
    1: ['printf', '易错点'], 2: ['printf', '讲解'], 3: ['printf', '讲解'],
    4: ['scanf', '讲解'], 5: ['scanf', '易错点'], 6: ['scanf', '讲解'],
    7: ['scanf', '例题'], 8: ['scanf', '易错点'],
  },
  '+9.29.pdf': {
    1: ['putchar-getchar', '讲解'], 2: ['putchar-getchar', '讲解'],
    3: [['chapter-guide', '讲解', '第4 章选择结构程序设计 知识框架 学习指南 本章全是重点，难点是识别if 语句的范围（尤其是嵌套时的if 语句的范围）。'], ['relational', '讲解', '关系表达式（理解） 在现实生活中，我们面临许多选择，比如目前很多人在面对升学和就业的抉择。选择升学 意味着需要考虑是否达到了录取的分数线']],
    4: ['relational', '讲解'],
    5: [['relational', '易错点', '其他语言用true 和false 表示关系运算符的值，但是C 语言不能用true 和false 表示关系运算符的值【易错】。'], ['logical', '讲解', '逻辑表达式（理解） 1.优先级 逻辑运算符表 优先级 运算符 含义 结合对象 结合方向 2 ! 逻辑非运算符 单目运算符 从右至左 11 && 逻辑与运算符 双目运算符 从左至右 12 || 逻辑或运算符 双目运算符 从左至右']],
    6: ['logical', '讲解'], 7: ['logical', '讲解'], 8: ['logical', '讲解'],
    9: ['logical', '例题'], 10: ['logical', '易错点'], 11: ['logical', '例题'],
  },
  '+10.5.pdf': {
    1: ['if-statement', '讲解'], 2: ['if-statement', '例题'], 3: ['if-statement', '讲解'],
    4: ['if-statement', '讲解'], 5: ['if-statement', '讲解'], 6: ['if-nesting', '讲解'],
    7: ['if-nesting', '易错点'], 8: ['if-nesting', '例题'], 9: ['if-nesting', '例题'],
  },
  '+10.6.pdf': {
    1: ['if-statement', '例题'],
    2: [['if-statement', '例题', '当if(表达式)的表达式为1，我们就认为条件成立，什么时候为恒成立呢？ if(变量=逻辑值为1)为恒成立。 1. #include <stdio.h> 2. int main() { 3. int a = 0,b=2; 4. if(a=b) // 恒成立'], ['bitwise', '讲解', '按位运算（了解） 位运算符比一般的算术运算符速度要快，而且可以实现一些算术运算符不能实现的功能。']],
    3: ['bitwise', '讲解'], 4: ['bitwise', '讲解'], 5: ['bitwise', '讲解'],
    6: ['bitwise', '易错点'],
    7: ['conditional', '讲解'], 8: ['conditional', '讲解'],
  },
  '+10.7.pdf': {
    1: ['switch', '讲解'], 2: ['switch', '例题'], 3: ['switch', '讲解'],
    4: ['switch', '例题'], 5: ['switch', '例题'], 6: ['switch', '例题'],
    7: ['switch', '易错点'], 8: ['exercise-sets', '例题'], 9: ['exercise-sets', '例题'],
    10: ['exercise-sets', '例题'], 11: ['exercise-sets', '例题'], 12: ['exercise-sets', '例题'],
    13: ['exercise-sets', '例题'], 14: ['exercise-sets', '例题'], 15: ['exercise-sets', '例题'],
  },
  '+10.8.pdf': {
    1: ['exercise-sets', '例题'],
    2: [['chapter-guide', '讲解', '第5 章循环结构程序设计 知识框架 学习指南 本章全是重点，难点是识别循环语句的范围（尤其是嵌套时的循环语句的范围）。'], ['while-loop', '讲解', '三种常考的循环（掌握） 在现实生活中需要对若干数据进行多次重复操作，显然之前所学的结构是不满足的，在C 语言中循环结构就可以实现数据的多次重复操作。']],
    4: ['while-loop', '讲解'], 5: ['while-loop', '例题'],
    7: ['while-loop', '讲解'], 8: ['while-loop', '易错点'], 9: ['while-loop', '例题'],
  },
  '+10.9.pdf': {
    1: ['for-loop', '讲解'], 2: ['for-loop', '讲解'], 3: ['for-loop', '讲解'],
    4: ['for-loop', '讲解'], 5: ['for-loop', '例题'], 6: ['loop-compare', '讲解'],
  },
  '+10.10.pdf': {
    1: ['loop-nesting', '讲解'], 2: ['loop-nesting', '讲解'], 3: ['loop-nesting', '例题'],
    // e134 修复：同页 break 与 continue 两个独立要点拆条
    4: [
      ['break-continue', '例题', '1. #include<stdio.h> 2. int main(){ 3. int i,j; 4. for(i=0;i<5;i++){ 5. i++; 6. for(j=0;j<3;j++){ 7. printf("%d ",j); 8. if(i>3)break; 9. }'],
      ['break-continue', '讲解', '2. continue 语句（掌握） ①continue 用法讲解 continue（音标：[kənˈtɪnjuː]，翻译：停顿后继续），只能出现在循环范围中，不可以单独使用，当遇到continue 语句，其后面的语句不会执行，而是回到“循环判断处”'],
    ],
    5: ['break-continue', '例题'], 6: ['break-continue', '易错点'],
  },
  '+10.12.pdf': {
    1: ['flowchart', '讲解'], 2: ['flowchart', '讲解'], 3: ['flowchart', '例题'],
    4: ['flowchart', '例题'], 5: ['exercise-sets', '例题'],
  },
  '+10.13.pdf': {
    1: ['chapter-guide', '讲解'], 2: ['array-1d', '讲解'], 3: ['array-1d', '讲解'],
    4: ['array-1d', '讲解'], 5: ['array-1d', '易错点'],
  },
  '+10.15.pdf': {
    1: ['array-address', '讲解'], 2: ['array-algorithms', '讲解'],
    3: ['array-algorithms', '讲解'], 4: ['array-algorithms', '讲解'],
    5: ['array-algorithms', '例题'],
  },
  '+10.16.pdf': {
    1: ['array-2d', '讲解'], 2: ['array-2d', '讲解'], 3: ['array-2d', '讲解'],
    4: ['array-2d', '讲解'],
    5: [['array-2d', '讲解', 'int a[][3]={{1,2},{},{1,2,3}};，之前谈到过，花括号里出现的花括号就是表示行，这个数组 的一维大小就是3。a[0]行的元素是：1,2,0。'], ['array-2d-algo', '例题', '本节算法 ①矩阵的转置（行和列互换）。 定义int a[2][3]={1,2,3,4,5,6}，然后把a[i][j]的元素存放到数组b[j][i]中，因此b 数组应定义 为：int b[3][2]。']],
    6: ['array-2d-algo', '例题'], 7: ['array-2d-algo', '讲解'], 8: ['array-2d-algo', '例题'],
  },
  '+10.19.pdf': {
    1: ['array-2d-algo', '例题'],
    2: [['array-2d-algo', '例题', '▲求上三角线元素之和，行序为0，1，2。而列序逐渐减小。当行序i=0，列序为j=i，且 j<3。'], ['char-array', '讲解', '字符数组 谈到字符就要想起ASCII 码，在C 语言中，字符占用一个字节，由于ASCII 为整数，所 以字符也可以理解为整型。C 语言并没有提供可以存放字符串的数据类型，而是用字符数组或 者指针来使用字符串。']],
    3: ['char-array', '讲解'], 4: ['char-array', '讲解'],
    5: ['char-array', '易错点'], 6: ['puts-gets', '讲解'],
  },
  '+10.20.pdf': {
    1: ['string-funcs', '讲解'], 2: ['string-funcs', '易错点'], 3: ['string-funcs', '讲解'],
    4: ['string-funcs', '讲解'], 5: ['string-funcs', '讲解'], 6: ['chapter-guide', '讲解'],
  },
  '+10.22.pdf': {
    1: ['chapter-guide', '讲解'], 2: ['func-def', '讲解'], 3: ['func-def', '讲解'],
    4: ['func-def', '例题'], 5: ['func-params', '讲解'], 6: ['func-params', '讲解'],
    7: ['func-params', '讲解'], 8: ['func-return', '讲解'], 9: ['func-declare', '讲解'],
    10: ['func-declare', '讲解'],
  },
  '+10.23.pdf': {
    1: ['func-declare', '讲解'], 2: ['func-declare', '讲解'],
    3: ['func-nesting', '讲解'], 4: ['func-nesting', '例题'],
    5: ['recursion', '讲解'], 6: ['recursion', '例题'], 7: ['recursion', '讲解'],
    8: ['recursion', '例题'], 9: ['recursion', '例题'],
  },
  '+10.25.pdf': {
    1: ['var-scope', '讲解'], 2: ['var-scope', '讲解'], 3: ['var-scope', '讲解'],
    4: ['var-scope', '例题'], 5: ['var-scope', '易错点'], 6: ['static-var', '讲解'],
    7: ['static-var', '例题'], 8: ['extern-var', '讲解'], 9: ['extern-var', '易错点'],
    10: ['extern-var', '讲解'],
  },
  '10.27.pdf': {
    1: ['pointer-def', '讲解'], 2: ['pointer-def', '讲解'], 3: ['wild-pointer', '易错点'],
    4: ['pointer-def', '讲解'], 5: ['pointer-swap', '讲解'], 6: ['pointer-swap', '讲解'],
    7: ['pointer-swap', '易错点'], 8: ['pointer-swap', '易错点'],
  },
  '10.28.pdf': {
    1: ['pointer-swap', '讲解'], 2: ['pointer-array', '讲解'], 3: ['pointer-array', '讲解'],
    4: ['pointer-array', '例题'], 5: ['pointer-arith', '易错点'],
    6: ['array-as-arg', '讲解'], 7: ['array-as-arg', '例题'], 8: ['array-as-arg', '例题'],
  },
  '10.30.pdf': {
    1: ['array-algorithms', '例题'], 5: ['array-algorithms', '例题'],
    7: ['array-2d-pointer', '讲解'],
  },
  '11.1.pdf': {
    1: ['array-2d-pointer', '讲解'], 2: ['array-2d-pointer', '讲解'],
    3: ['array-2d-pointer', '讲解'], 4: ['array-2d-pointer', '易错点'],
    5: ['array-2d-pointer', '例题'], 6: ['row-pointer', '讲解'],
    7: ['row-pointer', '例题'], 8: ['row-pointer', '例题'],
  },
  '11.2.pdf': {
    1: ['pointer-string', '讲解'], 2: ['pointer-string', '例题'],
    3: ['pointer-string', '例题'], 4: ['pointer-string', '讲解'],
    5: ['pointer-string', '例题'],
    6: [['pointer-string', '易错点', '4. 字符指针处理字符串的常见错误（掌握） 例如char *s="abcd";，这里指针变量指向的字符串的地址，而字符串是不可以修改的。比 如*s=\'A\';是无法修改的。'], ['func-pointer', '讲解', '1.指向函数的指针变量（理解） 若定义一个函数，只要调用了该函数，程序就会为该函数开辟一段存储空间，我们可以从 函数名字得到函数的入口地址。']],
    7: [['func-pointer', '例题', '2.返回指针的函数（理解） 之前所学的函数可以返回一个整型的值或者实型的值，当然返回的值也可以是地址。例如 int *p(int a,int b)'], ['pointer-array2', '讲解', '3.指针数组（理解） 如果一个数组的元素都是指针类型的数据，我们称该数组为指针数组，指针数组的本质还 是数组。例如：int *p[4];']],
    8: ['pointer-array2', '例题'],
    11: ['pointer-array2', '讲解'],
  },
  '11.3.pdf': {
    1: 'review', 4: ['struct-def', '例题'], 6: ['struct-def', '易错点'],
    7: ['struct-def', '例题'], 8: ['struct-def', '例题'], 9: ['struct-def', '易错点'],
  },
  '11.5.pdf': {
    1: ['struct-def', '例题'], 2: ['struct-array', '讲解'], 4: ['struct-array', '讲解'],
    5: ['struct-array', '例题'], 6: ['struct-array', '例题'], 7: ['struct-array', '例题'],
    8: 'review', 9: ['struct-pointer', '讲解'],
    10: ['struct-pointer', '例题'], 11: ['struct-pointer', '易错点'],
    12: ['struct-pointer', '例题'], 13: ['struct-pointer', '例题'],
    14: ['struct-pointer', '例题'], 15: ['struct-pointer', '例题'],
    16: ['struct-pointer', '例题'], 17: ['struct-pointer', '例题'],
    18: ['union', '讲解'], 19: ['union', '例题'], 20: ['union', '易错点'],
    21: ['enum', '讲解'],
    22: [['enum', '讲解', '不难发现，我们可以指定Sunday=3、Monday=4、Tuesday=2，而到了Wednesday 的时候就 是3，所以从Wednesday 开始，枚举元素自增1。'], ['typedef', '讲解', 'typedef 1.什么是typedef（了解） 常用的数据类型如int、float 等都是C 语言提供的，本节我们可以通过typedef 声明新的类 型名代替已有的类型名字（只是声明新的名字，没有创造新类型）']],
    23: ['typedef', '例题'], 24: ['macro-define', '讲解'],
    25: [['macro-define', '易错点', '例3： 1. #include <stdio.h> 2. #define N(x) x*x 3. int main(){ 4. int a=16,b=2,c=1; 5. printf("%d",a/=N(b+c)/N(b+c)); 6. return 0; 7. } 输出结果：2。'], ['exercise-sets', '例题', '以下程序的输出结果是（ ）。 #include <stdio.h> union myun { struct { int x, int y, int z; } u; int k; } a; int main( ) { a.u.x=4; a.u.y=5; a.u.z=6; a.k=0;']],
    27: ['exercise-sets', '例题'], 28: ['chapter-guide', '讲解'], 29: ['chapter-guide', '讲解'],
  },
};

// ============================= 数据结构 =============================
const DS_TOPICS = {
  'ds-toc': { label: '章节框架与考点总览', group: '绪论与算法评价' },
  'ds-basic-concepts': { label: '数据、数据元素与数据项', group: '绪论与算法评价' },
  'ds-adt': { label: '数据类型与抽象数据类型', group: '绪论与算法评价' },
  'ds-three-elements': { label: '数据结构三要素（逻辑/存储/运算）', group: '绪论与算法评价' },
  'ds-storage-types': { label: '四种存储结构（顺序/链式/索引/散列）', group: '绪论与算法评价' },
  'ds-algorithm-features': { label: '算法特性与设计目标', group: '绪论与算法评价' },
  'ds-time-complexity': { label: '时间复杂度推导原则', group: '绪论与算法评价' },
  'ds-time-complexity-code': { label: '代码时间复杂度计算例题', group: '绪论与算法评价' },
  'ds-space-complexity': { label: '空间复杂度与原地工作', group: '绪论与算法评价' },
  'ds-ch1-exercises': { label: '绪论习题与答案', group: '绪论与算法评价' },
  'ds-linear-list-def': { label: '线性表定义与逻辑结构', group: '线性表' },
  'ds-seqlist-def': { label: '顺序表定义与特点', group: '线性表' },
  'ds-seqlist-insert': { label: '顺序表插入与元素后移', group: '线性表' },
  'ds-seqlist-delete': { label: '顺序表删除操作', group: '线性表' },
  'ds-seqlist-find': { label: '顺序表按值查找 ASL', group: '线性表' },
  'ds-linkedlist-def': { label: '单链表定义与头指针/头结点', group: '线性表' },
  'ds-linkedlist-head-insert': { label: '单链表头插法', group: '线性表' },
  'ds-linkedlist-tail-insert': { label: '单链表尾插法', group: '线性表' },
  'ds-linkedlist-insert-delete': { label: '单链表插入与删除结点', group: '线性表' },
  'ds-double-linkedlist': { label: '双链表插入与删除', group: '线性表' },
  'ds-circular-linkedlist': { label: '循环单链表与循环双链表', group: '线性表' },
  'ds-seqlist-vs-linkedlist': { label: '顺序表与链表的比较', group: '线性表' },
  'ds-stack-def': { label: '栈的定义与后进先出', group: '栈和队列' },
  'ds-stack-ops': { label: '栈的基本操作', group: '栈和队列' },
  'ds-seq-stack': { label: '顺序栈的实现（两版栈顶指针）', group: '栈和队列' },
  'ds-shared-stack': { label: '共享栈', group: '栈和队列' },
  'ds-queue-def': { label: '队列定义与先进先出', group: '栈和队列' },
  'ds-circular-queue': { label: '循环队列判空判满与元素个数', group: '栈和队列' },
  'ds-expression-eval': { label: '中缀/后缀/前缀表达式求值', group: '栈和队列' },
  'ds-stack-queue-app': { label: '栈与队列的实际应用', group: '栈和队列' },
  'ds-ch3-exercises': { label: '栈和队列习题与答案', group: '栈和队列' },
  'ds-string-def': { label: '串的定义与空串/空格串', group: '串' },
  'ds-substring-count': { label: '子串个数公式', group: '串' },
  'ds-string-storage': { label: '串的存储结构', group: '串' },
  'ds-string-ops': { label: '串的基本操作函数', group: '串' },
  'ds-pattern-match': { label: '简单模式匹配（BF）', group: '串' },
  'ds-ch4-exercises': { label: '串习题与答案', group: '串' },
  'ds-array-storage': { label: '数组的存储与地址计算', group: '数组、矩阵与广义表' },
  'ds-matrix-basic': { label: '压缩矩阵与特殊矩阵', group: '数组、矩阵与广义表' },
  'ds-symmetric-matrix': { label: '对称矩阵的压缩存储', group: '数组、矩阵与广义表' },
  'ds-tri-matrix': { label: '三角矩阵压缩存储', group: '数组、矩阵与广义表' },
  'ds-sparse-matrix': { label: '稀疏矩阵与三元组', group: '数组、矩阵与广义表' },
  'ds-generalized-list': { label: '广义表的概念', group: '数组、矩阵与广义表' },
  'ds-gethead-gettail': { label: 'GetHead 与 GetTail', group: '数组、矩阵与广义表' },
  'ds-tree-def': { label: '树的定义与基本术语', group: '树与二叉树' },
  'ds-binary-tree-def': { label: '二叉树定义与特殊二叉树', group: '树与二叉树' },
  'ds-binary-tree-props': { label: '二叉树的性质', group: '树与二叉树' },
  'ds-binary-tree-storage': { label: '二叉树的存储结构', group: '树与二叉树' },
  'ds-binary-tree-traverse': { label: '先/中/后序遍历', group: '树与二叉树' },
  'ds-level-traverse': { label: '层次遍历', group: '树与二叉树' },
  'ds-threaded-tree': { label: '线索二叉树', group: '树与二叉树' },
  'ds-tree-storage': { label: '树的存储结构（双亲/孩子/孩子兄弟）', group: '树与二叉树' },
  'ds-forest-convert': { label: '树、森林与二叉树的转换', group: '树与二叉树' },
  'ds-tree-forest-traverse': { label: '树与森林的遍历', group: '树与二叉树' },
  'ds-huffman': { label: '哈夫曼树与哈夫曼编码', group: '树与二叉树' },
  'ds-binary-count': { label: '二叉树的计数', group: '树与二叉树' },
  'ds-graph-def': { label: '图的定义与基本概念', group: '图' },
  'ds-graph-terms': { label: '度、邻接、路径与连通', group: '图' },
  'ds-spanning-tree': { label: '生成树与生成森林', group: '图' },
  'ds-adj-matrix': { label: '邻接矩阵法', group: '图' },
  'ds-adj-list': { label: '邻接表法', group: '图' },
  'ds-cross-list': { label: '十字链表法', group: '图' },
  'ds-adj-multilist': { label: '邻接多重表法', group: '图' },
  'ds-dfs': { label: '深度优先遍历', group: '图' },
  'ds-bfs': { label: '广度优先遍历', group: '图' },
  'ds-prim': { label: 'Prim 最小生成树', group: '图' },
  'ds-kruskal': { label: 'Kruskal 最小生成树', group: '图' },
  'ds-dijkstra': { label: 'Dijkstra 最短路径', group: '图' },
  'ds-floyd': { label: 'Floyd 最短路径', group: '图' },
  'ds-topo-sort': { label: '拓扑排序与 AOV 网', group: '图' },
  'ds-critical-path': { label: 'AOE 网与关键路径', group: '图' },
  'ds-search-basic': { label: '查找的基本概念与 ASL', group: '查找' },
  'ds-seq-search': { label: '顺序查找', group: '查找' },
  'ds-binary-search': { label: '折半查找', group: '查找' },
  'ds-decision-tree': { label: '折半查找判定树', group: '查找' },
  'ds-block-search': { label: '分块查找', group: '查找' },
  'ds-hash-basic': { label: '散列表基本概念', group: '查找' },
  'ds-hash-func': { label: '散列函数的构造方法', group: '查找' },
  'ds-hash-collision': { label: '处理冲突的方法', group: '查找' },
  'ds-hash-search': { label: '散列表查找与性能分析', group: '查找' },
  'ds-bst': { label: '二叉排序树', group: '查找' },
  'ds-avl': { label: '平衡二叉树', group: '查找' },
  'ds-ch8-exercises': { label: '查找习题与答案', group: '查找' },
  'ds-sort-basic': { label: '排序的基本概念与稳定性', group: '排序' },
  'ds-insert-sort': { label: '直接插入排序', group: '排序' },
  'ds-binary-insert-sort': { label: '折半插入排序', group: '排序' },
  'ds-shell-sort': { label: '希尔排序', group: '排序' },
  'ds-bubble-sort': { label: '冒泡排序', group: '排序' },
  'ds-quick-sort': { label: '快速排序', group: '排序' },
  'ds-select-sort': { label: '简单选择排序', group: '排序' },
  'ds-heap-sort': { label: '堆排序', group: '排序' },
  'ds-merge-sort': { label: '归并排序', group: '排序' },
  'ds-radix-sort': { label: '基数排序', group: '排序' },
  'ds-sort-compare': { label: '内部排序算法的比较', group: '排序' },
  'ds-sort-apply': { label: '排序算法的应用', group: '排序' },
};

const DS_ALIASES = {};

// 数据结构指定摘录：拆条或页首截取不支撑标题时使用。
const DS_OVERRIDES = {
  '+10.26.pdf': {
    // 原资料该处代码疑有笔误（struct *lchild 应为 struct BiT *lchild），照录来源并标记
    4: '二叉树链式代码： 1.typedef struct BiT{ 2. int data; 3. struct *lchild,*rchild; // 左孩子和右孩子 4.}BiTNode,*BiTree;',
  },
};

const DS_TABLE = {
  '+10.8.pdf': {
    1: ['ds-toc', '讲解'], 2: ['ds-toc', '讲解'],
    3: ['ds-basic-concepts', '讲解'], 4: ['ds-adt', '讲解'],
    5: ['ds-three-elements', '讲解'], 6: 'review',
    7: [['ds-storage-types', '讲解', '2.数据的存储结构【记忆】 存储结构是指数据结构在计算机中的表示（又称映像），也叫物理结构。它包括数据元素 及其关系的表示。'], ['ds-algorithm-features', '讲解', '1.2 算法和算法评价 1.2.1 算法的基本概念 算法是对特定问题求解步骤的一种描述，它是指令的有限序列，其中的每条指令表示一个 或多个操作。']],
    8: ['ds-algorithm-features', '讲解'],
  },
  '+10.9.pdf': {
    1: ['ds-time-complexity', '讲解'], 2: ['ds-time-complexity', '讲解'],
    3: [['ds-space-complexity', '讲解', '3.空间复杂度 算法的空间复杂度S(n)定义为该算法所耗费的存储空间，它是问题规模n 的函数。记为 S(n)= O(g(n))。'], ['ds-ch1-exercises', '例题', '1.2.3 牛刀小试（公众号像素时光机后台回复：数据结构习题讲解，即可观看习题讲解） 选择题： 1.在数据结构中，从逻辑上可以把数据结构分成（ ）。']],
    4: ['ds-ch1-exercises', '例题'], 5: 'skip',
    6: [['ds-linear-list-def', '讲解', '2.1 线性表的定义和基本操作 2.1.1 线性表的定义 线性表是具有相同数据类型的n(n≥0)个数据元素的有限序列，其中n 为表长，当n=0 时线性表是一个空表。'], ['ds-seqlist-def', '讲解', '2.2 线性表的顺序表示 2.2.1 顺序表的定义 线性表的顺序存储又称顺序表。它是用一组地址连续的存储单元依次存储线性表中的 数据元素']],
    7: ['ds-seqlist-def', '讲解'],
  },
  '+10.10.pdf': {
    1: ['ds-seqlist-insert', '讲解'],
    2: [['ds-seqlist-insert', '讲解', '计算平均移动次数： 移动元素次数的期望值（即平均次数）可以通过计算所有可能的插入位置的移动次数 的平均值来得到'], ['ds-seqlist-delete', '讲解', '（2）删除操作。 最好情况：删除表尾元素，无须移动元素，时间复杂度为O(1)。最坏情况：删除表头元素，需移动除表头元素外的所有元素，时间复杂度为O(n)。']],
    3: ['ds-seqlist-find', '讲解'],
    4: ['ds-linkedlist-def', '讲解'], 5: ['ds-linkedlist-def', '讲解'],
    6: 'review', 7: ['ds-linkedlist-def', '讲解'],
  },
  '+10.13.pdf': {
    1: ['ds-linkedlist-head-insert', '讲解'],
    2: [['ds-linkedlist-tail-insert', '讲解', '2.尾插法建立单链表 若希望读入的数据和生成的链表中的元素顺序一致，则可采用尾插法。该方法将新结点插 入到当前链表的表尾'], ['ds-linkedlist-insert-delete', '讲解', '3.插入结点操作 插入结点操作将值为x 的新结点插入到单链表的第i 个位置上。先检查插入位置的合法性 然后找到待插入位置的前驱结点']],
    3: 'skip',
    4: ['ds-linkedlist-insert-delete', '讲解'],
    5: ['ds-double-linkedlist', '讲解'], 6: ['ds-double-linkedlist', '讲解'],
  },
  '+10.14.pdf': {
    1: 'skip', 2: 'skip',
    3: ['ds-time-complexity-code', '例题'], 4: ['ds-time-complexity-code', '例题'],
    5: ['ds-time-complexity-code', '例题'],
    6: [['ds-time-complexity-code', '例题', '例8： 1.int sum(int n) { 2. if (n == 1) 3. return 1; 4. return n + sum(n - 1); // 递归调用 5.}'], ['ds-space-complexity', '讲解', '3.空间复杂度 算法的空间复杂度S(n)定义为该算法所耗费的存储空间，它是问题规模n 的函数。记为 S(n)= O(g(n))。']],
    7: [['ds-double-linkedlist', '讲解', '2.双链表删除操作 NULL 核心代码： p->next = q->next;//将结点p 的next 指针更新为q 的下一个结点，这样就跳过了结点q。'], ['ds-circular-linkedlist', '讲解', '2.3.3 循环链表 1.循环单链表']],
    8: [['ds-circular-linkedlist', '讲解', '循环单链表和单链表的区别在于，表中最后一个结点的指针不是NULL，而改为指向头结 点从而整个链表形成一个环。因此循环单链表的判空条件不是头结点的指针是否为空，而是 它是否等于头指针。 循环单链表的插入、删除算法与单链'], ['ds-seqlist-vs-linkedlist', '讲解', '2.3.4 顺序表和链表的比较【考】 1.存取方式']],
    9: ['ds-seqlist-vs-linkedlist', '讲解'],
  },
  '+10.15.pdf': {
    1: ['ds-time-complexity-code', '例题'], 2: ['ds-time-complexity-code', '例题'],
    3: ['ds-time-complexity-code', '例题'], 4: ['ds-time-complexity-code', '例题'],
    5: ['ds-stack-def', '讲解'], 6: ['ds-stack-ops', '讲解'], 7: 'skip',
  },
  '+10.16.pdf': {
    1: ['ds-seq-stack', '讲解'], 2: ['ds-seq-stack', '讲解'], 3: ['ds-shared-stack', '讲解'],
    4: ['ds-queue-def', '讲解'], 5: ['ds-circular-queue', '讲解'],
    6: [['ds-circular-queue', '讲解', '队首指针进1：Q.front=(Q.front+1) % MaxSize。【考】 队尾指针进1：Q.rear=(Q.rear+1 ) % MaxSize。【考】'], ['ds-expression-eval', '讲解', '3.3 栈和队列的应用 3.3.1 基本知识 1.表达式的求值']],
    7: ['ds-expression-eval', '讲解'], 8: 'skip',
    9: [['ds-expression-eval', '讲解', '①按照运算符优先级高低加括号：1+(2*3)/18*21，把括号里的运算符放在操作数之后，如： 1+(2 3*)/18*21。'], ['ds-stack-queue-app', '讲解', '2.栈和队列在实际的应用 栈：递归。 队列：树的层序遍历、缓冲区数据排队执行。'], ['ds-ch3-exercises', '例题', '3.3.2 牛刀小试（公众号像素时光机后台回复：数据结构习题讲解，即可观看习题讲解） 1.设abcdef 以所给的次序进栈,若在进栈操作时,以下退栈不正确的选项（ ）。']],
    10: ['ds-ch3-exercises', '例题'],
  },
  '+10.19.pdf': {
    1: ['ds-string-def', '讲解'], 2: 'skip',
    3: [['ds-string-def', '讲解', '空串和空格串的区别：由一个或多个空格（空格是特殊字符）组成的串称为空格串(注意， 空格串不是空串)，其长度为串中空格字符的个数。'], ['ds-substring-count', '讲解', '2.求子串个数 S= \'software\'，则子串为：s、so、sof、soft、softw、softwa、softwar、software、o、of、oft、 oftw']],
    4: [['ds-string-storage', '讲解', '4.1.2 串的存储结构 1.定长顺序存储表示 类似于线性表的顺序存储结构，用一组地址连续的存储单元存储串值的字符序列。'], ['ds-string-ops', '讲解', '4.1.3 串的基本操作 以下均是自定义函数，同学了解即可，具体的函数功能，考题一般会有介绍。 StrAssign(&T, chars)：赋值操作。'], ['ds-pattern-match', '讲解', '4.2 串的模式匹配 通常指在一个字符串中寻找特定模式（子串）的过程。这个模式可以是一个固定的字符串 或一组字符的组合']],
    5: ['ds-pattern-match', '讲解'], 6: 'skip',
  },
  '+10.20.pdf': {
    1: ['ds-pattern-match', '讲解'], 2: ['ds-pattern-match', '讲解'],
    3: ['ds-ch4-exercises', '例题'], 4: ['ds-ch4-exercises', '例题'],
    5: ['ds-array-storage', '讲解'], 6: ['ds-array-storage', '讲解'], 7: 'skip',
  },
  '+10.21.pdf': {
    1: ['ds-matrix-basic', '讲解'], 2: ['ds-symmetric-matrix', '讲解'], 3: 'skip',
    4: [['ds-symmetric-matrix', '讲解', '矩阵下三角（含主对角线）元素与数组B[k] 按行存储的关系如下表'], ['ds-tri-matrix', '讲解', '亟待 2.三角矩阵 下三角矩阵的上三角部分所有元素均为同一常量，其存储方式类似于对称矩阵。不同之处 在于，存储完下三角区域和主对角线上的元素后，再另外存储上三角区的常量。']],
    5: ['ds-tri-matrix', '讲解'],
    6: [['ds-sparse-matrix', '讲解', '5.2.3 稀疏矩阵 矩阵中非零元素的个数t，相对矩阵元素的个数s 来说非常少，即称为稀疏矩阵。例如， 一个矩阵的阶为100×100'], ['ds-sparse-matrix', '例题', '例题： 一个100*90 的稀疏矩阵，非0 元素有9 个，设每个整型数占两字节，则用三元组表示该 矩阵时，所需的字节数是（ ）。']],
    7: ['ds-sparse-matrix', '讲解'],
  },
  '+10.22.pdf': {
    1: ['ds-generalized-list', '讲解'], 2: ['ds-generalized-list', '讲解'],
    3: ['ds-gethead-gettail', '讲解'],
    4: ['ds-tree-def', '讲解'], 5: ['ds-tree-def', '讲解'], 6: ['ds-tree-def', '讲解'],
  },
  '+10.23.pdf': {
    1: ['ds-binary-tree-def', '讲解'], 2: ['ds-binary-tree-props', '讲解'],
    3: ['ds-binary-tree-props', '讲解'], 4: 'skip', 5: 'skip', 6: 'skip',
  },
  '+10.26.pdf': {
    1: ['ds-binary-tree-props', '讲解'], 2: ['ds-binary-tree-props', '讲解'],
    3: ['ds-binary-tree-storage', '讲解'],
    4: [
      ['ds-binary-tree-storage', '讲解', '二叉树链式代码： 1.typedef struct BiT{ 2. int data; 3. struct *lchild,*rchild; // 左孩子和右孩子 4.}BiTNode,*BiTree;', '疑似资料笔误：源码 struct *lchild,*rchild 前疑遗漏结构体类型名（照录来源，待复核）'],
      ['ds-binary-tree-traverse', '讲解', '6.3 二叉树的遍历和线索二叉树 6.3.1 二叉树的遍历 1、先序遍历（根左右）'],
    ],
    5: ['ds-binary-tree-traverse', '讲解'], 6: ['ds-binary-tree-traverse', '讲解'],
  },
  '+10.27.pdf': {
    1: ['ds-binary-tree-traverse', '讲解'], 2: ['ds-binary-tree-traverse', '讲解'],
    3: 'skip', 4: ['ds-level-traverse', '讲解'],
  },
  '+10.28.pdf': {
    1: ['ds-threaded-tree', '讲解'], 2: 'skip',
    3: ['ds-threaded-tree', '讲解'], 4: ['ds-threaded-tree', '讲解'],
    5: [['ds-threaded-tree', '讲解', '综上，结点存在左索引，ltag=1，结点存在右索引，rtag=1。索引指向NULL 的结点，用 ∧表示NULL。 先序、后序线索二叉树和中序线索二叉树原理一致。'], ['ds-tree-storage', '讲解', '6.4 树、森林 6.4.1 树的存储结构（了解） 1.双亲表示法']],
    6: ['ds-tree-storage', '讲解'], 7: ['ds-tree-storage', '讲解'],
    8: ['ds-forest-convert', '讲解'], 9: ['ds-forest-convert', '讲解'], 10: ['ds-forest-convert', '讲解'],
    11: ['ds-tree-forest-traverse', '易错点'],
  },
  '+10.29.pdf': {
    1: ['ds-huffman', '讲解'], 2: ['ds-huffman', '讲解'], 3: ['ds-huffman', '讲解'],
    4: [['ds-huffman', '讲解', '注意：0 和1 究竟是表示左子树还是右子树没有明确规定。左、右孩子结点的顺序是任意 的，所以构造出的哈夫曼树并不唯一（具体看题目要求），但各哈夫曼树的带权路径长度WPL 相同且为最优。'], ['ds-binary-count', '讲解', '6.5.2 二叉树的计数 Cn2 n n! 1、n 个结点可以构成 种不同形态的二叉树']],
    5: ['ds-graph-def', '讲解'], 6: ['ds-graph-def', '讲解'], 7: ['ds-graph-terms', '讲解'],
    8: ['ds-graph-terms', '讲解'], 9: ['ds-spanning-tree', '讲解'], 10: ['ds-spanning-tree', '讲解'],
  },
  '10.30.pdf': {
    1: ['ds-adj-matrix', '讲解'],
    2: [['ds-adj-matrix', '讲解', '3.带权值的网 邻接矩阵的0 也可以用∞表示，0 通常用于表示顶点之间没有边，尤其在无权图中。'], ['ds-adj-list', '讲解', '7.2.2 邻接表法【考】 对于边数相对顶点较少的图，邻接矩阵存在对存储空间的极大浪费的。可以考虑对边或 弧使用链式存储的方式来避免空间浪费的问题。']],
    3: ['ds-adj-list', '讲解'],
    4: [['ds-cross-list', '讲解', '7.2.3 十字链表法【了解】 对于有向图来说，邻接表是有缺陷的。关心了入度问题，想了解入度就必须要遍历整个图 才能知道，反之，逆邻接表解决了入度却不了解出度的情况。而十字链表可以把它们整合在一 起。十字链表是有向图的一种链式存储结构。在十'], ['ds-adj-multilist', '讲解', '7.2.4 邻接多重表法【了解】']],
    5: ['ds-dfs', '讲解', '7.3 图的遍历 7.3.1 深度优先遍历【考】 深度优先遍历也叫深度优先搜索(Depth First Search)，类似二叉树的先序遍历。它的遍历 规则：首先访问出发点v，并将其标记为已访问过；然后选取与v 邻接的未'],
    6: ['ds-dfs', '讲解'], 7: 'skip',
    8: ['ds-bfs', '讲解'], 9: ['ds-bfs', '讲解'],
  },
  '11.2.pdf': {
    1: ['ds-dfs', '讲解'],
    2: [['ds-dfs', '讲解', '二维数组表示邻接矩阵作图的存储结构时，查找每个顶点的邻接点所需时间为O(n²)，其 中n 为图中顶点数。 邻接表作图的存储结构时，找邻接点所需时间为O(e)，其中e 为无向图中边的数或'], ['ds-bfs', '讲解', '7.3.2 广度优先搜索遍历【考】 广度优先遍历也叫广度优先搜索(Breadth First Search)，类似二叉树的层次遍历。它的遍 历规则是：首先访问出发点v，并将其标记为已访问过；访问v 的所有未被访问的邻接顶点， 将这些顶点按顺序加入队列']],
    3: ['ds-bfs', '讲解'],
    4: [['ds-bfs', '讲解', '广度优先搜索遍历图的时间复杂度和深度优先搜索遍历相同，两者不同之处仅仅在于对顶 点访问的顺序不同。'], ['ds-prim', '讲解', '7.4 图的应用 7.4.1 最小生成树【考】 1、Prim 算法 Prim（普里姆）算法思想： ①初始化：从图中任意选取一个顶点作为起点']],
    5: ['ds-prim', '讲解'], 6: ['ds-kruskal', '讲解'],
    7: ['ds-dijkstra', '讲解'], 8: ['ds-dijkstra', '讲解'], 9: ['ds-dijkstra', '讲解'],
    10: ['ds-floyd', '讲解'], 11: ['ds-floyd', '讲解'], 12: ['ds-floyd', '讲解'],
  },
  '11.3.pdf': {
    1: ['ds-topo-sort', '讲解'], 2: ['ds-critical-path', '讲解'],
    3: ['ds-critical-path', '讲解'], 4: ['ds-critical-path', '讲解'], 5: ['ds-critical-path', '讲解'],
  },
  '11.4.pdf': {
    1: ['ds-search-basic', '讲解'],
    2: [['ds-seq-search', '讲解', '8.2 顺序查找和折半查找 8.2.1 顺序查找【记忆】 顺序查找又称线性查找，它对顺序表和链表都是适用的。'], ['ds-binary-search', '讲解', '8.2.2 折半查找【考点】 折半查找又称二分查找，它仅适用于有序的顺序表（不适用于链表）。']],
    3: ['ds-binary-search', '讲解'], 4: ['ds-decision-tree', '讲解'],
    5: ['ds-decision-tree', '讲解'], 6: ['ds-decision-tree', '讲解'],
    7: ['ds-binary-search', '讲解'],
    8: [['ds-binary-search', '讲解', '折半查找需要方便地定位查找区域，所以它要求线性表必须具有随机存取的特性。因此， 该查找法仅适合于顺序存储结构时间复杂度为： O (logn ) ，不适合于链式存储结构'], ['ds-block-search', '讲解', '8.2.3 分块查找【了解】 分块查找又称索引顺序查找，是顺序查找的一种改进方法。']],
    9: ['ds-block-search', '讲解'], 10: ['ds-block-search', '讲解'], 11: ['ds-block-search', '讲解'],
    12: 'skip',
  },
  '11.5.pdf': {
    1: ['ds-hash-basic', '讲解'], 2: ['ds-hash-func', '讲解'],
    3: [['ds-hash-func', '讲解', '4. 平方取中法（了解） 首先将关键字进行平方运算，然后从平方结果的中间部分取出一定数量的数字作为哈希地 址。'], ['ds-hash-collision', '讲解', '8.3.3 处理冲突的方法 冲突是指不同的关键字通过哈希函数被映射到了相同的槽位。由于槽位数量有限，而关键 字的数量可能很多，冲突是不可避免的。']],
    4: [['ds-hash-collision', '讲解', '当不同的关键字通过哈希函数映射到同一个位置时，把这些“碰撞”的关键字存储在一个 链表里。这个链表的头指针存放在散列表的那个位置，比如哈希地址是i，那么第i 个位置会 存放一个指向这个链表的指针。之后的查找、插入和删除操作，都是在这个链表'], ['ds-hash-search', '讲解', '8.3.4 哈希查找及性能分析 哈希表的查找过程与构造哈希表的过程基本一致。对于一个给定的关键字key，根据哈希 函数可以计算出其哈希地址，执行步骤如下：']],
    5: ['ds-hash-search', '讲解'], 6: ['ds-hash-search', '讲解'],
    7: ['ds-hash-search', '讲解'], 8: ['ds-hash-search', '讲解'],
  },
  '11.6.pdf': {
    1: ['ds-bst', '讲解'], 2: ['ds-bst', '讲解'], 3: ['ds-bst', '讲解'], 4: ['ds-bst', '讲解'],
    5: ['ds-avl', '讲解'], 6: ['ds-avl', '讲解'], 7: ['ds-avl', '讲解'],
    8: ['ds-ch8-exercises', '例题'], 9: ['ds-ch8-exercises', '例题'], 10: ['ds-ch8-exercises', '例题'],
    11: [['ds-sort-basic', '讲解', '第9 章排序（内部排序） 考点： ①排序的基本概念 ②插入排序：直接插入排序；折半插入排序；希尔排序'], ['ds-insert-sort', '讲解', '9.2.1 直接插入排序（基于顺序查找） 【算法思想】 整个排序过程为n-1 趟插入，即先将序列中第1 个记录看成是一个有序子序列']],
    12: ['ds-insert-sort', '讲解'],
    13: [['ds-binary-insert-sort', '讲解', '9.2.2 折半插入排序（基于折半查找） 【算法思想】 假设待排序的记录存放在数组r[1… n]中，r[1]是一个有序序列。'], ['ds-shell-sort', '讲解', '9.2.3 希尔排序（基于逐趟缩小增量） 【算法思想】希尔排序（Shell Sort）是插入排序的一种改进版本，通过将待排序序列划分 为若干个子序列']],
    14: ['ds-shell-sort', '讲解'],
    15: [['ds-shell-sort', '讲解', '稳定性：当相同关键字的记录被划分到不同的子表时，可能会改变它们之间的相对次序， 因此希尔排序是一种不稳定的排序方法'], ['ds-bubble-sort', '讲解', '9.3 交换排序 交换排序的基本思想为两两比较，如果发生逆序则交换，直到所有记录都排好序为止。 9.3.1 冒泡排序']],
    16: ['ds-bubble-sort', '讲解'],
    17: [['ds-bubble-sort', '讲解', '注意：冒泡排序中所产生的有序子序列一定是全局有序的（不同于直接插入排序），也就 是说，有序子序列中的所有元素的关键字一定小于或大于无序子序列中所有元素的关键字'], ['ds-quick-sort', '讲解', '9.3.2 快速排序【重点】 【算法思想】 快速排序需满足以下几点： ①任取一个元素(如第一个) 为中心']],
    18: 'skip', 19: 'skip', 20: ['ds-quick-sort', '讲解'],
    21: ['ds-select-sort', '讲解'], 22: 'skip',
    23: ['ds-heap-sort', '讲解'], 24: ['ds-heap-sort', '讲解'], 25: ['ds-heap-sort', '讲解'],
    26: 'skip',
    27: [['ds-heap-sort', '讲解', '【算法分析】 空间效率：仅使用了常数个辅助单元，所以空间复杂度为O(1)。 时间效率：建堆时间为O(n)，之后有n-1 次向下调整操作'], ['ds-merge-sort', '讲解', '9.5 归并排序和基数排序 9.5.1 归并排序【记忆】 【算法思想】 归并排序与上述基于交换、选择等排序的思想不一样，“归并”的含义是将两个或两个以 上的有序表组合成一个新的有序表']],
    28: ['ds-radix-sort', '讲解', '9.5.2 基数排序【了解】 基数排序是一种非比较型排序算法，适用于整数或字符串等可分为多个“位”的数据。它 的基本思想是按位进行排序，从最低有效位（或最高有效位）开始，逐位排序，直到最高有效 位为止。基数排序的步骤可以分为以下几步： '],
    29: ['ds-radix-sort', '讲解'],
    30: ['ds-sort-compare', '讲解'], 31: ['ds-sort-apply', '讲解'], 32: 'skip',
  },
};

export const SUBJECTS = {
  'C 语言': { topics: C_TOPICS, aliases: C_ALIASES, overrides: C_OVERRIDES, table: C_TABLE },
  '数据结构': { topics: DS_TOPICS, aliases: DS_ALIASES, overrides: DS_OVERRIDES, table: DS_TABLE },
};

// 兼容导出：C 语言配置（既有校验脚本与测试按此引用）。
export const TOPICS = C_TOPICS;
export const ALIASES = C_ALIASES;
export const TABLE = C_TABLE;
export const TYPES = ['讲解', '例题', '易错点'];
export const PAGE_STATUS = ['已编目', '无实质正文', '需人工查看'];

// 去掉每页固定的水印头与页脚，保留正文。
export function pageBody(text) {
  return String(text)
    .replace(/公众号：像素时光机[\s\S]*?强哥计算机/g, ' ')
    .replace(/第\s*\d+\s*页共\s*\d+\s*页/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// 正文过短视为“疑似纯图示页”，需要人工核对是否真的没有可编目内容。
const REVIEW_THRESHOLD = 20;

function deriveQuote(body) {
  if (body.length <= 90) return body;
  const window = body.slice(0, 96);
  let cut = -1;
  for (const mark of ['。', '！', '？', '；']) {
    const idx = window.lastIndexOf(mark, 90);
    if (idx >= 40) cut = Math.max(cut, idx + 1);
  }
  if (cut > 0) return body.slice(0, cut);
  return body.slice(0, 88).trimEnd() + '……';
}

// 从文件名解析日期（如 +9.16.pdf -> 2026-09-16）。
function parseDate(name) {
  const match = name.match(/(\d{1,2})\.(\d{1,2})\.pdf$/);
  if (!match) return null;
  const month = String(Number(match[1])).padStart(2, '0');
  const day = String(Number(match[2])).padStart(2, '0');
  return `2026-${month}-${day}`;
}

//  TABLE 指令归一化：单条 [主题,类型(,摘录)] 或拆条 [[主题,类型(,摘录)],...]。
function parseDirective(directive) {
  if (directive === 'skip' || directive === 'review') return directive;
  if (!Array.isArray(directive)) return null;
  return Array.isArray(directive[0]) ? directive : [directive];
}

export function buildIndex(catalog, { now = new Date().toISOString() } = {}) {
  const problems = [];
  const subject = catalog.subject ?? 'C 语言';
  const config = SUBJECTS[subject];
  if (!config) {
    return { index: null, problems: [`未知学科：${subject}`] };
  }
  const { topics, aliases, overrides, table: configTable } = config;
  const byName = new Map(catalog.documents.map((doc) => [doc.name, doc]));
  for (const [alias, canonical] of Object.entries(aliases)) {
    const aliasDoc = byName.get(alias);
    const canonicalDoc = byName.get(canonical);
    if (!aliasDoc || !canonicalDoc) {
      problems.push(`别名配置错误：${alias} 或 ${canonical} 不在目录中`);
      continue;
    }
    if (aliasDoc.object !== canonicalDoc.object) problems.push(`别名 ${alias} 与 ${canonical} 内容哈希不一致`);
    if (aliasDoc.pages.length !== canonicalDoc.pages.length) problems.push(`别名 ${alias} 页数与 ${canonical} 不一致`);
  }

  const entries = [];
  const pageStatus = {};
  const missing = [];
  const pagesTotal = catalog.documents.reduce((sum, doc) => sum + doc.pages.length, 0);

  for (const doc of catalog.documents) {
    if (aliases[doc.name]) continue; // 别名文档后面继承正主状态
    const pageTable = configTable[doc.name] ?? {};
    const statuses = [];
    doc.pages.forEach((text, index) => {
      const page = index + 1;
      const body = pageBody(text);
      const directive = parseDirective(pageTable[page]);
      let status;
      if (directive === 'skip') {
        if (body.length >= REVIEW_THRESHOLD) problems.push(`${doc.name} 第 ${page} 页标记 skip 但有 ${body.length} 字正文`);
        status = '无实质正文';
      } else if (directive === 'review') {
        status = '需人工查看';
      } else if (Array.isArray(directive)) {
        const quotes = [];
        directive.forEach((item, order) => {
          const [topic, type, fixed, note] = item;
          if (!topics[topic]) problems.push(`${doc.name} 第 ${page} 页主题未登记：${topic}`);
          if (!TYPES.includes(type)) problems.push(`${doc.name} 第 ${page} 页类型非法：${type}`);
          if (body.length < REVIEW_THRESHOLD) problems.push(`${doc.name} 第 ${page} 页正文仅 ${body.length} 字，不足以编目`);
          // 摘录优先级：条目内指定 > 单条页的 OVERRIDES > 页首截取；
          // 拆条时第 N 条（N>0）未指定摘录则从前一条摘录结束处起取窗口，保证同页多条各有证据且不重复。
          let quote = fixed ?? (directive.length === 1 ? overrides[doc.name]?.[page] : undefined) ?? null;
          if (!quote) {
            if (order === 0 || !quotes.length) quote = deriveQuote(body);
            else {
              const previous = quotes[order - 1].replace(/……$/, '');
              const at = previous ? body.indexOf(previous) : -1;
              const from = at >= 0 ? at + previous.length : Math.floor(body.length * order / directive.length);
              quote = deriveQuote(body.slice(from).trimStart()) || deriveQuote(body.slice(Math.max(0, body.length - 96)));
            }
          }
          if (!quote) problems.push(`${doc.name} 第 ${page} 页摘录为空`);
          quotes.push(quote);
          entries.push({
            id: '', // 稍后统一编号
            subject,
            topic,
            type,
            file: doc.name,
            page,
            date: parseDate(doc.name),
            quote,
            ...(note ? { note } : {}),
          });
        });
        status = '已编目';
      } else if (body.length === 0) {
        status = '无实质正文';
      } else if (body.length < REVIEW_THRESHOLD) {
        status = '需人工查看';
      } else {
        missing.push(`${doc.name} 第 ${page} 页（${body.length} 字）`);
        status = '需人工查看';
      }
      statuses.push(status);
    });
    pageStatus[doc.name] = { pages: doc.pages.length, status: statuses };
  }

  // 别名文档页状态继承正主
  for (const [alias, canonical] of Object.entries(aliases)) {
    const base = pageStatus[canonical];
    if (base) pageStatus[alias] = { pages: base.pages, status: [...base.status], aliasOf: canonical };
  }

  // 覆盖统计按全部页状态记录（含别名文档页），保证每页都有归属
  let pagesCataloged = 0;
  let pagesNoBody = 0;
  let pagesReview = 0;
  for (const record of Object.values(pageStatus)) {
    for (const status of record.status) {
      if (status === '已编目') pagesCataloged += 1;
      else if (status === '无实质正文') pagesNoBody += 1;
      else pagesReview += 1;
    }
  }

  if (missing.length) {
    problems.push(`以下页面有正文但未编目（TABLE 缺指令，共 ${missing.length} 页）：${missing.slice(0, 10).join('；')}`);
  }
  entries.forEach((entry, index) => { entry.id = 'e' + String(index + 1).padStart(3, '0'); });

  // 汇总主题与板块（只保留有条目的）
  const topicCounts = new Map();
  for (const entry of entries) topicCounts.set(entry.topic, (topicCounts.get(entry.topic) ?? 0) + 1);
  // 板块顺序按 TOPICS 定义里首次出现的顺序，主题按板块归拢、板块内按条目数降序。
  const groupOrder = [...new Set(Object.values(topics).map((topic) => topic.group))];
  const topicList = [...topicCounts.entries()]
    .map(([id, count]) => ({ id, label: topics[id].label, group: topics[id].group, count }))
    .sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) || b.count - a.count);
  const groupNames = [...new Set(topicList.map((topic) => topic.group))];

  const catalogHash = createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
  const index = {
    version: 2,
    subject,
    generatedAt: now,
    catalogHash,
    // 资料指纹：阅读器据此检测“同名 PDF 内容被替换/页数变化”，避免旧索引把读者带到内容不符的页。
    documents: Object.fromEntries(catalog.documents.map((doc) => [doc.name, { object: doc.object, pages: doc.pages.length }])),
    aliases: { ...aliases },
    groups: groupNames.map((name) => ({ id: 'g' + (groupNames.indexOf(name) + 1), name })),
    topics: topicList,
    entries,
    pages: pageStatus,
    stats: {
      subject,
      documents: catalog.documents.length,
      pages: pagesTotal,
      entries: entries.length,
      topics: topicList.length,
      aliasPages: Object.values(pageStatus).reduce((sum, record) => sum + (record.aliasOf ? record.pages : 0), 0),
      coverage: { 已编目: pagesCataloged, 无实质正文: pagesNoBody, 需人工查看: pagesReview },
    },
  };
  return { index, problems };
}

export function main() {  // 支持 --subject/--catalog/--out 指定学科与工作区内其他目录，供隔离测试目录重建索引使用。
  const args = Object.fromEntries(process.argv.slice(2)
    .filter((item) => item.startsWith('--'))
    .map((item) => {
      const eq = item.indexOf('=');
      return eq < 0 ? [item.slice(2), true] : [item.slice(2, eq), item.slice(eq + 1)];
    }));
  const subject = args.subject ?? 'C 语言';
  const catalogPath = args.catalog ? inside(args.catalog) : inside('.study-tools-data', 'c-library', 'catalog.json');
  const outPath = args.out ? inside(args.out) : inside('.study-tools-data', 'c-library', 'index.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const { index, problems } = buildIndex(catalog);
  fs.writeFileSync(outPath, JSON.stringify(index, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ subject, out: path.relative(process.cwd(), outPath), problems, stats: index.stats }, null, 2));
  if (problems.length) {
    console.error('编目存在问题，请修正 TABLE 后重跑');
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
