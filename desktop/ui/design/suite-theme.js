// Read the host's effective theme without changing a module's saved preference.
export function readSuiteTheme() {
  const theme = document.documentElement.dataset.suiteSkin;
  return theme === 'dark' || theme === 'light' ? theme : null;
}

export function subscribeSuiteTheme(callback) {
  window.addEventListener('study-appearance-change', callback);
  return () => window.removeEventListener('study-appearance-change', callback);
}
