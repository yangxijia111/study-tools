/**
 * P4 阶段占位页面：后续 Phase（P5-P11）逐步替换为完整实现。
 * Home/Structures/Algorithms 提供基础内容；Lab/Coding/Bank/WrongBook/Stats/Settings/Search 为占位。
 */
import { Link } from 'react-router-dom';
import { CHAPTERS } from '../content';
import { SORT_METAS } from '../core/algorithms/sorting-codes';
import { useAppStore } from '../ui/AppStore';

export function HomePage(): React.ReactElement {
  const { progress } = useAppStore();
  const latest = CHAPTERS.filter((chapter) => progress[chapter.id]?.status === 'learning')
    .sort((a, b) => progress[b.id]!.lastVisitAt - progress[a.id]!.lastVisitAt)[0];
  const next = latest ?? CHAPTERS.find((chapter) => progress[chapter.id]?.status !== 'done');
  const doneCount = CHAPTERS.filter((chapter) => progress[chapter.id]?.status === 'done').length;
  const section = latest ? latest.sections[progress[latest.id]?.maxSectionIndex ?? 0] : undefined;
  const courseLink = next ? `/course/${next.id}${section ? `?section=${section.kind}` : ''}` : '/course';

  return (
    <div className="page structure-home">
      <section className="panel structure-start">
        <div>
          <h1>学习 C 数据结构</h1>
          <p className="page-lead">先学会读结构体和指针，再在实验中观察节点怎么变化，最后用题目和代码检验理解。</p>
          {next && <p className="structure-recommendation"><strong>第 {next.id} 章 · {next.title}</strong>{section && <span>{section.title}</span>}</p>}
          <div className="structure-start-actions">
            <Link className="btn primary" to={courseLink}>{latest ? '继续上次学习' : next?.id === 0 ? '开始第一章 ↗' : next ? '学习下一章' : '复习课程'}</Link>
            {next && <Link className="btn" to="/course">浏览课程目录</Link>}
          </div>
        </div>
        <div className="structure-progress-panel">
          <span>课程完成度</span>
          <strong>{doneCount} / {CHAPTERS.length} 章</strong>
          <progress className="course-progress" value={doneCount} max={CHAPTERS.length} aria-label="课程完成度" />
          <Link to="/stats">查看学习统计 →</Link>
        </div>
      </section>
      <section aria-labelledby="structure-practice-title">
        <h2 id="structure-practice-title" className="structure-home-heading">学完小节后，动手巩固</h2>
        <div className="structure-practice-grid">
          <article className="home-card">
            <h3>看一次操作</h3>
            <p>修改数据，单步观察指针、节点或数组怎样变化。</p>
            <Link className="btn" to="/lab">打开可视化实验室 →</Link>
          </article>
          <article className="home-card">
            <h3>做几道章节题</h3>
            <p>按章节选题，提交后查看解析，错题会收进错题本。</p>
            <Link className="btn" to="/bank">打开题库 →</Link>
          </article>
          <article className="home-card">
            <h3>亲手写一遍 C 代码</h3>
            <p>按函数签名补全实现，再运行用例核对输出。</p>
            <Link className="btn" to="/coding">打开代码练习 →</Link>
          </article>
        </div>
      </section>
    </div>
  );
}

export function StructuresPage(): React.ReactElement {
  const items = [
    { ch: 2, name: '顺序表', desc: '连续内存 + size/capacity，随机访问 O(1)', tag: '数组' },
    { ch: 3, name: '单链表', desc: '节点 + next 指针，定位后插删 O(1)', tag: '链式' },
    { ch: 4, name: '双向链表', desc: 'prev + next，找前驱 O(1)', tag: '链式' },
    { ch: 5, name: '栈', desc: '后进先出 LIFO，push/pop O(1)', tag: '受限线性' },
    { ch: 6, name: '队列', desc: '先进先出 FIFO，循环队列取模回绕', tag: '受限线性' },
    { ch: 7, name: '数组与字符串', desc: '连续内存、\\0 结尾、二维拉平', tag: '基础' },
    { ch: 8, name: '二叉树', desc: '层次结构 + 递归遍历', tag: '树' },
    { ch: 9, name: 'BST', desc: '左小右大，按树高查找', tag: '树' },
    { ch: 10, name: '堆', desc: '完全二叉树存数组，O(1) 取最值', tag: '树' },
    { ch: 11, name: '图', desc: '顶点+边，邻接矩阵/表，DFS/BFS', tag: '图' },
  ];
  return (
    <div className="page">
      <h1>数据结构</h1>
      <p className="page-lead">建议先学顺序表和链表，再学习树与图。点击条目进入对应章节。</p>
      {[{ title: '线性结构', items: items.filter(({ ch }) => ch < 8) }, { title: '树与图', items: items.filter(({ ch }) => ch >= 8) }].map((group) => (
        <section className="structure-catalog-section" key={group.title}>
          <h2>{group.title}</h2>
          <div className="ds-grid">
            {group.items.map((it) => (
              <Link key={it.ch} to={`/course/${it.ch}`} className="ds-card">
                <span className="ds-tag">{it.tag}</span>
                <strong>{it.name}</strong>
                <span>{it.desc}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function AlgorithmsPage(): React.ReactElement {
  return (
    <div className="page">
      <h1>算法</h1>
      <p className="page-lead">先掌握查找和排序的基本步骤，再用实验比较执行过程。</p>
      <section className="structure-catalog-section">
        <h2>查找</h2>
        <div className="ds-grid">
          <Link to="/course/12" className="ds-card"><strong>顺序查找</strong><span>阅读课程 · O(n)，输入可无序</span></Link>
          <Link to="/lab?chapter=13&mode=search" className="ds-card"><strong>二分查找</strong><span>运行动画 · O(log n)，输入需有序</span></Link>
        </div>
      </section>
      <section className="structure-catalog-section">
        <header><h2>排序</h2><Link className="btn" to="/course/13">阅读排序课程 →</Link></header>
        <div className="ds-grid">
          {Object.values(SORT_METAS).map((m) => (
            <Link key={m.id} to={`/lab?chapter=13&sort=${m.id}`} className="ds-card">
              <strong>{m.name}</strong>
              <span>平均 {m.timeAvg} · {m.stable ? '稳定' : '不稳定'} · {m.feature}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LabPage(): React.ReactElement {
  return (
    <div className="page">
      <h1>可视化实验室</h1>
      <p className="page-lead">（P5-P7 开发中）数组、链表、栈、队列、树、BST、堆、图、排序的互动实验将在此开放。</p>
    </div>
  );
}

export function BankPage(): React.ReactElement {
  return (
    <div className="page">
      <h1>题库</h1>
      <p className="page-lead">（P8 开发中）章节练习与判分将在此开放。</p>
    </div>
  );
}

export function SearchPage(): React.ReactElement {
  return (
    <div className="page">
      <h1>搜索</h1>
      <p className="page-lead">（P10 开发中）知识点 / 数据结构 / 算法 / 题目的全局搜索。</p>
    </div>
  );
}
