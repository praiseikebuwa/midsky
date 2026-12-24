const {
  LANGUAGE_EXTENSIONS,
  isSensitiveFile,
  redactSecrets,
  inspectProject,
  safeReadSource,
  searchSymbols,
} = require("./project");
const {
  isDestructiveCommand,
  sanitizedEnv,
  explainFailure,
  runApprovedTests,
  reviewGitChanges,
  planFeature,
} = require("./workflow");
const {
  detectCategory,
  extractFrames,
  extractDependencies,
  analyzeError,
  explainTestFailure,
  generateRegressionTest,
  applyApprovedFixAndVerify,
} = require("./debug");
const git = require("./git");

module.exports = {
  LANGUAGE_EXTENSIONS,
  isSensitiveFile,
  redactSecrets,
  inspectProject,
  safeReadSource,
  searchSymbols,
  isDestructiveCommand,
  sanitizedEnv,
  explainFailure,
  runApprovedTests,
  reviewGitChanges,
  planFeature,
  detectCategory,
  extractFrames,
  extractDependencies,
  analyzeError,
  explainTestFailure,
  generateRegressionTest,
  applyApprovedFixAndVerify,
  ...git,
};
