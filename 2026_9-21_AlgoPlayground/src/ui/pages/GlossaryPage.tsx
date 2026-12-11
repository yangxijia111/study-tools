/**
 * 术语表页（/glossary）：全部术语索引，卡片式展示。
 */
import { GLOSSARY_TERMS } from '../../core/learning/glossary';
import { getAlgorithm } from '../../core/registry';
import { useState } from 'react';
import { Link } from 'react-router-dom';

export default function GlossaryPage() {
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLocaleLowerCase();
  const terms = GLOSSARY_TERMS.filter((term) => `${term.term} ${term.en} ${term.definition}`.toLocaleLowerCase().includes(keyword));
  return (
    <div className="glossary-page">
      <header className="learn-head">
        <h1>术语表</h1>
        <p>{GLOSSARY_TERMS.length} 个核心术语。概念课中的虚线词可直接点击查看解释。</p>
      </header>
      <div className="algorithm-page-filters">
        <label>
          查术语
          <input type="search" value={query} placeholder="输入中文或英文，如 pivot" onChange={(event) => setQuery(event.target.value)} />
        </label>
        {keyword && <p role="status">{terms.length ? `找到 ${terms.length} 个术语` : '未找到匹配的术语。'}</p>}
      </div>
      <div className="glossary-grid">
        {terms.map((t) => (
          <section key={t.id} className="card glossary-card" aria-label={t.term}>
            <h2>
              {t.term}
              <span className="term-pop-en">{t.en}</span>
            </h2>
            <p>{t.definition}</p>
            {t.example ? <p className="glossary-example">例：{t.example}</p> : null}
            {t.related && t.related.length > 0 ? (
              <p className="glossary-related">
                相关算法：
                {t.related.map((algoId) => {
                  const entry = getAlgorithm(algoId);
                  return entry ? (
                    <Link key={algoId} to={`/${entry.meta.category}/${entry.meta.id}`}>
                      {entry.meta.name}
                    </Link>
                  ) : null;
                })}
              </p>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
