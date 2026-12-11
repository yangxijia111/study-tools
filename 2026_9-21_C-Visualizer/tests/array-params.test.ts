import { describe, expect, it } from 'vitest';
import { compileErr, runSrc } from './helpers';

describe('一维数组形参', () => {
  it('冒泡排序通过形参修改调用者的原数组', async () => {
    const r = await runSrc(`
      void BubbleSort(int a[], int n) {
        int i, j, temp;
        for (i = 0; i < n - 1; i++) {
          for (j = 0; j < n - 1 - i; j++) {
            if (a[j] > a[j + 1]) {
              temp = a[j]; a[j] = a[j + 1]; a[j + 1] = temp;
            }
          }
        }
      }
      int main() {
        int a[5] = {5, 2, 4, 1, 3};
        BubbleSort(a, 5);
        printf("%d %d %d %d %d", a[0], a[1], a[2], a[3], a[4]);
        return 0;
      }
    `);
    expect(r.ok).toBe(true);
    expect(r.output).toBe('1 2 3 4 5');
    expect(r.steps.some((step) => step.snapshot.callStack.some((frame) => frame.functionName === 'BubbleSort'))).toBe(true);
  });

  it('形参声明长度不限制传入数组，允许转发和元素地址', async () => {
    const r = await runSrc(`
      void set(int a[1]) { a[1] = 8; }
      void forward(int a[]) { set(a); }
      int main() {
        int a[3] = {1, 2, 3};
        forward(a);
        int *p = &a[1];
        p[-1] = 6;
        return 0;
      }
    `);
    expect(r.ok).toBe(true);
    const snap = r.steps.at(-1)!.snapshot;
    const array = snap.scopes.flatMap((scope) => scope.vars).find((v) => v.name === 'a')!;
    expect([0, 1, 2].map((i) => snap.cells[array.address! + i].value)).toEqual([6, 8, 3]);
  });

  it('错误的元素类型、真实数组越界与空指针不会静默通过', async () => {
    const errors = await compileErr('void f(int a[]) { a[0] = 1; } int main() { double a[2]; f(a); return 0; }');
    expect(errors.some((error) => error.message.includes('指针类型不匹配'))).toBe(true);
    const outOfBounds = await runSrc('void f(int a[]) { a[2] = 1; } int main() { int a[2]; int adjacent = 4; f(a); return 0; }');
    expect(outOfBounds.errorCode()).toBe('E_ARRAY_BOUND');
    const nullPointer = await runSrc('void f(int a[]) { a[0] = 1; } int main() { int *p = 0; f(p); return 0; }');
    expect(nullPointer.errorCode()).toBe('E_NULL_DEREF');
  });
});
