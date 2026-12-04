declare module 'node:test' {
  export interface TestContext {
    after: (fn: () => void | Promise<void>) => void;
  }
  export function test(
    name: string,
    fn: (t: TestContext) => void | Promise<void>
  ): Promise<void>;
  export function describe(name: string, fn: () => void | Promise<void>): Promise<void>;
  export function it(
    name: string,
    fn: (t: TestContext) => void | Promise<void>
  ): Promise<void>;
  export default test;
}

declare module 'node:assert/strict' {
  const assert: {
    (value: unknown, message?: string): asserts value;
    ok(value: unknown, message?: string): asserts value;
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    rejects(block: () => Promise<unknown>, message?: string): Promise<void>;
  };
  export default assert;
}

declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8'): string;
}
