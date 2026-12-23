import { Locale } from "./Locale";

// Keep one in-memory run alive while paused. Never replay a write on reconnect.
export class ImportGate {
  private paused = false;
  private cancelled = false;
  private release?: () => void;
  constructor(private onChange: (paused: boolean) => void) {}

  pause = () => {
    this.paused = true;
    this.onChange(true);
  };

  resume = () => {
    this.paused = false;
    this.onChange(false);
    this.release?.();
  };

  cancel = () => {
    this.cancelled = true;
    this.release?.();
  };

  checkpoint = async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) this.pause();
    while (this.paused && !this.cancelled) {
      await new Promise<void>(resolve => { this.release = resolve; });
      this.release = undefined;
    }
    if (this.cancelled) throw new Error(Locale.label("errors.importStopped", "Import stopped before the next step."));
  };
}
