export interface AnswerPayload {
  selected_option_id: string | null;
  marked_for_review: boolean;
  time_spent_sec: number;
}

type Send = (questionId: string, payload: AnswerPayload) => Promise<void>;

/**
 * Saves mock answers so that none is lost or overtaken by an older one. Only one request
 * per question is in flight at a time and the newest answer always goes last. An answer
 * whose save failed is kept and sent again by `flush()`, which runs before grading.
 */
export class AnswerSaver {
  private readonly send: Send;
  private readonly unsaved = new Map<string, AnswerPayload>();
  private readonly running = new Map<string, Promise<void>>();

  constructor(send: Send) {
    this.send = send;
  }

  /** Resolves once this question's newest answer is saved; rejects if saving failed. */
  save(questionId: string, payload: AnswerPayload): Promise<void> {
    this.unsaved.set(questionId, payload);
    return this.drain(questionId);
  }

  /** Sends everything still unsaved. Resolves to the number of answers that failed again. */
  async flush(): Promise<number> {
    await Promise.allSettled([...this.running.values()]);
    await Promise.allSettled([...this.unsaved.keys()].map((id) => this.drain(id)));
    return this.unsaved.size;
  }

  private drain(questionId: string): Promise<void> {
    const active = this.running.get(questionId);
    if (active) return active;
    const run = this.sendUntilSaved(questionId).finally(() => {
      this.running.delete(questionId);
    });
    this.running.set(questionId, run);
    return run;
  }

  private async sendUntilSaved(questionId: string): Promise<void> {
    let payload = this.unsaved.get(questionId);
    while (payload) {
      await this.send(questionId, payload);
      if (this.unsaved.get(questionId) === payload) this.unsaved.delete(questionId);
      payload = this.unsaved.get(questionId);
    }
  }
}
