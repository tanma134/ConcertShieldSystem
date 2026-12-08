// Temporary fail-closed guard: the suite must not mutate a shared environment
// until resource-scoped cleanup and policy restoration are implemented.
export default function safetySetup(): never {
  throw new Error('Risk suite disabled: test-owned cleanup and policy restoration are incomplete.');
}
