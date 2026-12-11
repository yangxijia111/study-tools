export function readSuiteTheme(): 'dark' | 'light' | null;
export function subscribeSuiteTheme(callback: () => void): () => void;
