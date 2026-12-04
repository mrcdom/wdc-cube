import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig(({ mode }) => ({
    plugins: [solid()],
    // `wdc-cube-solid` comes from the registry here (see the README) while
    // `wdc-cube` is this workspace's own. Pre-bundled, the former would carry a
    // private copy of the latter — its own `Observable`, so the instrumentation
    // it installs would never reach the scopes the presentation builds. Served
    // as it is, it imports the one `wdc-cube` everybody else does.
    optimizeDeps: { exclude: ['wdc-cube-solid'] },
    // GitHub Pages serves a project site under `/<repo>/`; the dev server and
    // anywhere else serve it at the root. So the base is an input rather than a
    // constant, and a fork under another name needs no edit here.
    base: process.env.PUBLIC_BASE_PATH ?? '/',
    // wdc-cube's Logger enables debug/info when NODE_ENV === 'development'.
    define: { 'process.env.NODE_ENV': JSON.stringify(mode) },
    server: { port: 3004, open: true },
    build: { outDir: 'build', sourcemap: true }
}))
