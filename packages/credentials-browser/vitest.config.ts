import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Worker threads: the tests use the process's own IPC message events, which the forks pool carries its traffic on.
  test: { include: ['test/**/*.test.ts'], environment: 'node', pool: 'threads' },
})
