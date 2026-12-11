'use strict';
// 文章深链接只携带本地资源编号；不会将地址中的文本当作脚本或外部链接。
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FE_ROUTE = api;
})(typeof window === 'undefined' ? globalThis : window, () => {
  const views = ['read', 'excerpts', 'vocab', 'review', 'trash'];
  const idPattern = /^[a-z0-9][a-z0-9_-]{3,63}$/;
  function parse(hash) {
    const raw = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
    const [pathname, search = ''] = raw.split('?');
    const view = pathname.replace(/^\//, '') || 'read';
    const params = new URLSearchParams(search);
    const articleId = params.get('article');
    if (!views.includes(view) || [...params.keys()].some(key => key !== 'article') ||
        params.getAll('article').length > 1 || (articleId !== null && (view !== 'read' || !idPattern.test(articleId)))) {
      return { view: 'read', articleId: null, invalid: true };
    }
    return { view, articleId, invalid: false };
  }
  function format(view, articleId) {
    if (!views.includes(view)) throw new Error('英语页面无效。');
    return `#/${view}${view === 'read' && idPattern.test(articleId ?? '') ? `?article=${encodeURIComponent(articleId)}` : ''}`;
  }
  return { parse, format };
});
