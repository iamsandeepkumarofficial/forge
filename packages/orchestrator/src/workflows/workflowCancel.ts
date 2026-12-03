import { CancellationScope } from "@temporalio/workflow";

function inTemporalWorkflow(): boolean {
  return Boolean(
    (globalThis as { __TEMPORAL_ACTIVATOR__?: unknown }).__TEMPORAL_ACTIVATOR__
  );
}

export async function runNonCancellable<T>(fn: () => Promise<T>): Promise<T> {
  if (inTemporalWorkflow()) {
    return CancellationScope.nonCancellable(fn);
  }
  return fn();
}

export function createCancellableTaskScope(): {
  run: <T>(fn: () => Promise<T>) => Promise<T>;
  cancel: () => void;
} {
  if (inTemporalWorkflow()) {
    const scope = new CancellationScope();
    return {
      run: (fn) => scope.run(fn),
      cancel: () => scope.cancel()
    };
  }
  return {
    run: (fn) => fn(),
    cancel: () => undefined
  };
}
