const vm = require("node:vm");

// Restricted plugin worker: runs untrusted plugin code in a separate process
// with no access to fs, child_process, net, electron, or environment secrets.
process.on("message", async (msg) => {
  if (!msg || msg.type !== "exec") return;
  const { id, code, arg } = msg;
  const pendingCalls = new Map();
  let callSeq = 0;

  const ipcReadKb = (query) =>
    new Promise((resolve, reject) => {
      const callId = ++callSeq;
      pendingCalls.set(callId, { resolve, reject });
      process.send({ type: "readKb", callId, query });
    });

  const onBridgeReply = (reply) => {
    if (!reply || reply.type !== "readKb:result") return;
    const p = pendingCalls.get(reply.callId);
    if (!p) return;
    pendingCalls.delete(reply.callId);
    if (reply.error) p.reject(new Error(reply.error));
    else p.resolve(reply.result);
  };
  process.on("message", onBridgeReply);

  try {
    const sandbox = Object.freeze({
      ctx: Object.freeze({ readKb: ipcReadKb }),
      arg,
    });
    const script = new vm.Script(`(${code})(arg, ctx)`);
    const result = await script.runInNewContext(sandbox, { timeout: 2000 });
    process.send({ type: "exec:result", id, result });
  } catch (err) {
    process.send({
      type: "exec:result",
      id,
      error: err?.message || String(err),
    });
  } finally {
    process.off("message", onBridgeReply);
  }
});
