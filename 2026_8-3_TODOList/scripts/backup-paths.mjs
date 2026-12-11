import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Both the web service and scheduled archiver use this project-relative folder.
export function prepareBackupDirectory(root, testMode = false) {
  const directory = path.join(root, testMode ? 'tests/.backup-artifacts' : 'backup');
  if (fs.existsSync(directory) && fs.lstatSync(directory).isSymbolicLink()) {
    throw new Error('备份目录不能是符号链接或目录联接');
  }
  fs.mkdirSync(directory, { recursive: true });
  if (testMode) return directory;
  const legacy = path.join(root, 'backups');
  if (!fs.existsSync(legacy) || fs.lstatSync(legacy).isSymbolicLink()) return directory;
  // Keep the originals. Never overwrite a newer backup with an old same-name file.
  for (const entry of fs.readdirSync(legacy, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const source = path.join(legacy, entry.name);
    let target = path.join(directory, entry.name);
    if (fs.existsSync(target)) {
      if (fs.lstatSync(target).isSymbolicLink()) throw new Error('备份文件不能是符号链接');
      const content = fs.readFileSync(source);
      if (content.equals(fs.readFileSync(target))) continue;
      const hash = createHash('sha256').update(content).digest('hex').slice(0, 16);
      target = path.join(directory, `${path.basename(entry.name, '.json')}-legacy-${hash}.json`);
    }
    try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  return directory;
}

export function saveImmutableSnapshot(directory, prefix, content) {
  const hash = createHash('sha256').update(content).digest('hex');
  const filepath = path.join(directory, `${prefix}-${hash}.json`);
  if (fs.existsSync(filepath)) {
    if (fs.lstatSync(filepath).isSymbolicLink() || fs.readFileSync(filepath, 'utf8') !== content) {
      throw new Error('备份归档文件异常，未覆盖原文件');
    }
  } else {
    fs.writeFileSync(filepath, content, { encoding: 'utf8', flag: 'wx' });
  }
  return filepath;
}

export function writeBackupSnapshot(directory, filename, content) {
  if (path.basename(filename) !== filename || !filename.endsWith('.json')) throw new Error('备份文件名无效');
  const filepath = path.join(directory, filename);
  if (fs.existsSync(filepath)) {
    if (fs.lstatSync(filepath).isSymbolicLink()) throw new Error('备份文件不能是符号链接');
    const previous = fs.readFileSync(filepath, 'utf8');
    if (previous === content) return filepath;
    saveImmutableSnapshot(directory, 'flowtask-preserved', previous);
  }
  fs.writeFileSync(filepath, content, 'utf8');
  return filepath;
}

export function wouldLoseTasks(previous, candidate) {
  const oldIds = new Set((Array.isArray(previous?.tasks) ? previous.tasks : []).map(task => task?.id).filter(Boolean));
  if (!oldIds.size) return false;
  for (const task of candidate.tasks) oldIds.delete(task?.id);
  for (const row of Array.isArray(candidate.deletedTasks) ? candidate.deletedTasks : []) oldIds.delete(row?.task?.id);
  return oldIds.size > 0;
}
