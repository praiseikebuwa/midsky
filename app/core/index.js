const { EventBus } = require("./event-bus");
const {
  ApplicationServiceRegistry,
  ServiceLifecycleManager,
} = require("./service-registry");
const {
  PermissionService,
  AuthorizationService,
} = require("./permission-service");
const { ActivityAuditService } = require("./audit-service");
const { ExecutionService } = require("./execution-service");
const {
  TaskService,
  MemoryService,
  IntegrationService,
  PluginService,
  SkillService,
} = require("./services");
const { registerDefaultTools } = require("./tool-catalog");
const { IpcSecurityGuard } = require("./ipc-security");
const { createApplicationCore } = require("./bootstrap");

module.exports = {
  EventBus,
  ApplicationServiceRegistry,
  ServiceLifecycleManager,
  PermissionService,
  AuthorizationService,
  ActivityAuditService,
  ExecutionService,
  TaskService,
  MemoryService,
  IntegrationService,
  PluginService,
  SkillService,
  registerDefaultTools,
  IpcSecurityGuard,
  createApplicationCore,
};
