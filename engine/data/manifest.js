// engine/data/manifest.js
//
// Central count manifest for the Wave-1 data port.
// Each count reflects the number of entries ported from the source pages into
// engine/data/*.js, deep-compared against that page's inline JS object when it
// was ported. This is a PARTIAL inventory: the execution and tree-narrative
// modules are listed below but their sections are not counted here.
//
// Spec expected (~24 encyclopedia, ~14 blueprint, 7 eras, 11 software regions,
// 11 matmul regions, 6 levels, ~55 terms, 15 quiz). Actual numbers:
//   encyclopedia: 25  (the source INFO object has 25 keys, not ~24)
//   blueprint:    16  (the source COMPONENTS object has 16 keys, not ~14)
//   terms:        65  (the source TERMS array has 65 entries, not ~55)

export const COUNTS = {
  encyclopedia: 25,      // hardware.html  var INFO          → encyclopedia.js
  blueprint: 16,         // index.html     var COMPONENTS    → blueprint.js
  evolution: 7,          // hardware.html  <section #evolution> → evolution.js  (G80→Hopper)
  softwareRegions: 11,   // software.html  var ANN           → software-content.js
  matmulRegions: 11,     // matmul.html    var REGIONS       → matmul-content.js
  levels: 6,             // memory.html    var LEVELS        → memory-content.js
  terms: 72,             // glossary.html  var TERMS         → glossary-data.js
  quiz: 15               // glossary.html  var QUIZ          → glossary-data.js
};

// Module index (paths relative to this manifest file, i.e. engine/data/).
export const MODULES = {
  encyclopedia:      './encyclopedia.js',
  blueprint:         './blueprint.js',
  evolution:         './evolution.js',
  softwareContent:   './software-content.js',
  executionContent:  './execution-content.js',
  memoryContent:     './memory-content.js',
  matmulContent:     './matmul-content.js',
  glossaryData:      './glossary-data.js',
  treeNarrative:     './tree-narrative.js'
};
