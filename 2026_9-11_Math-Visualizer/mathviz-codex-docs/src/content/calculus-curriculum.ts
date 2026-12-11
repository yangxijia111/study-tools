import type { DerivativeLesson } from '@/domain/derivative';
import type { IntegralLesson } from '@/domain/integral';
import type { LimitLesson } from '@/domain/limit';
import type { NewtonLesson } from '@/domain/newton';
import type { Viewport2D } from '@/domain/scene';
import type { TaylorLesson } from '@/domain/taylor';

export type LearningMode = 'graph' | 'derivative' | 'integral' | 'limit' | 'taylor' | 'newton';

export interface LearningLesson {
  id: string;
  chapterId: string;
  title: string;
  summary: string;
  formula: string;
  latex: string;
  mode: LearningMode;
  goal: string;
  action: string;
  observation: string;
  question: string;
  answer: string;
  /** 本课的定义域、适用范围和实验能力边界；不替代自测参考答案。 */
  limitation?: string;
  relatedTopics: string[];
  settings?: {
    derivative?: Partial<DerivativeLesson>;
    integral?: Partial<IntegralLesson>;
    limit?: Partial<LimitLesson>;
    taylor?: Partial<TaylorLesson>;
    newton?: Partial<NewtonLesson>;
  };
  viewport?: Viewport2D;
}

export interface LearningChapter {
  id: string;
  number: number;
  title: string;
  description: string;
  topics: string[];
  lessonIds: string[];
  space?: {
    label: string;
    shape: 'sphere' | 'plane' | 'paraboloid' | 'saddle';
    goal: string;
  };
  limitation?: string;
}

/** 按教材章节组织入口；目录中的知识点不代表平台已实现全部计算功能。 */
export const LEARNING_CHAPTERS: readonly LearningChapter[] = [
  {
    id: 'function-limit', number: 1, title: '函数、极限与连续',
    description: '从函数图像开始，观察参数、趋近过程与函数值之间的关系。',
    topics: ['函数的定义与性质', '基本初等函数', '复合函数', '分段函数', '隐函数', '参数方程', '幂指函数', '函数极限', '无穷大与无穷小', '等价无穷小', '极限计算', '连续与间断', '区间连续函数的性质'],
    lessonIds: ['function-parameters', 'parametric-circle', 'limit-sinc', 'continuity-hole', 'limit-jump', 'limit-unbounded', 'limit-domain-boundary'],
    limitation: '当前支持单变量显函数与二维参数曲线；分段、隐函数和极限的符号求解尚未支持。有限取样帮助观察趋势，不能代替极限或连续性的证明。',
  },
  {
    id: 'derivative', number: 2, title: '导数与微分',
    description: '通过割线、切线和导函数，把变化率与图像形状联系起来。',
    topics: ['导数的定义', '可导与连续', '导数的几何意义', '导数与微分的计算', '复合求导', '反函数求导', '隐函数求导', '参数方程求导', '对数求导', '分段函数求导', '高阶导数', '微分中值定理', '单调性与极值', '最值', '凹凸性与拐点', '渐近线', '不等式与根的唯一性', '洛必达法则', '经济学应用'],
    lessonIds: ['derivative-secant', 'derivative-extrema', 'derivative-concavity'],
    limitation: '演示使用受支持的显函数求导规则，部分表达式采用数值近似。不自动证明中值定理、判定所有极值或应用洛必达法则，也不支持隐函数和参数曲线求导。',
  },
  {
    id: 'integral', number: 3, title: '不定积分与定积分',
    description: '用矩形累积理解定积分，再分清有向积分与几何面积。',
    topics: ['原函数与不定积分', '换元积分', '分部积分', '定积分的定义', '定积分的换元与分部积分', '变上限积分', '反常积分', '定积分求面积', '旋转体体积'],
    lessonIds: ['integral-riemann', 'integral-accumulation', 'integral-signed-area'],
    limitation: '当前提供有限区间的黎曼和与数值积分参考值；不生成不定积分、换元或分部积分的符号步骤，也不计算反常积分和旋转体体积。',
  },
  {
    id: 'space-geometry', number: 4, title: '向量代数与空间解析几何',
    description: '在三维空间中转动视角，建立空间点、向量和常见曲面的直觉。',
    topics: ['向量与向量运算', '空间平面方程', '空间直线方程', '曲面方程', '常见二次曲面'],
    lessonIds: [],
    space: { label: '观察球面与空间向量', shape: 'sphere', goal: '拖动空间点的 x、y、z，观察向量 OP 的方向与长度；旋转视角观察球面。' },
    limitation: '三维实验提供球面、水平平面、旋转抛物面和马鞍面，以及空间点和向量 OP；暂不支持任意空间方程、点积与叉积的计算。',
  },
  {
    id: 'multivariable', number: 5, title: '多元函数与重积分',
    description: '先固定一个变量观察截线，再把二维图像联系到三维曲面。',
    topics: ['多元函数', '二元函数的极限与连续', '一阶与二阶偏导数', '复合函数求导', '全微分', '隐函数偏导数', '无条件极值', '条件极值与拉格朗日乘数法', '几何应用', '二重积分与极坐标', '二重积分求体积', '三重积分', '第一类与第二类曲线积分', '格林公式', '曲面积分'],
    lessonIds: ['multivariable-slice'],
    space: { label: '观察抛物面', shape: 'paraboloid', goal: '从不同方向观察 z=(x²+y²)/a，想象固定 x 或 y 时得到的抛物线截线。' },
    limitation: '二维实验只显示预先固定一个变量后的显函数截线，三维实验显示预设曲面；暂不计算偏导、二元极限、重积分、曲线积分或曲面积分。',
  },
  {
    id: 'series', number: 6, title: '无穷级数',
    description: '比较有限多项式与原函数，理解局部近似和部分和的意义。',
    topics: ['常数项级数', '级数的概念', '正项级数', '任意项级数', '幂级数', '求和函数', '幂级数展开', '泰勒公式', '傅里叶级数'],
    lessonIds: ['taylor-sin', 'taylor-exp', 'series-partial-sum'],
    limitation: 'Taylor 演示最多六阶，显示有限多项式与数值点误差；不自动判定级数收敛、计算收敛半径或严格余项界，也不支持傅里叶级数。',
  },
  {
    id: 'differential-equations', number: 7, title: '常微分方程',
    description: '保留教材入口，方便定位下一阶段要学习的知识。',
    topics: ['微分方程的基本概念', '可分离变量方程', '可化为可分离变量的方程', '一阶线性方程', '可降阶方程', '缺 y 与缺 x 的类型', '伯努利方程', '二阶常系数线性方程', '二阶非齐次线性方程'],
    lessonIds: [],
    limitation: '暂无常微分方程专门演示：当前不求解微分方程，也不绘制方向场或解曲线。',
  },
];

export const LEARNING_LESSONS: readonly LearningLesson[] = [
  {
    id: 'function-parameters', chapterId: 'function-limit', title: '拖动参数，读懂函数图像',
    summary: '用一条抛物线观察开口、伸缩与上下平移。',
    formula: 'f(x) = ax² + b', latex: 'a x^2+b', mode: 'graph',
    goal: '把参数 a、b 的变化与图像形状联系起来。',
    action: '先拖动参数 a，试试 1、2、−1；再保持 a 不变，拖动 b。',
    observation: 'a 的正负改变开口方向，|a| 改变陡缓；b 让整条图像上下移动。',
    question: 'a=0 时，图像还是抛物线吗？',
    answer: '不是，此时 f(x)=b，图像是一条水平直线。',
    relatedTopics: ['函数的定义', '函数的性质', '基本初等函数', '参数'],
    viewport: { xMin: -3, xMax: 3, yMin: -4, yMax: 8 },
  },
  {
    id: 'parametric-circle', chapterId: 'function-limit', title: '用一个参数画出圆',
    summary: '参数 t 同时决定两个坐标，圆不必写成一个 y=f(x)。',
    formula: 'x = cos(t), y = sin(t), 0 ≤ t ≤ 6.3',
    latex: String.raw`x=\cos(t),y=\sin(t),0\le t\le 6.3`, mode: 'graph',
    goal: '理解参数方程表达的是平面上的一条轨迹。',
    action: '先看完整轨迹，再把公式末尾的 t 上界 6.3 改成 3.1，观察显示的弧段。',
    observation: '每个 t 对应一个点；0 到 6.3 约走过一周，0 到 3.1 约走过上半圆。',
    question: '为什么不能用一条 y=f(x) 表示整个圆？',
    answer: '例如 x=0 时，圆上既有 y=1，又有 y=−1；单个显函数对同一个 x 只能给出一个 y。',
    relatedTopics: ['参数方程', '函数的定义', '平面曲线'],
    viewport: { xMin: -1.5, xMax: 1.5, yMin: -1.5, yMax: 1.5 },
  },
  {
    id: 'limit-sinc', chapterId: 'function-limit', title: '接近 0，为什么会接近 1？',
    summary: '从左右两侧观察 sin(x)/x，不需要先输入极限符号。',
    formula: 'f(x) = sin(x) / x', latex: String.raw`\frac{\sin(x)}{x}`, mode: 'limit',
    goal: '分清 x 趋近于 0 与直接代入 x=0。',
    action: '保持目标点 c=0，缩小接近距离 h；比较表格中的左右两列。',
    observation: '左右样本都接近 1，而原公式在 x=0 因分母为 0 没有函数值。',
    question: '函数在 0 没有值，是否就一定没有极限？',
    answer: '不是。极限看的是去心邻域里的趋势。这里的理论极限是 1，表格提供数值观察，不能代替证明。',
    limitation: '三角函数的输入以弧度计；保留原式 x≠0 的定义域，面板只展示有限浮点样本，不计算符号极限或证明连续性。',
    relatedTopics: ['函数极限', '重要极限', '无穷小', '等价无穷小'],
    settings: { limit: { enabled: true, c: 0, h: 0.01 } },
    viewport: { xMin: -3, xMax: 3, yMin: -0.2, yMax: 1.4 },
  },
  {
    id: 'continuity-hole', chapterId: 'function-limit', title: '极限存在，函数就连续吗？',
    summary: '观察一条直线上的缺口，区分极限与函数值。',
    formula: 'f(x) = (x² − 1) / (x − 1)', latex: String.raw`\frac{x^2-1}{x-1}`, mode: 'limit',
    goal: '理解连续需要函数值存在，并且与极限相等。',
    action: '保持 c=1，缩小 h；比较左右样本与目标点函数值。',
    observation: 'x≠1 时函数等于 x+1，两侧趋近 2；原公式在 x=1 仍没有定义。',
    question: '约分为 x+1 后，能直接说原函数在 1 连续吗？',
    answer: '不能，约分等式只在 x≠1 时成立。只有另行补定义 f(1)=2，才能得到在 1 连续的新函数。',
    limitation: '实验始终使用原分式及其定义域 x≠1，不会自动补定义缺失点；有限左右样本与候选值不能替代连续性的定义。',
    relatedTopics: ['连续', '可去间断点', '定义域', '函数极限'],
    settings: { limit: { enabled: true, c: 1, h: 0.01 } },
    viewport: { xMin: -1, xMax: 3, yMin: -1, yMax: 5 },
  },
  {
    id: 'limit-jump', chapterId: 'function-limit', title: '左右各自稳定，就有共同极限吗？',
    summary: '把左右两列分开读，比较各自接近的数是否相同。',
    formula: 'f(x) = x / |x|', latex: String.raw`\frac{x}{|x|}`, mode: 'limit',
    goal: '区分单侧趋势与双侧共同趋近同一实数的要求。',
    action: '保持目标点 c=0，把接近距离 h 从 1 改到 0.1、0.01；逐行比较左右两列，先不把两列求平均。',
    observation: '每次缩小距离，左列仍为 −1，右列仍为 1；单列内部很稳定，两列之间的距离却没有缩小。',
    question: '把左右两列的 −1 和 1 平均成 0，能得到原函数在 0 的极限吗？为什么？',
    answer: '不能。x<0 时函数恒为 −1，x>0 时恒为 1，因此左极限是 −1、右极限是 1，不相等，双侧极限不存在。取平均不是极限的定义；在本例中，0 附近的函数值从未接近 0。',
    limitation: '实数定义域为 x≠0；面板显示目标点附近的有限组左右样本，稳定提示与候选值都不是极限证明。',
    relatedTopics: ['函数极限', '左极限与右极限', '极限不存在', '绝对值', '定义域'],
    settings: { limit: { enabled: true, c: 0, h: 0.1 } },
    viewport: { xMin: -2, xMax: 2, yMin: -1.8, yMax: 1.8 },
  },
  {
    id: 'limit-unbounded', chapterId: 'function-limit', title: '两侧一起变大，就是接近一个数吗？',
    summary: '比较同号增长的左右读数，分清无界趋势与有限极限。',
    formula: 'f(x) = 1 / x²', latex: String.raw`\frac{1}{x^2}`, mode: 'limit',
    goal: '区分趋向有限实数、无界增长和目标点函数值。',
    action: '保持 c=0，把 h 从 1 改到 0.5、0.1；观察左右列是否相同，以及同一列在距离每减半时怎样变化。',
    observation: 'h=1 时，每列依次为 1、4、16、64；距离每减半，读数变为原来的 4 倍。两侧同号且相等，读数却一直增大。',
    question: '能把最后一个很大的读数，或者 +∞，填写为 f(0) 或一个有限的极限值吗？',
    answer: '不能。原式在 x=0 没有定义，最后一个样本只是某个非零点的函数值。理论上 x→0 时 1/x²→+∞，表示无界增长，不存在有限实数极限；+∞ 不是实数函数值。任意有限样本也不能单独证明无界增长。',
    limitation: '实数定义域为 x≠0；面板只给有限样本与有限候选值，不计算符号无穷极限。曲线超出视口时，应结合表格读数观察。',
    relatedTopics: ['函数极限', '无穷大', '无穷极限', '有限极限', '定义域'],
    settings: { limit: { enabled: true, c: 0, h: 1 } },
    viewport: { xMin: -2, xMax: 2, yMin: -0.5, yMax: 18 },
  },
  {
    id: 'limit-domain-boundary', chapterId: 'function-limit', title: '左边没有样本，右边还能研究吗？',
    summary: '从平方根函数的定义域端点出发，区分缺失样本与单侧趋势。',
    formula: 'f(x) = √x，实数域 x ≥ 0', latex: String.raw`\sqrt{x}`, mode: 'limit',
    goal: '先检查定义域，再决定从哪些方向研究极限与端点连续性。',
    action: '保持 c=0，把 h 从 1 改到 0.1、0.01；记录右列与目标点值。再把 c 改为 1，保持 h=0.01，比较左右两列。',
    observation: '分别检查左右样本是否有效，比较正侧样本与目标点函数值；移到 c=1 后再比较，并说明两处应从哪些方向研究极限。',
    question: 'c=0 时面板没有共同候选值，能据此说右极限不存在，或函数在定义域左端点不连续吗？',
    answer: '都不能。实数域为 [0,+∞)，理论上右极限为 0，且 f(0)=0，按端点的单侧连续定义，函数在 0 右连续。当前面板按 c±h 同时取样，左侧缺失使其不给共同候选值；这不能否定右极限或定义域内连续性，讨论双侧极限时还要说明所用定义域约定。',
    limitation: '仅研究实数值平方根，输入必须满足 x≥0；当前实验同时取左右样本，不提供单侧极限判定或符号证明。',
    relatedTopics: ['定义域', '右极限', '单侧极限', '端点连续', '连续'],
    settings: { limit: { enabled: true, c: 0, h: 1 } },
    viewport: { xMin: -1, xMax: 3, yMin: -0.5, yMax: 2 },
  },
  {
    id: 'derivative-secant', chapterId: 'derivative', title: '让割线慢慢变成切线',
    summary: '从平均变化率走向一点的瞬时变化率。',
    formula: 'f(x) = x²', latex: 'x^2', mode: 'derivative',
    goal: '理解导数定义中的 Δx 趋近 0。',
    action: '保持 x₀=1，拖动接近程度让 |Δx| 变小，再切换到左侧。',
    observation: '割线斜率是 2+Δx；从左右两侧接近时，读数都趋近切线斜率 2。',
    question: '可以直接把 Δx 设为 0 来计算割线斜率吗？',
    answer: '不能，差商会成为 0/0。导数是 Δx≠0 时差商的极限。',
    relatedTopics: ['导数的定义', '导数的几何意义', '平均变化率', '微分'],
    settings: { derivative: { enabled: true, x0: 1, dx: 1, secant: true, tangent: true, curve: false } },
    viewport: { xMin: -1, xMax: 3, yMin: -1, yMax: 7 },
  },
  {
    id: 'derivative-extrema', chapterId: 'derivative', title: '导数怎样告诉我们哪里增减？',
    summary: '同时观察原函数与导函数，把斜率符号连到单调性。',
    formula: 'f(x) = x³ − 3x', latex: 'x^3-3x', mode: 'derivative',
    goal: '理解导数的符号变化为什么能帮助判断极值。',
    action: '拖动 x₀ 经过 −1 和 1，比较切线斜率与点线导函数的位置。',
    observation: 'f′(x)=3x²−3：在 (−1,1) 为负，两侧为正；−1 附近先增后减，1 附近先减后增。',
    question: '在这两个驻点中，哪个是极大值点？',
    answer: 'x=−1 是极大值点，f(−1)=2；x=1 是极小值点，f(1)=−2。单看导数为 0 还不足以一般地判定极值。',
    relatedTopics: ['单调性', '极值', '驻点', '导数的应用'],
    settings: { derivative: { enabled: true, x0: -1, dx: 0.1, secant: false, tangent: true, curve: true } },
    viewport: { xMin: -2.5, xMax: 2.5, yMin: -6, yMax: 7 },
  },
  {
    id: 'derivative-concavity', chapterId: 'derivative', title: '跟着切线斜率理解凹凸',
    summary: '用 x³ 观察斜率怎样变化，以及拐点为何未必是极值点。',
    formula: 'f(x) = x³', latex: 'x^3', mode: 'derivative',
    goal: '把凹凸变化联系到切线斜率的增减。',
    action: '让 x₀ 从 −1 向 0 移动，再从 0 向 1 移动，观察切线斜率读数。',
    observation: '左侧斜率 3x² 逐渐减小，右侧逐渐增大；曲线在 0 两侧改变弯曲方向。',
    question: 'x=0 的切线水平，为什么这里不是极值点？',
    answer: '函数在 0 两侧仍递增，没有由增到减或由减到增。理论上 f″(x)=6x 在 0 变号，因此 0 是拐点；本演示只显示一阶导数。',
    relatedTopics: ['凹凸性', '拐点', '高阶导数', '极值'],
    settings: { derivative: { enabled: true, x0: -1, dx: 0.1, secant: false, tangent: true, curve: true } },
    viewport: { xMin: -2, xMax: 2, yMin: -4, yMax: 5 },
  },
  {
    id: 'integral-riemann', chapterId: 'integral', title: '把曲线下面分成小矩形',
    summary: '增加分割数，观察黎曼和如何逼近定积分。',
    formula: 'f(x) = x²，积分区间 [0,2]', latex: 'x^2', mode: 'integral',
    goal: '理解定积分由小区间上的贡献累积而成。',
    action: '把分割数 n 从 4 增加到 40，再切换左端点、右端点和中点取样。',
    observation: '在 [0,2] 上 x² 递增，左端点矩形低估、右端点矩形高估；分割加密后差距缩小。',
    question: '这些读数的理论目标值是多少？',
    answer: '由原函数 x³/3 得到 ∫₀²x²dx=8/3。平台的黎曼和与积分参考值都是浮点数值。',
    relatedTopics: ['定积分的定义', '黎曼和', '原函数', '面积'],
    settings: { integral: { enabled: true, a: 0, b: 2, n: 4, method: 'left', rectangles: true, area: true } },
    viewport: { xMin: -0.5, xMax: 2.8, yMin: -0.5, yMax: 5 },
  },
  {
    id: 'integral-accumulation', chapterId: 'integral', title: '移动上限，观察累积量',
    summary: '固定下限为 0，观察积分上限 b 改变时的数值。',
    formula: 'f(x) = x，观察 ∫₀ᵇx dx', latex: 'x', mode: 'integral',
    goal: '建立变上限积分表示累积量的直觉。',
    action: '只拖动积分终点 b，依次试 0、1、2；比较阴影与数值积分参考值。',
    observation: 'b=0、1、2 时，理论累积量分别为 0、1/2、2；上限每次增加同样长度，新增面积并不相同。',
    question: '上限从 1 到 2，为什么新增面积超过从 0 到 1？',
    answer: '后一段区间上 f(x)=x 更高，单位宽度贡献更多。理论累积函数是 b²/2；当前演示更新定积分数值，并不自动绘制这个累积函数。',
    relatedTopics: ['变上限积分', '定积分', '微积分基本定理'],
    settings: { integral: { enabled: true, a: 0, b: 1, n: 12, method: 'midpoint', rectangles: true, area: true } },
    viewport: { xMin: -0.5, xMax: 3, yMin: -0.5, yMax: 3 },
  },
  {
    id: 'integral-signed-area', chapterId: 'integral', title: '积分是 0，面积也一定是 0 吗？',
    summary: '观察 x 轴上下的贡献如何抵消。',
    formula: 'f(x) = x，积分区间 [−1,1]', latex: 'x', mode: 'integral',
    goal: '分清有向定积分与曲线围出的几何面积。',
    action: '比较正贡献、负贡献与总和，再点击交换积分方向。',
    observation: '两侧三角形各有面积 1/2，但有向贡献为 −1/2 与 1/2，总和为 0。',
    question: '曲线与 x 轴之间的总几何面积是多少？',
    answer: '面积为 1，要把两侧贡献的绝对值相加。交换积分方向会改变积分符号，但不会改变阴影区域的几何面积。',
    relatedTopics: ['定积分求面积', '定积分的性质', '有向积分'],
    settings: { integral: { enabled: true, a: -1, b: 1, n: 8, method: 'midpoint', rectangles: true, area: true } },
    viewport: { xMin: -1.5, xMax: 1.5, yMin: -1.5, yMax: 1.5 },
  },
  {
    id: 'multivariable-slice', chapterId: 'multivariable', title: '先固定一个变量，再观察截线',
    summary: '把 f(x,y)=x²+y² 的第二个变量固定为 1，得到单变量函数。',
    formula: '固定 y=1：g(x) = x² + 1', latex: 'x^2+1', mode: 'derivative',
    goal: '理解“对 x 变化、保持另一个变量不变”的观察方式。',
    action: '拖动 x₀ 观察截线的切线。此处图上的纵轴表示 g(x)，原二元函数的 y 已固定为 1。',
    observation: '截线是一条上移 1 的抛物线，沿 x 方向的斜率是 2x；在三维入口中可观察对应抛物面。',
    question: '只观察这一条截线，能证明二元函数的极限存在吗？',
    answer: '不能，二元极限要考虑所有趋近路径。一条截线只反映固定另一个变量后的变化；这里没有执行二元极限或偏导数计算。',
    relatedTopics: ['多元函数', '偏导数的概念', '截线', '二元极限'],
    settings: { derivative: { enabled: true, x0: 1, dx: 0.1, secant: false, tangent: true, curve: false } },
    viewport: { xMin: -3, xMax: 3, yMin: -1, yMax: 8 },
  },
  {
    id: 'taylor-sin', chapterId: 'series', title: '用多项式接近正弦函数',
    summary: '比较一阶、三阶、五阶多项式在原点附近的近似。',
    formula: 'f(x) = sin(x)', latex: String.raw`\sin(x)`, mode: 'taylor',
    goal: '理解 Taylor 多项式是围绕展开中心构造的局部近似。',
    action: '保持中心 a=0，把阶数 n 调到 1、3、5；再拖动检查点偏移，比较点误差。',
    observation: '一阶是 x，三阶加入 −x³/6，五阶再加入 x⁵/120；靠近 0 时通常很贴合。',
    question: '在 0 展开时，为什么二阶与一阶多项式相同？',
    answer: '因为 sin 的二阶导数在 0 为 0，二次项系数为 0。多一个阶数不一定增加非零项。',
    relatedTopics: ['泰勒公式', '幂级数展开', '局部近似', '高阶导数'],
    settings: { taylor: { enabled: true, center: 0, order: 3, offset: 0.5, errorCurve: false } },
    viewport: { xMin: -3, xMax: 3, yMin: -2, yMax: 2 },
  },
  {
    id: 'taylor-exp', chapterId: 'series', title: '每一阶都参与的指数展开',
    summary: '观察 exp(x) 的多项式系数，以及检查点离中心变远的影响。',
    formula: 'f(x) = exp(x)', latex: String.raw`\exp(x)`, mode: 'taylor',
    goal: '把各阶导数与 Taylor 系数 1/k! 联系起来。',
    action: '保持中心 a=0，逐步增加阶数；在偏移 0.5 与 2 处比较点误差。',
    observation: '系数依次为 1、1、1/2、1/6……；同一多项式在不同检查点的误差不同。',
    question: '为什么指数函数的二次项系数是 1/2，而不是 1？',
    answer: '虽然二阶导数在 0 为 1，但 Taylor 系数还要除以 2!，所以是 1/2。平台最多显示六阶有限多项式。',
    relatedTopics: ['泰勒公式', '指数函数', '幂级数', '点误差'],
    settings: { taylor: { enabled: true, center: 0, order: 3, offset: 0.5, errorCurve: false } },
    viewport: { xMin: -2, xMax: 2.5, yMin: -1, yMax: 9 },
  },
  {
    id: 'series-partial-sum', chapterId: 'series', title: '几何级数：先看有限部分和',
    summary: '用六项多项式的图像观察部分和，先分清“有限”与“无穷”。',
    formula: 'S₅(x) = 1 + x + x² + x³ + x⁴ + x⁵', latex: '1+x+x^2+x^3+x^4+x^5', mode: 'graph',
    goal: '理解有限部分和在任何实数处都有值，但这不代表无穷级数收敛。',
    action: '观察 x=0.5、1 附近的图像；把公式末尾的 +x^5 删除，比较五项与六项部分和的变化。',
    observation: '六项和在 x=0.5 时为 1.96875，在 x=1 时为 6；删去末项后分别变为 1.9375 和 5。',
    question: '有限部分和在 x=1 有值，是否意味着无穷级数在这里也收敛？',
    answer: '不是。x=1 时，每增加一项就多 1，无穷级数发散。理论上 ∑xᵏ 仅在 |x|<1 收敛到 1/(1−x)；这里仅绘制有限部分和，有限比较不能判定收敛。',
    relatedTopics: ['几何级数', '常数项级数', '幂级数', '部分和', '收敛区间'],
    viewport: { xMin: -1.5, xMax: 1.5, yMin: -5, yMax: 8 },
  },
];
