import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CATEGORIES, algorithmsByCategory, getAlgorithm } from '../../core/registry';
import {
  SORTING_COMPARE_LINK,
  SORTING_COURSES,
  SORTING_STAGES,
  sortingCourseLink,
} from '../../core/learning/sortingPath';
import { WelcomeCard } from '../components/WelcomeCard';
import { useLearningProfile } from '../hooks/useLearningProfile';
import '../../styles/sorting-home.css';

export default function Home() {
  const { progress, settings } = useLearningProfile();
  const [searchParams] = useSearchParams();
  const guideHeading = useRef<HTMLHeadingElement>(null);
  const showGuide = searchParams.get('section') === 'sorting';

  useEffect(() => {
    const heading = guideHeading.current;
    if (!heading || !settings.welcomeDone) return;
    if (!showGuide) {
      const main = heading.closest('main');
      if (main) main.scrollTop = 0;
      return;
    }
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: 'start' });
  }, [showGuide, settings.welcomeDone]);

  const watchedCount = SORTING_COURSES.filter(({ id }) => progress[id]?.animationWatched).length;
  const nextCourse = SORTING_COURSES.find(({ id }) => !progress[id]?.animationWatched);
  const nextName = nextCourse && getAlgorithm(nextCourse.id)?.meta.name;
  const startLabel = !nextCourse
    ? '做排序对比练习'
    : `${watchedCount > 0 ? '继续学习' : '开始第一课'} · ${nextName ?? nextCourse.id}`;

  return (
    <div className="home sorting-home">
      <WelcomeCard />
      <section className="sorting-intro" aria-labelledby="sorting-intro-title">
        <div className="sorting-intro-copy">
          <h1 id="sorting-intro-title">从排序开始学算法</h1>
          <p>先用冒泡排序看懂一次比较和交换，再学习其他排序方法，最后用同一组数据做对比。</p>
          <div className="sorting-intro-actions">
            <Link className="btn btn-primary" to={nextCourse ? sortingCourseLink(nextCourse.id) : SORTING_COMPARE_LINK}>
              {startLabel} <span aria-hidden="true">→</span>
            </Link>
            <Link className="btn" to="/learn">完整学习路线</Link>
          </div>
        </div>
        <figure className="sorting-example">
          <figcaption>冒泡排序的一步</figcaption>
          <div className="sorting-example-flow">
            <div className="sorting-example-state">
              <span>交换前</span>
              <div className="sorting-example-values"><b>5</b><b>2</b><span>4</span></div>
            </div>
            <span className="sorting-example-arrow" aria-hidden="true">→</span>
            <div className="sorting-example-state">
              <span>交换后</span>
              <div className="sorting-example-values"><b>2</b><b>5</b><span>4</span></div>
            </div>
          </div>
        </figure>
      </section>

      <section className="sorting-guide" aria-labelledby="sorting-guide-title">
        <header className="sorting-guide-header">
          <h2 id="sorting-guide-title" tabIndex={-1} ref={guideHeading}>排序学习顺序</h2>
          <span>{watchedCount > 0 ? `已看完 ${watchedCount} / ${SORTING_COURSES.length} 节动画` : `${SORTING_COURSES.length} 节动画 · 1 次对比练习`}</span>
        </header>
        <div className="sorting-stages">
          {SORTING_STAGES.map((stage, index) => {
            const firstLessonIndex = SORTING_COURSES.indexOf(stage.courses[0]);
            return (
              <section key={stage.id} className="sorting-stage" aria-labelledby={`sorting-${stage.id}`}>
                <header className="sorting-stage-header">
                  <span className="sorting-stage-number" aria-hidden="true">{index + 1}</span>
                  <div>
                    <h3 id={`sorting-${stage.id}`}>{stage.title}</h3>
                    <p>{stage.description}</p>
                  </div>
                </header>
                <ol start={firstLessonIndex + 1} className="sorting-courses" role="list">
                  {stage.courses.map((course, lessonIndex) => (
                    <li key={course.id}>
                      <Link to={sortingCourseLink(course.id)} className="sorting-course">
                        <span className="sorting-course-number" aria-hidden="true">
                          {String(firstLessonIndex + lessonIndex + 1).padStart(2, '0')}
                        </span>
                        <span className="sorting-course-copy">
                          <strong>{getAlgorithm(course.id)?.meta.name ?? course.id}</strong>
                          <span>{course.focus}</span>
                        </span>
                        {progress[course.id]?.animationWatched && <span className="sorting-watched">已看完</span>}
                        <span className="sorting-course-arrow" aria-hidden="true">›</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
        <section className="sorting-practice" aria-labelledby="sorting-practice-title">
          <div className="sorting-stage-header">
            <span className="sorting-stage-number" aria-hidden="true">3</span>
            <div>
              <h3 id="sorting-practice-title">对比练习</h3>
              <p>用同一组数据同步播放最多三种算法，比较它们的步数、比较次数和交换次数。</p>
            </div>
          </div>
          <Link className="btn" to={SORTING_COMPARE_LINK}>进入排序对比 <span aria-hidden="true">→</span></Link>
        </section>
      </section>

      <section className="sorting-library" aria-labelledby="other-algorithms-title">
        <h2 id="other-algorithms-title">探索其他算法</h2>
        <div className="home-grid">
          {CATEGORIES.filter(({ id }) => id !== 'sorting').map((category) => {
            const algorithms = algorithmsByCategory(category.id);
            if (algorithms.length === 0) return null;
            return (
              <section key={category.id} className="card home-card">
                <h3>{category.name}</h3>
                <ul>
                  {algorithms.map(({ meta }) => (
                    <li key={meta.id}>
                      <Link to={`/${category.id}/${meta.id}`}>
                        {meta.name}
                        <span className="home-card-sub">{meta.enName}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}
