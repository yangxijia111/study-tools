/**
 * 编程题定义（任务书第十五节 ≥9 题；当前 10 道基础 + 10 道教材扩展）：
 * 题面/签名/模板/测试用例/参考答案/判题 harness。
 */

export interface CodingTestCase {
  stdin: string;
  expected: string;
  explanation?: string;
}

export interface CodingProblem {
  id: string;
  title: string;
  chapter: number;
  difficulty: 1 | 2 | 3;
  statement: string;
  /** 函数签名（用户需要实现的） */
  signature: string;
  /** 初始模板（含结构体定义与函数骨架） */
  template: string;
  testCases: CodingTestCase[];
  timeLimitMs?: number;
  referenceSolution: string;
  /** 判题 harness：读取输入、调用用户函数、打印输出 */
  harness: string;
  tags: string[];
}

/** 公共输入读取头（harness 用） */
const READ_INT = `
#include <stdio.h>
int readInt(void) {
    int v;
    if (scanf("%d", &v) != 1) return 0;
    return v;
}
`;

export const CODING_PROBLEMS: CodingProblem[] = [
  {
    id: 'p-seqlist-insert',
    title: '顺序表插入',
    chapter: 2,
    difficulty: 1,
    statement:
      '实现顺序表插入函数。第一行输入 n 和初始元素（n 个整数），第二行输入 pos 和 value。插入成功输出插入后的顺序表（空格分隔），越界输出 -1。\n数据范围：0 ≤ n ≤ 1000，pos ∈ [-1, n+1]。',
    signature: 'int seqListInsert(SeqList *L, int pos, int value);',
    template: `#include <stdio.h>
#include <stdlib.h>

#define MAXN 2000

typedef struct {
    int data[MAXN];
    int size;
} SeqList;

/* 在下标 pos 处插入 value；成功返回 0，越界返回 -1 */
int seqListInsert(SeqList *L, int pos, int value) {
    /* TODO: 在这里写你的代码 */
    return 0;
}
`,
    testCases: [
      { stdin: '3\n10 20 30\n1 15\n', expected: '10 15 20 30', explanation: '中间插入' },
      { stdin: '3\n10 20 30\n0 5\n', expected: '5 10 20 30' },
      { stdin: '3\n10 20 30\n3 99\n', expected: '10 20 30 99' },
      { stdin: '2\n1 2\n5 9\n', expected: '-1', explanation: 'pos > size 越界' },
      { stdin: '2\n1 2\n-1 9\n', expected: '-1' },
      { stdin: '0\n\n0 7\n', expected: '7' },
    ],
    referenceSolution: `#include <stdio.h>

#define MAXN 2000

typedef struct {
    int data[MAXN];
    int size;
} SeqList;

int seqListInsert(SeqList *L, int pos, int value) {
    if (pos < 0 || pos > L->size) {
        return -1;
    }
    for (int i = L->size - 1; i >= pos; i--) {
        L->data[i + 1] = L->data[i];
    }
    L->data[pos] = value;
    L->size = L->size + 1;
    return 0;
}`,
    harness: `${READ_INT}
int main(void) {
    SeqList L;
    L.size = 0;
    int n = readInt();
    for (int i = 0; i < n; i++) {
        L.data[L.size++] = readInt();
    }
    int pos = readInt();
    int value = readInt();
    if (seqListInsert(&L, pos, value) != 0) {
        printf("-1\\n");
        return 0;
    }
    for (int i = 0; i < L.size; i++) {
        printf(i == 0 ? "%d" : " %d", L.data[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['顺序表', '插入'],
  },
  {
    id: 'p-list-pushback',
    title: '单链表尾插',
    chapter: 3,
    difficulty: 1,
    statement: '实现带头节点单链表的尾插。输入第一行 n，第二行 n 个整数依次尾插；输出链表（空格分隔）。',
    signature: 'int listPushBack(Node *head, int value);',
    template: `#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int data;
    struct Node *next;
} Node;

/* 尾插：新节点接到链表末尾；成功返回 0 */
int listPushBack(Node *head, int value) {
    /* TODO */
    return 0;
}
`,
    testCases: [
      { stdin: '3\n1 2 3\n', expected: '1 2 3' },
      { stdin: '1\n42\n', expected: '42' },
      { stdin: '0\n\n', expected: '' },
      { stdin: '5\n9 8 7 6 5\n', expected: '9 8 7 6 5' },
    ],
    referenceSolution: `#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int data;
    struct Node *next;
} Node;

int listPushBack(Node *head, int value) {
    Node *newNode = (Node *)malloc(sizeof(Node));
    if (newNode == NULL) return -1;
    newNode->data = value;
    newNode->next = NULL;
    Node *current = head;
    while (current->next != NULL) {
        current = current->next;
    }
    current->next = newNode;
    return 0;
}`,
    harness: `${READ_INT}
int main(void) {
    Node *head = (Node *)malloc(sizeof(Node));
    head->next = NULL;
    int n = readInt();
    for (int i = 0; i < n; i++) {
        listPushBack(head, readInt());
    }
    Node *cur = head->next;
    while (cur != NULL) {
        printf(cur == head->next ? "%d" : " %d", cur->data);
        cur = cur->next;
    }
    printf("\\n");
    return 0;
}`,
    tags: ['链表', '尾插'],
  },
  {
    id: 'p-list-delete',
    title: '单链表按值删除',
    chapter: 3,
    difficulty: 2,
    statement: '实现带头节点单链表删除第一个值为 value 的节点。第一行 n 与 n 个整数，第二行 value；删除后输出链表；没找到输出 -1（单独一行）。',
    signature: 'int listDeleteValue(Node *head, int value);',
    template: `#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int data;
    struct Node *next;
} Node;

/* 删除第一个值为 value 的节点；成功 0，没找到 -1 */
int listDeleteValue(Node *head, int value) {
    /* TODO */
    return -1;
}
`,
    testCases: [
      { stdin: '3\n10 20 30\n20\n', expected: '10 30' },
      { stdin: '3\n10 20 30\n10\n', expected: '20 30' },
      { stdin: '3\n10 20 30\n30\n', expected: '10 20' },
      { stdin: '3\n10 20 30\n99\n', expected: '-1' },
      { stdin: '1\n7\n7\n', expected: '' },
    ],
    referenceSolution: `#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int data;
    struct Node *next;
} Node;

int listDeleteValue(Node *head, int value) {
    Node *prev = head;
    while (prev->next != NULL && prev->next->data != value) {
        prev = prev->next;
    }
    if (prev->next == NULL) {
        return -1;
    }
    Node *target = prev->next;
    prev->next = target->next;
    free(target);
    return 0;
}`,
    harness: `${READ_INT}
int main(void) {
    Node *head = (Node *)malloc(sizeof(Node));
    head->next = NULL;
    Node *tail = head;
    int n = readInt();
    for (int i = 0; i < n; i++) {
        Node *node = (Node *)malloc(sizeof(Node));
        node->data = readInt();
        node->next = NULL;
        tail->next = node;
        tail = node;
    }
    int value = readInt();
    int r = listDeleteValue(head, value);
    if (r != 0) {
        printf("-1\\n");
        return 0;
    }
    Node *cur = head->next;
    while (cur != NULL) {
        printf(cur == head->next ? "%d" : " %d", cur->data);
        cur = cur->next;
    }
    printf("\\n");
    return 0;
}`,
    tags: ['链表', '删除'],
  },
  {
    id: 'p-stack-push',
    title: '顺序栈 push',
    chapter: 5,
    difficulty: 1,
    statement: '实现固定容量顺序栈的 push。第一行 q 次操作；每行一个整数（正数表示 push 该值，0 表示 pop）。输出最终栈内容（自底向上，空格分隔；空栈输出空行）。push 失败（栈满）忽略该操作。',
    signature: 'int stackPush(ArrayStack *s, int value);',
    template: `#include <stdio.h>
#define STACK_CAP 8

typedef struct {
    int data[STACK_CAP];
    int top;   /* 指向栈顶元素的下一个空位 */
} ArrayStack;

/* 入栈；栈满返回 -1 */
int stackPush(ArrayStack *s, int value) {
    /* TODO */
    return 0;
}
`,
    testCases: [
      { stdin: '3\n1 2 3\n', expected: '1 2 3' },
      {
        stdin: '10\n1 2 3 4 5 6 7 8 9 0\n',
        expected: '1 2 3 4 5 6 7',
        explanation: 'STACK_CAP=8：1~8 依次入栈成功；第 9 个 push（值 9）栈满被忽略；0 触发一次 pop 弹出栈顶 8，剩 1..7',
      },
      { stdin: '2\n5 0\n', expected: '' },
    ],
    referenceSolution: `#include <stdio.h>
#define STACK_CAP 8

typedef struct {
    int data[STACK_CAP];
    int top;   /* 指向栈顶元素的下一个空位 */
} ArrayStack;

int stackPush(ArrayStack *s, int value) {
    if (s->top == STACK_CAP) {
        return -1;
    }
    s->data[s->top] = value;
    s->top = s->top + 1;
    return 0;
}`,
    harness: `${READ_INT}
int main(void) {
    ArrayStack s;
    s.top = 0;
    int q = readInt();
    for (int i = 0; i < q; i++) {
        int v = readInt();
        if (v > 0) {
            stackPush(&s, v);
        } else {
            if (s.top > 0) s.top--;
        }
    }
    for (int i = 0; i < s.top; i++) {
        printf(i == 0 ? "%d" : " %d", s.data[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['栈'],
  },
  {
    id: 'p-circular-enqueue',
    title: '循环队列入队',
    chapter: 6,
    difficulty: 2,
    statement:
      '实现容量 5 的循环队列入队（留一空位判满）。第一行 q；每行操作（正数=入队该值，0=出队）。输出最终队列（front→rear，空格分隔）。队满时入队忽略。',
    signature: 'int cqEnqueue(CircularQueue *q, int value);',
    template: `#include <stdio.h>
#define QUEUE_CAP 5

typedef struct {
    int data[QUEUE_CAP];
    int front;
    int rear;
} CircularQueue;

/* 入队；队满返回 -1 */
int cqEnqueue(CircularQueue *q, int value) {
    /* TODO：注意 (rear + 1) % QUEUE_CAP == front 为满 */
    return 0;
}
`,
    testCases: [
      { stdin: '3\n1 2 3\n', expected: '1 2 3' },
      { stdin: '6\n1 2 3 4 5 6\n', expected: '1 2 3 4', explanation: '容量 5 最多 4 个' },
      { stdin: '4\n1 2 0 3\n', expected: '2 3' },
      { stdin: '7\n1 2 3 0 0 4 5\n', expected: '3 4 5' },
    ],
    referenceSolution: `#include <stdio.h>
#define QUEUE_CAP 5

typedef struct {
    int data[QUEUE_CAP];
    int front;
    int rear;
} CircularQueue;

int cqEnqueue(CircularQueue *q, int value) {
    if ((q->rear + 1) % QUEUE_CAP == q->front) {
        return -1;
    }
    q->data[q->rear] = value;
    q->rear = (q->rear + 1) % QUEUE_CAP;
    return 0;
}`,
    harness: `${READ_INT}
int main(void) {
    CircularQueue q;
    q.front = 0;
    q.rear = 0;
    int n = readInt();
    for (int i = 0; i < n; i++) {
        int v = readInt();
        if (v > 0) {
            cqEnqueue(&q, v);
        } else {
            if (q.front != q.rear) {
                q.front = (q.front + 1) % QUEUE_CAP;
            }
        }
    }
    int i = q.front;
    int first = 1;
    while (i != q.rear) {
        printf(first ? "%d" : " %d", q.data[i]);
        first = 0;
        i = (i + 1) % QUEUE_CAP;
    }
    printf("\\n");
    return 0;
}`,
    tags: ['循环队列'],
  },
  {
    id: 'p-bst-search',
    title: 'BST 查找',
    chapter: 9,
    difficulty: 2,
    statement: '实现 BST 查找。第一行 n 与 n 个整数（按序插入建树，无重复）；第二行 q 个查询值，每个输出其所在层数（根为第 1 层），不存在输出 -1。',
    signature: 'TreeNode *bstSearch(TreeNode *root, int value);',
    template: `#include <stdio.h>
#include <stdlib.h>

typedef struct TreeNode {
    int data;
    struct TreeNode *left;
    struct TreeNode *right;
} TreeNode;

/* 查找值为 value 的节点；不存在返回 NULL */
TreeNode *bstSearch(TreeNode *root, int value) {
    /* TODO */
    return NULL;
}
`,
    testCases: [
      { stdin: '5\n8 3 10 1 6\n3\n6 10 99\n', expected: '3\n2\n-1' },
      { stdin: '1\n5\n2\n5 4\n', expected: '1\n-1' },
      { stdin: '0\n\n1\n1\n', expected: '-1' },
    ],
    referenceSolution: `#include <stdio.h>
#include <stdlib.h>

typedef struct TreeNode {
    int data;
    struct TreeNode *left;
    struct TreeNode *right;
} TreeNode;

TreeNode *bstSearch(TreeNode *root, int value) {
    while (root != NULL) {
        if (value == root->data) {
            return root;
        }
        if (value < root->data) {
            root = root->left;
        } else {
            root = root->right;
        }
    }
    return NULL;
}`,
    harness: `${READ_INT}
static TreeNode *insert(TreeNode *root, int v) {
    if (root == NULL) {
        TreeNode *n = (TreeNode *)malloc(sizeof(TreeNode));
        n->data = v; n->left = NULL; n->right = NULL;
        return n;
    }
    if (v < root->data) root->left = insert(root->left, v);
    else if (v > root->data) root->right = insert(root->right, v);
    return root;
}
static int depthOf(TreeNode *root, int v, int d) {
    TreeNode *hit = bstSearch(root, v);
    if (hit == NULL) return -1;
    /* 重新走一遍路径数层数 */
    TreeNode *cur = root;
    int depth = d;
    while (cur != NULL && cur->data != v) {
        cur = v < cur->data ? cur->left : cur->right;
        depth++;
    }
    (void)hit;
    return depth;
}
int main(void) {
    TreeNode *root = NULL;
    int n = readInt();
    for (int i = 0; i < n; i++) root = insert(root, readInt());
    int q = readInt();
    for (int i = 0; i < q; i++) {
        printf("%d\\n", depthOf(root, readInt(), 1));
    }
    return 0;
}`,
    tags: ['BST', '查找'],
  },
  {
    id: 'p-bubble-sort',
    title: '冒泡排序',
    chapter: 13,
    difficulty: 1,
    statement: '实现冒泡排序（升序）。第一行 n，第二行 n 个整数；输出排序结果（空格分隔）。',
    signature: 'void bubbleSort(int a[], int n);',
    template: `#include <stdio.h>

/* 冒泡排序（升序） */
void bubbleSort(int a[], int n) {
    /* TODO */
}
`,
    testCases: [
      { stdin: '5\n5 2 9 1 7\n', expected: '1 2 5 7 9' },
      { stdin: '1\n42\n', expected: '42' },
      { stdin: '3\n3 2 1\n', expected: '1 2 3' },
      { stdin: '4\n1 1 1 1\n', expected: '1 1 1 1' },
      { stdin: '4\n-3 7 -1 0\n', expected: '-3 -1 0 7' },
    ],
    referenceSolution: `void bubbleSort(int a[], int n) {
    for (int i = 0; i < n - 1; i++) {
        int swapped = 0;
        for (int j = 0; j < n - 1 - i; j++) {
            if (a[j] > a[j + 1]) {
                int tmp = a[j];
                a[j] = a[j + 1];
                a[j + 1] = tmp;
                swapped = 1;
            }
        }
        if (swapped == 0) break;
    }
}`,
    harness: `${READ_INT}
int main(void) {
    int n = readInt();
    int a[1000];
    for (int i = 0; i < n; i++) a[i] = readInt();
    bubbleSort(a, n);
    for (int i = 0; i < n; i++) {
        printf(i == 0 ? "%d" : " %d", a[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['排序', '冒泡'],
  },
  {
    id: 'p-quick-sort',
    title: '快速排序',
    chapter: 13,
    difficulty: 3,
    statement: '实现快速排序（升序，建议 Lomuto 分区）。输入输出同冒泡排序题。数据保证 n ≤ 1000 且无大量重复。',
    signature: 'void quickSort(int a[], int low, int high);',
    template: `#include <stdio.h>

/* 对 [low, high] 快速排序 */
void quickSort(int a[], int low, int high) {
    /* TODO */
}
`,
    testCases: [
      { stdin: '5\n5 2 9 1 7\n', expected: '1 2 5 7 9' },
      { stdin: '6\n3 1 4 1 5 9\n', expected: '1 1 3 4 5 9' },
      { stdin: '8\n8 7 6 5 4 3 2 1\n', expected: '1 2 3 4 5 6 7 8' },
      { stdin: '2\n2 1\n', expected: '1 2' },
    ],
    referenceSolution: `void quickSort(int a[], int low, int high) {
    if (low >= high) return;
    int pivot = a[high];
    int i = low - 1;
    for (int j = low; j < high; j++) {
        if (a[j] < pivot) {
            i++;
            int tmp = a[i]; a[i] = a[j]; a[j] = tmp;
        }
    }
    int tmp = a[i + 1]; a[i + 1] = a[high]; a[high] = tmp;
    quickSort(a, low, i);
    quickSort(a, i + 2, high);
}`,
    harness: `${READ_INT}
int main(void) {
    int n = readInt();
    int a[1000];
    for (int i = 0; i < n; i++) a[i] = readInt();
    quickSort(a, 0, n - 1);
    for (int i = 0; i < n; i++) {
        printf(i == 0 ? "%d" : " %d", a[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['排序', '快排'],
  },
  {
    id: 'p-binary-search',
    title: '二分查找',
    chapter: 12,
    difficulty: 2,
    statement: '实现二分查找。第一行 n 与 n 个升序整数；第二行 q 个查询；每个输出下标（0-based），不存在输出 -1。',
    signature: 'int binarySearch(int a[], int n, int target);',
    template: `#include <stdio.h>

/* 在升序数组中查找 target，返回下标或 -1 */
int binarySearch(int a[], int n, int target) {
    /* TODO：注意 low = mid + 1 / high = mid - 1 防死循环 */
    return -1;
}
`,
    testCases: [
      { stdin: '6\n1 3 5 7 9 11\n3\n7 4 1\n', expected: '3\n-1\n0' },
      { stdin: '1\n5\n2\n5 3\n', expected: '0\n-1' },
      { stdin: '0\n\n1\n8\n', expected: '-1' },
      { stdin: '5\n1 2 3 4 5\n2\n1 5\n', expected: '0\n4' },
    ],
    referenceSolution: `int binarySearch(int a[], int n, int target) {
    int low = 0, high = n - 1;
    while (low <= high) {
        int mid = low + (high - low) / 2;
        if (a[mid] == target) return mid;
        if (a[mid] < target) low = mid + 1;
        else high = mid - 1;
    }
    return -1;
}`,
    harness: `${READ_INT}
int main(void) {
    int n = readInt();
    int a[1000];
    for (int i = 0; i < n; i++) a[i] = readInt();
    int q = readInt();
    for (int i = 0; i < q; i++) {
        printf("%d\\n", binarySearch(a, n, readInt()));
    }
    return 0;
}`,
    tags: ['二分查找'],
  },
  {
    id: 'p-mystrlen',
    title: '手写 strlen',
    chapter: 7,
    difficulty: 1,
    statement: '实现 myStrlen（不能调用 strlen）。输入一行字符串（可能含空格，长度 < 1000）；输出长度。',
    signature: 'size_t myStrlen(const char *s);',
    template: `#include <stdio.h>

/* 返回字符串长度（不含结尾 '\\0'） */
size_t myStrlen(const char *s) {
    /* TODO */
    return 0;
}
`,
    testCases: [
      { stdin: 'hello\n', expected: '5' },
      { stdin: 'a b c\n', expected: '5' },
      { stdin: '\n', expected: '0' },
      { stdin: 'x\n', expected: '1' },
    ],
    referenceSolution: `#include <stddef.h>

size_t myStrlen(const char *s) {
    size_t len = 0;
    while (s[len] != '\\0') {
        len++;
    }
    return len;
}`,
    harness: `${READ_INT}
int main(void) {
    char buf[1200];
    if (fgets(buf, sizeof(buf), stdin) == NULL) {
        buf[0] = '\\0';
    }
    /* 去掉行尾换行 */
    size_t n = 0;
    while (buf[n] != '\\0') n++;
    if (n > 0 && buf[n - 1] == '\\n') buf[n - 1] = '\\0';
    printf("%zu\\n", myStrlen(buf));
    return 0;
}`,
    tags: ['字符串'],
  },
  {
    id: 'p-merge-sorted',
    title: '合并两个有序表',
    chapter: 2,
    difficulty: 1,
    statement:
      '实现顺序表归并。第一行输入 n m；第二行 n 个升序整数；第三行 m 个升序整数。输出合并后的升序序列（空格分隔，重复元素保留）。\n数据范围：0 ≤ n, m ≤ 1000。',
    signature: 'void mergeSorted(int a[], int n, int b[], int m, int out[]);',
    template: `#include <stdio.h>

/* 把升序数组 a[0..n-1] 与 b[0..m-1] 归并到 out（升序，重复保留） */
void mergeSorted(int a[], int n, int b[], int m, int out[]) {
    /* TODO：双指针比较，谁小先放谁；最后把剩余部分复制过去 */
}
`,
    testCases: [
      { stdin: '3 3\n1 4 7\n2 3 9\n', expected: '1 2 3 4 7 9' },
      { stdin: '0 3\n\n2 5 8\n', expected: '2 5 8' },
      { stdin: '3 0\n1 2 3\n\n', expected: '1 2 3' },
      { stdin: '0 0\n\n\n', expected: '' },
      { stdin: '3 2\n1 2 2\n2 3\n', expected: '1 2 2 2 3', explanation: '重复元素全部保留' },
    ],
    referenceSolution: `#include <stdio.h>

void mergeSorted(int a[], int n, int b[], int m, int out[]) {
    int i = 0, j = 0, k = 0;
    while (i < n && j < m) {
        if (a[i] <= b[j]) {
            out[k++] = a[i++];
        } else {
            out[k++] = b[j++];
        }
    }
    while (i < n) out[k++] = a[i++];
    while (j < m) out[k++] = b[j++];
}`,
    harness: `${READ_INT}
int main(void) {
    int a[1000], b[1000], out[2000];
    int n = readInt();
    int m = readInt();
    for (int i = 0; i < n; i++) a[i] = readInt();
    for (int i = 0; i < m; i++) b[i] = readInt();
    mergeSorted(a, n, b, m, out);
    for (int i = 0; i < n + m; i++) {
        printf(i == 0 ? "%d" : " %d", out[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['顺序表', '归并'],
  },
  {
    id: 'p-postfix-eval',
    title: '后缀表达式求值',
    chapter: 5,
    difficulty: 2,
    statement:
      '实现后缀表达式求值。输入一行后缀表达式（无空格），操作数为单个数字 0-9，运算符为 + - * /（整除）。输出表达式的整数值。\n例如 "34+2*" 表示 (3+4)*2 = 14。',
    signature: 'int evalPostfix(const char *expr);',
    template: `#include <stdio.h>

/* 计算后缀表达式 expr 的值；操作数为单个数字，运算符 + - * / */
int evalPostfix(const char *expr) {
    /* TODO：用数组模拟栈，遇数字入栈，遇运算符弹出两个数计算后压栈 */
    return 0;
}
`,
    testCases: [
      { stdin: '34+2*\n', expected: '14', explanation: '(3+4)*2' },
      { stdin: '52/\n', expected: '2', explanation: '整数除法 5/2' },
      { stdin: '7\n', expected: '7', explanation: '只有一个操作数' },
      { stdin: '12+3*\n', expected: '9' },
      { stdin: '82-\n', expected: '6' },
    ],
    referenceSolution: `#include <stdio.h>

int evalPostfix(const char *expr) {
    int stack[256];
    int top = -1;
    for (int i = 0; expr[i] != '\\0'; i++) {
        char c = expr[i];
        if (c >= '0' && c <= '9') {
            stack[++top] = c - '0';
        } else if (c == '+' || c == '-' || c == '*' || c == '/') {
            int b = stack[top--];
            int a = stack[top--];
            int r = 0;
            if (c == '+') r = a + b;
            else if (c == '-') r = a - b;
            else if (c == '*') r = a * b;
            else r = a / b;
            stack[++top] = r;
        }
    }
    return top >= 0 ? stack[top] : 0;
}`,
    harness: `${READ_INT}
static void stripEol(char *s) {
    int i = 0;
    while (s[i] != '\\0') i++;
    while (i > 0 && (s[i - 1] == '\\n' || s[i - 1] == '\\r')) s[--i] = '\\0';
}
int main(void) {
    char expr[512];
    if (fgets(expr, sizeof(expr), stdin) == NULL) expr[0] = '\\0';
    stripEol(expr);
    printf("%d\\n", evalPostfix(expr));
    return 0;
}`,
    tags: ['栈', '表达式求值'],
  },
  {
    id: 'p-kmp-index',
    title: 'KMP 串定位',
    chapter: 7,
    difficulty: 3,
    statement:
      '实现 KMP 串定位。第一行是主串，第二行是模式串（均不含空格，长度 < 1000）。输出模式串首次出现的下标（0-based）；不存在输出 -1；空模式串返回 0。\n要求使用 KMP 算法，不得调用 strstr。',
    signature: 'int kmpIndex(const char *text, const char *pattern);',
    template: `#include <stdio.h>

/* 返回 pattern 在 text 中首次出现的下标；不存在返回 -1（空模式返回 0） */
int kmpIndex(const char *text, const char *pattern) {
    /* TODO：先构造 next 数组，再线性扫描（主串指针不回溯） */
    return -1;
}
`,
    testCases: [
      { stdin: 'ABABABC\nABABC\n', expected: '2', explanation: '经典失配后整体右移' },
      { stdin: 'hello\nll\n', expected: '2' },
      { stdin: 'abc\nabcd\n', expected: '-1' },
      { stdin: 'aaaaa\naa\n', expected: '0' },
      { stdin: 'abc\n\n', expected: '0', explanation: '空模式串约定返回 0' },
    ],
    referenceSolution: `#include <stdio.h>

int kmpIndex(const char *text, const char *pattern) {
    int n = 0, m = 0;
    while (text[n] != '\\0') n++;
    while (pattern[m] != '\\0') m++;
    if (m == 0) return 0;
    int next[2048];
    next[0] = -1;
    int i = 0, j = -1;
    while (i < m - 1) {
        if (j == -1 || pattern[i] == pattern[j]) {
            i++;
            j++;
            next[i] = j;
        } else {
            j = next[j];
        }
    }
    i = 0;
    j = 0;
    while (i < n && j < m) {
        if (j == -1 || text[i] == pattern[j]) {
            i++;
            j++;
        } else {
            j = next[j];
        }
    }
    return j == m ? i - m : -1;
}`,
    harness: `${READ_INT}
static void stripEol(char *s) {
    int i = 0;
    while (s[i] != '\\0') i++;
    while (i > 0 && (s[i - 1] == '\\n' || s[i - 1] == '\\r')) s[--i] = '\\0';
}
int main(void) {
    char text[1200], pattern[1200];
    if (fgets(text, sizeof(text), stdin) == NULL) text[0] = '\\0';
    if (fgets(pattern, sizeof(pattern), stdin) == NULL) pattern[0] = '\\0';
    stripEol(text);
    stripEol(pattern);
    printf("%d\\n", kmpIndex(text, pattern));
    return 0;
}`,
    tags: ['串', 'KMP'],
  },
  {
    id: 'p-sparse-transpose',
    title: '稀疏矩阵快速转置',
    chapter: 7,
    difficulty: 3,
    statement:
      '用三元组顺序表存储稀疏矩阵，实现快速转置。第一行输入 rows cols terms；随后 terms 行，每行 row col value（下标 0-based，按行优先给出）。\n输出转置矩阵的三元组：第一行 cols rows terms，随后每行 row col value，按行优先排列（空格分隔）。',
    signature: 'void fastTranspose(const Triple a[], Triple b[]);',
    template: `#include <stdio.h>

typedef struct {
    int row;
    int col;
    int value;
} Triple;

/* a[0]/b[0] 依次存放 行数、列数、非零元个数；实现快速转置 */
void fastTranspose(const Triple a[], Triple b[]) {
    /* TODO：统计每列非零元个数 → 求各行起始位置 → 一次扫描放入 b */
}
`,
    testCases: [
      {
        stdin: '3 4 3\n0 1 5\n1 2 7\n2 0 9\n',
        expected: '4 3 3\n0 2 9\n1 0 5\n2 1 7',
        explanation: '转置矩阵按行优先：原矩阵第 0 列的元素成为转置矩阵第 0 行',
      },
      { stdin: '2 2 0\n', expected: '2 2 0', explanation: '零矩阵' },
      { stdin: '1 1 1\n0 0 3\n', expected: '1 1 1\n0 0 3' },
      {
        stdin: '3 3 2\n0 1 5\n2 1 7\n',
        expected: '3 3 2\n1 0 5\n1 2 7',
        explanation: '同一列的两个元素转置后仍保持原相对顺序（稳定）',
      },
      {
        stdin: '3 3 4\n0 0 1\n0 2 2\n2 1 3\n2 2 4\n',
        expected: '3 3 4\n0 0 1\n1 2 3\n2 0 2\n2 2 4',
      },
    ],
    referenceSolution: `#include <stdio.h>

typedef struct {
    int row;
    int col;
    int value;
} Triple;

void fastTranspose(const Triple a[], Triple b[]) {
    int rows = a[0].row;
    int cols = a[0].col;
    int terms = a[0].value;
    b[0].row = cols;
    b[0].col = rows;
    b[0].value = terms;
    if (terms == 0) return;
    int colCount[256] = {0};
    int rowStart[256] = {0};
    for (int i = 1; i <= terms; i++) {
        colCount[a[i].col]++;
    }
    rowStart[0] = 1;
    for (int c = 1; c < cols; c++) {
        rowStart[c] = rowStart[c - 1] + colCount[c - 1];
    }
    for (int i = 1; i <= terms; i++) {
        int c = a[i].col;
        int pos = rowStart[c]++;
        b[pos].row = a[i].col;
        b[pos].col = a[i].row;
        b[pos].value = a[i].value;
    }
}`,
    harness: `${READ_INT}
int main(void) {
    Triple a[1000], b[1000];
    int rows = readInt();
    int cols = readInt();
    int terms = readInt();
    a[0].row = rows;
    a[0].col = cols;
    a[0].value = terms;
    for (int i = 1; i <= terms; i++) {
        a[i].row = readInt();
        a[i].col = readInt();
        a[i].value = readInt();
    }
    fastTranspose(a, b);
    printf("%d %d %d\\n", b[0].row, b[0].col, b[0].value);
    for (int i = 1; i <= b[0].value; i++) {
        printf("%d %d %d\\n", b[i].row, b[i].col, b[i].value);
    }
    return 0;
}`,
    tags: ['数组', '稀疏矩阵', '转置'],
  },
  {
    id: 'p-tree-height',
    title: '二叉树高度',
    chapter: 8,
    difficulty: 1,
    statement:
      '实现二叉树求高度。输入一棵二叉树的先序序列，空节点用 -1 表示，结点值均为正整数。输出树的高度（空树为 0，单结点为 1）。\n例如 "1 2 -1 -1 3 4 -1 -1 -1" 表示根 1、左孩子 2、右孩子 3（3 的左孩子为 4），高度为 3。',
    signature: 'int treeHeight(TreeNode *root);',
    template: `#include <stdio.h>
#include <stdlib.h>

typedef struct TreeNode {
    int data;
    struct TreeNode *left;
    struct TreeNode *right;
} TreeNode;

/* 返回二叉树高度；空树返回 0 */
int treeHeight(TreeNode *root) {
    /* TODO：递归求左右子树高度的较大者 + 1 */
    return 0;
}
`,
    testCases: [
      { stdin: '1 2 -1 -1 3 4 -1 -1 -1\n', expected: '3' },
      { stdin: '-1\n', expected: '0', explanation: '空树' },
      { stdin: '5 -1 -1\n', expected: '1', explanation: '单结点（左右空孩子各用一个 -1）' },
      { stdin: '1 2 3 -1 -1 -1 -1\n', expected: '3', explanation: '左斜链' },
      { stdin: '1 -1 2 -1 3 -1 -1\n', expected: '3', explanation: '右斜链' },
    ],
    referenceSolution: `#include <stdio.h>
#include <stdlib.h>

typedef struct TreeNode {
    int data;
    struct TreeNode *left;
    struct TreeNode *right;
} TreeNode;

int treeHeight(TreeNode *root) {
    if (root == NULL) return 0;
    int left = treeHeight(root->left);
    int right = treeHeight(root->right);
    return (left > right ? left : right) + 1;
}`,
    harness: `${READ_INT}
static TreeNode *buildTree(void) {
    int v = readInt();
    if (v == -1) return NULL;
    TreeNode *node = (TreeNode *)malloc(sizeof(TreeNode));
    node->data = v;
    node->left = buildTree();
    node->right = buildTree();
    return node;
}
int main(void) {
    TreeNode *root = buildTree();
    printf("%d\\n", treeHeight(root));
    return 0;
}`,
    tags: ['二叉树', '递归', '高度'],
  },
  {
    id: 'p-huffman-wpl',
    title: '哈夫曼树 WPL',
    chapter: 8,
    difficulty: 2,
    statement:
      '实现哈夫曼树带权路径长度计算。第一行输入叶子个数 n，第二行 n 个正整数权值。每次取两个最小权值合并，输出最终的带权路径长度 WPL（所有合并产生的新权值之和）。\n数据范围：1 ≤ n ≤ 1000，权值之和可用 long long 表示。',
    signature: 'long long huffmanWpl(int weights[], int n);',
    template: `#include <stdio.h>

/* 返回哈夫曼树的带权路径长度；n <= 1 时返回 0 */
long long huffmanWpl(int weights[], int n) {
    /* TODO：反复选出两个最小权值合并，把合并结果累加到 WPL 并放回集合 */
    return 0;
}
`,
    testCases: [
      { stdin: '4\n1 2 3 4\n', expected: '19', explanation: '合并 1+2=3，3+3=6，4+6=10，WPL=3+6+10=19' },
      { stdin: '6\n5 9 12 13 16 45\n', expected: '224', explanation: '教材经典例子的 WPL' },
      { stdin: '2\n3 5\n', expected: '8' },
      { stdin: '1\n5\n', expected: '0', explanation: '单叶子的路径长度为 0' },
      { stdin: '3\n1 1 1\n', expected: '5' },
    ],
    referenceSolution: `#include <stdio.h>

long long huffmanWpl(int weights[], int n) {
    if (n <= 1) return 0;
    int a[2000];
    int m = n;
    for (int i = 0; i < n; i++) a[i] = weights[i];
    long long total = 0;
    while (m > 1) {
        int i1 = 0;
        for (int i = 1; i < m; i++) {
            if (a[i] < a[i1]) i1 = i;
        }
        int v1 = a[i1];
        a[i1] = a[m - 1];
        m--;
        int i2 = 0;
        for (int i = 1; i < m; i++) {
            if (a[i] < a[i2]) i2 = i;
        }
        int v2 = a[i2];
        a[i2] = a[m - 1];
        m--;
        int sum = v1 + v2;
        total += sum;
        a[m++] = sum;
    }
    return total;
}`,
    harness: `${READ_INT}
int main(void) {
    int weights[1000];
    int n = readInt();
    for (int i = 0; i < n; i++) weights[i] = readInt();
    printf("%lld\\n", huffmanWpl(weights, n));
    return 0;
}`,
    tags: ['哈夫曼树', '贪心', 'WPL'],
  },
  {
    id: 'p-graph-bfs',
    title: '图的 BFS 遍历',
    chapter: 11,
    difficulty: 2,
    statement:
      '实现无向图广度优先遍历。第一行输入顶点数 n；随后 n 行每行 n 个 0/1，给出邻接矩阵；最后一行是起点 s（0-based）。\n从 s 出发按邻接点编号从小到大的顺序 BFS，输出访问序列（空格分隔）。图保证连通。',
    signature: 'int graphBfs(int n, int adj[100][100], int start, int order[]);',
    template: `#include <stdio.h>

/* 从 start 开始 BFS，按编号递增访问邻接点；访问序列写入 order，返回访问个数 */
int graphBfs(int n, int adj[100][100], int start, int order[]) {
    /* TODO：visited 标记 + 队列；出队时记录访问顺序 */
    return 0;
}
`,
    testCases: [
      {
        stdin: '4\n0 1 1 0\n1 0 0 1\n1 0 0 0\n0 1 0 0\n0\n',
        expected: '0 1 2 3',
      },
      {
        stdin: '5\n0 1 0 0 0\n1 0 1 1 0\n0 1 0 0 0\n0 1 0 0 1\n0 0 0 1 0\n2\n',
        expected: '2 1 0 3 4',
      },
      { stdin: '1\n0\n0\n', expected: '0', explanation: '单顶点' },
    ],
    referenceSolution: `#include <stdio.h>

int graphBfs(int n, int adj[100][100], int start, int order[]) {
    int visited[100] = {0};
    int queue[100];
    int front = 0, rear = 0, count = 0;
    if (start < 0 || start >= n) return 0;
    visited[start] = 1;
    queue[rear++] = start;
    while (front < rear) {
        int u = queue[front++];
        order[count++] = u;
        for (int v = 0; v < n; v++) {
            if (adj[u][v] != 0 && !visited[v]) {
                visited[v] = 1;
                queue[rear++] = v;
            }
        }
    }
    return count;
}`,
    harness: `${READ_INT}
int main(void) {
    int adj[100][100];
    int order[100];
    int n = readInt();
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            adj[i][j] = readInt();
        }
    }
    int start = readInt();
    int count = graphBfs(n, adj, start, order);
    for (int i = 0; i < count; i++) {
        printf(i == 0 ? "%d" : " %d", order[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['图', 'BFS', '邻接矩阵'],
  },
  {
    id: 'p-dijkstra',
    title: 'Dijkstra 单源最短路',
    chapter: 11,
    difficulty: 3,
    statement:
      '实现 Dijkstra 算法。第一行输入顶点数 n；随后 n 行每行 n 个整数，w[i][j] 表示有向边 i→j 的权，-1 表示无边；最后一行是源点 s。\n输出 s 到 0..n-1 各顶点的最短距离（空格分隔），不可达输出 -1。所有边权非负。',
    signature: 'void dijkstra(int n, int w[100][100], int src, int dist[]);',
    template: `#include <stdio.h>

/* 计算 src 到各顶点的最短距离；不可达记为 -1 */
void dijkstra(int n, int w[100][100], int src, int dist[]) {
    /* TODO：dist 初始化 → 每轮选未访问的最小 dist 顶点 → 松弛其出边 */
}
`,
    testCases: [
      {
        stdin:
          '5\n0 2 4 -1 -1\n-1 0 1 7 -1\n-1 -1 0 3 -1\n-1 -1 -1 0 1\n-1 -1 -1 -1 0\n0\n',
        expected: '0 2 3 6 7',
        explanation: 'A→B→C→D→E 依次松弛，C 的最短路为 3、D 为 6',
      },
      {
        stdin: '3\n0 5 -1\n-1 0 2\n-1 -1 0\n0\n',
        expected: '0 5 7',
      },
      {
        stdin: '3\n0 5 -1\n-1 0 2\n-1 -1 0\n1\n',
        expected: '-1 0 2',
      },
      { stdin: '1\n0\n0\n', expected: '0' },
    ],
    referenceSolution: `#include <stdio.h>

void dijkstra(int n, int w[100][100], int src, int dist[]) {
    int visited[100] = {0};
    for (int i = 0; i < n; i++) {
        if (i == src) dist[i] = 0;
        else if (w[src][i] >= 0) dist[i] = w[src][i];
        else dist[i] = -1;
    }
    visited[src] = 1;
    for (int step = 1; step < n; step++) {
        int u = -1;
        for (int i = 0; i < n; i++) {
            if (!visited[i] && dist[i] >= 0 && (u == -1 || dist[i] < dist[u])) {
                u = i;
            }
        }
        if (u == -1) break;
        visited[u] = 1;
        for (int v = 0; v < n; v++) {
            if (!visited[v] && w[u][v] >= 0) {
                int nd = dist[u] + w[u][v];
                if (dist[v] == -1 || nd < dist[v]) dist[v] = nd;
            }
        }
    }
}`,
    harness: `${READ_INT}
int main(void) {
    int w[100][100];
    int dist[100];
    int n = readInt();
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            w[i][j] = readInt();
        }
    }
    int src = readInt();
    dijkstra(n, w, src, dist);
    for (int i = 0; i < n; i++) {
        printf(i == 0 ? "%d" : " %d", dist[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['图', '最短路', 'Dijkstra'],
  },
  {
    id: 'p-hash-count',
    title: '拉链法查找比较次数',
    chapter: 12,
    difficulty: 2,
    statement:
      '实现拉链法哈希表的查找并统计比较次数。第一行输入 n m；第二行 n 个正整数关键字（依次头插到对应桶）；第三行是待查找的 target。哈希函数 H(k) = k % m。\n查找成功时输出比较次数（命中桶内第几个结点，1-based）；查找失败输出 0。',
    signature: 'int hashChainSearchCount(const int keys[], int n, int m, int target);',
    template: `#include <stdio.h>

/* 拉链法查找：返回比较次数（1-based）；未找到返回 0 */
int hashChainSearchCount(const int keys[], int n, int m, int target) {
    /* TODO：按 H(k)=k%m 建链（头插），再在 target 所在桶内顺序比较并计数 */
    return 0;
}
`,
    testCases: [
      {
        stdin: '7 11\n22 41 53 46 30 13 1\n41\n',
        expected: '2',
        explanation: '41 与 30 同桶，30 后插入位于表头，因此 41 是第 2 个被比较的结点',
      },
      { stdin: '7 11\n22 41 53 46 30 13 1\n22\n', expected: '1' },
      { stdin: '7 11\n22 41 53 46 30 13 1\n99\n', expected: '0', explanation: '查找失败' },
      {
        stdin: '5 5\n10 15 20 25 30\n25\n',
        expected: '2',
        explanation: '全部同余于 0，头插顺序 30,25,20,15,10',
      },
    ],
    referenceSolution: `#include <stdio.h>

int hashChainSearchCount(const int keys[], int n, int m, int target) {
    int head[1000];
    int next[1000];
    for (int i = 0; i < m; i++) head[i] = -1;
    for (int i = 0; i < n; i++) {
        int h = keys[i] % m;
        next[i] = head[h];
        head[h] = i;
    }
    int count = 1;
    for (int p = head[target % m]; p != -1; p = next[p]) {
        if (keys[p] == target) return count;
        count++;
    }
    return 0;
}`,
    harness: `${READ_INT}
int main(void) {
    int keys[1000];
    int n = readInt();
    int m = readInt();
    for (int i = 0; i < n; i++) keys[i] = readInt();
    int target = readInt();
    printf("%d\\n", hashChainSearchCount(keys, n, m, target));
    return 0;
}`,
    tags: ['哈希表', '拉链法', '查找'],
  },
  {
    id: 'p-radix-sort',
    title: '基数排序（LSD）',
    chapter: 13,
    difficulty: 3,
    statement:
      '实现基数排序（最低位优先 LSD）。第一行输入 n，第二行 n 个非负整数（≤ 999999）。输出升序序列（空格分隔）。\n要求按十进制位从低位到高位做稳定分配与收集。',
    signature: 'void radixSort(int a[], int n);',
    template: `#include <stdio.h>

/* 对非负整数数组做 LSD 基数排序（升序） */
void radixSort(int a[], int n) {
    /* TODO：求最大值确定位数；每轮按当前位稳定分配到 10 个桶再收集 */
}
`,
    testCases: [
      { stdin: '6\n170 45 75 90 802 24\n', expected: '24 45 75 90 170 802' },
      {
        stdin: '8\n170 45 75 90 802 24 2 66\n',
        expected: '2 24 45 66 75 90 170 802',
        explanation: '教材经典输入，个位与十位两轮分配后有序',
      },
      { stdin: '1\n7\n', expected: '7' },
      { stdin: '4\n1000 100 10 1\n', expected: '1 10 100 1000' },
      { stdin: '3\n5 5 5\n', expected: '5 5 5' },
    ],
    referenceSolution: `#include <stdio.h>

void radixSort(int a[], int n) {
    if (n <= 1) return;
    int max = a[0];
    for (int i = 1; i < n; i++) {
        if (a[i] > max) max = a[i];
    }
    int tmp[1000];
    for (int exp = 1; max / exp > 0; exp *= 10) {
        int count[10] = {0};
        for (int i = 0; i < n; i++) {
            count[(a[i] / exp) % 10]++;
        }
        for (int d = 1; d < 10; d++) {
            count[d] += count[d - 1];
        }
        for (int i = n - 1; i >= 0; i--) {
            int d = (a[i] / exp) % 10;
            tmp[--count[d]] = a[i];
        }
        for (int i = 0; i < n; i++) a[i] = tmp[i];
    }
}`,
    harness: `${READ_INT}
int main(void) {
    int a[1000];
    int n = readInt();
    for (int i = 0; i < n; i++) a[i] = readInt();
    radixSort(a, n);
    for (int i = 0; i < n; i++) {
        printf(i == 0 ? "%d" : " %d", a[i]);
    }
    printf("\\n");
    return 0;
}`,
    tags: ['排序', '基数排序', '稳定性'],
  },
];

export function getProblem(id: string): CodingProblem | undefined {
  return CODING_PROBLEMS.find((p) => p.id === id);
}
