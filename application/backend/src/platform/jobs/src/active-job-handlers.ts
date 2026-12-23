/** Native job timeout does not imply that its underlying handler has settled. */
export class ActiveJobHandlers {
  private readonly pending = new Set<Promise<unknown>>();

  async run<T>(handler: () => Promise<T>): Promise<T> {
    const operation = Promise.resolve().then(handler);
    this.pending.add(operation);
    try {
      return await operation;
    } finally {
      this.pending.delete(operation);
    }
  }

  /** Call after stopping native consumers, so no new handlers can begin. */
  async settle(): Promise<void> {
    await Promise.allSettled([...this.pending]);
  }
}
