// Vercel function: saari requests yahan aati hain (vercel.json rewrite).
// _server.cjs build ke waqt bunta hai (npm run vercel-build -> scripts/bundle-vercel.mjs).
const mod = require('./_server.cjs');

module.exports = mod.default ?? mod;
