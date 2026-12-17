'use strict';
// Shared CLI bootstrap: loads .env (real environment variables win).
require('../src/core/env').load();
module.exports = { Db: require('../src/core/db') };
