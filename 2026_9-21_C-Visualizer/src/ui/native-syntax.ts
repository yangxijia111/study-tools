export interface NativeDiagnostic {
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning' | 'note';
}

export interface NativeSyntaxResult {
  status: 'ok' | 'errors' | 'unavailable' | 'failed';
  compiler?: string;
  diagnostics: NativeDiagnostic[];
  output?: string;
  message?: string;
}

declare global {
  interface Window {
    cSyntax?: { check: (source: string) => Promise<NativeSyntaxResult> };
  }
}
