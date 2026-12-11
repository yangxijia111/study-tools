/**
 * 左侧导航：顶部页面入口 + 算法分类与列表（注册表驱动）。
 * 算法条目旁显示掌握度状态点（学习中蓝 / 接近掌握黄 / 已掌握绿 / 未开始灰）。
 */
import { useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { SORTING_COMPARE_LINK } from '../../core/learning/sortingPath';
import { CATEGORIES, algorithmsByCategory, getAlgorithm } from '../../core/registry';
import { useLearningProfile } from '../hooks/useLearningProfile';
import { computeMastery } from '../../core/progress/mastery';
import type { MasteryLevel } from '../../core/progress/mastery';

const DOT_CLASS: Partial<Record<MasteryLevel, string>> = {
  learning: 'is-started',
  practicing: 'is-started',
  almost: 'is-started is-almost',
  mastered: 'is-started is-mastered',
};

const LEVEL_LABEL: Record<MasteryLevel, string> = {
  'not-started': '未开始',
  learning: '学习中',
  practicing: '练习中',
  almost: '接近掌握',
  mastered: '已掌握',
};

const SORTING_COMPARE_NAME = '排序比较模式';

export function Sidebar() {
  const navigate = useNavigate();
  const { key, pathname } = useLocation();
  const navigationKey = `${key}:${pathname}`;
  const [, , algorithmId] = pathname.split('/');
  const activeCategory = pathname === SORTING_COMPARE_LINK ? 'sorting' : getAlgorithm(algorithmId ?? '')?.meta.category;
  const profile = useLearningProfile();
  const [query, setQuery] = useState('');
  const [groupToggles, setGroupToggles] = useState<{ key: string; open: Partial<Record<string, boolean>> }>();
  const keyword = query.trim().toLocaleLowerCase();
  const compareMatches = `${SORTING_COMPARE_NAME} 排序对比 compare sorting`.includes(keyword);
  const groups = CATEGORIES.map((category) => ({
    category,
    algorithms: algorithmsByCategory(category.id).filter(({ meta }) =>
      `${meta.name} ${meta.enName} ${category.name}`.toLocaleLowerCase().includes(keyword),
    ),
    showCompare: category.id === 'sorting' && compareMatches,
  })).filter(({ algorithms, showCompare }) => algorithms.length > 0 || showCompare);
  const levels = useMemo(() => {
    const out = new Map<string, MasteryLevel>();
    for (const cat of CATEGORIES) {
      for (const entry of algorithmsByCategory(cat.id)) {
        const p = profile.progress[entry.meta.id];
        out.set(entry.meta.id, p ? computeMastery(p).level : 'not-started');
      }
    }
    return out;
  }, [profile]);

  return (
    <nav className="sidebar" aria-label="站点导航">
      <label className="compact-algorithm-picker">
        <span>快速导航</span>
        <select aria-label="快速导航" value="" onChange={(event) => { if (event.target.value) navigate(event.target.value); }}>
          <option value="">选择算法或学习页面…</option>
          <option value="/">首页</option><option value="/learn">学习路线</option><option value="/challenges">算法挑战</option><option value="/progress">学习进度</option><option value="/glossary">术语表</option><option value="/complexity">复杂度</option>
          {CATEGORIES.map((category) => (
            <optgroup key={category.id} label={category.name}>
              {algorithmsByCategory(category.id).map((algorithm) => (
                <option key={algorithm.meta.id} value={`/${category.id}/${algorithm.meta.id}`}>{algorithm.meta.name}</option>
              ))}
              {category.id === 'sorting' && <option value={SORTING_COMPARE_LINK}>{SORTING_COMPARE_NAME}</option>}
            </optgroup>
          ))}
        </select>
      </label>
      <NavLink to="/" className={({ isActive }) => `sidebar-home${isActive ? ' is-active' : ''}`}>
        首页
      </NavLink>
      <NavLink to="/learn" className={({ isActive }) => `sidebar-link sidebar-feature${isActive ? ' is-active' : ''}`}>
        🎓 学习路线
      </NavLink>
      <NavLink to="/challenges" className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}>
        ⚡ 挑战
      </NavLink>
      <NavLink to="/progress" className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}>
        📈 进度
      </NavLink>
      <NavLink to="/glossary" className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}>
        📖 术语表
      </NavLink>
      <NavLink to="/complexity" className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}>
        📊 复杂度
      </NavLink>
      <label className="sidebar-search">
        <span>算法目录</span>
        <input type="search" aria-label="搜索算法" placeholder="搜索名称 / 英文…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {keyword && groups.length === 0 && <p className="sidebar-empty" role="status">没有匹配的算法，试试其他关键词。</p>}
      {groups.map(({ category, algorithms, showCompare }) => {
        const toggled = groupToggles?.key === navigationKey ? groupToggles.open[category.id] : undefined;
        const open = toggled ?? (category.id === activeCategory);
        const listId = `sidebar-category-${category.id}`;
        return (
          <div key={category.id} className="sidebar-group">
            {!keyword ? (
              <button
                type="button"
                className="sidebar-sort-toggle"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setGroupToggles((current) => ({
                  key: navigationKey,
                  open: { ...(current?.key === navigationKey ? current.open : {}), [category.id]: !open },
                }))}
              >
                {category.name}
                <span className="sidebar-sort-chevron" aria-hidden="true" />
              </button>
            ) : <div className="sidebar-group-title">{category.name}</div>}
            <ul id={listId} hidden={!keyword && !open}>
              {algorithms.map((a) => {
                const level = levels.get(a.meta.id) ?? 'not-started';
                return (
                  <li key={a.meta.id}>
                    <NavLink to={`/${category.id}/${a.meta.id}`} className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}>
                      <span
                        className={`sidebar-state-dot${DOT_CLASS[level] ? ` ${DOT_CLASS[level]}` : ''}`}
                        aria-label={LEVEL_LABEL[level]}
                      />
                      {a.meta.name}
                    </NavLink>
                  </li>
                );
              })}
              {showCompare && (
                <li className={algorithms.length ? 'sidebar-sort-compare' : undefined}>
                  <NavLink to={SORTING_COMPARE_LINK} className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}>
                    {SORTING_COMPARE_NAME}
                  </NavLink>
                </li>
              )}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
