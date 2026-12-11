import fs from 'node:fs';

// Use the real entrypoint's order for domain/application/UI code. Storage and
// execution-planner fixtures retain their dedicated setup in the relevant tests.
export function readAppSource() {
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  return [...html.matchAll(/<script src="([^"]+)"/g)]
    .map(match => match[1])
    .filter(path => !path.startsWith('src/storage/') && path !== 'src/ui/execution.js')
    .map(path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8'))
    .join('\n');
}
