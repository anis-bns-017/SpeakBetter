// apps/web/src/lib/speechConstraints.ts
// The microphone settings for talking, as plain browser constraints (no voice library needed).
// lib/voiceAudio.ts uses the same values for LiveKit rooms and calls.

export const SPEECH_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};
