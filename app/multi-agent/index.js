const { agents, getAgent, listAgents } = require("./registry");
const { enforceToolAccess, createMessage, ResourceLock } = require("./bus");
const {
  SupervisorAgent,
  evaluateSecurity,
  detectContradictions,
  defaultSubtasks,
} = require("./supervisor");
const { QualityAssuranceAgent } = require("./qa");

module.exports = {
  agents,
  getAgent,
  listAgents,
  enforceToolAccess,
  createMessage,
  ResourceLock,
  SupervisorAgent,
  evaluateSecurity,
  detectContradictions,
  defaultSubtasks,
  QualityAssuranceAgent,
};
