'use strict';
(() => {
  if (location.protocol !== 'study:' || location.hostname !== 'planner' || !window.studyPlanner) return;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const request = input instanceof Request ? new Request(input, options) : new Request(new URL(input, location.href), options);
    const url = new URL(request.url);
    if (url.origin !== location.origin || (!url.pathname.startsWith('/api/backup') && !url.pathname.startsWith('/backup/'))) return nativeFetch(input, options);
    if (request.signal.aborted) throw new DOMException('备份请求已取消', 'AbortError');
    const result = await window.studyPlanner.backup({ path: url.pathname + url.search, method: request.method,
      ...(request.method === 'POST' ? { body: await request.text() } : {}) });
    return new Response(result.body, { status: result.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  };
})();
