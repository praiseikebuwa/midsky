const { parseVoiceControlPhrase } = require("./session");
const { planObjective, AgentOrchestrator } = require("../agent");

const CONVERSATION_FILLER_RE =
  /^(?:uh+|um+|hmm+|ah+|oh+|okay|ok|yeah|yes|no|thanks|thank you|cool|nice|alright|right|got it)[.!?]*$/i;

function isActionableVoiceCommand(transcript) {
  const text = String(transcript || "").trim();
  if (!text || text.length < 3) return false;
  if (parseVoiceControlPhrase(text)) return true;
  if (CONVERSATION_FILLER_RE.test(text)) return false;
  return /[a-z0-9]{2,}/i.test(text);
}

class VoiceAgentBridge {
  constructor({
    voiceSession,
    executeTask = null,
    approve = null,
    clarify = null,
    verify = null,
    getApp = () => "",
    getScreen = null,
    onStatusChange = null,
  } = {}) {
    if (!voiceSession) {
      throw Error("VoiceAgentBridge requires a VoiceSessionManager.");
    }
    this.voiceSession = voiceSession;
    this.executeTask = executeTask;
    this.approve = approve;
    this.clarify = clarify;
    this.verify = verify;
    this.getApp = getApp;
    this.getScreen = getScreen;
    this.onStatusChange = onStatusChange;

    this.currentInstruction = "";
    this.orchestrator = null;
    this.activeRun = null;
  }

  _emit() {
    this.onStatusChange?.(this.status());
  }

  status() {
    return {
      voice: this.voiceSession.status(),
      task: this.orchestrator ? this.orchestrator.snapshot() : null,
      currentInstruction: this.currentInstruction,
    };
  }

  async handleTranscript(transcript, { isNoise = false } = {}) {
    if (isNoise) return { ignored: true, reason: "background_noise" };
    const text = String(transcript || "").trim();
    if (!text) return { ignored: true, reason: "empty" };

    // 1. If a task is waiting for clarification, treat speech as the answer
    if (this.orchestrator?.pendingClarification) {
      const answered = this.orchestrator.provideClarification(text);
      if (answered) {
        this.voiceSession.recordTurn({
          userText: text,
          replyText: "Clarification received.",
        });
        this._emit();
        return { action: "clarification_provided", text };
      }
    }

    // 2. Check voice control phrases (Continue, Pause, Stop, Cancel, Replace)
    const ctrl = parseVoiceControlPhrase(text);
    if (ctrl) {
      if (ctrl.action === "continue") {
        if (this.orchestrator && this.orchestrator.state === "paused") {
          this.orchestrator.resume();
          this._emit();
          return {
            action: "resumed_task",
            instruction: this.currentInstruction,
          };
        }
        return { action: "no_paused_task" };
      }
      if (ctrl.action === "pause") {
        if (this.orchestrator && this.orchestrator.state === "running") {
          this.orchestrator.pause();
          this._emit();
          return { action: "paused_task" };
        }
        this.voiceSession.pause("voice_pause");
        this._emit();
        return { action: "paused_voice" };
      }
      if (ctrl.action === "stop" || ctrl.action === "cancel_task") {
        // Stopping a task NEVER terminates the independent voice listening session.
        if (
          this.orchestrator &&
          ["running", "paused", "idle"].includes(this.orchestrator.state)
        ) {
          this.orchestrator.stop();
          this.voiceSession.finishProcessing("task_cancelled");
          this._emit();
          return {
            action: "stopped_task",
            micStillActive: this.voiceSession.micActive,
          };
        }
        return { action: "nothing_running" };
      }
      if (ctrl.action === "replace" && ctrl.replacement) {
        return this.startObjective(ctrl.replacement);
      }
    }

    // 3. Filter ordinary conversational filler so it doesn't interrupt tasks
    if (!isActionableVoiceCommand(text)) {
      return { ignored: true, reason: "ordinary_conversation" };
    }

    // 4. Start new objective (interrupting any previous active task cleanly)
    return this.startObjective(text);
  }

  async startObjective(instruction) {
    if (
      this.orchestrator &&
      ["running", "paused"].includes(this.orchestrator.state)
    ) {
      this.orchestrator.stop();
    }

    this.currentInstruction = String(instruction || "").trim();
    const plan = await planObjective(this.currentInstruction);
    this.voiceSession.recordTurn({ userText: this.currentInstruction });

    this.orchestrator = new AgentOrchestrator({
      plan,
      executeTask: this.executeTask,
      approve: this.approve,
      clarify: this.clarify,
      ...(this.verify ? { verify: this.verify } : {}),
      getApp: this.getApp,
      getScreen: this.getScreen,
      onUpdate: () => this._emit(),
    });

    this.voiceSession.beginProcessing("agent_task");
    this._emit();

    this.activeRun = this.orchestrator.run().finally(() => {
      this.voiceSession.finishProcessing("agent_task_finished");
      this._emit();
    });

    return {
      action: "started_task",
      objective: this.currentInstruction,
      taskCount: plan.tasks.length,
      promise: this.activeRun,
    };
  }
}

module.exports = {
  isActionableVoiceCommand,
  VoiceAgentBridge,
};
