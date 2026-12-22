// pin the package version, so that test outputs never depend on the real one
// preloaded by mocha (through register.js) and by every CLI test process
require('../../package.json').version = '1.2.3'