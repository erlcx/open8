import { IDLE_RADIO_STATE, type RadioBridgeState } from "../shared/contract";

/**
 * The main-process mirror of the single Radio renderer's voice state. The Radio
 * product view is the ONLY owner of the connection; everything else (status strip,
 * tray, notifications) is a read-only projection of what lands here.
 */
class RadioStateStore {
  private state: RadioBridgeState = IDLE_RADIO_STATE;
  private listeners = new Set<(prev: RadioBridgeState, next: RadioBridgeState) => void>();

  get(): RadioBridgeState {
    return this.state;
  }

  set(next: RadioBridgeState) {
    const prev = this.state;
    this.state = next;
    for (const listener of this.listeners) listener(prev, next);
  }

  reset() {
    this.set(IDLE_RADIO_STATE);
  }

  subscribe(listener: (prev: RadioBridgeState, next: RadioBridgeState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const radioState = new RadioStateStore();
