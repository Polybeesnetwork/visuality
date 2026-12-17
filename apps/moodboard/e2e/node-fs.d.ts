// The e2e tests read and write files with Node's fs at runtime. Only these two functions are declared here,
// so the project does not need Node typings (see playwright.config.ts, which avoids them too).
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
  export function writeFileSync(path: string, data: string): void;
}
