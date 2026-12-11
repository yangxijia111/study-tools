import { describe, expect, it } from 'vitest';
import { compileErr, runSrc } from './helpers';

describe('固定数组元素数量的 sizeof 表达式', () => {
  it('计算数组长度且不读取未初始化元素', async () => {
    const result = await runSrc('int main(void) { int a[3]; int n = sizeof(a) / sizeof(a[0]); printf("%d", n); return 0; }');
    expect(result.ok).toBe(true);
    expect(result.output).toBe('3');
  });
  it('处理外层括号并按声明时的作用域查找数组', async () => {
    const result = await runSrc('int main(void) { int a[4]; { int a[2]; int n = (sizeof(a) / sizeof(a[0])); printf("%d", n); } return 0; }');
    expect(result.ok).toBe(true);
    expect(result.output).toBe('2');
  });
  it('不能把指针形参误认为数组；其他 sizeof 形式及含副作用下标不假装支持', async () => {
    for (const source of [
      'int f(int a[]) { int n = sizeof(a) / sizeof(a[0]); return n; } int main(void) { return 0; }',
      'int main(void) { int a[3]; int i = 0; int n = sizeof(a) / sizeof(a[i++]); return n; }',
      'int main(void) { int a[3]; int n = sizeof(a); return n; }',
      'int main(void) { int a[3]; int n = sizeof(a) / sizeof(a[0]) - 5; return n; }',
    ]) {
      const errors = await compileErr(source);
      expect(errors.some((error) => error.code === 'E_UNSUPPORTED')).toBe(true);
    }
  });
});
