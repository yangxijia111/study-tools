export interface NativeValue {
  name: string;
  type?: string;
  value: string;
  address?: string;
  unavailable?: boolean;
  children?: NativeValue[];
}
export interface NativeFrame { function: string; line: number; variables: NativeValue[] }
export interface NativeStep { line: number; frames: NativeFrame[]; output: string }
export interface NativeRun {
  status: string;
  steps: NativeStep[];
  output: string;
  message?: string;
  exitCode?: number;
  diagnostics?: { line: number; column: number; severity: string; message: string }[];
}
declare global {
  interface Window {
    cNative?: {
      run: (request: { id: number; source: string; input: string; checkOnly?: boolean }) => Promise<NativeRun>;
      cancel: (id: number) => Promise<unknown>;
    };
  }
}
