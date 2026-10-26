export type ProofSignal<Value> = ReturnType<typeof Promise.withResolvers<Value>>;

export function proofSignal<Value>(): ProofSignal<Value> {
  const signal = Promise.withResolvers<Value>();
  void signal.promise.catch(() => {});
  return signal;
}

export async function awaitProof<Value>(promise: Promise<Value>, phase: string, timeoutMs = 15_000): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`FT18B timed out waiting for ${phase}`)), timeoutMs);
  });
  try { return await Promise.race([promise, deadline]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
