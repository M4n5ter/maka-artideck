import { BRIDGE_CONTRACT } from './contracts.mjs';
import { mapSendResultToWakeStatus, unwrapOperationReply } from './protocol.mjs';

const RETRY_DELAY_MS = 1000;

let hostRef = null;
let closed = false;
let activeSubscriptionId = null;
let connected = false;
let deliveredCount = 0;
let failedCount = 0;
let lastError = null;

async function mutateImport(importName, method, input) {
  const reply = await hostRef.invoke({
    operation: 'mutate',
    import: importName,
    method,
    input,
    operationId: crypto.randomUUID(),
  });
  return unwrapOperationReply(reply);
}

async function handleWakeEvent(ev) {
  const wakeId = typeof ev.wakeId === 'string' ? ev.wakeId : '';
  const sessionId = typeof ev.sessionId === 'string' ? ev.sessionId : '';
  const message = typeof ev.message === 'string' ? ev.message : '';
  if (!wakeId || !sessionId || !message) return;

  try {
    const outcome = await mutateImport('agent', 'sessionSend', {
      sessionId,
      message,
      delivery: 'steer',
      onComplete: 'none',
    });
    const mapped = mapSendResultToWakeStatus(outcome);
    if (mapped.status === 'delivered') {
      deliveredCount += 1;
      lastError = null;
    } else {
      failedCount += 1;
      lastError = mapped.error || 'sessionSend failed';
    }
    await mutateImport('server', 'reportWakeResult', {
      wakeId,
      status: mapped.status,
      error: mapped.error,
    }).catch(() => {});
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    failedCount += 1;
    lastError = msg;
    await mutateImport('server', 'reportWakeResult', {
      wakeId,
      status: 'failed',
      error: msg,
    }).catch(() => {});
  }
}

async function runBridgeLoop() {
  while (!closed) {
    try {
      const sub = await hostRef.invoke({
        operation: 'subscribe',
        import: 'server',
        method: 'wakeEvents',
        input: {},
      });
      activeSubscriptionId = sub.subscriptionId;
      connected = true;
      lastError = null;
      while (!closed) {
        const step = await hostRef.invoke({
          operation: 'subscriptionNext',
          subscriptionId: activeSubscriptionId,
        });
        if (!step || step.done) break;
        const ev = step.value;
        if (ev && typeof ev === 'object' && ev.kind === 'wake') {
          await handleWakeEvent(ev);
        }
      }
    } catch (err) {
      connected = false;
      if (!closed) {
        lastError = String(err && err.message ? err.message : err);
      }
    } finally {
      connected = false;
      if (activeSubscriptionId !== null && hostRef !== null) {
        const id = activeSubscriptionId;
        activeSubscriptionId = null;
        await hostRef
          .invoke({ operation: 'subscriptionClose', subscriptionId: id })
          .catch(() => {});
      }
    }
    if (!closed) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

export async function activate(_configuration, host) {
  hostRef = host;
  closed = false;

  runBridgeLoop();

  return {
    bridge: {
      contract: BRIDGE_CONTRACT,
      service: ['bridgeService'],
    },
  };
}

export async function close() {
  closed = true;
  if (activeSubscriptionId !== null && hostRef !== null) {
    const id = activeSubscriptionId;
    activeSubscriptionId = null;
    await hostRef
      .invoke({ operation: 'subscriptionClose', subscriptionId: id })
      .catch(() => {});
  }
}

export const bridgeService = {
  async status() {
    return {
      connected,
      deliveredCount,
      failedCount,
      lastError,
    };
  },
};
