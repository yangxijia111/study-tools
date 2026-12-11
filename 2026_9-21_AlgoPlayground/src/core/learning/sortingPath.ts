export const SORTING_GUIDE_LINK = '/?section=sorting';
export const SORTING_COMPARE_LINK = '/compare';

export const SORTING_STAGES = [
  {
    id: 'basics',
    title: '基础排序',
    description: '观察每一轮如何比较、交换或移动元素。',
    courses: [
      { id: 'bubble-sort', focus: '比较相邻元素，把大数逐步移到末尾' },
      { id: 'selection-sort', focus: '从未排序区选出最小值，放到前面' },
      { id: 'insertion-sort', focus: '把当前元素插进前面已排好的一段' },
    ],
  },
  {
    id: 'advanced',
    title: '进阶排序',
    description: '学习如何拆分数组，或借助堆找出最大值。',
    courses: [
      { id: 'merge-sort', focus: '把数组分成两半，再合并有序小段' },
      { id: 'quick-sort', focus: '选一个基准，把元素分到基准两侧' },
      { id: 'heap-sort', focus: '把堆顶最大值移到末尾，再调整堆' },
    ],
  },
] as const;

export const SORTING_COURSES = SORTING_STAGES.flatMap(({ courses }) => [...courses]);

export function sortingCourseLink(id: string): string {
  return `/sorting/${id}`;
}
