/**
 * A tiny singleton that plays ONE original-track preview at a time across the
 * whole app (so pressing play on a second song stops the first). It owns a
 * single HTMLAudioElement and notifies subscribers on every state change.
 *
 * This is for the lightweight "listen before you split" preview only — the
 * full multitrack stem player is a separate engine (useMultitrackPlayer).
 */
type Listener = () => void;

class PreviewPlayer {
  private audio: HTMLAudioElement | null = null;
  private currentId: string | null = null;
  private playing = false;
  private readonly listeners = new Set<Listener>();

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === "undefined") return null;
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = "none";
      const reset = () => {
        this.playing = false;
        this.emit();
      };
      this.audio.addEventListener("ended", () => {
        this.currentId = null;
        reset();
      });
      this.audio.addEventListener("error", reset);
    }
    return this.audio;
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  /** True if the given id is the one currently playing. */
  isPlaying(id: string): boolean {
    return this.playing && this.currentId === id;
  }

  /** Toggle playback for (id, url): play it, or pause it if it's already playing. */
  async toggle(id: string, url: string): Promise<void> {
    const audio = this.ensureAudio();
    if (!audio) return;

    if (this.currentId === id && this.playing) {
      audio.pause();
      this.playing = false;
      this.emit();
      return;
    }

    if (this.currentId !== id) {
      audio.src = url;
      this.currentId = id;
    }
    try {
      await audio.play();
      this.playing = true;
    } catch {
      this.playing = false; // autoplay blocked or load failed
    }
    this.emit();
  }

  stop(): void {
    if (this.audio) this.audio.pause();
    this.playing = false;
    this.currentId = null;
    this.emit();
  }
}

export const previewPlayer = new PreviewPlayer();
