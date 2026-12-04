import { defineConfig } from 'vitest/config'

export default defineConfig({
    // Solid ships a browser build and a server build; the tests exercise the one
    // that runs in a page, which is what a view uses. No JSX here, so no compiler.
    resolve: { conditions: ['browser', 'development'] },
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.ts']
    }
})
