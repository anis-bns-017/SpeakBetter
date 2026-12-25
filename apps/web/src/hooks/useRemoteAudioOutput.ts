import { useLayoutEffect, useMemo } from "react";

// Keep playback settings local to one LiveKit connection, including late subscriptions.
export function useRemoteAudioOutput(volume = 100, deafened = false) {
  const output = useMemo(() => {
    const elements = new Set<HTMLMediaElement>();
    let level = 1;
    let muted = false;
    function apply(element: HTMLMediaElement) {
      element.muted = muted;
      element.volume = level;
    }
    return {
      add(element: HTMLMediaElement) {
        elements.add(element);
        apply(element);
      },
      remove(element: HTMLMediaElement) {
        elements.delete(element);
      },
      update(percent: number, silent: boolean) {
        level = Math.max(0, Math.min(1, percent / 100));
        muted = silent;
        elements.forEach(apply);
      },
    };
  }, []);

  useLayoutEffect(() => {
    output.update(volume, deafened);
  }, [output, volume, deafened]);
  return output;
}
