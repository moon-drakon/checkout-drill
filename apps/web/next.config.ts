import type { NextConfig } from 'next'

/** The GitHub Pages version has no server, so it leaves out the API route (a .ts file) and shows a recorded run. */
const recorded: NextConfig = { output: 'export', pageExtensions: ['tsx'], basePath: '/checkout-drill' }

const config: NextConfig = { poweredByHeader: false, ...(process.env.RECORDED === '1' ? recorded : {}) }

export default config
