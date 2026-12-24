const { withoutCommandPrefix } = require("../commands");
const { createPlan } = require("./task");
const { isBlenderIntent } = require("../blender/generator");

function agentCommand(input) {
  const text = withoutCommandPrefix(String(input || "").trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (/^agent\s+status$/i.test(text)) return { action: "status" };
  if (/^agent\s+pause$/i.test(text)) return { action: "pause" };
  if (/^agent\s+resume$/i.test(text)) return { action: "resume" };
  if (/^agent\s+cancel$/i.test(text)) return { action: "cancel_all" };
  const cancelTask = /^agent\s+cancel\s+task\s+([a-z0-9_-]+)$/i.exec(text);
  if (cancelTask) return { action: "cancel_task", taskId: cancelTask[1] };
  const clarify = /^agent\s+clarify\s+([\s\S]+)$/i.exec(text);
  if (clarify) return { action: "clarify", answer: clarify[1].trim() };
  const start = /^(?:agent|goal)\s+([\s\S]+)$/i.exec(text);
  if (start && start[1].trim())
    return { action: "start", objective: start[1].trim() };
  return null;
}

async function planObjective(objective, { modelPlan, memoryStore } = {}) {
  const clean = String(objective || "").trim();
  if (!clean) throw Error("Objective is required.");
  const memoryContext = memoryStore
    ? memoryStore.retrieveContext(clean, { limit: 5 })
    : [];
  const plan = await buildPlan(clean, modelPlan, memoryContext);
  return { ...plan, memoryContext };
}

async function buildPlan(clean, modelPlan, memoryContext) {
  if (typeof modelPlan === "function") {
    const generated = await modelPlan(clean, memoryContext);
    if (isBlenderIntent(clean)) {
      const wantsCharacter =
        /\b(?:character|human|person|rig|skeleton|walk|run|fight|kick)\b/i.test(
          clean,
        );
      const wantsRender = /\b(?:render|image|video|lighting|camera)\b/i.test(
        clean,
      );
      return createPlan({
        objective: clean,
        tasks: [
          {
            id: "blender-detect",
            description: "Detect installed Blender and inspect current scene",
            requiredTools: ["blender.inspect"],
            risk: "low",
            expectedResult: "Blender version and scene state retrieved",
          },
          {
            id: "blender-model",
            description: wantsCharacter
              ? "Create 3D character geometry, materials, and armature rig"
              : "Create 3D meshes, materials, lighting, and camera in Blender",
            dependencies: ["blender-detect"],
            requiredTools: ["blender.scene"],
            risk: "medium",
            expectedResult: "3D scene objects and materials created",
          },
          ...(wantsRender
            ? [
                {
                  id: "blender-render",
                  description: "Render scene preview and verify output",
                  dependencies: ["blender-model"],
                  requiredTools: ["blender.scene"],
                  risk: "low",
                  expectedResult: "Rendered output file verified on disk",
                },
              ]
            : []),
          {
            id: "blender-save",
            description: "Save Blender project to approved location",
            dependencies: [wantsRender ? "blender-render" : "blender-model"],
            requiredTools: ["blender.scene"],
            risk: "high",
            needsApproval: true,
            expectedResult: "Saved .blend file verified on disk",
          },
        ],
      });
    }

    return createPlan({ objective: clean, tasks: generated });
  }

  const lower = clean.toLowerCase();

  if (/\borganize\b.*\bdownloads\b/.test(lower)) {
    if (isBlenderIntent(clean)) {
      const wantsCharacter =
        /\b(?:character|human|person|rig|skeleton|walk|run|fight|kick)\b/i.test(
          clean,
        );
      const wantsRender = /\b(?:render|image|video|lighting|camera)\b/i.test(
        clean,
      );
      return createPlan({
        objective: clean,
        tasks: [
          {
            id: "blender-detect",
            description: "Detect installed Blender and inspect current scene",
            requiredTools: ["blender.inspect"],
            risk: "low",
            expectedResult: "Blender version and scene state retrieved",
          },
          {
            id: "blender-model",
            description: wantsCharacter
              ? "Create 3D character geometry, materials, and armature rig"
              : "Create 3D meshes, materials, lighting, and camera in Blender",
            dependencies: ["blender-detect"],
            requiredTools: ["blender.scene"],
            risk: "medium",
            expectedResult: "3D scene objects and materials created",
          },
          ...(wantsRender
            ? [
                {
                  id: "blender-render",
                  description: "Render scene preview and verify output",
                  dependencies: ["blender-model"],
                  requiredTools: ["blender.scene"],
                  risk: "low",
                  expectedResult: "Rendered output file verified on disk",
                },
              ]
            : []),
          {
            id: "blender-save",
            description: "Save Blender project to approved location",
            dependencies: [wantsRender ? "blender-render" : "blender-model"],
            requiredTools: ["blender.scene"],
            risk: "high",
            needsApproval: true,
            expectedResult: "Saved .blend file verified on disk",
          },
        ],
      });
    }

    return createPlan({
      objective: clean,
      tasks: [
        {
          id: "scan-downloads",
          description: "Scan Downloads folder for unorganized files",
          requiredTools: ["smart-downloads:plan"],
          risk: "low",
          expectedResult: "Categorized file move plan",
        },
        {
          id: "apply-downloads",
          description: "Move categorized files into Downloads subfolders",
          dependencies: ["scan-downloads"],
          requiredTools: ["smart-downloads:apply"],
          risk: "medium",
          needsApproval: true,
          expectedResult: "Files moved into category folders",
          condition: (ctx) =>
            Array.isArray(ctx.results.get("scan-downloads")) &&
            ctx.results.get("scan-downloads").length > 0,
          verification: {
            type: "files_moved",
            target: (_task, ctx) => ctx.results.get("scan-downloads") || [],
          },
        },
      ],
    });
  }

  if (
    /\b(research|compare|report|spreadsheet|laptops|companies|ai|artificial intelligence)\b/.test(
      lower,
    )
  ) {
    const wantsSpreadsheet = /\bspreadsheet|csv|table\b/.test(lower);
    if (isBlenderIntent(clean)) {
      const wantsCharacter =
        /\b(?:character|human|person|rig|skeleton|walk|run|fight|kick)\b/i.test(
          clean,
        );
      const wantsRender = /\b(?:render|image|video|lighting|camera)\b/i.test(
        clean,
      );
      return createPlan({
        objective: clean,
        tasks: [
          {
            id: "blender-detect",
            description: "Detect installed Blender and inspect current scene",
            requiredTools: ["blender.inspect"],
            risk: "low",
            expectedResult: "Blender version and scene state retrieved",
          },
          {
            id: "blender-model",
            description: wantsCharacter
              ? "Create 3D character geometry, materials, and armature rig"
              : "Create 3D meshes, materials, lighting, and camera in Blender",
            dependencies: ["blender-detect"],
            requiredTools: ["blender.scene"],
            risk: "medium",
            expectedResult: "3D scene objects and materials created",
          },
          ...(wantsRender
            ? [
                {
                  id: "blender-render",
                  description: "Render scene preview and verify output",
                  dependencies: ["blender-model"],
                  requiredTools: ["blender.scene"],
                  risk: "low",
                  expectedResult: "Rendered output file verified on disk",
                },
              ]
            : []),
          {
            id: "blender-save",
            description: "Save Blender project to approved location",
            dependencies: [wantsRender ? "blender-render" : "blender-model"],
            requiredTools: ["blender.scene"],
            risk: "high",
            needsApproval: true,
            expectedResult: "Saved .blend file verified on disk",
          },
        ],
      });
    }

    return createPlan({
      objective: clean,
      tasks: [
        {
          id: "gather-local",
          description: "Search local documents and notes for existing context",
          requiredTools: ["search:local"],
          risk: "low",
          expectedResult: "Relevant local context if present",
        },
        {
          id: "gather-web",
          description: "Research topic in isolated browser or AI provider",
          requiredTools: ["browser", "ai"],
          risk: "low",
          expectedResult: "Structured findings and comparisons",
        },
        {
          id: "synthesize",
          description: wantsSpreadsheet
            ? "Prepare structured CSV spreadsheet from findings"
            : "Prepare structured summary report from findings",
          dependencies: ["gather-local", "gather-web"],
          requiredTools: ["doc-studio"],
          risk: "medium",
          needsApproval: true,
          expectedResult: wantsSpreadsheet
            ? "Readable CSV file"
            : "Readable report file",
        },
      ],
    });
  }

  if (/\b(project|bugs?|fixes|tests?|code|development)\b/.test(lower)) {
    if (isBlenderIntent(clean)) {
      const wantsCharacter =
        /\b(?:character|human|person|rig|skeleton|walk|run|fight|kick)\b/i.test(
          clean,
        );
      const wantsRender = /\b(?:render|image|video|lighting|camera)\b/i.test(
        clean,
      );
      return createPlan({
        objective: clean,
        tasks: [
          {
            id: "blender-detect",
            description: "Detect installed Blender and inspect current scene",
            requiredTools: ["blender.inspect"],
            risk: "low",
            expectedResult: "Blender version and scene state retrieved",
          },
          {
            id: "blender-model",
            description: wantsCharacter
              ? "Create 3D character geometry, materials, and armature rig"
              : "Create 3D meshes, materials, lighting, and camera in Blender",
            dependencies: ["blender-detect"],
            requiredTools: ["blender.scene"],
            risk: "medium",
            expectedResult: "3D scene objects and materials created",
          },
          ...(wantsRender
            ? [
                {
                  id: "blender-render",
                  description: "Render scene preview and verify output",
                  dependencies: ["blender-model"],
                  requiredTools: ["blender.scene"],
                  risk: "low",
                  expectedResult: "Rendered output file verified on disk",
                },
              ]
            : []),
          {
            id: "blender-save",
            description: "Save Blender project to approved location",
            dependencies: [wantsRender ? "blender-render" : "blender-model"],
            requiredTools: ["blender.scene"],
            risk: "high",
            needsApproval: true,
            expectedResult: "Saved .blend file verified on disk",
          },
        ],
      });
    }

    return createPlan({
      objective: clean,
      tasks: [
        {
          id: "inspect-project",
          description: "Search project files and inspect recent changes",
          requiredTools: ["search:local"],
          risk: "low",
          expectedResult: "Relevant source and test files",
        },
        {
          id: "identify-issues",
          description: "Analyze code and test output to identify issues",
          dependencies: ["inspect-project"],
          requiredTools: ["ai"],
          risk: "low",
          expectedResult: "Root cause and proposed fix plan",
        },
        {
          id: "prepare-fixes",
          description: "Apply approved fixes and verify with tests",
          dependencies: ["identify-issues"],
          requiredTools: ["desktop", "ai"],
          risk: "high",
          needsApproval: true,
          expectedResult: "Fixes applied and verified",
        },
      ],
    });
  }

  if (isBlenderIntent(clean)) {
    const wantsCharacter =
      /\b(?:character|human|person|rig|skeleton|walk|run|fight|kick)\b/i.test(
        clean,
      );
    const wantsRender = /\b(?:render|image|video|lighting|camera)\b/i.test(
      clean,
    );
    return createPlan({
      objective: clean,
      tasks: [
        {
          id: "blender-detect",
          description: "Detect installed Blender and inspect current scene",
          requiredTools: ["blender.inspect"],
          risk: "low",
          expectedResult: "Blender version and scene state retrieved",
        },
        {
          id: "blender-model",
          description: wantsCharacter
            ? "Create 3D character geometry, materials, and armature rig"
            : "Create 3D meshes, materials, lighting, and camera in Blender",
          dependencies: ["blender-detect"],
          requiredTools: ["blender.scene"],
          risk: "medium",
          expectedResult: "3D scene objects and materials created",
        },
        ...(wantsRender
          ? [
              {
                id: "blender-render",
                description: "Render scene preview and verify output",
                dependencies: ["blender-model"],
                requiredTools: ["blender.scene"],
                risk: "low",
                expectedResult: "Rendered output file verified on disk",
              },
            ]
          : []),
        {
          id: "blender-save",
          description: "Save Blender project to approved location",
          dependencies: [wantsRender ? "blender-render" : "blender-model"],
          requiredTools: ["blender.scene"],
          risk: "high",
          needsApproval: true,
          expectedResult: "Saved .blend file verified on disk",
        },
      ],
    });
  }

  return createPlan({
    objective: clean,
    tasks: [
      {
        id: "analyze-objective",
        description: "Analyze objective and gather desktop context",
        requiredTools: ["ai"],
        risk: "low",
        expectedResult: "Actionable steps for the objective",
      },
      {
        id: "execute-objective",
        description: "Execute approved desktop steps for objective",
        dependencies: ["analyze-objective"],
        requiredTools: ["desktop"],
        risk: "medium",
        needsApproval: true,
        expectedResult: "Objective completed and verified",
      },
    ],
  });
}

module.exports = { agentCommand, planObjective };
